/**
 * Confirming a contact from the settings keeps the current account: the account
 * is read before each call, both calls say whom they are for, and an answer for
 * another account ends the session here instead of replacing it.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import {
  AuthProvider,
  PasswordlessLogin,
  createAuthRuntime,
  createOtpFlow,
  registerAuthI18n,
  useAuthSessionState,
  useContactConfirm,
} from "../../src/index.js";
import type { AuthRuntime, AuthSession, OtpChannel } from "../../src/index.js";
import { OtpPanel } from "../../src/default/panels.js";
import { SecuritySettings } from "../../src/default/SecuritySettings.js";
import { AuthenticatorChangePanel } from "../../src/default/security/AuthenticatorChangePanel.js";
import { BASE, authResponse, capabilitiesDoc, testUser } from "../helpers.js";
import { cellNow, cellsNow } from "../codeCells.js";
import { enterValue, typeText } from "../typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const FIELD = "for_current_account";
const ENDED = (channel: string): string =>
  `Your session ended. Sign in again, then add your ${channel}.`;
const REMOVED = (channel: string): string =>
  `Your ${channel} was removed from this account. Add it again to confirm.`;
const CHANNELS = [
  ["email", "ada@example.com"],
  ["phone", "+442079460958"],
] as const;

function refusal(code: string, status: number): Response {
  return HttpResponse.json({ error: code, localizable_error: code, params: {} }, { status });
}

/** A server that knows whose cookies it was sent. */
interface Backend {
  /** The account behind the cookies. */
  id: string;
  /** Is the access cookie still good? */
  access: boolean;
  /** Is the refresh cookie still good? */
  refresh: boolean;
  /** Does the refresh answer at all? */
  refreshDown: boolean;
  /** Is the account behind the cookies a guest's? */
  guest: boolean;
  /** Do `request/` and `verify/` refuse a caller that is not signed in? */
  strict: boolean;
  /** Does it report that the code calls read `for_current_account`? */
  proof: boolean;
  /** Accepts the read but not the code calls, whatever is refreshed. */
  neverSignedIn: boolean;
  lists: OtpChannel[];
  email: string | null;
  phone: string | null;
  verifiedAs: string | undefined;
  /** Runs once, at the start of the next code call. */
  before: (() => void) | undefined;
  readonly calls: string[];
  readonly bodies: Record<string, unknown>[];
}

function serve(overrides: Partial<Backend> = {}): Backend {
  const backend: Backend = {
    id: "u_1",
    access: true,
    refresh: true,
    refreshDown: false,
    guest: false,
    strict: true,
    proof: true,
    neverSignedIn: false,
    lists: ["email", "phone"],
    email: null,
    phone: null,
    verifiedAs: undefined,
    before: undefined,
    calls: [],
    bodies: [],
    ...overrides,
  };
  const user = (id = backend.id): ReturnType<typeof testUser> =>
    testUser({
      id,
      email: backend.email,
      phone: backend.phone,
      is_anonymous: backend.guest,
      contacts_to_confirm: backend.lists,
    });
  const codeCall = async (request: Request, name: string): Promise<Response | null> => {
    backend.calls.push(name);
    backend.bodies.push((await request.json()) as Record<string, unknown>);
    backend.before?.();
    backend.before = undefined;
    const asked = backend.bodies.at(-1)?.[FIELD];
    const needsSession = asked === true || (asked === undefined && backend.refresh);
    return backend.neverSignedIn || (backend.strict && !backend.access && needsSession)
      ? refusal("error.401.sign_in_required", 401)
      : null;
  };
  server.use(
    http.get(`${BASE}/capabilities/`, () =>
      HttpResponse.json(
        capabilitiesDoc({
          passkey: false,
          sso: false,
          email: true,
          phone: true,
          totp: false,
          ...(backend.proof ? { currentAccountProof: true } : {}),
        }) as object
      )
    ),
    http.get(`${BASE}/me/`, () => {
      backend.calls.push("me");
      return backend.access ? HttpResponse.json(user()) : refusal("error.401.unauthorized", 401);
    }),
    http.post(`${BASE}/token/refresh/`, () => {
      backend.calls.push("refresh");
      if (backend.refreshDown) return HttpResponse.json({}, { status: 503 });
      if (!backend.refresh) return refusal("error.401.refresh_invalid", 401);
      backend.access = true;
      return HttpResponse.json({ access: "a", refresh: "r" });
    }),
    http.post(`${BASE}/logout/`, () => {
      backend.calls.push("logout");
      return HttpResponse.json({});
    }),
    http.get(`${BASE}/:channel/change/delayed/status/`, () =>
      HttpResponse.json({ has_pending_change: false })
    ),
    http.post(`${BASE}/:channel/request/`, async ({ request }) => {
      const refused = await codeCall(request, "request");
      return refused ?? HttpResponse.json({ message: "sent", target: "a***" });
    }),
    http.post(`${BASE}/:channel/verify/`, async ({ request, params }) => {
      const refused = await codeCall(request, "verify");
      if (refused) return refused;
      const channel = params["channel"] as OtpChannel;
      const sent = backend.bodies.at(-1)?.[channel] as string;
      if (backend.verifiedAs === undefined) {
        backend.lists = backend.lists.filter((kind) => kind !== channel);
        backend[channel] = sent;
      }
      return HttpResponse.json({ ...authResponse("MODIFIED"), user: user(backend.verifiedAs) });
    })
  );
  return backend;
}

