import { afterEach, describe, expect, it, vi } from "vitest";
import { registerAuthSeam } from "../src/authSeam.js";
import { createModuleRuntime } from "../src/module.js";

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const unauthorized = (): Response =>
  json(401, { localizable_error: "error.401.unauthorized", error: "Authentication required" });

function pair(fetch: typeof globalThis.fetch) {
  return createModuleRuntime((client) => client, {
    baseUrl: "https://app.example.com/things/api/v1/",
    fetch,
  });
}

afterEach(() => registerAuthSeam(null));

describe("createModuleRuntime and the auth seam", () => {
  it("refreshes once on 401 and retries, even when the seam is registered later", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(unauthorized()).mockResolvedValueOnce(json(200, { ok: true }));
    const runtime = pair(fetch);
    const onAuthRefresh = vi.fn().mockResolvedValue("");
    registerAuthSeam({ getToken: () => null, onAuthRefresh });

    await expect(runtime.api.get("x/")).resolves.toEqual({ ok: true });
    expect(onAuthRefresh).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("attaches the seam's bearer token", async () => {
    const fetch = vi.fn().mockResolvedValue(json(200, {}));
    registerAuthSeam({ getToken: () => "t1", onAuthRefresh: async () => null });

    await pair(fetch).api.get("x/");

    expect((fetch.mock.calls[0]?.[1]?.headers as Headers).get("authorization")).toBe("Bearer t1");
  });

  it("throws the 401 when the refresh is refused or there is no seam", async () => {
    const fetch = vi.fn().mockImplementation(async () => unauthorized());
    await expect(pair(fetch).api.get("x/")).rejects.toMatchObject({ status: 401 });
    registerAuthSeam({ getToken: () => null, onAuthRefresh: async () => null });
    await expect(pair(fetch).api.get("x/")).rejects.toMatchObject({ status: 401 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
