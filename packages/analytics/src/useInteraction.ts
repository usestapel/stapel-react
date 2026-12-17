import { useContext, useEffect, useLayoutEffect, useRef } from "react";
import { AnalyticsContext, TestIdsContext } from "@stapel/core";
import type {
  Analytics,
  AnyEventDef,
  EventProps,
  InteractionKind,
  MarkDef,
  PropSpec,
} from "@stapel/core";
import { devEnabled, nodeEnv } from "./env.js";
import { interactionKindOf } from "./interactionKinds.js";
import { INTERACTION_NAME_RE, safeTestId } from "./marks.js";
import { recordViolation } from "./violations.js";
import type { TestIdKey } from "./marks.js";
import { createScrollSampler, scrollExtent, scrollPosition } from "./scrollSampler.js";
import type { ScrollGeometry, ScrollSampler } from "./scrollSampler.js";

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

/**
 * An event the seam accepts: any event whose props are all closed (oneOf,
 * id, number, boolean). `defineEvent` names free-text props in a phantom;
 * an event with one is refused at compile time.
 */
export type SeamEvent = AnyEventDef & { readonly __freeText?: never };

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

/** Options of the tag-only forms. */
export interface TagOptions {
  readonly key?: TestIdKey;
}

/** Options of `ix.field(…)`: static props only — a field's value never travels. */
export interface FieldOptions<E extends AnyEventDef> {
  readonly key?: TestIdKey;
  readonly props?: EventProps<E>;
}

/** What `ix.field(…)` returns: spread it on the text field. */
export interface FieldProps extends TestIdProps {
  readonly onChange: (...args: never[]) => unknown;
  readonly onFocus: (...args: never[]) => unknown;
  readonly onBlur: (...args: never[]) => unknown;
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
  /**
   * Record `event` once per call of the ONE counting handler given; tag the
   * element. A second handler is a double count: it is reported and passed
   * through unrecorded.
   */
  <E extends SeamEvent, H extends InteractionHandlers>(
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
  /**
   * A text field: tag always, one `edit` record when focus leaves a field
   * that changed, never per keystroke and never the value.
   */
  field<E extends SeamEvent>(
    event: E,
    handlers?: {
      readonly onChange?: InteractionHandler;
      readonly onFocus?: InteractionHandler;
      readonly onBlur?: InteractionHandler;
    },
    opts?: FieldOptions<E>
  ): FieldProps;
  /** Sampled scroll depth of the element (settle 150 ms, 25/50/75/100 %). */
  scroll<E extends SeamEvent>(event: E, opts?: ScrollOptions<E>): ScrollProps;
  /**
   * Wrapped handlers only, for a hook's options object. Several handlers are
   * allowed: each must be a distinct act (swipe left / swipe right).
   */
  handlers<E extends SeamEvent, H extends InteractionHandlers>(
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

const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  "",
  "text",
  "search",
  "email",
  "password",
  "tel",
  "url",
  "number",
]);

let notArmedReported = false;
let ssrChecked = false;
const reported = new Set<string>();

/** Logs `stapel.analytics NOT ARMED` once per page load, in development. */
function reportNotArmed(): void {
  if (notArmedReported || !devEnabled()) return;
  notArmedReported = true;
  console.info("stapel.analytics NOT ARMED");
}

/**
 * A violation of the seam's contract. Outside production it is collected
 * for `@stapel/analytics/testing` (`expectNoViolations`, `failOnViolations`:
 * a throw inside a React event handler alone would not fail a test). Under
 * `NODE_ENV=test` it also throws; otherwise it is logged once per message in
 * development and swallowed: the seam never throws in an app and never
 * blocks a handler.
 */
function violation(message: string): void {
  if (devEnabled()) recordViolation(message);
  if (nodeEnv() === "test") throw new Error(message);
  if (!devEnabled() || reported.has(message)) return;
  reported.add(message);
  console.error(message);
}

type Fn = (...args: unknown[]) => unknown;

function isTextEntry(target: unknown): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement || target.isContentEditable) return true;
  return (
    target instanceof HTMLInputElement &&
    TEXT_INPUT_TYPES.has((target.getAttribute("type") ?? "").toLowerCase())
  );
}

