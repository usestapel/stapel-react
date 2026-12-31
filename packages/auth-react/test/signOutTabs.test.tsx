/** A sign-out while a renewal is out, in tabs that share one storage and one cookie jar. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_LOCK_NAME } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { AuthRuntime } from "../src/model/runtime.js";
import { capabilitiesDoc, testUser } from "./helpers.js";

const KEY = "stapel.sign-out";
const ANNA = testUser({ id: "u_anna", email: "anna@app.example" });
const BORIS = testUser({ id: "u_boris", email: "boris@app.example" });
const NO_ANSWER = { confirmed: false, reason: "no_answer" };

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const refusal = (status: number): Response =>
  json({ localizable_error: `error.${status}.any`, error: `error.${status}.any`, params: {} }, status);
const mismatch = (): Response =>
  json({ localizable_error: "error.409.session_mismatch", error: "error.409.session_mismatch", params: {} }, 409);
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const never = <T,>(): Promise<T> => new Promise<T>(() => undefined);

class Server {
  /** Below 0.58.6: a `logout/` that names a replaced refresh token is answered 200 and ends nothing. */
  old = false;
  /** How long the answers to `token/refresh/` and to a sign-in take. */
  renewalMs = 0;
  signInMs = 0;
  /** A renewal is refused once its time has passed. */
  refuses = false;
  readonly sent: string[] = [];
  readonly live = new Map<string, { user: typeof ANNA; begun: number }>();
  cookie: { sid: string; expired: boolean } | null = null;
  /** How many `logout/` arrive without the cookies: answered 200, nothing is ended. */
  bare = 0;
  /** Paths whose request is cut off. */
  readonly cut = new Set<string>();
  /** Called with the number of each request, once the server has done its work and before the page hears. */
  done: (request: number, path: string) => void = () => undefined;
  private replaced = new Set<string>();
  /** `me/` names the session, `logout/` compares the name it is given. */
  names = false;
  /** The access token says whose it is. */
  states = true;
  /** What each `logout/` named. */
  readonly named: (string | undefined)[] = [];
  /** Answers in place of the server's own. */
  faults: Record<string, (() => Response | Promise<Response>) | undefined> = {};

  pair(sid: string): { access: string; refresh: string } {
    if (!this.names) return { access: "a", refresh: "r" };
    const claims = { sid, ...(this.states ? { user_id: this.live.get(sid)?.user.id } : {}) };
    return { access: `h.${btoa(JSON.stringify(claims)).replace(/=+$/, "")}.s`, refresh: "r" };
  }
  begin(user: typeof ANNA): string {
    const sid = `s_${user.id}_${this.live.size}`;
    this.live.set(sid, { user, begun: Date.now() });
    this.cookie = { sid, expired: false };
    document.cookie = "stapel_auth_hint=1; path=/";
    return sid;
  }
  to(path: string): number {
    return this.sent.filter((sent) => sent === path).length;
  }
  async fetch(path: string, body?: { session_id?: string }): Promise<Response> {
    const number = this.sent.push(path);
    if (this.cut.has(path)) throw new TypeError("Failed to fetch");
    if (path === "/logout/") this.named.push(body?.session_id);
    const fault = this.faults[path];
    const answer = fault ? await fault() : await this.answer(path, body);
    this.done(number, path);
    answer.headers.set("date", new Date().toUTCString());
    return answer;
  }
  private async answer(path: string, body?: { session_id?: string }): Promise<Response> {
    const riding = this.cookie;
    const session = riding && !riding.expired ? this.live.get(riding.sid) : undefined;
    switch (path) {
      case "/logout/":
        if (this.bare > 0) {
          this.bare -= 1;
          return json({});
        }
        if (this.names && body?.session_id && riding && riding.sid !== body.session_id) return mismatch();
        this.cookie = null;
        if (riding && !(this.old && this.replaced.has(riding.sid))) this.live.delete(riding.sid);
        return json({});
      case "/token/refresh/":
        if (!riding || !this.live.has(riding.sid)) return refusal(401);
        if (this.replaced.has(riding.sid)) {
          this.live.delete(riding.sid);
          return refusal(401);
        }
        this.replaced.add(riding.sid);
        if (this.renewalMs) await new Promise((resolve) => setTimeout(resolve, this.renewalMs));
        this.replaced.delete(riding.sid);
        if (this.refuses) return refusal(401);
        this.cookie = { sid: riding.sid, expired: false };
        return json(this.pair(riding.sid));
      case "/me/":
        return session ? json({ ...session.user, ...(this.names ? { session_id: riding?.sid } : {}) }) : refusal(401);
      case "/sessions/":
        return session
          ? json([{ id: riding?.sid, created_at: new Date(session.begun).toISOString(), is_current: true }])
          : refusal(401);
      case "/email/verify/":
        if (this.signInMs) await new Promise((resolve) => setTimeout(resolve, this.signInMs));
        this.begin(BORIS);
        return json({ status: "LOGGED_IN", user: BORIS, tokens: { access: "b", refresh: "b" } });
      case "/capabilities/":
        return json(capabilitiesDoc({}));
      default:
        return refusal(404);
    }
  }
}

type Heard = (event: StorageEvent) => void;
/** What one browser tab keeps over a reload. */
type TabStore = Map<string, string>;
interface Tab extends AuthRuntime {
  readonly kept: TabStore;
  /** Nothing reaches it any more and nothing leaves it; what it sent is on its way. */
  close(): void;
  readonly heard: Heard[];
  /** Its `storage` events have not been told. */
  deaf: boolean;
}

let server: Server;
let storage: PersistStorage;
let tabs: Tab[];
const shared = globalThis.localStorage;
const user = (tab: Tab): string | undefined => tab.session.getState().user?.id;
const note = (): unknown => JSON.parse(shared.getItem(KEY) ?? "null");

function open(own: TabStore | null = new Map(), onTeardown: () => void = () => undefined): Tab {
  let closed = false;
  const heard: Heard[] = [];
  const write = (key: string, newValue: string | null): void => {
    if (closed || shared.getItem(key) === newValue) return;
    if (newValue === null) shared.removeItem(key);
    else shared.setItem(key, newValue);
    setTimeout(() => {
      for (const other of tabs)
        if (other !== tab && !other.deaf)
          for (const listener of other.heard) listener(new StorageEvent("storage", { key, newValue }));
    }, 0);
  };
  vi.stubGlobal("localStorage", {
    get length() {
      return shared.length;
    },
    key: (index: number) => shared.key(index),
    getItem: (key: string) => shared.getItem(key),
    setItem: write,
    removeItem: (key: string) => write(key, null),
  });
  vi.stubGlobal(
    "sessionStorage",
    own && {
      getItem: (key: string) => own.get(key) ?? null,
      setItem: (key: string, value: string) => void own.set(key, value),
      removeItem: (key: string) => void own.delete(key),
    }
  );
  const listen = vi.spyOn(window, "addEventListener").mockImplementation((type, listener) => {
    if (type === "storage") heard.push(listener as Heard);
  });
  const runtime = createAuthRuntime({
    baseUrl: "https://app.example/auth/api/v1",
    cookieMode: true,
    onTeardown,
    storage,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (closed) return never<Response>();
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as object) : undefined;
      const answer = await server.fetch(new URL(String(input)).pathname.replace("/auth/api/v1", ""), body);
      return closed ? never<Response>() : answer;
    }) as typeof globalThis.fetch,
  });
  listen.mockRestore();
  vi.unstubAllGlobals();
  const tab: Tab = {
    ...runtime,
    heard,
    kept: own ?? new Map(),
    deaf: false,
    close: () => {
      closed = true;
      tabs = tabs.filter((other) => other !== tab);
    },
  };
  tabs.push(tab);
  return tab;
}

