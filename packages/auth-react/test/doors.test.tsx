/**
 * Capability-gated panels (`src/model/doors.ts`).
 *
 * stapel-auth 0.55 does not mount a closed door, so a panel that reads a
 * door's route on a deployment with that door off gets a 404. The panel must
 * not be mounted there (its request is never sent), and must stay mounted
 * whenever the capabilities read cannot say "off": failed, or key absent.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { createAuthRuntime } from "../src/model/runtime.js";
import { AuthProvider } from "../src/headless/AuthProvider.js";
import { registerAuthI18n } from "../src/i18n/keys.js";
import { authDoorVerdict } from "../src/model/doors.js";
import type { AuthDoor } from "../src/model/doors.js";
import { authQueryKeys } from "../src/model/queryKeys.js";
import type { Capabilities } from "../src/api/types.js";
import { PasskeysManager } from "../src/default/security/PasskeysManager.js";
import { TotpManager } from "../src/default/security/TotpManager.js";
import { PasswordChangePanel } from "../src/default/security/PasswordChangePanel.js";
import { EmailChangePanel } from "../src/default/security/EmailChangePanel.js";
import { PhoneChangePanel } from "../src/default/security/PhoneChangePanel.js";
import { QrDeviceLinkPanel } from "../src/default/security/QrDeviceLinkPanel.js";
import {
  AdminAuditPanel,
  AdminUsersPanel,
  ServiceKeysPanel,
  SsoOrgsPanel,
  StaffRolesPanel,
} from "../src/default/admin/index.js";
import { SecuritySettings } from "../src/default/SecuritySettings.js";
import { AuthDoorGate } from "../src/headless/AuthDoorGate.js";
import { ADMIN_DOOR_WAIT_MS } from "../src/default/admin/AdminScreen.js";
import { PasswordReset } from "../src/headless/PasswordReset.js";
import { holdClock, pass, until } from "./clock.js";
import { BASE, capabilitiesDoc } from "./helpers.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  server.resetHandlers();
});
afterAll(() => server.close());

function newClient(retry: number | false = false): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry, retryDelay: 60_000 } },
  });
}

function wrap(children: ReactNode, queryClient: QueryClient = newClient()): ReactElement {
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={createAuthRuntime({ baseUrl: BASE })}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

type CapsAnswer = "on" | "off" | "absent" | "failed";

/** What a gated panel reads, and the test id it renders under. */
interface DoorCase {
  readonly door: AuthDoor;
  readonly panel: () => ReactElement;
  /** The door's own route — the one that must never be read while closed. */
  readonly route: string;
  readonly body: unknown;
  /** Ungated reads the panel also makes. */
  readonly extra?: Readonly<Record<string, unknown>>;
  /** Present when the panel is mounted. */
  readonly openTestId: string;
}

const PASSKEY: DoorCase = {
  door: "passkey",
  panel: () => <PasskeysManager />,
  route: "passkey/",
  body: { passkeys: [] },
  openTestId: "passkeys-manager",
};

const TOTP: DoorCase = {
  door: "totp",
  panel: () => <TotpManager />,
  route: "totp/change/delayed/status/",
  body: { has_pending_change: false },
  extra: { "security/status/": { totp: { is_enabled: false, backup_codes_remaining: 0 } } },
  openTestId: "totp-manager",
};

const SSO: DoorCase = {
  door: "sso",
  panel: () => <SsoOrgsPanel />,
  route: "sso/orgs/",
  body: [],
  openTestId: "sso-orgs-add",
};

const PASSWORD_MANAGEMENT: DoorCase = {
  door: "passwordManagement",
  panel: () => <PasswordChangePanel />,
  route: "password/methods/",
  body: { methods: [{ method: "password" }], has_password: true },
  openTestId: "password-change-panel",
};

const EMAIL_CHANGE: DoorCase = {
  door: "email",
  panel: () => <EmailChangePanel />,
  route: "email/change/delayed/status/",
  body: { has_pending_change: false },
  openTestId: "email-change-panel",
};

const PHONE_CHANGE: DoorCase = {
  door: "phone",
  panel: () => <PhoneChangePanel />,
  route: "phone/change/delayed/status/",
  body: { has_pending_change: false },
  openTestId: "phone-change-panel",
};

