/**
 * The step after a sign-up in the default panel: a code confirms the contact,
 * or the person goes on without it. Both leave the page the same way, once.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import type { ReactElement } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import {
  AuthProvider,
  PasswordRegister,
  contactToConfirm,
  createAuthRuntime,
  registerAuthI18n,
  useCapabilities,
  useContactConfirm,
} from "../src/index.js";
import type { AuthRuntime, ContactToConfirm } from "../src/index.js";
import { AuthPanel } from "../src/default/index.js";
import { BASE, authResponse, capabilitiesDoc, testUser } from "./helpers.js";
import { holdClock, pass, turn, until } from "./clock.js";
import { cellNow, cellsNow } from "./codeCells.js";
import { holdVerify } from "./heldVerify.js";
import type { HeldVerify } from "./heldVerify.js";
import { typeText } from "./typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }));
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  server.resetHandlers();
});
afterAll(() => server.close());

const ADA = "ada@mail.example";
const TITLE = "Confirm your email";

/** The body stapel-auth writes for a refusal. */
function refusal(code: string, status: number, params: Record<string, unknown> = {}, error = code): Response {
  return HttpResponse.json({ localizable_error: code, error, params, error_language: "en" }, { status });
}
/** Another account has the contact confirmed. */
const taken = (): Response =>
  refusal("error.409.email_taken", 409, {}, "This email is already registered to another account.");

interface Backend {
  user: ReturnType<typeof testUser>;
  /** `contact_proof.current_account`; `undefined`: a server before 0.58. */
  proof: boolean | undefined;
  emailDoor: boolean;
  /** Seconds between two codes. */
  cooldown: number;
  request: (() => Response) | undefined;
  verify: (() => Response) | undefined;
  readonly calls: { readonly path: string; readonly body: unknown }[];
  /** The `Authorization` of the last `me/`. */
  bearer: string | null;
}

function serve(overrides: Partial<Backend> = {}): Backend {
  const backend: Backend = {
    user: testUser({ id: "u_new", email: ADA, is_email_verified: false }),
    proof: true,
    emailDoor: true,
    cooldown: 30,
    request: undefined,
    verify: undefined,
    calls: [],
    bearer: null,
    ...overrides,
  };
  const doc = capabilitiesDoc({
    passkey: false,
    sso: false,
    email: backend.emailDoor,
    phone: true,
    ...(backend.proof !== undefined ? { currentAccountProof: backend.proof } : {}),
  }) as object;
  /** Signed in, only a call for the current account is served. */
  const codeCall = async (request: Request, path: string): Promise<Record<string, string>> => {
    const body = (await request.json()) as Record<string, string>;
    backend.calls.push({ path, body });
    return body;
  };
  const other = (body: object): Response | undefined =>
    (body as { for_current_account?: boolean }).for_current_account === true
      ? undefined
      : refusal("error.409.already_signed_in", 409);
  server.use(
    http.get(`${BASE}/capabilities/`, () =>
      HttpResponse.json({
        ...doc,
        otp: { email_code_length: 6, phone_code_length: 6, totp_code_length: 6, ttl_seconds: 600, resend_cooldown_seconds: backend.cooldown },
        methods: [
          { id: "password", enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "", can_login: true, can_register: true },
        ],
      })
    ),
    http.get(`${BASE}/me/`, ({ request }) => {
      backend.bearer = request.headers.get("authorization");
      return HttpResponse.json(backend.user);
    }),
    http.post(`${BASE}/logout/`, () => HttpResponse.json({})),
    http.post(`${BASE}/password/register/`, async ({ request }) => {
      backend.calls.push({ path: "register", body: await request.json() });
      return HttpResponse.json({ ...authResponse("REGISTERED"), user: backend.user });
    }),
    http.post(`${BASE}/:channel/request/`, async ({ request }) => {
      const body = await codeCall(request, "request");
      return (
        other(body) ??
        backend.request?.() ??
        HttpResponse.json({ message: "Verification code sent successfully", target: "a***@mail.example" })
      );
    }),
    http.post(`${BASE}/:channel/verify/`, async ({ request, params }) => {
      const body = await codeCall(request, "verify");
      const refused = other(body) ?? backend.verify?.();
      if (refused) return refused;
      // A code is good for one answer.
      backend.verify = () => refusal("error.400.code_expired", 400);
      const channel = params["channel"] as "email" | "phone";
      backend.user = { ...backend.user, [channel]: body[channel], [`is_${channel}_verified`]: true };
      return HttpResponse.json({
        status: "MODIFIED",
        user: backend.user,
        tokens: { access: "acc_2", refresh: "ref_2" },
      });
    })
  );
  return backend;
}

