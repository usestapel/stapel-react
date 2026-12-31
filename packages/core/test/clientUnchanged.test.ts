/** Without `getAccountId` nothing changes: what is sent, how often, and what is answered. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerAuthSeam } from "../src/authSeam.js";
import { createStapelClient } from "../src/client.js";
import { createModuleRuntime } from "../src/module.js";
import { createSessionManager } from "../src/session.js";
import type { RefreshOutcome } from "../src/session.js";
import { accountServer, deferred, jwt, settle } from "./fixtures/accountServer.js";

afterEach(() => registerAuthSeam(null));

describe("the wire", () => {
  it("each attempt has the same method, headers, body, credentials and signal as ever", async () => {
    const net = accountServer("ann");
    net.state.expired = true;
    net.state.stepUp = true;
    const getToken = vi.fn(() => jwt("ann"));
    const client = createStapelClient({
      baseUrl: "https://api.example/v1/",
      fetch: net.fetch,
      credentials: "include",
      defaultHeaders: { "X-Tenant": "t" },
      getToken,
      onAuthRefresh: async () => {
        net.state.expired = false;
        return jwt("ann", 2);
      },
      onVerificationChallenge: async () => ({ retry: true, token: "v1" }),
    });
    const { signal } = new AbortController();
    await client.post("/notes/", { a: 1 }, { signal, headers: { "x-one": "1" } });
    await client.get("/notes/", { headers: { "x-verification-token": "v0" } });
    const seen = net.calls.map(({ init }) => ({
      ...init,
      headers: Object.fromEntries(new Headers(init.headers)),
    }));
    const base = { "content-type": "application/json", "x-one": "1", "x-tenant": "t" };
    const sent = { ...base, "x-requested-with": "XMLHttpRequest" };
    const post = { method: "POST", body: '{"a":1}', credentials: "include", signal };
    const second = { ...sent, authorization: `Bearer ${jwt("ann", 2)}` };
    expect(seen).toEqual([
      { ...post, headers: { ...sent, authorization: `Bearer ${jwt("ann")}` } },
      { ...post, headers: second },
      { ...post, headers: { ...second, "x-verification-token": "v1" } },
      {
        method: "GET",
        credentials: "include",
        headers: { authorization: `Bearer ${jwt("ann")}`, "x-tenant": "t", "x-verification-token": "v0" },
      },
    ]);
    expect(net.calls.slice(0, 3).every(({ init }) => init.signal === signal)).toBe(true);
    expect("signal" in (net.calls[3]?.init ?? {})).toBe(false);
    expect(getToken).toHaveBeenCalledTimes(2);
  });

  it("a header the caller names the account with is sent as it is, refusal and all", async () => {
    const net = accountServer("bea");
    const client = createStapelClient({ baseUrl: "/", fetch: net.fetch });
    const headers = { "X-Stapel-Expected-Account": "ann" };
    await expect(client.post("/notes/", {}, { headers })).rejects.toMatchObject({
      status: 409,
      code: "error.409.account_mismatch",
    });
    expect(net.calls).toHaveLength(1);
  });

  it("a module's client keeps a header of the host's own, and repeats after a 401", async () => {
    registerAuthSeam({ getToken: () => null, onAuthRefresh: async () => "" });
    const headers = { "X-Stapel-Expected-Account": "ann" };
    for (const [ofClient, ofRequest] of [[{ defaultHeaders: headers }, {}], [{}, { headers }]] as const) {
      const net = accountServer("ann");
      const { client } = createModuleRuntime((made) => made, {
        baseUrl: "/",
        fetch: async (url, init) => {
          const response = await net.fetch(url, init);
          net.state.expired = false;
          return response;
        },
        ...ofClient,
      });
      net.state.expired = true;
      await expect(client.post("/notes/", {}, ofRequest)).resolves.toEqual({ as: "ann" });
      expect(net.calls.map(({ account }) => account)).toEqual(["ann", "ann"]);
      net.state.user = "bea";
      await expect(client.post("/notes/", {}, ofRequest)).rejects.toMatchObject({
        name: "StapelApiError",
        code: "error.409.account_mismatch",
      });
      expect(net.calls).toHaveLength(3);
    }
  });

  it("an Authorization header of the caller's own is not tied to whoever is signed in", async () => {
    const net = accountServer("ann");
    net.state.stepUp = true;
    let token = jwt("ann");
    const client = createStapelClient({
      baseUrl: "/",
      fetch: net.fetch,
      getToken: () => token,
      onVerificationChallenge: async () => {
        token = jwt("bea");
        return { retry: true, token: "v1" };
      },
    });
    await client.post("/notes/", {}, { headers: { Authorization: "Bearer key" } });
    expect(net.calls.map((call) => call.token)).toEqual(["key", "key"]);
  });

  it("a getToken that waits for the refresh under way does not hang", async () => {
    let token = "old";
    const running = deferred<undefined>();
    const net = accountServer("ann");
    const getToken = vi.fn(async () => {
      if (getToken.mock.calls.length > 1) await running.promise;
      return token;
    });
    net.state.expired = true;
    const client = createStapelClient({
      baseUrl: "/",
      fetch: net.fetch,
      getToken,
      onAuthRefresh: async () => {
        net.state.expired = false;
        running.resolve(undefined);
        return (token = "new");
      },
    });
    await expect(client.get("/a/")).resolves.toEqual({ as: "ann" });
    expect(getToken).toHaveBeenCalledTimes(1);
  });
});

describe("answers", () => {
  it("reach the caller whatever the session does meanwhile", async () => {
    const net = accountServer("ann");
    const manager = createSessionManager({ initialStatus: "authenticated", doRefresh: async () => null });
    const client = createStapelClient({ baseUrl: "/", fetch: net.fetch, getToken: () => null });
    const all = Promise.all([client.get("/a/"), client.post("/logout/"), manager.logout()]);
    await expect(all).resolves.toEqual([{ as: "ann" }, { as: "ann" }, undefined]);
  });

  it("a refused refresh is a 401 for each, and one lost session", async () => {
    const net = accountServer("ann");
    net.state.expired = true;
    const lost = vi.fn();
    const manager = createSessionManager({
      initialStatus: "authenticated",
      doRefresh: async () => null,
      onSessionLost: lost,
    });
    const client = createStapelClient({
      baseUrl: "/",
      fetch: net.fetch,
      onAuthRefresh: async () => ((await manager.refresh()) ? "" : null),
    });
    const all = await Promise.allSettled([client.get("/a/"), client.post("/b/")]);
    for (const one of all) expect(one).toMatchObject({ reason: { status: 401 } });
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it.each(["opaque-2", "a.b.c", "a.%%%.c"])("a token that cannot be read says nothing: %s", async (next) => {
    const net = accountServer("ann");
    net.state.expired = true;
    const client = createStapelClient({
      baseUrl: "/",
      fetch: net.fetch,
      getToken: () => jwt("ann"),
      onAuthRefresh: async () => {
        net.state.expired = false;
        return next;
      },
    });
    await expect(client.post("/notes/")).resolves.toEqual({ as: "ann" });
  });
});

describe("SessionManager", () => {
  it("a doRefresh that reports the loss and makes a guest is taken at its word", async () => {
    const manager = createSessionManager({
      initialStatus: "authenticated",
      doRefresh: async (): Promise<RefreshOutcome> => {
        await manager.sessionLost("expired");
        return "anonymous";
      },
    });
    await expect(manager.refresh()).resolves.toBe(true);
    expect(manager.getStatus()).toBe("anonymous");
  });

  it("what the first refresh finds is its own result, and the manager settles", async () => {
    let account = "ann";
    registerAuthSeam({
      getToken: () => null,
      onAuthRefresh: async () => null,
      ...{ getAccountId: () => account },
    });
    const manager = createSessionManager({
      doRefresh: async () => {
        account = "bea";
        manager.markAuthenticated();
        await settle();
        return "authenticated";
      },
    });
    await expect(manager.refresh()).resolves.toBe(true);
    await manager.whenReady();
    expect(manager.getStatus()).toBe("authenticated");
  });

  it("the auth seam speaks for the active manager, not for another one", async () => {
    let account = "ann";
    registerAuthSeam({
      getToken: () => null,
      onAuthRefresh: async () => null,
      ...{ getAccountId: () => account },
    });
    const make = (doRefresh: () => Promise<RefreshOutcome>) =>
      createSessionManager({ initialStatus: "authenticated", doRefresh });
    const earlier = make(async () => {
      account = "bea";
      return "authenticated";
    });
    make(async () => null);
    await expect(earlier.refresh()).resolves.toBe(true);
  });

  it("a refresh that lands during a slow sign-out does not undo it", async () => {
    const cleanUp = deferred<undefined>();
    const refreshed = deferred<undefined>();
    const manager = createSessionManager({
      initialStatus: "authenticated",
      doRefresh: async () => {
        await refreshed.promise;
        manager.markAuthenticated();
        return "authenticated";
      },
    });
    manager.registerLogoutHook(async () => void (await cleanUp.promise));
    const refresh = manager.refresh();
    const signedOut = manager.logout();
    await settle();
    refreshed.resolve(undefined);
    await refresh;
    cleanUp.resolve(undefined);
    await signedOut;
    expect(manager.getStatus()).toBe("unauthenticated");
  });

  it("a status marked unauthenticated before the refresh does not undo its success", async () => {
    const manager = createSessionManager({
      initialStatus: "authenticated",
      doRefresh: async () => "authenticated",
    });
    manager.markUnauthenticated();
    await expect(manager.refresh()).resolves.toBe(true);
    expect(manager.getStatus()).toBe("authenticated");
  });
});
