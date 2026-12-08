import { createRepository } from "@stapel/core";
import { isPermissionId } from "./kinds.js";
import type { PermissionKind } from "./kinds.js";
import { PROMPT_STEPS } from "./scenario.js";
import type { PermissionScenario, PromptStep } from "./scenario.js";
import type { SystemAnswer } from "./status.js";

/** What one scenario remembers. Times are epoch milliseconds. */
export interface ScenarioRecord {
  /** When each step was last shown. */
  readonly lastShown: Readonly<Partial<Record<PromptStep, number>>>;
  /** How many times the ask step was shown (for `maxAsks`). */
  readonly asks: number;
  /** How many times a refusal step was shown (0 → soft next, more → destructive). */
  readonly deniedShown: number;
  /** The person chose "don't show again" (this scenario only). */
  readonly never: boolean;
}

/** A record of a scenario that was never shown. */
export const EMPTY_RECORD: ScenarioRecord = { lastShown: {}, asks: 0, deniedShown: 0, never: false };

/** The latest of the refusal steps' `lastShown`, or null. */
export function lastDeniedShown(record: ScenarioRecord): number | null {
  const soft = record.lastShown.denied_soft;
  const destructive = record.lastShown.denied_destructive;
  if (soft === undefined) return destructive ?? null;
  if (destructive === undefined) return soft;
  return Math.max(soft, destructive);
}

/** `record` after `step` was shown `at`. */
export function recordShown(record: ScenarioRecord, step: PromptStep, at: number): ScenarioRecord {
  return {
    ...record,
    lastShown: { ...record.lastShown, [step]: at },
    asks: step === "ask" ? record.asks + 1 : record.asks,
    deniedShown: step === "ask" ? record.deniedShown : record.deniedShown + 1,
  };
}

/**
 * The persisted half of the layer: per scenario its record, per kind the
 * browser's last refusal.
 */
export interface PermissionPromptState {
  /** Records by scenario id. */
  readonly scenarios: Readonly<Record<string, ScenarioRecord>>;
  /** The browser's last refusal by kind id; absent = never asked, or granted since. */
  readonly answers: Readonly<Record<string, SystemAnswer>>;
}

/** Nothing remembered. */
export const EMPTY_PROMPT_STATE: PermissionPromptState = { scenarios: {}, answers: {} };

/** The record of `scenario` in `state`, empty when it was never shown. */
export function recordOf(state: PermissionPromptState, scenario: PermissionScenario): ScenarioRecord {
  return state.scenarios[scenario.id] ?? EMPTY_RECORD;
}

/** `state` with `record` for `scenario`. */
export function withRecord(
  state: PermissionPromptState,
  scenario: PermissionScenario,
  record: ScenarioRecord
): PermissionPromptState {
  return { ...state, scenarios: { ...state.scenarios, [scenario.id]: record } };
}

/** `state` with the browser's `answer` for `kind`; null forgets it. */
export function withAnswer(
  state: PermissionPromptState,
  kind: PermissionKind,
  answer: SystemAnswer | null
): PermissionPromptState {
  const answers = Object.fromEntries(Object.entries(state.answers).filter(([k]) => k !== kind));
  if (answer !== null) answers[kind] = answer;
  return { ...state, answers };
}

const FORMAT = "stapel.permissions 1";

/**
 * The text form a store keeps — the same format as the Kotlin layer's
 * `PermissionPromptState.encode`, so a state written by one is read by the
 * other (a wasm build sharing an origin, a migration).
 */
export function encodePromptState(state: PermissionPromptState): string {
  const lines = [FORMAT];
  for (const kind of Object.keys(state.answers).sort()) {
    lines.push(`a ${kind} ${state.answers[kind] === "final" ? "final" : "may"}`);
  }
  for (const id of Object.keys(state.scenarios).sort()) {
    const r = state.scenarios[id] ?? EMPTY_RECORD;
    let line = `s ${id}`;
    for (const step of PROMPT_STEPS) {
      const at = r.lastShown[step];
      if (at !== undefined) line += ` ${step}=${String(at)}`;
    }
    line += ` asks=${String(r.asks)} denied=${String(r.deniedShown)} never=${r.never ? "1" : "0"}`;
    lines.push(line);
  }
  return `${lines.join("\n")}\n`;
}

