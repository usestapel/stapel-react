import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import type { ReactNode } from "react";
import { AuthProvider } from "../src/headless/AuthProvider.js";
import { AccountMenu } from "../src/default/AccountMenu.js";
import { PasswordlessLogin } from "../src/headless/PasswordlessLogin.js";
import type { PasswordlessLoginBag } from "../src/headless/PasswordlessLogin.js";
import { useLogout } from "../src/model/mutations.js";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { AuthRuntime, CreateAuthRuntimeOptions } from "../src/model/runtime.js";
import { registerAuthI18n } from "../src/i18n/keys.js";
import { authResponse, capabilitiesDoc, testUser } from "./helpers.js";

/**
 * A server that reads the sign-out as stapel-auth does: the refresh token of the
 * body, else the refresh cookie, else the session of the access token.
 */

const BASE = "https://app.example/auth/api/v1";
const INCOMPLETE = "error.503.logout_incomplete";
const PAIR = { access: "acc_1", refresh: "ref_1" };

interface Sent {
  readonly path: string;
  readonly authorization: string | null;
  readonly body: unknown;
  readonly credentials: RequestCredentials | undefined;
}
type Answer = () => Response | Promise<Response>;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const refusal = (status: number, code: string): Response =>
  json({ localizable_error: code, error: code, params: {} }, status);
const signedOut: Answer = () => json({ message: "Successfully logged out" });

class FakeServer {
  readonly sent: Sent[] = [];
  readonly answers: Record<string, Answer[]> = {};
  readonly live = new Map([["ref_1", "acc_1"]]);
  /** The refresh token in the cookie jar. */
  cookie: string | null = null;

  /** The next answers of a path, in place of its usual one. */
  next(path: string, ...answers: Answer[]): void {
    this.answers[path] = [...(this.answers[path] ?? []), ...answers];
  }
  to(path: string): Sent[] {
    return this.sent.filter((request) => request.path === path);
  }

  readonly fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(String(input)).pathname.replace("/auth/api/v1", "");
    const request: Sent = {
      path,
      authorization: new Headers(init.headers).get("authorization"),
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      credentials: init.credentials,
    };
    this.sent.push(request);
    const cookie = init.credentials === "include" ? this.cookie : null;
    const answer = this.answers[path]?.shift();
    if (answer) return answer();
    switch (path) {
      case "/logout/": {
        const named =
          (request.body as { refresh_token?: string } | undefined)?.refresh_token ??
          cookie ??
          [...this.live].find(([, access]) => `Bearer ${access}` === request.authorization)?.[0];
        if (named !== undefined) this.live.delete(named);
        if (init.credentials === "include") this.cookie = null;
        return signedOut();
      }
      case "/email/verify/":
        this.live.set("ref_new", "acc_new");
        this.cookie = "ref_new";
        return json({
          ...authResponse("LOGGED_IN"),
          user: testUser({ id: "u_2" }),
          tokens: { access: "acc_new", refresh: "ref_new" },
        });
      case "/token/refresh/":
        if (init.credentials === "include") this.cookie = "ref_2";
        return json({ access: "acc_2", refresh: "ref_2" });
      case "/me/":
        // Neither a token nor cookies: nobody.
        if (!request.authorization && !cookie) return refusal(401, "error.401.unauthorized");
        return json(testUser());
      case "/capabilities/":
        return json(capabilitiesDoc({ passkey: false, sso: false }));
      default:
        return json({}, 404);
    }
  }) as typeof globalThis.fetch;
}

function memoryStorage(): PersistStorage {
  const map = new Map<string, unknown>();
  return {
    get: (key) => Promise.resolve(map.get(key)),
    set: (key, value) => Promise.resolve(void map.set(key, value)),
    del: (key) => Promise.resolve(void map.delete(key)),
  } as PersistStorage;
}

let server: FakeServer;
let storage: PersistStorage;
const stored = (): Promise<unknown> => storage.get("stapel-auth:session");

function signedIn(cookieMode: boolean, options: Partial<CreateAuthRuntimeOptions> = {}): AuthRuntime {
  const runtime = createAuthRuntime({ baseUrl: BASE, fetch: server.fetch, storage, cookieMode, ...options });
  if (cookieMode) server.cookie = "ref_1";
  runtime.session.adopt({ ...authResponse("LOGGED_IN"), tokens: PAIR });
  return runtime;
}