function runtimeOf(
  signedInAs: string | null = "u_1",
  bootstrapProbe: "off" | "always" = "off"
): AuthRuntime {
  // The session is there before the provider restores it, as after a reload.
  const stored = new Map<string, unknown>();
  const storage = {
    get: (key: string) => Promise.resolve(stored.get(key)),
    set: (key: string, value: unknown) => Promise.resolve(void stored.set(key, value)),
    del: (key: string) => Promise.resolve(void stored.delete(key)),
    keys: () => Promise.resolve([...stored.keys()]),
  } as PersistStorage;
  const runtime = createAuthRuntime({ baseUrl: BASE, bootstrapProbe, storage });
  if (signedInAs !== null) {
    runtime.session.adopt({
      ...authResponse(),
      user: testUser({ id: signedInAs, email: null, contacts_to_confirm: ["email", "phone"] }),
    });
  }
  return runtime;
}

function wrap(runtime: AuthRuntime, children: ReactElement): ReactElement {
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
}

/** Every user id the session ever held. */
function watch(runtime: AuthRuntime): Set<string | undefined> {
  const seen = new Set<string | undefined>([runtime.session.getState().user?.id]);
  runtime.session.subscribe(() => seen.add(runtime.session.getState().user?.id));
  return seen;
}

/** The form is open and quiet; the calls so far are forgotten. */
async function open(
  backend: Backend,
  runtime: AuthRuntime,
  channel: OtpChannel = "email"
): Promise<void> {
  render(wrap(runtime, <AuthenticatorChangePanel channel={channel} />));
  fireEvent.click(await screen.findByRole("button", { name: `Confirm ${channel}` }));
  await screen.findByRole("textbox");
  await settle();
  backend.calls.length = 0;
}

async function send(value = "ada@example.com"): Promise<void> {
  enterValue(screen.getByRole<HTMLInputElement>("textbox"), value);
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  await settle();
}

async function enter(code = "123456"): Promise<void> {
  typeText(await waitFor(() => cellNow(0)), code);
  await settle();
}

/** Opened, and the code step reached. */
async function openAtCode(backend: Backend, runtime: AuthRuntime): Promise<void> {
  await open(backend, runtime);
  await send();
  await waitFor(() => cellNow(0));
  backend.calls.length = 0;
}

describe("the calls", () => {
  it.each(CHANNELS)("confirming the %s keeps the account and drops the kind", async (channel, value) => {
    const backend = serve();
    const runtime = runtimeOf();
    const seen = watch(runtime);
    await open(backend, runtime, channel);
    await send(value);
    expect(backend.calls).toEqual(["me", "request"]);
    await enter();
    await screen.findByRole("button", { name: `Change ${channel}` });
    expect(backend.calls.slice(0, 4)).toEqual(["me", "request", "me", "verify"]);
    expect(backend.bodies).toEqual([
      { [channel]: value, [FIELD]: true },
      { [channel]: value, code: "123456", [FIELD]: true },
    ]);
    expect(screen.queryByText(REMOVED(channel))).toBeNull();
    expect([...seen]).toEqual(["u_1"]);
    expect(runtime.session.getState().user?.contacts_to_confirm).not.toContain(channel);
  });

  it("an unfinished phone number is not sent, and its reason replaces the server's", async () => {
    const backend = serve();
    server.use(
      http.post(`${BASE}/phone/request/`, () => refusal("error.409.phone_taken", 409), { once: true })
    );
    await open(backend, runtimeOf(), "phone");
    await send("+442079460958");
    const field = screen.getByRole<HTMLInputElement>("textbox");
    expect(field.value).toBe("+44 20 7946 0958");
    const refused = document.querySelector(".ant-form-item-explain-error")?.textContent ?? "";
    expect(refused).not.toBe("");
    backend.calls.length = 0;
    await send("+44207946");
    await screen.findByText("Enter the full phone number.");
    expect(screen.queryByText(refused)).toBeNull();
    expect(backend.calls).toEqual([]);
  });

  it.each(CHANNELS)("a sign-in by %s says it is one, in both calls", async (channel, value) => {
    const backend = serve({ strict: false });
    render(wrap(runtimeOf(null), <OtpPanel channel={channel} />));
    await settle();
    await send(value);
    await enter();
    await screen.findByText("Verified");
    expect(backend.bodies).toEqual([
      { [channel]: value, [FIELD]: false },
      { [channel]: value, code: "123456", [FIELD]: false },
    ]);
    expect(backend.calls.filter((call) => call !== "me")).toEqual(["request", "verify"]);
  });
});