function int(value: string): number | null {
  return /^-?[0-9]+$/.test(value) ? Number(value) : null;
}

function decodeRecord(fields: readonly string[]): ScenarioRecord {
  let record: ScenarioRecord = EMPTY_RECORD;
  for (const field of fields) {
    const at = field.indexOf("=");
    if (at < 0) continue;
    const key = field.slice(0, at);
    const value = field.slice(at + 1);
    const step = PROMPT_STEPS.find((s) => s === key);
    const n = int(value);
    if (step !== undefined) {
      if (n !== null) record = { ...record, lastShown: { ...record.lastShown, [step]: n } };
    } else if (key === "asks") {
      if (n !== null) record = { ...record, asks: Math.max(0, n) };
    } else if (key === "denied") {
      if (n !== null) record = { ...record, deniedShown: Math.max(0, n) };
    } else if (key === "never") {
      record = { ...record, never: value === "1" };
    }
  }
  return record;
}

/** Reads {@link encodePromptState}'s form; anything unreadable is skipped, never thrown. */
export function decodePromptState(text: string | null | undefined): PermissionPromptState {
  if (typeof text !== "string" || text.trim() === "") return EMPTY_PROMPT_STATE;
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== FORMAT) return EMPTY_PROMPT_STATE;
  const answers: Record<string, SystemAnswer> = {};
  const scenarios: Record<string, ScenarioRecord> = {};
  for (const line of lines.slice(1)) {
    const parts = line.trim().split(" ").filter((p) => p !== "");
    const head = parts[0];
    const id = parts[1];
    if (id === undefined || !isPermissionId(id)) continue;
    if (head === "a" && parts.length === 3) {
      if (parts[2] === "final") answers[id] = "final";
      else if (parts[2] === "may") answers[id] = "may_ask_again";
    } else if (head === "s") {
      scenarios[id] = decodeRecord(parts.slice(2));
    }
  }
  return { scenarios, answers };
}

/** Where the state lives: one small record per installation. */
export interface PermissionPromptStore {
  /** The stored state, or an empty one. */
  load(): Promise<PermissionPromptState>;
  /** Replaces the state. */
  save(state: PermissionPromptState): Promise<void>;
}

/** A store in memory: tests, demos, and hosts where nothing needs to persist. */
export function memoryPromptStore(initial: PermissionPromptState = EMPTY_PROMPT_STATE): PermissionPromptStore & {
  readonly current: () => PermissionPromptState;
} {
  let state = initial;
  return {
    load: () => Promise.resolve(state),
    save: (next) => {
      state = next;
      return Promise.resolve();
    },
    current: () => state,
  };
}

/**
 * The default store: core's `createRepository("permissions", { scope: "app",
 * storage: "local" })` — localStorage when there is one, memory otherwise.
 * App scope on purpose: what a person answered about this browser survives a
 * logout (the browser's own answer does too). Never throws: blocked storage
 * reads as an empty state and a failed write is dropped.
 */
export function repositoryPromptStore(namespace = "permissions"): PermissionPromptStore {
  const repo = createRepository<string>(namespace, { scope: "app", storage: "local" });
  return {
    load: async () => {
      try {
        return decodePromptState(await repo.get("state"));
      } catch {
        return EMPTY_PROMPT_STATE;
      }
    },
    save: async (state) => {
      try {
        await repo.set("state", encodePromptState(state));
      } catch {
        /* storage blocked (private mode, quota): the prompt state is a courtesy, not a contract */
      }
    },
  };
}