/** A tab with Anna in it, an hour after her sign-in. */
async function anna(): Promise<Tab> {
  const tab = open();
  const sid = server.begin(ANNA);
  tab.session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.pair(sid) });
  await pass(3_600_000);
  // An answer tells the server's clock.
  await tab.api.me();
  return tab;
}
/** The next page: of another tab, or of the one whose store is given. */
async function reload(own?: TabStore | null): Promise<Tab> {
  const tab = open(own);
  void tab.session.restore();
  await pass(1);
  return tab;
}
/** `tab` asks for a renewal that is answered in `ms`. */
async function renewing(tab: Tab, ms: number): Promise<void> {
  if (server.cookie) server.cookie.expired = true;
  server.renewalMs = ms;
  void tab.session.onAuthRefresh();
  await pass(1);
  expect(server.to("/token/refresh/")).toBe(1);
}
function over(...open: Tab[]): void {
  expect(server.live.size).toBe(0);
  expect(note()).toBeNull();
  for (const tab of open) {
    expect(user(tab)).toBeUndefined();
    expect(tab.session.getState().signOut).toBeUndefined();
  }
}
const signIn = (tab: Tab): Promise<unknown> =>
  tab.api
    .otpVerify("email", "boris@app.example", "1234")
    .then((answer) => tab.session.adopt(answer as Parameters<AuthRuntime["session"]["adopt"]>[0]));

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2030-01-01T12:00:00Z") });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  shared.clear();
  document.cookie = "stapel_auth_hint=; path=/; max-age=0";
  server = new Server();
  tabs = [];
  const kept = new Map<string, unknown>();
  storage = {
    get: (key: string) => Promise.resolve(kept.get(key)),
    set: (key: string, value: unknown) => Promise.resolve(void kept.set(key, structuredClone(value))),
    del: (key: string) => Promise.resolve(void kept.delete(key)),
  } as PersistStorage;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  shared.clear();
});

describe.each([
  ["below 0.58.6", true],
  ["0.58.6", false],
])("a renewal is out at the sign-out, server %s", (_name, old) => {
  beforeEach(() => void (server.old = old));

  it("in this tab: the note goes with the second answer", async () => {
    const tab = await anna();
    await renewing(tab, 20_000);
    const result = tab.session.logout();
    await pass(1);
    expect(await result).toEqual(NO_ANSWER);
    expect(server.to("/logout/")).toBe(1);
    expect(note()).not.toBeNull();
    expect(tab.session.getState().signOut).toBeUndefined();
    await pass(3_000);
    expect(tab.session.getState().signOut).toEqual({ reason: "no_answer" });
    await pass(17_000);
    expect(server.to("/logout/")).toBe(2);
    expect(server.to("/token/refresh/")).toBe(1);
    expect(server.cookie).toBeNull();
    over(tab);
  });

  it("answered within three seconds: nothing is shown", async () => {
    const tab = await anna();
    const shown = vi.fn();
    tab.session.subscribe(() => void (tab.session.getState().signOut && shown()));
    await renewing(tab, 1_000);
    void tab.session.logout();
    await pass(10_000);
    over(tab);
    expect(shown).not.toHaveBeenCalled();
  });

  it.each(["before", "after"])("in this tab, reloaded %s its answer: the next page ends the session", async (when) => {
    const tab = await anna();
    await renewing(tab, 20_000);
    void tab.session.logout();
    await pass(10);
    tab.close();
    if (when === "after") await pass(20_000);
    const next = await reload(tab.kept);
    expect(user(next)).toBeUndefined();
    expect(note()).not.toBeNull();
    await pass(125_000);
    over(next);
  });

  it("in another tab: that tab ends what it brings", async () => {
    const one = await anna();
    const two = await reload();
    expect(user(two)).toBe("u_anna");
    await renewing(two, 20_000);
    const result = one.session.logout();
    await pass(10);
    expect(await result).toEqual(NO_ANSWER);
    expect(user(two)).toBeUndefined();
    expect(note()).not.toBeNull();
    await pass(20_000);
    expect(server.to("/logout/")).toBe(2);
    expect(server.to("/token/refresh/")).toBe(1);
    over(one, two);
  });

  it.each(["before", "after"])("in another tab, both closed, a page opened %s its answer ends the session", async (when) => {
    const one = await anna();
    const two = await reload();
    await renewing(two, 20_000);
    void one.session.logout();
    await pass(10);
    one.close();
    two.close();
    if (when === "after") await pass(20_000);
    const next = await reload();
    expect(user(next)).toBeUndefined();
    await pass(125_000);
    over(next);
  });

  it("in another tab that is closed: this one ends the session, within two minutes", async () => {
    const one = await anna();
    const two = await reload();
    await renewing(two, 20_000);
    void one.session.logout();
    await pass(10);
    two.close();
    await pass(60_000);
    expect(note()).not.toBeNull();
    await pass(65_000);
    over(one);
  });

  it("a tab that has not heard of the sign-out commits nothing", async () => {
    const one = await anna();
    const two = await reload();
    two.deaf = true;
    await renewing(two, 5_000);
    void one.session.logout();
    await pass(10);
    expect(user(two)).toBe("u_anna");
    await pass(5_000);
    expect(user(two)).toBeUndefined();
    await pass(1_000);
    over(one);
  });
});

it("closed before the request left: the next page sends no second renewal beside the first", async () => {
  const tab = await anna();
  await renewing(tab, 20_000);
  tab.session.getSessionManager().registerLogoutHook(() => never());
  void tab.session.logout();
  await pass(10);
  tab.close();
  const next = await reload(tab.kept);
  await pass(19_000);
  expect(server.to("/logout/")).toBe(0);
  expect(server.to("/token/refresh/")).toBe(1);
  expect(next.session.getState().signOut).toEqual({ reason: "no_answer" });
  await pass(110_000);
  expect(server.to("/token/refresh/")).toBe(1);
  over(next);
});

it("a renewal that brings nothing: the first answer holds, nothing more is asked", async () => {
  const tab = await anna();
  server.refuses = true;
  await renewing(tab, 2_000);
  void tab.session.logout();
  await pass(10);
  const asked = server.sent.length;
  await pass(5_000);
  expect(server.sent).toHaveLength(asked);
  over(tab);
});

