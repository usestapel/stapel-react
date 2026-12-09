import { decide, reconcile } from "./decide.js";
import type { SuppressReason } from "./decide.js";
import type { PermissionKind } from "./kinds.js";
import { SystemPermissions } from "./platform.js";
import type { PermissionPlatform } from "./platform.js";
import type { PermissionScenario, PromptStep } from "./scenario.js";
import { recordOf, recordShown, withRecord } from "./state.js";
import type { PermissionPromptStore, ScenarioRecord } from "./state.js";
import { allowsUse } from "./status.js";
import type { PermissionStatus } from "./status.js";

/** How a request ended. */
export type PermissionOutcome =
  /** The feature may go ahead: granted (with any limits) or unsupported. */
  | { readonly type: "granted"; readonly status: PermissionStatus }
  /** The browser refused (or still refuses). */
  | { readonly type: "denied"; readonly status: PermissionStatus }
  /** The person closed our prompt without going on; `never`: they chose "don't show again". */
  | { readonly type: "dismissed"; readonly step: PromptStep; readonly never: boolean }
  /**
   * The person pressed the refusal step's main button. The web cannot open a
   * site's settings (`opened` is false there): the controller re-reads the
   * status first and answers `granted` when it was turned back on.
   */
  | { readonly type: "settings_opened"; readonly opened: boolean }
  /** Nothing was shown. */
  | { readonly type: "suppressed"; readonly reason: SuppressReason };

/** True for a `granted` outcome. */
export function isGranted(outcome: PermissionOutcome): boolean {
  return outcome.type === "granted";
}

/** What the person did with a prompt. */
export type PromptChoice =
  /** The main button: continue to the browser prompt, or (refusal step) the settings help. */
  | "primary"
  /** The other button: not now, or (destructive step) don't show again. */
  | "secondary"
  /** Closed without a button (the dismiss affordance, Esc, the mask). */
  | "dismiss";

/**
 * The prompt to draw now. Answer it once with {@link PermissionPrompt.answer};
 * later answers are ignored.
 *
 * `answer("primary")` on the ask step starts the browser request before it
 * returns — call it straight from the click handler, so the browser sees the
 * request inside the person's gesture.
 */
export class PermissionPrompt {
  /** Whose prompt it is (texts, icon). */
  readonly scenario: PermissionScenario;
  /** Which of the three. */
  readonly step: PromptStep;
  /** The status that led to it. */
  readonly status: PermissionStatus;
  private readonly onPrimary: (() => void) | null;
  private readonly onAnswered: ((prompt: PermissionPrompt) => void) | null;
  private resolve: ((choice: PromptChoice) => void) | null = null;
  private answered = false;
  private readonly choice: Promise<PromptChoice>;

  constructor(
    scenario: PermissionScenario,
    step: PromptStep,
    status: PermissionStatus,
    onPrimary: (() => void) | null = null,
    onAnswered: ((prompt: PermissionPrompt) => void) | null = null
  ) {
    this.scenario = scenario;
    this.step = step;
    this.status = status;
    this.onPrimary = onPrimary;
    this.onAnswered = onAnswered;
    this.choice = new Promise<PromptChoice>((resolve) => {
      this.resolve = resolve;
    });
  }

  /** True when the secondary button is "don't show again" (the destructive step). */
  get secondaryIsDestructive(): boolean {
    return this.step === "denied_destructive";
  }

  /** Records the person's choice; the waiting request goes on. */
  answer(choice: PromptChoice): void {
    if (this.answered) return;
    this.answered = true;
    if (choice === "primary" && this.onPrimary !== null) this.onPrimary();
    this.onAnswered?.(this);
    this.resolve?.(choice);
  }

  /** The choice, once answered. */
  wait(): Promise<PromptChoice> {
    return this.choice;
  }
}

/** Where a host draws: the shared dialog host, or one inline scenario's own surface. */
export type PromptHostTarget = "dialog" | { readonly inline: string };

/** What {@link createPermissions} takes. */
export interface PermissionsOptions {
  /** The browser half; default `NO_PERMISSION_PLATFORM` is for tests only — pass `browserPermissionPlatform()`. */
  readonly platform: PermissionPlatform;
  /** Where the prompt state lives. */
  readonly store: PermissionPromptStore;
  /** The cooldowns' time, epoch ms. Default `Date.now`. */
  readonly clock?: () => number;
}

