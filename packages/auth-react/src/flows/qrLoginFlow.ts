import type { Analytics } from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";
import type { AuthTokens, QrType } from "../api/types.js";
import { validRedirectUrl } from "../api/urls.js";
import { createFlowMachine } from "@stapel/core";
import type { FlowMachine } from "@stapel/core";
import { NO_ANSWER, toFlowError } from "./errors.js";
import type { FlowError } from "./errors.js";
import { toSignInError } from "./signInCall.js";
import { REFRESH_UNAVAILABLE } from "@stapel/core";
import type { RefreshOutcome } from "@stapel/core";

/** The grant arrived and the session refused it (`AuthSession.setTokens`
 *  answered `null` — the server rejected the delivered pair). Not a transport
 *  fault, so it has no envelope to fold; it is stated as its own code. */
const SESSION_NOT_ADOPTED: FlowError = {
  code: "auth.qr.error.session_not_adopted",
  params: {},
  status: undefined,
  message: undefined,
  language: undefined,
};

/** The return path is not a relative path. The code is the server's own for
 *  this, so a skin that draws `error` already has the words. */
const INVALID_RETURN_PATH: FlowError = {
  ...SESSION_NOT_ADOPTED,
  code: "error.400.invalid_redirect_url",
};

/**
 * QR authentication with background polling (auth-sa.md §8). Serves both the
 * `login_request` sign-in tab (polling device receives `access_token` /
 * `refresh_token` on fulfilment) and the `session_share` profile modal (the
 * *scanning* device gets the session; the generator just watches for
 * `fulfilled`).
 *
 * Device binding matters: generate and poll from the same browser context so
 * the httponly `stapel_qr_<key>` cookie is present (the client must send
 * credentials). On `expired` the flow auto-regenerates and resets the poll
 * loop, per spec.
 */
export type QrLoginState =
  | { readonly step: "idle" }
  | { readonly step: "generating"; readonly type: QrType }
  | {
      readonly step: "awaitingScan";
      readonly type: QrType;
      readonly key: string;
      readonly scanUrl: string;
      readonly expiresIn: number;
    }
  | { readonly step: "fulfilled"; readonly tokens: AuthTokens | null }
  | { readonly step: "rejected"; readonly key: string }
  | { readonly step: "error"; readonly error: FlowError };

export interface QrLoginFlow {
  readonly machine: FlowMachine<QrLoginState>;
  /**
   * Generate a QR and begin the poll loop. `redirectUrl` is a relative path
   * (`/...`), sent as it resolves; blank names none. Anything else goes to
   * `error` and nothing is sent.
   *
   * After a sign-in whose person the server did not name (`auth.error.no_answer`)
   * it asks for them again, with the tokens it was given, before a new code.
   */
  start(
    type: QrType,
    redirectUrl: string,
    allowUnauthenticatedScanner?: boolean
  ): Promise<void>;
  /** Stop polling and reset to idle (call on modal close / unmount). */
  dispose(): void;
  /**
   * User-initiated cancel: best-effort tells the backend to invalidate the
   * pending key (`POST /qr/{key}/reject/`) so a late scan doesn't silently
   * fulfil after the generating device gave up, then disposes. A no-op
   * network error is swallowed — the client-side dispose still happens, and
   * the key expires on its own TTL regardless.
   */
  cancel(): void;
  /**
   * Poll RIGHT NOW instead of waiting for the next scheduled tick (a no-op
   * unless a key is currently `awaitingScan`). Browsers throttle
   * `setTimeout` in a backgrounded tab (the exact moment a user switches to
   * their phone to scan the code, or a mobile browser backgrounds the tab
   * mid-scan) — the scheduled poll can be delayed minutes past the real
   * backend TTL, which reads as "no polling happens" and, if the delayed
   * tick finally lands on an already-expired key, as a stuck regenerate. The
   * `QrLogin` headless hook calls this on `visibilitychange` so the moment
   * the tab is foregrounded again, status is re-checked immediately instead
   * of waiting out however long the browser throttled the timer.
   */
  pollNow(): void;
}

export interface QrLoginFlowDeps {
  readonly api: AuthApi;
  readonly analytics?: Analytics | null;
  /**
   * For `login_request` fulfilment — receives the delivered tokens.
   *
   * May report whether the session was actually adopted. `AuthSession
   * .setTokens` answers `null` when the server REFUSED the delivered pair
   * (its user-resolution 401'd), and that answer used to be thrown away: the
   * flow announced `fulfilled`, the panel drew a success, and the person was
   * not signed in — the exact silence this flow is most often blamed for.
   * A `null` outcome lands in `error` like any other failure, and so does
   * `"unavailable"`, where nobody said whose the tokens are.
   */
  readonly onAuthenticated?: (
    tokens: AuthTokens
  ) => Promise<RefreshOutcome> | undefined;
  /** Poll cadence; default 5000 ms (auth-sa.md §8). */
  readonly pollIntervalMs?: number;
}

