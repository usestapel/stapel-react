/**
 * The signed-in step beside the contact that was entered: an account that is not
 * shown to have it is said to be another one, and no key press meant for the
 * form goes on as it.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthPanel } from "../src/default/index.js";
import { AuthProvider, createAuthRuntime, createOtpFlow, otpStage, registerAuthI18n } from "../src/index.js";
import type { OtpChannel, StapelUser } from "../src/index.js";
import { registerAuthI18nEs } from "../src/i18n/es.js";
import { registerAuthI18nRu } from "../src/i18n/ru.js";
import { BASE, authResponse, makeApi, testUser } from "./helpers.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const STEP = "auth-already-signed-in";
const MISMATCH = "auth-signed-in-mismatch";
const PHONE = "+12025550123";
const A = testUser({ id: "a", email: "Ann@App.example", phone: PHONE, is_phone_verified: true });
const B = testUser({ id: "b", email: "bob@app.example", phone: "+12025550199" });
const NOT_EMAIL = "This is not the address you entered";
const NOT_PHONE = "This is not the number you entered";
const UNKNOWN = "This may be another account";

type Me = () => Response | Promise<Response>;
const says = (user: StapelUser): Me => () => HttpResponse.json(user);
const fails: Me = () => HttpResponse.json({ error: "no" }, { status: 500 });
const refusal = (): Response =>
  HttpResponse.json({ localizable_error: "error.409.already_signed_in", error: "", params: {} }, { status: 409 });

interface Options {
  readonly channel?: OtpChannel;
  /** Whom the session holds. */
  readonly held?: StapelUser;
  readonly locale?: string;
  readonly cookieMode?: boolean;
  readonly dir?: "rtl";
}

/** Enter `typed` and reach the step; `answers`: what `me/` gives, the last one repeats. */
async function reach(typed: string, answers: readonly Me[], options: Options = {}) {
  const { channel = "email", held, locale = "en", cookieMode = true } = options;
  const axes = { email: channel === "email", phone: channel === "phone", password: false, oauth: [], sso: false };
  let reads = 0;
  server.use(
    http.get(`${BASE}/capabilities/`, () =>
      HttpResponse.json({
        registration: { ...axes, anonymous: false },
        login: { ...axes, qr: false, passkey: false, magic_link: false },
        methods: [{ id: channel, enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "" }],
      })
    ),
    http.post(`${BASE}/${channel}/request/`, refusal),
    http.get(`${BASE}/me/`, () => (answers[Math.min(reads++, answers.length - 1)] as Me)())
  );
  const runtime = createAuthRuntime({ baseUrl: BASE, cookieMode });
  if (held) runtime.session.adopt({ ...authResponse(), user: held });
  const i18n = createI18n({ locale });
  registerAuthI18n(i18n);
  registerAuthI18nRu(i18n);
  registerAuthI18nEs(i18n);
  const onAuthenticated = vi.fn();
  render(
    <div dir={options.dir}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <I18nProvider i18n={i18n}>
          <AuthProvider runtime={runtime}>
            <AuthPanel mode="light" onAuthenticated={onAuthenticated} />
          </AuthProvider>
        </I18nProvider>
      </QueryClientProvider>
    </div>
  );
  const field = await waitFor(() => {
    const input = document.querySelector<HTMLInputElement>("form input");
    if (input === null) throw new Error("no field yet");
    return input;
  });
  if (typed !== "") fireEvent.change(field, { target: { value: typed } });
  fireEvent.click(document.querySelector("form button[type=submit]") as Element);
  await screen.findByTestId(STEP);
  return { runtime, onAuthenticated, reads: () => reads };
}

const step = (): HTMLElement => screen.getByTestId(STEP);
const named = (): string | null | undefined => step().firstElementChild?.textContent;
const warning = (): string | null => screen.queryByTestId(MISMATCH)?.textContent ?? null;
/** "Continue" in any locale: the step's first button. */
const goOn = (): HTMLElement => step().querySelector("button") as HTMLElement;
/** Enter, as a browser takes it: it presses the button that has the focus, if one has. */
const enter = (): void => {
  if (document.activeElement instanceof HTMLButtonElement) fireEvent.click(document.activeElement);
};
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