function memory(): PersistStorage {
  const stored = new Map<string, unknown>();
  return {
    get: (key: string) => Promise.resolve(stored.get(key)),
    set: (key: string, value: unknown) => Promise.resolve(void stored.set(key, value)),
    del: (key: string) => Promise.resolve(void stored.delete(key)),
    keys: () => Promise.resolve([...stored.keys()]),
  } as PersistStorage;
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
const runtimeOn = (storage = memory(), cookieMode = true, held?: HeldVerify): AuthRuntime =>
  createAuthRuntime({ baseUrl: BASE, bootstrapProbe: "off", storage, cookieMode, ...(held && { fetch: held.fetch }) });
/** Where the page keeps the step for a reload. */
const MARKER = "stapel:repo:auth:sign-up-step";

const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });

function panel(runtime: AuthRuntime, onAuthenticated: () => void): ReactElement {
  return wrap(
    runtime,
    <AuthPanel mode="light" variant="register" registrationAnchors={["password"]} onAuthenticated={onAuthenticated} />
  );
}

/** Fill the sign-up form in and send it. */
async function signUp(): Promise<void> {
  const field = await screen.findByLabelText<HTMLInputElement>("Email");
  fireEvent.change(field, { target: { value: ADA } });
  const [password, repeated] = document.querySelectorAll<HTMLInputElement>("input[type=password]");
  if (!password || !repeated) throw new Error("no password fields");
  fireEvent.change(password, { target: { value: "correct horse" } });
  fireEvent.change(repeated, { target: { value: "correct horse" } });
  const submit = document.querySelector("button[type=submit]");
  if (!submit) throw new Error("no submit");
  fireEvent.click(submit);
}
const formShown = (): boolean => document.querySelector("input[type=password]") !== null;

interface Opened {
  backend: Backend;
  runtime: AuthRuntime;
  left: ReturnType<typeof vi.fn<() => void>>;
}
async function openStep(backend: Backend = serve(), runtime = runtimeOn()): Promise<Opened> {
  const left = vi.fn<() => void>();
  render(panel(runtime, left));
  await signUp();
  await screen.findByText(TITLE);
  await settle();
  return { backend, runtime, left };
}

async function enter(code = "123456"): Promise<void> {
  typeText(await waitFor(() => cellNow(0)), code);
  await settle();
}
const press = (name: string): void => void fireEvent.click(screen.getByRole("button", { name }));

