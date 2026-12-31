import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateSessionManagerOptions, RefreshOutcome } from "../src/session.js";

/** Exclusive locks in the order of asking, as `navigator.locks` gives them. */
function fakeLocks() {
  const queues = new Map<string, Promise<unknown>>();
  const names: string[] = [];
  return {
    names,
    request(name: string, work: () => unknown): Promise<unknown> {
      names.push(name);
      const turn = (queues.get(name) ?? Promise.resolve()).then(work);
      queues.set(name, turn.catch(() => undefined));
      return turn;
    },
  };
}

function setLocks(locks: unknown): void {
  Object.defineProperty(navigator, "locks", { configurable: true, value: locks });
}

const NAME = "stapel.session-refresh";
const passed = (ms: number) => vi.advanceTimersByTimeAsync(ms);

interface PageOptions extends Partial<CreateSessionManagerOptions> {
  account?: string | null;
}

/** A page of its own: modules, manager and auth seam; the storage and the locks are shared. */
async function page({ account = "a", ...options }: PageOptions = {}) {
  vi.resetModules();
  const core = await import("../src/index.js");
  const answers: ((outcome: RefreshOutcome) => void)[] = [];
  const doRefresh = vi.fn(
    () => new Promise<RefreshOutcome>((resolve) => void answers.push(resolve))
  );
  const who = { account };
  core.registerAuthSeam({
    getToken: () => null,
    onAuthRefresh: async () => null,
    getAccountId: () => who.account,
  });
  const manager = core.createSessionManager({
    doRefresh,
    initialStatus: "authenticated",
    readSessionHint: () => "authenticated",
    refreshHandoffStorage: null,
    ...options,
  });
  const lost = vi.fn();
  manager.on("session:lost", lost);
  const answer = async (outcome: RefreshOutcome = "authenticated", n = 0) => {
    answers[n]?.(outcome);
    await passed(0);
  };
  return { core, manager, doRefresh, answer, who, lost };
}