it("a page that finds the account only after the sign-out does not show it", async () => {
  server.old = true;
  const one = await anna();
  const kept = storage;
  storage = { get: () => Promise.resolve(undefined), set: () => Promise.resolve(), del: () => Promise.resolve() } as PersistStorage;
  if (server.cookie) server.cookie.expired = true;
  server.renewalMs = 20_000;
  const two = await reload();
  storage = kept;
  two.deaf = true;
  await pass(16_000);
  expect(two.session.getState().startProblem).toEqual({ reason: "no_answer" });
  void one.session.logout();
  await pass(5_000);
  expect(user(two)).toBeUndefined();
  await pass(125_000);
  over(one);
});

it("no tab starts a renewal once the note is there", async () => {
  const one = await anna();
  const two = await reload();
  two.deaf = true;
  one.session.getSessionManager().registerLogoutHook(() => never());
  void one.session.logout();
  expect(await two.session.onAuthRefresh()).toBeNull();
  await pass(1);
  expect(server.to("/token/refresh/")).toBe(0);
  expect(user(two)).toBeUndefined();
});

describe("a 200 to a request without the cookies", () => {
  /** A page that finds the note of a sign-out nobody heard. */
  async function finisher(): Promise<Tab> {
    (await anna()).close();
    shared.setItem(KEY, JSON.stringify({ id: "n1", account: "u_anna", at: Date.now() }));
    server.sent.length = 0;
    return reload();
  }
  it("of a finisher: `me/` still names the session, the note stays, and the next try ends it", async () => {
    server.bare = 1;
    const page = await finisher();
    expect(server.sent).toEqual(["/me/", "/sessions/", "/logout/", "/me/"]);
    expect(server.live.size).toBe(1);
    expect(note()).not.toBeNull();
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
    await page.session.retrySignOut?.();
    over(page);
  });

  it("with them: `me/` names nobody, and the note goes", async () => {
    const page = await finisher();
    expect(server.sent).toEqual(["/me/", "/sessions/", "/logout/", "/me/"]);
    over(page);
  });

  it("no answer to the question after it: the note stays", async () => {
    server.done = (_request, path) => void (path === "/logout/" && server.cut.add("/me/"));
    const page = await finisher();
    expect(server.live.size).toBe(0);
    expect(note()).not.toBeNull();
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
    server.cut.clear();
    await page.session.retrySignOut?.();
    over(page);
  });

  it("another person's session after it: signed in, not ended", async () => {
    server.done = (_request, path) => void (path === "/logout/" && server.begin(BORIS));
    const page = await finisher();
    expect(user(page)).toBe("u_boris");
    expect(server.to("/logout/")).toBe(1);
    expect(note()).toBeNull();
  });

  it("of the press, no renewal out: no question", async () => {
    const tab = await anna();
    server.sent.length = 0;
    expect(await tab.session.logout()).toEqual({ confirmed: true });
    await pass(1_000);
    expect(server.sent).toEqual(["/logout/"]);
    over(tab);
  });

  it("of the press, a renewal out: asked after the second one, the note stays until it is ended", async () => {
    const tab = await anna();
    await renewing(tab, 2_000);
    server.sent.length = 0;
    server.bare = 2;
    let left: unknown;
    server.done = (_request, path) => {
      if (path === "/me/") left ??= note();
    };
    void tab.session.logout();
    await pass(1_990);
    expect(server.sent).toEqual(["/logout/"]);
    await pass(100);
    expect(server.sent.slice(0, 3)).toEqual(["/logout/", "/logout/", "/me/"]);
    expect(left).not.toBeNull();
    await pass(1_000);
    expect(server.to("/logout/")).toBe(3);
    over(tab);
  });
  it.each([
    ["the session is still there", 1, 1],
    ["it is ended", 0, 0],
  ])("of the press, whose renewal is answered first: asked, %s", async (_name, bare, left) => {
    const tab = await anna();
    tab.session.getSessionManager().registerLogoutHook(() => new Promise((resolve) => setTimeout(resolve, 3_000)));
    await renewing(tab, 1_000);
    server.sent.length = 0;
    server.bare = bare;
    const result = tab.session.logout();
    await pass(4_000);
    expect(server.sent).toEqual(["/logout/", "/me/"]);
    expect(await result).toEqual(left ? NO_ANSWER : { confirmed: true });
    expect(server.live.size).toBe(left);
    expect(note() !== null).toBe(left === 1);
  });

  it("of the press, whose renewal got no answer: asked", async () => {
    const tab = await anna();
    await renewing(tab, 2_000);
    server.done = (_request, path) => {
      // The cookies came, the rest of the answer did not.
      if (path === "/token/refresh/") throw new TypeError("Failed to fetch");
    };
    server.sent.length = 0;
    void tab.session.logout();
    await pass(1_990);
    expect(server.sent).toEqual(["/logout/"]);
    await pass(100);
    expect(server.sent[1]).toBe("/me/");
    await pass(1_000);
    over(tab);
  });
});

describe("a page left while its `logout/` is on its way", () => {
  /** Cut off by the reload. */
  async function left(): Promise<Tab> {
    const tab = await anna();
    server.cut.add("/logout/");
    void tab.session.logout();
    tab.close();
    await pass(10);
    expect(note()).toMatchObject({ begun: true });
    server.cut.clear();
    server.sent.length = 0;
    return tab;
  }

  it("the next page of the same tab finishes it at once", async () => {
    const tab = await left();
    const next = await reload(tab.kept);
    await pass(10);
    expect(server.to("/logout/")).toBe(1);
    over(next);
    expect(tab.kept.size).toBe(0);
  });

  it.each<[string, () => TabStore | null]>([
    ["of another tab", () => new Map()],
    ["without `sessionStorage`", () => null],
    ["that had an earlier note", () => new Map([[`${KEY}.own`, "earlier"]])],
  ])("the next page %s gives it 30 s", async (_name, own) => {
    await left();
    const next = await reload(own());
    await pass(29_900);
    expect(server.sent).toEqual([]);
    expect(user(next)).toBeUndefined();
    await pass(200);
    expect(server.to("/logout/")).toBe(1);
    over(next);
  });

  it("the same tab with a renewal out: the note stays until that has settled", async () => {
    const tab = await left();
    shared.setItem(`${KEY}.renewals.other`, String(Date.now()));
    const next = await reload(tab.kept);
    await pass(119_000);
    expect(note()).not.toBeNull();
    await pass(2_000);
    over(next);
  });
});

