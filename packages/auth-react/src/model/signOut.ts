import { StapelApiError } from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";
import type { AuthTokens } from "../api/types.js";
import type { AuthSession } from "./session.js";

/** The session was ended in part: the same request is to be sent again. */
const INCOMPLETE = "error.503.logout_incomplete";
const REPEAT_PAUSES_MS = [1_000, 3_000, 9_000];

/** How long a sign-in waits for a sign-out, from its start. */
const SIGN_IN_WAITS_MS = 3_000;

/** How long the request waits for a sign-in on its way that has yet to be answered. */
const UNANSWERED_SIGN_IN_MS = 5_000;

/** `promise`, or `undefined` once it has taken `ms`. */
export function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    void promise.finally(() => clearTimeout(timer)).then(resolve, reject);
  });
}

/**
 * Sends the sign-out and, where tokens name the session, its repeats. Never rejects:
 * whether the server has confirmed it.
 */
export async function endSession(
  api: () => AuthApi,
  repeatApi: () => AuthApi,
  tokens: AuthTokens | null
): Promise<boolean> {
  try {
    await api().logout(tokens);
    return true;
  } catch (error) {
    // Cookies are gone with the first answer: nothing would name the session.
    if (tokens && error instanceof StapelApiError && error.code === INCOMPLETE) {
      void repeat(repeatApi, tokens);
    }
    return false;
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

/** The sign-outs that a sign-in still waits for. */
const running = new WeakMap<AuthSession, Promise<unknown>>();
/** Where a sign-in was answered with a session since the last sign-out. */
const answered = new WeakSet<AuthSession>();
/** The sign-ins on their way. */
const signIns = new WeakMap<AuthSession, Set<Promise<unknown>>>();

export function holdSignIns(session: AuthSession, ended: Promise<unknown>): void {
  // A wait and nothing else: a failure here is not the next person's.
  const over = ended.catch(() => undefined);
  const all = Promise.all([running.get(session), within(over, SIGN_IN_WAITS_MS)]);
  running.set(session, all);
  void all.then(() => {
    if (running.get(session) === all) running.delete(session);
  });
}

export function signInAnswered(session: AuthSession): boolean {
  return answered.has(session);
}

export function forgetSignIns(session: AuthSession): void {
  answered.delete(session);
}

export function runningSignOut(session: AuthSession): Promise<unknown> | undefined {
  return running.get(session);
}

export function signInsUnderWay(session: AuthSession): ReadonlySet<Promise<unknown>> {
  return new Set(signIns.get(session));
}

/**
 * Ends the session of the cookies, unless somebody is signed in here by then: the
 * cookies are theirs. A sign-in on its way decides it, other than those in `but`;
 * without an answer in time nobody has signed in, and the request leaves.
 */
export async function endByCookies(
  session: AuthSession,
  api: () => AuthApi,
  signedIn: () => boolean,
  but: ReadonlySet<Promise<unknown>> = new Set()
): Promise<boolean> {
  for (const until = Date.now() + UNANSWERED_SIGN_IN_MS; Date.now() < until; ) {
    const sent = [...signInsUnderWay(session)].filter((call) => !but.has(call));
    if (sent.length === 0) break;
    await within(Promise.allSettled(sent), until - Date.now());
    // Whoever sent it takes the answer first.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return !signedIn() && (await endSession(api, api, null));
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

/** A second factor or a step before the session is not one. */
function carriesSession(answer: unknown): boolean {
  const { tokens, access, access_token } = (answer ?? {}) as Record<string, unknown>;
  return Boolean(tokens ?? access ?? access_token);
}

/**
 * `api` whose sign-ins wait for a running sign-out: its answer removes the
 * cookies, whosever they are by then.
 */
export function signInAfterSignOut(api: AuthApi, session: AuthSession): AuthApi {
  const waiting: Record<string, unknown> = {};
  const sent = new Set<Promise<unknown>>();
  signIns.set(session, sent);
  for (const name of SIGN_IN_CALLS) {
    const request = api[name] as (...args: unknown[]) => Promise<unknown>;
    const call = (...args: unknown[]): Promise<unknown> => {
      const answer = request(...args);
      const settle = (given?: unknown): void => {
        sent.delete(answer);
        if (carriesSession(given)) answered.add(session);
      };
      sent.add(answer);
      answer.then(settle, () => settle());
      return answer;
    };
    waiting[name] = (...args: unknown[]): Promise<unknown> => {
      const signOut = running.get(session);
      return signOut ? signOut.then(() => call(...args)) : call(...args);
    };
  }
  return { ...api, ...waiting };
}