/** Is the first handler argument a change event of a text field? */
function typedIntoField(args: readonly unknown[]): boolean {
  const first = args[0];
  return (
    typeof first === "object" &&
    first !== null &&
    "target" in first &&
    isTextEntry((first as { target: unknown }).target)
  );
}

function specAccepts(spec: PropSpec<unknown>, value: unknown): string | null {
  if (typeof value === "object" && value !== null) return "objects and arrays are not props";
  if (spec.type === "number") return typeof value === "number" && Number.isFinite(value) ? null : "not a finite number";
  if (spec.type === "boolean") return typeof value === "boolean" ? null : "not a boolean";
  if (typeof value !== "string") return "not a string";
  if (spec.options !== undefined) return spec.options.includes(value) ? null : "not one of the declared options";
  if (spec.pattern !== undefined) return new RegExp(spec.pattern).test(value) ? null : `does not match ${spec.pattern}`;
  return "a free-text string prop: the seam records only oneOf, id, number and boolean props";
}

/**
 * Structural privacy (canon §2.4): keep only declared props whose value fits
 * the declaration. Anything else is dropped and reported.
 */
function seamProps(
  event: AnyEventDef,
  props: Record<string, unknown> | undefined
): { clean: Record<string, unknown>; problems: string[] } {
  const clean: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined) continue;
    const spec = Object.hasOwn(event.props, key) ? event.props[key] : undefined;
    const reason =
      key === "kind"
        ? "the prop name kind is reserved"
        : spec === undefined
          ? "not declared by the event"
          : specAccepts(spec, value);
    if (reason === null) {
      clean[key] = value;
      if (typeof value === "number" && Number.isInteger(value) && Math.abs(value) >= 1_000_000) {
        devWarn(
          `stapel.analytics ${event.name} ${key}: an integer of 7+ digits looks like a phone, card or account number; ` +
            "record a bucket or an id instead"
        );
      }
    } else problems.push(`stapel.analytics seam rejected ${event.name} ${key}: ${reason}`);
  }
  return { clean, problems };
}

/** Record one interaction; returns the contract violations to report. */
function record(
  analytics: Analytics,
  event: AnyEventDef,
  props: Record<string, unknown> | undefined,
  kind: InteractionKind
): string[] {
  const { clean, problems } = seamProps(event, props);
  try {
    analytics.track(event.name, { ...clean, kind });
  } catch (error) {
    problems.push(`stapel.analytics record failed ${event.name}: ${String(error)}`);
  }
  return problems;
}

function report(problems: readonly string[]): void {
  for (const problem of problems) violation(problem);
}

/** A development-only warning, once per message; never throws. */
function devWarn(message: string): void {
  if (!devEnabled() || reported.has(message)) return;
  reported.add(message);
  console.warn(message);
}

/** A development-only error that never throws (odd test-id keys). */
function devError(message: string): void {
  if (!devEnabled() || reported.has(message)) return;
  reported.add(message);
  console.error(message);
}

interface HandlerSlot {
  analytics: Analytics;
  event: AnyEventDef;
  handler: Fn;
  props: unknown;
  kind: InteractionKind;
  name: string;
  wrapper: Fn;
}

interface FieldSlot {
  analytics: Analytics;
  event: AnyEventDef;
  props: Record<string, unknown> | undefined;
  handlers: { onChange?: Fn; onFocus?: Fn; onBlur?: Fn };
  changed: boolean;
  wrappers: FieldProps;
}

interface ScrollSlot {
  analytics: Analytics;
  event: AnyEventDef;
  props: Record<string, unknown> | undefined;
  element: Element | null;
  sampler: ScrollSampler | null;
  onScroll: (event: { readonly currentTarget: Element }) => void;
}

type Slot = HandlerSlot | FieldSlot | ScrollSlot;

/**
 * One render's view of the slots. A render reads the committed slots and
 * creates new ones privately; the changes reach the shared map only in the
 * layout effect of a COMMITTED render, so a render React discards (a
 * suspended transition, an error) never re-points the handlers the visible
 * UI calls. Slots the committed render did not touch are dropped there: a
 * paged list does not grow the map.
 */