describe("the second person's sign-in", () => {
  /** The check of the next page: me/, token/refresh/, me/, sessions/, logout/. */
  describe.each([
    ["answered at once", 0],
    ["answered two seconds later", 2_000],
  ])("%s", (_name, ms) => {
    it.each([1, 2, 3, 4, 5])("begun in another tab at request %i of the check: untouched", async (at) => {
      const first = await anna();
      first.close();
      const sid = server.cookie?.sid;
      const id = { id: "n1", account: "u_anna", at: Date.now() };
      shared.setItem(KEY, JSON.stringify(id));
      if (server.cookie) server.cookie.expired = true;
      server.sent.length = 0;
      server.signInMs = ms;
      const other = open();
      other.session.getSessionManager().markUnauthenticated();
      const order: string[] = [];
      server.done = (request, path) => {
        order.push(path);
        if (request === at && order.length === at) void signIn(other);
      };
      const page = await reload();
      await pass(200_000);
      expect(order.slice(0, at)).toEqual(
        ["/me/", "/token/refresh/", "/me/", "/sessions/", "/logout/"].slice(0, at)
      );
      expect(server.to("/logout/")).toBe(at === 5 ? 1 : 0);
      expect(server.live.has(sid ?? "")).toBe(at !== 5);
      expect([...server.live.values()].map((session) => session.user.id)).toContain("u_boris");
      expect(user(other)).toBe("u_boris");
      expect(user(page)).toBeUndefined();
      expect(note()).toBeNull();
    });
  });

  it("begun in another tab while the hooks of the sign-out run: no request", async () => {
    const one = await anna();
    const two = await reload();
    server.signInMs = 2_000;
    one.session.getSessionManager().registerLogoutHook(() => new Promise((resolve) => setTimeout(resolve, 1_000)));
    void one.session.logout();
    await pass(10);
    void signIn(two);
    await pass(10_000);
    expect(server.to("/logout/")).toBe(0);
    expect(user(two)).toBe("u_boris");
    expect(note()).toBeNull();
  });

  it("made in another tab while the request is out: the page of the press asks nothing more", async () => {
    const one = await anna();
    const two = await reload();
    server.faults["/logout/"] = () => new Promise((resolve) => setTimeout(() => resolve(json({})), 1_000));
    const result = one.session.logout();
    await pass(10);
    await signIn(two);
    await pass(2_000);
    expect(await result).toEqual({ confirmed: true });
    const sent = server.sent.length;
    await pass(600_000);
    expect(server.sent).toHaveLength(sent);
    expect(one.session.getState().signOut).toBeUndefined();
    expect(user(two)).toBe("u_boris");
  });

  it("begun in another tab after one of this page that has no answer: no request", async () => {
    const one = await anna();
    const two = await reload();
    server.signInMs = 30_000;
    one.session.getSessionManager().registerLogoutHook(() => new Promise((resolve) => setTimeout(resolve, 4_000)));
    void one.session.logout();
    void signIn(one).catch(() => undefined);
    await pass(5_000);
    expect(server.to("/email/verify/")).toBe(1);
    void signIn(two);
    await pass(10_000);
    expect(server.to("/email/verify/")).toBe(2);
    expect(server.to("/logout/")).toBe(0);
  });

  it.each(["one", "two"])("begun while the renewal of tab %s is out: its answer ends nothing", async (whose) => {
    const one = await anna();
    const two = await reload();
    await renewing(whose === "one" ? one : two, 20_000);
    void one.session.logout();
    await pass(4_000);
    server.signInMs = 30_000;
    void signIn(two);
    await pass(60_000);
    expect(server.to("/logout/")).toBe(1);
    expect(user(two)).toBe("u_boris");
    expect([...server.live.values()].map((session) => session.user.id)).toContain("u_boris");
    expect(note()).toBeNull();
  });
});

describe("a visitor in a tab whose sign-out another tab has settled", () => {
  /** A guest session of the host's own, whose access token has run out. */
  async function renews(tab: Tab): Promise<void> {
    server.begin(testUser({ id: "u_guest", is_anonymous: true }));
    if (server.cookie) server.cookie.expired = true;
    const before = server.to("/token/refresh/");
    const me = tab.api.me();
    await pass(5_000);
    expect(await me).toMatchObject({ id: "u_guest" });
    expect(server.to("/token/refresh/")).toBe(before + 1);
  }

  /** `one` signs out: every tab hears of it, then of the answer. */
  async function signOutIn(one: Tab): Promise<void> {
    server.cut.add("/logout/");
    void one.session.logout();
    await pass(1_000);
    server.cut.clear();
    void one.session.retrySignOut?.();
    await pass(1_000);
    expect(note()).toBeNull();
  }

  it("marked from `onTeardown`: renews", async () => {
    const one = await anna();
    const two = open(undefined, () => two.session.getSessionManager().markAnonymous());
    await two.session.restore();
    expect(user(two)).toBe("u_anna");
    await signOutIn(one);
    expect(user(two)).toBeUndefined();
    expect(two.session.getSessionManager().getStatus()).toBe("anonymous");
    await renews(two);
  });

  it("there before it: renews", async () => {
    const one = await anna();
    const two = open();
    two.session.getSessionManager().markAnonymous();
    await signOutIn(one);
    await renews(two);
  });
});

const shown = (tab: Tab): unknown => {
  const { user: who, signOut } = tab.session.getState();
  return who?.id ?? signOut?.reason ?? "nobody";
};
/** Anna's tab; since its last answer the account, or `who`, has signed in again in this browser. */
async function signedInAgain(who = ANNA): Promise<{ tab: Tab; sid: string }> {
  server.names = true;
  const tab = await anna();
  const sid = server.begin(who);
  await pass(60_000);
  return { tab, sid };
}

