/** The pauses between failed capabilities reads: their spread, and what the server asks for. */
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepReading } from "../src/model/capabilities.js";
import type { AuthApi } from "../src/api/authApi.js";
import { noteHeaders, readRetryAfter, serverTime } from "../src/model/answerHeaders.js";
import { createAuthRuntime } from "../src/model/runtime.js";

const NOW = Date.parse("2030-01-01T00:00:00Z");

beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each([
  ["7", 7_000],
  [" 7 ", 7_000],
  ["0", 0],
  ["3600", 60_000],
  ["Tue, 01 Jan 2030 00:00:20 GMT", 20_000],
  ["Mon, 31 Dec 2029 23:00:00 GMT", 0],
  ["Tue, 01 Jan 2030 05:00:00 GMT", 60_000],
  ["soon", undefined],
  ["", undefined],
  [null, undefined],
])("Retry-After %j is %j ms", (header, ms) => {
  expect(readRetryAfter(header)).toBe(ms);
});

/** Every read is answered by `answer`; the clock at each one. */
function reading(answer: () => Response): { at: number[]; stop: () => void } {
  const at: number[] = [];
  const runtime = createAuthRuntime({
    baseUrl: "https://app.example/auth/api/v1",
    fetch: () => {
      at.push(Date.now() - NOW);
      return Promise.resolve(answer());
    },
  });
  return { at, stop: keepReading(new QueryClient(), runtime) };
}
const down = (status: number, headers: Record<string, string> = {}, params: object = {}): Response =>
  new Response(JSON.stringify({ localizable_error: `error.${status}.any`, error: "", params }), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

describe("the pause before a repeat", () => {
  it.each([
    [0, [0, 1_200, 2_800]],
    [0.5, [0, 1_000, 3_000]],
    [0.999_999, [0, 1_200, 3_600]],
  ])("is spread by a fifth, the first never below a second (random %d)", async (random, times) => {
    vi.spyOn(Math, "random").mockReturnValue(random);
    const { at, stop } = reading(() => down(500));
    await pass(3_700);
    stop();
    expect(at).toHaveLength(3);
    // A pause of 5 ms or less counts as over.
    at.forEach((ms, index) => expect(Math.abs(ms - (times[index] ?? 0))).toBeLessThanOrEqual(6));
  });

  it.each([
    ["429, seconds", () => down(429, { "retry-after": "20" })],
    ["503, a date", () => down(503, { "retry-after": new Date(Date.now() + 20_000).toUTCString() })],
    ["429, in the envelope", () => down(429, {}, { retry_after: 20 })],
  ])("is the server's: %s", async (_name, answer) => {
    const { at, stop } = reading(answer);
    await pass(19_900);
    expect(at).toHaveLength(1);
    // The network's return does not end it.
    window.dispatchEvent(new Event("online"));
    await pass(0);
    expect(at).toHaveLength(1);
    await pass(200);
    expect(at).toHaveLength(2);
    stop();
  });

  it("is a minute at the longest, and not the header of another status", async () => {
    const long = reading(() => down(503, { "retry-after": "86400" }));
    await pass(59_900);
    expect(long.at).toHaveLength(1);
    await pass(200);
    expect(long.at).toHaveLength(2);
    long.stop();
    const other = reading(() => down(500, { "retry-after": "30" }));
    await pass(1_300);
    expect(other.at).toHaveLength(2);
    other.stop();
  });
});

describe("the server's clock", () => {
  const api = {} as AuthApi;
  let headers: Record<string, string>;
  const hear = (path: string, given: Record<string, string>): Promise<Response> => {
    headers = given;
    return noteHeaders(() => Promise.resolve(new Response("{}", { headers })), () => api)(`https://app.example${path}`);
  };
  const at = (ms: number): string => new Date(NOW + ms).toUTCString();

  it("comes from `Date` and `Age`, goes on by itself and never back", async () => {
    await hear("/capabilities/", { date: at(0) });
    expect(serverTime(api)).toBeUndefined();
    await hear("/me/", { date: at(0) });
    expect(serverTime(api)).toBe(NOW);
    await pass(10_000);
    expect(serverTime(api)).toBe(NOW + 10_000);
    await hear("/me/", { date: at(2_000) });
    expect(serverTime(api)).toBe(NOW + 10_000);
    await hear("/me/", { date: at(2_000), age: "20" });
    expect(serverTime(api)).toBe(NOW + 22_000);
    await hear("/capabilities/", { date: at(60_000) });
    await hear("/me/", {});
    expect(serverTime(api)).toBe(NOW + 22_000);
  });

  it("by any answer: `capabilities/` counts too", async () => {
    const other = {} as AuthApi;
    const send = noteHeaders(() => Promise.resolve(new Response("{}", { headers: { date: at(5_000) } })), () => other);
    await send("https://app.example/capabilities/");
    expect([serverTime(other), serverTime(other, true)]).toEqual([undefined, NOW + 5_000]);
    await pass(1_000);
    expect(serverTime(other, true)).toBe(NOW + 6_000);
  });
});

it.each([500, 502, 503])("the clock of a %i does not count: it may be of something in between", async (status) => {
  const api = {} as AuthApi;
  const send = (code: number, path: string, date: string): Promise<unknown> =>
    noteHeaders(() => Promise.resolve(new Response(null, { status: code, headers: { date } })), () => api)(
      `https://app.example/auth/api/v1${path}`
    );
  await send(200, "/me/", "Tue, 01 Jan 2030 00:00:00 GMT");
  await send(status, "/me/", "Wed, 02 Jan 2030 00:00:00 GMT");
  await send(status, "/capabilities/", "Wed, 02 Jan 2030 00:00:00 GMT");
  expect(serverTime(api)).toBe(NOW);
  expect(serverTime(api, true)).toBe(NOW);
});
