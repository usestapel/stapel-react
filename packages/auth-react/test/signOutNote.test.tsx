/** A sign-out the server has not confirmed: what the page says, and what is repeated after a reload. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { PersistStorage } from "@stapel/core";
import { AuthPanel } from "../src/default/index.js";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { AuthRuntime, CreateAuthRuntimeOptions } from "../src/model/runtime.js";
import type { AuthResponse, AuthTokens } from "../src/api/types.js";
import { capabilitiesDoc, testUser } from "./helpers.js";
import { mount } from "./capabilitiesHarness.js";

const KEY = "stapel.sign-out";
const INCOMPLETE = "error.503.logout_incomplete";
const NOW = Date.parse("2030-01-01T12:00:00Z");
const ANNA = testUser({ id: "u_anna", email: "anna@app.example" });
const BORIS = testUser({ id: "u_boris", email: "boris@app.example" });
type Person = typeof ANNA;

interface Session {
  readonly id: string;
  readonly user: Person;
  readonly begun: number;
}
type Answer = () => Response | Promise<Response>;

const JSON_TYPE = { "content-type": "application/json" };
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: JSON_TYPE });
const cut: Answer = () => Promise.reject(new TypeError("Failed to fetch"));
const refusal = (status: number, code = `error.${status}.any`): Response =>
  json({ localizable_error: code, error: code, params: {} }, status);

/** stapel-auth as one browser sees it: the cookies are the browser's, shared by its tabs. */
class Server {
  /** `me/` carries `session_id`: it names the session, `logout/` compares it. */
  compares = false;
  /** The tokens do not say to a page which session they are of. */
  mute = false;
  /** Its clock against the device's, and whether a page can read it. */
  skew = 0;
  date = true;
  readonly sent: string[] = [];
  readonly bodies: unknown[] = [];
  readonly live = new Map<string, Session>();
  cookie: { session: string; expired: boolean } | null = null;
  faults: Record<string, Answer | undefined> = {};
  private serial = 0;

  now(): number {
    return Date.now() + this.skew;
  }
  begin(user: Person): AuthTokens {
    const id = `s_${(this.serial += 1)}`;
    this.live.set(id, { id, user, begun: this.now() });
    this.cookie = { session: id, expired: false };
    document.cookie = "stapel_auth_hint=1; path=/";
    return this.pair(id);
  }
  pair(sid: string): AuthTokens {
    const claims = btoa(JSON.stringify({ [this.mute ? "of" : "sid"]: sid, user_id: this.live.get(sid)?.user.id })).replace(/=+$/, "");
    return { access: `h.${claims}.s`, refresh: `r.${claims}.s` };
  }
  to(path: string): number {
    return this.sent.filter((sent) => sent === path).length;
  }

  readonly fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(String(input)).pathname.replace("/auth/api/v1", "");
    this.sent.push(path);
    if (path === "/logout/") this.bodies.push(typeof init.body === "string" ? JSON.parse(init.body) : undefined);
    const fault = this.faults[path];
    const answer = fault ? await fault() : this.answer(path, init);
    if (this.date) answer.headers.set("date", new Date(this.now()).toUTCString());
    return answer;
  }) as typeof globalThis.fetch;

  private answer(path: string, init: RequestInit): Response {
    const riding = init.credentials === "omit" ? null : this.cookie;
    const sidOf = (token: string | null | undefined): string | undefined => {
      if (!token) return undefined;
      const claims = JSON.parse(atob(token.split(".")[1] ?? "")) as { sid?: string; of?: string };
      return claims.sid ?? claims.of;
    };
    const bearer = sidOf(new Headers(init.headers).get("authorization")?.replace("Bearer ", ""));
    const body = (typeof init.body === "string" ? JSON.parse(init.body) : {}) as {
      refresh_token?: string;
      refresh?: string;
      session_id?: string;
    };
    const current = this.live.get(bearer ?? (riding && !riding.expired ? riding.session : ""));
    switch (path) {
      case "/logout/": {
        const named = sidOf(body.refresh_token) ?? bearer ?? riding?.session;
        if (this.compares && body.session_id && named && named !== body.session_id)
          return refusal(409, "error.409.session_mismatch");
        if (named) this.live.delete(named);
        if (init.credentials !== "omit") this.cookie = null;
        return json({ message: "ok" });
      }
      case "/token/refresh/": {
        const sid = sidOf(body.refresh_token ?? body.refresh) ?? riding?.session;
        if (!sid || !this.live.has(sid)) return refusal(401, "error.401.refresh_invalid");
        this.cookie = { session: sid, expired: false };
        return json(this.pair(sid));
      }
      case "/me/":
        if (!current) return refusal(401, "error.401.unauthorized");
        return json({ ...current.user, ...(this.compares ? { session_id: current.id } : {}) });
      case "/sessions/":
        if (!current) return refusal(401, "error.401.unauthorized");
        return json(
          [...this.live.values()].map(({ id, begun }) => ({
            id,
            created_at: new Date(begun).toISOString(),
            is_current: id === current.id,
          }))
        );
      case "/email/verify/": {
        const tokens = this.begin(BORIS);
        return json({ status: "LOGGED_IN", user: BORIS, tokens });
      }
      case "/capabilities/":
        return json(capabilitiesDoc({}));
      default:
        return refusal(404);
    }
  }
}

function deviceStorage(): PersistStorage & { kept: Map<string, unknown> } {
  const kept = new Map<string, unknown>();
  return {
    kept,
    get: (key: string) => Promise.resolve(kept.get(key)),
    set: (key: string, value: unknown) => Promise.resolve(void kept.set(key, structuredClone(value))),
    del: (key: string) => Promise.resolve(void kept.delete(key)),
  } as PersistStorage & { kept: Map<string, unknown> };
}

let server: Server;
let storage: ReturnType<typeof deviceStorage>;
const open = (cookieMode = true, more: Partial<CreateAuthRuntimeOptions> = {}): AuthRuntime =>
  createAuthRuntime({ baseUrl: "https://app.example/auth/api/v1", fetch: server.fetch, storage, cookieMode, ...more });
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const note = (): Record<string, unknown> | null =>
  JSON.parse(localStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null;
const unconfirmed: unknown = expect.toSatisfy((found: Record<string, unknown> | null) => found !== null && !found["begun"] && !found["refused"] && !found["incomplete"]);
const user = (page: AuthRuntime): string | undefined => page.session.getState().user?.id;

/** Anna's page, an hour after her sign-in. */
async function anna(cookieMode = true, knowsId = true): Promise<AuthRuntime> {
  const first = open(cookieMode);
  first.session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.begin(ANNA) });
  await pass(3_600_000);
  if (knowsId) return first;
  // A page that found her stored knows no session id.
  const next = open(cookieMode);
  await next.session.restore();
  await next.api.me();
  return next;
}
/** A sign-out of hers that the server does not hear, a minute ago. */
async function unheard(cookieMode = true, knowsId = true): Promise<AuthRuntime> {
  const page = await anna(cookieMode, knowsId);
  server.faults["/logout/"] = cut;
  await page.session.logout();
  server.faults = {};
  await pass(60_000);
  return page;
}
/** The start of the next page, and all that comes of it. */
async function reload(cookieMode = true): Promise<AuthRuntime> {
  const page = open(cookieMode);
  await page.session.restore();
  await pass(1);
  return page;
}