let locks: ReturnType<typeof fakeLocks>;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  setLocks((locks = fakeLocks()));
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "locks");
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("one renewal at a time", () => {
  it("a page that waited renews too, with the cookies as they are by then", async () => {
    const [one, two] = [await page(), await page()];
    const first = one.manager.refresh();
    await passed(0);
    const refreshed = vi.fn();
    two.manager.on("session:refreshed", refreshed);
    const second = two.manager.refresh();
    await passed(20_000);
    expect(two.doRefresh).not.toHaveBeenCalled();
    await one.answer();
    expect(await first).toBe(true);
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    await two.answer();
    expect(await second).toBe(true);
    expect(refreshed).toHaveBeenCalledTimes(1);
    expect(locks.names).toEqual([NAME, NAME]);
    expect(localStorage).toHaveLength(0);
  });

  it("another person renewed: this page finds out by its own renewal, and nothing is sent for them", async () => {
    const jar = { who: "a", fresh: false };
    const served: string[] = [];
    const [one, two] = [await page({ account: "b" }), await page()];
    jar.who = "b";
    void one.manager.refresh();
    await passed(0);
    const client = two.core.createStapelClient({
      baseUrl: "/",
      accountHeader: "never",
      getAccountId: () => two.who.account,
      onAuthRefresh: async () => ((await two.manager.refresh()) ? "" : null),
      fetch: async (_url, init) => {
        if (!jar.fresh) return new Response("{}", { status: 401 });
        served.push(`${init?.method} as ${jar.who}`);
        return new Response("{}", { status: 200 });
      },
    });
    const sent = client.post("/notes/", {}).catch((error: unknown) => error);
    await passed(0);
    jar.fresh = true;
    await one.answer();
    // What the renewal says of the person is known before the request is repeated.
    two.who.account = jar.who;
    await two.answer();
    expect(two.core.isSessionChangedError(await sent)).toBe(true);
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    expect(served).toEqual([]);
  });

  it("renews after a page whose renewal gave nothing", async () => {
    const [one, two] = [await page(), await page()];
    void one.manager.refresh();
    await passed(0);
    const second = two.manager.refresh();
    await one.answer("unavailable");
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    await two.answer();
    expect(await second).toBe(true);
  });

  it.each<[string, PageOptions]>([
    ["a hint and an account", {}],
    ["no hint", { readSessionHint: undefined }],
    ["a hint that there is no session", { readSessionHint: () => null }],
    ["a hint of another kind of session", { readSessionHint: () => "anonymous" }],
    ["a hint of a session that is over", { readSessionHint: () => "unauthenticated" }],
    ["no account", { account: null }],
  ])("%s: the page renews in its turn", async (_name, options) => {
    const [one, two] = [await page(), await page(options)];
    void one.manager.refresh();
    await passed(0);
    const second = two.manager.refresh();
    await passed(10_000);
    expect(two.doRefresh).not.toHaveBeenCalled();
    await one.answer();
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    await two.answer();
    expect(await second).toBe(true);
  });

  it("a starting page learns by its own renewal who is signed in", async () => {
    const one = await page();
    const two = await page({ initialStatus: "initializing", account: null });
    void one.manager.refresh();
    await passed(0);
    const second = two.manager.refresh();
    await one.answer();
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    expect(two.manager.getStatus()).toBe("initializing");
    await two.answer();
    expect(await second).toBe(true);
    expect(two.manager.getStatus()).toBe("authenticated");
  });

  it("a starting page without a session by the hint asks the server", async () => {
    const one = await page();
    const two = await page({
      initialStatus: "initializing",
      account: null,
      readSessionHint: () => "unauthenticated",
    });
    void one.manager.refresh();
    await passed(0);
    void two.manager.refresh();
    await one.answer();
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
  });

  /** A client that sends what `tokens` gives, and answers every request with `status`. */
  function clientOf({ core, manager }: Awaited<ReturnType<typeof page>>, status = 200) {
    const tokens = { current: null as string | null };
    const client = core.createStapelClient({
      baseUrl: "/",
      getToken: () => tokens.current,
      onAuthRefresh: async () => ((await manager.refresh()) ? (tokens.current ?? "") : null),
      fetch: async () => new Response("{}", { status }),
    });
    return { client, tokens };
  }

  it("a page whose requests carry a token of its own does not wait", async () => {
    const [one, two] = [await page(), await page()];
    void one.manager.refresh();
    await passed(0);
    const { client, tokens } = clientOf(two);
    tokens.current = "t";
    await client.get("/a/");
    void two.manager.refresh();
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    await two.answer();
    expect(locks.names).toHaveLength(1);
    // Without the token it is the cookies again.
    tokens.current = null;
    await client.get("/a/");
    void two.manager.refresh();
    await passed(0);
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a client that renews nothing", {}],
    ["a request without a token", { omitToken: true }],
  ])("%s says nothing about the session", async (_name, options) => {
    const [one, two] = [await page(), await page()];
    void one.manager.refresh();
    await passed(0);
    const { client, tokens } = clientOf(two);
    tokens.current = "t";
    if ("omitToken" in options) {
      await client.get("/a/");
      tokens.current = null;
      await client.get("/a/", options);
      void two.manager.refresh();
      expect(two.doRefresh).toHaveBeenCalledTimes(1);
      return;
    }
    const other = two.core.createStapelClient({
      baseUrl: "/",
      getToken: () => "key",
      fetch: async () => new Response("{}", { status: 200 }),
    });
    await other.get("/a/");
    void two.manager.refresh();
    await passed(0);
    expect(two.doRefresh).not.toHaveBeenCalled();
  });

  it("the request that asks for the renewal decides, whatever another client has sent since", async () => {
    const [one, two] = [await page(), await page()];
    void one.manager.refresh();
    await passed(0);
    let refuse = (_response: Response): void => {};
    const cookies = two.core.createStapelClient({
      baseUrl: "/",
      onAuthRefresh: async () => ((await two.manager.refresh()) ? "" : null),
      fetch: () => new Promise((resolve) => (refuse = resolve)),
    });
    void cookies.get("/a/").catch(() => undefined);
    await passed(0);
    const { client, tokens } = clientOf(two);
    tokens.current = "t";
    await client.get("/b/");
    refuse(new Response("{}", { status: 401 }));
    await passed(0);
    expect(locks.names).toHaveLength(2);
    expect(two.doRefresh).not.toHaveBeenCalled();
  });

  it("a getToken of the seam that renews ahead of time: one renewal for one request", async () => {
    const one = await page();
    let token = "old";
    const getToken = vi.fn(async () => {
      if (token === "old") await one.manager.refresh();
      return token;
    });
    one.core.registerAuthSeam({ getToken, onAuthRefresh: async () => null });
    const sent: (string | null)[] = [];
    const client = one.core.createStapelClient({
      baseUrl: "/",
      getToken: () => one.core.getAuthSeam()?.getToken(),
      fetch: async (_url, init) => {
        sent.push(new Headers(init?.headers).get("authorization"));
        return new Response("{}", { status: 200 });
      },
    });
    const request = client.get("/a/");
    await passed(0);
    token = "new";
    await one.answer();
    await request;
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(one.doRefresh).toHaveBeenCalledTimes(1);
    expect(sent).toEqual(["Bearer new"]);
  });

  it.each(["mayRefresh", "getAccountId"] as const)("%s that asks for a refresh joins the one that asks it", async (seam) => {
    setLocks(undefined);
    let again: Promise<boolean> | undefined;
    const ask = <T,>(value: T): T => {
      again ??= one.manager.refresh();
      return value;
    };
    const one: Awaited<ReturnType<typeof page>> = await page(seam === "mayRefresh" ? { mayRefresh: () => ask(true) } : {});
    if (seam === "getAccountId") {
      one.core.registerAuthSeam({
        getToken: () => null,
        onAuthRefresh: async () => null,
        getAccountId: () => ask("a"),
      });
    }
    const first = one.manager.refresh();
    expect(one.doRefresh).toHaveBeenCalledTimes(1);
    await one.answer();
    expect([await first, await again]).toEqual([true, true]);
    expect(one.doRefresh).toHaveBeenCalledTimes(1);
  });

  it("so it does in the session after one that has refreshed", async () => {
    setLocks(undefined);
    const doRefresh = vi.fn(async () => "authenticated" as const);
    const { core, manager } = await page({ doRefresh });
    await manager.refresh();
    await manager.logout();
    manager.markAuthenticated();
    let again: Promise<boolean> | undefined;
    core.registerAuthSeam({
      getToken: () => null,
      onAuthRefresh: async () => null,
      getAccountId: () => {
        again ??= manager.refresh();
        return "a";
      },
    });
    expect([await manager.refresh(), await again]).toEqual([true, true]);
    expect(doRefresh).toHaveBeenCalledTimes(2);
  });

  it("another name is another lock", async () => {
    const [one, two] = [await page(), await page({ refreshLockName: "b" })];
    void one.manager.refresh();
    void two.manager.refresh();
    await passed(0);
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    expect(locks.names).toEqual([NAME, "b"]);
  });
});

