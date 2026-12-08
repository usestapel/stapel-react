import { isPermissionId } from "./kinds.js";
import type { PermissionKind } from "./kinds.js";

/** Why a scenario asks: decides whether cooldowns, caps and "don't show again" apply. */
export type ScenarioPurpose =
  /**
   * The person pressed something that cannot work without the permission
   * (the microphone button). Never suppressed by a cooldown, a cap or "don't
   * show again": the person asked. A refusal shows the soft refusal step
   * every time, with no evolution.
   */
  | "essential"
  /**
   * A nudge after an event (a message was sent). Its own cooldown per step,
   * the first trigger shows at once, a refusal evolves soft → destructive
   * with "don't show again".
   */
  | "opportunistic";

/** The three prompts of the layer. The value is the wire name (string keys, persisted state). */
export type PromptStep = "ask" | "denied_soft" | "denied_destructive";

/** Every step, in order. */
export const PROMPT_STEPS: readonly PromptStep[] = ["ask", "denied_soft", "denied_destructive"];

/** String keys of one step's prompt; the UI looks them up in the app's i18n. */
export interface StepTexts {
  /** The heading. */
  readonly title: string;
  /** Why the app asks, in this scenario (on a refusal step: how to turn it back on). */
  readonly rationale: string;
  /** The main button. */
  readonly primary: string;
  /** The other button (not now / don't show again). */
  readonly secondary: string;
}

/** String keys of the three steps. */
export type PromptTexts = Readonly<Record<PromptStep, StepTexts>>;

/** The key prefix of every default text. */
export const PROMPT_TEXT_PREFIX = "stapel.permissions";

/** The kind id of the fallback copy (`stapel.permissions.generic.…`). */
export const GENERIC_COPY_ID = "generic";

/**
 * `stapel.permissions.<prefix>.<step>.<part>` for every step and part. A
 * scenario passes its own prefix to give an entry point its own copy; parts
 * it does not register fall back to the kind's, then the generic copy.
 */
export function promptTextKeys(prefix: string): PromptTexts {
  const step = (s: PromptStep): StepTexts => {
    const base = `${PROMPT_TEXT_PREFIX}.${prefix}.${s}`;
    return {
      title: `${base}.title`,
      rationale: `${base}.rationale`,
      primary: `${base}.primary`,
      secondary: `${base}.secondary`,
    };
  };
  return { ask: step("ask"), denied_soft: step("denied_soft"), denied_destructive: step("denied_destructive") };
}

/**
 * How long (ms) each step of an opportunistic scenario waits after it was
 * last shown. 24 hours each by default (owner's ruling), overridable per
 * scenario. There is no cooldown shared between scenarios.
 */
export type PromptCooldowns = Readonly<Record<PromptStep, number>>;

/** 24 hours: every cooldown's default. */
export const DEFAULT_COOLDOWN_MS: number = 24 * 60 * 60 * 1000;

/**
 * Where the prompt is drawn. `dialog` (default): the `PermissionsHost` — a
 * bottom sheet on a phone, a modal otherwise. `inline`: the entry point draws
 * it in its own flow (`usePermissionPrompt(scenarioId)`), for an ask that may
 * not cover the screen (a line above a chat composer).
 */
export type PromptSurface = "dialog" | "inline";

/**
 * One entry point that needs a permission. Each scenario has its own texts,
 * icon, cooldowns and refusal evolution.
 */
export interface PermissionScenario {
  /** Stable, lower case; the persisted state is kept per id. */
  readonly id: string;
  /** What it asks for. */
  readonly kind: PermissionKind;
  /** Essential or opportunistic — the key distinction (see {@link ScenarioPurpose}). */
  readonly purpose: ScenarioPurpose;
  /** String keys of the three steps; default: the kind's. */
  readonly texts: PromptTexts;
  /** The icon id the prompt shows; default: the kind's id. */
  readonly icon: string;
  /** Per-step cooldowns (opportunistic only). */
  readonly cooldowns: PromptCooldowns;
  /** The most times the ask step is shown for an opportunistic scenario; null = no cap. */
  readonly maxAsks: number | null;
  /** False: no own prompt before the browser's; refusal steps are still shown. */
  readonly explain: boolean;
  /** Where the prompt is drawn. */
  readonly surface: PromptSurface;
}

/** What {@link defineScenario} takes: id, kind, purpose; the rest defaults. */
export interface ScenarioInput {
  readonly id: string;
  readonly kind: PermissionKind;
  readonly purpose: ScenarioPurpose;
  /** A key prefix (`"chat.voice"` → `stapel.permissions.chat.voice.ask.title`…) or the full keys. */
  readonly texts?: string | PromptTexts;
  readonly icon?: string;
  readonly cooldowns?: Partial<PromptCooldowns>;
  readonly maxAsks?: number | null;
  readonly explain?: boolean;
  readonly surface?: PromptSurface;
}

/** A scenario with its defaults; throws on an id the state could not keep or a non-positive cap. */
export function defineScenario(input: ScenarioInput): PermissionScenario {
  if (!isPermissionId(input.id)) {
    throw new Error(`scenario id '${input.id}' must match [a-z0-9][a-z0-9._-]*`);
  }
  const maxAsks = input.maxAsks ?? null;
  if (maxAsks !== null && !(maxAsks > 0)) {
    throw new Error(`scenario '${input.id}': maxAsks must be positive, got ${String(maxAsks)}`);
  }
  const texts =
    input.texts === undefined
      ? promptTextKeys(input.kind)
      : typeof input.texts === "string"
        ? promptTextKeys(input.texts)
        : input.texts;
  return {
    id: input.id,
    kind: input.kind,
    purpose: input.purpose,
    texts,
    icon: input.icon ?? input.kind,
    cooldowns: {
      ask: input.cooldowns?.ask ?? DEFAULT_COOLDOWN_MS,
      denied_soft: input.cooldowns?.denied_soft ?? DEFAULT_COOLDOWN_MS,
      denied_destructive: input.cooldowns?.denied_destructive ?? DEFAULT_COOLDOWN_MS,
    },
    maxAsks,
    explain: input.explain ?? true,
    surface: input.surface ?? "dialog",
  };
}