describe("another account", () => {
  it("answers the confirmation of a server that keeps the account: told to sign in, not signed out", async () => {
    const backend = serve({ verifiedAs: "u_other" });
    const runtime = runtimeOf();
    const seen = watch(runtime);
    await openAtCode(backend, runtime);
    await enter();
    await screen.findByText(ENDED("email"));
    expect(backend.calls).toEqual(["me", "verify"]);
    expect([...seen]).toEqual(["u_1"]);
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(runtime.session.getState().status).toBe("anonymous"));
  });

  it("answers the confirmation of an older server: never the session, signed out at once", async () => {
    const backend = serve({ verifiedAs: "u_other", proof: false });
    const runtime = runtimeOf();
    const seen = watch(runtime);
    await openAtCode(backend, runtime);
    await enter();
    await screen.findByText(ENDED("email"));
    expect(seen.has("u_other")).toBe(false);
    expect(runtime.session.getState().status).toBe("anonymous");
    expect(backend.calls).toContain("logout");
    expect(cellsNow()).toEqual([]);
    expect(screen.queryByText("Verified")).toBeNull();
    // Signed out already: nothing left to press.
    expect(screen.queryByRole("button")).toBeNull();
    // Signed in again beside the panel: it starts over.
    act(() => runtime.session.adopt(authResponse()));
    await waitFor(() => expect(screen.queryByText(ENDED("email"))).toBeNull());
  });

  it("is behind the cookies before the code request: nothing is sent", async () => {
    const backend = serve();
    const runtime = runtimeOf();
    await open(backend, runtime);
    backend.id = "u_other";
    await send();
    await screen.findByText(ENDED("email"));
    expect(backend.calls).toEqual(["me"]);
    expect(runtime.session.getState().user?.id).toBe("u_1");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(runtime.session.getState().status).toBe("anonymous"));
    expect(screen.getByText(ENDED("email"))).toBeDefined();
  });

  it("is behind the cookies before the confirmation: the code is not sent", async () => {
    const backend = serve();
    await openAtCode(backend, runtimeOf());
    backend.id = "u_other";
    await enter();
    await screen.findByText(ENDED("email"));
    expect(backend.calls).toEqual(["me"]);
  });

  it("is where the contact signs in to (a sign-in step): said at the field", async () => {
    const backend = serve();
    const runtime = runtimeOf();
    server.use(
      http.post(`${BASE}/email/verify/`, () =>
        HttpResponse.json({ status: "TOTP_REQUIRED", challenge_token: "t", expires_in: 300 })
      )
    );
    await openAtCode(backend, runtime);
    await enter();
    await screen.findByText("This email is already registered to another account.");
    expect(runtime.session.getState().user?.id).toBe("u_1");
  });
});

describe("an expired access token", () => {
  it("before the code request: refreshed, then sent", async () => {
    const backend = serve();
    await open(backend, runtimeOf());
    backend.access = false;
    await send();
    await waitFor(() => cellNow(0));
    expect(backend.calls).toEqual(["me", "refresh", "me", "request"]);
  });

  it("before the confirmation: refreshed, then confirmed", async () => {
    const backend = serve();
    await openAtCode(backend, runtimeOf());
    backend.access = false;
    await enter();
    await screen.findByRole("button", { name: "Change email" });
    expect(backend.calls.slice(0, 4)).toEqual(["me", "refresh", "me", "verify"]);
  });

  it.each(["request", "confirmation"])("and no refresh before the %s: nothing is sent", async (at) => {
    const backend = serve();
    const runtime = runtimeOf();
    await (at === "request" ? open : openAtCode)(backend, runtime);
    backend.access = false;
    backend.refresh = false;
    await (at === "request" ? send() : enter());
    await screen.findByText(ENDED("email"));
    expect(backend.calls.slice(0, 2)).toEqual(["me", "refresh"]);
    expect(backend.calls).not.toContain("request");
    expect(backend.calls).not.toContain("verify");
    expect(runtime.session.getState().status).toBe("anonymous");
  });

  it("the account cannot be read: an ordinary error, the value stays, nothing is sent", async () => {
    const backend = serve();
    const runtime = runtimeOf();
    await open(backend, runtime);
    server.use(http.get(`${BASE}/me/`, () => HttpResponse.json({}, { status: 503 }), { once: true }));
    await send();
    expect(backend.calls).toEqual([]);
    expect(screen.queryByText(ENDED("email"))).toBeNull();
    expect(document.querySelector(".ant-form-item-explain-error")).not.toBeNull();
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("ada@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await waitFor(() => cellNow(0));
  });
});

describe.each(["request", "verify"] as const)("a 401 to %s itself", (call) => {
  const reach = (backend: Backend, runtime: AuthRuntime): Promise<void> =>
    (call === "request" ? open : openAtCode)(backend, runtime);
  const act_ = (): Promise<void> => (call === "request" ? send() : enter());

  it("is refreshed and sent again once", async () => {
    const backend = serve();
    await reach(backend, runtimeOf());
    backend.before = () => {
      backend.access = false;
    };
    await act_();
    expect(backend.calls.slice(0, 4)).toEqual(["me", call, "refresh", call]);
    expect(backend.bodies.at(-1)).toEqual(expect.objectContaining({ [FIELD]: true }));
    await (call === "request"
      ? waitFor(() => cellNow(0))
      : screen.findByRole("button", { name: "Change email" }));
  });

  it("twice stops there: signing in again is offered", async () => {
    const backend = serve();
    const runtime = runtimeOf();
    await reach(backend, runtime);
    backend.neverSignedIn = true;
    await act_();
    await screen.findByText(ENDED("email"));
    expect(backend.calls).toEqual(["me", call, "refresh", call]);
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(runtime.session.getState().status).toBe("anonymous"));
  });

  it("with a dead refresh is not sent again, and the refresh is asked once", async () => {
    const backend = serve();
    await reach(backend, runtimeOf());
    backend.before = () => {
      backend.access = false;
      backend.refresh = false;
    };
    await act_();
    await screen.findByText(ENDED("email"));
    expect(backend.calls.filter((name) => name === call).length).toBe(1);
    expect(backend.calls.slice(0, 3)).toEqual(["me", call, "refresh"]);
  });
});

