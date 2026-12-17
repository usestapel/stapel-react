// @stapel/analytics/testing: e2e helpers over the interaction seam (canon
// §5.2). No Playwright dependency: `page` is taken structurally, so the same
// helpers serve any driver with `getByTestId` and `evaluate`.
import type { AnalyticsEventKind, AnalyticsProvider } from "@stapel/core";
import { devEnabled } from "./env.js";
import { testId } from "./marks.js";
import { violationLog } from "./violations.js";
import type { TestIdKey } from "./marks.js";

/** One recorded event as the test helpers read it. */
export interface RecordedInteraction {
  readonly name: string;
  readonly props: Record<string, unknown>;
  readonly ts: number;
  /** The facade's event id. */
  readonly id?: string;
  /** The salted user hash, present after `identify` until `reset`. */
  readonly userHash?: string;
  readonly anonId?: string;
  readonly sessionId?: string;
}

/** One entry of {@link MemoryProvider.log}: any accepted call, or a `reset`. */
export interface RecordedCall extends RecordedInteraction {
  readonly kind: AnalyticsEventKind | "reset";
}

/** The in-memory log of {@link memoryProvider}. */
export interface MemoryProvider extends AnalyticsProvider {
  /** Accepted `track` events, oldest first (at most `capacity`). */
  readonly events: readonly RecordedInteraction[];
  /**
   * What a stateful adapter sees, in delivery order: every `track`, `page`
   * and `identify` with its envelope, and each `reset` (name `"reset"`, empty
   * props) where the facade's `reset()` falls in call order, oldest first
   * (at most `capacity`). Filled on delivery (consent granted, then `flush()`
   * or a batch), unlike `events`.
   */
  readonly log: readonly RecordedCall[];
  /** Forget what was recorded. */
  clear(): void;
}

export interface MemoryProviderOptions {
  /** Ring-buffer size; the oldest events go first. Default 1000. */
  readonly capacity?: number;
  /**
   * Expose the log as `window.__stapelInteractions` for e2e helpers. Only in a
   * non-production build; pass the same flag as the provider's `testIds`.
   */
  readonly expose?: boolean;
}

/**
 * An in-memory adapter: keeps every accepted `track` event at capture time
 * (no batching, no consent wait), so a test or a dev panel sees it at once;
 * `log` is filled on delivery. Delivery to the other providers is unaffected.
 */
export function memoryProvider(options: MemoryProviderOptions = {}): MemoryProvider {
  const capacity = Math.max(1, options.capacity ?? 1000);
  const events: RecordedInteraction[] = [];
  const log: RecordedCall[] = [];
  const keep = <T>(list: T[], entry: T): void => {
    list.push(entry);
    if (list.length > capacity) list.splice(0, list.length - capacity);
  };
  if (options.expose === true && devEnabled() && typeof window !== "undefined") {
    (window as unknown as { __stapelInteractions?: RecordedInteraction[] }).__stapelInteractions =
      events;
  }
  return {
    events,
    log,
    clear: () => {
      events.length = 0;
      log.length = 0;
    },
    capture: (event) => {
      const { kind, ...entry } = event;
      if (kind === "track") keep(events, entry);
    },
    reset: () => {
      keep(log, { kind: "reset", name: "reset", props: {}, ts: Date.now() });
    },
    track: (event) => {
      keep(log, event);
    },
  };
}

/** The seam violations collected since the last check, oldest first. */
export function violations(): readonly string[] {
  return [...violationLog()];
}

/** Forget the collected seam violations. */
export function clearViolations(): void {
  violationLog().length = 0;
}

/**
 * Throw when the seam reported a violation (an undeclared or free-text
 * prop, two counting handlers, a per-keystroke record, an unknown untracked
 * reason) since the last check; the log is cleared either way. A violation
 * inside a React event handler never reaches the test as an exception, so
 * call this at the end of a test, or install {@link failOnViolations}.
 */
export function expectNoViolations(): void {
  const found = violationLog().splice(0);
  if (found.length > 0) {
    throw new Error(
      `stapel.analytics: ${String(found.length)} seam violation(s):\n${found.map((v) => `  - ${v}`).join("\n")}`
    );
  }
}

/**
 * Fail every test that leaves a seam violation behind. One line in a vitest
 * or jest setup file: `failOnViolations(afterEach)`.
 */
export function failOnViolations(afterEach: (fn: () => void) => unknown): void {
  afterEach(expectNoViolations);
}

/** The part of a locator `act` performs on by default. */
export interface ActLocator {
  click(): Promise<unknown>;
}

/** The part of a page the helpers use (a Playwright `Page` fits). */
export interface TestPage<L = ActLocator> {
  getByTestId(id: string): L;
  evaluate(fn: () => unknown): Promise<unknown>;
}

/** A declaration the helpers locate by: an event or a mark. */
export interface Declared {
  readonly name: string;
  readonly kind?: "mark";
}

/** The test id of a declaration (`name` or `name#key`). */
export function tid(def: Declared, key?: TestIdKey): string {
  return testId(def, key);
}

/** One line of `coverage.jsonl`. */
export interface CoverageLine {
  readonly scenario: string;
  readonly variant: string;
  readonly id: string;
  readonly kind: "event" | "mark";
}

/** The scenario a page is running, set by {@link bindScenario}. */
export interface ScenarioBinding {
  readonly scenario: string;
  readonly variant: string;
}

