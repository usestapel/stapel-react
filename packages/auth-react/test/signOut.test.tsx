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
        return json({ access: "acc_2", refresh: "ref_2" });
      case "/me/":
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

  it("a renewal on its way gives the pair to end and is not stored", async () => {
    const { session } = signedIn(false);
    const renewal = held();
    server.next("/token/refresh/", renewal.answer);
    const renewed = session.onAuthRefresh();
    const out = session.logout();
    await pass(10);
    server.live.clear();
    server.live.set("ref_2", "acc_2");
    renewal.give(json({ access: "acc_2", refresh: "ref_2" }));
    await out;
    expect(await renewed).toBeNull();
    expect(server.to("/logout/")).toEqual([
      { ...NAMED, authorization: "Bearer acc_2", body: { refresh_token: "ref_2" } },
    ]);
    expect(server.live.size).toBe(0);
    expect(session.getState()).toMatchObject({ user: null, tokens: null });
    expect(await stored()).toBeUndefined();
  });

  it("a renewal that does not answer holds the request for a second", async () => {
    const { session } = signedIn(false);
    server.next("/token/refresh/", hanging);
    void session.onAuthRefresh();
    const out = session.logout();
    await pass(1_000);
    await out;
    expect(server.to("/logout/")).toEqual([NAMED]);
  });

  it("a renewal answered after the next sign-in leaves that session alone", async () => {
    const { session, api } = signedIn(false);
    const renewal = held();
    server.next("/token/refresh/", renewal.answer);
    void session.onAuthRefresh();
    const out = session.logout();
    await pass(1_000);
    await out;
    session.adopt(await api.otpVerify("email", "a@app.example", "1234") as ReturnType<typeof authResponse>);
    renewal.give(refusal(401, "error.401.refresh_revoked"));
    await pass(10);
    expect(session.getState()).toMatchObject({ status: "authenticated", tokens: { access: "acc_new" } });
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

  it("another 503 is not repeated", async () => {
    const { session } = signedIn(false);
    server.next("/logout/", () => refusal(503, "error.503.unavailable"));
    await session.logout();
    await pass(60_000);
    expect(server.to("/logout/")).toHaveLength(1);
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
