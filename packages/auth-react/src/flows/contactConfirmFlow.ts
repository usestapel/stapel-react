import { StapelApiError } from "@stapel/core";
import type { Analytics } from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";
import { isFirstLoginChallenge, isTotpChallenge } from "../api/types.js";
import type { AuthResponse, OtpChannel } from "../api/types.js";
import { createContactCodeFlow } from "./contactCodeFlow.js";
import type { ContactCodeFlow, ContactCodeState } from "./contactCodeFlow.js";
import { unavailableError } from "./errors.js";
import type { FlowError } from "./errors.js";

/** Only the change flow replaces a contact the account already confirmed. */
const CHANGE_REQUIRED = "error.403.change_requires_current";

/** The server's own answer to these calls when nobody is signed in. */
const SIGNED_OUT = "error.401.sign_in_required";

/** Not the account the flow started for. */
class OtherAccountError extends Error {}

function isEnded(cause: unknown): boolean {
  if (cause instanceof OtherAccountError) return true;
  // eslint-disable-next-line stapel/no-adhoc-401 -- Not session handling: the client has already refreshed and repeated the call by the time this value exists. What is left is which screen to draw.
  return cause instanceof StapelApiError && cause.status === 401;
}

/**
 * Confirming an email or phone from inside the account. It uses the code calls
 * of the sign-in, but keeps the current account: the account is read before
 * each call, and an answer for another one is never taken as the session. For a
 * server that does not keep the account itself, the access token is also renewed
 * before each call, so that none goes out signed out.
 *
 * The answer to a code replaces the session only while that is the session the
 * code was submitted from. One that comes after `stop()` changes nothing here;
 * the server has the contact confirmed all the same, and `me/` says so.
 */
export type ContactConfirmState =
  | ContactCodeState
  | { readonly step: "confirmed"; readonly value: string }
  /** Nobody, or another account, is signed in by now: the person signs in again. */
  | { readonly step: "sessionEnded" };

export interface ContactConfirmFlow extends ContactCodeFlow<ContactConfirmState> {
  /**
   * Give up the call on its way and ignore its answer. The form goes back to its
   * value. For another account it is empty; so it is after a sign-out, except that
   * a call on its way or a code step ends in `sessionEnded`.
   */
  stop?(because?: "signedOut" | "otherAccount"): void;
}

export interface ContactConfirmFlowDeps {
  readonly api: AuthApi;
  readonly channel: OtpChannel;
  readonly analytics?: Analytics | null;
  /** The session's user id; `null` = not known, then `me/` names the account. */
  readonly currentUserId: () => string | null;
  /** Does the server refuse these calls when nobody is signed in? */
  readonly serverKeepsAccount: () => boolean;
  /** Renews the access token; `false` = there is no valid one now. */
  readonly refreshAccess: () => Promise<boolean>;
  /**
   * Calls back when a refresh got no answer and the session stays as it is;
   * returns the unsubscribe.
   */
  readonly onRefreshUnavailable: (listener: () => void) => () => void;
  /** The contact is confirmed; the response is for the same account. */
  readonly onConfirmed?: (result: AuthResponse) => void;
  /**
   * The confirmation was answered for another account by a server that does not
   * keep the account itself: the cookies may be that account's, end the session.
   */
  readonly onOtherAccount?: () => void;
}

export function createContactConfirmFlow(deps: ContactConfirmFlowDeps): ContactConfirmFlow {
  const { api, channel } = deps;
  let account: string | null = null;
  let call = new AbortController();

  /** Both calls confirm a contact instead of signing in; only the last one goes on. */
  function next(): { forCurrentAccount: true; signal: AbortSignal } {
    call.abort();
    call = new AbortController();
    return { forCurrentAccount: true, signal: call.signal };
  }

  /** An expired access token is refreshed by this read, before the call. */
  async function readAccount(): Promise<void> {
    if (!deps.serverKeepsAccount() && !(await deps.refreshAccess())) {
      throw new StapelApiError({ code: SIGNED_OUT, message: SIGNED_OUT, status: 401 });
    }
    const { id } = await api.me();
    account ??= id;
    if (id !== account) throw new OtherAccountError();
  }

  /** A session that could not be refreshed for now is not an ended one. */
  async function unlessUnavailable<T>(task: () => Promise<T>): Promise<T> {
    let unavailable = false;
    const stop = deps.onRefreshUnavailable(() => {
      unavailable = true;
    });
    try {
      return await task();
    } catch (error) {
      if (!unavailable || error instanceof OtherAccountError || !isEnded(error)) throw error;
      throw unavailableError();
    } finally {
      stop();
    }
  }

  const flow = createContactCodeFlow<Exclude<ContactConfirmState, ContactCodeState>, AuthResponse>({
    id: "auth.contact_confirm",
    analytics: deps.analytics,
    send: (value) =>
      unlessUnavailable(async () => {
        const options = next();
        await readAccount();
        options.signal.throwIfAborted();
        return api.otpRequest(channel, value, undefined, options);
      }),
    submit: async (value, code) => {
      const options = next();
      const from = deps.currentUserId();
      const result = await unlessUnavailable(async () => {
        await readAccount();
        options.signal.throwIfAborted();
        return api.otpVerify(channel, value, code, options);
      });
      options.signal.throwIfAborted();
      // Not known at the submit: a renewal may have named it, as the account read above.
      const now = deps.currentUserId();
      if (now !== from && (from !== null || now !== account)) throw new OtherAccountError();
      if (isTotpChallenge(result) || isFirstLoginChallenge(result)) {
        // A sign-in step: the contact signs in to an account that is not this one.
        const code = `error.409.${channel}_taken`;
        throw new StapelApiError({ code, message: code, status: 409 });
      }
      if (result.user.id !== account) {
        if (!deps.serverKeepsAccount()) deps.onOtherAccount?.();
        throw new OtherAccountError();
      }
      return result;
    },
    done: (value, result) => {
      deps.onConfirmed?.(result);
      return { step: "confirmed", value };
    },
    stopped: (cause) => (isEnded(cause) ? { step: "sessionEnded" } : null),
    refusesValue: (error: FlowError) => error.status === 409 || error.code === CHANGE_REQUIRED,
  });

  const empty = { step: "idle", value: "", error: undefined, wait: undefined } as const;
  return {
    ...flow,
    stop: (because) => {
      call.abort();
      const state = flow.machine.getState();
      const { step } = state;
      const waiting = step === "requestingCode" || step === "verifying";
      if (because === undefined) {
        if (waiting) flow.restart();
      } else if (because === "signedOut" && (waiting || step === "codeSent")) {
        flow.machine.to({ step: "sessionEnded" });
      } else if (because === "signedOut" && step === "sessionEnded") {
        // Said until somebody signs in.
      } else if (state.step !== "idle" || state.value !== "" || state.error || state.wait) {
        flow.machine.to(empty);
      }
    },
    requestCode: (value) => {
      if (flow.machine.getState().step === "idle") account = deps.currentUserId();
      return flow.requestCode(value);
    },
    restart: () => {
      call.abort();
      if (flow.machine.getState().step !== "sessionEnded") flow.restart();
      else flow.machine.to(empty);
    },
  };
}
