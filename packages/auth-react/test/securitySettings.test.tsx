/**
 * `<SecuritySettings/>` — proof that the composed page renders the page
 * title/subtitle plus every grouped section (contact / password / two-factor
 * / devices / connected accounts / audit log), each holding its widget's own
 * Card, from the pair's real hooks (no new backend surface).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { spacing } from "@stapel/tokens";
import { createAuthRuntime } from "../src/model/runtime.js";
import type { AuthRuntime } from "../src/model/runtime.js";
import { AuthProvider } from "../src/headless/AuthProvider.js";
import { registerAuthI18n } from "../src/i18n/keys.js";
import { SecuritySettings } from "../src/default/SecuritySettings.js";
import { holdClock, pass, until } from "./clock.js";
import { BASE, testUser } from "./helpers.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  server.resetHandlers();
});
afterAll(() => server.close());

const newClient = (): QueryClient => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function wrap(runtime: AuthRuntime, children: ReactNode, queryClient = newClient()): ReactElement {
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

/** `oauthProviders` defaults to one configured provider — the composed page's
 * "Connected accounts" group only renders when the deployment has at least
 * one (see the dedicated hide/show test below for the empty case). */
function mockEverything(
  options: { oauthProviders?: readonly { id: string; name: string }[] } = {}
): void {
  const oauth = options.oauthProviders ?? [{ id: "google", name: "Google" }];
  server.use(
    http.get(`${BASE}/me/`, () => HttpResponse.json(testUser({ email: "ada@example.com", phone: "+15551234567" }))),
    http.get(`${BASE}/sessions/`, () => HttpResponse.json([])),
    http.get(`${BASE}/security/status/`, () =>
      HttpResponse.json({ totp: { is_enabled: false, backup_codes_remaining: 0 } })
    ),
    http.get(`${BASE}/password/methods/`, () =>
      HttpResponse.json({ methods: [{ method: "password" }], has_password: true })
    ),
    http.get(`${BASE}/passkey/`, () => HttpResponse.json({ passkeys: [] })),
    // Phone sign-in and QR are on, so every contact and device widget is offered.
    http.get(`${BASE}/capabilities/`, () =>
      HttpResponse.json({
        registration: { phone: false, email: true, password: false, oauth, sso: false, anonymous: false },
        login: { phone: true, email: true, password: false, oauth, sso: false, qr: true, passkey: true, magic_link: false },
        methods: [{ id: "email", enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "", can_login: true, can_register: true }],
      })
    ),
    http.get(`${BASE}/oauth/links/`, () => HttpResponse.json({ links: [] })),
    http.get(`${BASE}/email/change/delayed/status/`, () =>
      HttpResponse.json({ has_pending_change: false })
    ),
    http.get(`${BASE}/phone/change/delayed/status/`, () =>
      HttpResponse.json({ has_pending_change: false })
    ),
    http.get(`${BASE}/security/audit/`, () => HttpResponse.json({ results: [], count: 0, next: null }))
  );
}