function hostKey(target: PromptHostTarget): string {
  return target === "dialog" ? "dialog" : `inline:${target.inline}`;
}

/**
 * The layer's controller: what a feature calls. One per app (the
 * `PermissionsProvider` holds it).
 *
 * - {@link Permissions.request} — the one line a feature needs before it uses
 *   a permission: shows what must be shown and returns the outcome.
 * - {@link Permissions.nudge} — the same for an opportunistic trigger, but
 *   never waits behind another prompt.
 * - {@link Permissions.getPrompt} / {@link Permissions.subscribe} — the prompt to
 *   draw now; `PermissionsHost` draws it.
 * - {@link Permissions.hold} — a transient message holds prompts back.
 *
 * One prompt at a time: requests queue in call order; a nudge while a prompt
 * is on screen or queued is `suppressed: busy` at once.
 */
export class Permissions {
  /** The system half and the stored state. */
  readonly system: SystemPermissions;
  private readonly clock: () => number;
  private tail: Promise<unknown> = Promise.resolve();
  private queued = 0;
  private current: PermissionPrompt | null = null;
  private readonly listeners = new Set<() => void>();
  private holds = 0;
  private unheld: Array<() => void> = [];
  private readonly hosts = new Map<string, number>();

  constructor(options: PermissionsOptions) {
    this.system = new SystemPermissions(options.platform, options.store);
    this.clock = options.clock ?? Date.now;
  }

  /** The status of `kind` now, without prompting. */
  status(kind: PermissionKind): Promise<PermissionStatus> {
    return this.system.status(kind);
  }

  /** Shows what `scenario` needs now and returns the outcome; waits its turn behind a prompt on screen. */
  request(scenario: PermissionScenario): Promise<PermissionOutcome> {
    this.queued += 1;
    const turn = this.tail.then(() => this.run(scenario));
    this.tail = turn.then(
      () => undefined,
      () => undefined
    );
    return turn.finally(() => {
      this.queued -= 1;
    });
  }

  /**
   * An opportunistic trigger ("a message was sent"): as {@link request}, but
   * `suppressed: busy` at once when another prompt is on screen or waiting —
   * nudges never stack.
   */
  nudge(scenario: PermissionScenario): Promise<PermissionOutcome> {
    if (this.queued > 0) return Promise.resolve({ type: "suppressed", reason: { type: "busy" } });
    return this.request(scenario);
  }

