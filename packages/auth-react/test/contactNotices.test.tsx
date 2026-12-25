/**
 * What the server tells an account about its contacts: one just proven was
 * removed from another account (said once), or one was removed from this
 * account and has to be confirmed again. An older backend sends neither field.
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
  authUrls,
  contactsToConfirm,
  createAuthRuntime,
  createOAuthFlow,
  registerAuthI18n,
  useContactReleasedNotice,
  useContactsToConfirm,
} from "../src/index.js";
import type { AuthRuntime, OtpChannel, StapelUser } from "../src/index.js";
import { ContactReleasedNotice } from "../src/default/ContactReleasedNotice.js";
import { AuthPanel } from "../src/default/index.js";
import { OtpPanel } from "../src/default/panels.js";
import { SecuritySettings } from "../src/default/SecuritySettings.js";
import { AuthenticatorChangePanel } from "../src/default/security/AuthenticatorChangePanel.js";
import { registerAuthI18nEs } from "../src/i18n/es.js";
import { registerAuthI18nRu } from "../src/i18n/ru.js";
import { BASE, authResponse, capabilitiesDoc, testUser } from "./helpers.js";
import { cellNow, cellsNow } from "./codeCells.js";
import { enterValue, typeText } from "./typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  window.history.replaceState(null, "", "/");
});
afterAll(() => server.close());

const FLAG = "contact_released_from_another_account";
const RELEASED = 
  "This email or phone was listed in another account without confirmation. If that account is yours, sign in there the way you used before and add the contact again.";
const CHANNELS = ["email", "phone"] as const;
/** What the response carries, and whether the notice follows. */
const FLAGS = [
  ["true", { [FLAG]: true }, true],
  ["false", { [FLAG]: false }, false],
  ["absent", {}, false],
] as const;

function memoryStorage(): PersistStorage {
  const map = new Map<string, unknown>();
  return {
    get: (key: string) => Promise.resolve(map.get(key)),
    set: (key: string, value: unknown) => {
      map.set(key, value);
      return Promise.resolve();
    },
    del: (key: string) => {
      map.delete(key);
      return Promise.resolve();
    },
    keys: () => Promise.resolve([...map.keys()]),
  } as PersistStorage;
}

function runtimeOf(storage?: PersistStorage): AuthRuntime {
  return createAuthRuntime({
    baseUrl: BASE,
    bootstrapProbe: "always",
    ...(storage ? { storage } : {}),
  });
}