describe("a contact another account confirmed", () => {
  it.each(["request", "verify"] as const)("refused by %s: said at the field, value kept", async (call) => {
    const backend = serve();
    const runtime = runtimeOf();
    server.use(
      http.post(`${BASE}/email/${call}/`, () => refusal("error.409.email_taken", 409))
    );
    await open(backend, runtime);
    await send();
    if (call === "verify") await enter();
    await screen.findByText("This email is already registered to another account.");
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("ada@example.com");
    expect(runtime.session.getState().user?.id).toBe("u_1");
  });
});

describe("the sign-in screen on the same endpoints", () => {
  it("signed out: one call each, no refresh", async () => {
    const backend = serve({ access: false, refresh: false, strict: false });
    const { api } = runtimeOf(null);
    await api.otpRequest("email", "ada@app.example");
    await api.otpVerify("email", "ada@app.example", "123456");
    expect(backend.calls).toEqual(["request", "verify"]);
  });

  it("signed out and refused: one refresh, no second call, no loop", async () => {
    const backend = serve({ access: false, refresh: false, neverSignedIn: true });
    const { api } = runtimeOf(null);
    await expect(api.otpRequest("email", "ada@app.example")).rejects.toMatchObject({ status: 401 });
    expect(backend.calls).toEqual(["request", "refresh"]);
  });

  it("without the field the call is repeated as the refreshed session, once", async () => {
    const backend = serve({ access: false });
    const { api } = runtimeOf();
    await api.otpRequest("email", "other@example.com");
    expect(backend.calls).toEqual(["request", "refresh", "request"]);
    expect(backend.bodies.at(-1)).toEqual({ email: "other@example.com" });
  });

  it("over a live session with an expired token: signs in as the other account", async () => {
    const backend = serve({ access: false, strict: false, verifiedAs: "u_other" });
    const runtime = runtimeOf();
    render(wrap(runtime, <OtpPanel channel="email" />));
    await settle();
    backend.calls.length = 0;
    await send("other@example.com");
    await enter();
    expect(backend.calls.filter((call) => call !== "me")).toEqual(["request", "verify"]);
    expect(runtime.session.getState().user?.id).toBe("u_other");
  });
});

