/**
 * `credentials_removed`: what a sign-in removed from the account, said by its
 * answer (or its redirect) once. The session keeps it until it is dismissed; the
 * default skin has a text for the password, a host reads the whole list.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import {
  AuthProvider,
  PasswordChange,
  authUrls,
  createAuthRuntime,
  createOAuthFlow,
  registerAuthI18n,
  useCredentialsRemoved,
} from "../src/index.js";
import type { AuthRuntime, PasswordChangeBag } from "../src/index.js";
import { AuthPanel, ContactReleasedNotice, SecuritySettings } from "../src/default/index.js";
import { OtpPanel } from "../src/default/panels.js";
import { registerAuthI18nEs } from "../src/i18n/es.js";
import { registerAuthI18nRu } from "../src/i18n/ru.js";
import { BASE, authResponse, capabilitiesDoc, testUser } from "./helpers.js";
import { cellNow } from "./codeCells.js";
import { enterValue, typeText } from "./typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  window.history.replaceState(null, "", "/");
});
afterAll(() => server.close());

const PASSWORD =
  "The password of this account has been reset: this sign-in confirmed an email or phone that had not been confirmed before. Set a new password in settings.";
const CONTACT = /^This email or phone was listed in another account/;
const removed = { ...authResponse("LOGGED_IN"), credentials_removed: ["password"] };
const both = { ...removed, contact_released_from_another_account: true };

function memoryStorage(): PersistStorage {
  const map = new Map<string, unknown>();
  return {
    get: (key: string) => Promise.resolve(map.get(key)),
    set: (key: string, value: unknown) => Promise.resolve(void map.set(key, value)),
    del: (key: string) => Promise.resolve(void map.delete(key)),
    keys: () => Promise.resolve([...map.keys()]),
  } as PersistStorage;
}

function runtimeOf(storage?: PersistStorage): AuthRuntime {
  return createAuthRuntime({ baseUrl: BASE, bootstrapProbe: "always", ...(storage ? { storage } : {}) });
}

function wrap(runtime: AuthRuntime, children: ReactNode, locale = "en"): ReactElement {
  const i18n = createI18n({ locale });
  registerAuthI18n(i18n);
  if (locale === "ru") registerAuthI18nRu(i18n);
  if (locale === "es") registerAuthI18nEs(i18n);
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

const method = { enabled: true, placement: "main", interaction: "inline", icon_svg: "", can_login: true, can_register: true };

/** The backend; `session`: the cookies carry one. */
function serve(session = false): void {
  server.use(
    http.get(`${BASE}/capabilities/`, () =>
      HttpResponse.json({
        ...(capabilitiesDoc({ passkey: false, sso: false, email: true, phone: true, totp: false }) as object),
        methods: [{ ...method, id: "email", order: 0 }, { ...method, id: "phone", order: 1 }],
      })
    ),
    http.get(`${BASE}/me/`, () => HttpResponse.json(testUser())),
    http.get(`${BASE}/token/refresh/`, () =>
      session
        ? HttpResponse.json({ access: "a", refresh: "r" })
        : HttpResponse.json({ localizable_error: "error.401.refresh_revoked" }, { status: 401 })
    ),
    http.get(`${BASE}/:channel/change/delayed/status/`, () => HttpResponse.json({ has_pending_change: false })),
    http.get(`${BASE}/password/methods/`, () => HttpResponse.json({ methods: [], has_password: false })),
    http.get(`${BASE}/sessions/`, () => HttpResponse.json([])),
    http.get(`${BASE}/verification/preferences/`, () => HttpResponse.json({ preferences: [] })),
    http.get(`${BASE}/security/audit/`, () => HttpResponse.json({ results: [], count: 0, next: null }))
  );
}

/** A host's own skin: the raw list. */
function Raw(): ReactElement {
  const { credentials, dismiss } = useCredentialsRemoved();
  return (
    <button type="button" data-testid="raw" onClick={dismiss}>
      {credentials.join(",")}
    </button>
  );
}
const raw = (): string | null => screen.getByTestId("raw").textContent;
const press = (name: string): boolean => fireEvent.click(screen.getByRole("button", { name }));