/** A host's own forgot-password entry, gated the way the README says. */
function HostResetEntry(): ReactElement {
  return (
    <AuthDoorGate door="passwordReset">
      <PasswordReset>{() => <button data-testid="host-reset">Forgot password?</button>}</PasswordReset>
    </AuthDoorGate>
  );
}

function capsBody(answer: "on" | "off" | "absent"): unknown {
  if (answer === "absent") return { methods: [] };
  const on = answer === "on";
  return capabilitiesDoc({
    passkey: on,
    sso: on,
    totp: on,
    password: { management: on, reset: on },
    admin: { api: on, service_api_keys: on },
    email: on,
    phone: on,
    qr: on,
  });
}

/** Serve capabilities as asked and count reads of the door's own route. */
function serve(answer: CapsAnswer, c: DoorCase): { reads: () => number; capsReads: () => number } {
  let reads = 0;
  let capsReads = 0;
  server.use(
    http.get(`${BASE}/capabilities/`, () => {
      capsReads += 1;
      if (answer === "failed") {
        return HttpResponse.json({ localizable_error: "error.500.internal" }, { status: 500 });
      }
      return HttpResponse.json(capsBody(answer));
    }),
    http.get(`${BASE}/${c.route}`, () => {
      reads += 1;
      return HttpResponse.json(c.body);
    }),
    ...Object.entries(c.extra ?? {}).map(([route, body]) =>
      http.get(`${BASE}/${route}`, () => HttpResponse.json(body))
    )
  );
  return { reads: () => reads, capsReads: () => capsReads };
}

