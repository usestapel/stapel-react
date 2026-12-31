/**
 * The person or the session is not the one the request was started for, so the
 * client does not repeat it. Not a `StapelApiError`, and not "you are signed
 * out". `errorStatus` reads 409, so a retry rule that leaves 4xx alone leaves
 * this alone.
 */
export class SessionChangedError extends Error {
  readonly code: string = "stapel.session.changed";
  readonly status: number = 409;

  constructor() {
    super("The session changed while the request was in progress");
    this.name = "SessionChangedError";
  }
}

/** Type guard for {@link SessionChangedError}. */
export function isSessionChangedError(value: unknown): value is SessionChangedError {
  return value instanceof SessionChangedError;
}

/** Who holds the session closed. */
const holders = new Set<symbol>();
/** What ends each request on its way. */
const running = new Set<() => void>();

export function isSessionClosed(): boolean {
  return holders.size > 0;
}

/** Run a request that rejects as soon as the session is closed. */
export function untilSessionCloses<T>(run: (closed: () => boolean) => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let closed = false;
    const end = (): void => {
      closed = true;
      reject(new SessionChangedError());
    };
    if (isSessionClosed()) {
      end();
      return;
    }
    running.add(end);
    void run(() => closed)
      .then(resolve, reject)
      .finally(() => running.delete(end));
  });
}

/** The page came back from the back-forward cache instead of being replaced. */
function onPageShow(event: PageTransitionEvent): void {
  if (event.persisted) window.location.reload();
}

/**
 * Close the session until the page is gone, for a host that is about to load a
 * new one. Every request on its way rejects at once with `SessionChangedError`
 * and is not repeated, and none is sent afterwards, by any client, for whoever
 * asks. Only requests with `omitToken` are let through: a sign-in is sent that
 * way. No session is refreshed meanwhile. A renewal that was already sent is not
 * stopped, and its turn ends here: take `withSessionLock` first and close inside it.
 *
 * Call it before the new session is written, and wait for a sign-out of the
 * server before calling it. The result opens the session again: call it when the
 * page stays after all (the navigation was cancelled, or was a download). For a
 * page only: a server that renders for several people shares this state.
 */
export function closeSession(): () => void {
  const holder = Symbol();
  const page =
    typeof window !== "undefined" && typeof window.addEventListener === "function"
      ? window
      : undefined;
  if (holders.size === 0) page?.addEventListener("pageshow", onPageShow);
  holders.add(holder);
  const ending = [...running];
  running.clear();
  for (const end of ending) end();
  return () => {
    if (holders.delete(holder) && holders.size === 0) {
      page?.removeEventListener("pageshow", onPageShow);
    }
  };
}
