/** A request is made for one person, and is repeated for that person only. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { accountMerged } from "../src/account.js";
import { registerAuthSeam } from "../src/authSeam.js";
import type { AuthSeam } from "../src/authSeam.js";
import { createStapelClient } from "../src/client.js";
import type { StapelClientOptions } from "../src/client.js";
import { isSessionChangedError, SessionChangedError } from "../src/closeSession.js";
import { errorStatus, isStapelApiError, StapelApiError, toStapelApiError } from "../src/errors.js";
import { formatFlowError, toFlowError } from "../src/flows/flowError.js";
import { coreErrorBundle } from "../src/i18n/coreErrors.js";
import { createModuleRuntime } from "../src/module.js";
import { accountServer, deferred, jwt, settle } from "./fixtures/accountServer.js";

const CHANGED = { name: "SessionChangedError" };
const MISMATCH = { name: "StapelApiError", status: 409, code: "error.409.account_mismatch" };

afterEach(() => {
  registerAuthSeam(null);
  vi.unstubAllGlobals();
});

/** The screen of `screen`, with the seams an authenticating module gives. */
function tab(user = "ann", extra: Partial<StapelClientOptions> = {}, kind = "own") {
  const net = accountServer(user);
  const page = { screen: user as string | null, token: null as string | null };
  const gate: Record<"refresh" | "stepUp", Promise<unknown>> = {
    refresh: Promise.resolve(),
    stepUp: Promise.resolve(),
  };
  const plain = createStapelClient({ baseUrl: "/", fetch: net.fetch });
  const asked = vi.fn();
  const seam = {
    getToken: () => page.token,
    onAuthRefresh: async () => {
      await gate.refresh;
      await plain.post("/token/refresh/", undefined, { omitAccount: true });
      return page.token ?? "";
    },
    onVerificationChallenge: async () => {
      await gate.stepUp;
      return { retry: true, token: "v1" };
    },
    getAccountId: () => page.screen,
    onAccountMismatch: async (): Promise<string | null> => {
      asked();
      const me = async () =>
        (await plain.get<{ id: string }>("/me/", { omitAccount: true })).id;
      return me().catch(async (error: unknown) => {
        if (errorStatus(error) !== 401) throw error;
        await seam.onAuthRefresh();
        return me();
      });
    },
  };
  const options = { baseUrl: "/", fetch: net.fetch };
  registerAuthSeam({ ...seam, ...(extra as Partial<AuthSeam>) });
  const client =
    kind === "own"
      ? createStapelClient({ ...options, ...seam, ...extra })
      : createModuleRuntime((made) => made, options).client;
  const sent = () => net.calls.filter(({ path }) => path !== "/me/" && path !== "/token/refresh/");
  return { net, page, gate, seam, client, asked, sent };
}

describe.each(["own", "module"])("%s client", (kind) => {
  it.each(["cookie", "bearer"])("%s: another person signs in before the repeat", async (mode) => {
    for (const how of ["refresh", "stepUp"] as const) {
      const t = tab("ann", {}, kind);
      if (mode === "bearer") t.page.token = jwt("ann");
      t.net.state[how === "refresh" ? "expired" : "stepUp"] = true;
      const gate = deferred<undefined>();
      t.gate[how] = gate.promise;
      const request = t.client.post("/notes/", { a: 1 });
      await settle();
      t.net.state.user = t.page.screen = "bea";
      if (mode === "bearer") t.page.token = jwt("bea");
      gate.resolve(undefined);
      await expect(request).rejects.toMatchObject(CHANGED);
      expect(t.net.saved).toEqual([]);
      expect(t.sent()).toHaveLength(1);
    }
  });

  it("an old page never saves with the cookies of the next person", async () => {
    for (const expired of [false, true]) {
      const t = tab("ann", {}, kind);
      t.net.state.user = "bea";
      t.net.state.expired = expired;
      await expect(t.client.post("/notes/", {})).rejects.toMatchObject(CHANGED);
      await expect(t.client.get("/notes/")).rejects.toMatchObject(CHANGED);
      expect(t.net.saved).toEqual([]);
      expect(t.sent().map(({ account }) => account)).toEqual(["ann", "ann"]);
    }
  });

  it("the same person after all: repeated once, with the same body", async () => {
    const t = tab("ann", {}, kind);
    t.net.state.user = null;
    const who = deferred<undefined>();
    t.gate.refresh = who.promise;
    const requests = [t.client.post("/a/", { n: 1 }), t.client.post("/b/", { n: 2 })];
    await settle();
    // The refresh that brings the access back is part of the answer.
    t.net.state.user = "ann";
    who.resolve(undefined);
    await expect(Promise.all(requests)).resolves.toEqual([{ as: "ann" }, { as: "ann" }]);
    expect(t.net.saved.map(({ body }) => body)).toEqual(['{"n":1}', '{"n":2}']);
    expect(t.asked).toHaveBeenCalledTimes(1);
  });
});