/** Let every pending request settle before asserting something did NOT happen. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 100));
}

describe("authDoorVerdict", () => {
  const caps = (doc: unknown): Partial<Capabilities> => doc as Partial<Capabilities>;

  it("reads passkey from login.passkey and totp from mfa.totp", () => {
    const on = caps(capabilitiesDoc({ passkey: true, sso: false, totp: true }));
    const off = caps(capabilitiesDoc({ passkey: false, sso: true, totp: false }));
    expect(authDoorVerdict(on, "passkey")).toBe(true);
    expect(authDoorVerdict(off, "passkey")).toBe(false);
    expect(authDoorVerdict(on, "totp")).toBe(true);
    expect(authDoorVerdict(off, "totp")).toBe(false);
  });

  it("opens sso when either the login or the registration axis is on", () => {
    expect(authDoorVerdict(caps({ login: { sso: false }, registration: { sso: true } }), "sso")).toBe(true);
    expect(authDoorVerdict(caps({ login: { sso: true }, registration: { sso: false } }), "sso")).toBe(true);
    expect(authDoorVerdict(caps({ login: { sso: false }, registration: { sso: false } }), "sso")).toBe(false);
  });

  it("says nothing when the document does not carry the key", () => {
    expect(authDoorVerdict(undefined, "passkey")).toBeUndefined();
    expect(authDoorVerdict(caps({ methods: [] }), "passkey")).toBeUndefined();
    expect(authDoorVerdict(caps({ methods: [] }), "totp")).toBeUndefined();
    // One axis off and the other unreported is not "off".
    expect(authDoorVerdict(caps({ login: { sso: false } }), "sso")).toBeUndefined();
  });

  it("reads the password doors only from the password object", () => {
    const reported = caps(
      capabilitiesDoc({ passkey: false, sso: false, password: { management: true, reset: false } })
    );
    expect(authDoorVerdict(reported, "passwordManagement")).toBe(true);
    expect(authDoorVerdict(reported, "passwordReset")).toBe(false);
    // A server that does not report `password` (0.55.0 shape, password sign-in
    // off): unknown, never derived from login.password.
    const legacy = caps(capabilitiesDoc({ passkey: false, sso: false }));
    expect(authDoorVerdict(legacy, "passwordManagement")).toBeUndefined();
    expect(authDoorVerdict(legacy, "passwordReset")).toBeUndefined();
  });

  it("reads the console doors from the admin object, one key each", () => {
    const keysOnly = caps(
      capabilitiesDoc({ passkey: false, sso: false, admin: { api: false, service_api_keys: true } })
    );
    expect(authDoorVerdict(keysOnly, "adminApi")).toBe(false);
    expect(authDoorVerdict(keysOnly, "serviceKeys")).toBe(true);
    const apiOnly = caps(
      capabilitiesDoc({ passkey: false, sso: false, admin: { api: true, service_api_keys: false } })
    );
    expect(authDoorVerdict(apiOnly, "adminApi")).toBe(true);
    expect(authDoorVerdict(apiOnly, "serviceKeys")).toBe(false);
    // A server before 0.55.1 does not report `admin`: unknown, so open.
    const legacy = caps(capabilitiesDoc({ passkey: false, sso: false }));
    expect(authDoorVerdict(legacy, "adminApi")).toBeUndefined();
    expect(authDoorVerdict(legacy, "serviceKeys")).toBeUndefined();
    expect(authDoorVerdict(caps({ admin: null }), "adminApi")).toBeUndefined();
    expect(authDoorVerdict(caps({ admin: { api: "no" } }), "adminApi")).toBeUndefined();
  });

  it("opens a contact door on either its login or its registration axis", () => {
    for (const door of ["email", "phone"] as const) {
      expect(authDoorVerdict(caps({ login: { [door]: false }, registration: { [door]: true } }), door)).toBe(true);
      expect(authDoorVerdict(caps({ login: { [door]: true }, registration: { [door]: false } }), door)).toBe(true);
      expect(authDoorVerdict(caps({ login: { [door]: false }, registration: { [door]: false } }), door)).toBe(false);
      expect(authDoorVerdict(caps({ login: { [door]: false } }), door)).toBeUndefined();
    }
    expect(authDoorVerdict(caps({ login: { qr: false } }), "qr")).toBe(false);
    expect(authDoorVerdict(caps({ login: { qr: true } }), "qr")).toBe(true);
    expect(authDoorVerdict(caps({ methods: [] }), "qr")).toBeUndefined();
  });

  it("survives a null or malformed body", () => {
    expect(authDoorVerdict(null, "passkey")).toBeUndefined();
    expect(authDoorVerdict(caps("nope"), "sso")).toBeUndefined();
    expect(authDoorVerdict(caps({ login: null, mfa: null, registration: null }), "sso")).toBeUndefined();
    expect(authDoorVerdict(caps({ login: null, mfa: 1 }), "totp")).toBeUndefined();
    expect(authDoorVerdict(caps({ password: null }), "passwordManagement")).toBeUndefined();
  });
});

describe.each([PASSKEY, TOTP, PASSWORD_MANAGEMENT, EMAIL_CHANGE, PHONE_CHANGE])("<$door panel> behind its door", (c) => {
  it("is not mounted, and never reads its route, when capabilities say off", async () => {
    const served = serve("off", c);
    render(wrap(c.panel()));
    await waitFor(() => expect(served.capsReads()).toBe(1));
    await settle();
    expect(screen.queryByTestId(c.openTestId)).toBeNull();
    expect(served.reads()).toBe(0);
  });

  it.each<CapsAnswer>(["on", "absent", "failed"])(
    "renders and reads its route when capabilities are %s",
    async (answer) => {
      const served = serve(answer, c);
      render(wrap(c.panel()));
      await waitFor(() => expect(screen.getByTestId(c.openTestId)).toBeDefined());
      await waitFor(() => expect(served.reads()).toBeGreaterThan(0));
    }
  );
});

describe("<SsoOrgsPanel/> behind the sso door", () => {
  it("states that SSO is off, and never reads sso/orgs/, when capabilities say off", async () => {
    const served = serve("off", SSO);
    render(wrap(<SsoOrgsPanel />));
    await waitFor(() => expect(screen.getByTestId("sso-door-closed")).toBeDefined());
    expect(screen.getByText("SSO is off on this server")).toBeDefined();
    expect(screen.queryByTestId("sso-orgs-add")).toBeNull();
    await settle();
    expect(served.reads()).toBe(0);
  });

  it.each<CapsAnswer>(["on", "absent", "failed"])(
    "renders the organizations screen when capabilities are %s",
    async (answer) => {
      const served = serve(answer, SSO);
      render(wrap(<SsoOrgsPanel />));
      await waitFor(() => expect(screen.getByTestId("sso-orgs-add")).toBeDefined());
      expect(screen.queryByTestId("sso-door-closed")).toBeNull();
      await waitFor(() => expect(served.reads()).toBe(1));
    }
  );
});

/** An operator-console screen and the read it makes once mounted. */
interface ConsoleCase {
  readonly name: string;
  readonly panel: () => ReactElement;
  readonly testId: string;
  /** The screen's own read; `null` for a screen that only writes. */
  readonly route: string | null;
  /** Present when the live screen (not the "off" frame) is mounted. */
  readonly liveTestId: string;
}

