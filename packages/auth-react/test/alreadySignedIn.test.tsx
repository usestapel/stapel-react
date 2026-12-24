/**
 * A sign-in code call answered 409 `error.409.already_signed_in`: the browser
 * is signed in to an account. The screen says which, and offers to go on as it
 * or to sign out.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthPanel } from "../src/default/index.js";
import {
  AuthProvider,
  createAuthRuntime,
  createOtpFlow,
  otpStage,
  PasswordlessLogin,
  registerAuthI18n,
} from "../src/index.js";
import type { AuthRuntime, OtpChannel, StapelUser } from "../src/index.js";
import { registerAuthI18nEs } from "../src/i18n/es.js";
import { registerAuthI18nRu } from "../src/i18n/ru.js";
import { BASE, authResponse, makeApi, testUser } from "./helpers.js";
import { cellNow, codeCells } from "./codeCells.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const SIGNED_IN = "error.409.already_signed_in";
const CONTACT: Record<OtpChannel, string> = { email: "typed@app.example", phone: "+12025550123" };
const ADA = testUser({ email: "ada@app.example" });
const TITLE = "auth-already-signed-in";

type Step = "request" | "verify";
interface Backend {
  /** Every call but `capabilities/`, in order. */
  readonly calls: string[];
  readonly bodies: Record<string, unknown>[];
  /** The answer of the refusing step; `null` = it succeeds. */
  refusal: string | null;
}

const refuse = (code: string, status = 409): Response =>
  HttpResponse.json({ status, localizable_error: code, error: "Refused.", params: {} }, { status });

function serve(channel: OtpChannel, step: Step, options: { me?: () => Response } = {}): Backend {
  const backend: Backend = { calls: [], bodies: [], refusal: SIGNED_IN };
  const axes = { email: channel === "email", phone: channel === "phone", password: false, oauth: [], sso: false };
  const answer = async (request: Request, at: Step, ok: object): Promise<Response> => {
    backend.calls.push(`${channel}/${at}`);
    backend.bodies.push((await request.json()) as Record<string, unknown>);
    return at === step && backend.refusal !== null ? refuse(backend.refusal) : HttpResponse.json(ok);
  };
  server.use(
    http.get(`${BASE}/capabilities/`, () =>
      HttpResponse.json({
        registration: { ...axes, anonymous: false },
        login: { ...axes, qr: false, passkey: false, magic_link: false },
        methods: [{ id: channel, enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "" }],
      })
    ),
    http.post(`${BASE}/${channel}/request/`, ({ request }) =>
      answer(request, "request", { message: "sent", target: "•••" })
    ),
    http.post(`${BASE}/${channel}/verify/`, ({ request }) => answer(request, "verify", authResponse())),
    http.get(`${BASE}/me/`, () => {
      backend.calls.push("me");
      return options.me?.() ?? HttpResponse.json(ADA);
    }),
    http.post(`${BASE}/logout/`, () => {
      backend.calls.push("logout");
      return HttpResponse.json({ status: "ok" });
    })
  );
  return backend;
}