describe("the step after a sign-up", () => {
  it("names the contact, takes the code, then leaves once", async () => {
    const { backend, runtime, left } = await openStep();
    expect(screen.getByText(ADA, { exact: false })).toBeDefined();
    expect(runtime.session.getState().user?.id).toBe("u_new");
    expect(left).not.toHaveBeenCalled();
    await enter();
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    expect(backend.calls.slice(1)).toEqual([
      { path: "request", body: { email: ADA, for_current_account: true } },
      { path: "verify", body: { email: ADA, code: "123456", for_current_account: true } },
    ]);
    expect(runtime.session.getState().user?.is_email_verified).toBe(true);
    await settle();
    expect(left).toHaveBeenCalledTimes(1);
    expect(formShown()).toBe(false);
  });

  it.each([true, false])("goes on with the session of the confirmation, cookie mode %s", async (cookieMode) => {
    const { backend, runtime, left } = await openStep(serve(), runtimeOn(memory(), cookieMode));
    await enter();
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    expect(runtime.session.getState().tokens).toEqual({ access: "acc_2", refresh: "ref_2" });
    expect(runtime.session.getState().status).toBe("authenticated");
    await runtime.api.me();
    expect(backend.bearer).toBe(cookieMode ? null : "Bearer acc_2");
  });

  it("\"Not now\" leaves once with the contact unconfirmed, and says what that means", async () => {
    const { runtime, left } = await openStep();
    expect(screen.getByText(/You can confirm it later/)).toBeDefined();
    press("Not now");
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    await settle();
    expect(left).toHaveBeenCalledTimes(1);
    expect(runtime.session.getState().status).toBe("authenticated");
    expect(runtime.session.getState().user?.is_email_verified).toBe(false);
    expect(screen.queryByText("Verified")).toBeNull();
    expect(screen.getByText("You are signed in")).toBeDefined();
  });

  it("draws nothing else to sign in with", async () => {
    await openStep();
    expect(screen.queryByTestId("auth-variant-switch")).toBeNull();
    expect(formShown()).toBe(false);
  });

  it("sends one code in strict mode", async () => {
    const backend = serve();
    render(<StrictMode>{panel(runtimeOn(), vi.fn())}</StrictMode>);
    await signUp();
    await screen.findByText(TITLE);
    await settle();
    expect(backend.calls.map((call) => call.path)).toEqual(["register", "request"]);
  });

  it("counts the wait for another code down, then sends it", async () => {
    holdClock();
    const backend = serve({ cooldown: 2 });
    render(panel(runtimeOn(), vi.fn()));
    await until(() => screen.getByLabelText("Email"));
    await signUp();
    await until(() => screen.getByText("Resend in 2s"));
    const requests = (): number => backend.calls.filter((call) => call.path === "request").length;
    const again = (): void => void fireEvent.click(screen.getByRole("button", { name: /Resend code/ }));
    again();
    await turn();
    await pass(1_000);
    expect(screen.getByText("Resend in 1s")).toBeDefined();
    again();
    await turn();
    await pass(990);
    expect(screen.getByText("Resend in 1s")).toBeDefined();
    expect(requests()).toBe(1);
    await pass(10);
    expect(screen.queryByText(/^Resend in/)).toBeNull();
    again();
    await until(() => expect(requests()).toBe(2));
    await until(() => screen.getByText("Resend in 2s"));
  });

  it("corrects a mistyped address: the code goes to the new one, which the account then has", async () => {
    const { backend, runtime, left } = await openStep();
    press("Change address");
    const field = await screen.findByRole<HTMLInputElement>("textbox");
    expect(field.value).toBe(ADA);
    fireEvent.change(field, { target: { value: "ada.l@mail.example" } });
    press("Send code");
    await screen.findByText(/ada\.l@mail\.example/);
    await enter();
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    expect(backend.calls.at(-1)?.body).toMatchObject({ email: "ada.l@mail.example" });
    expect(runtime.session.getState().user).toMatchObject({ email: "ada.l@mail.example", is_email_verified: true });
  });

  it("a wrong code stays on the step with its error", async () => {
    const { left } = await openStep(
      serve({ verify: () => refusal("error.400.invalid_code_attempts", 400, { attempts_remaining: 4 }) })
    );
    await enter();
    await screen.findByText(/4 attempts/);
    expect(cellsNow()).toHaveLength(6);
    expect(left).not.toHaveBeenCalled();
  });

  it.each([
    ["the server cannot send", () => refusal("error.500.send_failed", 500)],
    ["the call is refused", () => refusal("error.403.forbidden", 403)],
    ["too many codes were asked for", () => refusal("error.429.rate_limit", 429, { retry_after: 30 })],
  ])("%s: says so and lets the person go on", async (_name, request) => {
    const { left } = await openStep(serve({ request }));
    await waitFor(() => expect(document.querySelector(".ant-form-item-explain-error")).not.toBeNull());
    press("Not now");
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
  });

  it("confirms the phone of an account that has only one", async () => {
    const backend = serve({ user: testUser({ id: "u_new", email: null, phone: "+442079460958" }) });
    const left = vi.fn();
    render(panel(runtimeOn(), left));
    await signUp();
    await screen.findByText("Confirm your phone number");
    await enter();
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    expect(backend.calls[1]?.body).toEqual({ phone: "+442079460958", for_current_account: true });
  });
});

