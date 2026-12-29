/** A contact the account has and has not confirmed: said on its card, confirmed there with a code. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthProvider, createAuthRuntime, registerAuthI18n } from "../../src/index.js";
import type { AuthRuntime, OtpChannel, StapelUser } from "../../src/index.js";
import { AccountMenu, AuthenticatorChangePanel } from "../../src/default/index.js";
import { BASE, authResponse, capabilitiesDoc, testUser } from "../helpers.js";
import { cellNow } from "../codeCells.js";
import { holdVerify } from "../heldVerify.js";
import type { HeldVerify } from "../heldVerify.js";
import { typeText } from "../typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const ADA = "ada@mail.example";
const PHONE = "+442079460958";

function serve(user: StapelUser, doors = true, currentAccountProof = true): { calls: { path: string; body: unknown }[]; me: StapelUser } {
  const backend = { calls: [] as { path: string; body: unknown }[], me: user };
  const code = async (request: Request, path: string): Promise<Record<string, string>> => {
    const body = (await request.json()) as Record<string, string>;
    backend.calls.push({ path, body });
    return body;
  };
  server.use(
    http.get(`${BASE}/capabilities/`, () =>
      HttpResponse.json(
        capabilitiesDoc({ passkey: false, sso: false, email: doors, phone: doors, currentAccountProof }) as object
      )
    ),
    http.get(`${BASE}/me/`, () => HttpResponse.json(backend.me)),
    http.get(`${BASE}/:channel/change/delayed/status/`, () => HttpResponse.json({ has_pending_change: false })),
    http.post(`${BASE}/:channel/request/`, async ({ request }) => {
      await code(request, "request");
      return HttpResponse.json({ message: "sent", target: "•••" });
    }),
    http.post(`${BASE}/:channel/verify/`, async ({ request, params }) => {
      const body = await code(request, "verify");
      const channel = params["channel"] as OtpChannel;
      backend.me = { ...backend.me, [channel]: body[channel], [`is_${channel}_verified`]: true };
      return HttpResponse.json({ ...authResponse("MODIFIED"), user: backend.me });
    })
  );
  return backend;
}

function show(
  user: StapelUser,
  children: React.ReactElement,
  options: { cookieMode?: boolean; held?: HeldVerify } = {}
): AuthRuntime {
  const runtime = createAuthRuntime({
    baseUrl: BASE,
    bootstrapProbe: "off",
    cookieMode: options.cookieMode ?? true,
    ...(options.held && { fetch: options.held.fetch }),
  });
  runtime.session.adopt({ ...authResponse(), user });
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  return runtime;
}

const unconfirmed: Record<OtpChannel, StapelUser> = {
  email: testUser({ email: ADA, is_email_verified: false }),
  phone: testUser({ phone: PHONE, is_phone_verified: false }),
};
const NOTE = { email: "Email not confirmed", phone: "Phone number not confirmed" } as const;
const VALUE = { email: ADA, phone: PHONE } as const;

describe("the contact card", () => {
  it.each(["email", "phone"] as const)("says that the %s is not confirmed, and confirms it with one code", async (channel) => {
    const backend = serve(unconfirmed[channel]);
    show(unconfirmed[channel], <AuthenticatorChangePanel channel={channel} />);
    await screen.findByText(NOTE[channel]);
    fireEvent.click(screen.getByRole("button", { name: `Confirm ${channel}` }));
    typeText(await waitFor(() => cellNow(0)), "123456");
    await waitFor(() => expect(screen.queryByText(NOTE[channel])).toBeNull());
    await screen.findByRole("button", { name: `Change ${channel}` });
    expect(backend.calls).toEqual([
      { path: "request", body: { [channel]: VALUE[channel], for_current_account: true } },
      { path: "verify", body: { [channel]: VALUE[channel], code: "123456", for_current_account: true } },
    ]);
  });

  it("\"Change\" takes another address without a code to the unconfirmed one", async () => {
    const backend = serve(unconfirmed.email);
    show(unconfirmed.email, <AuthenticatorChangePanel channel="email" />);
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    const field = await screen.findByRole<HTMLInputElement>("textbox");
    expect(field.value).toBe(ADA);
    expect(backend.calls).toEqual([]);
    fireEvent.change(field, { target: { value: "ada.l@mail.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    typeText(await waitFor(() => cellNow(0)), "123456");
    await waitFor(() => expect(backend.me).toMatchObject({ email: "ada.l@mail.example", is_email_verified: true }));
  });

  it("a confirmed contact, or a server that does not say: no note", async () => {
    const user = testUser({ email: ADA });
    serve(user);
    show(user, <AuthenticatorChangePanel channel="email" />);
    await screen.findByRole("button", { name: "Change email" });
    expect(screen.queryByText(NOTE.email)).toBeNull();
    cleanup();
    const { is_email_verified: _flag, ...silent } = unconfirmed.email;
    serve(silent as StapelUser);
    show(silent as StapelUser, <AuthenticatorChangePanel channel="email" />);
    await screen.findByRole("button", { name: "Change email" });
    expect(screen.queryByText(NOTE.email)).toBeNull();
  });

  it("a server that does not keep codes to the account: no note, and \"Change\" is the change", async () => {
    serve(unconfirmed.email, true, false);
    show(unconfirmed.email, <AuthenticatorChangePanel channel="email" />);
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    await screen.findByText(/current email/i);
    expect(screen.queryByText(NOTE.email)).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe.each([
  ["cookie", true, false],
  ["cookie", true, true],
  ["token", false, false],
  ["token", false, true],
] as const)("the answer to the code on the card, %s mode (cookies %s), let through once given up: %s", (_mode, cookieMode, late) => {
  async function submitted(): Promise<{ held: HeldVerify; runtime: AuthRuntime }> {
    const held = holdVerify({ late });
    serve(unconfirmed.email);
    const runtime = show(unconfirmed.email, <AuthenticatorChangePanel channel="email" />, { cookieMode, held });
    fireEvent.click(await screen.findByRole("button", { name: "Confirm email" }));
    typeText(await waitFor(() => cellNow(0)), "123456");
    await waitFor(() => expect(held.answered()).toBe(true));
    return { held, runtime };
  }
  const arrive = (held: HeldVerify): Promise<void> =>
    act(async () => {
      held.release();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

  it.each(["on the page", "left"])("after a sign-out, the card %s: nobody is signed in", async (card) => {
    const { held, runtime } = await submitted();
    if (card === "left") cleanup();
    await act(() => runtime.session.logout());
    expect(held.aborted()).toBe(true);
    await arrive(held);
    expect(runtime.session.getState()).toMatchObject({ status: "anonymous", user: null });
  });

  it("another account signed in meanwhile: it stays", async () => {
    const { held, runtime } = await submitted();
    act(() => runtime.session.adopt({ ...authResponse(), user: testUser({ id: "u_b" }) }));
    expect(held.aborted()).toBe(true);
    await arrive(held);
    expect(runtime.session.getState().user?.id).toBe("u_b");
  });

  it("the card is left and opened again: the contact is read as confirmed", async () => {
    const { held, runtime } = await submitted();
    cleanup();
    await arrive(held);
    expect(runtime.session.getState().user?.is_email_verified).toBe(false);
    show(unconfirmed.email, <AuthenticatorChangePanel channel="email" />);
    await screen.findByRole("button", { name: "Change email" });
    await waitFor(() => expect(screen.queryByText(NOTE.email)).toBeNull());
  });
});

describe.each(["after a sign-out", "in place"])("another account signs in %s, the card stays on the page", (how) => {
  const BEA = testUser({ id: "u_b", email: "bea@mail.example", is_email_verified: false });
  async function signIn(runtime: AuthRuntime, backend: { me: StapelUser }): Promise<void> {
    if (how === "after a sign-out") await act(() => runtime.session.logout());
    backend.me = BEA;
    await act(async () => {
      runtime.session.adopt({ ...authResponse(), user: BEA });
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
  }
  /** The card as it opens for an account that has done nothing on it. */
  async function untouched(): Promise<void> {
    await screen.findByText(NOTE.email);
    await screen.findByRole("button", { name: "Confirm email" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(/Your session ended/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    expect((await screen.findByRole<HTMLInputElement>("textbox")).value).toBe(BEA.email);
  }

  it("the one before had confirmed: the new one is told and asked for its own", async () => {
    const backend = serve(unconfirmed.email);
    const runtime = show(unconfirmed.email, <AuthenticatorChangePanel channel="email" />);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm email" }));
    typeText(await waitFor(() => cellNow(0)), "123456");
    await waitFor(() => expect(screen.queryByText(NOTE.email)).toBeNull());
    await signIn(runtime, backend);
    await untouched();
    expect(backend.calls.map((call) => call.path)).toEqual(["request", "verify"]);
  });

  it("a code could not be sent to the address typed: it is not shown to the new one", async () => {
    const backend = serve(unconfirmed.email);
    server.use(
      http.post(`${BASE}/email/request/`, () =>
        HttpResponse.json({ error: "error.500.send_failed", localizable_error: "error.500.send_failed", params: {} }, { status: 500 })
      )
    );
    const runtime = show(unconfirmed.email, <AuthenticatorChangePanel channel="email" />);
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "typed@mail.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByText("Failed to send verification code");
    await signIn(runtime, backend);
    expect(screen.queryByText("Failed to send verification code")).toBeNull();
    await untouched();
  });

  it("an address was typed and not sent: it is not shown to the new one", async () => {
    const backend = serve(unconfirmed.email);
    const runtime = show(unconfirmed.email, <AuthenticatorChangePanel channel="email" />);
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "typed@mail.example" } });
    await signIn(runtime, backend);
    await untouched();
  });

  it("a code was asked for: the new one starts over", async () => {
    const backend = serve(unconfirmed.email);
    const runtime = show(unconfirmed.email, <AuthenticatorChangePanel channel="email" />);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm email" }));
    await waitFor(() => cellNow(0));
    if (how === "after a sign-out") {
      await act(() => runtime.session.logout());
      expect(screen.getByText(/Your session ended/)).toBeDefined();
    }
    await signIn(runtime, backend);
    await untouched();
  });

  it("the change of a confirmed email was open: it is closed", async () => {
    const ada = testUser({ email: ADA });
    const backend = serve(ada);
    const runtime = show(ada, <AuthenticatorChangePanel channel="email" />);
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    await screen.findByRole("button", { name: "Send code" });
    await signIn(runtime, backend);
    await untouched();
  });
});

