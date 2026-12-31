import { StapelApiError } from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";
import type { AuthTokens, StapelUser } from "../api/types.js";
import type { AuthSession } from "./session.js";

/** The session was ended in part: the same request is to be sent again. */
const INCOMPLETE = "error.503.logout_incomplete";
/** The cookies are of another session than the one named: nothing was ended. */
const MISMATCH = "error.409.session_mismatch";

/** What the server said to a sign-out. */
export type SignOutAnswer = "ended" | "newer" | "incomplete" | "refused" | "no_answer";

/** The same request may be answered otherwise later: any other 4xx is for good. */
const NOT_FOR_GOOD = [401, 408, 425, 429];
const isRefusedForGood = (error: unknown): boolean =>
  error instanceof StapelApiError && error.status >= 400 && error.status < 500 && !NOT_FOR_GOOD.includes(error.status);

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
 * Sends the sign-out and, where tokens name the session, its repeats; `ended` is
 * called when one of those succeeds. Never rejects.
 */
export async function endSession(
  api: () => AuthApi,
  repeatApi: () => AuthApi,
  tokens: AuthTokens | null,
  ended: () => void = () => undefined,
  sessionId?: string
): Promise<SignOutAnswer> {
  try {
    await (sessionId === undefined ? api().logout(tokens) : api().logout(tokens, sessionId));
    return "ended";
  } catch (error) {
    const code = error instanceof StapelApiError ? error.code : "";
    if (code === MISMATCH) return "newer";
    if (code !== INCOMPLETE) return isRefusedForGood(error) ? "refused" : "no_answer";
    // Cookies are gone with the first answer: nothing would name the session.
    if (tokens) void repeat(repeatApi, tokens, ended);
    return "incomplete";
  }
}

async function repeat(api: () => AuthApi, tokens: AuthTokens, ended: () => void): Promise<void> {
  for (const pause of REPEAT_PAUSES_MS) {
    await new Promise((resolve) => setTimeout(resolve, pause));
    try {
      await api().logout(tokens);
      ended();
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

/** Called as `me/` is asked, and what it returns with whom `me/` has named. */
export const onNamed: WeakMap<AuthSession, () => (user: StapelUser) => void> = new WeakMap();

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
  but: ReadonlySet<Promise<unknown>> = new Set(),
  sessionId?: string
): Promise<SignOutAnswer> {
  for (const until = Date.now() + UNANSWERED_SIGN_IN_MS; Date.now() < until; ) {
    const sent = [...signInsUnderWay(session)].filter((call) => !but.has(call));
    if (sent.length === 0) break;
    await within(Promise.allSettled(sent), until - Date.now());
    // Whoever sent it takes the answer first.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return signedIn() ? "no_answer" : endSession(api, api, null, undefined, sessionId);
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

/** An answer that says nobody was signed in by it. */
const isRefusal = (error: unknown): boolean => error instanceof StapelApiError && error.status < 500;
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
      // A poll is no sign-in until it is answered with a session.
      const polls = name === "qrStatus";
      const takeBack = polls ? undefined : session.signInStarts?.();
      const answer = request(...args);
      sent.add(answer);
      answer.then(
        (given) => {
          sent.delete(answer);
          if (carriesSession(given)) {
            answered.add(session);
            if (polls) session.signInStarts?.();
          } else takeBack?.();
        },
        (error: unknown) => {
          sent.delete(answer);
          if (isRefusal(error)) takeBack?.();
        }
      );
      return answer;
    };
    waiting[name] = (...args: unknown[]): Promise<unknown> => {
      const signOut = running.get(session);
      return signOut ? signOut.then(() => call(...args)) : call(...args);
    };
  }
  const me = async (): Promise<StapelUser> => {
    const named = onNamed.get(session)?.();
    const user = await api.me();
    named?.(user);
    return user;
  };
  return { ...api, ...waiting, me };
}
