import { StapelApiError } from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";
import type { AuthTokens } from "../api/types.js";
import type { AuthSession } from "./session.js";

/** The session was ended in part: the same request is to be sent again. */
const INCOMPLETE = "error.503.logout_incomplete";
const REPEAT_PAUSES_MS = [1_000, 3_000, 9_000];

/** How long a sign-in waits for the answer to a sign-out, from its start. */
const SIGN_IN_WAITS_MS = 3_000;
/** How long the sign-out request waits for a renewal that was already sent. */
export const RENEWAL_WAIT_MS = 1_000;

/** What `promise` gives; `undefined` when it fails or takes longer than `ms`. */
export function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    const settle = (value?: T): void => {
      clearTimeout(timer);
      resolve(value);
    };
    promise.then(settle, () => settle());
  });
}

/** Sends the sign-out and, where tokens name the session, its repeats. Never rejects. */
export async function endSession(
  api: () => AuthApi,
  repeatApi: () => AuthApi,
  tokens: AuthTokens | null
): Promise<void> {
  try {
    await api().logout(tokens);
  } catch (error) {
    // Cookies are gone with the first answer: nothing would name the session.
    if (tokens && error instanceof StapelApiError && error.code === INCOMPLETE) {
      void repeat(repeatApi, tokens);
    }
  }
}

async function repeat(api: () => AuthApi, tokens: AuthTokens): Promise<void> {
  for (const pause of REPEAT_PAUSES_MS) {
    await new Promise((resolve) => setTimeout(resolve, pause));
    try {
      await api().logout(tokens);
      return;
    } catch {
      // The next pause, or the end of them.
    }
  }
}

/** The sign-outs whose answer a sign-in still waits for. */
const running = new WeakMap<AuthSession, Promise<unknown>>();

/** Settles with the wait: at the answer, or once it has taken too long. */
export async function holdSignIns(session: AuthSession, answered: Promise<void>): Promise<void> {
  const all = Promise.all([running.get(session), within(answered, SIGN_IN_WAITS_MS)]);
  running.set(session, all);
  await all;
  if (running.get(session) === all) running.delete(session);
}

/** The calls whose answer can set the cookies of a new session. */
const SIGN_IN_CALLS = [
  "otpVerify",
  "passwordLogin",
  "passwordRegister",
  "passwordResetVerify",
  "anonymous",
  "exchangeLoginGrant",
  "completeForcedPasswordChange",
  "mfaEnrollExchange",
  "oauthLogin",
  "totpChallengeVerify",
  "passkeyAuthenticateComplete",
  "qrStatus",
] as const satisfies readonly (keyof AuthApi)[];

/**
 * `api` whose sign-ins wait for a running sign-out: its answer removes the
 * cookies, whosever they are by then.
 */
export function signInAfterSignOut(api: AuthApi, session: AuthSession): AuthApi {
  const waiting: Record<string, unknown> = {};
  for (const name of SIGN_IN_CALLS) {
    const call = api[name] as (...args: unknown[]) => Promise<unknown>;
    waiting[name] = (...args: unknown[]): Promise<unknown> => {
      const signOut = running.get(session);
      return signOut ? signOut.then(() => call(...args)) : call(...args);
    };
  }
  return { ...api, ...waiting };
}
