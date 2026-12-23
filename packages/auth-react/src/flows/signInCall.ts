import { errorCodePredicate } from "@stapel/core";
import type { OtpVerifyOptions } from "../api/types.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import type { SessionAccount } from "../model/session.js";
import { toFlowError, unavailableError } from "./errors.js";
import type { FlowError } from "./errors.js";

/** The answers to a session that no longer counts; nothing was done. */
const isStaleToken: (error: unknown) => boolean = errorCodePredicate(
  "error.401.unauthorized",
  "error.401.sign_in_required"
);

/** The session could not be issued: worded for a password by its own key. */
const isRefusedSignIn: (error: unknown) => boolean = errorCodePredicate(
  "error.401.invalid_credentials"
);

/**
 * A sign-in needs no session, so a stale token must not fail it: the client has
 * refreshed and repeated the call by the time it is refused, and one more goes
 * out without the token.
 *
 * Not while the session is a guest's, or may be: such a call names nobody, so
 * that the server keeps the guest's account, and when the session can be neither
 * used nor ruled out it is to be tried again. Asked anew for each call.
 */
export async function signInCall<T>(
  account: (() => SessionAccount) | undefined,
  call: (options: OtpVerifyOptions) => Promise<T>
): Promise<T> {
  const maybeGuest = (): boolean => {
    const current = account?.() ?? "none";
    return current === "guest" || current === "unknown";
  };
  try {
    return await call(maybeGuest() ? {} : { forCurrentAccount: false });
  } catch (error) {
    if (!isStaleToken(error)) throw error;
    if (maybeGuest()) throw unavailableError();
    return call({ forCurrentAccount: false, omitToken: true });
  }
}

/** {@link toFlowError} for a sign-in without a password. */
export function toSignInError(error: unknown): FlowError {
  const flowError = toFlowError(error);
  return isRefusedSignIn(error) ? { ...flowError, code: AUTH_I18N_KEYS.signInFailed } : flowError;
}
