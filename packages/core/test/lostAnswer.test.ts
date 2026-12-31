/** A request that `checksProof` and got no answer, or one that says nothing about it: sent once. */
import { MutationObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { createStapelClient } from "../src/client.js";
import { errorStatus } from "../src/errors.js";
import { createStapelQueryClient } from "../src/query.js";

const page = (status: number) => async () => new Response("<h1>Error</h1>", { status });
const LOST = [
  ["a broken connection", () => Promise.reject(new TypeError("Failed to fetch")), undefined],
  ["a 429", page(429), 429],
  ["a 500", page(500), 500],
  ["a 502", page(502), 502],
  ["a 503", page(503), 503],
] as const;

function before(answer: () => Promise<Response>) {
  const fetch = vi.fn(answer);
  const onAuthRefresh = vi.fn(async () => "fresh");
  const client = createStapelClient({ baseUrl: "https://api.example", getToken: () => "old", onAuthRefresh, fetch });
  const send = () => client.post("/pin/verify/", { pin: "1234" }, { checksProof: true });
  return { fetch, onAuthRefresh, send };
}

describe.each(LOST)("%s", (_name, answer, status) => {
  it("the client neither repeats nor refreshes, and the error is what happened", async () => {
    const { fetch, onAuthRefresh, send } = before(answer);
    const error: unknown = await send().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(Error);
    expect(errorStatus(error)).toBe(status);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onAuthRefresh).not.toHaveBeenCalled();
  });

  it("a mutation of the query client is not repeated either", async () => {
    vi.useFakeTimers();
    try {
      const { fetch, send } = before(answer);
      const { queryClient } = createStapelQueryClient();
      const done = new MutationObserver(queryClient, { mutationFn: send }).mutate().catch(() => "failed");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await done).toBe("failed");
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