describe("the answers that feed it", () => {
  it.each(["email", "phone"] as const)("a code sent by %s", async (channel) => {
    serve();
    server.use(
      http.post(`${BASE}/${channel}/request/`, () => HttpResponse.json({ message: "sent", target: "n***" })),
      http.post(`${BASE}/${channel}/verify/`, () => HttpResponse.json(removed))
    );
    render(wrap(runtimeOf(), <><ContactReleasedNotice /><Raw /><OtpPanel channel={channel} /></>));
    await settle();
    enterValue(screen.getByRole<HTMLInputElement>("textbox"), channel === "email" ? "new@app.example" : "+442079460000");
    press("Send code");
    await waitFor(() => cellNow(0));
    typeText(cellNow(0), "123456");
    await screen.findByText(PASSWORD);
    expect(raw()).toBe("password");
  });

  it("an OAuth token sign-in and a login grant", async () => {
    serve();
    server.use(
      http.post(`${BASE}/oauth/login/`, () => HttpResponse.json(removed)),
      http.post(`${BASE}/grant/exchange/`, () => HttpResponse.json(removed))
    );
    for (const signIn of [
      ({ api, session }: AuthRuntime) =>
        createOAuthFlow({ api, onAuthenticated: (result) => session.adopt(result) }).exchange("google", "token"),
      async ({ api, session }: AuthRuntime) => session.adopt(await api.exchangeLoginGrant("grant")),
    ]) {
      const runtime = runtimeOf();
      await signIn(runtime);
      expect(runtime.session.getState().credentialsRemoved).toEqual(["password"]);
    }
  });

  it.each([
    ["absent", {}],
    ["null", { credentials_removed: null }],
    ["empty", { credentials_removed: [] }],
  ])("%s: nothing is said", async (_name, field) => {
    serve();
    const runtime = runtimeOf();
    render(wrap(runtime, <><ContactReleasedNotice /><Raw /></>));
    await settle();
    act(() => runtime.session.adopt({ ...authResponse(), ...field }));
    expect(runtime.session.getState()).not.toHaveProperty("credentialsRemoved");
    expect(raw()).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a guest who signs in to an account", async () => {
    serve();
    const runtime = runtimeOf();
    render(wrap(runtime, <ContactReleasedNotice />));
    await settle();
    act(() => runtime.session.adopt({ ...authResponse(), user: testUser({ id: "guest", is_anonymous: true }) }));
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => runtime.session.adopt({ ...removed, status: "MERGED" }));
    expect(screen.getAllByText(PASSWORD).length).toBe(1);
  });
});

describe("the redirect of an OAuth, SSO or link sign-in", () => {
  it.each([
    ["?credentials_removed=password&auth_status=LOGGED_IN", "?auth_status=LOGGED_IN", "password", false],
    ["?a=1&credentials_removed=password%2Ctotp", "?a=1", "password,totp", false],
    ["?contact_released_from_another_account=true&credentials_removed=password", "", "password", true],
    ["?credentials_removed=password&a=1&contact_released_from_another_account=true", "?a=1", "password", true],
  ])("%s", async (search, left, list, contact) => {
    serve(true);
    window.history.replaceState(null, "", `/app${search}#part`);
    render(wrap(runtimeOf(), <><ContactReleasedNotice /><Raw /></>));
    await screen.findByText(PASSWORD);
    expect(raw()).toBe(list);
    expect(screen.queryAllByText(CONTACT).length).toBe(contact ? 1 : 0);
    expect(window.location.search + window.location.hash).toBe(`${left}#part`);
  });

  it("the next round trip starts without either parameter", () => {
    const to = (redirect: string): string | null =>
      new URL(authUrls("/auth").oauthAuthorize("google", redirect), "https://app.example").searchParams.get("redirect_uri");
    expect(to("/in?contact_released_from_another_account=true&credentials_removed=password")).toBe("/in");
    expect(to("/in?a=1&credentials_removed=password&b=2#x")).toBe("/in?a=1&b=2#x");
  });
});

describe("once", () => {
  it("is there on the next page, and once dismissed stays away on a reload", async () => {
    serve();
    const storage = memoryStorage();
    const login = runtimeOf(storage);
    login.session.adopt(removed);
    await settle();
    render(wrap(runtimeOf(storage), <ContactReleasedNotice />));
    await screen.findByText(PASSWORD);
    press("Got it");
    expect(screen.queryByText(PASSWORD)).toBeNull();
    await settle();
    cleanup();
    render(wrap(runtimeOf(storage), <><ContactReleasedNotice /><Raw /></>));
    await settle();
    expect(raw()).toBe("");
    expect(screen.queryByText(PASSWORD)).toBeNull();
  });

  it("stays through a token rotation, goes with another account and with a logout", async () => {
    serve();
    server.use(http.post(`${BASE}/logout/`, () => HttpResponse.json({})));
    const { session } = runtimeOf();
    session.adopt(removed);
    await session.setTokens({ access: "a2", refresh: "r2" });
    expect(session.getState().credentialsRemoved).toEqual(["password"]);
    session.adopt({ ...authResponse(), user: testUser({ id: "u_2" }) });
    expect(session.getState().credentialsRemoved).toBeUndefined();
    session.adopt(removed);
    await session.logout();
    session.adopt(authResponse());
    expect(session.getState().credentialsRemoved).toBeUndefined();
  });

  it("both dismissed in one step are both stored", async () => {
    serve();
    const storage = memoryStorage();
    const { session } = runtimeOf(storage);
    session.adopt(both);
    await settle();
    session.dismissContactReleased();
    session.dismissCredentialsRemoved();
    await settle();
    const next = runtimeOf(storage).session;
    await next.restore();
    expect(next.getState().user).not.toBeNull();
    expect(next.getState().contactReleased).toBeUndefined();
    expect(next.getState().credentialsRemoved).toBeUndefined();
  });

  it("goes when the password is set in the settings", async () => {
    serve();
    server.use(
      http.post(`${BASE}/password/change/otp/request/`, () => HttpResponse.json({ message: "sent", target: "a***" })),
      http.post(`${BASE}/password/change/otp/verify/`, () => HttpResponse.json({ message: "ok" }))
    );
    const runtime = runtimeOf();
    let bag: PasswordChangeBag | undefined;
    render(wrap(runtime, <><Raw /><PasswordChange>{(given) => ((bag = given), null)}</PasswordChange></>));
    await settle();
    act(() => runtime.session.adopt(removed));
    act(() => bag?.requestOtp("email"));
    await waitFor(() => expect(bag?.state.step).toBe("otpSent"));
    expect(raw()).toBe("password");
    act(() => bag?.submitOtp("123456", "new-password"));
    await waitFor(() => expect(bag?.state.step).toBe("changed"));
    expect(raw()).toBe("");
  });
});

