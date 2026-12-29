/**
 * The contact card for every state of the contact: what it offers, and which
 * request each action sends. Paths and bodies are checked against the generated
 * contract. A change needs a value to prove; without one the server answers
 * `error.400.no_current_value`, so the card offers to add one instead.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthProvider, createAuthRuntime, registerAuthI18n } from "../../src/index.js";
import type { OtpChannel, StapelUser } from "../../src/index.js";
import type { components, paths } from "../../src/api/generated/schema.js";
import { registerAuthI18nEs } from "../../src/i18n/es.js";
import { registerAuthI18nRu } from "../../src/i18n/ru.js";
import { AuthenticatorChangePanel } from "../../src/default/security/AuthenticatorChangePanel.js";
import { BASE, authResponse, capabilitiesDoc, testUser } from "../helpers.js";
import { cellNow } from "../codeCells.js";
import { enterValue, typeText } from "../typing.js";

type Schemas = components["schemas"];
type Path = Extract<keyof paths, `/auth/api/v1/${OtpChannel}/${string}`>;

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const PREFIX = "/auth/api/v1";
const CHANNELS = ["email", "phone"] as const;
const VALUE = { email: "new@app.example", phone: "+442079460958" } as const;
const HELD = { email: "old@app.example", phone: "+442079460001" } as const;

const PATHS = {
  email: {
    request: "/auth/api/v1/email/request/",
    verify: "/auth/api/v1/email/verify/",
    old: "/auth/api/v1/email/change/instant/request-old/",
  },
  phone: {
    request: "/auth/api/v1/phone/request/",
    verify: "/auth/api/v1/phone/verify/",
    old: "/auth/api/v1/phone/change/instant/request-old/",
  },
} as const satisfies Record<OtpChannel, Record<string, Path>>;

const REQUEST = {
  email: { email: VALUE.email, for_current_account: true } satisfies Schemas["EmailAuthRequest"],
  phone: { phone: VALUE.phone, for_current_account: true } satisfies Schemas["PhoneAuthRequest"],
};
const VERIFY = {
  email: { ...REQUEST.email, code: "123456" } satisfies Schemas["EmailAuthVerify"],
  phone: { ...REQUEST.phone, code: "123456" } satisfies Schemas["PhoneAuthVerify"],
};

interface Call {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

const refusal = (code: string, status: number, params = {}): Response =>
  HttpResponse.json({ error: code, localizable_error: code, params }, { status });

interface Options {
  readonly user?: Partial<StapelUser>;
  readonly me?: () => Response;
  readonly caps?: Partial<Parameters<typeof capabilitiesDoc>[0]>;
  /** The answer of the next `request/` or `verify/`, once. */
  readonly refuse?: Partial<Record<"request" | "verify", () => Response>>;
  readonly locale?: string;
}

/** The card over a server that holds the account and answers as the contract says. */
function open(channel: OtpChannel, options: Options = {}): { calls: Call[] } {
  let user = testUser({ email: null, phone: null, ...options.user });
  const calls: Call[] = [];
  const refuse: Record<"request" | "verify", (() => Response) | undefined> = {
    request: options.refuse?.request,
    verify: options.refuse?.verify,
  };
  const held = (): boolean => Boolean(user[channel]);
  server.use(
    http.get(`${BASE}/capabilities/`, () =>
      HttpResponse.json(
        capabilitiesDoc({
          passkey: false,
          sso: false,
          email: true,
          phone: true,
          currentAccountProof: true,
          ...options.caps,
        }) as object
      )
    ),
    http.get(`${BASE}/me/`, () => options.me?.() ?? HttpResponse.json(user)),
    http.get(`${BASE}/:kind/change/delayed/status/`, () => HttpResponse.json({ has_pending_change: false })),
    http.post(`${BASE}/*`, async ({ request }) => {
      const path = new URL(request.url).pathname;
      const text = await request.text();
      const body = text === "" ? undefined : (JSON.parse(text) as Record<string, unknown>);
      calls.push({ method: request.method, path, body });
      if (path === PATHS[channel].old) {
        return held()
          ? HttpResponse.json({ message: "sent", target: "•••" })
          : refusal("error.400.no_current_value", 400);
      }
      const step = path === PATHS[channel].request ? "request" : "verify";
      const refused = refuse[step];
      refuse[step] = undefined;
      if (refused) return refused();
      if (step === "request") return HttpResponse.json({ message: "sent", target: "•••" });
      user = { ...user, [channel]: body?.[channel], contacts_to_confirm: [] };
      return HttpResponse.json({ ...authResponse("MODIFIED"), user });
    })
  );
  const runtime = createAuthRuntime({ baseUrl: BASE });
  if (options.me === undefined) runtime.session.adopt({ ...authResponse(), user });
  const i18n = createI18n({ locale: options.locale ?? "en" });
  registerAuthI18n(i18n);
  registerAuthI18nRu(i18n);
  registerAuthI18nEs(i18n);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>
          <AuthenticatorChangePanel channel={channel} />
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  return { calls };
}

const buttons = (): (string | null)[] => screen.queryAllByRole("button").map((button) => button.textContent);
const press = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name }));
};

async function send(channel: OtpChannel): Promise<void> {
  enterValue(await screen.findByRole<HTMLInputElement>("textbox"), VALUE[channel]);
  await press("Send code");
}

