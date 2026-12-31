/** Which requests carry `X-Requested-With`. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { isOwnAddress } from "../src/account.js";
import { registerAuthSeam } from "../src/authSeam.js";
import { createStapelClient } from "../src/client.js";
import type { HttpMethod, StapelClient, StapelClientOptions } from "../src/client.js";
import { createModuleRuntime } from "../src/module.js";
import { accountServer } from "./fixtures/accountServer.js";

const NAME = "x-requested-with";
const API = "https://api.example/v1/";

afterEach(() => {
  registerAuthSeam(null);
  vi.unstubAllGlobals();
});

/** What the server has seen: the address and the header of each request. */
async function seen(
  options: Partial<StapelClientOptions>,
  act: (client: StapelClient) => Promise<unknown>,
  state: Partial<ReturnType<typeof accountServer>["state"]> = {}
): Promise<[string, string | null][]> {
  const net = accountServer("ann");
  Object.assign(net.state, state);
  const calls: [string, string | null][] = [];
  const fetch: typeof globalThis.fetch = (url, init) => {
    calls.push([String(url), new Headers(init?.headers).get(NAME)]);
    return net.fetch(url, init);
  };
  const onAuthRefresh = async (): Promise<string> => {
    net.state.expired = false;
    return "";
  };
  await act(createStapelClient({ baseUrl: "/api/", fetch, onAuthRefresh, ...options }));
  return calls;
}

describe("X-Requested-With", () => {
  it("goes with every request that changes something, and with no other", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      expect(await seen({}, (client) => client.request("a/", { method }))).toEqual([
        ["/api/a/", "XMLHttpRequest"],
      ]);
    }
    for (const method of ["GET", "HEAD"] as HttpMethod[]) {
      expect(await seen({}, (client) => client.request("a/", { method }))).toEqual([["/api/a/", null]]);
    }
  });

  it("goes to the client's own base address on another origin", async () => {
    expect(await seen({ baseUrl: API }, (client) => client.post("/a/"))).toEqual([
      ["https://api.example/v1/a/", "XMLHttpRequest"],
    ]);
  });

  it("does not go to another address, nor with the repeat there", async () => {
    const link = "//storage.example/b/1?signature=s";
    const upload = (client: StapelClient) => client.put(link, "bytes");
    expect(await seen({ baseUrl: "/" }, upload, { expired: true })).toEqual([
      [link, null],
      [link, null],
    ]);
  });

  it.each([
    ["a relative address", "/api/a/", "/api/", true],
    ["the base elsewhere", `${API}a/`, API, true],
    ["the page's origin, with the base elsewhere", `${window.location.origin}/a/`, API, true],
    ["a storage, with the base on the page's origin", "https://storage.example/b/1", "/api/", false],
    ["a storage, with the base elsewhere", "https://storage.example/b/1", API, false],
    ["another port", "https://api.example:8443/v1/a/", API, false],
    ["no address at all", "https://", API, false],
  ])("own address: %s", (_name, url, baseUrl, own) => {
    expect(isOwnAddress(url, baseUrl)).toBe(own);
  });

  it("without a page: the base address only", async () => {
    for (const name of ["origin", "location", "document"]) vi.stubGlobal(name, undefined);
    const post = (client: StapelClient) => client.post("/a/");
    expect(await seen({}, post)).toEqual([["/api/a/", "XMLHttpRequest"]]);
    expect(await seen({ baseUrl: API }, post)).toEqual([[`${API}a/`, "XMLHttpRequest"]]);
    expect(isOwnAddress("https://storage.example/b/1", "/api/")).toBe(false);
  });

  it("is not added when the option is off, and one of the call's own still goes", async () => {
    const off = { baseUrl: API, requestedWithHeader: false };
    expect(await seen(off, (client) => client.post("/a/"))).toEqual([[`${API}a/`, null]]);
    const headers = { [NAME]: "own" };
    expect(await seen(off, (client) => client.post("/a/", {}, { headers }))).toEqual([[`${API}a/`, "own"]]);
  });

  it("one that is set already is neither doubled nor changed, whatever its case", async () => {
    for (const name of ["X-Requested-With", "x-requested-with", "X-REQUESTED-WITH"]) {
      const headers = { [name]: "own" };
      const expected = [["/api/a/", "own"]];
      expect(await seen({}, (client) => client.post("/a/", {}, { headers }))).toEqual(expected);
      expect(await seen({ defaultHeaders: headers }, (client) => client.post("/a/"))).toEqual(expected);
    }
  });

  it("goes with the repeat after a refresh too, once", async () => {
    expect(await seen({}, (client) => client.post("/a/", { n: 1 }), { expired: true })).toEqual([
      ["/api/a/", "XMLHttpRequest"],
      ["/api/a/", "XMLHttpRequest"],
    ]);
  });

  it("createModuleRuntime passes the option on", async () => {
    for (const [option, expected] of [
      [{}, "XMLHttpRequest"],
      [{ requestedWithHeader: false }, null],
    ] as const) {
      const net = accountServer("ann");
      const { client } = createModuleRuntime((made) => made, { baseUrl: API, fetch: net.fetch, ...option });
      await client.post("/a/");
      expect(new Headers(net.calls[0]?.init.headers).get(NAME)).toBe(expected);
    }
  });
});