const CONSOLE: readonly ConsoleCase[] = [
  {
    name: "ServiceKeysPanel",
    panel: () => <ServiceKeysPanel />,
    testId: "admin-service-keys",
    route: "service-keys",
    liveTestId: "service-keys-issue",
  },
  {
    name: "StaffRolesPanel",
    panel: () => <StaffRolesPanel />,
    testId: "admin-staff-roles",
    route: "staff-roles/",
    liveTestId: "staff-roles-assign",
  },
  {
    name: "AdminAuditPanel",
    panel: () => <AdminAuditPanel />,
    testId: "admin-audit",
    route: "admin/audit/",
    liveTestId: "admin-audit-filters",
  },
  {
    name: "AdminUsersPanel",
    panel: () => <AdminUsersPanel />,
    testId: "admin-users",
    route: null,
    liveTestId: "admin-user-form",
  },
];

describe.each(CONSOLE)("<$name/> behind its admin door", (c) => {
  function serveConsole(answer: CapsAnswer): () => number {
    let reads = 0;
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        answer === "failed"
          ? HttpResponse.json({ localizable_error: "error.500.internal" }, { status: 500 })
          : HttpResponse.json(capsBody(answer))
      ),
      ...(c.route === null
        ? []
        : [
            http.get(`${BASE}/${c.route}`, () => {
              reads += 1;
              return HttpResponse.json(c.route === "admin/audit/" ? { results: [], count: 0, next: null } : []);
            }),
          ])
    );
    return () => reads;
  }

  it("states that the console is off, and never reads its route, when capabilities say off", async () => {
    const reads = serveConsole("off");
    render(wrap(c.panel()));
    await waitFor(() => expect(screen.getByTestId(`${c.testId}-door-closed`)).toBeDefined());
    expect(screen.getByText("This console is off on this server")).toBeDefined();
    expect(screen.queryByTestId(c.liveTestId)).toBeNull();
    await settle();
    expect(reads()).toBe(0);
  });

  it.each<CapsAnswer>(["on", "absent", "failed"])(
    "renders the live screen when capabilities are %s",
    async (answer) => {
      const reads = serveConsole(answer);
      render(wrap(c.panel()));
      await waitFor(() => expect(screen.getByTestId(c.liveTestId)).toBeDefined());
      expect(screen.queryByTestId(`${c.testId}-door-closed`)).toBeNull();
      if (c.route !== null) await waitFor(() => expect(reads()).toBe(1));
    }
  );
});

describe("<QrDeviceLinkPanel/> behind the qr door", () => {
  function serveQr(answer: CapsAnswer): () => number {
    let generates = 0;
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        answer === "failed"
          ? HttpResponse.json({ localizable_error: "error.500.internal" }, { status: 500 })
          : HttpResponse.json(capsBody(answer))
      ),
      http.post(`${BASE}/qr/generate/`, () => {
        generates += 1;
        return HttpResponse.json(
          { key: "k1", type: "session_share", expires_in: 300, scan_url: "https://x/qr/k1/scan/" },
          { status: 201 }
        );
      }),
      http.get(`${BASE}/qr/k1/status/`, () => HttpResponse.json({ status: "pending" }))
    );
    return () => generates;
  }

  it("is not mounted where capabilities report login.qr false, so nothing can call qr/generate/", async () => {
    const generates = serveQr("off");
    const { container } = render(wrap(<QrDeviceLinkPanel />));
    await settle();
    expect(container.innerHTML).toBe("");
    expect(screen.queryByText("Show QR code")).toBeNull();
    expect(generates()).toBe(0);
  });

  it.each<CapsAnswer>(["on", "absent", "failed"])(
    "renders, and its trigger reaches qr/generate/, when capabilities are %s",
    async (answer) => {
      const generates = serveQr(answer);
      render(wrap(<QrDeviceLinkPanel />));
      const trigger = await screen.findByText("Show QR code");
      expect(generates()).toBe(0);
      await act(async () => {
        trigger.click();
      });
      await waitFor(() => expect(generates()).toBe(1));
    }
  );
});

