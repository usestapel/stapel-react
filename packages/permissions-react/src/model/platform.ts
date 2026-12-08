import type { PermissionKind } from "./kinds.js";
import { allowsUse, PermissionStatuses } from "./status.js";
import type { PermissionStatus, SystemAnswer } from "./status.js";
import { EMPTY_PROMPT_STATE, withAnswer } from "./state.js";
import type { PermissionPromptState, PermissionPromptStore } from "./state.js";

/** What {@link PermissionPlatform.request} did. */
export interface PermissionRequestResult {
  /** The status after the request. */
  readonly status: PermissionStatus;
  /** The browser was actually asked (a prompt was shown, or it answered a real request). */
  readonly prompted: boolean;
}

/**
 * The system half of the layer. `browserPermissionPlatform()` is the web
 * implementation; tests pass a fake. Every call answers; nothing throws for a
 * kind the platform does not know (it is `unsupported`).
 */
export interface PermissionPlatform {
  /**
   * The status of `kind` now, without prompting.
   *
   * @param previous the browser's last refusal of `kind` as recorded by the
   *   layer, null when never asked (or granted since). A browser without a
   *   Permissions API answer for the kind (Safari and the camera) needs it to
   *   tell "never asked" from "refused".
   */
  status(kind: PermissionKind, previous: SystemAnswer | null): Promise<PermissionStatus>;
  /**
   * Shows the browser prompt for `kind` and answers the status after it.
   *
   * Browsers only prompt inside a user gesture, and the gesture is the
   * prompt's primary button: an implementation MUST call the browser API
   * synchronously, before its first `await`, so the call runs inside the
   * click. When no prompt could be shown it answers with `prompted: false`.
   */
  request(kind: PermissionKind, previous: SystemAnswer | null): Promise<PermissionRequestResult>;
  /**
   * Opens the settings where `kind` can be changed; false when it could not.
   * The web has no API for a site's settings, so the browser platform always
   * answers false and the refusal step's copy says where they are.
   */
  openSettings(kind: PermissionKind): Promise<boolean>;
}

const NONE_STATUS: PermissionStatus = PermissionStatuses.unsupported("no_such_permission");

/** No platform (server render, tests): every kind is unsupported, nothing opens. */
export const NO_PERMISSION_PLATFORM: PermissionPlatform = {
  status: () => Promise.resolve(NONE_STATUS),
  request: () => Promise.resolve({ status: NONE_STATUS, prompted: false }),
  openSettings: () => Promise.resolve(false),
};

/**
 * The platform with the layer's memory of past refusals: status and the bare
 * browser prompt, no own prompt. What adapters use, and what the controller
 * is built on. The state is read once and then kept in memory, so
 * {@link SystemPermissions.request} reaches the browser synchronously — inside
 * the click that asked for it.
 */
export class SystemPermissions {
  /** The platform. */
  readonly platform: PermissionPlatform;
  private readonly store: PermissionPromptStore;
  private cache: PermissionPromptState | null = null;
  private loading: Promise<PermissionPromptState> | null = null;
  private saving: Promise<void> = Promise.resolve();

  constructor(platform: PermissionPlatform, store: PermissionPromptStore) {
    this.platform = platform;
    this.store = store;
  }

  /** The stored state, read once. */
  ready(): Promise<PermissionPromptState> {
    if (this.cache !== null) return Promise.resolve(this.cache);
    this.loading ??= this.store.load().then(
      (state) => {
        this.cache ??= state;
        return this.cache;
      },
      () => {
        this.cache ??= EMPTY_PROMPT_STATE;
        return this.cache;
      }
    );
    return this.loading;
  }

  /** The state as last read or written (empty before {@link ready}). */
  state(): PermissionPromptState {
    return this.cache ?? EMPTY_PROMPT_STATE;
  }

  /** Read-modify-write of the state; the write is queued behind the previous one. */
  edit(change: (state: PermissionPromptState) => PermissionPromptState): PermissionPromptState {
    const before = this.state();
    const after = change(before);
    if (after !== before) {
      this.cache = after;
      this.saving = this.saving.then(() => this.store.save(after)).catch(() => undefined);
    }
    return after;
  }

  /** Resolves when every queued write has reached the store. */
  flushed(): Promise<void> {
    return this.saving;
  }

  /** The status of `kind` now, without prompting; a status that allows use forgets a recorded refusal. */
  async status(kind: PermissionKind): Promise<PermissionStatus> {
    const state = await this.ready();
    const previous = state.answers[kind] ?? null;
    const status = await this.platform.status(kind, previous);
    if (previous !== null && allowsUse(status)) this.edit((s) => withAnswer(s, kind, null));
    return status;
  }

  /**
   * Shows the browser prompt for `kind` and records the answer: a refusal the
   * browser will ask again after is `may_ask_again`, one it will not is
   * `final`, a grant forgets both. Reaches the platform synchronously once
   * the state is {@link ready}.
   */
  request(kind: PermissionKind): Promise<PermissionStatus> {
    if (this.cache === null) return this.ready().then(() => this.request(kind));
    const previous = this.cache.answers[kind] ?? null;
    let pending: Promise<PermissionRequestResult>;
    try {
      pending = this.platform.request(kind, previous);
    } catch {
      pending = Promise.resolve({ status: PermissionStatuses.canAsk, prompted: false });
    }
    return pending.then((result) => {
      let answer: SystemAnswer | null = previous;
      switch (result.status.type) {
        case "granted":
        case "unsupported":
          answer = null;
          break;
        case "can_ask":
          if (result.prompted) answer = "may_ask_again";
          break;
        case "denied":
          if (result.prompted) answer = "final";
          break;
        default:
          break;
      }
      if (answer !== previous) this.edit((s) => withAnswer(s, kind, answer));
      return result.status;
    });
  }

  /** Opens the settings for `kind`. */
  openSettings(kind: PermissionKind): Promise<boolean> {
    return this.platform.openSettings(kind).catch(() => false);
  }
}