/** The pages of a test are gone with it: none hears what the next one does. */
const leave: (() => void)[] = [];
beforeEach(() => {
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, "addEventListener").mockImplementation((...args: Parameters<typeof add>) => {
      add(...args);
      leave.push(() => target.removeEventListener(args[0], args[1]));
    });
  }
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  localStorage.clear();
  sessionStorage.clear();
  document.cookie = "stapel_auth_hint=; path=/; max-age=0";
  server = new Server();
  storage = deviceStorage();
});
afterEach(() => {
  cleanup();
  for (const go of leave.splice(0)) go();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the press", () => {
  it("writes the note before anything is awaited, without credentials", async () => {
    const page = await anna();
    server.faults["/logout/"] = () => new Promise(() => undefined);
    void page.session.logout();
    expect(note()).toEqual({
      id: expect.any(String) as string,
      account: "u_anna",
      sid: "s_1",
      at: Date.now(),
      device: true,
      begun: true,
    });
    expect(server.to("/logout/")).toBe(0);
  });

  it.each([true, false])("confirmed: said so, nothing kept (cookie mode: %s)", async (mode) => {
    const page = await anna(mode);
    expect(await page.session.logout()).toEqual({ confirmed: true });
    expect(note()).toBeNull();
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it.each<[string, Answer]>([
    ["cut", cut],
    ["a proxy's 503", () => refusal(503)],
    ["401", () => refusal(401)],
    ["408", () => refusal(408)],
    ["425", () => refusal(425)],
    ["429", () => refusal(429)],
  ])("%s: not confirmed, in the result and in the state", async (_name, fault) => {
    const page = await anna();
    server.faults["/logout/"] = fault;
    expect(await page.session.logout()).toEqual({ confirmed: false, reason: "no_answer" });
    expect(page.session.getState()).toMatchObject({ user: null, signOut: { reason: "no_answer" } });
    expect(note()).toEqual(unconfirmed);
  });

  it("no answer in ten seconds: not confirmed, and a later 200 confirms it", async () => {
    const page = await anna();
    let give!: (answer: Response) => void;
    server.faults["/logout/"] = () => new Promise((resolve) => (give = resolve));
    const result = page.session.logout();
    await pass(10_100);
    expect(await result).toEqual({ confirmed: false, reason: "no_answer" });
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
    give(json({}));
    await pass(1);
    expect(page.session.getState().signOut).toBeUndefined();
    expect(note()).toBeNull();
  });

  it("twice in one task: one sign-out, and one outcome for both", async () => {
    const page = await anna();
    const both = Promise.all([page.session.logout(), page.session.logout()]);
    expect(await both).toEqual(Array(2).fill({ confirmed: true }));
    expect(server.to("/logout/")).toBe(1);
    // A later press is one of its own.
    page.session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.begin(ANNA) });
    expect(await page.session.logout()).toEqual({ confirmed: true });
    expect(server.live.size).toBe(0);
  });

  it("nobody signed in: no note", async () => {
    const page = await reload();
    server.faults["/logout/"] = cut;
    await page.session.logout();
    expect(note()).toBeNull();
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it.each([true, false])("is repeated by a press and by the network's return (cookie mode: %s)", async (mode) => {
    const page = await anna(mode);
    server.faults["/logout/"] = cut;
    await page.session.logout();
    await page.session.retrySignOut?.();
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
    expect(server.live.size).toBe(1);
    server.faults = {};
    window.dispatchEvent(new Event("online"));
    await pass(1);
    expect(server.live.size).toBe(0);
    expect(page.session.getState().signOut).toBeUndefined();
    expect(note()).toBeNull();
  });
});

describe.each([
  ["without `session_id` in `me/`, the id known", false, true],
  ["without `session_id` in `me/`, by the time", false, false],
  ["`session_id` in `me/`", true, true],
])("the next page (%s)", (_name, compares, knowsId) => {
  beforeEach(() => void (server.compares = compares));

  it("shows nobody and ends the session", async () => {
    await unheard(true, knowsId);
    const page = await reload();
    expect(user(page)).toBeUndefined();
    expect(server.live.size).toBe(0);
    expect(note()).toBeNull();
    expect(page.session.getState()).toMatchObject({ user: null, tokens: null });
    if (compares) expect(server.bodies.at(-1)).toEqual({ session_id: "s_1" });
  });

  it("the access token has run out: one renewal, for the question only", async () => {
    await unheard(true, knowsId);
    if (server.cookie) server.cookie.expired = true;
    const page = await reload();
    expect(server.to("/token/refresh/")).toBe(1);
    expect(server.live.size).toBe(0);
    expect(page.session.getState()).toMatchObject({ user: null, tokens: null });
  });

  it("the session is over already: erased, no request to end it", async () => {
    await unheard(true, knowsId);
    server.live.clear();
    const before = server.to("/logout/");
    const page = await reload();
    expect(server.to("/logout/")).toBe(before);
    expect(note()).toBeNull();
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it.each([
    ["another person", BORIS],
    ["the same one", ANNA],
  ])("%s signed in since, unseen by the library: signed in, never signed out", async (_who, person) => {
    await unheard(true, knowsId);
    server.begin(person);
    const before = server.to("/logout/");
    const page = await reload();
    expect(user(page)).toBe(person.id);
    expect(server.to("/logout/")).toBe(before);
    expect(server.live.has("s_2")).toBe(true);
    expect(note()).toBeNull();
  });

  it("offline: nobody is shown, the form is there, asked again once online", async () => {
    await unheard(true, knowsId);
    server.faults = { "/me/": cut };
    const page = await reload();
    expect(page.session.getSessionManager().getStatus()).toBe("unauthenticated");
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
    server.faults = {};
    window.dispatchEvent(new Event("online"));
    await pass(1);
    expect(server.live.size).toBe(0);
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it("the check does not hold the screen, and a sign-in ends it", async () => {
    await unheard(true, knowsId);
    let answerMe!: (answer: Response) => void;
    server.faults["/me/"] = () => new Promise((resolve) => (answerMe = resolve));
    const before = server.to("/logout/");
    const page = await reload();
    expect(page.session.getSessionManager().getStatus()).toBe("unauthenticated");
    page.session.adopt(await page.api.otpVerify("email", "boris@app.example", "1234"));
    answerMe(json({ ...ANNA, ...(compares ? { session_id: "s_1" } : {}) }));
    await pass(1);
    expect(user(page)).toBe("u_boris");
    expect(server.to("/logout/")).toBe(before);
    expect(server.live.has("s_2")).toBe(true);
  });
});

describe("whose session it is cannot be told", () => {
  // An API on another origin that does not expose `Date`.
  beforeEach(() => void (server.date = false));

  it("nothing is sent and the notice stays", async () => {
    await unheard(true, false);
    const before = server.to("/logout/");
    const page = await reload();
    expect(server.to("/logout/")).toBe(before);
    expect(user(page)).toBeUndefined();
    expect(page.session.getState().signOut).toEqual({ reason: "unknown" });
  });

  it("another person needs neither: signed in", async () => {
    await unheard(true, false);
    server.begin(BORIS);
    expect(user(await reload())).toBe("u_boris");
    expect(server.live.has("s_2")).toBe(true);
  });

  describe("back from a provider", () => {
    async function back(person: Person): Promise<AuthRuntime> {
      const first = await unheard(true, false);
      first.session.signInStarts?.();
      server.begin(person);
      server.sent.length = 0;
      return reload();
    }

    it("with the same account: the person is asked", async () => {
      const page = await back(ANNA);
      expect(page.session.getState()).toMatchObject({ user: null, signOut: { reason: "unknown" } });
      expect(server.to("/logout/")).toBe(0);
      expect(note()).toHaveProperty("signIn");
    });

    it("Finish signing out: sent, however lately the sign-in was begun", async () => {
      const page = await back(ANNA);
      await page.session.finishSignOut?.();
      expect(server.to("/logout/")).toBe(1);
      expect(server.live.has("s_2")).toBe(false);
      expect(note()).toBeNull();
      expect(page.session.getState().signOut).toBeUndefined();
    });

    it("Stay in the account: shown, nothing is ended", async () => {
      const page = await back(ANNA);
      await page.session.staySignedIn?.();
      expect(user(page)).toBe("u_anna");
      expect(server.to("/logout/")).toBe(0);
      expect(note()).toBeNull();
    });

    it("with another account: signed in unasked", async () => {
      expect(user(await back(BORIS))).toBe("u_boris");
      expect(server.to("/logout/")).toBe(0);
      expect(note()).toBeNull();
    });
  });
});

it.each([3_600_000, -3_600_000])("a server clock %i ms off changes nothing", async (skew) => {
  server.skew = skew;
  await unheard(true, false);
  server.begin(ANNA);
  expect(user(await reload())).toBe("u_anna");
  expect(server.live.has("s_2")).toBe(true);
});

it.each([91, -91])("a note %i days away is no note", async (days) => {
  await unheard();
  vi.setSystemTime(Date.now() + days * 86_400_000);
  const before = server.to("/logout/");
  expect(user(await reload())).toBe("u_anna");
  expect(server.to("/logout/")).toBe(before);
});

describe("ended in part", () => {
  const signOutInPart = async (mode: boolean): Promise<AuthRuntime> => {
    const page = await anna(mode);
    server.faults["/logout/"] = () => {
      server.cookie = null;
      return refusal(503, INCOMPLETE);
    };
    expect(await page.session.logout()).toEqual({ confirmed: false, reason: "incomplete" });
    server.faults = {};
    return page;
  };

  it("cookie mode: no repeat, over a reload and a second press; goes when dismissed", async () => {
    const first = await signOutInPart(true);
    await first.session.retrySignOut?.();
    expect(await first.session.logout()).toEqual({ confirmed: false, reason: "incomplete" });
    const page = await reload();
    await page.session.retrySignOut?.();
    window.dispatchEvent(new Event("online"));
    await pass(20_000);
    expect(server.to("/logout/")).toBe(1);
    expect(page.session.getState().signOut).toEqual({ reason: "incomplete" });
    page.session.dismissSignOut?.();
    expect(page.session.getState().signOut).toBeUndefined();
    expect(note()).toBeNull();
  });

  it("cookie mode: cookies found later are of a newer session", async () => {
    await signOutInPart(true);
    server.begin(ANNA);
    const page = await reload();
    expect(user(page)).toBe("u_anna");
    expect(page.session.getState().signOut).toBeUndefined();
    expect(note()).toBeNull();
  });

  it("bearer mode: the pair repeats it, and its 200 confirms", async () => {
    const page = await signOutInPart(false);
    expect(page.session.getState().signOut).toEqual({ reason: "incomplete" });
    await pass(1_001);
    expect(server.live.size).toBe(0);
    expect(page.session.getState().signOut).toBeUndefined();
    expect(note()).toBeNull();
  });
});

it("bearer mode without cookies: the pair is gone with its page, and the next one says so", async () => {
  const first = await anna(false);
  server.cookie = null;
  server.faults["/logout/"] = cut;
  await first.session.logout();
  server.faults = {};
  const page = await reload(false);
  expect(user(page)).toBeUndefined();
  expect(page.session.getState().signOut).toEqual({ reason: "incomplete" });
});

describe("a sign-in after it", () => {
  it.each<[string, (page: AuthRuntime) => unknown]>([
    ["adopt()", (page) => page.session.adopt({ status: "LOGGED_IN", user: BORIS, tokens: server.begin(BORIS) })],
    ["setTokens()", (page) => page.session.setTokens(server.begin(BORIS))],
    ["the host's markAuthenticated()", (page) => (server.begin(BORIS), page.session.getSessionManager().markAuthenticated())],
    ["the host's markAnonymous()", (page) => (server.begin(BORIS), page.session.getSessionManager().markAnonymous())],
  ])("%s erases the note", async (_name, signIn) => {
    const page = await unheard();
    await signIn(page);
    expect(note()).toBeNull();
    expect(page.session.getState().signOut).toBeUndefined();
    expect(server.live.has("s_2")).toBe(true);
  });

  it("a refused one leaves it as it was, one without an answer is not overrun", async () => {
    const page = await unheard();
    server.faults["/email/verify/"] = () => refusal(400);
    await expect(page.api.otpVerify("email", "b@app.example", "0")).rejects.toMatchObject({ status: 400 });
    expect(note()).not.toHaveProperty("signIn");
    server.faults["/email/verify/"] = cut;
    await expect(page.api.otpVerify("email", "b@app.example", "0")).rejects.toBeDefined();
    expect(note()).toHaveProperty("signIn");
    const before = server.to("/logout/");
    await page.session.retrySignOut?.();
    expect(server.to("/logout/")).toBe(before);
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
  });
});

describe("a visitor marked anonymous from onTeardown, the sign-out not confirmed", () => {
  const guest = testUser({ id: "u_guest", is_anonymous: true });
  async function visitor(): Promise<AuthRuntime> {
    const page: AuthRuntime = open(true, {
      onTeardown: () => page.session.getSessionManager().markAnonymous(),
    });
    page.session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.begin(ANNA) });
    await pass(3_600_000);
    await page.api.me();
    server.faults["/logout/"] = cut;
    expect(await page.session.logout()).toEqual({ confirmed: false, reason: "no_answer" });
    server.faults = {};
    expect(note()).toEqual(unconfirmed);
    expect(page.session.getSessionManager().getStatus()).toBe("anonymous");
    return page;
  }

  it("the host's own guest session, marked the same: its 401 is renewed, and it is not ended", async () => {
    const page = await visitor();
    await pass(60_000);
    server.begin(guest);
    page.session.getSessionManager().markAnonymous();
    await pass(600_000);
    if (server.cookie) server.cookie.expired = true;
    const before = server.to("/logout/");
    expect(await page.session.onAuthRefresh()).not.toBeNull();
    expect(user(page)).toBe("u_guest");
    expect(server.to("/logout/")).toBe(before);
    expect(server.live.has("s_2")).toBe(true);
    expect(note()).toBeNull();
    // From here on like any session.
    expect(await page.session.onAuthRefresh()).not.toBeNull();
  });

  it("no session of their own: the 401 ends the one signed out of, and brings nobody back", async () => {
    const page = await visitor();
    await page.session.onAuthRefresh();
    await pass(1);
    expect(server.live.size).toBe(0);
    expect(user(page)).toBeUndefined();
    expect(note()).toBeNull();
  });

  it("confirmed by a press: the visitor's 401 is renewed", async () => {
    const page = await visitor();
    await page.session.retrySignOut?.();
    expect(note()).toBeNull();
    expect(page.session.getSessionManager().getStatus()).toBe("anonymous");
    const before = server.to("/token/refresh/");
    server.begin(guest);
    expect(await page.session.onAuthRefresh()).not.toBeNull();
    expect(server.to("/token/refresh/")).toBe(before + 1);
  });

  it("a sign-out of nobody: the visitor's 401 is renewed once it is answered", async () => {
    const page: AuthRuntime = open(true, { onTeardown: () => page.session.getSessionManager().markAnonymous() });
    await page.session.restore();
    await page.session.logout();
    await pass(1);
    server.begin(guest);
    expect(await page.session.onAuthRefresh()).not.toBeNull();
    expect(user(page)).toBe("u_guest");
  });

  it("offline: nobody is brought back, and the note stays", async () => {
    const page = await visitor();
    server.faults["/me/"] = cut;
    expect(await page.session.onAuthRefresh()).toBeNull();
    expect(server.to("/token/refresh/")).toBe(0);
    expect(note()).toEqual(unconfirmed);
  });
});

describe("tabs that start together", () => {
  afterEach(() => void Reflect.deleteProperty(navigator, "locks"));
  const lock = (request: (name: string, run: () => Promise<unknown>) => Promise<unknown>): void =>
    void Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });

  it("take turns: one sign-out is sent", async () => {
    await unheard();
    let turn: Promise<unknown> = Promise.resolve();
    lock((_name, run) => (turn = turn.then(run)));
    const before = server.to("/logout/");
    const [one, two] = await Promise.all([reload(), reload()]);
    await pass(1);
    expect(server.to("/logout/")).toBe(before + 1);
    for (const page of [one, two]) expect(page.session.getState()).toMatchObject({ user: null });
    for (const page of [one, two]) expect(page.session.getState().signOut).toBeUndefined();
  });

  it("a page that may not lock goes on without", async () => {
    await unheard();
    lock(() => Promise.reject(new DOMException("denied", "SecurityError")));
    await reload();
    expect(server.live.size).toBe(0);
  });

  it("a lock that is not given in 15 s is gone on without; given late, it sends nothing more", async () => {
    await unheard();
    let give = (): Promise<unknown> => Promise.resolve();
    lock((_name, run) => new Promise((resolve) => (give = () => run().then(resolve))));
    const before = server.to("/logout/");
    const page = await reload();
    await pass(14_900);
    expect(server.to("/logout/")).toBe(before);
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer", retrying: true });
    await pass(200);
    expect(page.session.getState().signOut).toBeUndefined();
    expect(server.live.size).toBe(0);
    await give();
    expect(server.to("/logout/")).toBe(before + 1);
  });
});

describe("another tab", () => {
  const tell = (newValue: string | null): boolean =>
    window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue }));
  const written = (account: string, begun?: boolean): string => {
    const value = JSON.stringify({ id: "n1", account, at: Date.now(), begun });
    localStorage.setItem(KEY, value);
    return value;
  };

  it("of the same account signs out too and sends nothing", async () => {
    const page = await anna();
    const before = server.sent.length;
    tell(written("u_anna", true));
    await pass(1);
    expect(page.session.getState()).toMatchObject({ user: null, status: "anonymous" });
    expect(page.session.getState().signOut).toBeUndefined();
    tell(written("u_anna"));
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
    localStorage.removeItem(KEY);
    tell(null);
    expect(page.session.getState().signOut).toBeUndefined();
    expect(server.sent).toHaveLength(before);
  });

  it("of another account stays", async () => {
    const page = await anna();
    tell(written("u_boris", true));
    await pass(1);
    expect(user(page)).toBe("u_anna");
    expect(note()).not.toBeNull();
  });
});