function mount(user: StapelUser | null, locale = "en") {
  const runtime = createAuthRuntime({ baseUrl: BASE });
  if (user !== null) runtime.session.adopt({ ...authResponse(), user });
  const logout = vi.spyOn(runtime.session, "logout");
  const i18n = createI18n({ locale });
  registerAuthI18n(i18n);
  registerAuthI18nRu(i18n);
  registerAuthI18nEs(i18n);
  const onAuthenticated = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(["auth", "me"], user);
  const tree = (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>
          <AuthPanel mode="light" onAuthenticated={onAuthenticated} />
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  const view = render(tree);
  return { runtime, logout, onAuthenticated, queryClient, again: () => view.rerender(tree) };
}

async function field(): Promise<HTMLInputElement> {
  return waitFor(() => {
    const input = document.querySelector<HTMLInputElement>("form input");
    if (input === null) throw new Error("no field yet");
    return input;
  });
}

/** Enter the contact and go up to the step that is refused. */
async function reach(channel: OtpChannel, step: Step, contact = CONTACT[channel]): Promise<void> {
  fireEvent.change(await field(), { target: { value: contact } });
  fireEvent.click(document.querySelector<HTMLButtonElement>("form button[type=submit]") as HTMLButtonElement);
  if (step === "verify") {
    await enterCode();
  }
}

async function enterCode(): Promise<void> {
  await codeCells(6);
  for (const [at, digit] of [..."123456"].entries()) {
    fireEvent.input(cellNow(at), { target: { value: digit } });
  }
}

const press = (name: string): boolean => fireEvent.click(screen.getByRole("button", { name }));

const STEPS: [OtpChannel, Step][] = [
  ["email", "request"],
  ["email", "verify"],
  ["phone", "request"],
  ["phone", "verify"],
];

describe.each(STEPS)("%s, refused at the %s step", (channel, step) => {
  it("says who is signed in, with two actions and no error", async () => {
    serve(channel, step);
    mount(testUser({ email: "ada@app.example", phone: CONTACT.phone, is_phone_verified: true }));
    await reach(channel, step, channel === "email" ? "ada@app.example" : CONTACT.phone);
    expect((await screen.findByTestId(TITLE)).textContent).toContain("You are signed in as ada@app.example");
    expect(screen.getByRole("button", { name: "Continue" })).toBe(document.activeElement);
    expect(screen.getByRole("button", { name: "Sign out" })).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("Continue leaves as a sign-in does, once the server names the same account", async () => {
    const backend = serve(channel, step);
    const { runtime, logout, onAuthenticated } = mount(ADA);
    await reach(channel, step);
    await screen.findByTestId(TITLE);
    const calls = [...backend.calls];
    const before = runtime.session.getState();
    expect(onAuthenticated).not.toHaveBeenCalled();
    press("Continue");
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
    await screen.findByText("Verified");
    expect(onAuthenticated).toHaveBeenCalledTimes(1);
    expect(backend.calls).toEqual([...calls, "me"]);
    expect(runtime.session.getState()).toBe(before);
    expect(logout).not.toHaveBeenCalled();
  });

  it("Sign out ends the session once and goes back to the filled-in form", async () => {
    const backend = serve(channel, step);
    const { runtime, logout, onAuthenticated, queryClient, again } = mount(ADA);
    await reach(channel, step);
    await screen.findByTestId(TITLE);
    const signOut = screen.getByRole("button", { name: "Sign out" });
    fireEvent.click(signOut);
    fireEvent.click(signOut);
    const kept = await field();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(backend.calls.filter((call) => call === "logout")).toEqual(["logout"]);
    expect(runtime.session.getAccount()).toBe("none");
    // What was read for the account that left goes with it.
    expect(queryClient.getQueryData(["auth", "me"])).toBeUndefined();
    // The panel around it is drawn again without losing the form.
    again();
    expect(await field()).toBe(kept);

    backend.refusal = null;
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await codeCells(6);
    expect(backend.bodies.at(-1)).toEqual({ [channel]: CONTACT[channel], for_current_account: false });
    expect(onAuthenticated).not.toHaveBeenCalled();
    await enterCode();
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
  });

  it("the screen is the same for any contact that is not the account's", async () => {
    const drawn: string[] = [];
    const free = channel === "email" ? "free@app.example" : "+12025550188";
    for (const contact of [free, CONTACT[channel]]) {
      serve(channel, step);
      mount(testUser({ email: "ada@app.example", phone: "+12025550199" }));
      await reach(channel, step, contact);
      // Ids differ from one mount to the next.
      drawn.push((await screen.findByTestId(TITLE)).outerHTML.replace(/_r_\w+_/g, ""));
      cleanup();
    }
    expect(new Set(drawn).size).toBe(1);
  });

  it("another 409 is an error of its step", async () => {
    const backend = serve(channel, step);
    backend.refusal = "error.409.conflict";
    mount(ADA);
    await reach(channel, step);
    await waitFor(() => expect(document.body.textContent).toContain("Resource already exists"));
    expect(screen.queryByTestId(TITLE)).toBeNull();
    expect(screen.queryAllByRole("textbox").length).toBe(step === "verify" ? 6 : 1);
  });

  it("a guest signs in as before", async () => {
    const backend = serve(channel, step);
    backend.refusal = null;
    const { onAuthenticated } = mount(testUser({ is_anonymous: true, email: null }));
    await reach(channel, "verify");
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
    expect(backend.calls).toEqual([`${channel}/request`, `${channel}/verify`]);
    expect(backend.bodies.every((body) => !("for_current_account" in body))).toBe(true);
    expect(screen.queryByTestId(TITLE)).toBeNull();
  });
});

describe("the session holds one account and the cookies another", () => {
  const BOB = testUser({ id: "u_2", email: "bob@app.example" });
  const said = (): string | null | undefined => screen.getByTestId(TITLE).firstElementChild?.textContent;

  it("the server's account is shown before anybody goes on as it", async () => {
    serve("email", "request", { me: () => HttpResponse.json(BOB) });
    const { runtime, onAuthenticated, queryClient } = mount(ADA);
    await reach("email", "request");
    await screen.findByTestId(TITLE);
    expect(said()).toBe("You are signed in as ada@app.example");
    press("Continue");
    await waitFor(() => expect(said()).toBe("You are signed in as bob@app.example"));
    expect(onAuthenticated).not.toHaveBeenCalled();
    expect(runtime.session.getState().user).toEqual(ADA);
    press("Continue");
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
    expect(runtime.session.getState().user).toEqual(BOB);
    // What was read for the other account goes with it.
    expect(queryClient.getQueryData(["auth", "me"])).not.toEqual(ADA);
  });

  it("no answer about the account: nobody goes on", async () => {
    serve("email", "request", { me: () => refuse("error.500.internal", 500) });
    const { runtime, onAuthenticated } = mount(ADA);
    await reach("email", "request");
    await screen.findByTestId(TITLE);
    press("Continue");
    expect((await field()).value).toBe(CONTACT.email);
    expect(onAuthenticated).not.toHaveBeenCalled();
    expect(runtime.session.getState().user).toEqual(ADA);
  });
});

describe("an account this page does not know", () => {
  const said = async (): Promise<string | null | undefined> =>
    (await screen.findByTestId(TITLE)).firstElementChild?.textContent;

  it.each<[string, StapelUser | null]>([
    ["nobody", null],
    ["a guest", testUser({ id: "g", username: "guest_1", email: null, is_anonymous: true })],
  ])("%s here: named from me/, and nothing is adopted before Continue", async (_name, user) => {
    const backend = serve("email", "request");
    const { runtime, onAuthenticated } = mount(user);
    await reach("email", "request");
    await waitFor(async () => expect(await said()).toBe("You are signed in as ada@app.example"));
    expect(backend.calls).toEqual(["email/request", "me"]);
    expect(runtime.session.getState().user).toEqual(user);
    expect(onAuthenticated).not.toHaveBeenCalled();
    press("Continue");
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
    await screen.findByText("Verified");
    expect(onAuthenticated).toHaveBeenCalledTimes(1);
    expect(backend.calls).toEqual(["email/request", "me", "me"]);
    expect(runtime.session.getState().user).toEqual(ADA);
  });

  it.each<[string, Partial<StapelUser>, string]>([
    ["the phone", { email: null, phone: "+12025550199" }, "You are signed in as +12025550199"],
    ["the phone beside an empty email", { email: "", phone: "+12025550199" }, "You are signed in as +12025550199"],
    ["the username", { email: "", phone: null, username: "ada" }, "You are signed in as ada"],
    ["nothing, when every field is empty", { email: "", phone: "", username: "" }, "You are signed in"],
  ])("is named by %s", async (_name, fields, text) => {
    const backend = serve("email", "request", { me: () => HttpResponse.json(testUser(fields)) });
    mount(null);
    await reach("email", "request");
    await screen.findByTestId(TITLE);
    await waitFor(() => expect(backend.calls).toContain("me"));
    await waitFor(async () => expect(await said()).toBe(text));
  });

  it("is not named when me/ gives no answer", async () => {
    const backend = serve("email", "request", { me: () => refuse("error.500.internal", 500) });
    mount(null);
    await reach("email", "request");
    await waitFor(() => expect(backend.calls).toContain("me"));
    expect(await said()).toBe("You are signed in");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeDefined();
  });

  it("another account by the time of Continue is named first", async () => {
    let user = ADA;
    serve("email", "request", { me: () => HttpResponse.json(user) });
    const { runtime, onAuthenticated } = mount(null);
    await reach("email", "request");
    await waitFor(async () => expect(await said()).toBe("You are signed in as ada@app.example"));
    user = testUser({ id: "u_2", email: "bob@app.example" });
    press("Continue");
    await waitFor(async () => expect(await said()).toBe("You are signed in as bob@app.example"));
    expect(onAuthenticated).not.toHaveBeenCalled();
    expect(runtime.session.getState().user).toBeNull();
    press("Continue");
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
  });

  it("signed out elsewhere meanwhile: back to the form", async () => {
    serve("email", "request", { me: () => HttpResponse.json(testUser({ is_anonymous: true })) });
    const { onAuthenticated } = mount(null);
    await reach("email", "request");
    await screen.findByTestId(TITLE);
    press("Continue");
    expect((await field()).value).toBe(CONTACT.email);
    expect(onAuthenticated).not.toHaveBeenCalled();
  });

  it("no answer to Continue: the form says so and keeps what was entered", async () => {
    serve("email", "request", { me: () => refuse("error.500.internal", 500) });
    const { onAuthenticated } = mount(null);
    await reach("email", "request");
    await screen.findByTestId(TITLE);
    press("Continue");
    expect((await field()).value).toBe(CONTACT.email);
    await waitFor(() => expect(document.body.textContent).toContain("Something went wrong"));
    expect(onAuthenticated).not.toHaveBeenCalled();
  });
});

it.each([
  ["ru", "Вы вошли как ada@app.example", "Продолжить", "Выйти"],
  ["es", "Has iniciado sesión como ada@app.example", "Continuar", "Cerrar sesión"],
])("in %s", async (locale, said, goOn, signOut) => {
  serve("email", "request");
  mount(ADA, locale);
  await reach("email", "request");
  expect((await screen.findByTestId(TITLE)).firstElementChild?.textContent).toBe(said);
  expect(screen.getByRole("button", { name: goOn })).toBeDefined();
  expect(screen.getByRole("button", { name: signOut })).toBeDefined();
});

describe("without the default skin", () => {
  function headless(runtime: AuthRuntime, onContinue: () => void) {
    return (
      <AuthProvider runtime={runtime}>
        <PasswordlessLogin onContinue={onContinue}>
          {({ state, requestCode, continueSignedIn, signOut }) => (
            <>
              <button onClick={() => requestCode("email", "typed@app.example")}>request</button>
              <button onClick={continueSignedIn}>continue</button>
              <button onClick={signOut}>sign out</button>
              <output>{state.step}</output>
            </>
          )}
        </PasswordlessLogin>
      </AuthProvider>
    );
  }

  it("needs no query client; both actions do nothing outside the state", async () => {
    const backend = serve("email", "request");
    const runtime = createAuthRuntime({ baseUrl: BASE });
    runtime.session.adopt({ ...authResponse(), user: ADA });
    const onContinue = vi.fn();
    render(headless(runtime, onContinue));
    fireEvent.click(screen.getByText("continue"));
    fireEvent.click(screen.getByText("sign out"));
    expect(screen.getByRole("status").textContent).toBe("idle");
    fireEvent.click(screen.getByText("request"));
    await screen.findByText("alreadySignedIn");
    fireEvent.click(screen.getByText("sign out"));
    await screen.findByText("idle");
    fireEvent.click(screen.getByText("request"));
    await screen.findByText("alreadySignedIn");
    fireEvent.click(screen.getByText("continue"));
    await screen.findByText("continued");
    expect(onContinue).toHaveBeenCalledTimes(1);
    // The second request finds nobody in the session, so `me/` names the account and Continue asks again.
    expect(backend.calls).toEqual(["email/request", "logout", "email/request", "me", "me"]);
  });

  it("a flow made without `session` reports it as an ordinary error", async () => {
    serve("email", "request");
    const flow = createOtpFlow({ api: makeApi() });
    await flow.requestCode("email", "typed@app.example");
    expect(flow.machine.getState()).toMatchObject({ step: "requestError", error: { code: SIGNED_IN, status: 409 } });
  });

  it("otpStage: the two steps", () => {
    const state = { step: "alreadySignedIn", channel: "email", value: "a", user: ADA } as const;
    expect(otpStage(state)).toEqual({ kind: "alreadySignedIn", user: ADA, pending: undefined });
    expect(otpStage({ ...state, pending: "signOut" })).toMatchObject({ pending: "signOut" });
    expect(otpStage({ step: "continued" })).toEqual({ kind: "authenticated" });
  });
});
