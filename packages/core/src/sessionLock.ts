/**
 * Turns between the pages of one origin that change the session's cookies: one
 * Web Lock, which the browser frees when its page goes.
 */

/** The default name; every application of the origin has to use the same one. */
export const SESSION_LOCK_NAME = "stapel.session-refresh";

/** Nobody holds the lock longer, by default. */
export const SESSION_LOCK_LIMIT_MS = 120_000;
/** A sign-in or a sign-out goes on without the lock after that. */
const CHANGE_WAIT_MS = 5_000;

const nothing = (): void => {};

/** Names whose lock was held beyond the limit: nobody waits until it is given. */
const overdue = new Set<string>();

/** `undefined` outside a page, and where the browser has none or refuses them. */
function webLocks(): LockManager | undefined {
  try {
    // `document`: Node has `navigator.locks` too.
    return typeof document === "undefined" ? undefined : navigator.locks;
  } catch {
    return undefined;
  }
}

/** Did the last request of a client that renews the session carry a token? */
let tokenSent = false;

export function noteToken(token: string | null | undefined): void {
  tokenSent = !!token;
}

/**
 * The lock is for a session in cookies, and for one of which nothing is known
 * yet. A token is the page's own: a wait would only have it sent later.
 */
export const needsSessionLock = (): boolean => webLocks() !== undefined && !tokenSent;

/**
 * Wait for the lock, and get what frees it. Never fails: after `waitMs`, or when
 * the lock cannot be had, the caller goes on without it.
 */
export function takeSessionLock(
  name: string,
  waitMs: number,
  limitMs: number
): Promise<() => void> {
  const locks = webLocks();
  if (locks === undefined || overdue.has(name)) return Promise.resolve(nothing);
  return new Promise((resolve) => {
    let waiting = true;
    const goOn = (free: () => void): void => {
      waiting = false;
      clearTimeout(timer);
      resolve(free);
    };
    const timer = setTimeout(() => {
      if (waitMs >= limitMs) overdue.add(name);
      goOn(nothing);
    }, waitMs);
    const hold = (): Promise<void> | undefined => {
      overdue.delete(name);
      if (!waiting) return undefined;
      return new Promise((free) => {
        const limit = setTimeout(free, limitMs);
        goOn(() => {
          clearTimeout(limit);
          free();
        });
      });
    };
    void (async () => locks.request(name, hold))().catch(() => {
      overdue.delete(name);
      goOn(nothing);
    });
  });
}

/**
 * Run a sign-in or a sign-out, which change the session's cookies, while no page
 * of the origin renews the session. Waits at most 5 seconds for that, then runs
 * `work` all the same; without Web Locks it runs at once. `work` must not wait
 * for a refresh of the session: send its requests through a client without
 * `onAuthRefresh`.
 */
export async function withSessionLock<T>(
  work: () => T | Promise<T>,
  name: string = SESSION_LOCK_NAME
): Promise<T> {
  const free = await takeSessionLock(name, CHANGE_WAIT_MS, SESSION_LOCK_LIMIT_MS);
  try {
    return await work();
  } finally {
    free();
  }
}
