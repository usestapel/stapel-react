/** What the package reads from the headers of an answer. */
import { StapelApiError } from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";

/** The longest wait a server is granted. */
const LONGEST_MS = 60_000;

/** What the last capabilities answer of each api said in `Retry-After`, in ms. */
const said = new WeakMap<AuthApi, number>();

/** Both forms of the header: seconds, or a date. */
export function readRetryAfter(header: string | null, now: number = Date.now()): number | undefined {
  if (header === null || header.trim() === "") return undefined;
  const ms = /^\s*\d+\s*$/.test(header) ? Number(header) * 1_000 : Date.parse(header) - now;
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), LONGEST_MS) : undefined;
}

type Clocks = WeakMap<AuthApi, { readonly date: number; readonly heard: number; readonly ahead: number }>;
/** The latest server's clock known to each api, `performance` then, and how far it was ahead of the device's. */
const clocks: Clocks = new WeakMap();
/** The same by any answer: one of `capabilities/` may come from a cache. */
const anyClocks: Clocks = new WeakMap();

/**
 * The server's clock, at most as late as it is; `undefined` where the header cannot
 * be read. `any`: by any answer, so it may be early by the age of a cached one, or late
 * by it where the cache sends its own `Date` with `Age`.
 */
export function serverTime(api: AuthApi, any?: boolean): number | undefined {
  const clock = (any ? anyClocks : clocks).get(api);
  return clock && clock.date + performance.now() - clock.heard;
}

/** How far the server's clock was ahead of the device's at the latest answer, of any kind. */
export const serverAhead = (api: AuthApi): number | undefined => anyClocks.get(api)?.ahead;

/** `send` that notes the headers the package reads: neither a result nor an error carries them. */
export function noteHeaders(send: typeof globalThis.fetch | undefined, api: () => AuthApi): typeof globalThis.fetch {
  return async (input, init) => {
    const answer = await (send ?? globalThis.fetch)(input, init);
    // A host's stand-in for an answer may have none.
    const headers = answer.headers as Headers | undefined;
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const cacheable = /\/capabilities\/(\?|$)/.test(url);
    // A cached answer has the time it was made at, and `Age` not from every cache.
    const date = Date.parse(headers?.get("date") ?? "") + (Number(headers?.get("age")) || 0) * 1_000;
    const clock = { date, heard: performance.now(), ahead: date - Date.now() };
    // A 5xx may be the word of something in between, by a clock of its own.
    const counts = answer.status < 500;
    if (counts && date > (serverTime(api(), true) ?? 0)) anyClocks.set(api(), clock);
    if (counts && !cacheable && date > (serverTime(api()) ?? 0)) clocks.set(api(), clock);
    if (cacheable) {
      const ms = answer.status === 429 || answer.status === 503 ? readRetryAfter(headers?.get("retry-after") ?? null) : undefined;
      if (ms === undefined) said.delete(api());
      else said.set(api(), ms);
    }
    return answer;
  };
}

/** How long the server asked to be left alone; the envelope says it where the header cannot be read. */
export function askedToWait(api: AuthApi, error: unknown): number {
  if (!(error instanceof StapelApiError) || (error.status !== 429 && error.status !== 503)) return 0;
  const seconds = error.params["retry_after"];
  return said.get(api) ?? (typeof seconds === "number" ? readRetryAfter(String(Math.ceil(seconds))) : undefined) ?? 0;
}