describe("<SecuritySettings/> — composed, grouped page", () => {
  it("renders the page title/subtitle and every grouped section with its widgets", async () => {
    mockEverything();
    const runtime = createAuthRuntime({ baseUrl: BASE });
    render(wrap(runtime, <SecuritySettings />));

    await waitFor(() => expect(screen.getByTestId("security-settings")).toBeDefined());
    expect(screen.getByRole("heading", { level: 2, name: "Security" })).toBeDefined();
    expect(
      screen.getByText("Manage your sign-in methods, connected devices, and account activity.")
    ).toBeDefined();

    // Group headings (owner spec, exact grouping) — real `<h4>` elements,
    // distinct from same-named widget Card titles (e.g. TotpManager's own
    // "Two-factor authentication" Card title, which is a `div`, not a heading).
    expect(await screen.findByRole("heading", { level: 4, name: "Contact details" })).toBeDefined();
    // The password and two-factor groups wait for their doors' verdict
    // (`model/doors.ts`), so they get an explicit wait too.
    expect(await screen.findByRole("heading", { level: 4, name: "Password" })).toBeDefined();
    expect(
      await screen.findByRole("heading", { level: 4, name: "Two-factor authentication" })
    ).toBeDefined();
    expect(screen.getByRole("heading", { level: 4, name: "Devices & sessions" })).toBeDefined();
    // Depends on `useCapabilities()` resolving (the group hides until then —
    // see the dedicated hide/show test below), so it's the one heading
    // worth an explicit wait rather than the others' synchronous assert.
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 4, name: "Connected accounts" })).toBeDefined()
    );
    expect(screen.getByRole("heading", { level: 4, name: "Security log" })).toBeDefined();

    // Each widget renders its own Card title straight from its hook.
    await waitFor(() => expect(screen.getByTestId("email-change-panel")).toBeDefined());
    expect(screen.getByTestId("phone-change-panel")).toBeDefined();
    expect(screen.getByTestId("sessions-list")).toBeDefined();
    expect(screen.getByTestId("totp-manager")).toBeDefined();
    expect(screen.getByTestId("passkeys-manager")).toBeDefined();
    expect(screen.getByTestId("password-change-panel")).toBeDefined();
    expect(screen.getByTestId("oauth-links")).toBeDefined();
    expect(screen.getByTestId("qr-device-link-panel")).toBeDefined();
    expect(screen.getByTestId("audit-log-panel")).toBeDefined();

    // The masked current-value line proves EmailChangePanel/PhoneChangePanel
    // read real `useMe()` data, not a placeholder.
    await waitFor(() => expect(screen.getByText(/a•••@example.com/)).toBeDefined());
  });

  /**
   * A failed capabilities read is not an empty deployment: silently deleting
   * a whole security section because a request 404'd is the client
   * incident one level up from the list itself.
   */
  it("KEEPS the Connected-accounts group when the capabilities read FAILS, and states the failure", async () => {
    holdClock();
    let capabilityReads = 0;
    mockEverything();
    server.use(
      http.get(`${BASE}/capabilities/`, () => {
        capabilityReads += 1;
        return HttpResponse.json({ code: "error.404.not_found", message: "nope" }, { status: 404 });
      })
    );
    const runtime = createAuthRuntime({ baseUrl: BASE });
    const client = newClient();
    render(wrap(runtime, <SecuritySettings />, client));

    await until(() =>
      expect(screen.getByRole("heading", { level: 4, name: "Connected accounts" })).toBeDefined()
    );
    expect(screen.getByTestId("oauth-links")).toBeDefined();
    await until(() => expect(screen.getAllByRole("alert").length).toBeGreaterThan(0));
    expect(screen.queryByText("No providers configured.")).toBeNull();

    // The section is shown BECAUSE the read failed, and an errored query
    // refetches when a new observer mounts — so the verdict must be latched,
    // or the section would unmount/remount forever. One read, and one repeat
    // when the pause of a second is over.
    const reads = (count: number): void => {
      expect(client.isFetching()).toBe(0);
      expect(capabilityReads).toBe(count);
    };
    await until(() => reads(1));
    await pass(990);
    reads(1);
    await pass(10);
    await until(() => reads(2));
    await pass(1_990);
    reads(2);
  });

  it("hides the whole Connected-accounts group when no OAuth providers are configured", async () => {
    mockEverything({ oauthProviders: [] });
    const runtime = createAuthRuntime({ baseUrl: BASE });
    render(wrap(runtime, <SecuritySettings />));

    // Wait for a section that's ALWAYS present to prove the page settled,
    // then assert the OAuth group never appeared — not even its heading.
    await waitFor(() => expect(screen.getByTestId("audit-log-panel")).toBeDefined());
    expect(screen.queryByRole("heading", { level: 4, name: "Connected accounts" })).toBeNull();
    expect(screen.queryByTestId("oauth-links")).toBeNull();
  });

  it("leaves passkeys out, and never reads passkey/, where the server has passkeys off", async () => {
    let passkeyReads = 0;
    mockEverything();
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json({
          registration: { phone: false, email: true, password: false, oauth: [], sso: false, anonymous: false },
          login: { phone: false, email: true, password: false, oauth: [], sso: false, qr: false, passkey: false, magic_link: false },
          methods: [{ id: "email", enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "", can_login: true, can_register: true }],
        })
      ),
      http.get(`${BASE}/passkey/`, () => {
        passkeyReads += 1;
        return HttpResponse.json({ code: "error.404.not_found" }, { status: 404 });
      })
    );
    const runtime = createAuthRuntime({ baseUrl: BASE });
    render(wrap(runtime, <SecuritySettings />));

    await waitFor(() => expect(screen.getByTestId("totp-manager")).toBeDefined());
    await waitFor(() => expect(screen.getByTestId("audit-log-panel")).toBeDefined());
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByTestId("passkeys-manager")).toBeNull();
    expect(passkeyReads).toBe(0);
    // The rest of the two-factor group stays.
    expect(screen.getByRole("heading", { level: 4, name: "Two-factor authentication" })).toBeDefined();
  });
});

describe("who owns the page edge", () => {
  /**
   * The same defect `<ListingDetailPane gutter>` and `<CategoryPage gutter>`
   * close: this page painted a flat `spacing[4]` INSIDE a shell whose content
   * box already carried `--stapel-page-gutter` (4px on a phone, 24px on a
   * desktop), so the security screen sat further in than the header above it
   * and the footer below it — the three-left-edges defect the shared token
   * role exists to end.
   */
  async function pageRoot(gutter?: "own" | "shell"): Promise<HTMLElement> {
    mockEverything();
    const runtime = createAuthRuntime({ baseUrl: BASE });
    render(
      wrap(
        runtime,
        gutter === undefined ? (
          <SecuritySettings />
        ) : (
          <SecuritySettings gutter={gutter} />
        )
      )
    );
    await waitFor(() =>
      expect(screen.getByTestId("security-settings-page")).toBeDefined()
    );
    return screen.getByTestId("security-settings-page");
  }

  it("keeps its own gutter by default — the page on a bare route", async () => {
    const root = await pageRoot();
    expect(root.style.padding).toBe(`${String(spacing[4])}px`);
  });

  it("drops the INLINE half inside a shell that already placed the edge", async () => {
    const root = await pageRoot("shell");
    expect(root.style.paddingInline).toBe("0");
    // The block padding stays: vertical rhythm between a header and a page's
    // first line is this page's own business.
    expect(root.style.paddingTop).toBe(`${String(spacing[4])}px`);
  });
});
