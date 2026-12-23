import { errorCodePredicate } from "@stapel/core";
import type { OtpVerifyOptions } from "../api/types.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { toFlowError } from "./errors.js";
import type { FlowError } from "./errors.js";

/** The answer to a token that no longer counts; nothing was done. */
const isStaleToken: (error: unknown) => boolean = errorCodePredicate("error.401.unauthorized");

/** The session could not be issued: worded for a password by its own key. */
const isRefusedSignIn: (error: unknown) => boolean = errorCodePredicate(
  "error.401.invalid_credentials"
);

/**
 * Whom a sign-in code is for. A guest's call says nothing, so that the server
 * keeps the guest's account; every other one says that it is a sign-in.
 */
function signInOptions(isGuest: boolean): OtpVerifyOptions {
  return isGuest ? {} : { forCurrentAccount: false };
}

/**
 * A sign-in needs no session, so a stale token must not fail it: the client has
 * refreshed and repeated the call by the time it is refused, and one more goes
 * out without the token. Not for a guest whose session is still there, whom that
 * call would leave behind.
 */
export async function signInCall<T>(
  isGuest: (() => boolean) | undefined,
  call: (options: OtpVerifyOptions) => Promise<T>
): Promise<T> {
  const guest = (): boolean => isGuest?.() ?? false;
  try {
    return await call(signInOptions(guest()));
  } catch (error) {
    if (!isStaleToken(error) || guest()) throw error;
    return call({ ...signInOptions(false), omitToken: true });
  }
}

/** {@link toFlowError} for a sign-in without a password. */
export function toSignInError(error: unknown): FlowError {
  const flowError = toFlowError(error);
  return isRefusedSignIn(error) ? { ...flowError, code: AUTH_I18N_KEYS.signInFailed } : flowError;
}
