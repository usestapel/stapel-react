/** A signed-out sign-in panel with an email and a phone tab, for entry scenarios. */
import { configure, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { SetupServer } from "msw/node";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { CreateAuthRuntimeOptions } from "../src/model/runtime.js";
import { AuthProvider } from "../src/headless/AuthProvider.js";
import { registerAuthI18n } from "../src/i18n/keys.js";
import { AuthPanel } from "../src/default/index.js";
import { BASE } from "./helpers.js";

configure({ asyncUtilTimeout: 3_000 });

export type RuntimeExtras = Partial<CreateAuthRuntimeOptions>;

function method(id: string, order: number): Record<string, unknown> {
  return { id, enabled: true, placement: "main", order, interaction: "inline", icon_svg: "", can_login: true, can_register: true };
}

function capabilities(codeLength: number): unknown {
  const axes = { phone: true, email: true, password: false, oauth: [], sso: false };
  return {
    registration: { ...axes, anonymous: false },
    login: { ...axes, qr: false, passkey: false, magic_link: false },
    mfa: { totp: true, passkey: false },
    otp: {
      email_code_length: codeLength,
      phone_code_length: codeLength,
      totp_code_length: 6,
      resend_cooldown_seconds: 30,
    },
    methods: [method("phone", 0), method("email", 1)],
  };
}

export function wrap(children: ReactNode, extras: RuntimeExtras = {}): ReactElement {
  const runtime = createAuthRuntime({ baseUrl: BASE, ...extras });
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

/** What the panel put on the wire. */
export interface Wire {
  readonly requested: unknown[];
  readonly verified: unknown[];
}

/** What the person entered: every call of this panel also says it is a sign-in. */
async function entered(request: Request): Promise<unknown> {
  const { for_current_account: current, ...body } = (await request.json()) as Record<string, unknown>;
  if (current !== false) throw new Error("not marked as a sign-in");
  return body;
}

export function serve(
  server: SetupServer,
  options: { codeLength?: number; verify?: () => Response } = {}
): Wire {
  const wire: Wire = { requested: [], verified: [] };
  server.use(
    http.get(`${BASE}/capabilities/`, () => HttpResponse.json(capabilities(options.codeLength ?? 6) as object)),
    http.post(`${BASE}/:channel/request/`, async ({ request }) => {
      wire.requested.push(await entered(request));
      return HttpResponse.json({ target: "•••", resend_cooldown_seconds: 30 });
    }),
    http.post(`${BASE}/:channel/verify/`, async ({ request }) => {
      wire.verified.push(await entered(request));
      return (
        options.verify?.() ??
        HttpResponse.json(
          { status: 400, error: "error.400.invalid_code", localizable_error: "Wrong code.", params: {} },
          { status: 400 }
        )
      );
    })
  );
  return wire;
}

/** Mount the panel and return the phone tab's field. */
export async function openPhone(extras: RuntimeExtras = {}): Promise<HTMLInputElement> {
  render(wrap(<AuthPanel mode="light" />, extras));
  await screen.findByRole("tab", { name: "Phone" });
  return phoneField();
}

export async function phoneField(): Promise<HTMLInputElement> {
  return waitFor(() => {
    const field = document.querySelector<HTMLInputElement>("form input");
    if (field === null) throw new Error("no phone field yet");
    return field;
  });
}

export function submit(): void {
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
}

export { codeCells } from "./codeCells.js";
