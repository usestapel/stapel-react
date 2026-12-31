/** A capabilities endpoint the test answers when it likes, and the providers around a panel. */
import { http, HttpResponse } from "msw";
import type { SetupServer } from "msw/node";
import { render } from "@testing-library/react";
import type { RenderResult } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { AuthRuntime, CreateAuthRuntimeOptions } from "../src/model/runtime.js";
import { AuthProvider } from "../src/headless/AuthProvider.js";
import { registerAuthI18n } from "../src/i18n/keys.js";
import type { Capabilities as CapabilitiesDocument, StapelUser } from "../src/api/types.js";
import { BASE, testUser } from "./helpers.js";

export interface Lengths {
  readonly email?: unknown;
  readonly phone?: unknown;
  readonly totp?: unknown;
}

const method = (id: string, order: number, enabled = true): object => ({
  id, enabled, placement: "main", order, interaction: "inline", icon_svg: "", can_login: true, can_register: true,
});

/** The document of a server that signs in by email and phone; `otp: null` leaves the lengths out. */
export function document_(otp: Lengths | null = { email: 4, phone: 5, totp: 8 }, more: object = {}): object {
  const axes = { phone: true, email: true, password: true, oauth: [{ id: "example", name: "Example ID" }], sso: false };
  return {
    registration: { ...axes, anonymous: true },
    login: { ...axes, qr: false, passkey: false, magic_link: false },
    mfa: { totp: true, passkey: false },
    password: { management: true, reset: true },
    contact_proof: { current_account: true },
    contact_change: { delayed: false },
    methods: [method("email", 0), method("phone", 1), method("password", 2)],
    ...(otp && {
      otp: {
        email_code_length: otp.email,
        phone_code_length: otp.phone,
        totp_code_length: otp.totp,
        ttl_seconds: 600,
        resend_cooldown_seconds: 45,
      },
    }),
    ...more,
  };
}

export interface Capabilities {
  /** Requests so far. */
  readonly reads: () => number;
  /** Answer the requests that wait, and every later one, like this. */
  answer(status: number, body?: object): void;
}

/** `capabilities/` does not answer until told to. */
export function holdCapabilities(server: SetupServer): Capabilities {
  let reads = 0;
  let given: { status: number; body: object } | undefined;
  let waiting: (() => void)[] = [];
  server.use(
    http.get(`${BASE}/capabilities/`, async () => {
      reads += 1;
      if (given === undefined) await new Promise<void>((resolve) => waiting.push(resolve));
      const { status, body } = given ?? { status: 500, body: {} };
      return HttpResponse.json(body, { status });
    })
  );
  return {
    reads: () => reads,
    answer(status, body = { localizable_error: "error.500.internal", error: "Down.", params: {} }) {
      given = { status, body };
      const ready = waiting;
      waiting = [];
      for (const go of ready) go();
    },
  };
}

/** Every other endpoint the panels ask, answered at once. */
export function serveTheRest(server: SetupServer, user: StapelUser = testUser({ phone: "+15550001122", is_phone_verified: true })): void {
  const sent = { message: "sent", target: "a***@b.example" };
  server.use(
    http.get(`${BASE}/me/`, () => HttpResponse.json(user)),
    http.get(`${BASE}/security/status/`, () =>
      HttpResponse.json({ totp: { is_enabled: false, backup_codes_remaining: 0 }, passkeys: [], sessions_count: 1 })
    ),
    http.get(`${BASE}/totp/change/delayed/status/`, () => HttpResponse.json({ has_pending_change: false })),
    http.post(`${BASE}/totp/setup/`, () =>
      HttpResponse.json({ secret: "S3CRET", qr_uri: "otpauth://totp/x?secret=S3CRET", device_id: "d" })
    ),
    http.get(`${BASE}/:channel/change/delayed/status/`, () => HttpResponse.json({ has_pending_change: false })),
    http.post(`${BASE}/:channel/change/instant/request-old/`, () => HttpResponse.json(sent)),
    http.get(`${BASE}/password/methods/`, () =>
      HttpResponse.json({ methods: [{ method: "email", target: "a***@b.example" }, { method: "phone", target: "+1***22" }] })
    ),
    http.post(`${BASE}/password/change/otp/request/`, () => HttpResponse.json(sent)),
    http.post(`${BASE}/password/register/`, () =>
      HttpResponse.json({ status: "REGISTERED", user, tokens: { access: "a", refresh: "r" } })
    ),
    http.post(`${BASE}/:channel/request/`, () => HttpResponse.json(sent)),
    http.get(`${BASE}/oauth/links/`, () => HttpResponse.json({ links: [] })),
    http.get(`${BASE}/sessions/`, () => HttpResponse.json([])),
    http.get(`${BASE}/security/audit/`, () => HttpResponse.json({ results: [], count: 0, page: 1, page_size: 20 })),
    http.get(`${BASE}/verification/preferences/`, () => HttpResponse.json({ preferences: [] }))
  );
}

export interface Mounted extends RenderResult {
  readonly client: QueryClient;
  readonly runtime: AuthRuntime;
  /** The same tree with other children. */
  show(children: ReactNode): void;
}

export function mount(
  children: ReactNode,
  options: Partial<CreateAuthRuntimeOptions> & {
    readonly client?: QueryClient;
    readonly signedInAs?: StapelUser;
    /** Stands in for the request, for a test with a fake clock. */
    readonly read?: () => Promise<CapabilitiesDocument>;
    /** In place of one made from the options. */
    readonly ready?: AuthRuntime;
  } = {}
): Mounted {
  // A host's own client, with TanStack's defaults.
  const { client = new QueryClient(), signedInAs, read, ready, ...extras } = options;
  const real = ready ?? createAuthRuntime({ baseUrl: BASE, ...extras });
  const runtime = read ? { ...real, api: { ...real.api, capabilities: read } } : real;
  if (signedInAs) {
    runtime.session.adopt({ status: "LOGGED_IN", user: signedInAs, tokens: { access: "a", refresh: "r" } });
  }
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  const tree = (inner: ReactNode): ReactNode => (
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{inner}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  const view = render(tree(children));
  return { ...view, client, runtime, show: (inner) => view.rerender(tree(inner)) };
}

/** Every number of cells the document has shown, in order. */
export function watchCells(): { readonly seen: () => number[]; stop(): void } {
  const seen: number[] = [];
  const count = (): number => document.querySelectorAll('[role="group"] input[autocomplete="one-time-code"]').length;
  const look = (): void => {
    const now = count();
    if (now > 0 && seen.at(-1) !== now) seen.push(now);
  };
  const observer = new MutationObserver(look);
  observer.observe(document.body, { subtree: true, childList: true });
  look();
  return {
    seen: () => {
      look();
      return seen;
    },
    stop: () => observer.disconnect(),
  };
}