describe("the account has another contact", () => {
  it.each<[string, OtpChannel, string, StapelUser | undefined, string]>([
    ["email, named from me/", "email", "ann@app.example", undefined, NOT_EMAIL],
    ["email, held by the session", "email", "ann@app.example", B, NOT_EMAIL],
    ["phone, named from me/", "phone", PHONE, undefined, NOT_PHONE],
    ["phone, held by the session", "phone", PHONE, B, NOT_PHONE],
  ])("%s: it is said, and only Continue itself goes on", async (_name, channel, typed, held, text) => {
    const t = await reach(typed, [says(B)], { channel, ...(held ? { held } : {}) });
    await waitFor(() => expect(named()).toBe("You are signed in as bob@app.example"));
    expect(warning()).toBe(text);
    // What was entered is not repeated.
    expect(step().textContent).not.toContain(typed);
    expect(document.activeElement).toBe(step());
    expect(step()).toBe(screen.getByRole("group", { name: "You are signed in as bob@app.example" }));
    expect(document.getElementById(step().getAttribute("aria-describedby") ?? "")?.textContent).toBe(text);
    enter();
    await settle();
    expect(t.onAuthenticated).not.toHaveBeenCalled();
    goOn().focus();
    enter();
    await waitFor(() => expect(t.onAuthenticated).toHaveBeenCalledTimes(1));
    expect(t.runtime.session.getState().user).toEqual(B);
  });

  it("going on as it leaves the pair of the account before", async () => {
    const t = await reach("ann@app.example", [says(B)], { held: A, cookieMode: false });
    expect(warning()).toBeNull();
    expect(document.activeElement).toBe(goOn());
    // The server names B: the focus leaves the button that was just pressed.
    enter();
    await waitFor(() => expect(warning()).toBe(NOT_EMAIL));
    expect(document.activeElement).toBe(step());
    enter();
    await settle();
    expect(t.onAuthenticated).not.toHaveBeenCalled();
    fireEvent.click(goOn());
    await waitFor(() => expect(t.onAuthenticated).toHaveBeenCalledTimes(1));
    expect(t.runtime.session.getState()).toMatchObject({ user: B, tokens: { access: "", refresh: "" } });
  });
});

it.each<[OtpChannel, string, Partial<StapelUser>, string]>([
  ["email", "ann@app.example", { email: null, phone: PHONE }, NOT_EMAIL],
  ["email", "ann@app.example", { email: "", phone: "" }, NOT_EMAIL],
  ["phone", PHONE, { email: "ann@app.example", phone: null }, NOT_PHONE],
  ["email", "ann@app.example", { email: "", phone: "", username: "" }, UNKNOWN],
])("%s: an account without one is another account", async (channel, typed, fields, text) => {
  await reach(typed, [says(A)], { channel, held: testUser(fields) });
  expect(warning()).toBe(text);
  expect(document.activeElement).toBe(step());
});

describe("the same contact, not shown to be verified", () => {
  const { is_email_verified: _email, is_phone_verified: _phone, ...unflagged } = A;
  it.each<[string, OtpChannel, string, StapelUser]>([
    ["an unverified email", "email", "ann@app.example", { ...A, is_email_verified: false }],
    ["an unverified phone", "phone", PHONE, { ...A, is_phone_verified: false }],
    ["an email without the flag", "email", "ann@app.example", unflagged as StapelUser],
    ["a phone without the flag", "phone", PHONE, unflagged as StapelUser],
    ["a username that is the email entered", "email", "ann@app.example", { ...A, email: null, phone: null, username: "ann@app.example" }],
  ])("%s: it may be another account, and Enter goes nowhere", async (_name, channel, typed, user) => {
    const t = await reach(typed, [says(user)], { channel, held: user });
    expect(warning()).toBe(UNKNOWN);
    expect(document.activeElement).toBe(step());
    enter();
    await settle();
    expect(t.onAuthenticated).not.toHaveBeenCalled();
    fireEvent.click(goOn());
    await waitFor(() => expect(t.onAuthenticated).toHaveBeenCalledTimes(1));
  });
});