describe("a delayed change under way", () => {
  it("only its banner is drawn, also for an unconfirmed contact", async () => {
    serve(unconfirmed.email);
    server.use(
      http.get(`${BASE}/email/change/delayed/status/`, () =>
        HttpResponse.json({
          has_pending_change: true,
          change_request_id: "c1",
          new_value_masked: "n***@mail.example",
          scheduled_at: "2030-01-10T00:00:00Z",
          days_remaining: 12,
          status: "pending",
        })
      )
    );
    show(unconfirmed.email, <AuthenticatorChangePanel channel="email" />);
    await screen.findByText(/n\*\*\*@mail\.example/);
    expect(screen.queryByText(NOTE.email)).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirm email" })).toBeNull();
  });
});

describe("the account menu", () => {
  const open = (): void => void fireEvent.click(screen.getByTestId("account-menu"));

  it("names an unconfirmed email and opens the account section", async () => {
    serve(unconfirmed.email);
    let opened = 0;
    show(unconfirmed.email, <AccountMenu onOpen={() => (opened += 1)} />);
    open();
    fireEvent.click(await screen.findByText(NOTE.email));
    expect(opened).toBe(1);
  });

  it.each([
    ["confirmed elsewhere by now", { ...unconfirmed.email, is_email_verified: true }, true],
    ["on a server that sends no codes", unconfirmed.email, false],
  ] as const)("says nothing about an email %s", async (_name, me, doors) => {
    serve(me, doors);
    show(unconfirmed.email, <AccountMenu onOpen={() => undefined} />);
    open();
    await screen.findByText("Sign out");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(screen.queryByText(NOTE.email)).toBeNull();
  });
});