describe("a sign-out that names an earlier session of the account, its answer not heard", () => {
  /** What the next page finds. */
  const presses: [string, (tab: Tab) => Promise<unknown>][] = [
    [
      "the page is left",
      async (tab) => {
        void tab.session.logout();
        await Promise.resolve();
        tab.close();
        await pass(100);
      },
    ],
    [
      "the answer is lost",
      async (tab) => {
        server.faults["/logout/"] = () => Promise.reject(new TypeError("Failed to fetch"));
        await tab.session.logout();
        server.faults = {};
        tab.close();
      },
    ],
    [
      "offline",
      async (tab) => {
        server.cut.add("/logout/").add("/me/");
        await tab.session.logout();
        server.cut.clear();
        tab.close();
      },
    ],
  ];

  it.each(presses)("%s: the next page asks, and sends nothing by itself", async (_name, press) => {
    const { tab, sid } = await signedInAgain();
    await press(tab);
    const before = server.to("/logout/");
    const next = await reload(tab.kept);
    await pass(60_000);
    expect(shown(next)).toBe("unknown");
    expect(server.to("/logout/")).toBe(before);
    expect(server.to("/sessions/")).toBe(1);
    expect(server.live.has(sid)).toBe(true);
  });

  async function asked(): Promise<{ next: Tab; sid: string }> {
    const { tab, sid } = await signedInAgain();
    await presses[2]?.[1](tab);
    const next = await reload(tab.kept);
    expect(shown(next)).toBe("unknown");
    return { next, sid };
  }

  it("Finish signing out: the session that is there is named and ended", async () => {
    const { next, sid } = await asked();
    await next.session.finishSignOut?.();
    expect(server.named).toEqual([sid]);
    expect(server.live.has(sid)).toBe(false);
    expect(shown(next)).toBe("nobody");
    expect(note()).toBeNull();
  });

  it("Stay in the account: shown, nothing is ended", async () => {
    const { next } = await asked();
    await next.session.staySignedIn?.();
    expect(shown(next)).toBe("u_anna");
    expect(server.live.size).toBe(2);
  });

  it("the open page, once the network is back: asked too", async () => {
    const { tab } = await signedInAgain();
    server.cut.add("/logout/").add("/me/");
    await tab.session.logout();
    server.cut.clear();
    await tab.session.retrySignOut?.();
    expect(shown(tab)).toBe("unknown");
    expect(server.live.size).toBe(2);
  });

  it("a session begun after the press is another one: shown", async () => {
    const { tab } = await signedInAgain();
    await presses[2]?.[1](tab);
    await pass(5_000);
    server.begin(ANNA);
    expect(shown(await reload(tab.kept))).toBe("u_anna");
    expect(note()).toBeNull();
    expect(server.live.size).toBe(3);
  });

  it.each<[string, () => Response | Promise<Response>]>([
    ["silent", never],
    ["cut off", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["failing", () => refusal(500)],
    ["refused", () => refusal(403)],
    ["without a current row", () => json([])],
    ["without the time", () => json([{ id: "s_u_anna_1", is_current: true }])],
  ])("`sessions/` %s: the person is asked", async (_name, answer) => {
    const { tab, sid } = await signedInAgain();
    await presses[2]?.[1](tab);
    server.faults["/sessions/"] = answer;
    const next = await reload(tab.kept);
    await pass(20_000);
    expect(shown(next)).toBe("unknown");
    expect(server.to("/logout/")).toBe(1);
    void next.session.finishSignOut?.();
    await pass(20_000);
    expect(server.named).toEqual([sid]);
    expect(shown(next)).toBe("nobody");
  });
});

describe("a renewal by the cookies of another account", () => {
  it.each([true, false])("a press leaves that session alone (the token says whose it is: %s)", async (states) => {
    server.states = states;
    const { tab, sid } = await signedInAgain(BORIS);
    await tab.session.onAuthRefresh();
    await tab.session.logout();
    expect(server.named).not.toContain(sid);
    expect(server.named).not.toContain(undefined);
    expect(server.live.has(sid)).toBe(true);
    expect(shown(await reload())).toBe("u_boris");
  });

  it("a press that is not heard signs the other account out nowhere", async () => {
    const { tab, sid } = await signedInAgain(BORIS);
    const other = open();
    other.session.adopt({ status: "LOGGED_IN", user: BORIS, tokens: server.pair(sid) });
    await tab.session.onAuthRefresh();
    server.cut.add("/logout/").add("/me/");
    await tab.session.logout();
    await pass(50);
    server.cut.clear();
    expect(shown(other)).toBe("u_boris");
    await pass(40_000);
    expect(shown(await reload())).toBe("u_boris");
    expect(server.live.has(sid)).toBe(true);
  });

  it.each([
    [BORIS, "nobody"],
    [ANNA, "unknown"],
  ])("answered between the press and its 409: the second `logout/` names no other session either", async (who, left) => {
    const { tab, sid } = await signedInAgain(who);
    server.renewalMs = 300;
    void tab.session.onAuthRefresh();
    await pass(1);
    let first = true;
    server.faults["/logout/"] = async () => {
      if (first) await new Promise((resolve) => setTimeout(resolve, ((first = false), 2_000)));
      return mismatch();
    };
    void tab.session.logout();
    await pass(10_000);
    expect(server.named).toEqual(["s_u_anna_0", "s_u_anna_0"]);
    expect(server.live.has(sid)).toBe(true);
    expect(shown(tab)).toBe(left);
  });
});

describe("the note written after a 409 for the same account", () => {
  it("has neither `begun` nor `renewal` from the first, and keeps a host's fields", async () => {
    const { tab } = await signedInAgain();
    await reload();
    const before = server.to("/me/");
    server.faults["/logout/"] = () => {
      shared.setItem(KEY, JSON.stringify({ ...(note() as object), renewal: Date.now(), "x-host": { a: 1 } }));
      return mismatch();
    };
    server.faults["/me/"] = never;
    void tab.session.logout();
    await pass(10);
    expect(note()).toEqual({
      id: expect.any(String) as string,
      account: "u_anna",
      at: expect.any(Number) as number,
      device: true,
      "x-host": { a: 1 },
    });
    // The other tab does not wait 30 s for the page of the press: both have asked.
    expect(server.to("/me/")).toBe(before + 2);
    expect(server.to("/logout/")).toBe(1);
  });

  it.each(["the same tab", "another tab"])("a reload of %s: the person is asked, nothing is sent", async (whose) => {
    const { tab } = await signedInAgain();
    await tab.session.logout();
    tab.close();
    const next = await reload(whose === "the same tab" ? tab.kept : undefined);
    await pass(60_000);
    expect(shown(next)).toBe("unknown");
    expect(server.to("/logout/")).toBe(1);
  });

  it("a reload while `me/` is silent: nothing is sent, and the account stays closed", async () => {
    const { tab } = await signedInAgain();
    server.faults["/me/"] = never;
    void tab.session.logout();
    await pass(10);
    tab.close();
    const next = await reload(tab.kept);
    await pass(60_000);
    expect(shown(next)).toBe("no_answer");
    expect(server.to("/logout/")).toBe(1);
    expect(note()).toMatchObject({ device: true });
  });
});

describe("the question is one for all tabs", () => {
  async function both(): Promise<{ one: Tab; two: Tab }> {
    const { tab: one } = await signedInAgain();
    const two = await reload();
    await two.api.me();
    await one.session.logout();
    await pass(10);
    expect([shown(one), shown(two)]).toEqual(["unknown", "unknown"]);
    return { one, two };
  }

  it("Stay in the account: every tab goes on to it", async () => {
    const { one, two } = await both();
    const before = server.sent.length;
    server.renewalMs = 100;
    void one.session.staySignedIn?.();
    await pass(1_000);
    expect([shown(one), shown(two)]).toEqual(["u_anna", "u_anna"]);
    // One after the other: no two renewals with the same cookies.
    expect(server.sent.slice(before)).toEqual(["/token/refresh/", "/me/", "/token/refresh/", "/me/"]);
    expect(server.live.size).toBe(2);
  });

  it("the renewal is told before the note goes, however late it is sent", async () => {
    const { one } = await both();
    const told: boolean[] = [];
    const remove = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation((key) => {
      if (key === KEY) told.push(Object.keys(shared).some((other) => other.startsWith(`${KEY}.renewals.`)));
      remove.call(shared, key);
    });
    await one.session.staySignedIn?.();
    vi.mocked(Storage.prototype.removeItem).mockRestore();
    expect(told[0]).toBe(true);
    expect(Object.keys(shared).filter((key) => key.startsWith(KEY))).toEqual([]);
  });

  it("the renewal of the tab of the answer takes long: the other waits for it", async () => {
    const { one, two } = await both();
    server.renewalMs = 10_000;
    void one.session.staySignedIn?.();
    await pass(9_000);
    expect(server.to("/token/refresh/")).toBe(1);
    await pass(12_000);
    expect([shown(one), shown(two)]).toEqual(["u_anna", "u_anna"]);
  });

  it("Finish signing out: nobody in any tab", async () => {
    const { one, two } = await both();
    await one.session.finishSignOut?.();
    await pass(1_000);
    expect([shown(one), shown(two)]).toEqual(["nobody", "nobody"]);
    expect(two.session.getState().startProblem).toBeUndefined();
    expect(two.session.getAccount()).toBe("none");
    expect(server.live.size).toBe(1);
  });

  it("another person signs in: the tabs show the one whose cookies are there", async () => {
    const { one, two } = await both();
    await signIn(one);
    await pass(1_000);
    expect([shown(one), shown(two)]).toEqual(["u_boris", "u_boris"]);
  });

  it("somebody signs in on the other tab meanwhile: theirs stays", async () => {
    const { one, two } = await both();
    server.renewalMs = 5_000;
    void one.session.staySignedIn?.();
    await pass(10);
    server.renewalMs = 0;
    await signIn(two);
    const sent = server.to("/token/refresh/");
    await pass(20_000);
    expect(shown(two)).toBe("u_boris");
    expect(server.to("/token/refresh/")).toBe(sent);
  });

  it("a sign-in under way in the other tab: that tab does not look", async () => {
    const { one, two } = await both();
    server.signInMs = 300;
    void signIn(two);
    await pass(10);
    void one.session.staySignedIn?.();
    await pass(100);
    expect(shown(one)).toBe("u_anna");
    expect(server.to("/token/refresh/")).toBe(1);
    await pass(20_000);
    expect(shown(two)).toBe("u_boris");
    expect(server.to("/token/refresh/")).toBe(1);
  });

  describe("three tabs", () => {
    afterEach(() => void Reflect.deleteProperty(navigator, "locks"));
    type Run = () => Promise<unknown>;
    const lock = (request: (name: string, run: Run) => Promise<unknown>): void =>
      void Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
    /** One after the other for each name, as the browser does it; the names asked for. */
    function queue(): string[] {
      const names: string[] = [];
      const last: Record<string, Promise<unknown>> = {};
      lock((name, run) => {
        names.push(name);
        return (last[name] = (last[name] ?? Promise.resolve()).then(run, run));
      });
      return names;
    }
    /** The lock of this package is never given; what else is asked for is. */
    function withheld(): Run[] {
      const given: Run[] = [];
      lock((name, run) => {
        if (name !== KEY) return run();
        given.push(run);
        return never();
      });
      return given;
    }
    async function three(): Promise<Tab[]> {
      const { one, two } = await both();
      const last = await reload();
      await pass(10);
      expect(shown(last)).toBe("unknown");
      return [one, two, last];
    }
    /** The most renewals that were out at once. */
    function counted(): () => number {
      let out = 0;
      let most = 0;
      const send = server.fetch.bind(server);
      server.fetch = async (path, body) => {
        if (path !== "/token/refresh/") return send(path, body);
        most = Math.max(most, (out += 1));
        return send(path, body).finally(() => (out -= 1));
      };
      return () => most;
    }
    const everywhere = (who: string): string[] => [who, who, who];

    it.each([100, 9_000])("Stay in the account, a renewal takes %i ms: one is out at a time", async (ms) => {
      const names = queue();
      const all = await three();
      names.length = 0;
      const most = counted();
      server.renewalMs = ms;
      void all[0]?.session.staySignedIn?.();
      await pass(4 * ms);
      expect(all.map(shown)).toEqual(everywhere("u_anna"));
      expect(most()).toBe(1);
      expect(server.to("/token/refresh/")).toBe(3);
      expect(names.filter((name) => name === KEY)).toHaveLength(2);
      // Each renewal has its turn of the core's lock.
      expect(names.filter((name) => name !== KEY)).toEqual(Array(3).fill(SESSION_LOCK_NAME));
    });

    it("another person signs in: one renewal is out at a time", async () => {
      queue();
      const all = await three();
      const most = counted();
      server.renewalMs = 100;
      await signIn(all[0] as Tab);
      await pass(1_000);
      expect(all.map(shown)).toEqual(everywhere("u_boris"));
      expect(most()).toBe(1);
    });

    it("a lock that is refused: they go on without", async () => {
      lock(() => Promise.reject(new DOMException("denied", "SecurityError")));
      const all = await three();
      await all[0]?.session.staySignedIn?.();
      await pass(1_000);
      expect(all.map(shown)).toEqual(everywhere("u_anna"));
    });

    it("no Web Locks: they go on", async () => {
      const all = await three();
      await all[0]?.session.staySignedIn?.();
      await pass(1_000);
      expect(all.map(shown)).toEqual(everywhere("u_anna"));
    });

    it("a lock that is never given: the form is there, and after two minutes they go on without", async () => {
      const all = await three();
      const given = withheld();
      await all[0]?.session.staySignedIn?.();
      await pass(100_000);
      expect(all.map(shown)).toEqual(["u_anna", "nobody", "nobody"]);
      for (const tab of all) expect(tab.session.getState()).not.toHaveProperty("startProblem.reason");
      for (const tab of all) expect(tab.session.getState().signOut).toBeUndefined();
      await pass(25_000);
      expect(all.map(shown)).toEqual(everywhere("u_anna"));
      // Given late, it sends nothing more.
      const sent = server.sent.length;
      for (const run of given) await run();
      await pass(1_000);
      expect(server.sent).toHaveLength(sent);
    });

    it("a lock that is never given: a sign-in by the form counts", async () => {
      const all = await three();
      withheld();
      await all[0]?.session.staySignedIn?.();
      await signIn(all[1] as Tab);
      const sent = server.to("/token/refresh/");
      await pass(10_000);
      expect(shown(all[1] as Tab)).toBe("u_boris");
      expect(server.to("/token/refresh/")).toBe(sent);
    });
  });
});

describe("a check that has found a newer session, whose renewal waits for its turn", () => {
  afterEach(() => void Reflect.deleteProperty(navigator, "locks"));

  /** A visitor's tab at that point, and what gives it its turn. */
  async function waiting(): Promise<{ tab: Tab; sid: string; letGo: () => void }> {
    const last: Record<string, Promise<unknown>> = {};
    const request = (name: string, run: () => Promise<unknown>): Promise<unknown> =>
      (last[name] = (last[name] ?? Promise.resolve()).then(run, run));
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
    server.names = true;
    const tab: Tab = open(new Map(), () => tab.session.getSessionManager().markAnonymous());
    const first = server.begin(ANNA);
    tab.session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.pair(first) });
    await tab.api.me();
    server.cut.add("/logout/");
    void tab.session.logout();
    await pass(1_000);
    server.cut.clear();
    expect(tab.session.getState().signOut?.reason).toBe("no_answer");
    await pass(60_000);
    const sid = server.begin(ANNA);
    let letGo!: () => void;
    void request(SESSION_LOCK_NAME, () => new Promise<void>((resolve) => (letGo = resolve)));
    void tab.session.retrySignOut?.();
    await pass(100);
    expect(note()).toBeNull();
    expect(server.to("/token/refresh/")).toBe(0);
    return { tab, sid, letGo };
  }

  it("signed out of elsewhere meanwhile: this tab does not wait for itself, and ends it", async () => {
    const { tab, sid, letGo } = await waiting();
    const other = open();
    shared.setItem(KEY, JSON.stringify({ id: "other", account: ANNA.id, at: Date.now(), sid }));
    tell(other, KEY);
    await pass(100);
    letGo();
    await pass(1_000);
    expect(server.live.has(sid)).toBe(false);
    expect(note()).toBeNull();
    expect(user(tab)).toBeUndefined();
    expect(tab.session.getState().signOut).toBeUndefined();
    // The turn is free for the next page.
    let free = false;
    void navigator.locks.request(SESSION_LOCK_NAME, async () => void (free = true));
    await pass(1);
    expect(free).toBe(true);
  });

  it("its end does not count for a repeat begun since: a press joins that one", async () => {
    const { tab, sid } = await waiting();
    await pass(14_000);
    server.faults["/me/"] = never;
    shared.setItem(KEY, JSON.stringify({ id: "other", account: ANNA.id, at: Date.now(), sid }));
    tell(undefined, KEY);
    // Its first repeat has had no answer; the wait of the check ends half a second from here.
    await pass(15_400);
    expect(tab.session.getState().signOut).toEqual({ reason: "no_answer" });
    void tab.session.retrySignOut?.();
    await pass(1_000);
    const asked = server.to("/me/");
    void tab.session.retrySignOut?.();
    await pass(20_000);
    expect(tab.session.getState().signOut).toEqual({ reason: "no_answer" });
    expect(server.to("/me/")).toBe(asked);
  });

  it("not signed out of: shown once it has its turn", async () => {
    const { tab, letGo } = await waiting();
    await pass(20_000);
    expect(tab.session.getState().startProblem?.reason).toBe("no_answer");
    letGo();
    await pass(100);
    expect(user(tab)).toBe("u_anna");
    expect(tab.session.getState().startProblem).toBeUndefined();
    expect(server.to("/token/refresh/")).toBe(1);
  });
});