describe("a contact another account has confirmed", () => {
  it.each(["request", "verify"] as const)("at %s/: told that it is taken, the account stays", async (at) => {
    const backend = serve({ [at]: taken });
    const runtime = runtimeOn();
    const seen = new Set<string | undefined>();
    runtime.session.subscribe(() => seen.add(runtime.session.getState().user?.id));
    const { left } = await openStep(backend, runtime);
    if (at === "verify") await enter();
    await screen.findByText(/already registered to another account/);
    expect(left).not.toHaveBeenCalled();
    press("Not now");
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    expect([...seen]).toEqual(["u_new"]);
  });

  it("an answer for another account is never taken as the session", async () => {
    const { runtime, left } = await openStep(
      serve({ verify: () => HttpResponse.json({ ...authResponse(), user: testUser({ id: "u_other" }) }) })
    );
    await enter();
    await screen.findByText(/Your session ended/);
    expect(runtime.session.getState().user?.id).toBe("u_new");
    expect(left).not.toHaveBeenCalled();
    press("Sign in");
    await waitFor(() => expect(formShown()).toBe(true));
    expect(left).not.toHaveBeenCalled();
  });
});

describe.each([
  ["cookie", true, false],
  ["cookie", true, true],
  ["token", false, false],
  ["token", false, true],
] as const)("the answer to the code, %s mode (cookies %s), let through once given up: %s", (_mode, cookieMode, late) => {
  const OTHER = { ...authResponse(), user: testUser({ id: "u_b" }) };
  async function submitted(): Promise<Opened & { held: HeldVerify }> {
    const held = holdVerify({ late });
    const opened = await openStep(serve(), runtimeOn(memory(), cookieMode, held));
    await enter();
    await waitFor(() => expect(held.answered()).toBe(true));
    return { ...opened, held };
  }
  const arrive = async (held: HeldVerify): Promise<void> => {
    held.release();
    await settle();
    await settle();
  };

  it("after \"Not now\" and a sign-out: nobody is signed in, the leave stays the only one", async () => {
    const { runtime, left, held } = await submitted();
    press("Not now");
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    await settle();
    expect(held.aborted()).toBe(true);
    await act(() => runtime.session.logout());
    await arrive(held);
    expect(runtime.session.getState()).toMatchObject({ status: "anonymous", user: null });
    expect(left).toHaveBeenCalledTimes(1);
  });

  it("after \"Not now\", the same account signed in: the session it has stays", async () => {
    const { runtime, left, held } = await submitted();
    press("Not now");
    await settle();
    const before = runtime.session.getState();
    await arrive(held);
    expect(runtime.session.getState()).toBe(before);
    expect(left).toHaveBeenCalledTimes(1);
  });

  it("after a sign-out on the step: nobody is signed in, nobody leaves", async () => {
    const { runtime, left, held } = await submitted();
    await act(() => runtime.session.logout());
    expect(held.aborted()).toBe(true);
    await arrive(held);
    expect(runtime.session.getState().status).toBe("anonymous");
    expect(left).not.toHaveBeenCalled();
    expect(formShown()).toBe(true);
  });

  it.each(["with a sign-out", "in place"])("another account signed in meanwhile, %s: it stays", async (how) => {
    const { runtime, left, held } = await submitted();
    await act(async () => {
      if (how !== "in place") await runtime.session.logout();
      runtime.session.adopt(OTHER);
      await Promise.resolve();
    });
    expect(held.aborted()).toBe(true);
    await arrive(held);
    expect(runtime.session.getState().user?.id).toBe("u_b");
    expect(left).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("the page is left: nothing is taken", async () => {
    const { runtime, held } = await submitted();
    const before = runtime.session.getState();
    cleanup();
    await settle();
    expect(held.aborted()).toBe(true);
    await arrive(held);
    expect(runtime.session.getState()).toBe(before);
  });

  it("a renewal of the same session meanwhile: the answer is taken", async () => {
    const { runtime, left, held } = await submitted();
    await act(() => runtime.session.setTokens({ access: "acc_r", refresh: "ref_r" }));
    expect(held.aborted()).toBe(false);
    await arrive(held);
    expect(runtime.session.getState().user?.is_email_verified).toBe(true);
    expect(left).toHaveBeenCalledTimes(1);
  });
});

describe("no step", () => {
  it.each([
    ["a server before 0.58", { proof: undefined }],
    ["a server that sends no codes for the contact", { emailDoor: false }],
    ["a confirmed contact", { user: testUser({ id: "u_new", email: ADA, is_email_verified: true }) }],
    ["no contact", { user: testUser({ id: "u_new", email: null }) }],
  ] satisfies [string, Partial<Backend>][])("%s: the sign-up ends at once", async (_name, overrides) => {
    const backend = serve(overrides);
    const left = vi.fn();
    render(panel(runtimeOn(), left));
    await signUp();
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    await settle();
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(screen.getByText("Verified")).toBeDefined();
    expect(backend.calls.map((call) => call.path)).toEqual(["register"]);
  });

  it("a server that gives no session before the confirmation: its answer is shown on the form", async () => {
    serve();
    server.use(http.post(`${BASE}/password/register/`, () => refusal("error.403.forbidden", 403)));
    const left = vi.fn();
    render(panel(runtimeOn(), left));
    await signUp();
    await waitFor(() => expect(document.querySelector(".ant-alert-error")).not.toBeNull());
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(left).not.toHaveBeenCalled();
  });
});

describe("other ways into the form", () => {
  it("a guest who signs up gets the same step", async () => {
    const runtime = runtimeOn();
    runtime.session.adopt({ ...authResponse(), user: testUser({ id: "u_new", email: null, is_anonymous: true }) });
    const { left } = await openStep(serve(), runtime);
    await enter();
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
  });

  it("signed in as another account: the new one gets the step and leaves", async () => {
    const runtime = runtimeOn();
    runtime.session.adopt({ ...authResponse(), user: testUser({ id: "u_old" }) });
    const { left } = await openStep(serve(), runtime);
    expect(runtime.session.getState().user?.id).toBe("u_new");
    press("Not now");
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
  });
});

describe("the return path", () => {
  const assign = vi.fn();
  const original = window.location;
  beforeEach(() => {
    assign.mockClear();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        href: "https://app.example/sign-up?next=/invite/42",
        search: "?next=/invite/42",
        pathname: "/sign-up",
        origin: "https://app.example",
        assign,
      },
    });
  });
  afterEach(() => Object.defineProperty(window, "location", { configurable: true, value: original }));

  const page = (runtime: AuthRuntime): ReactElement =>
    wrap(runtime, <AuthPanel mode="light" variant="register" registrationAnchors={["password"]} />);

  it.each(["confirmed", "Not now"])("%s: ends where the sign-up was leading", async (exit) => {
    serve();
    render(page(runtimeOn()));
    await signUp();
    await screen.findByText(TITLE);
    await settle();
    expect(assign).not.toHaveBeenCalled();
    if (exit === "confirmed") await enter();
    else press(exit);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/invite/42"));
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it.each(["before", "after"])(
    "a reload on the step goes there without it, the session restored %s the panel is drawn",
    async (order) => {
      serve();
      const storage = memory();
      render(page(runtimeOn(storage)));
      await signUp();
      await screen.findByText(TITLE);
      await settle();
      cleanup();
      const reloaded = runtimeOn(storage);
      if (order === "before") await reloaded.session.restore();
      render(page(reloaded));
      await waitFor(() => expect(assign).toHaveBeenCalledWith("/invite/42"));
      await settle();
      expect(assign).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(TITLE)).toBeNull();
      expect(reloaded.session.getState().user).toMatchObject({ id: "u_new", is_email_verified: false });
    }
  );

  it("opened again on purpose after the step, the page stays", async () => {
    serve();
    const storage = memory();
    render(page(runtimeOn(storage)));
    await signUp();
    await screen.findByText(TITLE);
    press("Not now");
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    await settle();
    cleanup();
    const later = runtimeOn(storage);
    await later.session.restore();
    render(page(later));
    await waitFor(() => expect(formShown()).toBe(true));
    await settle();
    expect(assign).toHaveBeenCalledTimes(1);
  });
});