describe("nobody is named yet", () => {
  it("it may be another account, and the first Enter goes nowhere", async () => {
    const t = await reach("ann@app.example", [fails, says(A)]);
    await waitFor(() => expect(t.reads()).toBe(1));
    expect(named()).toBe("You are signed in");
    expect(warning()).toBe(UNKNOWN);
    expect(document.activeElement).toBe(step());
    enter();
    await settle();
    expect(t.reads()).toBe(1);
  });

  it("the account entered, once it is named, gets the focus on Continue", async () => {
    await reach("ann@app.example", [says(A)]);
    await waitFor(() => expect(named()).toBe("You are signed in as Ann@App.example"));
    expect(warning()).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(goOn()));
  });

  it("the focus is left on Sign out where the person has put it", async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await reach("ann@app.example", [async () => (await held, HttpResponse.json(B))]);
    const signOut = screen.getByRole("button", { name: "Sign out" });
    signOut.focus();
    release();
    await waitFor(() => expect(warning()).toBe(NOT_EMAIL));
    expect(document.activeElement).toBe(signOut);
  });
});

it.each<[string, OtpChannel, string]>([
  ["the same email in another case", "email", " ANN@app.EXAMPLE "],
  ["the same phone with punctuation", "phone", "+1 (202) 555-0123"],
  ["nothing", "email", ""],
])("%s was entered: as before", async (_name, channel, typed) => {
  const t = await reach(typed, [says(A)], { channel, held: A });
  expect(warning()).toBeNull();
  expect(step().hasAttribute("aria-describedby")).toBe(false);
  expect(document.activeElement).toBe(goOn());
  enter();
  await waitFor(() => expect(t.onAuthenticated).toHaveBeenCalledTimes(1));
});

it.each([
  ["ru", "Вы ввели другой адрес", "Вы ввели другой номер", "Возможно, это другой аккаунт"],
  ["es", "No es la dirección que has introducido", "No es el número que has introducido", "Puede que sea otra cuenta"],
])("in %s", async (locale, email, phone, unknown) => {
  await reach("ann@app.example", [says(B)], { locale, held: B });
  expect(warning()).toBe(email);
  cleanup();
  await reach(PHONE, [says(B)], { locale, held: B, channel: "phone" });
  expect(warning()).toBe(phone);
  cleanup();
  await reach("ann@app.example", [fails], { locale });
  expect(warning()).toBe(unknown);
});

it("in a right-to-left page", async () => {
  await reach("ann@app.example", [says(B)], { held: B, dir: "rtl" });
  expect(warning()).toBe(NOT_EMAIL);
  expect(document.activeElement).toBe(step());
});

describe("without the default skin", () => {
  it.each<[OtpChannel, string, StapelUser, boolean]>([
    ["email", " ANN@app.example", A, false],
    ["email", "ann@app.example", B, true],
    ["phone", "+1 202-555-0123", A, false],
    ["phone", "+١ ٢٠٢ ٥٥٥ ٠١٢٣", A, false],
    ["phone", "abc", testUser({ phone: null }), true],
    ["email", "", B, false],
    ["email", "  ", B, false],
  ])("%s %s: the state says so", async (channel, typed, user, mismatch) => {
    server.use(http.post(`${BASE}/${channel}/request/`, refusal));
    const flow = createOtpFlow({
      api: makeApi(),
      session: { user: () => user, goOn: () => undefined, signOut: async () => undefined },
    });
    await flow.requestCode(channel, typed);
    const state = flow.machine.getState();
    expect(state).toMatchObject({ step: "alreadySignedIn", mismatch });
    expect(otpStage(state)).toMatchObject({ kind: "alreadySignedIn", mismatch });
  });
});