/** What a host does to the storage of its origin, and what the other tabs hear of it. */
const WIPES = {
  "clear()": (by?: Tab): void => {
    shared.clear();
    tell(by, null);
  },
  "the prefix `stapel`": (by?: Tab): void => {
    for (const key of Object.keys(shared).filter((name) => name.startsWith("stapel"))) {
      shared.removeItem(key);
      tell(by, key);
    }
  },
};
function tell(by: Tab | undefined, key: string | null): void {
  setTimeout(() => {
    for (const other of tabs)
      if (other !== by) for (const listener of other.heard) listener(new StorageEvent("storage", { key, newValue: null }));
  }, 0);
}

describe.each(Object.entries(WIPES))("a host clears the storage: %s", (_name, wipe) => {
  const hook = (tab: Tab, run: () => unknown): void =>
    void tab.session.getSessionManager().registerLogoutHook(run as () => void);
  /** Anna's tab, whose host clears the storage at that point of a sign-out. */
  async function wiping(where: string): Promise<{ tab: Tab; press: () => Promise<unknown> }> {
    server.names = true;
    const first = await anna();
    first.close();
    const tab: Tab = open(undefined, () => {
      if (where === "in `onTeardown`") wipe(tab);
    });
    await tab.session.restore();
    await tab.api.me();
    if (where === "in a logout hook") hook(tab, () => wipe(tab));
    const press = (): Promise<unknown> => {
      const result = tab.session.logout();
      if (where === "right after the call") wipe(tab);
      return result;
    };
    return { tab, press };
  }
  const slow = (ms: number, then: () => Response) => () =>
    new Promise<Response>((resolve) => setTimeout(() => resolve(then()), ms));

  describe.each(["in `onTeardown`", "in a logout hook", "right after the call"])("%s", (where) => {
    it("the request leaves with the session's name, and the session ends", async () => {
      const { tab, press } = await wiping(where);
      const sid = server.cookie?.sid;
      expect(await press()).toEqual({ confirmed: true });
      await pass(1_000);
      expect(server.named).toEqual([sid]);
      over(tab);
      const next = await reload(tab.kept);
      await pass(1_000);
      expect(user(next)).toBeUndefined();
    });

    it("no answer: said, not stored again, and to be repeated", async () => {
      const { tab, press } = await wiping(where);
      server.cut.add("/logout/");
      expect(await press()).toEqual(NO_ANSWER);
      expect(tab.session.getState().signOut).toEqual({ reason: "no_answer" });
      expect(note()).toBeNull();
      server.cut.clear();
      await tab.session.retrySignOut?.();
      over(tab);
    });

    it("the server refuses the name: the person is asked", async () => {
      const { tab, press } = await wiping(where);
      server.begin(ANNA);
      expect(await press()).toEqual({ confirmed: false, reason: "unknown" });
      expect(tab.session.getState().signOut).toEqual({ reason: "unknown" });
      expect(note()).toBeNull();
      await tab.session.finishSignOut?.();
      expect(server.live.size).toBe(1);
      expect(tab.session.getState().signOut).toBeUndefined();
    });

    it("no answer, and the same page starts again: the sign-out is finished, not forgotten", async () => {
      const { tab, press } = await wiping(where);
      server.cut.add("/logout/");
      expect(await press()).toEqual(NO_ANSWER);
      server.cut.clear();
      await tab.session.restore();
      await pass(1_000);
      expect(server.to("/logout/")).toBe(2);
      over(tab);
    });

    it("a renewal is out: what it brings is ended too", async () => {
      const { tab, press } = await wiping(where);
      server.old = true;
      await renewing(tab, 20_000);
      expect(await press()).toEqual(NO_ANSWER);
      expect(server.live.size).toBe(1);
      await pass(25_000);
      expect(server.to("/logout/")).toBe(2);
      expect(server.cookie).toBeNull();
      over(tab);
    });
  });

  describe("in the other tab too", () => {
    /** `two` clears the storage `ms` after it has heard of the press in `one`. */
    async function both(ms: number): Promise<{ one: Tab; two: Tab }> {
      server.names = true;
      const one = await anna();
      const two: Tab = open(undefined, () => wipe(two));
      await two.session.restore();
      await two.api.me();
      hook(two, () => new Promise((resolve) => setTimeout(resolve, ms)));
      return { one, two };
    }

    it("before the request of the press: it leaves all the same", async () => {
      const { one, two } = await both(10);
      hook(one, () => new Promise((resolve) => setTimeout(resolve, 1_000)));
      const result = one.session.logout();
      await pass(500);
      expect(note()).toBeNull();
      expect(server.to("/logout/")).toBe(0);
      await pass(1_000);
      expect(await result).toEqual({ confirmed: true });
      over(one, two);
    });

    it("while the request waits for a sign-in: it leaves all the same", async () => {
      const { one, two } = await both(100);
      server.faults["/email/verify/"] = slow(1_000, () => refusal(400));
      const result = one.session.logout();
      void signIn(one).catch(() => undefined);
      await pass(3_000);
      expect(await result).toEqual({ confirmed: true });
      over(one, two);
    });

    it("while the request is out: the page of the press says what became of it", async () => {
      const { one, two } = await both(100);
      server.faults["/logout/"] = slow(1_000, () => refusal(500));
      const result = one.session.logout();
      await pass(2_000);
      expect(await result).toEqual(NO_ANSWER);
      expect(one.session.getState().signOut).toEqual({ reason: "no_answer" });
      expect(note()).toBeNull();
      server.faults = {};
      await one.session.retrySignOut?.();
      over(one, two);
    });

    it.each(["one", "two"])("the renewal of tab %s is out: what it brings is ended", async (whose) => {
      const { one, two } = await both(100);
      server.old = true;
      await renewing(whose === "one" ? one : two, 20_000);
      void one.session.logout();
      await pass(60_000);
      expect(server.cookie).toBeNull();
      expect(server.live.size).toBe(0);
    });

    it("after a sign-in has begun there: no request, and nothing is said", async () => {
      const { one, two } = await both(10);
      hook(one, () => new Promise((resolve) => setTimeout(resolve, 1_000)));
      server.signInMs = 2_000;
      void one.session.logout();
      await pass(5);
      void signIn(two);
      await pass(10_000);
      expect(server.to("/logout/")).toBe(0);
      expect(one.session.getState().signOut).toBeUndefined();
      expect(user(two)).toBe("u_boris");
    });
  });

  it("a notice of a cleared note: the storage cleared elsewhere, or a look at it, does not take it away", async () => {
    const { tab, press } = await wiping("in `onTeardown`");
    server.cut.add("/logout/");
    await press();
    const other = open();
    shared.setItem("theirs", "1");
    WIPES["clear()"](other);
    await pass(10);
    expect(tab.session.getState().signOut).toEqual({ reason: "no_answer" });
  });
});