export function createQrLoginFlow(deps: QrLoginFlowDeps): QrLoginFlow {
  const machine = createFlowMachine<QrLoginState>({
    id: "auth.qr_login",
    initial: { step: "idle" },
    analytics: deps.analytics ?? null,
  });
  const interval = deps.pollIntervalMs ?? 5000;

  let timer: ReturnType<typeof setTimeout> | null = null;
  let params: {
    type: QrType;
    redirectUrl: string;
    allowUnauth: boolean | undefined;
  } | null = null;

  /** Delivered tokens whose person the server has yet to name. */
  let unnamed: AuthTokens | null = null;

  /** Hands the tokens over; `fulfilled` only when the session has them. */
  async function adopt(tokens: AuthTokens): Promise<void> {
    const before = machine.getState();
    const outcome = await deps.onAuthenticated?.(tokens);
    if (machine.getState() !== before) return;
    if (outcome === null) {
      machine.to({ step: "error", error: SESSION_NOT_ADOPTED });
    } else if (outcome === REFRESH_UNAVAILABLE) {
      unnamed = tokens;
      machine.to({ step: "error", error: NO_ANSWER });
    } else {
      machine.to({ step: "fulfilled", tokens });
    }
  }

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function schedulePoll(key: string): void {
    clearTimer();
    timer = setTimeout(() => {
      void poll(key);
    }, interval);
  }

  async function poll(key: string): Promise<void> {
    // Bail if the machine moved on (disposed / regenerated).
    const s = machine.getState();
    if (s.step !== "awaitingScan" || s.key !== key) return;
    try {
      const status = await deps.api.qrStatus(key);
      // Re-check KEY identity, not just the step: a dispose()+start() race
      // (modal re-open, StrictMode remount) leaves the machine in
      // `awaitingScan` for a NEW key while this poll's response is airborne.
      // A step-only check lets the stale response hijack the shared timer
      // (silently ending the live QR's polling) or mark the fresh QR rejected.
      const after = machine.getState();
      if (after.step !== "awaitingScan" || after.key !== key) return;
      switch (status.status) {
        case "pending":
          schedulePoll(key);
          break;
        case "fulfilled": {
          clearTimer();
          const tokens: AuthTokens | null =
            status.access_token != null && status.refresh_token != null
              ? { access: status.access_token, refresh: status.refresh_token }
              : null;
          if (tokens) {
            await adopt(tokens);
          } else if (after.type === "login_request") {
            // This device was to be signed in, and there is nothing to do it with.
            machine.to({ step: "error", error: SESSION_NOT_ADOPTED });
          } else {
            machine.to({ step: "fulfilled", tokens });
          }
          break;
        }
        case "expired":
          clearTimer();
          if (params) {
            void start(params.type, params.redirectUrl, params.allowUnauth);
          }
          break;
        case "rejected":
          clearTimer();
          machine.to({ step: "rejected", key });
          break;
      }
    } catch (error) {
      // Same identity guard for the failure path: a stale poll's network
      // error must not clobber the live QR's state.
      const after = machine.getState();
      if (after.step !== "awaitingScan" || after.key !== key) return;
      clearTimer();
      machine.to({ step: "error", error: toSignInError(error) });
    }
  }

  async function start(
    type: QrType,
    redirectUrl: string,
    allowUnauthenticatedScanner?: boolean
  ): Promise<void> {
    clearTimer();
    const target = redirectUrl && validRedirectUrl(redirectUrl);
    if (target === null) {
      machine.to({ step: "error", error: INVALID_RETURN_PATH });
      return;
    }
    params = { type, redirectUrl: target, allowUnauth: allowUnauthenticatedScanner };
    const delivered = unnamed;
    unnamed = null;
    if (delivered !== null && type === "login_request") {
      machine.to({ step: "generating", type });
      await adopt(delivered);
      return;
    }
    await machine.run(
      { step: "generating", type },
      () => deps.api.qrGenerate(type, target, allowUnauthenticatedScanner),
      {
        resolve: (r): QrLoginState => ({
          step: "awaitingScan",
          type,
          key: r.key,
          scanUrl: r.scan_url,
          expiresIn: r.expires_in,
        }),
        reject: (error): QrLoginState => ({
          step: "error",
          error: toFlowError(error),
        }),
      }
    );
    const after = machine.getState();
    if (after.step === "awaitingScan") schedulePoll(after.key);
  }

  function dispose(): void {
    clearTimer();
    params = null;
    unnamed = null;
    machine.to({ step: "idle" });
  }

  function cancel(): void {
    const s = machine.getState();
    if (s.step === "awaitingScan") {
      void deps.api.qrReject(s.key).catch(() => {
        // Best-effort — the key still expires on its own TTL if this fails.
      });
    }
    dispose();
  }

  function pollNow(): void {
    const s = machine.getState();
    if (s.step !== "awaitingScan") return;
    // Cancel the pending scheduled tick — poll() below reschedules on its
    // own terms, so leaving the old timer armed would double up polls.
    clearTimer();
    void poll(s.key);
  }

  return { machine, start, dispose, cancel, pollNow };
}