describe("one leave", () => {
  it("a new onAuthenticated on each render is not called again", async () => {
    serve();
    const runtime = runtimeOn();
    const left = vi.fn();
    const client = new QueryClient();
    const i18n = createI18n({ locale: "en" });
    registerAuthI18n(i18n);
    const page = (): ReactElement => (
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <AuthProvider runtime={runtime}>
            <AuthPanel
              mode="light"
              variant="register"
              registrationAnchors={["password"]}
              onAuthenticated={() => left()}
            />
          </AuthProvider>
        </I18nProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(page());
    await signUp();
    await screen.findByText(TITLE);
    press("Not now");
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    rerender(page());
    await settle();
    expect(left).toHaveBeenCalledTimes(1);
  });

  it("what a page load kept for another account is ignored", async () => {
    serve();
    window.localStorage.setItem(MARKER, JSON.stringify(`u_x ${window.location.pathname}`));
    const runtime = runtimeOn();
    runtime.session.adopt({ ...authResponse(), user: testUser({ id: "u_b" }) });
    const left = vi.fn();
    render(panel(runtime, left));
    await settle();
    await settle();
    expect(left).not.toHaveBeenCalled();
    expect(formShown()).toBe(true);
  });

  it("a sign-out after the panel is gone forgets the step", async () => {
    const { runtime } = await openStep();
    expect(window.localStorage.getItem(MARKER)).not.toBeNull();
    cleanup();
    await runtime.session.logout();
    await settle();
    expect(window.localStorage.getItem(MARKER)).toBeNull();
  });
});

describe("a skin of one's own", () => {
  it("<PasswordRegister> alone asks for nothing", async () => {
    const backend = serve();
    render(
      wrap(
        runtimeOn(),
        <PasswordRegister>
          {(bag) => (
            <button type="button" onClick={() => bag.register({ email: ADA, password: "correct horse" })}>
              {bag.state.step}
            </button>
          )}
        </PasswordRegister>
      )
    );
    fireEvent.click(screen.getByRole("button"));
    await screen.findByText("registered");
    await settle();
    expect(backend.calls.map((call) => call.path)).toEqual(["register"]);
  });

  it("adds the step with contactToConfirm and useContactConfirm; a double submit is one", async () => {
    const backend = serve();
    function Step({ contact }: { contact: ContactToConfirm }): ReactElement {
      const confirm = useContactConfirm(contact.channel, { sendTo: contact.value });
      return (
        <button
          type="button"
          onClick={() => {
            confirm.submitCode("123456");
            confirm.submitCode("123456");
          }}
        >
          {confirm.state.step}
        </button>
      );
    }
    function Page(): ReactElement {
      const caps = useCapabilities().data;
      return (
        <PasswordRegister>
          {({ state, register }) => {
            const contact = state.step === "registered" ? contactToConfirm(state.result.user, caps) : null;
            return contact ? (
              <Step contact={contact} />
            ) : (
              <button
                type="button"
                disabled={caps === undefined}
                onClick={() => register({ email: ADA, password: "correct horse" })}
              >
                {state.step}
              </button>
            );
          }}
        </PasswordRegister>
      );
    }
    render(wrap(runtimeOn(), <Page />));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(false));
    fireEvent.click(screen.getByRole("button"));
    fireEvent.click(await screen.findByText("codeSent"));
    await screen.findByText("confirmed");
    await settle();
    expect(screen.getByRole("button").textContent).toBe("confirmed");
    expect(backend.calls.map((call) => call.path)).toEqual(["register", "request", "verify"]);
  });
});
