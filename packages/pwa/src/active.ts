/**
 * A push subscription needs an ACTIVE service worker. `register()` answers
 * before there is one (a first visit has only an installing or waiting
 * worker), and `navigator.serviceWorker.ready` never settles when none gets
 * active. This is the one wait for it, with an end.
 */

/**
 * How long a caller waits for the worker. A small worker installs and
 * activates within a few seconds on a slow connection, and a person who
 * pressed a button gets an answer before they give up on it.
 */
const TIMEOUT_MS = 10_000;

/** What {@link activeRegistration} takes besides the registration. */
export interface ActiveRegistrationOptions {
  /** `null`: no limit (watching, with nobody waiting on a press). */
  readonly timeoutMs?: number | null;
  /** Ends the wait with an `AbortError`. */
  readonly signal?: AbortSignal | undefined;
}

function notActive(message: string, cause?: unknown): Error {
  const error = new Error(message, cause === undefined ? undefined : { cause });
  error.name = "ServiceWorkerNotActiveError";
  return error;
}

function aborted(): Error {
  const error = new Error("The wait for the service worker was cancelled");
  error.name = "AbortError";
  return error;
}

/**
 * The registration once it has an active worker: at once when it has one (an
 * update installing beside it does not matter), else after its installing or
 * waiting worker becomes active. Rejects with `ServiceWorkerNotActiveError`
 * when `source` rejects or answers no registration, when the worker is discarded with no successor, and
 * at the time limit (which covers `source` too). Leaves no listener or timer
 * behind.
 */
export function activeRegistration(
  source: ServiceWorkerRegistration | PromiseLike<ServiceWorkerRegistration>,
  options: ActiveRegistrationOptions = {}
): Promise<ServiceWorkerRegistration> {
  const { signal, timeoutMs = TIMEOUT_MS } = options;
  return new Promise((resolve, reject) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let registration: ServiceWorkerRegistration | undefined;
    const watched = new Set<ServiceWorker>();

    const finish = (settle: () => void): void => {
      if (done) return;
      done = true;
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      for (const worker of watched) worker.removeEventListener("statechange", check);
      settle();
    };
    const fail = (error: Error): void => {
      finish(() => {
        reject(error);
      });
    };
    const cancel = (): void => {
      fail(aborted());
    };
    function check(): void {
      if (done || registration === undefined) return;
      const found = registration;
      if (found.active) {
        finish(() => {
          resolve(found);
        });
        return;
      }
      const coming = [found.installing, found.waiting].filter(
        (worker): worker is ServiceWorker => !!worker && worker.state !== "redundant"
      );
      if (coming.length === 0) {
        fail(notActive("The service worker was discarded before it became active"));
        return;
      }
      for (const worker of coming) {
        if (watched.has(worker)) continue;
        watched.add(worker);
        worker.addEventListener("statechange", check);
      }
    }

    if (signal?.aborted) {
      cancel();
    } else {
      signal?.addEventListener("abort", cancel);
      if (timeoutMs !== null) {
        timer = setTimeout(() => {
          fail(notActive(`No active service worker after ${String(timeoutMs)} ms`));
        }, timeoutMs);
      }
    }
    // Attached even when already cancelled: `source` may reject, and somebody has to hear it.
    Promise.resolve(source).then(
      (answer) => {
        // A host's seam can answer null (`usePwa().registration` before the worker is active).
        if (!answer) {
          fail(notActive("There is no service worker registration"));
          return;
        }
        registration = answer;
        check();
      },
      (cause: unknown) => {
        fail(notActive("The service worker could not be registered", cause));
      }
    );
  });
}