function wrap(runtime: AuthRuntime, children: ReactNode, client = newClient(), locale = "en"): ReactElement {
  const i18n = createI18n({ locale });
  registerAuthI18n(i18n);
  if (locale === "ru") registerAuthI18nRu(i18n);
  if (locale === "es") registerAuthI18nEs(i18n);
  return (
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

function newClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
}

interface Account {
  /** `undefined` = the field is not sent. */
  lists: readonly string[] | undefined;
  email: string | null;
  phone: string | null;
  meReads: number;
}

function user(account: Account): StapelUser {
  return testUser({
    email: account.email,
    phone: account.phone,
    ...(account.lists !== undefined ? { contacts_to_confirm: account.lists as OtpChannel[] } : {}),
  });
}

/** Nobody signed in by cookie; both contact doors open. */
function serve(overrides: Partial<Account> = {}): Account {
  const account: Account = {
    lists: undefined,
    email: "ada@example.com",
    phone: "+442079460958",
    meReads: 0,
    ...overrides,
  };
  server.use(
    http.get(`${BASE}/capabilities/`, () =>
      HttpResponse.json(
        capabilitiesDoc({ passkey: false, sso: false, email: true, phone: true, totp: false }) as object
      )
    ),
    http.get(`${BASE}/me/`, () => {
      account.meReads += 1;
      return HttpResponse.json(user(account));
    }),
    http.post(`${BASE}/token/refresh/`, () =>
      HttpResponse.json({ localizable_error: "error.401.refresh_revoked" }, { status: 401 })
    ),
    http.get(`${BASE}/:channel/change/delayed/status/`, () =>
      HttpResponse.json({ has_pending_change: false })
    ),
    http.get(`${BASE}/password/methods/`, () => HttpResponse.json({ methods: [], has_password: false })),
    http.get(`${BASE}/sessions/`, () => HttpResponse.json([])),
    http.get(`${BASE}/verification/preferences/`, () => HttpResponse.json({ preferences: [] })),
    http.get(`${BASE}/security/audit/`, () => HttpResponse.json({ results: [], count: 0, next: null }))
  );
  return account;
}

function enter(code: string): void {
  typeText(cellNow(0), code);
}

async function expectReleased(shown: boolean): Promise<void> {
  if (shown) await screen.findByText(RELEASED);
  await settle();
  expect(screen.queryAllByText(RELEASED).length).toBe(shown ? 1 : 0);
}

describe.each(FLAGS)("the released-contact flag %s", (_name, flag, shown) => {
  it.each(CHANNELS)("in a %s confirmation", async (channel) => {
    serve();
    server.use(
      http.post(`${BASE}/${channel}/request/`, () =>
        HttpResponse.json({ message: "sent", target: "n***" })
      ),
      http.post(`${BASE}/${channel}/verify/`, () => HttpResponse.json({ ...authResponse(), ...flag }))
    );
    render(
      wrap(
        runtimeOf(),
        <>
          <ContactReleasedNotice />
          <OtpPanel channel={channel} />
        </>
      )
    );
    await settle();
    enterValue(
      screen.getByRole<HTMLInputElement>("textbox"),
      channel === "email" ? "new@example.com" : "+442079460000"
    );
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await waitFor(() => cellNow(0));
    enter("123456");
    // The success is there either way.
    await screen.findByText("Verified");
    await expectReleased(shown);
  });

  it("in an OAuth token sign-in", async () => {
    serve();
    server.use(
      http.post(`${BASE}/oauth/login/`, () => HttpResponse.json({ ...authResponse(), ...flag }))
    );
    const runtime = runtimeOf();
    render(wrap(runtime, <ContactReleasedNotice />));
    await settle();
    const flow = createOAuthFlow({
      api: runtime.api,
      onAuthenticated: (result) => runtime.session.adopt(result),
    });
    await act(() => flow.exchange("google", "token"));
    expect(flow.machine.getState().step).toBe("authenticated");
    await expectReleased(shown);
  });

  it("in a login-grant exchange", async () => {
    serve();
    server.use(
      http.post(`${BASE}/grant/exchange/`, () => HttpResponse.json({ ...authResponse(), ...flag }))
    );
    const runtime = runtimeOf();
    render(wrap(runtime, <ContactReleasedNotice />));
    await settle();
    await act(async () => runtime.session.adopt(await runtime.api.exchangeLoginGrant("grant")));
    await expectReleased(shown);
  });

  it.each(["its own panel", "the settings page"])("in the instant change, on %s", async (place) => {
    serve();
    server.use(
      http.post(`${BASE}/email/change/instant/request-old/`, () =>
        HttpResponse.json({ message: "sent", target: "a***" })
      ),
      http.post(`${BASE}/email/change/instant/verify-old/`, () =>
        HttpResponse.json({ status: "OLD_VERIFIED", change_token: "ctk", expires_at: "2026-01-01T00:00:00Z" })
      ),
      http.post(`${BASE}/email/change/instant/request-new/`, () =>
        HttpResponse.json({ message: "sent", target: "n***" })
      ),
      http.post(`${BASE}/email/change/instant/verify-new/`, () =>
        HttpResponse.json({ ...authResponse("MODIFIED"), ...flag })
      )
    );
    render(
      wrap(
        runtimeOf(),
        place === "its own panel" ? (
          <>
            <AuthenticatorChangePanel channel="email" />
            <AuthenticatorChangePanel channel="phone" />
          </>
        ) : (
          <SecuritySettings />
        )
      )
    );
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    await screen.findByText("Enter the code sent to a***");
    enter("123456");
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    fireEvent.change(await screen.findByLabelText("New email"), { target: { value: "new@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code to new email" }));
    await screen.findByText("Enter the code sent to n***");
    enter("654321");
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByText("Your email has been changed.");
    await expectReleased(shown);
  });
});

describe("the OAuth redirect", () => {
  /** The redirect set the cookies: the refresh finds the session. */
  function signedIn(): void {
    server.use(
      http.post(`${BASE}/token/refresh/`, () => HttpResponse.json({ access: "a", refresh: "r" }))
    );
  }

  it.each([
    ["true", `?${FLAG}=true&auth_status=LOGGED_IN`, true],
    ["false", `?${FLAG}=false`, false],
    ["absent", "?auth_status=LOGGED_IN", false],
  ])("the parameter %s", async (_name, search, shown) => {
    serve();
    signedIn();
    window.history.replaceState(null, "", `/app${search}`);
    render(wrap(runtimeOf(), <ContactReleasedNotice />));
    await expectReleased(shown);
    expect(window.location.search).toBe(search.includes("auth_status") ? "?auth_status=LOGGED_IN" : "");
  });

  it("says nothing without a session", async () => {
    serve();
    window.history.replaceState(null, "", `/app?${FLAG}=true`);
    render(wrap(runtimeOf(), <ContactReleasedNotice />));
    await expectReleased(false);
  });

  it("survives leaving the page, and once dismissed stays away on a reload", async () => {
    serve();
    signedIn();
    const storage = memoryStorage();
    window.history.replaceState(null, "", `/login?${FLAG}=true`);
    render(wrap(runtimeOf(storage), <span />));
    await settle();
    cleanup();
    window.history.replaceState(null, "", "/app");
    render(wrap(runtimeOf(storage), <ContactReleasedNotice />));
    await expectReleased(true);
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await expectReleased(false);
    cleanup();
    render(wrap(runtimeOf(storage), <ContactReleasedNotice />));
    await expectReleased(false);
  });

  it("without a storage, a reload after the dismissal says nothing", async () => {
    serve();
    signedIn();
    window.history.replaceState(null, "", `/app?${FLAG}=true`);
    render(wrap(runtimeOf(), <ContactReleasedNotice />));
    fireEvent.click(await screen.findByRole("button", { name: "Got it" }));
    cleanup();
    render(wrap(runtimeOf(), <ContactReleasedNotice />));
    await expectReleased(false);
  });

  it("a new redirect is said again after an earlier dismissal", async () => {
    serve();
    signedIn();
    const storage = memoryStorage();
    const before = runtimeOf(storage);
    before.session.adopt({ ...authResponse(), [FLAG]: true });
    before.session.dismissContactReleased();
    await settle();
    window.history.replaceState(null, "", `/app?${FLAG}=true`);
    render(wrap(runtimeOf(storage), <ContactReleasedNotice />));
    await expectReleased(true);
  });

  it("takes only its own parameter off, and keeps the history state", async () => {
    serve();
    signedIn();
    const entries = window.history.length;
    window.history.replaceState({ key: "k1" }, "", `/app?a=1&${FLAG}=true&b=%2Fx#part`);
    render(wrap(runtimeOf(), <ContactReleasedNotice />));
    await expectReleased(true);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/app?a=1&b=%2Fx#part"
    );
    expect(window.history.state).toEqual({ key: "k1" });
    expect(window.history.length).toBe(entries);
  });

  it("restores without a window", async () => {
    serve();
    vi.stubGlobal("window", undefined);
    try {
      await runtimeOf().session.restore();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    [`https://app/after?${FLAG}=true`, "https://app/after"],
    [`https://app/after?a=1&${FLAG}=true#x`, "https://app/after?a=1#x"],
    [`https://app/after?${FLAG}=true&b=2`, "https://app/after?b=2"],
    ["https://app/after?a=1", "https://app/after?a=1"],
  ])("the next round trip from %s starts without it", (from, to) => {
    expect(authUrls("/auth").oauthAuthorize("google", from)).toBe(
      `/auth/oauth/google/authorize/?${new URLSearchParams({ redirect_uri: to }).toString()}`
    );
  });
});

describe("the released-contact notice in the session", () => {
  const released = { ...authResponse(), [FLAG]: true };

  it("stays through a token rotation, goes with another account and with a logout", async () => {
    serve();
    server.use(http.post(`${BASE}/logout/`, () => HttpResponse.json({})));
    const { session } = runtimeOf();
    session.adopt(released);
    expect(session.getState().contactReleased).toBe(true);
    await session.setTokens({ access: "a2", refresh: "r2" });
    expect(session.getState().contactReleased).toBe(true);
    session.adopt({ ...authResponse(), user: testUser({ id: "u_2" }) });
    expect(session.getState().contactReleased).toBeUndefined();
    session.adopt(released);
    await session.logout();
    session.adopt(authResponse());
    expect(session.getState().contactReleased).toBeUndefined();
  });

  it("a dismissal in an old tab leaves the newer session stored by another", async () => {
    serve();
    const storage = memoryStorage();
    const older = runtimeOf(storage).session;
    const newer = runtimeOf(storage).session;
    older.adopt(released);
    await settle();
    newer.adopt({ ...authResponse(), user: testUser({ id: "u_2" }) });
    await settle();
    older.dismissContactReleased();
    await settle();
    expect(older.getState().contactReleased).toBeUndefined();
    const { session } = runtimeOf(storage);
    await session.restore();
    expect(session.getState().user?.id).toBe("u_2");
  });

  it("a dismissal does not store a session that is gone", async () => {
    serve();
    const storage = memoryStorage();
    const { session } = runtimeOf(storage);
    session.adopt(released);
    await settle();
    await storage.del("stapel-auth:session");
    session.dismissContactReleased();
    await settle();
    expect(await storage.keys()).toEqual([]);
  });

  it("is there for a host's own skin", async () => {
    serve();
    const runtime = runtimeOf();
    let seen: ReturnType<typeof useContactReleasedNotice> | undefined;
    function Probe(): null {
      seen = useContactReleasedNotice();
      return null;
    }
    render(wrap(runtime, <Probe />));
    await settle();
    expect(seen?.visible).toBe(false);
    act(() => runtime.session.adopt(released));
    expect(seen?.visible).toBe(true);
    act(() => seen?.dismiss());
    expect(seen?.visible).toBe(false);
  });
});

describe("contacts to confirm again", () => {
  const text = (channel: OtpChannel): string =>
    `Your ${channel} was removed from this account. Add it again to confirm.`;

  it.each([
    ["the email", ["email"], ["email"]],
    ["the phone", ["phone"], ["phone"]],
    ["both", ["phone", "email"], ["email", "phone"]],
    ["none", [], []],
    ["an unknown kind", ["fax"], []],
    ["no such field", undefined, []],
  ])("%s: the settings page says so per kind", async (_name, lists, kinds) => {
    serve({ lists });
    render(wrap(runtimeOf(), <SecuritySettings />));
    await waitFor(() =>
      expect(document.querySelector('[data-testid="security-settings"] button')).not.toBeNull()
    );
    await settle();
    for (const channel of CHANNELS) {
      const said = kinds.includes(channel);
      expect(screen.queryAllByText(text(channel)).length).toBe(said ? 1 : 0);
      expect(screen.queryAllByRole("button", { name: `Confirm ${channel}` }).length).toBe(said ? 1 : 0);
      // A removed contact cannot be changed, only confirmed.
      expect(screen.queryAllByRole("button", { name: `Change ${channel}` }).length).toBe(said ? 0 : 1);
    }
    expect(screen.queryByText(RELEASED)).toBeNull();
  });

  it.each(CHANNELS)("confirming the %s puts it back and the notice goes", async (channel) => {
    const value = channel === "email" ? "ada@example.com" : "+442079460958";
    const account = serve({ lists: [channel], [channel]: null });
    const bodies: unknown[] = [];
    server.use(
      http.post(`${BASE}/token/refresh/`, () => HttpResponse.json({ access: "a", refresh: "r" })),
      http.post(`${BASE}/${channel}/request/`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ message: "sent", target: "a***" });
      }),
      http.post(`${BASE}/${channel}/verify/`, () => {
        account.lists = [];
        account[channel] = value;
        return HttpResponse.json({ ...authResponse("MODIFIED"), user: user(account) });
      })
    );
    render(wrap(runtimeOf(), <AuthenticatorChangePanel channel={channel} />));
    fireEvent.click(await screen.findByRole("button", { name: `Confirm ${channel}` }));
    enterValue(await screen.findByRole<HTMLInputElement>("textbox"), value);
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await waitFor(() => cellNow(0));
    enter("123456");
    await screen.findByRole("button", { name: `Change ${channel}` });
    expect(screen.queryByText(text(channel))).toBeNull();
    expect(cellsNow()).toEqual([]);
    expect(bodies).toEqual([expect.objectContaining({ [channel]: value })]);
  });

  it("the notice goes when me/ is read again without the kind", async () => {
    const account = serve({ lists: ["phone"], phone: null });
    const client = newClient();
    render(wrap(runtimeOf(), <AuthenticatorChangePanel channel="phone" />, client));
    await screen.findByText(text("phone"));
    account.lists = [];
    account.phone = "+442079460958";
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["auth", "me"] });
    });
    await waitFor(() => expect(screen.queryByText(text("phone"))).toBeNull());
    expect(screen.getByRole("button", { name: "Change phone" })).toBeDefined();
  });

  it("is there for a host's own skin, and asks nothing while disabled", async () => {
    const account = serve({ lists: ["phone"] });
    let on: readonly OtpChannel[] = [];
    let off: readonly OtpChannel[] = ["email"];
    function On(): null {
      on = useContactsToConfirm();
      return null;
    }
    function Off(): null {
      off = useContactsToConfirm(false);
      return null;
    }
    render(wrap(runtimeOf(), <Off />));
    await settle();
    expect(off).toEqual([]);
    expect(account.meReads).toBe(0);
    render(wrap(runtimeOf(), <On />));
    await waitFor(() => expect(on).toEqual(["phone"]));
    expect(contactsToConfirm(null)).toEqual([]);
    expect(contactsToConfirm(testUser())).toEqual([]);
  });
});

