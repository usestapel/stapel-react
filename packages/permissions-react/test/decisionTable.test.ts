/**
 * Every cell of the decision table: purpose × status × stored record — the
 * Kotlin layer's `DecisionTableTest`, same cells, same expected outcomes.
 * The table is written out, not derived, so a changed rule turns exactly its
 * cells red.
 */
import { describe, expect, it } from "vitest";
import { decide, defineScenario, PermissionStatuses, reconcile } from "../src/index.js";
import type { PermissionDecision, PermissionStatus, PromptStep, ScenarioPurpose, ScenarioRecord } from "../src/index.js";

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const now = 1_800_000_000_000;
const ago = (ms: number): number => now - ms;

const records: Record<string, ScenarioRecord> = {
  fresh: { lastShown: {}, asks: 0, deniedShown: 0, never: false },
  askRecent: { lastShown: { ask: ago(1 * HOUR) }, asks: 1, deniedShown: 0, never: false },
  askOld: { lastShown: { ask: ago(25 * HOUR) }, asks: 1, deniedShown: 0, never: false },
  softRecent: {
    lastShown: { ask: ago(30 * HOUR), denied_soft: ago(1 * HOUR) },
    asks: 1,
    deniedShown: 1,
    never: false,
  },
  softOld: {
    lastShown: { ask: ago(50 * HOUR), denied_soft: ago(25 * HOUR) },
    asks: 1,
    deniedShown: 1,
    never: false,
  },
  never: { lastShown: { denied_destructive: ago(50 * HOUR) }, asks: 1, deniedShown: 2, never: true },
  capped: { lastShown: { ask: ago(50 * HOUR) }, asks: 3, deniedShown: 0, never: false },
};

const statuses: Record<string, PermissionStatus> = {
  granted: PermissionStatuses.granted(),
  grantedLimited: PermissionStatuses.granted(["limited_selection"]),
  unsupported: PermissionStatuses.unsupported("not_needed"),
  canAsk: PermissionStatuses.canAsk,
  denied: PermissionStatuses.denied,
  restricted: PermissionStatuses.restricted,
  misconfigured: PermissionStatuses.misconfigured(["secure-context"]),
};

const scenario = (purpose: ScenarioPurpose) => defineScenario({ id: "s", kind: "camera", purpose, maxAsks: 3 });

const show = (step: PromptStep): PermissionDecision => ({ type: "show", step });
const proceed: PermissionDecision = { type: "proceed" };
const cooldown = (step: PromptStep, left: number): PermissionDecision => ({
  type: "suppressed",
  reason: { type: "cooldown", step, until: now + left },
});
const never: PermissionDecision = { type: "suppressed", reason: { type: "never" } };
const capped: PermissionDecision = { type: "suppressed", reason: { type: "max_asks" } };
const restricted: PermissionDecision = { type: "suppressed", reason: { type: "restricted" } };
const misconfigured: PermissionDecision = {
  type: "suppressed",
  reason: { type: "misconfigured", missing: ["secure-context"] },
};
const all = (d: PermissionDecision): PermissionDecision[] => Array.from({ length: 7 }, () => d);

/** Rows: status; columns: record, in the order of `records`. */
const essential: Record<string, PermissionDecision[]> = {
  granted: all(proceed),
  grantedLimited: all(proceed),
  unsupported: all(proceed),
  canAsk: all(show("ask")),
  denied: all(show("denied_soft")),
  restricted: all(restricted),
  misconfigured: all(misconfigured),
};

const opportunistic: Record<string, PermissionDecision[]> = {
  granted: all(proceed),
  grantedLimited: all(proceed),
  unsupported: all(proceed),
  //       fresh        askRecent                  askOld       softRecent   softOld      never  capped
  canAsk: [show("ask"), cooldown("ask", 23 * HOUR), show("ask"), show("ask"), show("ask"), never, capped],
  denied: [
    show("denied_soft"),
    show("denied_soft"),
    show("denied_soft"),
    cooldown("denied_destructive", 23 * HOUR),
    show("denied_destructive"),
    never,
    show("denied_soft"),
  ],
  restricted: all(restricted),
  misconfigured: all(misconfigured),
};

describe("the decision table (ported cell for cell)", () => {
  it("every cell", () => {
    let cells = 0;
    for (const [purpose, table] of [
      ["essential", essential],
      ["opportunistic", opportunistic],
    ] as const) {
      expect(Object.keys(table)).toEqual(Object.keys(statuses));
      for (const [statusName, row] of Object.entries(table)) {
        expect(row).toHaveLength(Object.keys(records).length);
        Object.entries(records).forEach(([recordName, record], i) => {
          const actual = decide(scenario(purpose), statuses[statusName] as PermissionStatus, record, now);
          expect(actual, `${purpose} × ${statusName} × ${recordName}`).toEqual(row[i]);
          cells += 1;
        });
      }
    }
    expect(cells).toBe(2 * 7 * 7);
  });

  it("a refusal in the same request skips the refusal step's cooldown, but not never", () => {
    const opp = scenario("opportunistic");
    expect(decide(opp, PermissionStatuses.denied, records.softRecent as ScenarioRecord, now, true)).toEqual(
      show("denied_destructive")
    );
    expect(decide(opp, PermissionStatuses.denied, records.never as ScenarioRecord, now, true)).toEqual(never);
  });

  it("without an explanation the browser is asked directly; refusal steps still show; the cooldown holds", () => {
    const bare = defineScenario({ id: "bare", kind: "microphone", purpose: "essential", explain: false });
    expect(decide(bare, PermissionStatuses.canAsk, records.fresh as ScenarioRecord, now)).toEqual({ type: "ask_system" });
    expect(decide(bare, PermissionStatuses.denied, records.fresh as ScenarioRecord, now)).toEqual(show("denied_soft"));
    const quiet = defineScenario({ id: "quiet", kind: "notifications", purpose: "opportunistic", explain: false });
    expect(decide(quiet, PermissionStatuses.canAsk, records.fresh as ScenarioRecord, now)).toEqual({ type: "ask_system" });
    expect(decide(quiet, PermissionStatuses.canAsk, records.askRecent as ScenarioRecord, now)).toEqual(
      cooldown("ask", 23 * HOUR)
    );
  });

  it("cooldowns are per scenario and overridable", () => {
    const short = defineScenario({
      id: "short",
      kind: "camera",
      purpose: "opportunistic",
      cooldowns: { ask: 30 * MINUTE },
    });
    expect(decide(short, PermissionStatuses.canAsk, records.askRecent as ScenarioRecord, now)).toEqual(show("ask"));
  });

  it("a grant from outside ends the refusal evolution; ask counts stay", () => {
    const neverRecord = records.never as ScenarioRecord;
    const reset = reconcile(neverRecord, PermissionStatuses.granted());
    expect(reset.deniedShown).toBe(0);
    expect(reset.never).toBe(false);
    expect(reset.lastShown.denied_soft).toBeUndefined();
    expect(reset.lastShown.denied_destructive).toBeUndefined();
    expect(reset.asks).toBe(1);
    expect(decide(scenario("opportunistic"), PermissionStatuses.denied, reset, now)).toEqual(show("denied_soft"));
    expect(reconcile(neverRecord, PermissionStatuses.denied)).toBe(neverRecord);
    expect(reconcile(records.softOld as ScenarioRecord, PermissionStatuses.canAsk)).toBe(records.softOld);
  });
});