it("a device without localStorage keeps the note in the host's storage", async () => {
  vi.stubGlobal("localStorage", undefined);
  try {
    await unheard();
    expect(storage.kept.get(KEY)).toMatchObject({ account: "u_anna" });
    const page = await reload();
    expect(user(page)).toBeUndefined();
    expect(server.live.size).toBe(0);
    expect(storage.kept.has(KEY)).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

/** The renewal is asked for by one session and answered after another one has begun. */
describe.each([true, false])("a late renewal (cookie mode: %s)", (mode) => {
  const guest = testUser({ id: "u_guest", is_anonymous: true });
  const good = (): Response => json({ access: "late", refresh: "late" });
  const bad = (): Response => refusal(401, "error.401.refresh_revoked");
  it.each<[string, Person, Answer]>([
    ["guest, good", guest, good],
    ["guest, 401", guest, bad],
    ["member, good", ANNA, good],
    ["member, 401", ANNA, bad],
    ["the same member, good", BORIS, good],
    ["the same member, 401", BORIS, bad],
  ])("of %s: changes nothing of the member who signed in", async (_name, before, late) => {
    const onTeardown = vi.fn();
    const page = open(mode, { onTeardown });
    page.session.adopt({ status: "LOGGED_IN", user: before, tokens: server.begin(before) });
    let give!: (answer: Response | Promise<Response>) => void;
    server.faults["/token/refresh/"] = () => new Promise((resolve) => (give = resolve));
    const renewal = page.session.onAuthRefresh();
    await pass(1);
    const tokens = server.begin(BORIS);
    page.session.adopt({ status: "LOGGED_IN", user: BORIS, tokens });
    give(late());
    await pass(1);
    expect(await renewal).toBeNull();
    expect(page.session.getState()).toMatchObject({ status: "authenticated", user: { id: "u_boris" }, tokens });
    expect(page.session.getSessionManager().getStatus()).toBe("authenticated");
    expect(onTeardown).not.toHaveBeenCalled();
    // The next one is the member's own.
    server.faults = {};
    expect(await page.session.onAuthRefresh()).not.toBeNull();
  });
});

it.each<[string, () => Response]>([
  ["good", () => json({ access: "late", refresh: "late" })],
  ["401", () => refusal(401, "error.401.refresh_revoked")],
])("a guest's late renewal (%s) after the host's own markAuthenticated() is dropped", async (_name, late) => {
  const onTeardown = vi.fn();
  const page = open(true, { onTeardown });
  const tokens = server.begin(ANNA);
  page.session.adopt({ status: "LOGGED_IN", user: testUser({ id: "u_guest", is_anonymous: true }), tokens });
  let give!: (answer: Response) => void;
  server.faults["/token/refresh/"] = () => new Promise((resolve) => (give = resolve));
  const renewal = page.session.onAuthRefresh();
  await pass(1);
  page.session.getSessionManager().markAuthenticated();
  give(late());
  await pass(1);
  expect(await renewal).toBeNull();
  expect(page.session.getState().tokens).toEqual(tokens);
  expect(page.session.getSessionManager().getStatus()).toBe("authenticated");
  expect(onTeardown).not.toHaveBeenCalled();
});

it("a silent renewal at the start is given 15 seconds", async () => {
  server.begin(ANNA);
  let give!: (answer: Response) => void;
  server.faults["/token/refresh/"] = () => new Promise((resolve) => (give = resolve));
  const page = open();
  const start = page.session.restore();
  await pass(14_990);
  expect(page.session.getSessionManager().isReady()).toBe(false);
  await pass(20);
  await start;
  expect(page.session.getSessionManager().isReady()).toBe(true);
  expect(page.session.getState()).toMatchObject({ user: null, startProblem: { reason: "no_answer" } });
  give(refusal(503));
  await pass(1);
  expect(page.session.getState().startProblem).toEqual({ reason: "no_answer" });
  server.faults = {};
  await page.session.restore();
  expect(user(page)).toBe("u_anna");
});

/** The server rotates as the request arrives and answers later; the old token sent again ends the session. */
describe("a renewal that takes long", () => {
  function rotating(seconds: number): void {
    let used = false;
    server.faults["/token/refresh/"] = () => {
      const sid = server.cookie?.session ?? "";
      if (used) server.live.delete(sid);
      used = true;
      return new Promise((resolve) =>
        setTimeout(() => {
          if (!server.live.has(sid)) return resolve(refusal(401, "error.401.refresh_revoked"));
          server.cookie = { session: sid, expired: false };
          resolve(json(server.pair(sid)));
        }, seconds * 1_000)
      );
    };
  }
  /** `seconds` go by with a press of "Try again" every three from the sixteenth on. */
  async function pressing(seconds: number, press: () => unknown): Promise<void> {
    for (let second = 1; second <= seconds; second += 1) {
      await pass(1_000);
      if (second >= 16 && second % 3 === 1) void press();
    }
    await pass(100);
  }

  describe.each([true, false])("cookie mode: %s", (mode) => {
    it.each([14, 16, 31, 45])("answered after %i s: one request, and the session is taken over", async (seconds) => {
      server.begin(ANNA);
      rotating(seconds);
      const page = open(mode);
      void page.session.restore();
      await pressing(Math.min(seconds - 1, 15), () => undefined);
      if (seconds > 15) expect(page.session.getState().startProblem).toEqual({ reason: "no_answer" });
      await pressing(seconds, () => page.session.restore());
      expect(server.to("/token/refresh/")).toBe(1);
      expect(user(page)).toBe("u_anna");
      expect(page.session.getState().startProblem).toBeUndefined();
      expect(page.session.getSessionManager().getStatus()).toBe("authenticated");
      expect(server.live.size).toBe(1);
    });
  });

  it.each([16, 45])("answered after %i s without a press: taken over by itself", async (seconds) => {
    server.begin(ANNA);
    rotating(seconds);
    const page = open();
    void page.session.restore();
    await pass(seconds * 1_000 + 100);
    expect(server.to("/token/refresh/")).toBe(1);
    expect(user(page)).toBe("u_anna");
  });

  it("a late refusal: nobody is signed in, and the form may come", async () => {
    server.begin(ANNA);
    server.faults["/token/refresh/"] = () =>
      new Promise((resolve) => setTimeout(() => resolve(refusal(401, "error.401.refresh_invalid")), 31_000));
    const page = open();
    void page.session.restore();
    await pass(31_100);
    expect(server.to("/token/refresh/")).toBe(1);
    expect(page.session.getState().startProblem).toBeUndefined();
    expect(page.session.getAccount()).toBe("none");
  });

  it("somebody signed in meanwhile: the late answer is dropped", async () => {
    server.begin(ANNA);
    rotating(45);
    const page = open();
    void page.session.restore();
    await pass(20_000);
    const tokens = server.begin(BORIS);
    page.session.adopt({ status: "LOGGED_IN", user: BORIS, tokens });
    await pass(30_000);
    expect(page.session.getState()).toMatchObject({ user: { id: "u_boris" }, tokens });
  });

  it.each([16, 45])("the check of a sign-out goes on by itself after %i s", async (seconds) => {
    await unheard();
    if (server.cookie) server.cookie.expired = true;
    rotating(seconds);
    const page = await reload();
    await pass(seconds * 1_000 + 100);
    expect(server.to("/token/refresh/")).toBe(1);
    expect(server.live.size).toBe(0);
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it("another session does not join it", async () => {
    const page = await anna();
    server.faults["/token/refresh/"] = () => new Promise(() => undefined);
    void page.session.onAuthRefresh();
    await pass(1);
    page.session.adopt({ status: "LOGGED_IN", user: BORIS, tokens: server.begin(BORIS) });
    await pass(1);
    server.faults = {};
    expect(await page.session.onAuthRefresh()).not.toBeNull();
    expect(server.to("/token/refresh/")).toBe(2);
  });

  it("never answered: a second one after two minutes, not before", async () => {
    server.begin(ANNA);
    server.faults["/token/refresh/"] = () => new Promise(() => undefined);
    const page = open();
    void page.session.restore();
    await pressing(119, () => page.session.restore());
    expect(server.to("/token/refresh/")).toBe(1);
    await pass(16_000);
    server.faults = {};
    await page.session.restore();
    expect(server.to("/token/refresh/")).toBe(2);
    expect(user(page)).toBe("u_anna");
  });

  it.each([14, 16, 31, 45])("the check of a sign-out, answered after %i s: one renewal, then the end", async (seconds) => {
    await unheard();
    if (server.cookie) server.cookie.expired = true;
    rotating(seconds);
    const before = server.to("/logout/");
    const page = await reload();
    await pressing(seconds, () => page.session.retrySignOut?.());
    expect(server.to("/token/refresh/")).toBe(1);
    expect(server.to("/logout/")).toBe(before + 1);
    expect(server.live.size).toBe(0);
    expect(page.session.getState()).toMatchObject({ user: null, tokens: null });
    expect(page.session.getState().signOut).toBeUndefined();
  });
});

describe("the sign-in screen", () => {
  const shown = async (page: AuthRuntime, panel = <AuthPanel />): Promise<void> => {
    mount(panel, { ready: page });
    await act(() => pass(50));
  };

  it("says that it is not confirmed, beside a usable form, and asks again", async () => {
    const page = await unheard();
    server.faults = { "/me/": cut };
    await shown(page);
    expect(screen.getByText("The server has not confirmed the sign-out yet.")).toBeTruthy();
    expect(screen.getByPlaceholderText("you@example.com")).toBeTruthy();
    server.faults = {};
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await act(() => pass(50));
    expect(screen.queryByTestId("auth-sign-out-unconfirmed")).toBeNull();
    expect(server.live.size).toBe(0);
  });

  it.each([false, true])("ended in part: read and closed; a sessions screen: %s", async (sessionsScreen) => {
    const page = await anna();
    server.faults["/logout/"] = () => {
      server.cookie = null;
      return refusal(503, INCOMPLETE);
    };
    await page.session.logout();
    await shown(page, <AuthPanel sessionsScreen={sessionsScreen} />);
    expect(screen.getByText(/The server did not confirm the sign-out\./)).toBeTruthy();
    expect(screen.queryByText(/look at the list of sessions/) !== null).toBe(sessionsScreen);
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await act(() => pass(50));
    expect(screen.queryByTestId("auth-sign-out-incomplete")).toBeNull();
  });
});

describe("a note of another application of the origin", () => {
  const put = (fields: Record<string, unknown>, tell = true): void => {
    const newValue = JSON.stringify({ account: "u_anna", at: server.now(), ...fields });
    localStorage.setItem(KEY, newValue);
    if (tell) window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue }));
  };
  /** Every account a page has shown from here on. */
  const shownBy = (page: AuthRuntime): unknown[] => {
    const shown: unknown[] = [];
    page.session.subscribe(() => void (user(page) && shown.push(user(page))));
    return shown;
  };

  it.each<[string, () => unknown]>([
    ["a storage event", () => put({ begun: true })],
    ["pageshow", () => (put({ begun: true }, false), window.dispatchEvent(new Event("pageshow")))],
    ["visibilitychange", () => (put({ begun: true }, false), document.dispatchEvent(new Event("visibilitychange")))],
    ["a cleared key told without its name", () => (put({ begun: true }, false), window.dispatchEvent(new StorageEvent("storage")))],
  ])("heard by %s: signed out here too", async (_name, write) => {
    const page = await anna();
    write();
    await pass(1);
    expect(user(page)).toBeUndefined();
    expect(page.session.getSessionManager().getStatus()).toBe("unauthenticated");
  });

  it("no word of it: no renewal begins, and the account goes", async () => {
    const page = await anna();
    put({}, false);
    const before = server.to("/token/refresh/");
    expect(await page.session.onAuthRefresh()).toBeNull();
    expect(user(page)).toBeUndefined();
    expect(server.to("/token/refresh/")).toBe(before);
  });

  it("begun: 30 s for its page, then finished here", async () => {
    const page = await anna();
    const before = server.sent.length;
    put({ begun: true });
    await pass(29_900);
    expect(server.sent).toHaveLength(before);
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
    await pass(200);
    expect(server.live.size).toBe(0);
    expect(note()).toBeNull();
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it("begun and settled by its page: nothing is sent here", async () => {
    const page = await anna();
    const before = server.sent.length;
    put({ begun: true });
    await pass(5_000);
    localStorage.removeItem(KEY);
    window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: null }));
    await pass(60_000);
    expect(server.sent).toHaveLength(before);
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it.each(["at a start", "on an open page"])("not begun, %s: finished at once, without an `id`", async (when) => {
    const open = await anna();
    put({}, when !== "at a start");
    const page = when === "at a start" ? await reload() : open;
    await pass(10);
    expect(server.live.size).toBe(0);
    expect(user(page)).toBeUndefined();
    expect(note()).toBeNull();
  });

  it("begun, at a start: nobody in any frame, 30 s, then finished", async () => {
    await anna();
    put({ begun: true });
    const page = open();
    const shown = shownBy(page);
    await page.session.restore();
    await pass(29_900);
    expect(server.to("/logout/")).toBe(0);
    await pass(200);
    expect(server.live.size).toBe(0);
    expect(shown).toEqual([]);
  });

  it("written while a page looks for its session: nobody in any frame", async () => {
    server.begin(ANNA);
    let give!: () => void;
    server.faults["/token/refresh/"] = () =>
      new Promise((resolve) => (give = () => resolve(json(server.pair("s_1")))));
    const page = open();
    const shown = shownBy(page);
    const start = page.session.restore();
    await pass(1);
    put({});
    give();
    await start;
    await pass(1);
    expect(shown).toEqual([]);
    expect(page.session.getSessionManager().getStatus()).toBe("unauthenticated");
  });

  it("a renewal of it is out: finished once that has settled", async () => {
    await anna();
    localStorage.setItem(`${KEY}.renewals.other`, String(Date.now()));
    put({ begun: true });
    await reload();
    await pass(119_000);
    expect(server.to("/logout/")).toBe(0);
    expect(note()).not.toBeNull();
    await pass(2_000);
    expect(server.to("/logout/")).toBe(1);
    expect(note()).toBeNull();
  });

  it.each(["at a start", "on an open page"])("refused, %s: said, nothing repeated, closed by the person", async (when) => {
    const opened = await anna();
    put({ refused: true });
    const page = when === "at a start" ? await reload() : opened;
    window.dispatchEvent(new Event("online"));
    await page.session.retrySignOut?.();
    await pass(200_000);
    expect(server.to("/logout/")).toBe(0);
    expect(user(page)).toBeUndefined();
    expect(page.session.getState().signOut).toEqual({ reason: "refused" });
    page.session.dismissSignOut?.();
    expect(note()).toBeNull();
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it("refused, and another session begun since: signed in", async () => {
    await anna();
    put({ refused: true });
    await pass(60_000);
    server.begin(BORIS);
    expect(user(await reload())).toBe("u_boris");
    expect(note()).toBeNull();
  });

  it("the account stored here is older than the session: that one is ended, and nobody is shown", async () => {
    await anna();
    server.begin(BORIS);
    put({ account: "u_boris" });
    const page = open();
    const shown = shownBy(page);
    await page.session.restore();
    await pass(1);
    expect(server.live.has("s_2")).toBe(false);
    expect(shown).toEqual([]);
  });

  it("another `sid` of the same account: void", async () => {
    server.compares = true;
    const page = await anna();
    page.session.adopt({ status: "LOGGED_IN", user: { ...ANNA, session_id: "s_1" }, tokens: server.pair("s_1") });
    put({ sid: "s_0" });
    await pass(60_000);
    expect(user(page)).toBe("u_anna");
    expect(server.to("/logout/")).toBe(0);
  });

  it("its own fields stay through a rewrite, and hosts may agree on another key", async () => {
    await anna();
    put({ mark: "m-1" });
    server.faults["/me/"] = cut;
    await reload();
    expect(note()).toMatchObject({ mark: "m-1" });
    localStorage.clear();
    const page = open(true, { signOutKey: "app.sign-out" });
    page.session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.begin(ANNA) });
    server.faults["/logout/"] = cut;
    await page.session.logout();
    expect(note()).toBeNull();
    expect(localStorage.getItem("app.sign-out")).not.toBeNull();
  });
});

it.each([400, 403, 404, 409, 422])("a sign-out answered %i: refused for good, not repeated", async (status) => {
  const page = await anna();
  server.faults["/logout/"] = () => refusal(status);
  expect(await page.session.logout()).toEqual({ confirmed: false, reason: "refused" });
  expect(note()).toMatchObject({ refused: true });
  expect(note()).not.toHaveProperty("begun");
  window.dispatchEvent(new Event("online"));
  await pass(200_000);
  expect(server.to("/logout/")).toBe(1);
  expect(page.session.getState()).toMatchObject({ user: null, signOut: { reason: "refused" } });
});

it("bearer mode, a second press with nothing left to name the session: its 200 confirms nothing", async () => {
  const first = await anna(false);
  server.faults["/logout/"] = cut;
  await first.session.logout();
  server.faults = { "/me/": cut };
  const page = await reload(false);
  expect(await page.session.logout()).toEqual({ confirmed: false, reason: "no_answer" });
  expect(note()).not.toBeNull();
});

describe("the person decides whose session it is", () => {
  async function asked(): Promise<AuthRuntime> {
    server.date = false;
    await unheard(true, false);
    const page = await reload();
    expect(page.session.getState().signOut).toEqual({ reason: "unknown" });
    mount(<AuthPanel />, { ready: page });
    await act(() => pass(50));
    return page;
  }

  it("Finish signing out: the session that is here is ended", async () => {
    const page = await asked();
    const before = server.to("/logout/");
    fireEvent.click(screen.getByRole("button", { name: "Finish signing out" }));
    await act(() => pass(50));
    expect(server.to("/logout/")).toBe(before + 1);
    expect(server.live.size).toBe(0);
    expect(note()).toBeNull();
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it("Stay in the account: nothing is ended, and it is shown", async () => {
    const page = await asked();
    const before = server.to("/logout/");
    fireEvent.click(screen.getByRole("button", { name: "Stay in the account" }));
    await act(() => pass(50));
    expect(user(page)).toBe("u_anna");
    expect(server.to("/logout/")).toBe(before);
    expect(note()).toBeNull();
  });

  it("until then nothing goes by itself", async () => {
    const page = await asked();
    const before = server.to("/logout/");
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("pageshow"));
    await act(() => pass(600_000));
    await page.session.retrySignOut?.();
    expect(server.to("/logout/")).toBe(before);
    expect(page.session.getState().signOut).toEqual({ reason: "unknown" });
    expect(note()).not.toBeNull();
  });
});

describe.each<[string, Partial<CreateAuthRuntimeOptions>]>([
  ["no readable hint cookie", {}],
  ["the probe off", { bootstrapProbe: "off" }],
])("a session is there by the word of the person or of `me/`: %s", (_name, options) => {
  async function next(cookieMode = true): Promise<AuthRuntime> {
    document.cookie = "stapel_auth_hint=; path=/; max-age=0";
    const page = open(cookieMode, options);
    await page.session.restore();
    await pass(1);
    return page;
  }

  it.each([true, false])("begun since: signed in (cookie mode: %s)", async (mode) => {
    await unheard(mode);
    server.begin(BORIS);
    expect(user(await next(mode))).toBe("u_boris");
    expect(note()).toBeNull();
  });

  it("Stay in the account: shown", async () => {
    server.date = false;
    await unheard(true, false);
    const page = await next();
    expect(page.session.getState().signOut).toEqual({ reason: "unknown" });
    await page.session.staySignedIn?.();
    expect(user(page)).toBe("u_anna");
  });

  it("Stay in the account, no answer: asked again by `restore()`", async () => {
    server.date = false;
    await unheard(true, false);
    const page = await next();
    server.faults = { "/token/refresh/": cut };
    await page.session.staySignedIn?.();
    expect(page.session.getState().startProblem).toEqual({ reason: "no_answer" });
    expect(page.session.getAccount?.()).toBe("unknown");
    server.faults = {};
    await page.session.restore();
    expect(user(page)).toBe("u_anna");
    expect(page.session.getState().startProblem).toBeUndefined();
  });

  it("a note about another account: the stored one is kept without an answer, and shown with it", async () => {
    await anna();
    localStorage.setItem(KEY, JSON.stringify({ id: "n", account: "u_boris", at: Date.now() - 1_000 }));
    server.faults = { "/me/": cut };
    expect(user(await next())).toBeUndefined();
    expect(storage.kept.get("stapel-auth:session")).toMatchObject({ user: { id: "u_anna" } });
    server.faults = {};
    expect(user(await next())).toBe("u_anna");
    expect(note()).toBeNull();
    expect(user(await next())).toBe("u_anna");
  });
});

it("the account stored here goes once the server has said that the cookies are not of it", async () => {
  await anna();
  server.begin(BORIS);
  localStorage.setItem(KEY, JSON.stringify({ id: "n", account: "u_boris", at: Date.now() + 1_000 }));
  await reload();
  expect(server.live.has("s_2")).toBe(false);
  expect(note()).toBeNull();
  expect(storage.kept.size).toBe(0);
});

describe("bearer mode, a repeat that is not answered", () => {
  async function hanging(): Promise<{ page: AuthRuntime; answer: (response: Response) => Promise<unknown> }> {
    const page = await unheard(false);
    let give: (response: Response) => void = () => undefined;
    server.faults["/logout/"] = () => new Promise((resolve) => (give = resolve));
    void page.session.retrySignOut?.();
    await pass(14_000);
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer", retrying: true });
    await pass(1_001);
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
    server.faults = {};
    return { page, answer: (response) => (give(response), pass(1)) };
  }

  it("ends after 15 s, and can be made again", async () => {
    const { page } = await hanging();
    await page.session.retrySignOut?.();
    expect(note()).toBeNull();
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it("a late 200 confirms it", async () => {
    const { page, answer } = await hanging();
    await answer(json({}));
    expect(note()).toBeNull();
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it("a late refusal changes nothing", async () => {
    const { page, answer } = await hanging();
    await answer(refusal(403));
    expect(note()).toEqual(unconfirmed);
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
  });

  it("a late 200 leaves whoever has signed in", async () => {
    const { page, answer } = await hanging();
    page.session.adopt({ status: "LOGGED_IN", user: BORIS, tokens: server.begin(BORIS) });
    await answer(json({}));
    expect(user(page)).toBe("u_boris");
    expect(page.session.getAccessToken()).not.toBeNull();
  });
});

describe("the server's clock at the press", () => {
  it("is not that of a cached `capabilities/`: a page found by its cookies is ended after a reload", async () => {
    await anna();
    const answer = server.fetch;
    const page = open(true, {
      storage: deviceStorage(),
      fetch: async (...args) => {
        const given = await answer(...args);
        if (String(args[0]).includes("/capabilities/")) given.headers.set("date", new Date(NOW).toUTCString());
        return given;
      },
    });
    await page.session.restore();
    await page.api.capabilities();
    expect(user(page)).toBe("u_anna");
    server.faults["/logout/"] = cut;
    await page.session.logout();
    // `me/` was answered in this second.
    expect(note()).toMatchObject({ at: Date.now() + 1_000 });
    expect(note()).not.toHaveProperty("device");
    server.faults = {};
    expect(user(await reload())).toBeUndefined();
    expect(server.live.size).toBe(0);
  });

  it("is that of `me/` where a cache sends its own `Date` and an `Age` with `capabilities/`", async () => {
    await anna();
    const page = open(true, {
      storage: deviceStorage(),
      fetch: async (...args) => {
        const given = await server.fetch(...args);
        if (String(args[0]).includes("/capabilities/")) given.headers.set("age", "200");
        return given;
      },
    });
    await page.session.restore();
    await page.api.capabilities();
    await page.api.me();
    await pass(5_000);
    server.faults["/logout/"] = cut;
    await page.session.logout();
    expect(note()).toMatchObject({ at: Date.now() });
    server.faults = {};
    // Back from a provider with the same account.
    await pass(60_000);
    server.begin(ANNA);
    expect(user(await reload())).toBe("u_anna");
    // The one of the press and the later one.
    expect(server.live.size).toBe(2);
  });

  const KEPT = "stapel-auth:session";
  const seen = (): unknown => (storage.kept.get(KEPT) as { seen?: number } | undefined)?.seen;
  /** Boris signs in through the page, `ms` after a full second. */
  async function signIn(ms = 0): Promise<AuthRuntime> {
    await pass(ms);
    const page = open();
    page.session.adopt((await page.api.otpVerify("email", "boris@app.example", "123456")) as AuthResponse);
    return page;
  }
  /** The next page: only `capabilities/` is answered on it. */
  async function restored(date?: number): Promise<AuthRuntime> {
    const page = open(true, {
      fetch: async (...args) => {
        const given = await server.fetch(...args);
        if (date !== undefined && String(args[0]).includes("/capabilities/"))
          given.headers.set("date", new Date(date).toUTCString());
        return given;
      },
    });
    await page.session.restore();
    await page.api.capabilities();
    expect(user(page)).toBe("u_boris");
    return page;
  }
  async function pressedOffline(page: AuthRuntime): Promise<void> {
    server.faults = { "/logout/": cut, "/me/": cut };
    await page.session.logout();
    server.faults = {};
  }

  it.each([0, 700])("a restored page, pressed offline: finished once online, nobody is asked (%i ms)", async (ms) => {
    await signIn(ms);
    await pass(3_600_000);
    const page = await restored();
    await pressedOffline(page);
    expect(note()).not.toHaveProperty("device");
    window.dispatchEvent(new Event("online"));
    await pass(1);
    expect(page.session.getState().signOut).toBeUndefined();
    expect(note()).toBeNull();
    expect(server.live.size).toBe(0);
  });

  /** The next page asks the person, and has sent nothing. */
  async function asks(): Promise<void> {
    expect(note()).toHaveProperty("device", true);
    const sessions = server.live.size;
    const page = await reload();
    expect(user(page)).toBeUndefined();
    expect(page.session.getState().signOut?.reason).toBe("unknown");
    expect(server.live.size).toBe(sessions);
  }

  it("a restored page and a `capabilities/` older than the sign-in: asked", async () => {
    await pass(240_000);
    await signIn();
    await pass(60_000);
    await pressedOffline(await restored(NOW));
    await asks();
  });

  it.each(["before the page", "with the page open"])("the device slept for hours %s: nobody is asked", async (when) => {
    // `performance` stands still meanwhile, the clocks do not.
    const sleep = (): unknown => vi.setSystemTime(Date.now() + 5 * 3_600_000);
    server.skew = -7_200_000;
    await signIn(700);
    await pass(60_000);
    if (when === "before the page") sleep();
    const page = await restored();
    if (when === "with the page open") sleep();
    await pressedOffline(page);
    expect(note()).not.toHaveProperty("device");
    window.dispatchEvent(new Event("online"));
    await pass(1);
    expect(page.session.getState().signOut).toBeUndefined();
    expect(note()).toBeNull();
    expect(server.live.size).toBe(0);
  });

  it.each([
    ["fresh", false],
    ["cached", true],
    ["none", true],
  ])("the same account signed in outside the library, `capabilities/` %s: never shown again unasked", async (how, asked) => {
    await signIn();
    await pass(3_600_000);
    server.live.clear();
    server.begin(BORIS);
    await pass(5_000);
    const page = how === "none" ? open() : await restored(how === "cached" ? NOW + 3_000_000 : undefined);
    if (how === "none") await page.session.restore();
    await pressedOffline(page);
    if (asked) return asks();
    expect(user(await reload())).toBeUndefined();
    expect(server.live.size).toBe(0);
  });

  it.each([-3_600_000, 3_600_000])("the device's clock was set by %i ms since: asked", async (by) => {
    await signIn();
    await pass(60_000);
    vi.setSystemTime(Date.now() + by);
    server.skew = -by;
    await pressedOffline(await restored());
    await asks();
  });

  it.each([false, true])("within the second of the sign-in: ended (a page restored between: %s)", async (between) => {
    const page = await signIn(400);
    await pass(200);
    await pressedOffline(between ? await restored() : page);
    expect(user(await reload())).toBeUndefined();
    expect(server.live.size).toBe(0);
  });

  it("another tab signs in again with the same account: a press in either ends that session", async () => {
    await signIn();
    await pass(60_000);
    const one = await restored();
    await pass(60_000);
    server.live.clear();
    await signIn();
    expect(seen()).toBe(NOW + 121_000);
    await pass(5_000);
    await pressedOffline(one);
    expect(user(await reload())).toBeUndefined();
    expect(server.live.size).toBe(0);
  });

  it("a session begun after the press is another one", async () => {
    await signIn();
    await pass(60_000);
    await pressedOffline(await restored());
    await pass(2_000);
    server.begin(BORIS);
    expect(user(await reload())).toBe("u_boris");
    expect(server.live.size).toBe(2);
  });

  it("a user stored by an earlier version: asked, until `me/` or a renewal is answered", async () => {
    await signIn();
    const forget = (): unknown => storage.kept.set(KEPT, { user: BORIS, tokens: null });
    forget();
    await pressedOffline(await restored());
    expect(note()).toHaveProperty("device", true);
    expect((await reload()).session.getState().signOut?.reason).toBe("unknown");

    localStorage.clear();
    forget();
    await (await restored()).api.me();
    await pass(1);
    expect(seen()).toBe(NOW + 1_000);
    await pass(60_000);
    // The next page has it from the storage.
    const kept = storage.kept.get(KEPT);
    await pressedOffline(await restored());
    expect(note()).toMatchObject({ at: NOW + 60_000 });
    expect(note()).not.toHaveProperty("device");
    localStorage.clear();
    storage.kept.set(KEPT, kept);
    await pressedOffline(await restored(NOW - 60_000));
    await asks();

    localStorage.clear();
    forget();
    const renewing = await restored();
    await renewing.session.getSessionManager().refresh();
    expect(seen()).toBe(NOW + 61_000);
  });

  it.each<[string, (page: AuthRuntime) => unknown]>([
    ["adopt()", (page) => page.session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.begin(ANNA) })],
    [
      "a sign-out and markAuthenticated()",
      async (page) => {
        server.faults["/logout/"] = cut;
        await page.session.logout();
        server.begin(ANNA);
        page.session.getSessionManager().markAuthenticated();
      },
    ],
  ])("is not kept for the next session, one of the host's own request: %s", async (_name, next) => {
    await signIn();
    await pass(60_000);
    // Nothing tells the server's clock on this page.
    server.date = false;
    const page = open();
    await page.session.restore();
    await next(page);
    server.faults["/logout/"] = cut;
    await page.session.logout();
    expect(note()).toHaveProperty("device", true);
  });

  it("a session the host marked itself: an answer of this page is enough", async () => {
    server.begin(ANNA);
    const page = open();
    await page.api.me();
    page.session.getSessionManager().markAuthenticated();
    await pressedOffline(page);
    expect(note()).toMatchObject({ account: null, at: NOW });
    expect(note()).not.toHaveProperty("device");
  });

  it("only grows: an answer of a slower server does not set the stored one back", async () => {
    await signIn();
    const page = await restored();
    storage.kept.set(KEPT, { user: BORIS, tokens: null, seen: NOW + 9_000, seenAt: NOW });
    await page.api.me();
    await pass(1);
    expect(storage.kept.get(KEPT)).toMatchObject({ seen: NOW + 9_000, seenAt: NOW });
  });

  it("`me/` about another account, or after the sign-out, stores nothing", async () => {
    await signIn();
    storage.kept.set(KEPT, { user: ANNA, tokens: null });
    const page = open();
    await page.session.restore();
    await page.api.me();
    await pass(1);
    expect(storage.kept.get(KEPT)).toEqual({ user: ANNA, tokens: null });
  });
});

describe("a poll of a QR sign-in", () => {
  it.each<[string, Answer]>([
    ["pending", () => json({ status: "pending" })],
    ["not answered yet", () => new Promise(() => undefined)],
    ["cut", cut],
  ])("%s: no sign-in has begun, and the sign-out goes on", async (_name, answer) => {
    const page = await unheard();
    server.faults["/qr/key/status/"] = answer;
    page.api.qrStatus("key").catch(() => undefined);
    await pass(1);
    expect(note()).not.toHaveProperty("signIn");
    await page.session.retrySignOut?.();
    expect(note()).toBeNull();
    expect(server.live.size).toBe(0);
  });

  it("answered with a session: a sign-in like any other", async () => {
    const page = await unheard();
    server.faults["/qr/key/status/"] = () => json({ status: "fulfilled", tokens: server.begin(BORIS) });
    await page.api.qrStatus("key");
    expect(note()).toHaveProperty("signIn");
  });
});

it("a start without an answer: the button says that it asks, and its focus goes to the form", async () => {
  server.begin(ANNA);
  server.faults["/token/refresh/"] = cut;
  // No field that takes the focus by itself.
  server.faults["/capabilities/"] = () => json(capabilitiesDoc({ email: false, sso: true, passkey: false }));
  const page = await reload();
  mount(<AuthPanel />, { ready: page });
  await act(() => pass(50));
  const again = screen.getByRole("button", { name: /Try again/ });
  let give: (response: Response) => void = () => undefined;
  server.faults["/token/refresh/"] = () => new Promise((resolve) => (give = resolve));
  again.focus();
  fireEvent.click(again);
  await act(() => pass(50));
  expect(again.getAttribute("aria-busy")).toBe("true");
  give(refusal(401));
  await act(() => pass(50));
  expect(screen.queryByTestId("auth-start-unanswered")).toBeNull();
  expect(document.activeElement).not.toBe(document.body);
  expect(screen.getByTestId("auth-panel").contains(document.activeElement)).toBe(true);
});

/** What the other tabs are told of the note, `null`: it was removed. */
const told = (newValue: string | null = localStorage.getItem(KEY)): boolean =>
  window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue }));
const signIn = (page: AuthRuntime): void =>
  page.session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.begin(ANNA) });

describe("the session named at the press, after another sign-in with the same account", () => {
  /** Signed in here, then in another tab. */
  async function inTwoTabs(): Promise<AuthRuntime> {
    const page = await anna();
    server.live.clear();
    signIn(open());
    await pass(60_000);
    return page;
  }
  /** Found by its cookies; a link then opens the page again with those of a newer session. */
  async function inOneTab(): Promise<AuthRuntime> {
    server.begin(ANNA);
    await reload();
    await pass(3_600_000);
    server.live.clear();
    server.begin(ANNA);
    return reload();
  }

  describe.each([true, false])("the server names it: %s", (compares) => {
    beforeEach(() => void (server.compares = compares));

    it.each([
      ["two tabs", inTwoTabs],
      ["one tab", inOneTab],
    ])("%s: `me/` answered since: the one that is there is ended", async (_name, start) => {
      const page = await start();
      await page.api.me();
      expect(await page.session.logout()).toEqual({ confirmed: true });
      expect(server.bodies).toEqual([compares ? { session_id: "s_2" } : undefined]);
      expect(server.live.size).toBe(0);
      expect(user(await reload())).toBeUndefined();
    });

    it.each([
      ["two tabs", inTwoTabs],
      ["one tab", inOneTab],
    ])("%s, not heard at first: ended once the network is back", async (_name, start) => {
      const page = await start();
      await page.api.me();
      server.faults = { "/logout/": cut, "/me/": cut };
      await page.session.logout();
      expect(note()?.["sid"]).toBe(compares ? "s_2" : undefined);
      server.faults = {};
      await pass(60_000);
      window.dispatchEvent(new Event("online"));
      await pass(10);
      expect(server.live.size).toBe(0);
      expect(note()).toBeNull();
      expect(user(await reload())).toBeUndefined();
    });

    it("one tab, nothing answered since: no old id is named", async () => {
      const page = await inOneTab();
      expect(await page.session.logout()).toEqual({ confirmed: true });
      expect(server.bodies).toEqual([undefined]);
      expect(server.live.size).toBe(0);
    });
  });

  it("a renewal says which one is there", async () => {
    server.compares = true;
    const page = await inTwoTabs();
    await page.session.onAuthRefresh();
    expect(await page.session.logout()).toEqual({ confirmed: true });
    expect(server.bodies).toEqual([{ session_id: "s_2" }]);
  });

  it("after a sign-out the ended one is named no more", async () => {
    server.compares = true;
    const page = await anna();
    await page.session.logout();
    server.begin(ANNA);
    page.session.getSessionManager().markAuthenticated();
    expect(await page.session.logout()).toEqual({ confirmed: true });
    expect(server.bodies).toEqual([{ session_id: "s_1" }, undefined]);
    expect(server.live.size).toBe(0);
  });

  it("a late answer of `me/` about the session before names nothing", async () => {
    server.compares = true;
    const page = await anna();
    let give!: (answer: Response) => void;
    server.faults["/me/"] = () => new Promise((resolve) => (give = resolve));
    const asked = page.api.me();
    await pass(1);
    server.faults = {};
    signIn(page);
    give(json({ ...ANNA, session_id: "s_1" }));
    await asked;
    await page.session.logout();
    expect(server.bodies).toEqual([{ session_id: "s_2" }]);
  });

  it("a page that knows only the stored user follows a note about the newer session", async () => {
    server.compares = true;
    const page = await inOneTab();
    localStorage.setItem(KEY, JSON.stringify({ id: "n1", account: "u_anna", at: server.now(), sid: "s_2", begun: true }));
    told();
    await pass(1);
    expect(user(page)).toBeUndefined();
  });

  describe("no `me/` since, so the old one is named and the server refuses", () => {
    beforeEach(() => void (server.compares = true));

    it("the person is asked, here, over a reload and in the other tab", async () => {
      const page = await anna();
      // The server's clock is known: it does not tell whose session is there.
      await page.api.me();
      server.live.clear();
      const other = open();
      signIn(other);
      const before = Date.now();
      expect(await page.session.logout()).toEqual({ confirmed: false, reason: "unknown" });
      expect(server.bodies).toEqual([{ session_id: "s_1" }]);
      expect(page.session.getState()).toMatchObject({ user: null, signOut: { reason: "unknown" } });
      expect(note()).toEqual({ id: expect.any(String) as string, account: "u_anna", at: before, device: true });
      told();
      await pass(1);
      expect(other.session.getState()).toMatchObject({ user: null, signOut: { reason: "unknown" } });
      const next = await reload();
      expect(next.session.getState()).toMatchObject({ user: null, signOut: { reason: "unknown" } });
      expect(server.to("/logout/")).toBe(1);
      expect(server.live.size).toBe(1);
    });

    it("Finish signing out: the session that is there is ended", async () => {
      const page = await inTwoTabs();
      await page.session.logout();
      await page.session.finishSignOut?.();
      expect(server.bodies.at(-1)).toEqual({ session_id: "s_2" });
      expect(server.live.size).toBe(0);
      expect(note()).toBeNull();
      expect(page.session.getState().signOut).toBeUndefined();
    });

    it("Stay in the account: nothing is ended", async () => {
      const page = await inTwoTabs();
      await page.session.logout();
      await page.session.staySignedIn?.();
      expect(user(page)).toBe("u_anna");
      expect(server.live.size).toBe(1);
      expect(note()).toBeNull();
    });

    it("no answer as to whose it is: asked all the same", async () => {
      const page = await inTwoTabs();
      server.faults["/me/"] = cut;
      expect(await page.session.logout()).toEqual({ confirmed: false, reason: "unknown" });
    });

    it("another person's: nobody is asked, and it stays", async () => {
      const page = await anna();
      server.begin(BORIS);
      expect(await page.session.logout()).toEqual({ confirmed: false, reason: "no_answer" });
      expect(page.session.getState().signOut).toBeUndefined();
      expect(note()).toBeNull();
      expect(server.live.has("s_2")).toBe(true);
      expect(user(await reload())).toBe("u_boris");
    });

    it("`me/` has named another person: a press does not end their session", async () => {
      const page = await anna();
      server.begin(BORIS);
      await page.api.me();
      await page.session.logout();
      expect(server.live.has("s_2")).toBe(true);
    });

    it("a renewal out at the press: what it brings is not ended unasked", async () => {
      const page = await inTwoTabs();
      let give!: () => void;
      const pair = server.pair("s_2");
      server.faults["/token/refresh/"] = () => new Promise((resolve) => (give = () => resolve(json(pair))));
      void page.session.onAuthRefresh();
      await pass(1);
      expect(await page.session.logout()).toEqual({ confirmed: false, reason: "unknown" });
      give();
      await pass(10_000);
      expect(server.to("/logout/")).toBe(1);
      expect(server.live.size).toBe(1);
      expect(page.session.getState().signOut).toEqual({ reason: "unknown" });
    });

    it("somebody signs in before it is known whose it is: nothing is asked", async () => {
      const page = await inTwoTabs();
      let give!: (answer: Response) => void;
      server.faults["/me/"] = () => new Promise((resolve) => (give = resolve));
      const result = page.session.logout();
      await pass(1);
      signIn(page);
      give(json({ ...ANNA, session_id: "s_2" }));
      await result;
      expect(user(page)).toBe("u_anna");
      expect(note()).toBeNull();
    });
  });
});

describe("bearer mode, a tab with the pair and one without", () => {
  const apart = async (): Promise<{ page: AuthRuntime; other: AuthRuntime }> => {
    const page = await anna(false);
    server.cookie = null;
    server.faults["/logout/"] = cut;
    await page.session.logout();
    server.faults = {};
    return { page, other: await reload(false) };
  };

  it("the one without says `incomplete` to itself only, and the pair ends the session", async () => {
    const { page, other } = await apart();
    expect(other.session.getState().signOut).toEqual({ reason: "incomplete" });
    expect(note()).not.toHaveProperty("incomplete");
    expect(server.live.size).toBe(1);
    await page.session.retrySignOut?.();
    expect(server.live.size).toBe(0);
    expect(note()).toBeNull();
  });

  it("read and closed there, it is over", async () => {
    const { other } = await apart();
    other.session.dismissSignOut?.();
    expect(other.session.getState().signOut).toBeUndefined();
    expect(note()).toBeNull();
  });

  it("`incomplete` of another application is not the last word here", async () => {
    const page = await anna(false);
    server.faults["/logout/"] = cut;
    await page.session.logout();
    server.faults = {};
    localStorage.setItem(KEY, JSON.stringify({ ...note(), incomplete: true }));
    told();
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
    await page.session.retrySignOut?.();
    expect(server.live.size).toBe(0);
    expect(note()).toBeNull();
  });
});

describe("bearer mode, tokens that name no session: the page starts again once its note is cleared", () => {
  it("the same account has signed in in another tab: that session is taken up, and not ended", async () => {
    server.mute = true;
    const page = await unheard(false);
    localStorage.clear();
    open(false).session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.begin(ANNA) });
    const sent = server.to("/logout/");
    await page.session.restore();
    await pass(1_000);
    expect(server.to("/logout/")).toBe(sent);
    expect(server.live.size).toBe(2);
    expect(page.session.getState()).toMatchObject({ status: "authenticated", user: { id: "u_anna" } });
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it("its own pair is still stored: the sign-out is finished", async () => {
    server.mute = true;
    storage.del = () => Promise.resolve();
    const page = await unheard(false);
    localStorage.clear();
    await page.session.restore();
    await pass(1_000);
    expect(server.live.size).toBe(0);
    expect(user(page)).toBeUndefined();
    expect(page.session.getState().signOut).toBeUndefined();
  });
});

describe("bearer mode, the note cleared and another pair stored: the page starts again", () => {
  /** What a renewal of `pair` in another tab has stored. */
  const renewed = (pair: AuthTokens): AuthTokens => ({ access: `${pair.access}2`, refresh: `${pair.refresh}2` });

  it("a pair of the session signed out of, renewed by another tab: that session is ended", async () => {
    const page = await unheard(false);
    localStorage.clear();
    open(false).session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: renewed(server.pair("s_1")) });
    await page.session.restore();
    await pass(1_000);
    expect(server.live.size).toBe(0);
    expect(user(page)).toBeUndefined();
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it.each([
    ["the same account", ANNA],
    ["another account", BORIS],
  ])("a pair of a new session of %s: it is taken up, and not ended", async (_name, person) => {
    const page = await unheard(false);
    localStorage.clear();
    const pair = server.begin(person);
    open(false).session.adopt({ status: "LOGGED_IN", user: person, tokens: pair });
    const sent = server.to("/logout/");
    await page.session.restore();
    await pass(1_000);
    expect(server.to("/logout/")).toBe(sent);
    expect(server.live.has("s_2")).toBe(true);
    expect(page.session.getState()).toMatchObject({ status: "authenticated", user: { id: person.id }, tokens: pair });
  });

  it("tokens that name no session: a renewed pair counts as a newer session's", async () => {
    server.mute = true;
    const page = await unheard(false);
    localStorage.clear();
    open(false).session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: renewed(server.pair("s_1")) });
    const sent = server.to("/logout/");
    await page.session.restore();
    await pass(1_000);
    expect(server.to("/logout/")).toBe(sent);
    expect(user(page)).toBe("u_anna");
  });
});