interface Frame {
  readonly touched: Map<string, { slot: Slot; apply: () => void }>;
  committed: boolean;
}

function disposeSlot(slot: Slot): void {
  if ("sampler" in slot) {
    slot.sampler?.dispose();
    slot.sampler = null;
    slot.element = null;
  }
}

/** @internal Test hook: the live slot count of the seam that returned `ix`. */
const slotCounts = new WeakMap<object, () => number>();

/** @internal The number of live handler/field/scroll slots behind `ix` (tests). */
export function liveSlotCount(ix: Interaction): number {
  return slotCounts.get(ix)?.() ?? 0;
}

function invoke(slot: HandlerSlot, args: unknown[]): unknown {
  const { analytics, event, props, kind, name } = slot;
  const problems: string[] = [];
  if (name === "onChange" && typedIntoField(args)) {
    problems.push(
      `stapel.analytics ${event.name}: onChange of a text field records per keystroke; use ix.field(event, { onChange })`
    );
  } else {
    let resolved: Record<string, unknown> | undefined;
    try {
      resolved =
        typeof props === "function"
          ? ((props as Fn)(...args) as Record<string, unknown>)
          : (props as Record<string, unknown> | undefined);
    } catch (error) {
      problems.push(`stapel.analytics props of ${event.name} threw: ${String(error)}`);
    }
    problems.push(...record(analytics, event, resolved, kind));
  }
  // Dev-only: a flow.* emission inside this handler is a double count.
  const close = analytics.__trackedScope?.(event.name);
  let result: unknown;
  try {
    result = slot.handler(...args);
  } finally {
    close?.();
  }
  // Reported after the handler ran: a violation never stops the act.
  report(problems);
  return result;
}

/** Shell of the SSR check: a server that tagged while this client does not. */
function checkServerTags(testIds: boolean): void {
  if (ssrChecked || testIds || !devEnabled() || typeof document === "undefined") return;
  ssrChecked = true;
  for (const element of document.querySelectorAll("[data-testid]")) {
    const id = (element.getAttribute("data-testid") ?? "").split("#")[0] ?? "";
    if (INTERACTION_NAME_RE.test(id)) {
      console.warn(
        `stapel test ids: the page carries seam test id "${id}" but this client renders with testIds off; ` +
          "server and client must read the same build-time flag"
      );
      return;
    }
  }
}

/**
 * The interaction seam (interaction canon §2.6). Every user-reactive element
 * goes through one of its forms:
 *
 *   const ix = useInteraction();
 *   <Button {...ix(appealOpened, { onClick: open }, { key: appeal.id, props: { state } })} />
 *   <span {...ix.mark(appealStatus, appeal.id)} />
 *   <button {...ix.flow(signInSubmit, { onClick: submit })} />
 *   <Input {...ix.field(replyEdited, { onChange })} />
 *   <div {...ix.scroll(appealsListScrolled)} />
 *   useSwipeable(ix.handlers(rowSwiped, { onSwipedLeft: archive }))
 *
 * The handlers it returns keep their identity across renders (memo children
 * and effects keyed on them stay put) and always call the latest handler.
 * Without an analytics instance the handlers are returned unchanged, nothing
 * is recorded, and `stapel.analytics NOT ARMED` is logged once per page load
 * in development. Outside `NODE_ENV=test` the seam never throws and never
 * delays a handler; under test a contract violation (an undeclared or
 * free-text prop, two counting handlers, per-keystroke recording) throws.
 * Test ids (`data-testid`) appear only while the provider's `testIds` is on.
 */
