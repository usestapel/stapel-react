/** Every wait for something a host gives ends, and leaves no timer behind. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStapelClient } from "../src/client.js";
import { createSessionManager, REFRESH_INFLIGHT_MARKER_KEY } from "../src/session.js";
import type { RefreshOutcome } from "../src/session.js";
import { within } from "../src/wait.js";
import { accountServer, deferred } from "./fixtures/accountServer.js";

const never = <T>(): Promise<T> => new Promise<T>(() => {});
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
/** Has it settled by now? */
function watch(promise: Promise<unknown>): () => boolean {
  let settled = false;
  promise.then(
    () => (settled = true),
    () => (settled = true)
  );
  return () => settled;
}

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers();
});
afterEach(async () => {
  // jsdom tells of a change of the storage in timers of its own, without delay.
  await pass(1);
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

describe("SessionManager", () => {
  it("nobody waits longer than 30 seconds for a refresh, and nobody is signed out", async () => {
    const answer = deferred<RefreshOutcome>();
    const doRefresh = vi.fn(() => answer.promise);
    const lost = vi.fn();
    const manager = createSessionManager({ initialStatus: "authenticated", doRefresh, onSessionLost: lost });
    const events: string[] = [];
    manager.on("session:refresh-unavailable", () => events.push("unavailable"));
    manager.on("session:refreshed", () => events.push("refreshed"));
    const first = [manager.refresh(), manager.refresh()];
    const settled = watch(first[1] as Promise<boolean>);
    await pass(29_999);
    expect(settled()).toBe(false);
    await pass(1);
    await expect(Promise.all(first)).resolves.toEqual([false, false]);
    expect(events).toEqual(["unavailable"]);

    // It is still the one under way: who comes now waits for the rest of it, 30 seconds again.
    const second = manager.refresh();
    await pass(30_000);
    await expect(second).resolves.toBe(false);
    const third = manager.refresh();
    await pass(5_000);
    answer.resolve("authenticated");
    await expect(third).resolves.toBe(true);
    expect(events).toEqual(["unavailable", "unavailable", "refreshed"]);
    expect(doRefresh).toHaveBeenCalledTimes(1);
    expect(manager.getStatus()).toBe("authenticated");
    expect(lost).not.toHaveBeenCalled();

    doRefresh.mockResolvedValue("authenticated");
    await expect(manager.refresh()).resolves.toBe(true);
    expect(doRefresh).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["anonymous", "anonymous"],
    [null, "unauthenticated"],
  ] as const)("a late answer nobody waits for any more is taken over (%s)", async (answer, status) => {
    const late = deferred<RefreshOutcome>();
    const manager = createSessionManager({ initialStatus: "authenticated", doRefresh: () => late.promise });
    void manager.refresh();
    await pass(31_000);
    expect(manager.getStatus()).toBe("authenticated");
    late.resolve(answer);
    await pass(0);
    expect(manager.getStatus()).toBe(status);
  });

  it("another refresh of the same session starts 120 seconds after one without an answer", async () => {
    const late = deferred<RefreshOutcome>();
    const doRefresh = vi.fn(() => late.promise);
    const manager = createSessionManager({ initialStatus: "authenticated", doRefresh });
    void manager.refresh();
    await pass(119_999);
    void manager.refresh();
    expect(doRefresh).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(manager.getStatus()).toBe("authenticated");
    doRefresh.mockResolvedValue("authenticated");
    await expect(manager.refresh()).resolves.toBe(true);
    expect(doRefresh).toHaveBeenCalledTimes(2);
    late.resolve(null);
    await pass(0);
    expect(manager.getStatus()).toBe("authenticated");
  });

  it("who asked in a session that ended is told once that there is no verdict, when another one is there", async () => {
    const manager = createSessionManager({ initialStatus: "authenticated", doRefresh: () => never() });
    const unavailable = vi.fn();
    manager.on("session:refresh-unavailable", unavailable);
    void manager.refresh();
    await manager.logout();
    manager.markAuthenticated();
    await pass(29_999);
    expect(unavailable).not.toHaveBeenCalled();
    await pass(90_001);
    expect(unavailable.mock.calls).toEqual([[{ status: "authenticated" }]]);
  });

  it("who asks while the page starts waits for the end of the first refresh, and is told once", async () => {
    const manager = createSessionManager({ doRefresh: () => never() });
    const unavailable = vi.fn();
    manager.on("session:refresh-unavailable", unavailable);
    const asked = [manager.refresh(), manager.refresh()];
    const ended = asked.map(watch);
    await pass(119_999);
    expect(ended.map((done) => done())).toEqual([false, false]);
    await pass(1);
    await expect(Promise.all(asked)).resolves.toEqual([false, false]);
    expect(unavailable.mock.calls).toEqual([[{ status: "initializing" }]]);
  });

  it("a session that begins during the first refresh waits 30 seconds for it", async () => {
    const answer = deferred<RefreshOutcome>();
    const manager = createSessionManager({ doRefresh: () => answer.promise });
    const started = watch(manager.refresh());
    manager.markAuthenticated();
    const live = manager.refresh();
    await pass(30_000);
    await expect(live).resolves.toBe(false);
    expect(started()).toBe(false);
    answer.resolve("authenticated");
    await pass(1);
    expect(started()).toBe(true);
    await pass(90_000);
  });

  it.each(["the host", "a request"])("a session that begins during a slow first refresh, asked for by %s, outlives its refusal", async (first) => {
    const answer = deferred<RefreshOutcome>();
    const lost = vi.fn();
    let starting = true;
    const manager = createSessionManager({
      doRefresh: async () => {
        const outcome = await answer.promise;
        if (outcome === null && !starting) await manager.sessionLost("expired");
        return outcome;
      },
      onSessionLost: lost,
    });
    if (first === "a request") void manager.refresh();
    void manager.refresh().finally(() => (starting = false));
    await pass(10_000);
    manager.markAuthenticated();
    await pass(25_000);
    answer.resolve(null);
    await pass(1);
    expect(manager.getStatus()).toBe("authenticated");
    expect(lost).not.toHaveBeenCalled();
    await pass(90_000);
  });

  it("the wait for the refresh of an ended session and that of the next one end each by itself", async () => {
    const manager = createSessionManager({ initialStatus: "authenticated", doRefresh: () => never() });
    const unavailable = vi.fn();
    manager.on("session:refresh-unavailable", unavailable);
    void manager.refresh();
    await manager.logout();
    manager.markAuthenticated();
    await pass(10_000);
    const next = manager.refresh();
    await pass(19_999);
    expect(unavailable).not.toHaveBeenCalled();
    await pass(1);
    expect(unavailable).toHaveBeenCalledTimes(1);
    // Nor does its end touch the wait for the next one's.
    const joined = watch(manager.refresh());
    await pass(10_000);
    await expect(next).resolves.toBe(false);
    expect(joined()).toBe(true);
    expect(unavailable).toHaveBeenCalledTimes(2);
    await pass(110_000);
  });

  it("doRefresh and onAuthRefresh are called as members of the options", async () => {
    const session = {
      initialStatus: "authenticated" as const,
      kept: "authenticated" as const,
      async doRefresh(): Promise<RefreshOutcome> {
        return this.kept;
      },
    };
    await expect(createSessionManager(session).refresh()).resolves.toBe(true);
    const net = accountServer("ann");
    net.state.expired = true;
    const host = {
      baseUrl: "/",
      fetch: net.fetch,
      kept: "fresh",
      async onAuthRefresh(): Promise<string> {
        net.state.expired = false;
        return this.kept;
      },
    };
    await createStapelClient(host).get("/notes/");
    expect(net.calls).toHaveLength(2);
  });

  it("the next session does not wait for the refresh of the one before", async () => {
    const early = deferred<RefreshOutcome>();
    const next = deferred<RefreshOutcome>();
    const answers = [early.promise, next.promise];
    const doRefresh = vi.fn(() => answers.shift() ?? never<RefreshOutcome>());
    const manager = createSessionManager({ initialStatus: "authenticated", doRefresh });
    const first = manager.refresh();
    await manager.logout();
    await expect(manager.refresh()).resolves.toBe(false);
    manager.markAuthenticated();
    const second = manager.refresh();
    expect(doRefresh).toHaveBeenCalledTimes(2);
    // The end of the first one takes nothing from the second.
    early.resolve(null);
    await expect(first).resolves.toBe(false);
    expect(sessionStorage.getItem(REFRESH_INFLIGHT_MARKER_KEY)).not.toBeNull();
    const joined = manager.refresh();
    expect(doRefresh).toHaveBeenCalledTimes(2);
    next.resolve("authenticated");
    await expect(Promise.all([second, joined])).resolves.toEqual([true, true]);
  });

  it.each([
    ["good", "anonymous"],
    ["bad", null],
    ["missing", "unavailable"],
  ] as const)("a guest becomes a member while a refresh hangs: a %s late answer changes nothing", async (_name, answer) => {
    const early = deferred<RefreshOutcome>();
    const next = deferred<RefreshOutcome>();
    const answers = [early.promise, next.promise];
    const doRefresh = vi.fn(() => answers.shift() ?? never<RefreshOutcome>());
    const lost = vi.fn();
    const manager = createSessionManager({ initialStatus: "anonymous", doRefresh, onSessionLost: lost });
    const events: string[] = [];
    manager.on("session:refreshed", () => events.push("refreshed"));
    manager.on("session:refresh-unavailable", () => events.push("no verdict"));
    const first = manager.refresh();
    manager.markAuthenticated();
    const second = manager.refresh();
    expect(doRefresh).toHaveBeenCalledTimes(2);
    early.resolve(answer);
    await expect(first).resolves.toBe(false);
    expect(manager.getStatus()).toBe("authenticated");
    expect(events).toEqual(["no verdict"]);
    // The second one is still the one to join.
    const joined = manager.refresh();
    expect(doRefresh).toHaveBeenCalledTimes(2);
    next.resolve("authenticated");
    await expect(Promise.all([second, joined])).resolves.toEqual([true, true]);
    expect(lost).not.toHaveBeenCalled();
  });

  it.each([
    ["anonymous", "markAnonymous"],
    ["authenticated", "markAuthenticated"],
    ["initializing", "markAuthenticated"],
    ["initializing", "markAnonymous"],
  ] as const)("a refresh of an %s session that calls %s itself: one refresh for a burst of 401s", async (initialStatus, own) => {
    const renewed = deferred<null>();
    const kind = own === "markAnonymous" ? "anonymous" : "authenticated";
    let token = "old";
    const doRefresh = vi.fn(async (): Promise<RefreshOutcome> => {
      await renewed.promise;
      token = "new";
      manager[own]();
      // Requests that arrive between the mark and the end of the refresh join it.
      late.push(client.get("/b/"));
      await new Promise((resolve) => setTimeout(resolve, 5));
      return kind;
    });
    const late: Promise<unknown>[] = [];
    const manager = createSessionManager({ initialStatus, doRefresh });
    const client = createStapelClient({
      baseUrl: "/",
      // Refused until the refresh has ended, whatever it carries.
      fetch: async (_input, init) =>
        new Response("{}", {
          status: ended && new Headers(init?.headers).get("authorization") === "Bearer new" ? 200 : 401,
        }),
      getToken: () => token,
      onAuthRefresh: async () => {
        const ok = await manager.refresh();
        ended = true;
        return ok ? token : null;
      },
    });
    let ended = false;
    const burst = [client.get("/a/"), client.get("/a/"), client.get("/a/")];
    await pass(0);
    renewed.resolve(null);
    await pass(10);
    await Promise.all([...burst, ...late]);
    expect(late).toHaveLength(1);
    expect(doRefresh).toHaveBeenCalledTimes(1);
    expect(manager.getStatus()).toBe(kind);
  });

  it.each(["anonymous", "unauthenticated", null] as const)(
    "a sign-in while the first refresh of a page hangs is kept, whatever that finds (%s)",
    async (answer) => {
      const early = deferred<RefreshOutcome>();
      const manager = createSessionManager({ doRefresh: () => early.promise });
      const first = manager.refresh();
      manager.markAuthenticated();
      early.resolve(answer);
      await expect(first).resolves.toBe(false);
      expect(manager.getStatus()).toBe("authenticated");
    }
  );

  it("a sign-out waits 5 seconds for a logout hook, and a late failure of it is handled", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    const manager = createSessionManager({ initialStatus: "authenticated", doRefresh: async () => null });
    manager.registerLogoutHook(() => never());
    manager.registerLogoutHook(
      () => new Promise((_resolve, reject) => setTimeout(() => reject(new Error("late")), 6_000))
    );
    const signedOut = watch(manager.logout());
    await pass(4_999);
    expect(signedOut()).toBe(false);
    await pass(1);
    expect(signedOut()).toBe(true);
    expect(manager.getStatus()).toBe("unauthenticated");
    await pass(1_000);
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 5));
    vi.useFakeTimers();
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("a mark from a clock that was set back holds no longer than a fresh one", async () => {
    const startedAt = Date.now() + 1_800_000;
    sessionStorage.setItem(REFRESH_INFLIGHT_MARKER_KEY, JSON.stringify({ startedAt }));
    const doRefresh = vi.fn(async () => "authenticated" as const);
    void createSessionManager({ doRefresh }).refresh();
    await pass(2_999);
    expect(doRefresh).not.toHaveBeenCalled();
    await pass(1);
    expect(doRefresh).toHaveBeenCalledTimes(1);
  });
});

it("the timer of a limit does not keep a Node process alive", async () => {
  vi.useRealTimers();
  const set = vi.spyOn(globalThis, "setTimeout");
  const answer = deferred<string>();
  const waiting = within(60_000, () => answer.promise, () => "late");
  const timer = set.mock.results[0]?.value as { hasRef(): boolean };
  set.mockRestore();
  expect(timer.hasRef()).toBe(false);
  answer.resolve("in time");
  await expect(waiting).resolves.toBe("in time");
  vi.useFakeTimers();
});

describe("client", () => {
  const reason = new Error("left the screen");
  function expired(options: Partial<Parameters<typeof createStapelClient>[0]>) {
    const net = accountServer("ann");
    net.state.expired = true;
    return { net, client: createStapelClient({ baseUrl: "/", fetch: net.fetch, ...options }) };
  }

  it("an onAuthRefresh may wait for the person, as long as that takes", async () => {
    const signedIn = deferred<string>();
    const { client, net } = expired({ onAuthRefresh: () => signedIn.promise });
    const request = client.post("/notes/");
    const settled = watch(request);
    await pass(10 * 60_000);
    expect(settled()).toBe(false);
    net.state.expired = false;
    signedIn.resolve("");
    await request;
    expect(net.calls).toHaveLength(2);
  });

  it.each(["onAuthRefresh", "getToken"] as const)("the caller's abort ends the wait for %s", async (seam) => {
    for (const early of [false, true]) {
      const caller = new AbortController();
      const added = vi.spyOn(caller.signal, "addEventListener");
      const removed = vi.spyOn(caller.signal, "removeEventListener");
      const asked = vi.fn(() => {
        if (early) caller.abort(reason);
        return never<string>();
      });
      const { client } = expired({ [seam]: asked });
      const outcome = expect(client.get("/a/", { signal: caller.signal })).rejects.toBe(reason);
      await pass(10);
      expect(asked).toHaveBeenCalledTimes(1);
      caller.abort(reason);
      await outcome;
      expect(removed.mock.calls).toEqual(added.mock.calls);
      await pass(30_000);
    }
  });

  it("an abort without a reason of its own reads as one", async () => {
    const caller = new AbortController();
    vi.spyOn(caller.signal, "reason", "get").mockReturnValue(undefined);
    const { client } = expired({ getToken: () => never() });
    const outcome = expect(client.get("/a/", { signal: caller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    await pass(0);
    caller.abort();
    await outcome;
  });
});
