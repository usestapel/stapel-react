import type { PermissionScenario, PromptStep } from "./scenario.js";
import { lastDeniedShown } from "./state.js";
import type { ScenarioRecord } from "./state.js";
import { allowsUse } from "./status.js";
import type { PermissionStatus } from "./status.js";

/** Why nothing was shown. */
export type SuppressReason =
  /** The step was shown less than its cooldown ago; `until` is when it may show again (epoch ms). */
  | { readonly type: "cooldown"; readonly step: PromptStep; readonly until: number }
  /** The person chose "don't show again" for this scenario. */
  | { readonly type: "never" }
  /** The ask step reached the scenario's `maxAsks`. */
  | { readonly type: "max_asks" }
  /** A policy blocks the permission: nothing the person can change. */
  | { readonly type: "restricted" }
  /** The app is not set up for the kind (an insecure origin). */
  | { readonly type: "misconfigured"; readonly missing: readonly string[] }
  /** A nudge came while another prompt was on screen or waiting: nudges never stack. */
  | { readonly type: "busy" }
  /** No host is mounted to draw an opportunistic prompt. */
  | { readonly type: "no_host" };

/** What the layer does for a scenario now ({@link decide}). */
export type PermissionDecision =
  /** Show our prompt. */
  | { readonly type: "show"; readonly step: PromptStep }
  /** Ask the browser directly, with no own prompt before it (`explain: false`). */
  | { readonly type: "ask_system" }
  /** Nothing to ask: the permission allows use. */
  | { readonly type: "proceed" }
  /** Show nothing now. */
  | { readonly type: "suppressed"; readonly reason: SuppressReason };

const PROCEED: PermissionDecision = { type: "proceed" };

function show(step: PromptStep): PermissionDecision {
  return { type: "show", step };
}

function suppressed(reason: SuppressReason): PermissionDecision {
  return { type: "suppressed", reason };
}

function cooling(
  step: PromptStep,
  last: number | null | undefined,
  scenario: PermissionScenario,
  now: number
): PermissionDecision | null {
  if (last === null || last === undefined) return null;
  const until = last + scenario.cooldowns[step];
  return now < until ? suppressed({ type: "cooldown", step, until }) : null;
}

/**
 * The decision machine: pure, no clock, no storage — a port of the Kotlin
 * layer's `decide`, cell for cell (`test/decisionTable.test.ts` is its
 * `DecisionTableTest`).
 *
 * - granted / unsupported → proceed.
 * - misconfigured / restricted → suppressed with that reason.
 * - can_ask: essential → show ask (or ask_system without an explanation);
 *   opportunistic → the same unless "never", the ask cap, or the ask step's
 *   own cooldown since it was last shown. Never shown = shown at once.
 * - denied: essential → denied_soft, always; opportunistic → soft the first
 *   time, destructive after, each waiting its cooldown since the last refusal
 *   step (ignored when `afterRefusal`: the refusal step that continues a
 *   browser refusal in the same request), never after "never".
 *
 * @param record the scenario's record, already {@link reconcile}d with `status`.
 * @param afterRefusal the browser refused in this very request.
 */
export function decide(
  scenario: PermissionScenario,
  status: PermissionStatus,
  record: ScenarioRecord,
  now: number,
  afterRefusal = false
): PermissionDecision {
  const opportunistic = scenario.purpose === "opportunistic";
  switch (status.type) {
    case "granted":
    case "unsupported":
      return PROCEED;
    case "misconfigured":
      return suppressed({ type: "misconfigured", missing: status.missing });
    case "restricted":
      return suppressed({ type: "restricted" });
    case "can_ask": {
      const ask: PermissionDecision = scenario.explain ? show("ask") : { type: "ask_system" };
      if (!opportunistic) return ask;
      if (record.never) return suppressed({ type: "never" });
      if (scenario.maxAsks !== null && record.asks >= scenario.maxAsks) {
        return suppressed({ type: "max_asks" });
      }
      return cooling("ask", record.lastShown.ask, scenario, now) ?? ask;
    }
    case "denied": {
      if (!opportunistic) return show("denied_soft");
      if (record.never) return suppressed({ type: "never" });
      const step: PromptStep = record.deniedShown === 0 ? "denied_soft" : "denied_destructive";
      if (!afterRefusal) {
        const cool = cooling(step, lastDeniedShown(record), scenario, now);
        if (cool !== null) return cool;
      }
      return show(step);
    }
  }
}

/**
 * A permission that allows use again (turned on in the site settings,
 * outside the layer) ends the refusal evolution: the next refusal starts
 * soft, "never" is forgotten. Ask counts are kept.
 */
export function reconcile(record: ScenarioRecord, status: PermissionStatus): ScenarioRecord {
  if (!allowsUse(status)) return record;
  if (record.deniedShown === 0 && !record.never && lastDeniedShown(record) === null) return record;
  const lastShown = { ...record.lastShown };
  delete lastShown.denied_soft;
  delete lastShown.denied_destructive;
  return { ...record, deniedShown: 0, never: false, lastShown };
}