  /**
   * Holds prompts back while a transient message is on screen: a prompt that
   * is due waits until every hold is released. Returns the release (idempotent).
   */
  hold(): () => void {
    this.holds += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds -= 1;
      if (this.holds === 0) {
        const waiting = this.unheld;
        this.unheld = [];
        for (const go of waiting) go();
      }
    };
  }

  /**
   * Registers a host that draws prompts (`PermissionsHost` for dialogs,
   * `usePermissionPrompt(id)` for an inline scenario). Without one an
   * opportunistic prompt is `suppressed: no_host` and an essential one asks
   * the browser directly. Returns the detach (idempotent).
   */
  attachHost(target: PromptHostTarget = "dialog"): () => void {
    const key = hostKey(target);
    this.hosts.set(key, (this.hosts.get(key) ?? 0) + 1);
    this.notify();
    let detached = false;
    return () => {
      if (detached) return;
      detached = true;
      const left = (this.hosts.get(key) ?? 1) - 1;
      this.hosts.set(key, left);
      this.notify();
      // The last host of this prompt went away (an inline ask unmounted with
      // its thread): nobody can answer it, so it is dismissed rather than left
      // blocking every request queued behind it.
      const prompt = this.current;
      if (left === 0 && prompt !== null && this.targetOf(prompt.scenario) === key) prompt.answer("dismiss");
    };
  }

  /**
   * Whether a host that draws `target`'s prompts is mounted now. A surface
   * that should only offer an action when its rationale can be shown (rather
   * than the browser asked cold) reads this; {@link subscribe} fires when it
   * changes.
   */
  hasPromptHost(target: PromptHostTarget = "dialog"): boolean {
    return (this.hosts.get(hostKey(target)) ?? 0) > 0;
  }

  /** The prompt to draw now, null when none. */
  getPrompt: () => PermissionPrompt | null = () => this.current;

  /** Calls `listener` whenever {@link getPrompt} or {@link hasPromptHost} changes. */
  subscribe: (listener: () => void) => () => void = (listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private setPrompt(prompt: PermissionPrompt | null): void {
    this.current = prompt;
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private whenUnheld(): Promise<void> {
    if (this.holds === 0) return Promise.resolve();
    return new Promise((resolve) => {
      this.unheld.push(resolve);
    });
  }

  private targetOf(scenario: PermissionScenario): string {
    return scenario.surface === "inline" ? hostKey({ inline: scenario.id }) : "dialog";
  }

  private hasHost(scenario: PermissionScenario): boolean {
    return (this.hosts.get(this.targetOf(scenario)) ?? 0) > 0;
  }

  private mark(scenario: PermissionScenario, step: PromptStep): ScenarioRecord {
    const now = this.clock();
    return recordOf(
      this.system.edit((s) => withRecord(s, scenario, recordShown(recordOf(s, scenario), step, now))),
      scenario
    );
  }

  private async asked(kind: PermissionKind): Promise<PermissionOutcome> {
    const status = await this.system.request(kind);
    return allowsUse(status) ? { type: "granted", status } : { type: "denied", status };
  }

  private async show(prompt: PermissionPrompt): Promise<PromptChoice> {
    this.setPrompt(prompt);
    try {
      return await prompt.wait();
    } finally {
      if (this.current === prompt) this.setPrompt(null);
    }
  }

  private async run(scenario: PermissionScenario): Promise<PermissionOutcome> {
    await this.whenUnheld();
    await this.system.ready();
    const kind = scenario.kind;
    let status = await this.system.status(kind);
    let record = recordOf(
      this.system.edit((s) => withRecord(s, scenario, reconcile(recordOf(s, scenario), status))),
      scenario
    );
    let afterRefusal = false;
    for (;;) {
      const decision = decide(scenario, status, record, this.clock(), afterRefusal);
      if (decision.type === "proceed") return { type: "granted", status };
      if (decision.type === "suppressed") {
        return afterRefusal ? { type: "denied", status } : { type: "suppressed", reason: decision.reason };
      }
      if (decision.type === "ask_system") {
        this.mark(scenario, "ask");
        return this.asked(kind);
      }
      const step = decision.step;
      if (!this.hasHost(scenario)) {
        if (scenario.purpose === "opportunistic") return { type: "suppressed", reason: { type: "no_host" } };
        if (step === "ask") {
          this.mark(scenario, "ask");
          return this.asked(kind);
        }
        return { type: "denied", status };
      }
      record = this.mark(scenario, step);
      // The ask step's primary starts the browser request inside the click
      // (PermissionPrompt.answer); every other path asks after the choice.
      const started: { request?: Promise<PermissionStatus> } = {};
      const prompt = new PermissionPrompt(
        scenario,
        step,
        status,
        step === "ask"
          ? () => {
              started.request = this.system.request(kind);
            }
          : null,
        (answered) => {
          // Off the screen inside the click, not a microtask later.
          if (this.current === answered) this.setPrompt(null);
        }
      );
      const choice = await this.show(prompt);
      if (step === "ask") {
        if (choice !== "primary") return { type: "dismissed", step, never: false };
        const after = await (started.request ?? this.system.request(kind));
        if (allowsUse(after)) return { type: "granted", status: after };
        // Refused for good in this very request: the refusal step continues it (no cooldown).
        if (after.type !== "denied" || afterRefusal) return { type: "denied", status: after };
        status = after;
        afterRefusal = true;
        continue;
      }
      if (choice === "primary") {
        const opened = await this.system.openSettings(kind);
        if (!opened) {
          const now = await this.system.status(kind);
          if (allowsUse(now)) {
            this.system.edit((s) => withRecord(s, scenario, reconcile(recordOf(s, scenario), now)));
            return { type: "granted", status: now };
          }
        }
        return { type: "settings_opened", opened };
      }
      if (choice === "secondary" && step === "denied_destructive") {
        this.system.edit((s) => withRecord(s, scenario, { ...recordOf(s, scenario), never: true }));
        return { type: "dismissed", step, never: true };
      }
      return { type: "dismissed", step, never: false };
    }
  }
}

/** A controller over `platform` with its state in `store`. */
export function createPermissions(options: PermissionsOptions): Permissions {
  return new Permissions(options);
}