it("a refused return path gives way to the default target after Continue", async () => {
  serve();
  const email = { id: "email", enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "" };
  const doc = capabilitiesDoc({ passkey: false, sso: false, email: true, phone: false, totp: false });
  server.use(
    http.get(`${BASE}/capabilities/`, () => HttpResponse.json({ ...(doc as object), methods: [email] }))
  );
  window.history.replaceState(null, "", "/login?next=/%5Cother.example");
  const original = window.location;
  const assign = vi.fn();
  const { search, href, origin } = original;
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...original, search, href, origin, assign },
  });
  try {
    const runtime = runtimeOf();
    render(wrap(runtime, <AuthPanel mode="light" afterSignInHref="/home" />));
    await screen.findByRole("textbox");
    act(() => runtime.session.adopt({ ...authResponse(), [FLAG]: true }));
    const next = await screen.findByRole("button", { name: "Continue" });
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(next);
    await waitFor(() => expect(assign.mock.calls).toEqual([["/home"]]));
  } finally {
    Object.defineProperty(window, "location", { configurable: true, value: original });
  }
});

it.each([
  ["ru", /без подтверждения/, "Ваш номер телефона удалён из этого аккаунта. Добавьте его снова, чтобы подтвердить."],
  ["es", /sin confirmar/, "Tu teléfono se ha quitado de esta cuenta. Añádelo de nuevo para confirmarlo."],
])("both notices are localised in %s", async (locale, released, removed) => {
  serve({ lists: ["phone"] });
  const runtime = runtimeOf();
  render(wrap(runtime, <SecuritySettings />, newClient(), locale));
  await screen.findByText(removed);
  act(() =>
    runtime.session.adopt({ ...authResponse(), user: testUser({ contacts_to_confirm: ["phone"] }), [FLAG]: true })
  );
  await screen.findByText(released);
});
