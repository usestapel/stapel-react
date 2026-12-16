import { useContext, useEffect, useMemo, useRef } from "react";
import { AnalyticsContext, TestIdsContext } from "@stapel/core";
import type {
  Analytics,
  AnyEventDef,
  EventProps,
  InteractionKind,
  MarkDef,
} from "@stapel/core";
import { devEnabled, nodeEnv } from "./env.js";
import { interactionKindOf } from "./interactionKinds.js";
import { testId } from "./marks.js";
import type { TestIdKey } from "./marks.js";
import { createScrollSampler, scrollFraction } from "./scrollSampler.js";
import type { ScrollSampler } from "./scrollSampler.js";

/** A handler the seam may wrap: any function, or an absent optional one. */
export type InteractionHandler = ((...args: never[]) => unknown) | undefined;

/** The handlers given to one element (or one hook options object). */
export type InteractionHandlers = { readonly [name: string]: InteractionHandler };

/** The union of the argument lists of the handlers in `H`. */
export type HandlerArgs<H> = {
  [K in keyof H]: H[K] extends (...args: infer A) => unknown ? A : never;
}[keyof H];

/** The closed reasons an element may stay unrecorded (canon §2.3). */
export type UntrackedReason = "typing" | "stream" | "passthrough" | "overflow";

/** The props the seam adds for test ids: the key is absent while ids are off. */
export interface TestIdProps {
  readonly "data-testid"?: string;
}

/** Options of `ix(…)` and `ix.handlers(…)`. */
export interface InteractionOptions<E extends AnyEventDef, H> {
  /** The instance key: the test id becomes `name#key`. Never reaches analytics. */
  readonly key?: TestIdKey;
  /** The event's props, or a function of the handler's arguments. */
  readonly props?: EventProps<E> | ((...args: HandlerArgs<H>) => EventProps<E>);
  /** Override the kind derived from the handler name. */
  readonly kind?: InteractionKind;
}

/** `opts` is required exactly when the event declares props. */
export type InteractionOptionsArg<E extends AnyEventDef, H> =
  Record<string, never> extends EventProps<E>
    ? [opts?: InteractionOptions<E, H>]
    : [
        opts: InteractionOptions<E, H> & {
          readonly props: InteractionOptions<E, H>["props"] & {};
        },
      ];

/** Options of `ix.mark`-like forms. */
export interface TagOptions {
  readonly key?: TestIdKey;
}

/** Options of `ix.scroll(…)`. */
export interface ScrollOptions<E extends AnyEventDef> {
  readonly key?: TestIdKey;
  /** Static props besides the sampler's `depth` and `reached_end`. */
  readonly props?: Partial<EventProps<E>>;
}

/** What `ix.scroll(…)` returns: spread it on the scrolling element. */
export interface ScrollProps extends TestIdProps {
  readonly onScroll: (event: { readonly currentTarget: Element }) => void;
}

/** The interaction seam, from {@link useInteraction}. */
export interface Interaction {
  /** Record `event` once per call of every handler given; tag the element. */
  <E extends AnyEventDef, H extends InteractionHandlers>(
    event: E,
    handlers: H,
    ...opts: InteractionOptionsArg<E, H>
  ): H & TestIdProps;
  /** Tag only: a landmark a test reads. */
  mark(mark: MarkDef, key?: TestIdKey): TestIdProps;
  /** A control that steps a flow machine: the machine records; tag only. */
  flow<H extends InteractionHandlers>(
    mark: MarkDef,
    handlers: H,
    opts?: TagOptions
  ): H & TestIdProps;
  /** A closed opt-out: nothing recorded, tag only. */
  untracked<H extends InteractionHandlers>(
    mark: MarkDef,
    reason: UntrackedReason,
    handlers: H,
    opts?: TagOptions
  ): H & TestIdProps;
  /** Sampled scroll depth of the element (settle 150 ms, 25/50/75/100 %). */
  scroll<E extends AnyEventDef>(event: E, opts?: ScrollOptions<E>): ScrollProps;
  /** Wrapped handlers only, for a hook's options object. */
  handlers<E extends AnyEventDef, H extends InteractionHandlers>(
    event: E,
    handlers: H,
    ...opts: InteractionOptionsArg<E, H>
  ): H;
}

const UNTRACKED_REASONS: ReadonlySet<string> = new Set([
  "typing",
  "stream",
  "passthrough",
  "overflow",
]);

let notArmedReported = false;

/** Logs `stapel.analytics NOT ARMED` once per page load, in development. */
function reportNotArmed(): void {
  if (notArmedReported || !devEnabled()) return;
  notArmedReported = true;
  console.info("stapel.analytics NOT ARMED");
}

/** Record one interaction. Never throws outside tests; never blocks. */
function record(
  analytics: Analytics,
  name: string,
  props: Record<string, unknown> | undefined,
  kind: InteractionKind
): unknown {
  try {
    analytics.track(name, { ...props, kind });
    return null;
  } catch (error) {
    return error ?? new Error("stapel.analytics record failed");
  }
}

function settleFailure(name: string, failure: unknown): void {
  if (failure === null) return;
  if (nodeEnv() === "test") throw failure;
  console.error(`stapel.analytics record failed ${name}`, failure);
}