const hanging: Answer = () => new Promise<Response>(() => undefined);
function held(): { answer: Answer; give: (response: Response) => void } {
  let give!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => (give = resolve));
  return { answer: () => response, give };
}
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  server = new FakeServer();
  storage = memoryStorage();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const NAMED = {
  path: "/logout/",
  authorization: "Bearer acc_1",
  body: { refresh_token: "ref_1" },
  credentials: undefined,
};

const RENEWED = {
  ...NAMED,
  authorization: "Bearer acc_2",
  body: { refresh_token: "ref_2" },
  credentials: "omit",
};

function hostOf(runtime: AuthRuntime): (props: { children: ReactNode }) => ReactNode {
  const queryClient = new QueryClient();
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  return ({ children }) => (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

describe("the sign-out request, bearer mode", () => {
  it("session.logout() names the session in the header and in the body", async () => {
    const { session } = signedIn(false);
    await session.logout();
    expect(server.to("/logout/")).toEqual([NAMED]);
    expect(server.live.size).toBe(0);
    expect(session.getState()).toMatchObject({ user: null, tokens: null, status: "anonymous" });
    expect(await stored()).toBeUndefined();
  });

  it("useLogout() names the session in the header and in the body", async () => {
    const hook = renderHook(() => useLogout(), { wrapper: hostOf(signedIn(false)) }).result;
    await act(async () => hook.current.mutateAsync());
    expect(server.to("/logout/")).toEqual([NAMED]);
    expect(server.live.size).toBe(0);
  });

  it("<AccountMenu> names the session in the header and in the body", async () => {
    vi.useRealTimers();
    render(<AccountMenu />, { wrapper: hostOf(signedIn(false)) });
    fireEvent.click(screen.getByTestId("account-menu"));
    fireEvent.click(await screen.findByText("Sign out"));
    await waitFor(() => expect(server.to("/logout/")).toEqual([NAMED]));
  });

  it("the sign-in step of a signed-in browser names the session in the header and in the body", async () => {
    vi.useRealTimers();
    server.next("/email/request/", () => refusal(409, "error.409.already_signed_in"));
    let bag!: PasswordlessLoginBag;
    render(<PasswordlessLogin>{(given) => ((bag = given), null)}</PasswordlessLogin>, {
      wrapper: hostOf(signedIn(false)),
    });
    act(() => bag.requestCode("email", "a@app.example"));
    await waitFor(() => expect(bag.state.step).toBe("alreadySignedIn"));
    act(() => bag.signOut());
    await waitFor(() => expect(bag.state.step).toBe("idle"));
    expect(server.to("/logout/")).toEqual([NAMED]);
  });

  it("a pair without a refresh token is named by the header alone", async () => {
    const { session } = signedIn(false);
    session.adopt({ ...authResponse("LOGGED_IN"), tokens: { access: "acc_1", refresh: "" } });
    await session.logout();
    expect(server.to("/logout/")).toEqual([{ ...NAMED, body: undefined }]);
    expect(server.live.size).toBe(0);
  });

  it("a 401 is final: no renewal, nothing stored", async () => {
    const { session } = signedIn(false);
    server.next("/logout/", () => refusal(401, "error.401.unauthorized"));
    await session.logout();
    expect(server.sent.map((request) => request.path)).toEqual(["/logout/"]);
    expect(session.getState().tokens).toBeNull();
    expect(await stored()).toBeUndefined();
  });

  it("a renewal answered later is not stored, and its pair is ended without cookies", async () => {
    const { session } = signedIn(false);
    const renewal = held();
    server.next("/token/refresh/", renewal.answer);
    const renewed = session.onAuthRefresh();
    await session.logout();
    expect(await renewed).toBeNull();
    expect(server.to("/logout/")).toEqual([NAMED]);
    await pass(60_000);
    server.live.set("ref_2", "acc_2");
    renewal.give(json({ access: "acc_2", refresh: "ref_2" }));
    await pass(10);
    expect(server.to("/logout/").slice(1)).toEqual([RENEWED]);
    expect(server.live.size).toBe(0);
    expect(session.getState()).toMatchObject({ user: null, tokens: null });
    expect(await stored()).toBeUndefined();
  });

  it("a renewal answered after the next sign-in leaves that session alone", async () => {
    const { session, api } = signedIn(false);
    const renewal = held();
    server.next("/token/refresh/", renewal.answer);
    void session.onAuthRefresh();
    void session.logout();
    const signIn = api.otpVerify("email", "a@app.example", "1234");
    await pass(3_000);
    session.adopt((await signIn) as ReturnType<typeof authResponse>);
    server.live.set("ref_2", "acc_2");
    renewal.give(json({ access: "acc_2", refresh: "ref_2" }));
    await pass(10);
    expect(server.to("/logout/").slice(1)).toEqual([RENEWED]);
    expect([...server.live.keys()]).toEqual(["ref_new"]);
    expect(session.getState()).toMatchObject({ status: "authenticated", tokens: { access: "acc_new" } });
  });

  it.each([null, {}])("a renewal answered later with %o does not hold the next sign-in", async (body) => {
    const { session, api } = signedIn(false);
    const renewal = held();
    server.next("/token/refresh/", renewal.answer);
    void session.onAuthRefresh();
    await session.logout();
    renewal.give(json(body));
    await pass(10);
    await api.otpVerify("email", "a@app.example", "1234");
    expect(server.to("/logout/")).toEqual([NAMED]);
    expect(server.to("/email/verify/")).toHaveLength(1);
  });

  it("the next person's 401 is renewed beside an unanswered renewal", async () => {
    const { session } = signedIn(false);
    server.next("/token/refresh/", hanging);
    void session.onAuthRefresh();
    await session.logout();
    session.adopt({ ...authResponse("LOGGED_IN"), tokens: { access: "acc_new", refresh: "ref_new" } });
    expect(await session.onAuthRefresh()).toBe("acc_2");
  });

  it("a sign-out while the stored session is read ends that session", async () => {
    await storage.set("stapel-auth:session", { user: testUser(), tokens: PAIR });
    const { session } = createAuthRuntime({ baseUrl: BASE, fetch: server.fetch, storage, cookieMode: false });
    const restored = session.restore();
    await session.logout();
    await restored;
    expect(server.to("/logout/")).toEqual([NAMED]);
    expect(session.getState()).toMatchObject({ user: null, tokens: null });
    expect(await stored()).toBeUndefined();
  });
});

describe("the sign-out request, cookie mode", () => {
  it("carries the cookies and no token", async () => {
    const { session } = signedIn(true);
    await session.logout();
    expect(server.to("/logout/")).toEqual([
      { path: "/logout/", authorization: null, body: undefined, credentials: "include" },
    ]);
    expect(server.live.size).toBe(0);
  });

  it("a 401 of another request during the sign-out renews nothing", async () => {
    const reasons: string[] = [];
    const onSessionLost = vi.fn();
    const { session } = signedIn(true, { onTeardown: (reason) => void reasons.push(reason), onSessionLost });
    const logout = held();
    server.next("/logout/", logout.answer);
    const out = session.logout();
    const duringTeardown = session.onAuthRefresh();
    await pass(10);
    expect(await duringTeardown).toBeNull();
    expect(await session.onAuthRefresh()).toBeNull();
    logout.give(await signedOut());
    await out;
    expect(reasons).toEqual(["logout"]);
    expect(onSessionLost).not.toHaveBeenCalled();
    expect(server.to("/token/refresh/")).toEqual([]);
    expect(session.getState().status).toBe("anonymous");
  });

  it("is sent once more when a renewal is answered later", async () => {
    const { session } = signedIn(true);
    const renewal = held();
    server.next("/token/refresh/", renewal.answer);
    void session.onAuthRefresh();
    await session.logout();
    await pass(60_000);
    expect(server.to("/logout/")).toHaveLength(1);
    server.live.set("ref_2", "acc_2");
    server.cookie = "ref_2";
    renewal.give(json({ access: "", refresh: "" }));
    await pass(10);
    expect(server.to("/logout/")).toHaveLength(2);
    expect(server.live.size).toBe(0);
    expect(server.cookie).toBeNull();
  });

  it.each(["signed in", "signing in"])("is not sent again once somebody is %s here", async (when) => {
    const { session, api } = signedIn(true);
    const renewal = held();
    const verify = held();
    server.next("/token/refresh/", renewal.answer);
    void session.onAuthRefresh();
    await session.logout();
    await pass(3_000);
    if (when === "signing in") server.next("/email/verify/", verify.answer);
    const signIn = api
      .otpVerify("email", "a@app.example", "1234")
      .then((answer) => session.adopt(answer as ReturnType<typeof authResponse>));
    await pass(10);
    renewal.give(json({ access: "", refresh: "" }));
    await pass(10);
    verify.give(json(authResponse("LOGGED_IN")));
    await signIn;
    await pass(10);
    expect(server.to("/logout/")).toHaveLength(1);
    expect(session.getState().status).toBe("authenticated");
  });

  it("is not sent when somebody has signed in while the hooks ran", async () => {
    const { session } = signedIn(true);
    session.getSessionManager().registerLogoutHook(() => new Promise((resolve) => setTimeout(resolve, 5_000)));
    const out = session.logout();
    await pass(4_000);
    session.adopt({ ...authResponse("LOGGED_IN"), user: testUser({ id: "u_2" }) });
    await pass(1_000);
    await out;
    expect(server.to("/logout/")).toEqual([]);
    expect(await stored()).toMatchObject({ user: { id: "u_2" } });
  });

  it("is not sent when a sign-in was answered while the hooks ran and the host only marks it", async () => {
    const { session, api } = signedIn(true);
    session.getSessionManager().registerLogoutHook(() => new Promise((resolve) => setTimeout(resolve, 4_000)));
    const out = session.logout();
    void api.otpVerify("email", "a@app.example", "1234").then(() => session.getSessionManager().markAuthenticated());
    await pass(4_010);
    await out;
    expect(server.to("/logout/")).toHaveLength(0);
    expect(server.cookie).toBe("ref_new");
    expect(await session.onAuthRefresh()).not.toBeNull();
  });

  it("leaves when a sign-in sent while the hooks ran is not answered in five seconds", async () => {
    const { session, api } = signedIn(true);
    session.getSessionManager().registerLogoutHook(() => new Promise((resolve) => setTimeout(resolve, 4_000)));
    server.next("/email/verify/", hanging);
    const out = session.logout();
    void api.otpVerify("email", "a@app.example", "1234");
    await pass(8_999);
    expect(server.to("/email/verify/")).toHaveLength(1);
    expect(server.to("/logout/")).toHaveLength(0);
    await pass(10);
    await out;
    expect(server.to("/logout/")).toHaveLength(1);
  });

  it("does not wait for a call that was under way before the sign-out", async () => {
    const { session, api } = signedIn(true);
    server.next("/qr/key/status/", hanging);
    void api.qrStatus("key");
    await session.logout();
    expect(server.to("/logout/")).toHaveLength(1);
  });

  it("is not repeated", async () => {
    const { session } = signedIn(true);
    server.next("/logout/", () => refusal(503, INCOMPLETE));
    await session.logout();
    await pass(60_000);
    expect(server.to("/logout/")).toHaveLength(1);
  });
});

describe("a sign-out that ended the session in part", () => {
  it("is repeated with the same tokens after 1, 3 and 9 seconds, without cookies", async () => {
    const { session } = signedIn(false);
    const incomplete: Answer = () => refusal(503, INCOMPLETE);
    server.next("/logout/", incomplete, incomplete, incomplete, incomplete);
    await session.logout();
    expect(server.to("/logout/")).toHaveLength(1);
    const counts: number[] = [];
    for (const pause of [999, 1, 2_999, 1, 8_999, 1, 60_000]) {
      await pass(pause);
      counts.push(server.to("/logout/").length);
    }
    expect(counts).toEqual([1, 2, 2, 3, 3, 4, 4]);
    expect(server.to("/logout/").slice(1)).toEqual(Array(3).fill({ ...NAMED, credentials: "omit" }));
  });

  it("stops at the first complete answer", async () => {
    const { session } = signedIn(false);
    server.next("/logout/", () => refusal(503, INCOMPLETE));
    await session.logout();
    await pass(60_000);
    expect(server.to("/logout/")).toHaveLength(2);
    expect(server.live.size).toBe(0);
  });

  it("repeats beside the next session and leaves it alone", async () => {
    const { session, api } = signedIn(false);
    server.next("/logout/", () => refusal(503, INCOMPLETE));
    await session.logout();
    session.adopt(await api.otpVerify("email", "a@app.example", "1234") as ReturnType<typeof authResponse>);
    await pass(60_000);
    expect([...server.live.keys()]).toEqual(["ref_new"]);
    expect(server.cookie).toBe("ref_new");
    expect(session.getState()).toMatchObject({ status: "authenticated", tokens: { access: "acc_new" } });
  });

  it("is repeated also when the answer comes after logout() has resolved", async () => {
    const { session } = signedIn(false);
    const logout = held();
    server.next("/logout/", logout.answer);
    const out = session.logout();
    await pass(10_000);
    await out;
    logout.give(refusal(503, INCOMPLETE));
    await pass(1_010);
    expect(server.to("/logout/").slice(1)).toEqual([{ ...NAMED, credentials: "omit" }]);
  });

  it("another 503 is not repeated", async () => {
    const { session } = signedIn(false);
    server.next("/logout/", () => refusal(503, "error.503.unavailable"));
    await session.logout();
    await pass(60_000);
    expect(server.to("/logout/")).toHaveLength(1);
  });
});

describe.each([true, false])("around a sign-out (cookie mode: %s)", (cookieMode) => {
  it("the request leaves in the task of onTeardown, whatever renewal is under way", async () => {
    let gone = false;
    let atTheEnd = -1;
    const { session } = signedIn(cookieMode, {
      onTeardown: () =>
        void setTimeout(() => {
          gone = true;
          atTheEnd = server.to("/logout/").length;
        }, 0),
    });
    server.next("/token/refresh/", hanging);
    void session.onAuthRefresh();
    void session.logout();
    await pass(1);
    expect([gone, atTheEnd]).toEqual([true, 1]);
  });

  it.each(["hook", "answer"])("nothing is renewed until the next sign-in: slow %s", async (slow) => {
    const { session } = signedIn(cookieMode);
    const unavailable = vi.fn();
    session.getSessionManager().on("session:refresh-unavailable", unavailable);
    if (slow === "hook")
      session.getSessionManager().registerLogoutHook(() => new Promise((resolve) => setTimeout(resolve, 10_000)));
    else server.next("/logout/", hanging);
    void session.logout();
    for (const pause of [1, 3_500, 20_000]) {
      await pass(pause);
      expect(await session.onAuthRefresh()).toBeNull();
      expect(session.getState()).toMatchObject({ user: null, tokens: null });
      expect(await stored()).toBeUndefined();
    }
    expect(server.to("/token/refresh/")).toEqual([]);
    expect(unavailable).not.toHaveBeenCalled();
    session.adopt(authResponse("LOGGED_IN"));
    expect(await session.onAuthRefresh()).not.toBeNull();
  });

  it("a sign-in committed before the hooks ran is cleared, and nothing is renewed", async () => {
    const { session } = signedIn(cookieMode);
    const out = session.logout();
    session.adopt(authResponse("LOGGED_IN"));
    await out;
    expect(session.getState().user).toBeNull();
    expect(await session.onAuthRefresh()).toBeNull();
    expect(server.to("/token/refresh/")).toEqual([]);
  });

  it.each(["markAuthenticated", "markAnonymous"] as const)(
    "a host that only calls %s() after its sign-in has its 401 renewed",
    async (mark) => {
      const { session } = signedIn(cookieMode, { bootstrapProbe: "always" });
      await session.logout();
      await pass(10);
      session.getSessionManager()[mark]();
      await pass(3_600_000);
      expect(await session.onAuthRefresh()).not.toBeNull();
      expect(server.to("/token/refresh/")).toHaveLength(1);
    }
  );

  it.each(["onTeardown", "session:logout"])("a visitor marked anonymous from %s: the request leaves", async (when) => {
    const mark = (): void => session.getSessionManager().markAnonymous();
    const { session } = signedIn(cookieMode, {
      bootstrapProbe: "always",
      ...(when === "onTeardown" && { onTeardown: mark }),
    });
    if (when !== "onTeardown") session.getSessionManager().on("session:logout", mark);
    const logout = held();
    server.next("/logout/", logout.answer);
    void session.logout();
    await pass(3_500);
    expect(server.to("/logout/")).toHaveLength(1);
    expect(session.getSessionManager().getStatus()).toBe("anonymous");
    // Nothing is renewed until the server has confirmed the sign-out.
    await session.onAuthRefresh();
    expect(server.to("/token/refresh/")).toHaveLength(0);
    logout.give(await signedOut());
    await pass(10);
    expect(session.getSessionManager().getStatus()).toBe("anonymous");
    await session.onAuthRefresh();
    expect(server.to("/token/refresh/")).toHaveLength(1);
  });

  it("a renewal of the ended session counts for nothing, whenever it is answered", async () => {
    for (let steps = 0; steps < 60; steps += 1) {
      server = new FakeServer();
      storage = memoryStorage();
      const { session } = signedIn(cookieMode, steps % 2 ? {} : { bootstrapProbe: "always" });
      const renewal = held();
      server.next("/token/refresh/", renewal.answer);
      void session.onAuthRefresh();
      await pass(1);
      renewal.give(json({ access: "acc_2", refresh: "ref_2" }));
      for (let step = 0; step < steps; step += 1) await Promise.resolve();
      server.next("/logout/", hanging);
      void session.logout();
      await pass(3_500);
      expect(await session.onAuthRefresh()).toBeNull();
      expect(server.to("/token/refresh/")).toHaveLength(1);
      expect(session.getState()).toMatchObject({ user: null, tokens: null });
      expect(session.getSessionManager().getStatus()).toBe("unauthenticated");
    }
  });

  it("keeps a stored session of somebody else", async () => {
    const { session } = signedIn(cookieMode);
    const other = { user: testUser({ id: "u_2" }), tokens: null };
    await storage.set("stapel-auth:session", other);
    await session.logout();
    await session.logout();
    expect(await stored()).toEqual(other);
  });

  it("the request leaves when onTeardown throws", async () => {
    const { session } = signedIn(cookieMode, {
      onTeardown: () => {
        throw new Error("host");
      },
    });
    await expect(session.logout()).rejects.toThrow("host");
    expect(server.to("/logout/")).toHaveLength(1);
  });

  it("a sign-in waits for the renewal under way too, three seconds in all", async () => {
    for (const answered of [true, false]) {
      server = new FakeServer();
      const { session, api } = signedIn(cookieMode);
      const renewal = held();
      server.next("/token/refresh/", renewal.answer);
      void session.onAuthRefresh();
      await session.logout();
      void api.otpVerify("email", "a@app.example", "1234");
      await pass(1_500);
      expect(server.to("/email/verify/")).toHaveLength(0);
      if (answered) renewal.give(json({ access: "acc_2", refresh: "ref_2" }));
      await pass(answered ? 10 : 1_500);
      // By the cookies alone, the second 200 is checked: `me/` names nobody.
      const last = [...(cookieMode && answered ? ["/logout/", "/me/"] : ["/logout/"]), "/email/verify/"];
      expect(server.sent.slice(-last.length).map((request) => request.path)).toEqual(last);
      expect(server.to("/logout/")).toHaveLength(answered ? 2 : 1);
    }
  });

  it.each(["hook", "get", "del"])("the request leaves within five seconds: unfinished %s", async (what) => {
    const order: string[] = [];
    const never = (): Promise<never> => new Promise(() => undefined);
    if (what !== "hook") storage = { ...storage, [what]: never };
    const { session } = signedIn(cookieMode, { onTeardown: (reason) => void order.push(reason) });
    session.getSessionManager().on("session:logout", () => void order.push("event"));
    if (what === "hook") session.getSessionManager().registerLogoutHook(never);
    let done = false;
    void session.logout().then(() => (done = true));
    await pass(3_999);
    expect(server.to("/logout/")).toHaveLength(0);
    await pass(1_001);
    expect(server.to("/logout/")).toHaveLength(1);
    expect(done).toBe(true);
    expect(order).toEqual(what === "hook" ? ["logout", "event"] : ["event", "logout"]);
    expect(session.getSessionManager().getStatus()).toBe("unauthenticated");
    // jsdom tells of a stored item in a task of its own.
    await pass(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("logout() resolves after ten seconds without an answer", async () => {
    const { session } = signedIn(cookieMode);
    server.next("/logout/", hanging);
    let done = false;
    void session.logout().then(() => (done = true));
    await pass(9_999);
    expect(done).toBe(false);
    await pass(1);
    expect(done).toBe(true);
    // jsdom tells of a stored item in a task of its own.
    await pass(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("no timer is left once the sign-out is answered", async () => {
    const { session } = signedIn(cookieMode);
    await session.logout();
    await pass(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("somebody who signs in while the hooks run stays signed in", async () => {
    const { session } = signedIn(cookieMode);
    session.getSessionManager().registerLogoutHook(() => new Promise((resolve) => setTimeout(resolve, 8_000)));
    void session.logout();
    await pass(4_000);
    session.adopt({ ...authResponse("LOGGED_IN"), user: testUser({ id: "u_2" }) });
    for (const pause of [1_000, 5_000]) {
      await pass(pause);
      expect(session.getState().user?.id).toBe("u_2");
      expect(session.getSessionManager().getStatus()).toBe("authenticated");
    }
  });

  it("restore() goes on after five seconds without the storage", async () => {
    const reading = { give: (_: unknown): void => undefined };
    const del = vi.fn(() => Promise.resolve());
    storage = { ...storage, del, get: () => new Promise((resolve) => (reading.give = resolve)) } as PersistStorage;
    const { session } = createAuthRuntime({ baseUrl: BASE, fetch: server.fetch, storage, cookieMode });
    void session.restore();
    await pass(4_999);
    expect(session.getSessionManager().isReady()).toBe(false);
    await pass(1);
    expect(session.getSessionManager().getStatus()).toBe("unauthenticated");
    reading.give({ user: testUser(), tokens: PAIR });
    await pass(10);
    expect(session.getState()).toMatchObject({ user: null, tokens: null });
    expect(del).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("restore() waits for the sign-out", async () => {
    const { session } = signedIn(cookieMode, { bootstrapProbe: "always" });
    const logout = held();
    server.next("/logout/", logout.answer);
    void session.logout();
    void session.restore();
    await pass(500);
    expect(server.to("/token/refresh/")).toHaveLength(0);
    logout.give(await signedOut());
    await pass(10);
    expect(server.to("/token/refresh/")).toHaveLength(1);
  });
});

describe.each([true, false])("a sign-in during a sign-out (cookie mode: %s)", (cookieMode) => {
  it("is sent once the sign-out is answered", async () => {
    const { session, api } = signedIn(cookieMode);
    const logout = held();
    server.next("/logout/", logout.answer);
    void session.logout();
    const signIn = api.otpVerify("email", "a@app.example", "1234");
    await pass(500);
    expect(server.to("/email/verify/")).toHaveLength(0);
    logout.give(await signedOut());
    await signIn;
    expect(server.to("/email/verify/")).toHaveLength(1);
  });

  it("waits three seconds at most, counted from the sign-out", async () => {
    const { session, api } = signedIn(cookieMode);
    server.next("/logout/", hanging);
    void session.logout();
    await pass(2_000);
    api.passwordLogin("ada", "secret").catch(() => undefined);
    await pass(999);
    expect(server.to("/password/login/")).toHaveLength(0);
    await pass(1);
    expect(server.to("/password/login/")).toHaveLength(1);
  });
});

describe.each([true, false])("order for the host (cookie mode: %s)", (cookieMode) => {
  it.each<[string, Answer]>([
    ["answered", signedOut],
    ["failing", () => Promise.reject(new TypeError("network"))],
    ["incomplete", () => refusal(503, INCOMPLETE)],
    ["hanging", hanging],
  ])("hooks, then onTeardown, then the request, each once: %s", async (_, answer) => {
    const order: string[] = [];
    const { session } = signedIn(cookieMode, { onTeardown: (reason) => void order.push(`teardown ${reason}`) });
    session.getSessionManager().registerLogoutHook(() => void order.push("hook"));
    session.getSessionManager().on("session:logout", () => void order.push("event"));
    server.next("/logout/", () => {
      order.push("request");
      return answer();
    });
    void session.logout();
    await pass(0);
    expect(order).toEqual(["hook", "event", "teardown logout", "request"]);
    expect(session.getState().status).toBe("anonymous");
    expect(await stored()).toBeUndefined();
    await pass(60_000);
    expect(order.filter((step) => step !== "request")).toEqual(["hook", "event", "teardown logout"]);
  });
});