describe("the note changes while a request is out", () => {
  /** Another page of the origin writes `next`; every tab here hears of it. */
  const written = async (next: object): Promise<void> => {
    const newValue = JSON.stringify(next);
    shared.setItem(KEY, newValue);
    for (const tab of tabs) for (const listener of tab.heard) listener(new StorageEvent("storage", { key: KEY, newValue }));
    await pass(1);
  };
  /** Holds the answers to `path`, until it is called with what they are to be; without: the server's own. */
  const hold = (path: string): ((answer?: () => Response) => Promise<unknown>) => {
    const own = server.fetch.bind(server);
    let go!: (answer?: () => Response) => void;
    const told = new Promise<(() => Response) | undefined>((resolve) => (go = resolve));
    vi.spyOn(server, "fetch").mockImplementation(async (asked, body) => {
      if (asked !== path) return own(asked, body);
      server.sent.push(asked);
      const answer = await told;
      return answer ? answer() : own(asked, body);
    });
    return (answer) => {
      go(answer);
      return pass(100);
    };
  };
  /** Of a sign-out at a time that compares with none. */
  const noted = (id: string, more: object = {}): object => ({ id, account: ANNA.id, at: Date.now(), device: true, ...more });

  it("`finishSignOut()` twice, and another sign-out is noted meanwhile: nothing is sent for that one", async () => {
    server.begin(ANNA);
    shared.setItem(KEY, JSON.stringify(noted("first")));
    const tab = await reload();
    await pass(100);
    expect(tab.session.getState().signOut).toEqual({ reason: "unknown" });
    const answer = hold("/me/");
    void tab.session.finishSignOut?.();
    await pass(1);
    void tab.session.finishSignOut?.();
    await pass(1);
    await written(noted("second", { begun: true }));
    await answer();
    expect(server.to("/logout/")).toBe(0);
    expect(server.live.size).toBe(1);
    expect(note()).toMatchObject({ id: "second" });
  });

  it.each<[string, (answer: ReturnType<typeof hold>) => Promise<unknown>]>([
    ["incomplete", (answer) => answer(() => refusal(401))],
    ["incomplete", (answer) => answer(() => refusal(500))],
    ["refused", (answer) => answer(() => refusal(500))],
  ])("the page of the press hears `%s` while another one asks whose session is there: that is what both say", async (reason, end) => {
    server.begin(ANNA);
    const first = noted("first", { signIn: Date.now() - 600_000 });
    shared.setItem(KEY, JSON.stringify(first));
    const answer = hold("/me/");
    const tab = await reload();
    server.faults["/token/refresh/"] = () => refusal(401);
    await written({ ...first, [reason]: true });
    await end(answer);
    expect(tab.session.getState().signOut).toEqual({ reason });
    expect(note()).toMatchObject({ id: "first", [reason]: true });
    tab.session.dismissSignOut?.();
    expect(note()).toBeNull();
  });

  it("two sign-ins, the earlier refused first: neither is reckoned with after the other", async () => {
    const tab = await anna();
    server.cut.add("/logout/");
    await tab.session.logout();
    const one = tab.session.signInStarts?.();
    await pass(1_000);
    const two = tab.session.signInStarts?.();
    one?.();
    expect(note()).toHaveProperty("signIn", Date.now());
    two?.();
    expect(note()).not.toHaveProperty("signIn");
    // Within one millisecond too.
    const three = tab.session.signInStarts?.();
    const four = tab.session.signInStarts?.();
    three?.();
    expect(note()).toHaveProperty("signIn", Date.now() + 1);
    four?.();
    expect(note()).not.toHaveProperty("signIn");
  });

  it("the host marks somebody while a start asks whose session is there: the mark stays", async () => {
    server.begin(ANNA);
    shared.setItem(KEY, JSON.stringify(noted("first", { signIn: Date.now() })));
    const answer = hold("/me/");
    const tab = await reload();
    const manager = tab.session.getSessionManager();
    manager.markAuthenticated();
    expect(note()).toBeNull();
    await answer();
    expect(manager.getStatus()).toBe("authenticated");
  });

  it("the page starts again under a notice, and a request is refused meanwhile: nobody is shown by its renewal", async () => {
    const tab = await anna();
    server.cut.add("/logout/");
    await tab.session.logout();
    const read = storage.get.bind(storage);
    vi.spyOn(storage, "get").mockImplementationOnce(async (key) => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return read(key);
    });
    const start = tab.session.restore();
    await pass(1);
    server.renewalMs = 100;
    void tab.session.onAuthRefresh();
    await pass(1_000);
    await start;
    expect(user(tab)).toBeUndefined();
    expect(tab.session.getState().signOut).toEqual({ reason: "no_answer" });
  });
});