describe("every wait for the turn ends", () => {
  it("a request goes after 30 s, nobody is signed out, and the turn is kept", async () => {
    const [one, two] = [await page(), await page()];
    void one.manager.refresh();
    await passed(0);
    const second = two.manager.refresh();
    await passed(30_000);
    expect(await second).toBe(false);
    expect(two.manager.getStatus()).toBe("authenticated");
    const third = two.manager.refresh();
    await passed(5_000);
    expect(two.doRefresh).not.toHaveBeenCalled();
    await one.answer();
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    await two.answer();
    expect(await third).toBe(true);
    expect(two.lost).not.toHaveBeenCalled();
  });

  it("a renewal without an answer frees the lock at the limit", async () => {
    const [one, two] = [await page(), await page()];
    void one.manager.refresh();
    await passed(1_000);
    void two.manager.refresh();
    await passed(118_000);
    expect(two.doRefresh).not.toHaveBeenCalled();
    await passed(1_000);
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
  });

  it.each([Infinity, 1e12, NaN, 0, -1])("a limit of %s is brought into range", async (refreshLimitMs) => {
    const one = await page({ refreshLimitMs });
    const first = one.manager.refresh();
    await passed(20_000);
    await one.answer();
    expect(await first).toBe(true);
    void one.manager.refresh();
    await passed(119_999);
    void one.manager.refresh();
    expect(one.doRefresh).toHaveBeenCalledTimes(2);
    await passed(1);
    void one.manager.refresh();
    await passed(0);
    // Longer than a timer holds is as long as it holds; no limit is the usual one.
    expect(one.doRefresh).toHaveBeenCalledTimes(refreshLimitMs > 0 ? 2 : 3);
  });

  it("the limit is the host's", async () => {
    const one = await page({ refreshLimitMs: 40_000 });
    const two = await page({ refreshLimitMs: 40_000 });
    void one.manager.refresh();
    await passed(0);
    void two.manager.refresh();
    await passed(39_000);
    expect(two.doRefresh).not.toHaveBeenCalled();
    await passed(1_000);
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
  });

  it("a page that does not free the lock is waited for once", async () => {
    let free = (): void => {};
    void locks.request(NAME, () => new Promise<void>((resolve) => (free = resolve)));
    const two = await page();
    void two.manager.refresh();
    await passed(119_999);
    expect(two.doRefresh).not.toHaveBeenCalled();
    await passed(1);
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    await two.answer();
    void two.manager.refresh();
    await passed(0);
    expect(two.doRefresh).toHaveBeenCalledTimes(2);
    await two.answer("authenticated", 1);
    // Given late, it is passed on at once, and counts again from then on.
    free();
    await passed(0);
    void locks.request(NAME, () => new Promise<void>((resolve) => (free = resolve)));
    void two.manager.refresh();
    await passed(1_000);
    expect(two.doRefresh).toHaveBeenCalledTimes(2);
    free();
    await passed(0);
    expect(two.doRefresh).toHaveBeenCalledTimes(3);
  });

  it.each<[string, unknown]>([
    ["no Web Locks", undefined],
    ["a lock that is refused", { request: () => Promise.reject(new Error("no")) }],
    [
      "a lock that throws",
      {
        request: () => {
          throw new Error("no");
        },
      },
    ],
  ])("%s: the refresh runs", async (_name, value) => {
    setLocks(value);
    const one = await page();
    const first = one.manager.refresh();
    if (value === undefined) expect(one.doRefresh).toHaveBeenCalledTimes(1);
    await passed(0);
    expect(one.doRefresh).toHaveBeenCalledTimes(1);
    await one.answer();
    expect(await first).toBe(true);
  });

  it("without a document the locks are not used", async () => {
    vi.stubGlobal("document", undefined);
    try {
      const one = await page();
      void one.manager.refresh();
      expect(one.doRefresh).toHaveBeenCalledTimes(1);
      expect(await one.core.withSessionLock(() => 1)).toBe(1);
      expect(locks.names).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("what happens during the wait", () => {
  async function waiting(options: PageOptions = {}) {
    const one = await page();
    const two = await page(options);
    void one.manager.refresh();
    await passed(0);
    const second = two.manager.refresh();
    await passed(0);
    return { one, two, second };
  }

  it("a sign-out: nothing is sent", async () => {
    const { one, two, second } = await waiting();
    await two.manager.logout();
    await one.answer("unavailable");
    expect(await second).toBe(false);
    expect(two.doRefresh).not.toHaveBeenCalled();
  });

  it("a lost session: nothing is sent", async () => {
    const { one, two, second } = await waiting();
    await two.manager.sessionLost("revoked");
    await one.answer("unavailable");
    expect(await second).toBe(false);
    expect(two.doRefresh).not.toHaveBeenCalled();
  });

  it("a lost session whose clean-up still runs: nothing is sent", async () => {
    const { one, two, second } = await waiting();
    two.manager.registerLogoutHook(() => new Promise<void>(() => {}));
    void two.manager.sessionLost("revoked");
    await passed(0);
    await one.answer("unavailable");
    expect(await second).toBe(false);
    expect(two.doRefresh).not.toHaveBeenCalled();
  });

  it("another person: nothing is sent", async () => {
    const { one, two, second } = await waiting();
    two.who.account = "b";
    await one.answer();
    expect(await second).toBe(false);
    expect(two.doRefresh).not.toHaveBeenCalled();
  });

  it("a starting page that was told of its session renews all the same, in its turn", async () => {
    const { one, two, second } = await waiting({ initialStatus: "initializing", account: null });
    two.manager.markAuthenticated();
    expect(two.doRefresh).not.toHaveBeenCalled();
    await one.answer("unavailable");
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    await two.answer();
    expect(await second).toBe(true);
  });

  it("a starting page finds that there is none", async () => {
    const { one, two, second } = await waiting({ initialStatus: "initializing", account: null });
    two.manager.markUnauthenticated();
    await one.answer("unavailable");
    expect(await second).toBe(false);
    expect(two.doRefresh).not.toHaveBeenCalled();
  });

  it("the session is closed: nothing is sent", async () => {
    const { one, two, second } = await waiting();
    const open = two.core.closeSession();
    await one.answer("unavailable");
    expect(await second).toBe(false);
    expect(two.doRefresh).not.toHaveBeenCalled();
    open();
  });

  it("who signs in during the clean-up of a waiting page is kept", async () => {
    const { two } = await waiting({ account: null });
    let cleaned = (): void => {};
    two.manager.registerLogoutHook(() => new Promise<void>((resolve) => (cleaned = resolve)));
    const out = two.manager.logout();
    await passed(0);
    two.manager.markAuthenticated();
    cleaned();
    await out;
    expect(two.manager.getStatus()).toBe("authenticated");
  });

  it("the next session of a page does not wait for the refresh of the earlier one", async () => {
    const one = await page();
    void one.manager.refresh();
    await passed(0);
    await one.manager.logout();
    one.manager.markAuthenticated();
    void one.manager.refresh();
    await passed(0);
    expect(one.doRefresh).toHaveBeenCalledTimes(2);
  });

  it("who signs in during the clean-up is kept, also when the waiting refresh follows that of an earlier session", async () => {
    const [one, two] = [await page(), await page()];
    void two.manager.refresh();
    await passed(0);
    void one.manager.refresh();
    await two.manager.logout();
    two.manager.markAuthenticated();
    void two.manager.refresh();
    await passed(0);
    // The turn is the other page's; the second refresh of this one waits.
    expect(one.doRefresh).toHaveBeenCalledTimes(1);
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
    let cleaned = (): void => {};
    two.manager.registerLogoutHook(() => new Promise<void>((resolve) => (cleaned = resolve)));
    const out = two.manager.logout();
    await passed(0);
    two.manager.markAuthenticated();
    cleaned();
    await out;
    expect(two.manager.getStatus()).toBe("authenticated");
  });
});

describe("who asked is told when `false` is no verdict", () => {
  async function asked(options: PageOptions = {}) {
    const one = await page(options);
    const told: string[] = [];
    one.manager.on("session:refresh-unavailable", ({ status }) => told.push(status));
    const answer = one.manager.refresh();
    await passed(0);
    return { ...one, told, asked: answer, answerTo: one.answer };
  }

  it.each<RefreshOutcome>(["authenticated", null, "unavailable"])(
    "another session is there when the answer (%s) comes",
    async (outcome) => {
      const { manager, told, asked: first, answerTo } = await asked();
      await manager.logout();
      manager.markAuthenticated();
      await answerTo(outcome);
      expect(await first).toBe(false);
      expect(told).toEqual(["authenticated"]);
    }
  );

  it("another session is there when the turn comes", async () => {
    const one = await page();
    void one.manager.refresh();
    await passed(0);
    const two = await asked();
    await two.manager.logout();
    two.manager.markAuthenticated();
    await one.answer();
    expect(await two.asked).toBe(false);
    expect(two.doRefresh).not.toHaveBeenCalled();
    expect(two.told).toEqual(["authenticated"]);
  });

  it("the session is closed", async () => {
    const { core, manager, told, asked: first, answerTo } = await asked();
    const open = core.closeSession();
    expect(await manager.refresh()).toBe(false);
    expect(told).toEqual(["authenticated"]);
    await answerTo();
    expect(await first).toBe(false);
    expect(told).toEqual(["authenticated", "authenticated"]);
    open();
  });

  it("not after a sign-out, nor while it cleans up", async () => {
    const { manager, told, asked: first, answerTo } = await asked();
    manager.registerLogoutHook(() => new Promise<void>(() => {}));
    void manager.logout();
    expect(await manager.refresh()).toBe(false);
    await answerTo("authenticated");
    expect(await first).toBe(false);
    await passed(5_000);
    expect(manager.getStatus()).toBe("unauthenticated");
    expect(told).toEqual([]);
  });

  it("not after a refusal: a loss that `onSessionLost` follows with a guest, or with a dialog", async () => {
    const guest = await page({
      doRefresh: async () => {
        await guest.manager.sessionLost("expired");
        return null;
      },
      onSessionLost: () => guest.manager.markAnonymous(),
    });
    const told = vi.fn();
    guest.manager.on("session:refresh-unavailable", told);
    expect(await guest.manager.refresh()).toBe(false);
    expect(guest.manager.getStatus()).toBe("anonymous");
    const dialog = await asked({ onSessionLost: () => new Promise<void>(() => {}) });
    await dialog.answerTo(null);
    await passed(30_000);
    expect(await dialog.asked).toBe(false);
    expect(dialog.manager.getStatus()).toBe("unauthenticated");
    expect(told).not.toHaveBeenCalled();
    expect(dialog.told).toEqual([]);
  });
});

describe("mayRefresh", () => {
  it("is asked after the wait; `false` sends nothing and signs nobody out", async () => {
    let allowed = true;
    const mayRefresh = vi.fn(() => allowed);
    const [one, two] = [await page(), await page({ mayRefresh })];
    void one.manager.refresh();
    await passed(0);
    const unavailable = vi.fn();
    two.manager.on("session:refresh-unavailable", unavailable);
    const second = two.manager.refresh();
    await passed(0);
    expect(mayRefresh).not.toHaveBeenCalled();
    allowed = false;
    await one.answer();
    expect(await second).toBe(false);
    expect(two.doRefresh).not.toHaveBeenCalled();
    expect(two.manager.getStatus()).toBe("authenticated");
    expect(unavailable).toHaveBeenCalledTimes(1);
    allowed = true;
    void two.manager.refresh();
    await passed(0);
    expect(two.doRefresh).toHaveBeenCalledTimes(1);
  });

  it("is asked without Web Locks too, and one that throws sends nothing", async () => {
    setLocks(undefined);
    const one = await page({
      mayRefresh: () => {
        throw new Error("no");
      },
    });
    expect(await one.manager.refresh()).toBe(false);
    expect(one.doRefresh).not.toHaveBeenCalled();
    expect(one.manager.getStatus()).toBe("authenticated");
  });
});

describe("withSessionLock", () => {
  it("waits for a renewal, and a renewal waits for it", async () => {
    const [one, two] = [await page(), await page()];
    void one.manager.refresh();
    await passed(0);
    let signedIn = (_value: string): void => {};
    const work = vi.fn(() => new Promise<string>((resolve) => (signedIn = resolve)));
    const signIn = two.core.withSessionLock(work);
    await passed(4_000);
    expect(work).not.toHaveBeenCalled();
    await one.answer();
    expect(work).toHaveBeenCalledTimes(1);
    void one.manager.refresh();
    await passed(1_000);
    expect(one.doRefresh).toHaveBeenCalledTimes(1);
    signedIn("ok");
    expect(await signIn).toBe("ok");
    await passed(0);
    expect(one.doRefresh).toHaveBeenCalledTimes(2);
  });

  it("goes on after 5 s, and the next one waits again", async () => {
    const [one, two] = [await page(), await page()];
    void one.manager.refresh();
    await passed(0);
    const work = vi.fn();
    for (const times of [1, 2]) {
      const done = two.core.withSessionLock(work);
      await passed(4_999);
      expect(work).toHaveBeenCalledTimes(times - 1);
      await passed(1);
      await done;
      expect(work).toHaveBeenCalledTimes(times);
    }
  });

  it("frees the lock after a failure, and at the limit", async () => {
    const one = await page();
    const failed = one.core.withSessionLock(() => Promise.reject(new Error("no")), "x");
    await expect(failed).rejects.toThrow("no");
    void one.core.withSessionLock(() => new Promise(() => {}), "x");
    await passed(116_000);
    const work = vi.fn();
    void one.core.withSessionLock(work, "x");
    await passed(3_999);
    expect(work).not.toHaveBeenCalled();
    await passed(1);
    expect(work).toHaveBeenCalledTimes(1);
    expect(locks.names).toEqual(["x", "x", "x"]);
  });
});