describe("the default skin", () => {
  async function signedIn(children: ReactNode, answer: typeof removed = removed, locale = "en"): Promise<AuthRuntime> {
    serve();
    const runtime = runtimeOf();
    render(wrap(runtime, <><input aria-label="page" />{children}</>, locale));
    await settle();
    screen.getByLabelText("page").focus();
    act(() => runtime.session.adopt(answer));
    return runtime;
  }

  it("has no text for an unknown value, which a host reads", async () => {
    await signedIn(<><ContactReleasedNotice /><Raw /></>, { ...removed, credentials_removed: ["badge"] });
    expect(raw()).toBe("badge");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByTestId("raw"));
    expect(raw()).toBe("");
  });

  it("is one alert that leaves the focus on the page, with only the dismissal", async () => {
    await signedIn(<ContactReleasedNotice />);
    expect(screen.getAllByRole("alert").length).toBe(1);
    expect(document.activeElement).toBe(screen.getByLabelText("page"));
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Got it"]);
  });

  it("offers to set a password where the host says how, and goes with it", async () => {
    const onSetPassword = vi.fn();
    await signedIn(<ContactReleasedNotice onSetPassword={onSetPassword} />, both);
    press("Set a password");
    expect(onSetPassword).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(PASSWORD)).toBeNull();
    // The other notice has not been answered.
    expect(screen.getAllByText(CONTACT).length).toBe(1);
    expect(screen.queryByRole("button", { name: "Set a password" })).toBeNull();
  });

  it("next to the contact notice: that one first, each dismissed by itself", async () => {
    await signedIn(<ContactReleasedNotice />, both);
    const [first, second] = screen.getAllByRole("alert");
    expect(first?.textContent).toMatch(CONTACT);
    expect(second?.textContent).toContain(PASSWORD);
    fireEvent.click(screen.getAllByRole("button", { name: "Got it" })[0] as HTMLElement);
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent?.includes(PASSWORD))).toEqual([true]);
  });

  it("the settings page has it once", async () => {
    await signedIn(<SecuritySettings />);
    expect(screen.getAllByText(PASSWORD).length).toBe(1);
  });

  it.each([
    ["ru", /^Пароль этого аккаунта сброшен/, "Задать пароль"],
    ["es", /^La contraseña de esta cuenta se ha restablecido/, "Crear contraseña"],
  ])("in %s", async (locale, text, action) => {
    await signedIn(<ContactReleasedNotice onSetPassword={() => undefined} />, removed, locale);
    screen.getByText(text);
    screen.getByRole("button", { name: action });
  });
});

describe("the sign-in panel", () => {
  async function panel(props: { onSetPassword?: () => void }, answer: typeof removed = removed) {
    serve();
    const runtime = runtimeOf();
    const onAuthenticated = vi.fn();
    render(wrap(runtime, <AuthPanel mode="light" onAuthenticated={onAuthenticated} {...props} />));
    await screen.findByRole("tab", { name: "Email" });
    act(() => runtime.session.adopt(answer));
    return { runtime, onAuthenticated };
  }

  it("says both before it leaves, with one Continue", async () => {
    const { runtime, onAuthenticated } = await panel({}, both);
    expect(screen.getAllByRole("alert").length).toBe(2);
    expect(screen.getAllByRole("button").length).toBe(1);
    expect(onAuthenticated).not.toHaveBeenCalled();
    press("Continue");
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
    expect(runtime.session.getState().credentialsRemoved).toBeUndefined();
    expect(runtime.session.getState().contactReleased).toBeUndefined();
  });

  it("leaves by onSetPassword instead of onAuthenticated", async () => {
    const onSetPassword = vi.fn();
    const { runtime, onAuthenticated } = await panel({ onSetPassword });
    press("Set a password");
    await settle();
    expect(onSetPassword).toHaveBeenCalledTimes(1);
    expect(onAuthenticated).not.toHaveBeenCalled();
    expect(runtime.session.getState().credentialsRemoved).toBeUndefined();
  });

  it("does not wait for a value it has no text for", async () => {
    const { runtime, onAuthenticated } = await panel({}, { ...removed, credentials_removed: ["badge"] });
    expect(onAuthenticated).toHaveBeenCalledTimes(1);
    expect(runtime.session.getState().credentialsRemoved).toEqual(["badge"]);
  });
});
