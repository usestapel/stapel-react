/** A start that waits for its turn: another page of the origin holds the lock of the renewals. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { SESSION_LOCK_NAME } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import { AuthPanel } from "../src/default/index.js";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { AuthRuntime } from "../src/model/runtime.js";
import type { AuthResponse } from "../src/api/types.js";
import { document_, mount } from "./capabilitiesHarness.js";
import { holdClock, pass, until } from "./clock.js";
import { authResponse, testUser } from "./helpers.js";

const NOTE = "stapel.sign-out";
const json = (body: object, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const refusal = (): Response => json({ localizable_error: "error.401.any", error: "", params: {} }, 401);
const silent = (): Promise<Response> => new Promise(() => undefined);
const boris = (): AuthResponse => ({
  ...authResponse("LOGGED_IN"),
  user: testUser({ id: "u_boris" }),
  tokens: { access: "b.a", refresh: "b.r" },
});

/** One after the other for each name, as the browser does it. */
function webLocks(): void {
  const last: Record<string, Promise<unknown>> = {};
  const request = (name: string, run: () => Promise<unknown>): Promise<unknown> =>
    (last[name] = (last[name] ?? Promise.resolve()).then(run, run));
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
}
let letGoAll: () => Promise<void>;
/** Another page renews, until the function returned is called. */
function otherRenews(): () => Promise<void> {
  let done!: () => void;
  void navigator.locks.request(SESSION_LOCK_NAME, () => new Promise<void>((resolve) => (done = resolve)));
  letGoAll = async () => {
    done();
    await pass(10);
  };
  return letGoAll;
}

interface Page {
  readonly runtime: AuthRuntime;
  readonly session: AuthRuntime["session"];
  /** The renewals sent, by the second since the page was made. */
  readonly renewals: number[];
  /** The most of them that were out at once. */
  most: number;
  readonly ended: string[];
  /** Every `startProblem` there was, and `none` between them. */
  readonly said: string[];
  me: string;
  /** The session has ended on the server. */
  over: boolean;
  renewal: () => Response | Promise<Response>;
  signIn: () => Response | Promise<Response>;
  readonly stored: Map<string, unknown>;
}
/** What a page listens to: the pages of earlier tests hear nothing. */
let listening: Parameters<typeof window.removeEventListener>[];
function page(cookieMode: boolean): Page {
  const from = Date.now();
  let out = 0;
  const stored = new Map<string, unknown>();
  const at = {
    renewals: [] as number[],
    most: 0,
    ended: [] as string[],
    said: [] as string[],
    me: "u_anna",
    over: false,
    renewal: () => json({ access: "late.a", refresh: "late.r" }),
    signIn: () => json(boris()),
    stored,
  } as unknown as { -readonly [K in keyof Page]: Page[K] };
  at.runtime = createAuthRuntime({
    baseUrl: "https://app.example/auth/api/v1",
    cookieMode,
    bootstrapProbe: "always",
    onTeardown: (reason) => void at.ended.push(reason),
    storage: {
      get: (key: string) => Promise.resolve(stored.get(key)),
      set: (key: string, value: unknown) => Promise.resolve(void stored.set(key, value)),
      del: (key: string) => Promise.resolve(void stored.delete(key)),
    } as PersistStorage,
    fetch: async (input) => {
      const path = String(input);
      if (path.endsWith("/token/refresh/")) {
        at.renewals.push(Math.floor((Date.now() - from) / 1000));
        at.most = Math.max(at.most, (out += 1));
        return Promise.resolve(at.over ? refusal() : at.renewal()).finally(() => (out -= 1));
      }
      if (path.endsWith("/me/")) return at.over ? refusal() : json(testUser({ id: at.me, session_id: `s_${at.me}` }));
      if (path.endsWith("/logout/")) at.over = true;
      if (path.endsWith("/capabilities/")) return json(document_());
      if (path.endsWith("/password/login/")) return at.signIn();
      return json({});
    },
  });
  at.session = at.runtime.session;
  at.session.subscribe(() => {
    const now = at.session.getState().startProblem?.reason ?? "none";
    if (now !== (at.said.at(-1) ?? "none")) at.said.push(now);
  });
  return at;
}
const who = (at: Page): string | undefined => at.session.getState().user?.id;
const problem = (at: Page): string | undefined => at.session.getState().startProblem?.reason;
const status = (at: Page): string => at.session.getSessionManager().getStatus();