describe("a note written and removed before the other tab looks", () => {
  const passing = (fields: object = {}): void => {
    told(JSON.stringify({ id: "n1", account: "u_anna", at: server.now(), begun: true, ...fields }));
    told(null);
  };

  it("that tab is signed out too, and sends nothing", async () => {
    const page = await anna();
    const before = server.sent.length;
    passing();
    await pass(1);
    expect(page.session.getState()).toMatchObject({ user: null, tokens: null });
    expect(page.session.getState().signOut).toBeUndefined();
    expect(page.session.getSessionManager().getStatus()).toBe("unauthenticated");
    expect(server.sent).toHaveLength(before);
  });

  it("of another person, or another session: it stays", async () => {
    const page = await anna();
    passing({ account: "u_boris" });
    passing({ sid: "s_0" });
    await pass(1);
    expect(user(page)).toBe("u_anna");
  });

  it("one that is there now goes before it", async () => {
    const page = await anna();
    server.faults["/logout/"] = cut;
    await page.session.logout();
    const mine = note();
    told(JSON.stringify({ id: "n1", account: "u_anna", at: server.now(), begun: true }));
    await pass(1);
    expect(note()).toEqual(mine);
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
  });

  it("a visitor's renewal goes on", async () => {
    const page = open();
    page.session.getSessionManager().markAnonymous();
    let give!: (answer: Response) => void;
    server.faults["/token/refresh/"] = () => new Promise((resolve) => (give = resolve));
    const asked = page.session.onAuthRefresh();
    await pass(1);
    passing();
    give(json(server.begin(ANNA)));
    expect(await asked).not.toBeNull();
  });
});