function wrapHandlers<H extends InteractionHandlers>(
  analytics: Analytics | null,
  event: AnyEventDef,
  handlers: H,
  opts: InteractionOptions<AnyEventDef, H> | undefined
): H {
  if (analytics === null) return handlers;
  const out: Record<string, InteractionHandler> = {};
  for (const [name, handler] of Object.entries(handlers)) {
    if (typeof handler !== "function") {
      out[name] = handler;
      continue;
    }
    const kind = opts?.kind ?? interactionKindOf(name);
    const run = handler as (...args: unknown[]) => unknown;
    out[name] = (...args: unknown[]): unknown => {
      const props = opts?.props;
      let failure: unknown = null;
      let resolved: Record<string, unknown> | undefined;
      try {
        resolved =
          typeof props === "function"
            ? (props as (...a: unknown[]) => Record<string, unknown>)(...args)
            : (props as Record<string, unknown> | undefined);
      } catch (error) {
        failure = error;
      }
      if (failure === null) failure = record(analytics, event.name, resolved, kind);
      // Dev-only: a flow.* emission inside this handler is a double count.
      const close = analytics.__trackedScope?.(event.name);
      let result: unknown;
      try {
        result = run(...args);
      } finally {
        close?.();
      }
      settleFailure(event.name, failure);
      return result;
    };
  }
  return out as H;
}

function tag(on: boolean, def: { readonly name: string }, key?: TestIdKey): TestIdProps {
  return on ? { "data-testid": testId(def, key) } : {};
}

/**
 * The interaction seam (interaction canon §2.6). Every user-reactive element
 * goes through one of its forms:
 *
 *   const ix = useInteraction();
 *   <Button {...ix(appealOpened, { onClick: open }, { key: appeal.id, props: { state } })} />
 *   <span {...ix.mark(appealStatus, appeal.id)} />
 *   <button {...ix.flow(signInSubmit, { onClick: submit })} />
 *   <textarea {...ix.untracked(replyDraft, "typing", { onChange })} />
 *   <div {...ix.scroll(appealsListScrolled)} />
 *   useSwipeable(ix.handlers(rowSwiped, { onSwipedLeft: archive }))
 *
 * Without an analytics instance the handlers run unchanged, nothing is
 * recorded, and `stapel.analytics NOT ARMED` is logged once per page load in
 * development; the seam never throws and never delays a handler. Test ids
 * (`data-testid`) appear only while the provider's `testIds` flag is on.
 */
export function useInteraction(): Interaction {
  const analytics = useContext(AnalyticsContext);
  const testIds = useContext(TestIdsContext);
  if (analytics === null) reportNotArmed();
  const samplers = useRef<Map<string, ScrollSampler>>(new Map());

  useEffect(() => {
    const owned = samplers.current;
    return () => {
      for (const sampler of owned.values()) sampler.dispose();
      owned.clear();
    };
  }, []);

  return useMemo(() => {
    const ix = (<E extends AnyEventDef, H extends InteractionHandlers>(
      event: E,
      handlers: H,
      ...rest: InteractionOptionsArg<E, H>
    ): H & TestIdProps => {
      const opts = rest[0] as InteractionOptions<AnyEventDef, H> | undefined;
      return {
        ...wrapHandlers(analytics, event, handlers, opts),
        ...tag(testIds, event, opts?.key),
      };
    }) as Interaction;

    ix.mark = (mark, key) => tag(testIds, mark, key);

    ix.flow = (mark, handlers, opts) => ({ ...handlers, ...tag(testIds, mark, opts?.key) });

    ix.untracked = (mark, reason, handlers, opts) => {
      if (!UNTRACKED_REASONS.has(reason) && devEnabled()) {
        console.warn(`stapel.analytics untracked ${mark.name}: unknown reason "${String(reason)}"`);
      }
      return { ...handlers, ...tag(testIds, mark, opts?.key) };
    };

    ix.scroll = (event, opts) => {
      const id = opts?.key === undefined ? event.name : `${event.name}#${String(opts.key)}`;
      const onScroll = (domEvent: { readonly currentTarget: Element }): void => {
        if (analytics === null) return;
        let sampler = samplers.current.get(id);
        if (sampler === undefined) {
          sampler = createScrollSampler((sample) => {
            const failure = record(analytics, event.name, { ...opts?.props, ...sample }, "scroll");
            if (failure !== null) console.error(`stapel.analytics record failed ${event.name}`, failure);
          });
          samplers.current.set(id, sampler);
        }
        sampler.observe(scrollFraction(domEvent.currentTarget));
      };
      return { onScroll, ...tag(testIds, event, opts?.key) };
    };

    ix.handlers = <E extends AnyEventDef, H extends InteractionHandlers>(
      event: E,
      handlers: H,
      ...rest: InteractionOptionsArg<E, H>
    ): H =>
      wrapHandlers(
        analytics,
        event,
        handlers,
        rest[0] as InteractionOptions<AnyEventDef, H> | undefined
      );

    return ix;
  }, [analytics, testIds]);
}

/**
 * Page scroll for the app shell: one sampler per route (keyed by
 * `location.pathname`), the same sampling as `ix.scroll`. Mount it once, in
 * the shell. No-op without an analytics instance.
 */
export function useScreenScroll(event: AnyEventDef): void {
  const analytics = useContext(AnalyticsContext);
  const name = event.name;
  useEffect(() => {
    if (analytics === null || typeof window === "undefined") return;
    let route: string | null = null;
    let sampler: ScrollSampler | null = null;
    const onScroll = (): void => {
      const path = window.location.pathname;
      if (sampler === null || path !== route) {
        sampler?.dispose();
        route = path;
        sampler = createScrollSampler((sample) => {
          const failure = record(analytics, name, { ...sample }, "scroll");
          if (failure !== null) console.error(`stapel.analytics record failed ${name}`, failure);
        });
      }
      const root = document.scrollingElement ?? document.documentElement;
      sampler.observe(scrollFraction(root));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      sampler?.dispose();
    };
  }, [analytics, name]);
}
