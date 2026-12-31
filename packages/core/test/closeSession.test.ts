/** `closeSession`, and what the late outcome of a refresh may still change. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerAuthSeam } from "../src/authSeam.js";
import { createStapelClient } from "../src/client.js";
import { closeSession } from "../src/closeSession.js";
import { createSessionManager, REFRESH_UNAVAILABLE } from "../src/session.js";
import type { RefreshOutcome } from "../src/session.js";
import { accountServer, deferred, settle } from "./fixtures/accountServer.js";

const CHANGED = { name: "SessionChangedError" };

afterEach(() => {
  registerAuthSeam(null);
  vi.unstubAllGlobals();
});

describe("closeSession", () => {
  let open: (() => void) | undefined;
  afterEach(() => open?.());

  it("every request on its way rejects at once, and nothing is repeated", async () => {
    const net = accountServer("ann");
    const refresh = deferred<string>();
    const onAuthRefresh = vi.fn(() => refresh.promise);
    const client = createStapelClient({ baseUrl: "/", fetch: net.fetch, onAuthRefresh });
    const plain = createStapelClient({ baseUrl: "/", fetch: net.fetch });
    net.state.expired = true;
    const refreshing = client.post("/a/");
    await settle();
    const late = client.post("/b/");
    const others = [plain.get("/c/"), plain.get("/d/", { headers: { Authorization: "Bearer key" } })];
    open = closeSession();
    for (const request of [refreshing, late, ...others]) {
      await expect(request).rejects.toMatchObject(CHANGED);
    }
    net.state.user = "bea";
    net.state.expired = false;
    refresh.resolve("");
    await settle();
    open();
    await settle();
    expect(net.saved).toEqual([]);
    expect(net.calls.filter(({ path }) => path === "/a/")).toHaveLength(1);
    expect(onAuthRefresh).toHaveBeenCalledTimes(1);
  });

  it("a 401 that comes after it refreshes nothing", async () => {
    const answer = deferred<Response>();
    const onAuthRefresh = vi.fn(async () => "");
    const fetch = (() => answer.promise) as unknown as typeof globalThis.fetch;
    const request = createStapelClient({ baseUrl: "/", fetch, onAuthRefresh }).post("/a/");
    const outcome = expect(request).rejects.toMatchObject(CHANGED);
    await settle();
    open = closeSession();
    answer.resolve(new Response("{}", { status: 401 }));
    await settle();
    await outcome;
    expect(onAuthRefresh).not.toHaveBeenCalled();
  });

  it("sends nothing more but requests with omitToken, until every holder lets go", async () => {
    const net = accountServer("ann");
    const client = createStapelClient({ baseUrl: "/", fetch: net.fetch });
    const first = closeSession();
    const second = (open = closeSession());
    await expect(client.get("/a/")).rejects.toMatchObject(CHANGED);
    await client.post("/sign-in/", {}, { omitToken: true });
    first();
    first();
    await expect(client.get("/b/")).rejects.toMatchObject(CHANGED);
    second();
    await client.get("/c/");
    expect(net.calls.map(({ path }) => path)).toEqual(["/sign-in/", "/c/"]);
  });

  it("nothing is refreshed, and refreshes under way are without effect in every manager", async () => {
    const make = () => {
      const refresh = deferred<RefreshOutcome>();
      const doRefresh = vi.fn(() => refresh.promise);
      const lost = vi.fn();
      const manager = createSessionManager({
        initialStatus: "authenticated",
        doRefresh,
        onSessionLost: lost,
      });
      return { refresh, doRefresh, lost, manager };
    };
    const [first, second, idle] = [make(), make(), make()];
    const running = [first.manager.refresh(), second.manager.refresh()];
    open = closeSession();
    await expect(idle.manager.refresh()).resolves.toBe(false);
    expect(idle.doRefresh).not.toHaveBeenCalled();
    first.refresh.resolve(null);
    second.refresh.resolve(null);
    await expect(Promise.all(running)).resolves.toEqual([false, false]);
    for (const { manager, lost } of [first, second, idle]) {
      expect(manager.getStatus()).toBe("authenticated");
      expect(lost).not.toHaveBeenCalled();
    }
  });

  it.each(["authenticated", null, REFRESH_UNAVAILABLE] as const)(
    "a manager that is still starting settles without a teardown (%s)",
    async (found) => {
      const refresh = deferred<RefreshOutcome>();
      const lost = vi.fn();
      const make = () =>
        createSessionManager({ doRefresh: () => refresh.promise, onSessionLost: lost });
      const [asked, askedWhileClosed] = [make(), make()];
      const running = asked.refresh();
      open = closeSession();
      void askedWhileClosed.refresh();
      refresh.resolve(found);
      await expect(running).resolves.toBe(false);
      await asked.whenReady();
      await askedWhileClosed.whenReady();
      expect(asked.getStatus()).toBe(found === "authenticated" ? found : "unauthenticated");
      expect(lost).not.toHaveBeenCalled();
    }
  );

  it("a handler that asks again at once is told once for each time somebody asks", async () => {
    const doRefresh = vi.fn(async () => "authenticated" as const);
    const manager = createSessionManager({ initialStatus: "authenticated", doRefresh });
    const again: Promise<boolean>[] = [];
    manager.on("session:refresh-unavailable", () => {
      if (again.length < 9) again.push(manager.refresh());
    });
    open = closeSession();
    await expect(manager.refresh()).resolves.toBe(false);
    expect(again).toHaveLength(1);
    await expect(manager.refresh()).resolves.toBe(false);
    expect(again).toHaveLength(2);
    await expect(Promise.all(again)).resolves.toEqual([false, false]);
    expect(doRefresh).not.toHaveBeenCalled();
  });

  it("opened again before the outcome, a refresh counts", async () => {
    const refresh = deferred<RefreshOutcome>();
    const manager = createSessionManager({ doRefresh: () => refresh.promise });
    const running = manager.refresh();
    closeSession()();
    refresh.resolve("authenticated");
    await expect(running).resolves.toBe(true);
    await manager.whenReady();
  });

  it("a page that comes back from the back-forward cache is loaded anew", () => {
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ reload } as unknown as Location);
    const show = (persisted: boolean): void => {
      window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
    };
    const add = vi.spyOn(window, "addEventListener");
    show(true);
    const first = closeSession();
    const second = (open = closeSession());
    expect(add.mock.calls.map(([name]) => name)).toEqual(["pageshow"]);
    show(false);
    expect(reload).not.toHaveBeenCalled();
    first();
    show(true);
    expect(reload).toHaveBeenCalledTimes(1);
    second();
    show(true);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it("a refresh asked for while closed answers false at once, beside one under way", async () => {
    const refresh = deferred<RefreshOutcome>();
    const manager = createSessionManager({
      initialStatus: "authenticated",
      doRefresh: () => refresh.promise,
    });
    const running = manager.refresh();
    open = closeSession();
    const asked = manager.refresh();
    open();
    refresh.resolve("authenticated");
    await expect(asked).resolves.toBe(false);
    await expect(running).resolves.toBe(true);
  });

  it("closed while a start waits for the previous page: nothing is asked", async () => {
    vi.useFakeTimers();
    const marker = JSON.stringify({ startedAt: Date.now() });
    const doRefresh = vi.fn(async () => "authenticated" as const);
    const manager = createSessionManager({
      doRefresh,
      refreshHandoffStorage: {
        getItem: () => marker,
        setItem: () => {},
        removeItem: () => {},
      } as unknown as Storage,
    });
    const running = manager.refresh();
    open = closeSession();
    await vi.advanceTimersByTimeAsync(10_000);
    vi.useRealTimers();
    await expect(running).resolves.toBe(false);
    await manager.whenReady();
    expect(doRefresh).not.toHaveBeenCalled();
  });

  it.each([undefined, {}])("works with no window to listen on (%s)", async (page) => {
    vi.stubGlobal("window", page);
    open = closeSession();
    const client = createStapelClient({ baseUrl: "/", fetch: accountServer().fetch });
    await expect(client.get("/a/")).rejects.toMatchObject(CHANGED);
    open();
  });
});

describe("SessionManager: a refresh belongs to the session that asked", () => {
  function managed() {
    const page: { account: string | null } = { account: "ann" };
    registerAuthSeam({
      getToken: () => null,
      onAuthRefresh: async () => null,
      getAccountId: () => page.account,
    });
    const refreshes: ((outcome: RefreshOutcome) => void)[] = [];
    const lost = vi.fn();
    const manager = createSessionManager({
      initialStatus: "authenticated",
      doRefresh: () => new Promise((resolve) => refreshes.push(resolve)),
      onSessionLost: lost,
    });
    return { page, manager, refreshes, lost };
  }

  it.each(["authenticated", "anonymous", null] as const)(
    "one member after another without a sign-out: the account tells them apart (late %s)",
    async (late) => {
      const { page, manager, refreshes, lost } = managed();
      const first = manager.refresh();
      page.account = "bea";
      manager.markAuthenticated();
      const second = manager.refresh();
      expect(refreshes).toHaveLength(2);
      refreshes[0]?.(late);
      await expect(first).resolves.toBe(false);
      expect(manager.getStatus()).toBe("authenticated");
      expect(lost).not.toHaveBeenCalled();
      refreshes[1]?.("authenticated");
      await expect(second).resolves.toBe(true);
    }
  );

  it.each(["authenticated", null] as const)("a late %s is not about the next session", async (late) => {
    for (const over of [true, false]) {
      const { page, manager, refreshes, lost } = managed();
      const first = manager.refresh();
      // Another person signs in over the session, or the same one after a sign-out.
      if (over) page.account = "bea";
      else await manager.logout();
      manager.markAnonymous();
      const second = manager.refresh();
      refreshes[0]?.(late);
      await expect(first).resolves.toBe(false);
      await settle();
      expect(manager.getStatus()).toBe("anonymous");
      expect(lost).not.toHaveBeenCalled();
      expect(refreshes).toHaveLength(2);
      refreshes[1]?.("authenticated");
      await expect(second).resolves.toBe(true);
    }
  });

  it("a late answer signs nobody in after a sign-out", async () => {
    const { manager, refreshes } = managed();
    const both = [manager.refresh()];
    await manager.logout();
    both.push(manager.refresh());
    refreshes[0]?.("authenticated");
    await expect(Promise.all(both)).resolves.toEqual([false, false]);
    expect(manager.getStatus()).toBe("unauthenticated");
    expect(refreshes).toHaveLength(1);
  });

  it.each([false, true])("a sign-in during the clean-up is one, with no refresh under way (one before: %s)", async (before) => {
    const { manager, refreshes } = managed();
    registerAuthSeam(null);
    if (before) {
      const refresh = manager.refresh();
      refreshes[0]?.("authenticated");
      await refresh;
    }
    const cleanUp = deferred<undefined>();
    manager.registerLogoutHook(async () => void (await cleanUp.promise));
    const signedOut = manager.logout();
    await Promise.resolve();
    manager.markAuthenticated();
    cleanUp.resolve(undefined);
    await signedOut;
    expect(manager.getStatus()).toBe("authenticated");
  });

  it("another person who signs in while the clean-up and the refresh still run stays", async () => {
    const { page, manager, refreshes } = managed();
    const cleanUp = deferred<undefined>();
    manager.registerLogoutHook(async () => void (await cleanUp.promise));
    const refresh = manager.refresh();
    const signedOut = manager.logout();
    await Promise.resolve();
    page.account = "bea";
    manager.markAuthenticated();
    refreshes[0]?.(null);
    cleanUp.resolve(undefined);
    await Promise.all([refresh, signedOut]);
    expect(manager.getStatus()).toBe("authenticated");
  });

  it.each([
    ["ann", "bea", "authenticated"],
    [null, "bea", "authenticated"],
    // Whoever has just signed out does not come back with a refresh.
    ["ann", "ann", "unauthenticated"],
    [null, null, "unauthenticated"],
  ] as const)("during the clean-up, with a refresh out that nobody asked for: %s, then %s", async (ended, next, status) => {
    const { page, manager, refreshes } = managed();
    const cleanUp = deferred<undefined>();
    manager.registerLogoutHook(async () => void (await cleanUp.promise));
    page.account = ended;
    const signedOut = manager.logout();
    page.account = null;
    const refresh = manager.refresh();
    expect(refreshes).toHaveLength(1);
    await Promise.resolve();
    page.account = next;
    manager.markAuthenticated();
    cleanUp.resolve(undefined);
    await signedOut;
    expect(manager.getStatus()).toBe(status);
    refreshes[0]?.(null);
    await refresh;
    expect(manager.getStatus()).toBe(status);
  });

  it.each(["lost", "logout"] as const)("what is marked before the clean-up (%s) has begun is cleaned up too", async (how) => {
    const { page, manager, refreshes } = managed();
    const data: string[] = [];
    manager.registerLogoutHook(() => void data.splice(0));
    void manager.refresh();
    const ended = how === "lost" ? manager.sessionLost() : manager.logout();
    data.push("theirs");
    page.account = "bea";
    manager.markAuthenticated();
    await ended;
    expect(data).toEqual([]);
    expect(manager.getStatus()).toBe("unauthenticated");
    // Nobody is there: nothing is refreshed for them.
    await expect(manager.refresh()).resolves.toBe(false);
    expect(refreshes).toHaveLength(1);
    // The next mark begins a session with a refresh of its own.
    manager.markAuthenticated();
    const refresh = manager.refresh();
    refreshes[1]?.("authenticated");
    await expect(refresh).resolves.toBe(true);
  });

  it.each([
    ["ann", "authenticated", true],
    [null, "authenticated", true],
    // The outcome is about the guest who was there before.
    ["ann", "anonymous", false],
    ["bea", "authenticated", false],
  ] as const)("a guest is a member by the end of the refresh (account %s, outcome %s)", async (account, outcome, own) => {
    const { page, manager, refreshes } = managed();
    if (account === null) page.account = null;
    manager.markAnonymous();
    const refreshed = vi.fn();
    manager.on("session:refreshed", refreshed);
    const refresh = manager.refresh();
    page.account = account;
    manager.markAuthenticated();
    refreshes[0]?.(outcome);
    await expect(refresh).resolves.toBe(own);
    expect(refreshed).toHaveBeenCalledTimes(own ? 1 : 0);
    expect(manager.getStatus()).toBe("authenticated");
  });

  it("a guest who became a member and is being signed out is not refreshed", async () => {
    const { manager, refreshes } = managed();
    manager.markAnonymous();
    const refreshed = vi.fn();
    manager.on("session:refreshed", refreshed);
    const cleanUp = deferred<undefined>();
    manager.registerLogoutHook(async () => void (await cleanUp.promise));
    const refresh = manager.refresh();
    manager.markAuthenticated();
    const signedOut = manager.logout();
    refreshes[0]?.("authenticated");
    await expect(refresh).resolves.toBe(false);
    cleanUp.resolve(undefined);
    await signedOut;
    expect(refreshed).not.toHaveBeenCalled();
    expect(manager.getStatus()).toBe("unauthenticated");
  });

  it("the outcome for a guest says nothing about a member who signed in after a sign-out", async () => {
    const { page, manager, refreshes } = managed();
    page.account = null;
    manager.markAnonymous();
    const refresh = manager.refresh();
    await manager.logout();
    manager.markAnonymous();
    manager.markAuthenticated();
    refreshes[0]?.("authenticated");
    await expect(refresh).resolves.toBe(false);
  });

  it("a guest session begun by onSessionLost is not lost again with the refusal that led to it", async () => {
    const lost = vi.fn();
    const manager = createSessionManager({
      initialStatus: "authenticated",
      // Ends the session with a reason of its own, then reports the refusal.
      doRefresh: async () => {
        await manager.sessionLost("revoked");
        return null;
      },
      onSessionLost: async (reason) => {
        lost(reason);
        await settle();
        manager.markAnonymous();
      },
    });
    await expect(manager.refresh()).resolves.toBe(false);
    expect(lost.mock.calls).toEqual([["revoked"]]);
    expect(manager.getStatus()).toBe("anonymous");
  });

  it("a refusal asked for by nobody does not end a session that began meanwhile", async () => {
    const refresh = deferred<RefreshOutcome>();
    const lost = vi.fn();
    const manager = createSessionManager({
      initialStatus: "unauthenticated",
      doRefresh: () => refresh.promise,
      onSessionLost: lost,
    });
    const asked = manager.refresh();
    manager.markAuthenticated();
    refresh.resolve(null);
    await expect(asked).resolves.toBe(false);
    expect(manager.getStatus()).toBe("authenticated");
    expect(lost).not.toHaveBeenCalled();
  });

  it.each(["lost", "logout"] as const)("a slow clean-up (%s) does not end a session that began meanwhile", async (how) => {
    const { manager, lost } = managed();
    const cleanUp = deferred<undefined>();
    manager.registerLogoutHook(() => cleanUp.promise.then(() => {}));
    const ended = how === "lost" ? manager.sessionLost() : manager.logout();
    await Promise.resolve();
    manager.markAuthenticated();
    cleanUp.resolve(undefined);
    expect(await ended).toBe(how === "lost" ? false : undefined);
    expect(manager.getStatus()).toBe("authenticated");
    expect(lost).not.toHaveBeenCalled();
  });
});