async function enterCode(): Promise<void> {
  typeText(await waitFor(() => cellNow(0)), "123456");
}

describe.each(CHANNELS)("%s", (channel) => {
  it.each([
    ["null", null],
    ["an empty string", ""],
  ])("none (%s): only Add, which confirms a value for this account", async (_name, none) => {
    const { calls } = open(channel, { user: { [channel]: none } });
    await screen.findByRole("button", { name: `Add ${channel}` });
    expect(buttons()).toEqual([`Add ${channel}`]);
    await press(`Add ${channel}`);
    await send(channel);
    await enterCode();
    await screen.findByRole("button", { name: `Change ${channel}` });
    expect(buttons()).toEqual([`Change ${channel}`]);
    expect(calls).toEqual([
      { method: "POST", path: PATHS[channel].request, body: REQUEST[channel] },
      { method: "POST", path: PATHS[channel].verify, body: VERIFY[channel] },
    ]);
  });

  it("held, not confirmed: Confirm sends a code to the value held", async () => {
    const { calls } = open(channel, { user: { [channel]: HELD[channel], [`is_${channel}_verified`]: false } });
    await screen.findByRole("button", { name: `Change ${channel}` });
    expect(buttons()).toEqual([`Confirm ${channel}`, `Change ${channel}`]);
    await press(`Confirm ${channel}`);
    await waitFor(() => cellNow(0));
    expect(calls).toEqual([
      { method: "POST", path: PATHS[channel].request, body: { ...REQUEST[channel], [channel]: HELD[channel] } },
    ]);
  });

  it.each([
    ["confirmed", true, {}],
    ["not confirmed on a server that cannot tie a code to the account", false, { currentAccountProof: false }],
  ])("held, %s: only Change, which proves the value held", async (_name, verified, caps) => {
    const { calls } = open(channel, {
      caps,
      user: { [channel]: HELD[channel], [`is_${channel}_verified`]: verified },
    });
    await screen.findByRole("button", { name: `Change ${channel}` });
    expect(buttons()).toEqual([`Change ${channel}`]);
    await press(`Change ${channel}`);
    await press("Send code");
    await waitFor(() => cellNow(0));
    expect(calls).toEqual([{ method: "POST", path: PATHS[channel].old, body: undefined }]);
  });

  it("removed by the server: only Confirm, with the same calls as Add", async () => {
    const { calls } = open(channel, { user: { contacts_to_confirm: [channel] } });
    await screen.findByRole("button", { name: `Confirm ${channel}` });
    expect(buttons()).toEqual([`Confirm ${channel}`]);
    await press(`Confirm ${channel}`);
    await send(channel);
    await enterCode();
    await screen.findByRole("button", { name: `Change ${channel}` });
    expect(calls.map((call) => call.body)).toEqual([REQUEST[channel], VERIFY[channel]]);
  });

  it("a guest is offered neither", async () => {
    open(channel, { user: { is_anonymous: true } });
    await screen.findByText(`Current ${channel}: —`);
    expect(buttons()).toEqual([]);
  });

  it("an account that cannot be read is offered neither, and the reason is said", async () => {
    open(channel, { me: () => refusal("error.500.internal", 500) });
    await screen.findByRole("alert");
    expect(buttons().filter((name) => /Add|Change/.test(name ?? ""))).toEqual([]);
  });

  it("a channel the server does not mount has no card", async () => {
    open(channel, { caps: { [channel]: false } });
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));
    expect(document.body.textContent).toBe("");
  });

  it("a taken value goes back to the filled-in field with the reason; another one goes on", async () => {
    const { calls } = open(channel, { refuse: { request: () => refusal(`error.409.${channel}_taken`, 409) } });
    await press(`Add ${channel}`);
    await send(channel);
    await waitFor(() => expect(document.querySelector(".ant-form-item-explain-error")?.textContent).toBeTruthy());
    expect(screen.getByRole<HTMLInputElement>("textbox").value).not.toBe("");
    await press("Send code");
    await waitFor(() => cellNow(0));
    expect(calls).toHaveLength(2);
  });

  it("a wrong code stays on the code step with the attempts left and a resend that waits", async () => {
    open(channel, {
      refuse: { verify: () => refusal("error.400.invalid_code_attempts", 400, { attempts_remaining: 2 }) },
    });
    await press(`Add ${channel}`);
    await send(channel);
    await enterCode();
    expect((await screen.findByRole("alert")).textContent).toContain("2");
    expect(document.body.textContent).toMatch(/Resend in \d+/);
    await enterCode();
    await screen.findByRole("button", { name: `Change ${channel}` });
  });

  it.each([
    ["ru", { email: "Добавить адрес эл. почты", phone: "Добавить номер телефона" }],
    ["es", { email: "Añadir correo electrónico", phone: "Añadir teléfono" }],
  ])("in %s", async (locale, label) => {
    open(channel, { locale });
    await waitFor(() => expect(buttons()).toHaveLength(1));
    expect(buttons()[0]?.toLowerCase()).toBe(label[channel].toLowerCase());
  });
});

it("the paths under test are the ones the runtime calls", () => {
  expect(new URL(BASE).pathname).toBe(PREFIX);
});
