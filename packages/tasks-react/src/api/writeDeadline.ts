/**
 * A time limit per fetch ATTEMPT for the requests of the card write queue.
 *
 * Core's client takes one `signal` for all attempts of a call, so a limit put
 * there would also cut the retry that follows a token refresh or a step-up
 * confirmation a person is slow to give. Its `fetch` seam is called once per
 * attempt: the caller marks a request with {@link deadlineSignal}, and the
 * wrapped fetch starts a fresh timer each time it sends it.
 */
import { toStapelApiError } from "@stapel/core";

const limits = new WeakMap<AbortSignal, number>();

/** A signal that asks {@link withAttemptDeadlines} to bound each attempt. */
export function deadlineSignal(timeoutMs: number): AbortSignal {
  const { signal } = new AbortController();
  limits.set(signal, timeoutMs);
  return signal;
}

export function withAttemptDeadlines(
  inner: typeof globalThis.fetch
): typeof globalThis.fetch {
  return (input, init) => {
    const limit = init?.signal ? limits.get(init.signal) : undefined;
    if (limit === undefined) return inner(input, init);
    const attempt = new AbortController();
    return new Promise<Response>((resolve, reject) => {
      // Not cleared on response: it also bounds a body that never ends.
      setTimeout(() => {
        // Reads as "could not reach the server" under the field.
        const timedOut = toStapelApiError(new Error("The request timed out"));
        reject(timedOut);
        attempt.abort(timedOut);
      }, limit);
      inner(input, { ...init, signal: attempt.signal }).then(resolve, reject);
    });
  };
}