describe("a stale bearer token on the sign-in screen", () => {
  /** Refuses any bearer but `fresh`; notes what each call carried. */
  function serveBearer(refresh: "ok" | "dead" | "down"): (string | null)[] {
    const backend = serve({ strict: false });
    const sent: (string | null)[] = [];
    const gate = (request: Request): Response | null => {
      const bearer = request.headers.get("authorization");
      sent.push(bearer);
      return bearer === null || bearer === "Bearer fresh"
        ? null
        : refusal("error.401.unauthorized", 401);
    };
    server.use(
      http.post(`${BASE}/token/refresh/`, () => {
        backend.calls.push("refresh");
        if (refresh === "down") return HttpResponse.json({}, { status: 503 });
        return refresh === "dead"
          ? refusal("error.401.refresh_invalid", 401)
          : HttpResponse.json({ access: "fresh", refresh: "r2" });
      }),
      http.post(
        `${BASE}/email/request/`,
        ({ request }) => gate(request) ?? HttpResponse.json({ message: "sent", target: "a***" })
      ),
      http.post(
        `${BASE}/email/verify/`,
        ({ request }) => gate(request) ?? HttpResponse.json(authResponse())
      )
    );
    return sent;
  }
  function signIn(guest = false): ReturnType<typeof createOtpFlow> {
    const runtime = createAuthRuntime({ baseUrl: BASE, cookieMode: false, bootstrapProbe: "off" });
    runtime.session.adopt({
      ...authResponse(),
      user: testUser({ is_anonymous: guest }),
      tokens: { access: "stale", refresh: "r1" },
    });
    return createOtpFlow({
      api: runtime.api,
      account: runtime.session.getAccount,
    });
  }

  it("is refreshed, and the call repeated once", async () => {
    const sent = serveBearer("ok");
    const flow = signIn();
    await flow.requestCode("email", "ada@app.example");
    expect(sent).toEqual(["Bearer stale", "Bearer fresh"]);
    expect(flow.machine.getState().step).toBe("codeSent");
  });

  it("is dropped when it cannot be refreshed, in both calls", async () => {
    const sent = serveBearer("dead");
    const flow = signIn();
    await flow.requestCode("email", "ada@app.example");
    expect(sent).toEqual(["Bearer stale", null]);
    await flow.submitCode("123456");
    expect(sent).toEqual(["Bearer stale", null, null]);
    expect(flow.machine.getState().step).toBe("authenticated");
  });

  it("is left out of the repeated call when the refresh has no answer", async () => {
    const sent = serveBearer("down");
    const flow = signIn();
    await flow.requestCode("email", "ada@app.example");
    expect(sent).toEqual(["Bearer stale", null]);
    await flow.submitCode("123456");
    expect(sent).toEqual(["Bearer stale", null, "Bearer stale", null]);
    expect(flow.machine.getState().step).toBe("authenticated");
  });

  it("of a guest is not left out then: the error is shown, the guest stays", async () => {
    const sent = serveBearer("down");
    const flow = signIn(true);
    await flow.requestCode("email", "ada@app.example");
    expect(sent).toEqual(["Bearer stale"]);
    expect(flow.machine.getState()).toMatchObject({
      step: "requestError",
      error: { code: "stapel.http.503", status: 503 },
    });
  });
});

describe("a guest who signs in by code", () => {
  /** The panel of a guest `u_1`, the calls so far forgotten. */
  async function guestPanel(backend: Backend): Promise<AuthRuntime> {
    const runtime = runtimeOf(null);
    runtime.session.adopt({ ...authResponse(), user: testUser({ is_anonymous: true }) });
    render(wrap(runtime, <OtpPanel channel="email" />));
    await settle();
    backend.calls.length = 0;
    return runtime;
  }
  const plain = (code?: string): Record<string, unknown> => ({
    email: "ada@example.com",
    ...(code === undefined ? {} : { code }),
  });

  it("with a valid token: no field, the same account", async () => {
    const backend = serve({ guest: true });
    const runtime = await guestPanel(backend);
    await send();
    backend.guest = false;
    await enter();
    expect(backend.bodies).toEqual([plain(), plain("123456")]);
    expect(backend.calls.filter((call) => call !== "me")).toEqual(["request", "verify"]);
    expect(runtime.session.getState().user).toMatchObject({ id: "u_1", is_anonymous: false });
  });

  it("with an expired token: each call is refreshed and repeated once, no field", async () => {
    const backend = serve({ guest: true });
    const runtime = await guestPanel(backend);
    backend.access = false;
    await send();
    expect(backend.calls).toEqual(["request", "refresh", "request"]);
    backend.calls.length = 0;
    backend.access = false;
    backend.guest = false;
    await enter();
    expect(backend.calls.slice(0, 3)).toEqual(["verify", "refresh", "verify"]);
    expect(backend.bodies).toEqual([plain(), plain(), plain("123456"), plain("123456")]);
    expect(runtime.session.getState().user?.id).toBe("u_1");
  });

  it("with a dead refresh: goes on as a sign-in", async () => {
    const backend = serve({ guest: true });
    const runtime = await guestPanel(backend);
    backend.access = false;
    server.use(
      http.post(
        `${BASE}/email/request/`,
        async ({ request }) => {
          backend.calls.push("request");
          backend.bodies.push((await request.json()) as Record<string, unknown>);
          backend.refresh = false;
          return refusal("error.401.unauthorized", 401);
        },
        { once: true }
      )
    );
    await send();
    expect(backend.calls).toEqual(["request", "refresh", "request"]);
    expect(backend.bodies).toEqual([plain(), { ...plain(), [FIELD]: false }]);
    expect(runtime.session.getState().status).toBe("anonymous");
    await waitFor(() => cellNow(0));
  });
});