describe("a console screen while capabilities hang", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows its frame while pending, then opens without an answer", async () => {
    // A read that never answers and never fails: the core client has no timeout.
    let keyReads = 0;
    server.use(
      http.get(`${BASE}/capabilities/`, () => new Promise<never>(() => {})),
      http.get(`${BASE}/service-keys`, () => {
        keyReads += 1;
        return HttpResponse.json([]);
      })
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(wrap(<ServiceKeysPanel />));
    expect(screen.getByTestId("admin-service-keys-door-pending")).toBeDefined();
    expect(screen.getByText("Service keys")).toBeDefined();
    expect(screen.queryByTestId("service-keys-issue")).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(ADMIN_DOOR_WAIT_MS - 1);
    });
    expect(screen.queryByTestId("service-keys-issue")).toBeNull();
    expect(keyReads).toBe(0);

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    vi.useRealTimers();
    expect(screen.getByTestId("service-keys-issue")).toBeDefined();
    expect(screen.queryByTestId("admin-service-keys-door-pending")).toBeNull();
    await waitFor(() => expect(keyReads).toBe(1));
  });
});

describe("a host's forgot-password entry behind the passwordReset door", () => {
  const caps = (answer: CapsAnswer): void => {
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        answer === "failed"
          ? HttpResponse.json({ localizable_error: "error.500.internal" }, { status: 500 })
          : HttpResponse.json(capsBody(answer))
      )
    );
  };

  it("is not rendered when capabilities report password.reset false", async () => {
    caps("off");
    const { container } = render(wrap(<HostResetEntry />));
    await settle();
    expect(container.innerHTML).toBe("");
  });

  it.each<CapsAnswer>(["on", "absent", "failed"])("is rendered when capabilities are %s", async (answer) => {
    caps(answer);
    render(wrap(<HostResetEntry />));
    await waitFor(() => expect(screen.getByTestId("host-reset")).toBeDefined());
  });
});

describe("<SecuritySettings/>'s groups follow their doors", () => {
  it("drops the password, two-factor and contact groups and the QR panel when every door in them is off", async () => {
    let gatedReads = 0;
    const count = (): HttpResponse => {
      gatedReads += 1;
      return HttpResponse.json({}, { status: 404 });
    };
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json(
          capabilitiesDoc({
            passkey: false,
            sso: false,
            totp: false,
            password: { management: false, reset: false },
            email: false,
            phone: false,
            qr: false,
          })
        )
      ),
      http.get(`${BASE}/password/methods/`, count),
      http.get(`${BASE}/email/change/delayed/status/`, count),
      http.get(`${BASE}/phone/change/delayed/status/`, count),
      http.get(`${BASE}/passkey/`, count),
      http.get(`${BASE}/totp/change/delayed/status/`, count),
      // Ungated reads the rest of the page makes.
      http.get(`${BASE}/me/`, () => HttpResponse.json({ id: "u_1", email: "a@b.com" })),
      http.get(`${BASE}/security/status/`, () =>
        HttpResponse.json({ totp: { is_enabled: false, backup_codes_remaining: 0 } })
      ),
      http.get(`${BASE}/sessions/`, () => HttpResponse.json([])),
      http.get(`${BASE}/verification/preferences/`, () => HttpResponse.json({ preferences: [] })),
      http.get(`${BASE}/security/audit/`, () => HttpResponse.json({ results: [], count: 0, next: null }))
    );
    render(wrap(<SecuritySettings />));
    await waitFor(() => expect(screen.getByTestId("audit-log-panel")).toBeDefined());
    await settle();
    expect(screen.queryByRole("heading", { level: 4, name: "Password" })).toBeNull();
    expect(screen.queryByRole("heading", { level: 4, name: "Two-factor authentication" })).toBeNull();
    expect(screen.queryByRole("heading", { level: 4, name: "Contact details" })).toBeNull();
    expect(screen.queryByTestId("qr-device-link-panel")).toBeNull();
    expect(screen.getByTestId("sessions-list")).toBeDefined();
    expect(gatedReads).toBe(0);
  });
});