it("a server that goes on failing: beside a second Try again there is a way to the form", async () => {
  server.begin(ANNA);
  server.faults["/token/refresh/"] = () => refusal(500);
  const page = await reload();
  mount(<AuthPanel />, { ready: page });
  await act(() => pass(50));
  expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  await act(() => pass(50));
  const way = screen.getByRole("button", { name: "Sign in" });
  expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
  way.focus();
  fireEvent.click(way);
  await act(() => pass(50));
  expect(screen.queryByTestId("auth-start-unanswered")).toBeNull();
  expect(document.activeElement).toBe(screen.getByPlaceholderText("you@example.com"));
});

describe("the storage is cleared under a notice", () => {
  /** Every notice, with what is there before it. */
  async function shown(reason: string): Promise<AuthRuntime> {
    server.compares = true;
    const page = open();
    mount(<AuthPanel />, { ready: page });
    page.session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.begin(ANNA) });
    await act(() => pass(1_000));
    if (reason === "unknown") server.begin(ANNA);
    else server.faults["/logout/"] = () => {
      if (reason === "no_answer") return refusal(500);
      if (reason === "refused") return refusal(403);
      server.cookie = null;
      return refusal(503, INCOMPLETE);
    };
    await act(async () => {
      void page.session.logout();
      await pass(50);
    });
    server.faults = {};
    expect(page.session.getState().signOut).toEqual({ reason });
    expect(note()).not.toBeNull();
    localStorage.clear();
    return page;
  }
  const press = async (name: string | RegExp): Promise<void> => {
    const button = screen.getByRole("button", { name });
    button.focus();
    fireEvent.click(button);
    await act(() => pass(1_000));
  };

  it.each([
    ["no_answer", /Try again/, undefined, 0],
    ["refused", "Got it", undefined, 1],
    ["incomplete", "Got it", undefined, 1],
    ["unknown", /Finish signing out/, undefined, 1],
    ["unknown", /Stay in the account/, "u_anna", 2],
  ])("%s, %s: acts", async (reason, name, who, live) => {
    const page = await shown(reason);
    await press(name);
    expect(page.session.getState().signOut).toBeUndefined();
    expect(user(page)).toBe(who);
    expect(server.live.size).toBe(live);
    expect(note()).toBeNull();
  });

  it("a sign-in on its way here: what is repeated meanwhile ends nothing", async () => {
    const page = await shown("no_answer");
    const before = server.to("/logout/");
    page.session.signInStarts?.();
    await act(async () => page.session.retrySignOut?.());
    expect(server.to("/logout/")).toBe(before);
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
  });

  it.each([false, true])("the answer of another tab still takes the notice away (found gone before: %s)", async (found) => {
    const page = await shown("no_answer");
    // Looks at the note, and takes back what it says of a sign-in.
    if (found) page.session.signInStarts?.()();
    await act(async () => void told(null));
    expect(page.session.getState().signOut).toBeUndefined();
  });

  it("signed out once more: that ends the session, and the notice goes", async () => {
    const page = await shown("no_answer");
    await act(async () => void (await page.session.logout()));
    expect(page.session.getState().signOut).toBeUndefined();
    expect(server.live.size).toBe(0);
  });

  it("found gone at a press that got no answer, then a look at the page: the notice stays", async () => {
    const page = await shown("no_answer");
    server.faults["/me/"] = cut;
    await press(/Try again/);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
  });

  it("bearer mode: the pair goes on naming the session", async () => {
    const page = open(false, { onTeardown: () => localStorage.clear() });
    page.session.adopt({ status: "LOGGED_IN", user: ANNA, tokens: server.begin(ANNA) });
    server.faults["/logout/"] = cut;
    expect(await page.session.logout()).toEqual({ confirmed: false, reason: "no_answer" });
    expect(page.session.getState().signOut).toEqual({ reason: "no_answer" });
    server.faults = {};
    await page.session.retrySignOut?.();
    expect(page.session.getState().signOut).toBeUndefined();
    expect(server.live.size).toBe(0);
  });
});