describe("a sign-in before the session is known", () => {
  const RETRY = "The service is temporarily unavailable. Please try again shortly.";

  /** What each call said about the account: `undefined` = nothing. */
  const said = (backend: Backend): unknown[] => backend.bodies.map((body) => body[FIELD]);

  function flowOf(runtime: AuthRuntime): ReturnType<typeof createOtpFlow> {
    return createOtpFlow({
      api: runtime.api,
      account: runtime.session.getAccount,
      onAuthenticated: (result) => runtime.session.adopt(result),
    });
  }

  /** The restore stays in its refresh until the returned function is called. */
  function slowRefresh(backend: Backend): () => void {
    let go = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      go = resolve;
    });
    server.use(
      http.post(`${BASE}/token/refresh/`, async () => {
        await held;
        if (!backend.refresh) return refusal("error.401.refresh_invalid", 401);
        return HttpResponse.json({ access: "a", refresh: "r" });
      })
    );
    return go;
  }

  it("during a slow restore: request, resend and verify name nobody", async () => {
    const backend = serve({ guest: true });
    const go = slowRefresh(backend);
    const runtime = runtimeOf(null, "always");
    const restored = runtime.session.restore();
    expect(runtime.session.getAccount()).toBe("unknown");
    const flow = flowOf(runtime);
    await flow.requestCode("email", "ada@example.com");
    await flow.resend();
    await flow.submitCode("123456");
    expect(backend.calls.filter((call) => call !== "me")).toEqual(["request", "request", "verify"]);
    expect(said(backend)).toEqual([undefined, undefined, undefined]);
    expect(runtime.session.getState().user?.id).toBe("u_1");
    go();
    await restored;
    expect(runtime.session.getState().user?.id).toBe("u_1");
  });

  it("after a restore without an answer: the same, and the guest's account is kept", async () => {
    const backend = serve({ guest: true, access: false, refreshDown: true });
    const runtime = runtimeOf(null, "always");
    await runtime.session.restore();
    expect(runtime.session.getState().status).toBe("anonymous");
    expect(runtime.session.getAccount()).toBe("unknown");
    backend.refreshDown = false;
    const flow = flowOf(runtime);
    await flow.requestCode("email", "ada@example.com");
    // The refresh of that call has found the guest.
    expect(runtime.session.getAccount()).toBe("guest");
    await flow.resend();
    await flow.submitCode("123456");
    expect(said(backend)).toEqual([undefined, undefined, undefined, undefined]);
    expect(runtime.session.getState().user?.id).toBe("u_1");
  });

  it("without an answer from me/ either", async () => {
    const backend = serve({ guest: true });
    server.use(http.get(`${BASE}/me/`, () => HttpResponse.json({}, { status: 503 })));
    const runtime = runtimeOf(null, "always");
    await runtime.session.restore();
    expect(runtime.session.getAccount()).toBe("unknown");
    await flowOf(runtime).requestCode("email", "ada@example.com");
    expect(said(backend)).toEqual([undefined]);
  });

  it("the form says to try again while the refresh is down, then goes on", async () => {
    const backend = serve({ guest: true, access: false, refreshDown: true });
    const runtime = runtimeOf(null, "always");
    render(wrap(runtime, <OtpPanel channel="email" />));
    await settle();
    await send();
    await screen.findByText(RETRY);
    expect(said(backend)).toEqual([undefined]);
    backend.refreshDown = false;
    await send();
    await enter();
    await screen.findByText("Verified");
    expect(new Set(said(backend))).toEqual(new Set([undefined]));
    expect(runtime.session.getState().user?.id).toBe("u_1");
  });

  it("a server that answered that nobody is signed in: a sign-in", async () => {
    const backend = serve({ access: false, refresh: false });
    const runtime = runtimeOf(null, "always");
    await runtime.session.restore();
    expect(runtime.session.getAccount()).toBe("none");
    // A later outage does not unsay it.
    backend.refreshDown = true;
    await runtime.session.getSessionManager().refresh();
    const flow = flowOf(runtime);
    await flow.requestCode("email", "ada@example.com");
    await flow.resend();
    await flow.submitCode("123456");
    expect(said(backend)).toEqual([false, false, false]);
  });

  it("an answer that comes later is taken from the next call on", async () => {
    const backend = serve({ access: false, refresh: false, refreshDown: true });
    const runtime = runtimeOf(null, "always");
    await runtime.session.restore();
    const flow = flowOf(runtime);
    await flow.requestCode("email", "ada@example.com");
    backend.refreshDown = false;
    await runtime.session.getSessionManager().refresh();
    expect(runtime.session.getAccount()).toBe("none");
    await flow.submitCode("123456");
    expect(said(backend)).toEqual([undefined, false]);
  });

  it("an answer that comes within the call is taken by its repeat", async () => {
    const backend = serve({ access: false, refreshDown: true });
    const runtime = runtimeOf(null, "always");
    await runtime.session.restore();
    backend.refreshDown = false;
    backend.before = () => {
      // Refused for the refresh cookie, which then turns out to be revoked.
      queueMicrotask(() => {
        backend.refresh = false;
      });
    };
    await flowOf(runtime).requestCode("email", "ada@example.com");
    expect(said(backend)).toEqual([undefined, false]);
  });

  it("signing out settles it", async () => {
    serve({ refreshDown: true });
    const runtime = runtimeOf(null, "always");
    await runtime.session.restore();
    expect(runtime.session.getAccount()).toBe("unknown");
    await runtime.session.logout();
    expect(runtime.session.getAccount()).toBe("none");
  });

  it("a hint that the restore was told not to follow leaves it open", async () => {
    document.cookie = "stapel_auth_hint=1; path=/";
    try {
      const runtime = runtimeOf(null);
      await runtime.session.restore();
      expect(runtime.session.getAccount()).toBe("unknown");
    } finally {
      document.cookie = "stapel_auth_hint=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
    }
    const without = runtimeOf(null);
    await without.session.restore();
    expect(without.session.getAccount()).toBe("none");
  });
});