describe("a first attempt that waits for its token", () => {
  it.each(["bea", null])("the screen is %s by then", async (now) => {
    const token = deferred<null>();
    const t = tab("ann", { getToken: () => token.promise });
    const request = t.client.post("/logout/");
    t.page.screen = now;
    token.resolve(null);
    if (now === null) await expect(request).resolves.toEqual({ as: "ann" });
    else await expect(request).rejects.toMatchObject(CHANGED);
    expect(t.net.calls.map(({ account }) => account)).toEqual(now === null ? ["ann"] : []);
  });
});

describe("a repeat", () => {
  it.each([
    ["the account is not known any more", (t: ReturnType<typeof tab>) => (t.page.screen = null)],
    ["the token is gone", (t: ReturnType<typeof tab>) => (t.page.token = null)],
    ["the token is another person's", (t: ReturnType<typeof tab>) => (t.page.token = jwt("bea"))],
  ])("is not made when %s", async (_name, change) => {
    const t = tab();
    t.page.token = jwt("ann");
    t.net.state.stepUp = true;
    const gate = deferred<undefined>();
    t.gate.stepUp = gate.promise;
    const request = t.client.post("/notes/");
    await settle();
    change(t);
    gate.resolve(undefined);
    await expect(request).rejects.toMatchObject(CHANGED);
    expect(t.net.saved).toEqual([]);
  });

  it("compares with the token the request was first sent with", async () => {
    const t = tab("ann", { getAccountId: () => null });
    t.page.token = jwt("ann");
    t.net.state.stepUp = true;
    const gate = deferred<undefined>();
    t.gate.stepUp = gate.promise;
    const request = t.client.post("/notes/");
    await settle();
    t.page.token = "opaque";
    t.net.state.expired = true;
    const refresh = deferred<undefined>();
    t.gate.refresh = refresh.promise;
    gate.resolve(undefined);
    await settle();
    t.page.token = jwt("bea");
    refresh.resolve(undefined);
    await expect(request).rejects.toMatchObject(CHANGED);
    expect(t.net.calls.map(({ token }) => token).filter(Boolean)).toEqual([jwt("ann"), "opaque"]);
  });

  it("the caller's abort is told as such", async () => {
    const t = tab();
    t.net.state.stepUp = true;
    const gate = deferred<undefined>();
    t.gate.stepUp = gate.promise;
    const caller = new AbortController();
    const reason = new Error("left the screen");
    const request = t.client.post("/notes/", {}, { signal: caller.signal });
    await settle();
    t.page.screen = "bea";
    caller.abort(reason);
    gate.resolve(undefined);
    await expect(request).rejects.toBe(reason);
  });
});