const bindings = new WeakMap<object, ScenarioBinding>();

/** Attribute every following `act` / `see` on `page` to a scenario variant. */
export function bindScenario(page: object, binding: ScenarioBinding): void {
  bindings.set(page, binding);
}

function processEnv(): Record<string, string | undefined> {
  return (
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
  );
}

/** Where coverage lines go: `$STAPEL_UICANON_COVERAGE` or `build/ui-canon/coverage.jsonl`. */
export function coveragePath(): string {
  return processEnv()["STAPEL_UICANON_COVERAGE"] ?? "build/ui-canon/coverage.jsonl";
}

interface NodeFs {
  mkdir(path: string, options: { recursive: boolean }): Promise<unknown>;
  appendFile(path: string, data: string): Promise<void>;
}

/** Append one line to the coverage file (Node only). */
export async function writeCoverage(line: CoverageLine): Promise<void> {
  const fsModule = "node:fs/promises";
  const fs = (await import(/* @vite-ignore */ fsModule)) as NodeFs;
  const path = coveragePath();
  const slash = path.lastIndexOf("/");
  if (slash > 0) await fs.mkdir(path.slice(0, slash), { recursive: true });
  await fs.appendFile(path, `${JSON.stringify(line)}\n`);
}

async function cover(page: object, def: Declared): Promise<void> {
  const binding = bindings.get(page);
  if (binding === undefined) return;
  await writeCoverage({
    scenario: binding.scenario,
    variant: binding.variant,
    id: def.name,
    kind: def.kind === "mark" ? "mark" : "event",
  });
}

/** Names recorded so far, from `window.__stapelInteractions`. */
async function recordedNames(page: TestPage<unknown>): Promise<readonly string[]> {
  const names = await page.evaluate(() => {
    const log = (window as unknown as { __stapelInteractions?: { name: string }[] })
      .__stapelInteractions;
    return log === undefined ? null : log.map((entry) => entry.name);
  });
  if (!Array.isArray(names)) {
    throw new Error(
      "stapel act: window.__stapelInteractions is absent; the app needs " +
        "memoryProvider({ expose: true }) from @stapel/analytics/testing in a non-production build and <StapelProvider testIds>"
    );
  }
  return names as string[];
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export interface ActOptions<L> {
  /** Instance key of the element. */
  readonly key?: TestIdKey;
  /** What to do with the located element. Default: `click()`. */
  readonly perform?: (locator: L) => Promise<unknown>;
  /** How long to wait for the first record, ms. Default 5000. */
  readonly timeoutMs?: number;
  /**
   * After the first record, how long to keep watching for a second one (a
   * double count fires a little later: an async submit, a second handler),
   * ms. Default 300.
   */
  readonly settleMs?: number;
}

/**
 * Locate the element of `event` by test id, perform (default: click), wait
 * for the record and a settle window after it, and assert the event was
 * recorded exactly once. Returns the locator.
 */
export async function act<L = ActLocator>(
  page: TestPage<L>,
  event: Declared,
  opts: ActOptions<L> = {}
): Promise<L> {
  const id = testId(event, opts.key);
  const count = (names: readonly string[]): number =>
    names.filter((name) => name === event.name).length;
  const before = count(await recordedNames(page));
  const locator = page.getByTestId(id);
  if (opts.perform !== undefined) {
    await opts.perform(locator);
  } else {
    await (locator as unknown as ActLocator).click();
  }
  const deadline = Date.now() + (opts.timeoutMs ?? 5000);
  let now = count(await recordedNames(page));
  while (now === before && Date.now() < deadline) {
    await sleep(50);
    now = count(await recordedNames(page));
  }
  if (now > before) {
    await sleep(opts.settleMs ?? 300);
    now = count(await recordedNames(page));
  }
  if (now - before !== 1) {
    throw new Error(
      `stapel act ${id}: expected exactly one new "${event.name}" record, got ${String(now - before)}`
    );
  }
  await cover(page, event);
  return locator;
}

/** Locate a mark (or an event's element) by test id. */
export async function see<L>(page: TestPage<L>, mark: Declared, key?: TestIdKey): Promise<L> {
  await cover(page, mark);
  return page.getByTestId(testId(mark, key));
}

/** A parsed scenario entry (canon §5.1), the fields the title needs. */
export interface ScenarioEntry {
  readonly id: string;
  readonly title: string;
  readonly tags?: readonly string[];
  readonly variants?: readonly string[];
}

/** Playwright's `test(title, details, body)` details. */
export interface ScenarioDetails {
  readonly tag: string[];
  readonly annotation: { type: string; description: string }[];
}

/**
 * The `[title, details]` pair of one scenario variant: the title starts with
 * the id (`KEY-17-S04`, or `KEY-17-S04.phone` for a variant after the first).
 */
export function scenario(def: ScenarioEntry, variant?: string): [string, ScenarioDetails] {
  const suffixed =
    variant !== undefined && variant !== (def.variants?.[0] ?? variant)
      ? `${def.id}.${variant}`
      : def.id;
  return [
    `${suffixed} ${def.title}`,
    {
      tag: (def.tags ?? []).map((tagName) => `@${tagName}`),
      annotation: [{ type: "scenario", description: suffixed }],
    },
  ];
}