describe("a session of the host's own", () => {
  /** Methods on the prototype: they work only when called on the object. */
  class HostSession implements AuthSession {
    readonly #inner: AuthSession;
    constructor(inner: AuthSession) {
      this.#inner = inner;
    }
    getState(): ReturnType<AuthSession["getState"]> {
      return this.#inner.getState();
    }
    subscribe(listener: () => void): () => void {
      return this.#inner.subscribe(listener);
    }
    getAccount(): ReturnType<AuthSession["getAccount"]> {
      return this.#inner.getAccount();
    }
    getAccessToken(): string | null {
      return this.#inner.getAccessToken();
    }
    onAuthRefresh(): Promise<string | null> {
      return this.#inner.onAuthRefresh();
    }
    adopt(response: Parameters<AuthSession["adopt"]>[0]): void {
      this.#inner.adopt(response);
    }
    dismissContactReleased(): void {
      this.#inner.dismissContactReleased();
    }
    dismissCredentialsRemoved(): void {
      this.#inner.dismissCredentialsRemoved();
    }
    setTokens(tokens: Parameters<AuthSession["setTokens"]>[0]): ReturnType<AuthSession["setTokens"]> {
      return this.#inner.setTokens(tokens);
    }
    logout(): Promise<void> {
      return this.#inner.logout();
    }
    restore(): Promise<void> {
      return this.#inner.restore();
    }
    getSessionManager(): ReturnType<AuthSession["getSessionManager"]> {
      return this.#inner.getSessionManager();
    }
  }

  async function signInWith(session: AuthSession, runtime: AuthRuntime): Promise<void> {
    render(
      wrap(
        { ...runtime, session },
        <PasswordlessLogin>
          {({ state, requestCode, submitCode }) => (
            <>
              <button onClick={() => requestCode("email", "ada@example.com")}>request</button>
              <button onClick={() => submitCode("123456")}>verify</button>
              <output>{state.step}</output>
            </>
          )}
        </PasswordlessLogin>
      )
    );
    await settle();
    fireEvent.click(screen.getByText("request"));
    await screen.findByText("codeSent");
    fireEvent.click(screen.getByText("verify"));
    await screen.findByText("authenticated");
  }

  it.each([
    ["nobody", false, [false, false]],
    ["a guest", true, [undefined, undefined]],
  ] as const)("written as a class, for %s", async (_name, guest, said) => {
    const backend = serve({ guest });
    const runtime = runtimeOf(null);
    if (guest) runtime.session.adopt({ ...authResponse(), user: testUser({ is_anonymous: true }) });
    await signInWith(new HostSession(runtime.session), runtime);
    expect(backend.bodies.map((body) => body[FIELD])).toEqual(said);
  });

  it("written as a class: its state is read, followed, and subscribed to once", async () => {
    serve();
    const runtime = runtimeOf();
    const session = new HostSession(runtime.session);
    const subscribe = vi.spyOn(session, "subscribe");
    function State(): ReactElement {
      return <output>{useAuthSessionState().user?.email ?? "no email"}</output>;
    }
    render(wrap({ ...runtime, session }, <State />));
    await screen.findByText("no email");
    const before = subscribe.mock.calls.length;
    for (const email of ["one@app.example", "two@app.example"]) {
      act(() => session.adopt({ ...authResponse(), user: testUser({ email }) }));
      expect(screen.getByRole("status").textContent).toBe(email);
    }
    expect(subscribe.mock.calls.length).toBe(before);
  });

  it("written as a class: a confirmed contact is adopted into it", async () => {
    serve();
    const runtime = runtimeOf();
    const session = new HostSession(runtime.session);
    function Confirm(): ReactElement {
      const { state, requestCode, submitCode } = useContactConfirm("email");
      return (
        <>
          <button onClick={() => requestCode("ada@app.example")}>request</button>
          <button onClick={() => submitCode("123456")}>verify</button>
          <output>{state.step}</output>
        </>
      );
    }
    render(wrap({ ...runtime, session }, <Confirm />));
    await settle();
    fireEvent.click(screen.getByText("request"));
    await screen.findByText("codeSent");
    fireEvent.click(screen.getByText("verify"));
    await screen.findByText("confirmed");
    expect(session.getState().user?.email).toBe("ada@app.example");
  });

  it("without getAccount counts as nobody's", async () => {
    const backend = serve();
    const runtime = runtimeOf(null);
    const older: Partial<AuthSession> = { ...runtime.session };
    delete older.getAccount;
    await signInWith(older as AuthSession, runtime);
    expect(backend.bodies.map((body) => body[FIELD])).toEqual([false, false]);
  });
});

