/** A renewal answered after the session it was asked for: nothing of the next one is touched. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Core from "@stapel/core";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { AuthRuntime, CreateAuthRuntimeOptions } from "../src/model/runtime.js";
import { testUser } from "./helpers.js";

/** What the session has given the manager: a manager may ask for a renewal while one is out. */
let given: Core.CreateSessionManagerOptions;
vi.mock("@stapel/core", async (load) => {
  const core = await load<typeof Core>();
  return { ...core, createSessionManager: (options: Core.CreateSessionManagerOptions) => core.createSessionManager((given = options)) };
});

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const refused = (): Response => json({ localizable_error: "error.401.any", error: "", params: {} }, 401);
const ticks = async (): Promise<void> => void (await new Promise((resolve) => setTimeout(resolve, 20)));

interface Page {
  readonly runtime: AuthRuntime;
  readonly manager: ReturnType<AuthRuntime["session"]["getSessionManager"]>;
  /** What `onTeardown` was called with. */
  readonly ended: string[];
  /** The paths of the requests. */
  readonly sent: string[];
  signIn(id: string, guest?: boolean): void;
  /** Whom `me/` names; nobody: a 401. */
  me: string | undefined;
  /** Answers the renewal that is out, the latest or the one with this number. */
  answer(response: Response, number?: number): void;
}
function page(cookieMode: boolean, more: Partial<CreateAuthRuntimeOptions> = {}): Page {
  const out: ((answer: Response) => void)[] = [];
  const ended: string[] = [];
  const sent: string[] = [];
  const runtime = createAuthRuntime({
    baseUrl: "https://app.example/auth/api/v1",
    cookieMode,
    bootstrapProbe: "always",
    onTeardown: (reason) => void ended.push(reason),
    fetch: (input) => {
      const path = String(input);
      sent.push(path.replace("https://app.example/auth/api/v1", ""));
      if (path.endsWith("/token/refresh/")) return new Promise((resolve) => void out.push(resolve));
      if (path.endsWith("/me/") && made.me) return Promise.resolve(json(testUser({ id: made.me })));
      return Promise.resolve(path.endsWith("/logout/") ? json({}) : refused());
    },
    ...more,
  });
  const made: Page = {
    me: undefined,
    runtime,
    manager: runtime.session.getSessionManager(),
    ended,
    sent,
    signIn: (id, guest = false) =>
      runtime.session.adopt({
        status: "LOGGED_IN",
        user: testUser({ id, is_anonymous: guest }),
        tokens: { access: `${id}.a`, refresh: `${id}.r` },
      }),
    answer: (response, number = out.length - 1) => out[number]?.(response),
  };
  return made;
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const answers: [string, () => Response][] = [
  ["a refusal", refused],
  ["a pair", () => json({ access: "late.a", refresh: "late.r" })],
];

describe.each([true, false])("cookie mode: %s", (mode) => {
  it.each(answers)("%s after a sign-out and another sign-in", async (_name, late) => {
    const { runtime, signIn, ended, manager, answer } = page(mode);
    signIn("u_ann");
    const asked = runtime.session.onAuthRefresh();
    await ticks();
    await manager.logout();
    signIn("u_bea");
    answer(late());
    await asked;
    await ticks();
    expect(manager.getStatus()).toBe("authenticated");
    expect(runtime.session.getState()).toMatchObject({ user: { id: "u_bea" }, tokens: { access: "u_bea.a" } });
    expect(ended).toEqual([]);
  });

  it.each(answers)("%s while the hooks of a sign-out run", async (_name, late) => {
    const at = page(mode);
    const { runtime, signIn, ended, manager, answer } = at;
    at.me = "u_ann";
    let done!: () => void;
    manager.registerLogoutHook(() => new Promise<void>((resolve) => (done = resolve)));
    signIn("u_ann");
    const asked = runtime.session.onAuthRefresh();
    await ticks();
    const out = manager.logout();
    await ticks();
    answer(late());
    await ticks();
    done();
    await Promise.all([out, asked]);
    await ticks();
    expect(manager.getStatus()).toBe("unauthenticated");
    expect(runtime.session.getState()).toMatchObject({ user: null, tokens: null });
    expect(ended).toEqual([]);
  });

  it("a refusal ends its own session once: a guest the host signs in for it stays", async () => {
    const reasons: string[] = [];
    const at: Page = page(mode, {
      onSessionLost: (reason) => {
        reasons.push(reason);
        if (reasons.length < 5) at.signIn("u_guest", true);
      },
    });
    at.signIn("u_ann");
    const asked = at.runtime.session.onAuthRefresh();
    await ticks();
    at.answer(refused());
    await asked;
    await ticks();
    expect(reasons).toEqual(["expired"]);
    expect(at.ended).toEqual(["expired"]);
    expect(at.manager.getStatus()).toBe("anonymous");
    expect(at.runtime.session.getState().user?.id).toBe("u_guest");
  });

  it("somebody signs in while the hooks of the loss run: theirs is shown", async () => {
    const { runtime, signIn, manager, answer } = page(mode);
    let done!: () => void;
    manager.registerLogoutHook(() => new Promise<void>((resolve) => (done = resolve)));
    signIn("u_ann");
    const asked = runtime.session.onAuthRefresh();
    await ticks();
    answer(refused());
    await ticks();
    signIn("u_bea");
    done();
    await asked;
    await ticks();
    expect(runtime.session.getState()).toMatchObject({ status: "authenticated", user: { id: "u_bea" } });
    expect(manager.getStatus()).toBe("authenticated");
  });
});

describe("a start that joins a renewal under way", () => {
  /** A manager may let go of those who wait for a renewal while that is still out. */
  function letsGo(at: Page): () => void {
    const refresh = at.manager.refresh.bind(at.manager);
    let go!: () => void;
    vi.spyOn(at.manager, "refresh").mockImplementation(() =>
      Promise.race([refresh(), new Promise<boolean>((resolve) => (go = () => resolve(false)))])
    );
    return () => go();
  }

  it.each([true, false])("its refusal ends no session the host has marked (let go before it: %s)", async (early) => {
    const at = page(true);
    at.manager.markAuthenticated();
    const go = letsGo(at);
    void at.runtime.session.onAuthRefresh();
    await ticks();
    const start = at.runtime.session.restore();
    await ticks();
    if (early) {
      go();
      await start;
    }
    at.answer(refused());
    await start;
    await ticks();
    expect(at.manager.getStatus()).toBe("authenticated");
    expect(at.ended).toEqual([]);
  });

  it("a search that asked for no renewal leaves nothing to the next session's", async () => {
    const at = page(true);
    vi.spyOn(at.manager, "refresh").mockResolvedValueOnce(false);
    await at.runtime.session.restore();
    at.signIn("u_ann");
    const asked = at.runtime.session.onAuthRefresh();
    await ticks();
    at.answer(refused());
    await asked;
    expect(at.ended).toEqual(["expired"]);
  });

  it("a later refusal is a loss again", async () => {
    const at = page(true);
    at.manager.markAuthenticated();
    const start = at.runtime.session.restore();
    await ticks();
    at.answer(refused());
    await start;
    const asked = at.runtime.session.onAuthRefresh();
    await ticks();
    at.answer(refused());
    await asked;
    expect(at.manager.getStatus()).toBe("unauthenticated");
    expect(at.ended).toEqual(["expired"]);
  });
});

describe.each([true, false])("a renewal answered late (cookie mode: %s)", (mode) => {
  const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
  beforeEach(() => void vi.useFakeTimers());

  it.each<[string, number, (at: Page) => void]>([
    ["signed in", 115_000, (at) => at.signIn("u_ann")],
    ["marked by the host", 115_000, (at) => at.manager.markAuthenticated()],
    ["marked by the host", 1_000, (at) => at.manager.markAuthenticated()],
  ])("asked for before there was a session, its refusal does not end the one %s since (%i ms)", async (_name, ms, begin) => {
    const at = page(mode);
    void at.runtime.session.onAuthRefresh();
    await pass(10_000);
    begin(at);
    await pass(ms);
    at.answer(refused());
    await pass(100);
    expect(at.manager.getStatus()).toBe("authenticated");
    expect(at.ended).toEqual([]);
  });

  /** The first renewal is still out when a second is asked for. */
  async function two(): Promise<{ at: Page; first: Promise<unknown>; second: Promise<unknown> }> {
    const at = page(mode);
    at.signIn("u_ann");
    const first = given.doRefresh();
    await pass(121_000);
    const second = given.doRefresh();
    await pass(1);
    return { at, first, second };
  }

  it("refused while a later one is out: that one decides", async () => {
    const { at, first, second } = await two();
    at.answer(refused(), 0);
    expect(await first).toBe("unavailable");
    expect(at.manager.getStatus()).toBe("authenticated");
    expect(at.ended).toEqual([]);
    at.answer(refused(), 1);
    expect(await second).toBeNull();
    expect(at.ended).toEqual(["expired"]);
  });

  it.each(answers)("%s after a later one has succeeded changes nothing", async (_name, late) => {
    const { at, first, second } = await two();
    at.answer(json({ access: "new.a", refresh: "new.r" }), 1);
    expect(await second).toBe("authenticated");
    at.answer(late(), 0);
    expect(await first).toBe("authenticated");
    expect(at.runtime.session.getState()).toMatchObject({ user: { id: "u_ann" }, tokens: { access: "new.a" } });
    expect(at.ended).toEqual([]);
  });
});

it("bearer mode, a session taken up while a visitor's request waits for a sign-out: its renewed pair is kept", async () => {
  let give!: (answer: Response) => void;
  const answers: Record<string, () => Response | Promise<Response>> = {
    "/logout/": () => Promise.reject(new TypeError("Failed to fetch")),
    "/me/": () => json(testUser({ id: "u_bea" })),
    "/token/refresh/": () => json({ access: "new.a", refresh: "new.r" }),
  };
  const at: Page = page(false, {
    onTeardown: () => at.manager.markAnonymous(),
    fetch: (input) => {
      const path = String(input).replace("https://app.example/auth/api/v1", "");
      return Promise.resolve(answers[path]?.() ?? refused());
    },
  });
  at.signIn("u_ann");
  await at.runtime.session.logout();
  answers["/logout/"] = () => new Promise((resolve) => (give = resolve));
  const asked = given.doRefresh();
  await ticks();
  await at.runtime.session.setTokens({ access: "bea.a", refresh: "bea.r" });
  give(json({}));
  expect(await asked).toBe("authenticated");
  expect(at.runtime.session.getState()).toMatchObject({ user: { id: "u_bea" }, tokens: { access: "new.a", refresh: "new.r" } });
});

describe.each([true, false])("a start while the loss of a session is told (cookie mode: %s)", (mode) => {
  /** Ann's request is refused, and so is the renewal; `start` runs once that is known. */
  async function losing(start: (at: Page) => void, where: "hook" | "onSessionLost", then?: (at: Page) => void) {
    const refreshed = vi.fn();
    const act = async (): Promise<void> => {
      start(at);
      await ticks();
      then?.(at);
    };
    const at: Page = page(mode, where === "hook" ? {} : { onSessionLost: act });
    at.manager.on("session:refreshed", refreshed);
    if (where === "hook") at.manager.registerLogoutHook(act);
    at.signIn("u_ann");
    const asked = at.runtime.client.post("/orders/", { a: 1 });
    asked.catch(() => undefined);
    await ticks();
    at.answer(refused());
    await expect(asked).rejects.toMatchObject({ status: 401 });
    await ticks();
    expect(at.ended).toEqual(["expired"]);
    expect(refreshed).not.toHaveBeenCalled();
    return at;
  }
  const restore = (at: Page): void => void at.runtime.session.restore();

  it.each(["hook", "onSessionLost"] as const)("in a %s: the refused request is not sent again", async (where) => {
    const at = await losing(restore, where);
    expect(at.sent.filter((path) => path === "/orders/")).toHaveLength(1);
    expect(at.manager.getStatus()).toBe("unauthenticated");
  });

  it("and a guest signs in then: the member's request is not sent as theirs", async () => {
    const at = await losing(restore, "onSessionLost", ({ signIn }) => signIn("u_guest", true));
    expect(at.sent.filter((path) => path === "/orders/")).toHaveLength(1);
    expect(at.manager.getStatus()).toBe("anonymous");
    expect(at.runtime.session.getState().user?.id).toBe("u_guest");
  });
});

describe("a renewal asked for before the stored account was read, refused after", () => {
  async function stored(mode: boolean): Promise<Page> {
    let held: unknown = { user: testUser({ id: "u_ann" }), tokens: mode ? null : { access: "u_ann.a", refresh: "u_ann.r" } };
    const storage = {
      get: async () => held,
      set: async (_key: string, value: unknown) => void (held = value),
      del: async () => void (held = undefined),
    } as Core.PersistStorage;
    const at = page(mode, { storage });
    const asked = at.runtime.client.post("/orders/", { a: 1 });
    asked.catch(() => undefined);
    await ticks();
    await at.runtime.session.restore();
    expect(at.runtime.session.getState().user?.id).toBe("u_ann");
    at.answer(refused());
    await expect(asked).rejects.toMatchObject({ status: 401 });
    await ticks();
    return at;
  }

  it("cookie mode: it went with the cookies of that account, whose session ends", async () => {
    const at = await stored(true);
    expect(at.ended).toEqual(["expired"]);
    expect(at.manager.getStatus()).toBe("unauthenticated");
    expect(at.runtime.session.getState().user).toBeNull();
    expect(at.sent).toEqual(["/orders/", "/token/refresh/"]);
  });

  it("bearer mode: it did not carry the stored pair, which stays", async () => {
    const at = await stored(false);
    expect(at.ended).toEqual([]);
    expect(at.manager.getStatus()).toBe("authenticated");
    expect(at.runtime.session.getState().tokens?.refresh).toBe("u_ann.r");
  });
});

describe.each([true, false])("somebody signs in while a start reads the storage (cookie mode: %s)", (mode) => {
  it.each([
    ["a member", { id: "u_ann" }],
    ["a guest", { id: "u_guest", is_anonymous: true }],
    ["nobody", null],
  ])("%s is stored: who has signed in stays, and nothing is asked", async (_name, person) => {
    const was = person && { user: testUser(person), tokens: mode ? null : { access: "old.a", refresh: "old.r" } };
    let held: unknown = was;
    let read!: () => void;
    const storage = {
      get: () => new Promise((resolve) => (read = () => resolve(was ?? undefined))),
      set: async (_key: string, value: unknown) => void (held = value),
      del: async () => void (held = undefined),
    } as Core.PersistStorage;
    const at = page(mode, { storage });
    const start = at.runtime.session.restore();
    await ticks();
    at.signIn("u_bea");
    read();
    await start;
    await ticks();
    expect(at.manager.getStatus()).toBe("authenticated");
    expect(at.runtime.session.getState()).toMatchObject({ user: { id: "u_bea" }, tokens: { access: "u_bea.a", refresh: "u_bea.r" } });
    expect(held).toMatchObject({ user: { id: "u_bea" } });
    expect(at.sent).toEqual([]);
    expect(at.ended).toEqual([]);
  });
});