describe("the door's verdict over time", () => {
  it("names nothing and requests nothing while capabilities are pending", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    server.use(
      http.get(`${BASE}/capabilities/`, async () => {
        await gate;
        return HttpResponse.json(capsBody("on"));
      }),
      http.get(`${BASE}/passkey/`, () => {
        reads += 1;
        return HttpResponse.json({ passkeys: [] });
      })
    );
    const { container } = render(wrap(<PasskeysManager />));
    await settle();
    expect(container.textContent).toBe("Loading the form");
    expect(screen.queryByTestId("passkeys-manager")).toBeNull();
    expect(reads).toBe(0);
    release?.();
    await waitFor(() => expect(screen.getByTestId("passkeys-manager")).toBeDefined());
    await waitFor(() => expect(reads).toBe(1));
  });

  it("does not flicker on a refetch after an answer", async () => {
    serve("on", PASSKEY);
    const client = newClient();
    render(wrap(<PasskeysManager />, client));
    await waitFor(() => expect(screen.getByTestId("passkeys-manager")).toBeDefined());

    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(`${BASE}/capabilities/`, async () => {
        await gate;
        return HttpResponse.json(capsBody("on"));
      })
    );
    let refetch: Promise<void> | undefined;
    act(() => {
      refetch = client.refetchQueries({ queryKey: authQueryKeys.capabilities() });
    });
    await settle();
    // Mid-refetch: still there.
    expect(screen.getByTestId("passkeys-manager")).toBeDefined();
    release?.();
    await act(async () => {
      await refetch;
    });
    expect(screen.getByTestId("passkeys-manager")).toBeDefined();
  });

  it("keeps the last verdict when a refetch fails with an answer cached", async () => {
    const served = serve("off", PASSKEY);
    const client = newClient();
    render(wrap(<PasskeysManager />, client));
    await waitFor(() => expect(served.capsReads()).toBe(1));
    await settle();
    expect(screen.queryByTestId("passkeys-manager")).toBeNull();

    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json({ localizable_error: "error.500.internal" }, { status: 500 })
      )
    );
    await act(async () => {
      await client.refetchQueries({ queryKey: authQueryKeys.capabilities() });
    });
    await settle();
    // The failed refetch says nothing new: the door stays closed.
    expect(client.getQueryState(authQueryKeys.capabilities())?.status).toBe("error");
    expect(screen.queryByTestId("passkeys-manager")).toBeNull();
    expect(served.reads()).toBe(0);
  });

  it("opens on the first failed attempt instead of waiting out the host's retries", async () => {
    // Three retries, a minute apart: waiting for `status === "error"` would
    // keep the panel empty for three minutes here.
    holdClock();
    const served = serve("failed", PASSKEY);
    const client = newClient(3);
    render(wrap(<PasskeysManager />, client));
    await until(() => expect(screen.getByTestId("passkeys-manager")).toBeDefined());
    await until(() => expect(served.reads()).toBe(1));
    await until(() => expect(client.isFetching()).toBe(0));
    await pass(990);
    expect(client.isFetching()).toBe(0);
    expect(served.capsReads()).toBe(1);
    await pass(10);
    await until(() => expect(served.capsReads()).toBe(2));
  });

  it.each<"on" | "off">(["on", "off"])("behaves the same under StrictMode (%s)", async (answer) => {
    const served = serve(answer, PASSKEY);
    render(<StrictMode>{wrap(<PasskeysManager />)}</StrictMode>);
    if (answer === "on") {
      await waitFor(() => expect(screen.getByTestId("passkeys-manager")).toBeDefined());
      await waitFor(() => expect(served.reads()).toBeGreaterThan(0));
    } else {
      await waitFor(() => expect(served.capsReads()).toBeGreaterThan(0));
      await settle();
      expect(screen.queryByTestId("passkeys-manager")).toBeNull();
      expect(served.reads()).toBe(0);
    }
  });
});
