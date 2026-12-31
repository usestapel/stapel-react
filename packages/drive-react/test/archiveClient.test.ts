/**
 * An archive entry is read like any other request to the docs API: the
 * signed-in token and one refresh on a 401, bytes untouched.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerAuthSeam } from "@stapel/core";
import { fetchArchiveEntry } from "../src/index.js";

const BASE = "https://docs.stapel.test/docs/api/v1";
const BYTES = new Uint8Array([0, 255, 137, 80, 13, 10, 0]);

afterEach(() => {
  registerAuthSeam(null);
  vi.unstubAllGlobals();
});

/** Answers 401 until the request carries the refreshed token. */
function store(): typeof globalThis.fetch {
  let token = "stale";
  registerAuthSeam({
    getToken: () => token,
    onAuthRefresh: () => {
      token = "fresh";
      return Promise.resolve(token);
    },
  });
  return (_input, init) =>
    Promise.resolve(
      new Headers(init?.headers).get("Authorization") === "Bearer fresh"
        ? new Response(BYTES.slice(), { headers: { "Content-Type": "image/png" } })
        : new Response(
            JSON.stringify({ localizable_error: "error.401.unauthorized" }),
            { status: 401 }
          )
    );
}

describe("fetchArchiveEntry", () => {
  it.each([
    ["without a given fetch", false],
    ["with a given fetch", true],
  ])("%s carries the token and refreshes once", async (_name, given) => {
    const fake = store();
    const unused = vi.fn(() => Promise.reject(new Error("the global fetch")));
    vi.stubGlobal("fetch", given ? unused : fake);
    const entry = await fetchArchiveEntry(
      { baseUrl: BASE, ...(given ? { fetch: fake } : {}) },
      "d-1",
      "a/b.png"
    );
    expect(entry.mimeType).toBe("image/png");
    expect(new Uint8Array(await entry.blob.arrayBuffer())).toEqual(BYTES);
    expect(unused).not.toHaveBeenCalled();
  });
});