export function useInteraction(): Interaction {
  const analytics = useContext(AnalyticsContext);
  const testIds = useContext(TestIdsContext);
  if (analytics === null) reportNotArmed();
  const slotsRef = useRef<Map<string, Slot> | null>(null);
  const frame: Frame = { touched: new Map(), committed: false };

  useEffect(() => {
    checkServerTags(testIds);
  }, [testIds]);

  useLayoutEffect(() => {
    slotsRef.current ??= new Map();
    const all = slotsRef.current;
    for (const [id, { slot, apply }] of frame.touched) {
      all.set(id, slot);
      apply();
    }
    for (const [id, slot] of all) {
      if (!frame.touched.has(id)) {
        disposeSlot(slot);
        all.delete(id);
      }
    }
    frame.committed = true;
  });

  useEffect(
    () => () => {
      for (const slot of slotsRef.current?.values() ?? []) disposeSlot(slot);
    },
    []
  );

  // Occurrences of one slot base within this render: two rows of a list that
  // share an event and no key get distinct, position-stable slots.
  const counts = new Map<string, number>();
  const slotId = (base: string): string => {
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    return `${base}|${String(n)}`;
  };
  /**
   * The slot `id` for this render: the committed one, or `create()`. `apply`
   * points it at this render's handlers once the render commits; `ix`
   * called after the commit (a child's render, an effect) applies at once.
   */
  const claim = <S extends Slot>(id: string, create: () => S, apply: (slot: S) => void): S => {
    const known = slotsRef.current?.get(id) ?? frame.touched.get(id)?.slot;
    const slot = (known as S | undefined) ?? create();
    if (frame.committed) {
      slotsRef.current ??= new Map();
      slotsRef.current.set(id, slot);
      apply(slot);
    } else {
      frame.touched.set(id, {
        slot,
        apply: () => {
          apply(slot);
        },
      });
    }
    return slot;
  };
  const tag = (def: { readonly name: string }, key?: TestIdKey): TestIdProps =>
    testIds ? { "data-testid": safeTestId(def, key, devError) } : {};

  const wrap = <H extends InteractionHandlers>(
    form: string,
    event: AnyEventDef,
    handlers: H,
    opts: InteractionOptions<AnyEventDef, H> | undefined,
    single: boolean
  ): H => {
    if (analytics === null) return handlers;
    const out: Record<string, InteractionHandler> = {};
    let counted = 0;
    for (const [name, handler] of Object.entries(handlers)) {
      if (typeof handler !== "function") {
        out[name] = handler;
        continue;
      }
      counted += 1;
      if (single && counted > 1) {
        violation(
          `stapel.analytics ${event.name}: one counting handler per ix(…) call; ${name} is passed through unrecorded`
        );
        out[name] = handler;
        continue;
      }
      const id = slotId(`${form}|${event.name}|${String(opts?.key ?? "")}|${name}`);
      const kind = opts?.kind ?? interactionKindOf(name);
      const props = opts?.props;
      const slot = claim<HandlerSlot>(
        id,
        () => {
          const created: HandlerSlot = {
            analytics,
            event,
            handler: handler as Fn,
            props,
            kind,
            name,
            wrapper: (...args: unknown[]) => invoke(created, args),
          };
          return created;
        },
        (s) => {
          s.analytics = analytics;
          s.event = event;
          s.handler = handler as Fn;
          s.props = props;
          s.kind = kind;
        }
      );
      out[name] = slot.wrapper as InteractionHandler;
    }
    return out as H;
  };

  const ix = (<E extends SeamEvent, H extends InteractionHandlers>(
    event: E,
    handlers: H,
    ...rest: InteractionOptionsArg<E, H>
  ): H & TestIdProps => {
    const opts = rest[0] as InteractionOptions<AnyEventDef, H> | undefined;
    return { ...wrap("ix", event, handlers, opts, true), ...tag(event, opts?.key) };
  }) as Interaction;

  ix.mark = (mark, key) => tag(mark, key);

  ix.flow = (mark, handlers, opts) => ({ ...handlers, ...tag(mark, opts?.key) });

  ix.untracked = (mark, reason, handlers, opts) => {
    if (!UNTRACKED_REASONS.has(reason)) {
      violation(`stapel.analytics untracked ${mark.name}: unknown reason "${String(reason)}"`);
    }
    return { ...handlers, ...tag(mark, opts?.key) };
  };

  ix.field = (event, handlers = {}, opts) => {
    const id = slotId(`field|${event.name}|${String(opts?.key ?? "")}`);
    const given = handlers as FieldSlot["handlers"];
    if (analytics === null) {
      const pass = (name: keyof FieldSlot["handlers"]) => (...args: unknown[]) => given[name]?.(...args);
      return { onChange: pass("onChange"), onFocus: pass("onFocus"), onBlur: pass("onBlur"), ...tag(event, opts?.key) };
    }
    const props = opts?.props as Record<string, unknown> | undefined;
    const slot = claim<FieldSlot>(id, () => {
      const created: FieldSlot = {
        analytics,
        event,
        props,
        handlers: given,
        changed: false,
        wrappers: {
          onChange: (...args: unknown[]) => {
            created.changed = true;
            return created.handlers.onChange?.(...args);
          },
          onFocus: (...args: unknown[]) => {
            created.changed = false;
            return created.handlers.onFocus?.(...args);
          },
          onBlur: (...args: unknown[]) => {
            let problems: string[] = [];
            if (created.changed) {
              created.changed = false;
              problems = record(created.analytics, created.event, created.props, "edit");
            }
            const result = created.handlers.onBlur?.(...args);
            report(problems);
            return result;
          },
        },
      };
      return created;
    }, (s) => {
      s.analytics = analytics;
      s.event = event;
      s.props = props;
      s.handlers = given;
    });
    return { ...slot.wrappers, ...tag(event, opts?.key) };
  };

  ix.scroll = (event, opts) => {
    const id = slotId(`scroll|${event.name}|${String(opts?.key ?? "")}`);
    if (analytics === null) return { onScroll: () => undefined, ...tag(event, opts?.key) };
    const props = opts?.props as Record<string, unknown> | undefined;
    const slot = claim<ScrollSlot>(id, () => {
      const created: ScrollSlot = {
        analytics,
        event,
        props,
        element: null,
        sampler: null,
        onScroll: (domEvent) => {
          const element = domEvent.currentTarget;
          // A new element is a new appearance of the container: new sampler.
          if (created.sampler === null || created.element !== element) {
            created.sampler?.dispose();
            created.element = element;
            created.sampler = createScrollSampler((sample) => {
              report(record(created.analytics, created.event, { ...created.props, ...sample }, "scroll"));
            });
          }
          const geometry = element as unknown as ScrollGeometry;
          created.sampler.observe(scrollPosition(geometry), () => scrollExtent(geometry));
        },
      };
      return created;
    }, (s) => {
      s.analytics = analytics;
      s.event = event;
      s.props = props;
    });
    return { onScroll: slot.onScroll, ...tag(event, opts?.key) };
  };

  ix.handlers = <E extends SeamEvent, H extends InteractionHandlers>(
    event: E,
    handlers: H,
    ...rest: InteractionOptionsArg<E, H>
  ): H =>
    wrap("handlers", event, handlers, rest[0] as InteractionOptions<AnyEventDef, H> | undefined, false);

  slotCounts.set(ix, () => slotsRef.current?.size ?? 0);
  return ix;
}

/**
 * Page scroll for the app shell: one sampler per route (keyed by
 * `location.pathname`), the same sampling as `ix.scroll`. A settle pending
 * when the route changes is discarded, never recorded under the next route.
 * Mount it once, in the shell. No-op without an analytics instance.
 */
export function useScreenScroll(event: SeamEvent): void {
  const analytics = useContext(AnalyticsContext);
  const eventRef = useRef(event);
  useEffect(() => {
    eventRef.current = event;
  });
  useEffect(() => {
    if (analytics === null || typeof window === "undefined") return;
    let route: string | null = null;
    let sampler: ScrollSampler | null = null;
    const root = (): ScrollGeometry =>
      (document.scrollingElement ?? document.documentElement) as unknown as ScrollGeometry;
    const onScroll = (): void => {
      const path = window.location.pathname;
      if (sampler === null || path !== route) {
        sampler?.dispose();
        const owner = path;
        route = path;
        sampler = createScrollSampler((sample) => {
          if (window.location.pathname !== owner) return;
          report(record(analytics, eventRef.current, { ...sample }, "scroll"));
        });
      }
      sampler.observe(scrollPosition(root()), () => scrollExtent(root()));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      sampler?.dispose();
    };
  }, [analytics]);
}