describe("the focus of a notice that goes", () => {
  it.each([
    [500, /Try again/],
    [403, "Got it"],
  ])("answered %i, %s: to the form", async (status, name) => {
    const page = await anna();
    server.faults["/logout/"] = () => refusal(status);
    await page.session.logout();
    mount(<AuthPanel />, { ready: page });
    await act(() => pass(50));
    server.faults = {};
    const button = screen.getByRole("button", { name });
    button.focus();
    fireEvent.click(button);
    await act(() => pass(50));
    expect(page.session.getState().signOut).toBeUndefined();
    expect(document.activeElement).toBe(screen.getByPlaceholderText("you@example.com"));
  });
});

it.each([true, false])("no answer at 15 s, the form in use: %s; it stays only then", async (used) => {
  server.begin(ANNA);
  server.faults["/token/refresh/"] = () => new Promise(() => undefined);
  const page = open();
  mount(<AuthPanel />, { ready: page });
  await act(() => pass(1_000));
  const field = screen.getByPlaceholderText("you@example.com");
  if (used) fireEvent.input(field, { target: { value: "b@app.example" } });
  await act(() => pass(20_000));
  expect(page.session.getState().startProblem).toEqual({ reason: "no_answer" });
  expect(screen.queryByTestId("auth-start-unanswered") === null).toBe(used);
  expect(field.isConnected).toBe(used);
});

it("a start that cannot be asked again: the button is free, and there is a way to the form", async () => {
  server.begin(ANNA);
  server.faults["/token/refresh/"] = cut;
  const page = await reload();
  mount(<AuthPanel />, { ready: page });
  await act(() => pass(50));
  storage.get = () => Promise.reject(new Error("not readable"));
  fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  await act(() => pass(50));
  expect(screen.getByRole("button", { name: /Try again/ }).getAttribute("aria-busy")).toBe("false");
  expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
});