beforeEach(() => {
  holdClock();
  webLocks();
  localStorage.clear();
  sessionStorage.clear();
  listening = [];
  letGoAll = () => Promise.resolve();
  const listen = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation((...args: Parameters<typeof listen>) => {
    listening.push(args);
    listen(...args);
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(async () => {
  cleanup();
  for (const args of listening) window.removeEventListener(...args);
  // Also after a failure: core remembers a lock that was not given.
  await letGoAll();
  Reflect.deleteProperty(navigator, "locks");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each([true, false])("cookie mode: %s", (mode) => {
  /** A page whose start has waited for `ms`, and what ends the renewal of the other page. */
  async function waiting(ms: number): Promise<{ at: Page; letGo: () => Promise<void>; started: () => boolean }> {
    const letGo = otherRenews();
    const at = page(mode);
    let over = false;
    void at.session.restore().then(() => (over = true));
    await pass(ms);
    return { at, letGo, started: () => over };
  }

  it("says after 15 seconds that there is no answer, and finds the session once it has its turn", async () => {
    const { at, letGo, started } = await waiting(14_900);
    expect([problem(at), status(at), started()]).toEqual([undefined, "initializing", false]);
    await pass(200);
    expect([problem(at), status(at), started()]).toEqual(["no_answer", "unauthenticated", true]);
    expect(at.session.getAccount()).toBe("unknown");
    await pass(45_000);
    expect(at.renewals).toEqual([]);
    await letGo();
    expect([who(at), problem(at), status(at)]).toEqual(["u_anna", undefined, "authenticated"]);
    expect(at.renewals).toEqual([60]);
    expect(at.said).toEqual(["no_answer", "none"]);
  });

  it("the turn comes within 15 seconds: nothing is said, and the renewal has its own 15", async () => {
    const { at, letGo } = await waiting(10_000);
    at.renewal = silent;
    await letGo();
    await pass(14_900);
    expect(at.said).toEqual([]);
    await pass(200);
    expect(at.said).toEqual(["no_answer"]);
    expect(at.renewals).toEqual([10]);
  });

  it("the turn never comes: after two minutes it renews without", async () => {
    const { at, letGo } = await waiting(119_000);
    expect(at.renewals).toEqual([]);
    await pass(2_000);
    expect([who(at), problem(at)]).toEqual(["u_anna", undefined]);
    expect(at.renewals).toEqual([120]);
    await letGo();
    expect(at.renewals).toEqual([120]);
  });

  it("the server refuses then: nobody is signed in, and nothing is torn down", async () => {
    const { at, letGo } = await waiting(20_000);
    at.renewal = refusal;
    await letGo();
    expect([who(at), problem(at), at.session.getAccount()]).toEqual([undefined, undefined, "none"]);
    expect(at.renewals).toEqual([20]);
    expect(at.ended).toEqual([]);
  });

  it("no answer then either: said on, one request, and its late answer counts", async () => {
    const { at, letGo } = await waiting(20_000);
    let answer!: (response: Response) => void;
    at.renewal = () => new Promise((resolve) => (answer = resolve));
    await letGo();
    await pass(40_000);
    expect(problem(at)).toBe("no_answer");
    expect(at.renewals).toEqual([20]);
    answer(json({ access: "late.a", refresh: "late.r" }));
    await pass(10);
    expect([who(at), problem(at)]).toEqual(["u_anna", undefined]);
    expect(at.renewals).toEqual([20]);
  });

  it.each([20_000, 40_000])("its answer comes late, while another page renews for %i ms: it is read, not asked for again", async (held) => {
    const at = page(mode);
    let answer!: (response: Response) => void;
    at.renewal = () => new Promise((resolve) => (answer = resolve));
    void at.session.restore();
    await pass(16_000);
    expect(problem(at)).toBe("no_answer");
    const letGo = otherRenews();
    await pass(10);
    answer(json({ access: "late.a", refresh: "late.r" }));
    await pass(held);
    await letGo();
    await until(() => who(at) === "u_anna");
    expect(problem(at)).toBeUndefined();
    expect(at.renewals).toEqual([0]);
  });

  it("somebody signs in by the form meanwhile: theirs stays, without a notice", async () => {
    const { at, letGo } = await waiting(20_000);
    at.session.adopt(boris());
    await pass(5_000);
    await letGo();
    await pass(40_000);
    expect([who(at), problem(at), status(at)]).toEqual(["u_boris", undefined, "authenticated"]);
    expect(at.said).toEqual(["no_answer", "none"]);
    expect(at.renewals.length).toBeLessThanOrEqual(1);
    expect(at.ended).toEqual([]);
  });

  it("a sign-in is on its way when the turn comes: no renewal beside it", async () => {
    const { at, letGo } = await waiting(20_000);
    let answer!: (response: Response) => void;
    at.signIn = () => new Promise((resolve) => (answer = resolve));
    void at.runtime.api.passwordLogin({ login: "boris", password: "p" }).then((said) => {
      if ("user" in said) at.session.adopt(said);
    });
    await pass(10);
    await letGo();
    expect(at.renewals).toEqual([]);
    answer(json(boris()));
    await pass(10);
    expect([who(at), problem(at)]).toEqual(["u_boris", undefined]);
    expect(at.renewals).toEqual([]);
  });

  it.each([1, 2])("asked again %i times: each says so after 15 seconds, and one renewal is sent", async (times) => {
    const { at, letGo } = await waiting(18_000);
    let over = 0;
    for (let i = 0; i < times; i += 1) {
      void at.session.restore().then(() => (over += 1));
      await pass(1_000);
    }
    await pass(13_900 - 1_000 * (times - 1));
    expect(over).toBe(0);
    await pass(1_000 * times);
    expect(over).toBe(times);
    expect(problem(at)).toBe("no_answer");
    // Beyond the 30 seconds that core lets anybody wait who asks after the start.
    await pass(40_000);
    await letGo();
    expect([who(at), problem(at)]).toEqual(["u_anna", undefined]);
    expect(at.renewals).toHaveLength(1);
    expect(at.most).toBe(1);
    // Nothing is left over: the next refusal is one of a session that is there.
    at.renewal = refusal;
    await at.session.onAuthRefresh();
    expect(at.ended).toEqual(["expired"]);
  });

  it("asked again, and the other page has stored its session: shown at once, and it stays", async () => {
    const { at, letGo } = await waiting(20_000);
    at.stored.set("stapel-auth:session", {
      user: testUser({ id: "u_anna" }),
      tokens: mode ? null : { access: "a", refresh: "r" },
    });
    await at.session.restore();
    expect([who(at), problem(at)]).toEqual(["u_anna", undefined]);
    await letGo();
    await pass(20_000);
    expect([who(at), problem(at), status(at)]).toEqual(["u_anna", undefined, "authenticated"]);
    expect(at.renewals.length).toBeLessThanOrEqual(1);
    expect(at.ended).toEqual([]);
  });

  /** What another page has done to the note is told here. */
  function noted(note: object | null): void {
    const newValue = note && JSON.stringify(note);
    if (newValue === null) localStorage.removeItem(NOTE);
    else localStorage.setItem(NOTE, newValue);
    window.dispatchEvent(new StorageEvent("storage", { key: NOTE, newValue, storageArea: localStorage }));
  }

  it("signed out of in another page, and answered there: no renewal and no new notice", async () => {
    const { at, letGo } = await waiting(20_000);
    noted({ id: "n1", account: "u_anna", at: Date.now(), begun: true });
    await pass(1_000);
    at.over = true;
    noted(null);
    await pass(20_000);
    await letGo();
    expect([who(at), at.session.getState().signOut]).toEqual([undefined, undefined]);
    expect(at.said).toEqual(["no_answer"]);
    expect(at.renewals).toEqual([]);
  });

  it.each([5_000, 20_000])("a sign-out noted by another page after %i ms: the session is not renewed", async (ms) => {
    const { at, letGo } = await waiting(ms);
    noted({ id: "n1", account: "u_anna", sid: "s_u_anna", at: Date.now() });
    await pass(20_000);
    await letGo();
    await pass(20_000);
    expect(who(at)).toBeUndefined();
    expect(at.renewals).toEqual([]);
    // With the cookies this page can finish it, without the pair it cannot.
    await until(() => expect(at.session.getState().signOut?.reason).toBe(mode ? undefined : "no_answer"));
    expect(at.over).toBe(mode);
    expect(at.renewals).toEqual([]);
  });

  it.each([5_000, 20_000])("signed out of on this page after %i ms: no renewal and no notice", async (ms) => {
    const { at, letGo } = await waiting(ms);
    void at.session.logout();
    await pass(20_000);
    await letGo();
    expect([who(at), problem(at)]).toEqual([undefined, undefined]);
    expect(at.renewals).toEqual([]);
  });

  it("the other page has changed the person: whose cookies are there is shown", async () => {
    const { at, letGo } = await waiting(20_000);
    at.me = "u_boris";
    await letGo();
    expect([who(at), problem(at)]).toEqual(["u_boris", undefined]);
    expect(at.renewals).toEqual([20]);
  });

  it("the host marks somebody meanwhile: the mark stays", async () => {
    const { at, letGo } = await waiting(20_000);
    at.session.getSessionManager().markAuthenticated();
    at.renewal = refusal;
    await letGo();
    await pass(1_000);
    expect(status(at)).toBe("authenticated");
    expect(at.ended).toEqual([]);
    expect(at.renewals.length).toBeLessThanOrEqual(1);
  });

  it("the panel: the message after 15 seconds, the way to the form 15 after asking again", async () => {
    const letGo = otherRenews();
    const at = page(mode);
    void at.session.restore();
    mount(<AuthPanel />, { ready: at.runtime });
    await pass(15_100);
    const again = screen.getByRole("button", { name: "Try again" });
    fireEvent.click(again);
    fireEvent.click(again);
    await pass(14_000);
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
    await pass(1_100);
    expect(screen.queryByRole("button", { name: "Sign in" })).not.toBeNull();
    // The screen is closed: the start goes on without it.
    cleanup();
    await letGo();
    expect(who(at)).toBe("u_anna");
    expect(at.renewals).toHaveLength(1);
  });

  it.each([true, false])("one page alone, Web Locks: %s: one renewal, at once, given 15 seconds", async (locks) => {
    if (!locks) Reflect.deleteProperty(navigator, "locks");
    const at = page(mode);
    at.renewal = silent;
    let over = false;
    void at.session.restore().then(() => (over = true));
    await pass(10);
    expect(at.renewals).toEqual([0]);
    await pass(14_900);
    expect([problem(at), status(at), over]).toEqual([undefined, "initializing", false]);
    await pass(100);
    expect([problem(at), status(at), over]).toEqual(["no_answer", "unauthenticated", true]);
    await pass(100_000);
    expect(at.renewals).toEqual([0]);
  });
});