describe("a refusal by the server", () => {
  const confirm = { onAccountMismatch: async () => "ann" };

  it("a write refused twice: the server's own error", async () => {
    const t = tab("ann", confirm);
    t.net.state.deaf = true;
    await expect(t.client.post("/notes/")).rejects.toMatchObject(MISMATCH);
    expect(t.sent()).toHaveLength(2);
  });

  it("a read refused twice is asked once more as nobody", async () => {
    const t = tab("ann", confirm);
    t.page.token = jwt("ann");
    t.net.state.deaf = true;
    await expect(t.client.get("/news/")).resolves.toEqual({ as: null });
    const headers = { "X-Stapel-Expected-Account": "ann" };
    await expect(t.client.get("/news/", { headers })).resolves.toEqual({ as: null });
    const names = t.sent().map(({ account }) => account);
    expect(names).toEqual(["ann", "ann", null, "ann", "ann", null]);
    expect(t.sent()[2]).toMatchObject({ token: null, init: { credentials: "omit" } });
    await expect(t.client.get("/notes/")).rejects.toMatchObject(MISMATCH);
  });

  it("what the next person may read never arrives", async () => {
    // Another person signs in between the answer of the ask and the repeat.
    const t = tab("ann", confirm);
    t.net.state.user = "bea";
    await expect(t.client.get("/notes/")).rejects.toMatchObject(MISMATCH);
    await expect(t.client.get("/news/")).resolves.toEqual({ as: null });
  });

  it.each([
    ["no refresh", undefined],
    ["a refused refresh", async () => null],
  ])("a public read keeps its answer when the access has expired: %s", async (_name, refresh) => {
    const net = accountServer("ann");
    net.state.expired = true;
    const client = createStapelClient({
      baseUrl: "/",
      fetch: net.fetch,
      getAccountId: () => "ann",
      ...(refresh && { onAuthRefresh: refresh }),
    });
    await expect(client.get("/news/")).resolves.toEqual({ as: null });
    await expect(client.get("/notes/")).rejects.toMatchObject({ status: 401 });
    expect(net.calls).toHaveLength(4);
    await expect(client.post("/news/")).rejects.toMatchObject({ status: 401 });
    expect(net.calls).toHaveLength(5);
  });

  it("no network for the last try: the refusal; the caller's abort: its reason", async () => {
    const reason = new Error("left the screen");
    for (const abort of [false, true]) {
      const caller = new AbortController();
      const net = accountServer(null);
      const client = createStapelClient({
        baseUrl: "/",
        fetch: async (url, init) => {
          if (init?.credentials !== "omit") return net.fetch(url, init);
          if (abort) caller.abort(reason);
          throw new TypeError("no network");
        },
        getAccountId: () => "ann",
        onAccountMismatch: async () => "ann",
      });
      const request = client.get("/news/", { signal: caller.signal });
      await expect(request).rejects.toMatchObject(abort ? { message: reason.message } : MISMATCH);
    }
  });

  it("a 401 is not told to the next person", async () => {
    for (const [now, expected] of [["bea", CHANGED], [null, { status: 401 }]] as const) {
      const refresh = deferred<null>();
      const t = tab("ann", { onAuthRefresh: () => refresh.promise });
      t.net.state.expired = true;
      const request = t.client.post("/notes/");
      await settle();
      t.page.screen = now;
      refresh.resolve(null);
      await expect(request).rejects.toMatchObject(expected);
    }
  });

  it("the ask ends after 15 seconds, one that waits for itself included", async () => {
    vi.useFakeTimers();
    try {
      const net = accountServer("bea");
      const client = createStapelClient({
        baseUrl: "/",
        fetch: net.fetch,
        getAccountId: () => "ann",
        // `omitAccount` is missing.
        onAccountMismatch: async () => (await client.get<{ id: string }>("/me/")).id,
      });
      const request = expect(client.post("/notes/")).rejects.toMatchObject(MISMATCH);
      await vi.advanceTimersByTimeAsync(15_000);
      await request;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("an answered ask leaves no timer and no listener, and the signal goes with every attempt", async () => {
    vi.useFakeTimers();
    try {
      const { signal } = new AbortController();
      const added = vi.spyOn(signal, "addEventListener");
      const removed = vi.spyOn(signal, "removeEventListener");
      const t = tab("ann", confirm);
      t.net.state.deaf = true;
      await t.client.get("/news/", { signal });
      expect(t.sent().map(({ init }) => init.signal)).toEqual([signal, signal, signal]);
      expect(removed.mock.calls).toEqual(added.mock.calls);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a caller who left before the ask does not wait for it", async () => {
    const reason = new Error("left the screen");
    const caller = new AbortController();
    const net = accountServer("bea");
    const client = createStapelClient({
      baseUrl: "/",
      fetch: async (url, init) => {
        const response = await net.fetch(url, init);
        caller.abort(reason);
        return response;
      },
      getAccountId: () => "ann",
      onAccountMismatch: () => new Promise(() => {}),
    });
    await expect(client.post("/a/", {}, { signal: caller.signal })).rejects.toBe(reason);
  });

  it("the caller's abort ends its wait for the ask, and nobody else's", async () => {
    const answer = deferred<string>();
    const t = tab("ann", { onAccountMismatch: () => answer.promise });
    t.net.state.user = "bea";
    const reason = new Error("left the screen");
    const caller = new AbortController();
    const request = t.client.post("/a/", {}, { signal: caller.signal });
    const other = t.client.post("/b/", {}, { signal: new AbortController().signal });
    await settle();
    caller.abort(reason);
    await expect(request).rejects.toBe(reason);
    t.net.state.user = "ann";
    answer.resolve("ann");
    await expect(other).resolves.toEqual({ as: "ann" });
  });

  it("a request that was not named has nobody to ask about", async () => {
    const ask = vi.fn(async () => "ann");
    const client = createStapelClient({
      baseUrl: "/",
      fetch: (async () =>
        new Response('{"localizable_error":"error.409.account_mismatch"}', {
          status: 409,
        })) as unknown as typeof globalThis.fetch,
      getAccountId: () => "ann",
      onAccountMismatch: ask,
      accountHeader: "never",
    });
    await expect(client.post("/a/")).rejects.toMatchObject(MISMATCH);
    expect(ask).not.toHaveBeenCalled();
  });

  it("nobody to ask, or nobody there: not repeated", async () => {
    const seam = { getAccountId: () => "ann" };
    const net = accountServer("bea");
    const bare = createStapelClient({ baseUrl: "/", fetch: net.fetch, ...seam });
    await expect(bare.post("/notes/")).rejects.toMatchObject(CHANGED);
    const t = tab("ann", { onAccountMismatch: async () => null });
    t.net.state.user = "bea";
    await expect(t.client.post("/notes/")).rejects.toMatchObject(CHANGED);
    expect([net.calls.length, t.sent().length]).toEqual([1, 1]);
  });

  it("who it is cannot be asked: the refusal itself, nothing repeated; the next one asks again", async () => {
    const failures = [
      new TypeError("no network"),
      new StapelApiError({ code: "error.503.x", message: "", status: 503 }),
    ];
    const ask = vi.fn(async (): Promise<string | null> => {
      const failure = failures.shift();
      if (failure) throw failure;
      return null;
    });
    const t = tab("ann", { onAccountMismatch: ask });
    t.net.state.user = "bea";
    await expect(t.client.post("/notes/")).rejects.toMatchObject(MISMATCH);
    await expect(t.client.get("/notes/")).rejects.toMatchObject(MISMATCH);
    expect(t.sent()).toHaveLength(2);
    await expect(t.client.post("/notes/")).rejects.toMatchObject(CHANGED);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("the repeat takes the token of a refresh made while asking", async () => {
    const t = tab("ann", {
      onAccountMismatch: async () => {
        t.page.token = jwt("ann", 3);
        t.net.state.user = "ann";
        return "ann";
      },
      onAuthRefresh: async () => {
        t.net.state.expired = false;
        t.net.state.user = null;
        return jwt("ann", 2);
      },
    });
    t.page.token = jwt("ann");
    t.net.state.expired = true;
    await t.client.post("/notes/");
    expect(t.sent().map(({ token }) => token)).toEqual([jwt("ann"), jwt("ann", 2), jwt("ann", 3)]);
  });

  it("a stream is sent once", async () => {
    const t = tab("ann", confirm);
    t.net.state.user = "bea";
    await expect(t.client.post("/files/", new ReadableStream())).rejects.toMatchObject(MISMATCH);
    expect(t.sent()).toHaveLength(1);
  });

  it("another 409 is the caller's", async () => {
    const ask = vi.fn(async () => "ann");
    const client = createStapelClient({
      baseUrl: "/",
      fetch: (async () =>
        new Response('{"localizable_error":"error.409.taken"}', {
          status: 409,
        })) as unknown as typeof globalThis.fetch,
      getAccountId: () => "ann",
      onAccountMismatch: ask,
    });
    await expect(client.post("/a/")).rejects.toMatchObject({ code: "error.409.taken" });
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("accountMerged", () => {
  async function upload(guest: string, member: string, merge: boolean) {
    const t = tab(guest);
    await t.client.put("/parts/1/", "one");
    const gate = deferred<undefined>();
    t.gate.refresh = gate.promise;
    // The cookies are the member's already, the screen is still the guest's.
    t.net.state.user = member;
    t.net.state.expired = true;
    const second = t.client.put("/parts/2/", "two");
    await settle();
    t.page.screen = member;
    if (merge) accountMerged(guest, member);
    gate.resolve(undefined);
    const result = await second.catch((error: unknown) => error);
    await t.client.put("/parts/3/", "three");
    return { t, result };
  }

  it("what the guest began goes on, each part once", async () => {
    const { t } = await upload("guest-1", "member-1", true);
    expect(t.net.saved).toEqual([
      { as: "guest-1", body: "one" },
      { as: "member-1", body: "two" },
      { as: "member-1", body: "three" },
    ]);
    expect(t.sent().map(({ account }) => account)).toEqual([
      "guest-1",
      "guest-1",
      "member-1",
      "member-1",
    ]);
  });

  it("without the word of a merge another id is another person", async () => {
    const { t, result } = await upload("guest-2", "member-2", false);
    expect(result).toMatchObject(CHANGED);
    expect(t.net.saved.map(({ body }) => body)).toEqual(["one", "three"]);
  });

  it("said twice, backwards or of one account, it changes nothing and ends", async () => {
    for (const [from, to] of [["a", "b"], ["b", "c"], ["b", "a"], ["a", "a"], ["c", "a"]] as const) {
      accountMerged(from, to);
    }
    const net = accountServer("c");
    const client = createStapelClient({ baseUrl: "/", fetch: net.fetch, getAccountId: () => "a" });
    await client.get("/notes/");
    expect(net.calls[0]?.account).toBe("c");
  });

  it("the tokens of both are one person's, along a chain and never in a circle", async () => {
    const t = tab("g");
    t.page.token = jwt("g");
    t.net.state.stepUp = true;
    const gate = deferred<undefined>();
    t.gate.stepUp = gate.promise;
    const request = t.client.post("/notes/");
    await settle();
    accountMerged("g", "m");
    accountMerged("m", "m2");
    accountMerged("m2", "g");
    t.net.state.user = t.page.screen = "m2";
    t.page.token = jwt("m2");
    gate.resolve(undefined);
    await expect(request).resolves.toEqual({ as: "m2" });
  });
});

describe("where the account is named", () => {
  const named = async (
    options: Partial<StapelClientOptions>,
    request: Parameters<ReturnType<typeof createStapelClient>["request"]>[1] = {}
  ): Promise<string | null | undefined> => {
    const net = accountServer("ann");
    await createStapelClient({
      baseUrl: "/api/",
      fetch: net.fetch,
      getAccountId: () => "ann",
      ...options,
    }).request("/a/", request);
    return net.calls[0]?.account;
  };
  const other = { baseUrl: "https://api.example/v1/" };

  it("in a page: its own origin, another one only when told so", async () => {
    expect(await named({})).toBe("ann");
    expect(await named({ baseUrl: `${window.location.origin}/api/` })).toBe("ann");
    expect(await named(other)).toBeNull();
    expect(await named({ ...other, accountHeader: "always" })).toBe("ann");
    expect(await named({ accountHeader: "never" })).toBeNull();
    const net = accountServer("ann");
    registerAuthSeam({ getToken: () => null, onAuthRefresh: async () => null, getAccountId: () => "ann" });
    const { client } = createModuleRuntime((made) => made, {
      ...other,
      fetch: net.fetch,
      accountHeader: "always",
    });
    await client.get("/a/");
    expect(net.calls[0]?.account).toBe("ann");
  });

  it("in a worker: on its own origin", async () => {
    vi.stubGlobal("document", undefined);
    expect(await named(other)).toBeNull();
  });

  it("where there is no origin: everywhere", async () => {
    vi.stubGlobal("origin", undefined);
    vi.stubGlobal("location", undefined);
    expect(await named(other)).toBe("ann");
  });

  it.each([
    ["a worker", "https://app.example", "https://app.example/w.js", undefined, "ann"],
    ["a blank frame", "https://app.example", "about:blank", "https://app.example/", "ann"],
    ["a sandboxed frame", "null", "https://app.example/", "https://app.example/", null],
    ["an old browser", undefined, "https://app.example/", "https://app.example/", "ann"],
  ])("%s: the origin the browser compares with", async (_name, origin, href, baseURI, expected) => {
    const address = href.startsWith("http") ? new URL(href).origin : "null";
    vi.stubGlobal("origin", origin);
    vi.stubGlobal("location", { href, origin: address });
    vi.stubGlobal("document", baseURI === undefined ? undefined : { baseURI });
    expect(await named({})).toBe(expected);
    expect(await named(other)).toBeNull();
  });

  it("not when the account is unknown, or the request is not the person's", async () => {
    const unknown = (): never => {
      throw new Error("no account");
    };
    expect(await named({ getAccountId: () => null })).toBeNull();
    expect(await named({ getAccountId: () => "" })).toBeNull();
    expect(await named({ getAccountId: unknown })).toBeNull();
    expect(await named({}, { omitAccount: true })).toBeNull();
    expect(await named({}, { omitToken: true })).toBeNull();
    expect(await named({}, { headers: { authorization: "Bearer key" } })).toBeNull();
  });

  it("a renewal names nobody by itself", async () => {
    const send = async (path: string, request: { headers?: Record<string, string> } = {}) => {
      const net = accountServer("ann");
      const accountHeader = "always" as const;
      const options = { baseUrl: "/auth/api/", fetch: net.fetch, getAccountId: () => "ann", accountHeader };
      await createStapelClient(options).post(path, undefined, request);
      return net.calls[0]?.account;
    };
    expect(await send("/token/refresh/")).toBeNull();
    expect(await send("v1/token/refresh/?a=1")).toBeNull();
    expect(await send("/token/refresh")).toBeNull();
    expect(await send("/notes/")).toBe("ann");
    expect(await send("/token/refresh/notes/")).toBe("ann");
    expect(await send("/notes/?next=/token/refresh/")).toBe("ann");
    const headers = { "x-stapel-expected-account": "ann" };
    expect(await send("/token/refresh/", { headers })).toBe("ann");
  });

  it("once, beside a header of the caller or of a fetch that sets its own", async () => {
    const headers = { "x-STAPEL-expected-account": "ann" };
    expect(await named({ getAccountId: () => "bea" }, { headers })).toBe("ann");
    expect(await named({ ...other, defaultHeaders: headers })).toBe("ann");
    const net = accountServer("ann");
    const client = createStapelClient({
      baseUrl: "/",
      getAccountId: () => "ann",
      fetch: (url, init) => {
        const own = new Headers(init?.headers);
        own.set("X-Stapel-Expected-Account", "ann");
        return net.fetch(url, { ...init, headers: own });
      },
    });
    await expect(client.post("/a/")).resolves.toEqual({ as: "ann" });
    expect(net.calls[0]?.account).toBe("ann");
  });
});

it("SessionChangedError is not the server's refusal, and reads as a 4xx to a retry rule", () => {
  const error = new SessionChangedError();
  expect(isSessionChangedError(error)).toBe(true);
  expect(isStapelApiError(error)).toBe(false);
  expect(errorStatus(error)).toBe(409);
});

it("SessionChangedError says the same sentence, however it is folded", () => {
  const error = new SessionChangedError();
  const folded = toFlowError(error, "pair.error.unknown");
  expect(folded).toEqual(toFlowError(toStapelApiError(error)));
  expect(formatFlowError(folded, coreErrorBundle("en"))).toBe(coreErrorBundle("en")["stapel.http.409"]);
});