describe("a refresh without an answer", () => {
  const RETRY = "The service is temporarily unavailable. Please try again shortly.";

  it.each([
    ["reports the field", true, "request", ["me", "refresh"]],
    ["reports the field", true, "confirmation", ["me", "refresh"]],
    ["does not report it", false, "request", ["refresh"]],
    ["does not report it", false, "confirmation", ["refresh"]],
  ] as const)("the server %s (%s), before the %s: an error to retry", async (_name, proof, at, calls) => {
    const backend = serve({ proof });
    const runtime = runtimeOf();
    await (at === "request" ? open : openAtCode)(backend, runtime);
    backend.access = false;
    backend.refreshDown = true;
    await (at === "request" ? send() : enter());
    await screen.findByText(RETRY);
    expect(backend.calls).toEqual(calls);
    expect(screen.queryByText(ENDED("email"))).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
    expect(runtime.session.getState().user?.id).toBe("u_1");
    // It works again: the same form goes on.
    backend.refreshDown = false;
    if (at === "request") {
      expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("ada@example.com");
      fireEvent.click(screen.getByRole("button", { name: "Send code" }));
      await waitFor(() => cellNow(0));
    } else {
      await enter();
      await screen.findByRole("button", { name: "Change email" });
    }
  });

  it.each(["request", "verify"] as const)("after a 401 to %s itself", async (call) => {
    const backend = serve();
    const runtime = runtimeOf();
    await (call === "request" ? open : openAtCode)(backend, runtime);
    backend.before = () => {
      backend.access = false;
      backend.refreshDown = true;
    };
    await (call === "request" ? send() : enter());
    await screen.findByText(RETRY);
    expect(backend.calls).toEqual(["me", call, "refresh"]);
    expect(runtime.session.getState().status).toBe("authenticated");
  });
});

describe("a server that does not report the field", () => {
  it("gets both calls right after a forced refresh", async () => {
    const backend = serve({ proof: false, strict: false });
    await open(backend, runtimeOf());
    await send();
    expect(backend.calls).toEqual(["refresh", "me", "request"]);
    backend.calls.length = 0;
    await enter();
    expect(backend.calls.slice(0, 3)).toEqual(["refresh", "me", "verify"]);
    expect(backend.bodies.map((body) => body[FIELD])).toEqual([true, true]);
  });

  it.each(["request", "confirmation"])("gets nothing when it fails before the %s", async (at) => {
    // The access token still works: only the refresh decides.
    const backend = serve({ proof: false, strict: false });
    await (at === "request" ? open : openAtCode)(backend, runtimeOf());
    backend.refresh = false;
    await (at === "request" ? send() : enter());
    await screen.findByText(ENDED("email"));
    expect(backend.calls).toEqual(["refresh"]);
  });
});

describe("a closed channel", () => {
  const doors = (email: boolean, phone: boolean): void =>
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json(
          capabilitiesDoc({ passkey: false, sso: false, email, phone, totp: false }) as object
        )
      )
    );

  it.each([
    ["one", true, ["phone"], ["phone"]],
    ["both", false, ["email", "phone"], ["email", "phone"]],
    ["both, nothing removed", false, [], []],
  ] as const)("%s: the settings say what was removed and offer nothing", async (_name, email, lists, said) => {
    const backend = serve({ lists: [...lists] });
    doors(email, false);
    const runtime = runtimeOf();
    if (lists.length === 0) runtime.session.adopt(authResponse());
    render(wrap(runtime, <SecuritySettings />));
    await settle();
    await settle();
    if (!email) expect(backend.calls).not.toContain("me");
    for (const channel of ["email", "phone"]) {
      expect(screen.queryByText(REMOVED(channel))).toBeNull();
      expect(screen.queryAllByText(`Your ${channel} was removed from this account.`).length).toBe(
        (said as readonly string[]).includes(channel) ? 1 : 0
      );
      expect(screen.queryByRole("button", { name: `Confirm ${channel}` })).toBeNull();
    }
    expect(screen.queryAllByText("Contact details").length).toBe(email || said.length > 0 ? 1 : 0);
  });
});
