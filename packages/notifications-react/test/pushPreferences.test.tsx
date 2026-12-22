/**
 * The settings surfaces the device report feeds: this device found by its
 * installation id (also a tokenless `denied` row), the permission and last
 * seen on each device, the flow's endings as states, the quiet-hours window
 * and the category switches — each against the wire.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { createNotificationsRuntime } from "../src/model/runtime.js";
import { NotificationsProvider } from "../src/headless/NotificationsProvider.js";
import { registerNotificationsI18n } from "../src/i18n/keys.js";
import {
  CategorySwitches,
  PushDeviceList,
  PushNotificationToggle,
  QuietHoursPane,
} from "../src/default/index.js";
import { crossesMidnight, quietHoursValid } from "../src/model/quietHours.js";
import { pushOptedOut, setPushOptedOut } from "../src/model/deviceReport.js";
import { useDeviceReport } from "../src/model/useDeviceReport.js";
import { useNotificationPreferences } from "../src/model/inbox.js";
import { notificationsQueryKeys } from "../src/model/queryKeys.js";
import { notificationsI18nBundleRu } from "../src/i18n/ru.js";

const BASE = "https://notifications.stapel.test/notifications/api/v1";
const DEVICE = "install-0123456789abcdef";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

function wrap(children: ReactNode): ReactElement {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const i18n = createI18n({ locale: "en" });
  registerNotificationsI18n(i18n);
  i18n.registerBundle("en", {
    "settings.notifications.outages": "Outages",
    "settings.notifications.announcements": "Announcements",
    "settings.notifications.account": "Account",
  });
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <NotificationsProvider runtime={createNotificationsRuntime({ baseUrl: BASE })}>{children}</NotificationsProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

const row = (overrides: Record<string, unknown>) => ({
  id: 1,
  token_fingerprint: "a".repeat(64),
  platform: "web",
  is_active: true,
  created_at: "2026-12-01T10:00:00Z",
  last_seen: "2026-12-20T08:00:00Z",
  device_id: null,
  ...overrides,
});

function serveDevices(devices: readonly unknown[]): void {
  server.use(http.get(`${BASE}/devices/`, () => HttpResponse.json(devices)));
}

describe("this device, found by its installation id", () => {
  it("a token rotated since the row was written is still this device: ON", async () => {
    serveDevices([row({ id: 5, device_id: DEVICE })]);
    render(
      wrap(
        <PushNotificationToggle
          deviceId={DEVICE}
          getToken={() => Promise.resolve("rotated")}
          currentToken={() => Promise.resolve("rotated")}
        />
      )
    );
    await waitFor(() => expect(screen.getByTestId("push-state").textContent).toBe("On for this device"));
  });

  it("a tokenless denied row is this device and it is OFF, not on", async () => {
    serveDevices([row({ id: 6, device_id: DEVICE, token_fingerprint: "", permission: "denied" })]);
    render(
      wrap(
        <PushNotificationToggle
          deviceId={DEVICE}
          getToken={() => Promise.resolve("t")}
          currentToken={() => Promise.resolve(null)}
        />
      )
    );
    await waitFor(() => expect(screen.getByTestId("push-state").textContent).toBe("Off for this device"));
  });

  it("a browser that already refused shows the refusal on mount, with the way back", async () => {
    serveDevices([]);
    render(
      wrap(
        <PushNotificationToggle
          deviceId={DEVICE}
          permission={() => "denied"}
          getToken={() => Promise.resolve("t")}
          currentToken={() => Promise.resolve(null)}
        />
      )
    );
    await waitFor(() =>
      expect(screen.getByTestId("push-state").textContent).toBe("Notifications are blocked in this browser")
    );
    expect(screen.getByText("Allow notifications for this site in your browser settings, then try again.")).toBeDefined();
  });

  it("iOS Safari in a tab: the flow's needs-install ending is its own state with the instructions", async () => {
    serveDevices([]);
    const needsInstall = (): Promise<string> => {
      const error = new Error("needs install");
      error.name = "PushNeedsInstallError";
      return Promise.reject(error);
    };
    render(wrap(<PushNotificationToggle deviceId={DEVICE} getToken={needsInstall} currentToken={() => Promise.resolve(null)} />));
    await waitFor(() => expect(screen.getByTestId("push-state").textContent).toBe("Off for this device"));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() =>
      expect(screen.getByTestId("push-state").textContent).toBe("Add this app to your home screen first")
    );
    expect(screen.getByText(/Add to Home Screen/)).toBeDefined();
  });

  it("our rationale closed (AbortError) is no error at all", async () => {
    serveDevices([]);
    const closed = (): Promise<string> => {
      const error = new Error("closed");
      error.name = "AbortError";
      return Promise.reject(error);
    };
    render(wrap(<PushNotificationToggle deviceId={DEVICE} getToken={closed} currentToken={() => Promise.resolve(null)} />));
    await waitFor(() => expect(screen.getByTestId("push-state").textContent).toBe("Off for this device"));
    fireEvent.click(screen.getByRole("switch"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId("push-state").textContent).toBe("Off for this device");
    expect(screen.queryByTestId("push-token-error")).toBeNull();
  });

  it("turning push on registers the token with the device's state", async () => {
    serveDevices([]);
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post(`${BASE}/devices/`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ token: "fresh", platform: "web" }, { status: 201 });
      })
    );
    render(
      wrap(
        <PushNotificationToggle
          deviceId={DEVICE}
          appVersion="3.0.0"
          getToken={() => Promise.resolve("fresh")}
          currentToken={() => Promise.resolve(null)}
        />
      )
    );
    await waitFor(() => expect(screen.getByTestId("push-state").textContent).toBe("Off for this device"));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({ token: "fresh", platform: "web", device_id: DEVICE, permission: "granted", app_version: "3.0.0" });
    expect(typeof (body as unknown as Record<string, unknown>).timezone).toBe("string");
  });
});

describe("<PushDeviceList/> — permission and last seen", () => {
  it("tags a device that reported denied, shows last seen and the app version", async () => {
    serveDevices([
      row({ id: 1, permission: "denied", token_fingerprint: "", device_id: "other-installation-1", app_version: "2.4.1" }),
      row({ id: 2, permission: "granted" }),
    ]);
    render(wrap(<PushDeviceList />));
    const rows = await screen.findAllByTestId("push-device-row");
    expect(within(rows[0] as HTMLElement).getByTestId("push-device-permission").textContent).toBe("Notifications blocked");
    expect(within(rows[0] as HTMLElement).getByTestId("push-device-last-seen").textContent).toMatch(/^Last seen .+ · Version 2\.4\.1$/);
    expect(within(rows[1] as HTMLElement).queryByTestId("push-device-permission")).toBeNull();
  });
});

// ── quiet hours ──────────────────────────────────────────────────────────────

function preferences(quiet: Record<string, unknown>, categories: readonly unknown[] = []) {
  return { categories, quiet_hours: quiet, scope_key: null };
}

describe("quiet hours, the draft rules", () => {
  it("crossing midnight, and what can be saved", () => {
    expect(crossesMidnight({ start: "22:00", end: "07:00" })).toBe(true);
    expect(crossesMidnight({ start: "08:00", end: "17:00" })).toBe(false);
    expect(quietHoursValid({ start: "22:00", end: "22:00" })).toBe(false);
    expect(quietHoursValid({ start: "24:00", end: "07:00" })).toBe(false);
    expect(quietHoursValid({ start: "", end: "07:00" })).toBe(false);
  });
});

describe("<QuietHoursPane/>", () => {
  it("edits the one window and saves it; the server's answer is what stays on screen", async () => {
    let patched: Record<string, unknown> | null = null;
    server.use(
      http.get(`${BASE}/preferences/`, () =>
        HttpResponse.json(preferences({ enabled: false, start: "22:00", end: "08:00", timezone: null }))
      ),
      http.patch(`${BASE}/preferences/`, async ({ request }) => {
        patched = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(preferences({ ...(patched.quiet_hours as object) }));
      })
    );
    render(wrap(<QuietHoursPane deviceTimezone="Europe/Madrid" />));
    await screen.findByTestId("quiet-switch");
    expect(screen.getByText("Time zone: Europe/Madrid")).toBeDefined();
    expect(screen.getByText("Follows this device's time zone")).toBeDefined();
    // Unchanged: Save is off, and says why.
    expect(screen.getByTestId("quiet-save-gate").getAttribute("data-stapel-gated")).toBe("blocked");

    fireEvent.click(screen.getByTestId("quiet-switch"));
    fireEvent.change(screen.getByTestId("quiet-end"), { target: { value: "07:30" } });
    expect(screen.getByTestId("quiet-overnight").textContent).toBe("Runs overnight, until 07:30 the next day");
    fireEvent.click(screen.getByTestId("quiet-save"));
    await waitFor(() => expect(patched).not.toBeNull());
    expect(patched).toEqual({ quiet_hours: { enabled: true, start: "22:00", end: "07:30", timezone: null } });
    await waitFor(() => expect(screen.getByTestId("quiet-saved")).toBeDefined());
  });

  it("pins this device's zone, and a window of equal times cannot be saved", async () => {
    let patched: Record<string, unknown> | null = null;
    server.use(
      http.get(`${BASE}/preferences/`, () =>
        HttpResponse.json(preferences({ enabled: true, start: "22:00", end: "07:00", timezone: null }))
      ),
      http.patch(`${BASE}/preferences/`, async ({ request }) => {
        patched = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(preferences({ ...(patched.quiet_hours as object) }));
      })
    );
    render(wrap(<QuietHoursPane deviceTimezone="Asia/Tokyo" />));
    await screen.findByTestId("quiet-switch");
    fireEvent.change(screen.getByTestId("quiet-end"), { target: { value: "22:00" } });
    expect(screen.getByTestId("quiet-save-gate").getAttribute("data-stapel-gated")).toBe("blocked");
    expect(screen.getByText("Enter both times as HH:MM, and make them different.")).toBeDefined();
    fireEvent.change(screen.getByTestId("quiet-end"), { target: { value: "06:00" } });
    fireEvent.click(screen.getByTestId("quiet-zone-pin"));
    fireEvent.click(screen.getByTestId("quiet-save"));
    await waitFor(() => expect(patched).not.toBeNull());
    expect(patched).toEqual({ quiet_hours: { enabled: true, start: "22:00", end: "06:00", timezone: "Asia/Tokyo" } });
    await waitFor(() => expect(screen.getByTestId("quiet-zone").getAttribute("data-zone")).toBe("Asia/Tokyo"));
    expect(screen.getByTestId("quiet-zone-follow")).toBeDefined();
  });

  it("a refused save says why and keeps the draft", async () => {
    server.use(
      http.get(`${BASE}/preferences/`, () =>
        HttpResponse.json(preferences({ enabled: true, start: "22:00", end: "07:00", timezone: null }))
      ),
      http.patch(`${BASE}/preferences/`, () =>
        HttpResponse.json(
          { localizable_error: "error.400.invalid_timezone", error: "Unknown time zone.", params: {} },
          { status: 400 }
        )
      )
    );
    render(wrap(<QuietHoursPane deviceTimezone="Mars/Olympus" />));
    await screen.findByTestId("quiet-switch");
    fireEvent.click(screen.getByTestId("quiet-zone-pin"));
    fireEvent.click(screen.getByTestId("quiet-save"));
    await waitFor(() => expect(screen.getByTestId("quiet-error")).toBeDefined());
    expect(screen.getByTestId("quiet-zone").getAttribute("data-zone")).toBe("Mars/Olympus");
    expect(screen.queryByTestId("quiet-saved")).toBeNull();
  });
});

// ── category switches ────────────────────────────────────────────────────────

const CATEGORIES = [
  {
    category: "outages",
    title_key: "settings.notifications.outages",
    mandatory: false,
    channels: [{ channel: "push", enabled: true, default: true }],
  },
  {
    category: "account",
    title_key: "settings.notifications.account",
    mandatory: true,
    channels: [{ channel: "push", enabled: true, default: true }],
  },
  {
    category: "digest_mail",
    title_key: "settings.notifications.digest_mail",
    mandatory: false,
    channels: [{ channel: "email", enabled: true, default: true }],
  },
];

describe("<CategorySwitches/>", () => {
  it("one switch per category that uses push; mandatory ones locked with the reason", async () => {
    server.use(
      http.get(`${BASE}/preferences/`, () =>
        HttpResponse.json(preferences({ enabled: false, start: "22:00", end: "07:00" }, CATEGORIES))
      )
    );
    render(wrap(<CategorySwitches />));
    const rows = await screen.findAllByTestId("category-row");
    expect(rows.map((r) => r.getAttribute("data-category"))).toEqual(["outages", "account"]);
    const account = rows[1] as HTMLElement;
    expect(within(account).getByRole("switch").getAttribute("aria-disabled")).toBe("true");
    expect(within(account).getByText("Always on: these are about your account")).toBeDefined();
  });

  it("a press sends the switch, and the position is the server's answer", async () => {
    let patched: Record<string, unknown> | null = null;
    server.use(
      http.get(`${BASE}/preferences/`, () =>
        HttpResponse.json(preferences({ enabled: false, start: "22:00", end: "07:00" }, CATEGORIES))
      ),
      http.patch(`${BASE}/preferences/`, async ({ request }) => {
        patched = (await request.json()) as Record<string, unknown>;
        const next = CATEGORIES.map((c) =>
          c.category === "outages" ? { ...c, channels: [{ channel: "push", enabled: false, default: true }] } : c
        );
        return HttpResponse.json(preferences({ enabled: false, start: "22:00", end: "07:00" }, next));
      })
    );
    render(wrap(<CategorySwitches />));
    const rows = await screen.findAllByTestId("category-row");
    const outages = within(rows[0] as HTMLElement).getByRole("switch");
    expect(outages.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(outages);
    await waitFor(() => expect(patched).not.toBeNull());
    expect(patched).toEqual({ switches: [{ category: "outages", channel: "push", enabled: false }] });
    await waitFor(() =>
      expect(within(screen.getAllByTestId("category-row")[0] as HTMLElement).getByRole("switch").getAttribute("aria-checked")).toBe("false")
    );
  });

  it("a refused write leaves the switch where it was and says why", async () => {
    server.use(
      http.get(`${BASE}/preferences/`, () =>
        HttpResponse.json(preferences({ enabled: false, start: "22:00", end: "07:00" }, CATEGORIES))
      ),
      http.patch(`${BASE}/preferences/`, () =>
        HttpResponse.json(
          { localizable_error: "error.400.notification_category_mandatory", error: "Mandatory.", params: {} },
          { status: 400 }
        )
      )
    );
    render(wrap(<CategorySwitches />));
    const rows = await screen.findAllByTestId("category-row");
    fireEvent.click(within(rows[0] as HTMLElement).getByRole("switch"));
    await waitFor(() => expect(screen.getByTestId("categories-error")).toBeDefined());
    expect(within(screen.getAllByTestId("category-row")[0] as HTMLElement).getByRole("switch").getAttribute("aria-checked")).toBe("true");
  });
});

// ── the switch and the device report: the per-account opt-out ────────────────

describe("the switch records the opt-out for its account", () => {
  const ACCOUNT = "switch-account";

  it("off sets it; a failed off restores it", async () => {
    await setPushOptedOut(false, ACCOUNT);
    serveDevices([row({ id: 9, device_id: DEVICE })]);
    let status = 500;
    server.use(
      http.delete(`${BASE}/devices/by-id/:id/`, () =>
        status === 204
          ? new HttpResponse(null, { status: 204 })
          : HttpResponse.json({ localizable_error: "stapel.http.500", error: "x", params: {} }, { status })
      )
    );
    render(
      wrap(
        <PushNotificationToggle
          accountKey={ACCOUNT}
          deviceId={DEVICE}
          getToken={() => Promise.resolve("tok")}
          currentToken={() => Promise.resolve("tok")}
        />
      )
    );
    await waitFor(() => expect(screen.getByTestId("push-state").textContent).toBe("On for this device"));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(screen.getByTestId("push-error")).toBeDefined());
    // Set before the removal, restored once it failed.
    await waitFor(async () => expect(await pushOptedOut(ACCOUNT)).toBe(false));
    status = 204;
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(async () => expect(await pushOptedOut(ACCOUNT)).toBe(true));
    expect(await pushOptedOut("another-account")).toBe(false);
  });

  it("a report that runs while off is being removed does not register the token again", async () => {
    await setPushOptedOut(false, ACCOUNT);
    serveDevices([row({ id: 9, device_id: DEVICE })]);
    const bodies: Record<string, unknown>[] = [];
    let release: () => void = () => undefined;
    let removing = false;
    server.use(
      http.post(`${BASE}/devices/`, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ token: "tok", platform: "web" }, { status: 201 });
      }),
      http.delete(`${BASE}/devices/by-id/:id/`, async () => {
        removing = true;
        await new Promise<void>((r) => {
          release = r;
        });
        return new HttpResponse(null, { status: 204 });
      })
    );
    function Reporter() {
      useDeviceReport({
        accountKey: ACCOUNT,
        currentToken: () => Promise.resolve("tok"),
        permission: () => "granted",
        deviceId: DEVICE,
        sessionKey: () => null,
        // Every trigger is sent: the race is visible, not hidden by freshness.
        freshForMs: 0,
      });
      return null;
    }
    render(
      wrap(
        <>
          <Reporter />
          <PushNotificationToggle
            accountKey={ACCOUNT}
            deviceId={DEVICE}
            getToken={() => Promise.resolve("tok")}
            currentToken={() => Promise.resolve("tok")}
          />
        </>
      )
    );
    await waitFor(() => expect(bodies).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId("push-state").textContent).toBe("On for this device"));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(removing).toBe(true));
    // The app comes back to the foreground while the server is removing the row.
    act(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await new Promise((r) => setTimeout(r, 50));
    release();
    await waitFor(async () => expect(await pushOptedOut(ACCOUNT)).toBe(true));
    expect(bodies).toHaveLength(1);
  });

  it("off, then on again: the opt-out is cleared and a rotated token is reported", async () => {
    await setPushOptedOut(true, ACCOUNT);
    serveDevices([]);
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post(`${BASE}/devices/`, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ token: "x", platform: "web" }, { status: 201 });
      })
    );
    render(
      wrap(
        <PushNotificationToggle
          accountKey={ACCOUNT}
          deviceId={DEVICE}
          getToken={() => Promise.resolve("fresh")}
          currentToken={() => Promise.resolve(null)}
        />
      )
    );
    await waitFor(() => expect(screen.getByTestId("push-state").textContent).toBe("Off for this device"));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(bodies).toHaveLength(1));
    await waitFor(async () => expect(await pushOptedOut(ACCOUNT)).toBe(false));
    cleanup();
    // The browser later rotates the token: the report registers it.
    renderHook(
      () =>
        useDeviceReport({
          accountKey: ACCOUNT,
          currentToken: () => Promise.resolve("rotated"),
          permission: () => "granted",
          deviceId: DEVICE,
          sessionKey: () => null,
        }),
      { wrapper: (props: { children: ReactNode }) => wrap(props.children) }
    );
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toMatchObject({ token: "rotated", device_id: DEVICE });
  });

  it("turning push on resends without a zone the server refuses", async () => {
    serveDevices([]);
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post(`${BASE}/devices/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        bodies.push(body);
        return "timezone" in body
          ? HttpResponse.json({ localizable_error: "error.400.invalid_timezone", error: "x", params: {} }, { status: 400 })
          : HttpResponse.json({ token: "fresh", platform: "web" }, { status: 201 });
      })
    );
    render(wrap(<PushNotificationToggle deviceId={DEVICE} getToken={() => Promise.resolve("fresh")} currentToken={() => Promise.resolve(null)} />));
    await waitFor(() => expect(screen.getByTestId("push-state").textContent).toBe("Off for this device"));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toMatchObject({ token: "fresh", device_id: DEVICE });
    expect(bodies[1]).not.toHaveProperty("timezone");
    expect(screen.queryByTestId("push-error")).toBeNull();
  });

  it("a token row that reported denied is OFF even while the provider still takes it", async () => {
    serveDevices([row({ id: 7, device_id: DEVICE, permission: "denied", is_active: true })]);
    render(wrap(<PushNotificationToggle deviceId={DEVICE} getToken={() => Promise.resolve("t")} currentToken={() => Promise.resolve("t")} />));
    await waitFor(() => expect(screen.getByTestId("push-state").textContent).toBe("Off for this device"));
  });
});

describe("quiet hours, more", () => {
  it("a disabled window with equal times can be saved (that is how a stored empty window is switched off)", () => {
    expect(quietHoursValid({ enabled: false, start: "22:00", end: "22:00" })).toBe(true);
    expect(quietHoursValid({ enabled: true, start: "22:00", end: "22:00" })).toBe(false);
    expect(quietHoursValid({ enabled: false, start: "25:00", end: "22:00" })).toBe(false);
  });

  it("a refetch reseeds an untouched draft; an edited draft is kept", async () => {
    let stored = { enabled: true, start: "22:00", end: "07:00", timezone: null };
    server.use(http.get(`${BASE}/preferences/`, () => HttpResponse.json(preferences(stored))));
    let refetch: () => void = () => undefined;
    function Refetcher() {
      const query = useNotificationPreferences();
      refetch = () => {
        void query.refetch();
      };
      return null;
    }
    render(
      wrap(
        <>
          <Refetcher />
          <QuietHoursPane deviceTimezone="Europe/Madrid" />
        </>
      )
    );
    await screen.findByTestId("quiet-switch");
    stored = { ...stored, start: "21:00" };
    act(() => {
      refetch();
    });
    await waitFor(() => expect((screen.getByTestId("quiet-start") as HTMLInputElement).value).toBe("21:00"));
    fireEvent.change(screen.getByTestId("quiet-end"), { target: { value: "06:00" } });
    stored = { ...stored, start: "20:00" };
    act(() => {
      refetch();
    });
    await new Promise((r) => setTimeout(r, 30));
    expect((screen.getByTestId("quiet-start") as HTMLInputElement).value).toBe("21:00");
    expect((screen.getByTestId("quiet-end") as HTMLInputElement).value).toBe("06:00");
  });

  it("switching off a stored window of equal times is allowed", async () => {
    let patched: Record<string, unknown> | null = null;
    server.use(
      http.get(`${BASE}/preferences/`, () =>
        HttpResponse.json(preferences({ enabled: true, start: "22:00", end: "22:00", timezone: null }))
      ),
      http.patch(`${BASE}/preferences/`, async ({ request }) => {
        patched = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(preferences({ ...(patched.quiet_hours as object) }));
      })
    );
    render(wrap(<QuietHoursPane deviceTimezone="Europe/Madrid" />));
    await screen.findByTestId("quiet-switch");
    fireEvent.click(screen.getByTestId("quiet-switch"));
    expect(screen.getByTestId("quiet-save-gate").getAttribute("data-stapel-gated")).not.toBe("blocked");
    fireEvent.click(screen.getByTestId("quiet-save"));
    await waitFor(() => expect(patched).toEqual({ quiet_hours: { enabled: false, start: "22:00", end: "22:00", timezone: null } }));
  });

  it("a save moves the window in every cached scope, not only the unscoped one", async () => {
    server.use(
      http.get(`${BASE}/preferences/`, ({ request }) => {
        const scope = new URL(request.url).searchParams.get("scope_key");
        return HttpResponse.json({ ...preferences({ enabled: false, start: "22:00", end: "07:00", timezone: null }), scope_key: scope });
      }),
      http.patch(`${BASE}/preferences/`, async ({ request }) => {
        const patch = (await request.json()) as { quiet_hours: object };
        return HttpResponse.json(preferences({ ...patch.quiet_hours }));
      })
    );
    function ScopedStart() {
      const query = useNotificationPreferences("team-1");
      return <span data-testid="scoped-start">{query.isSuccess ? query.data.quiet_hours.start : ""}</span>;
    }
    render(
      wrap(
        <>
          <ScopedStart />
          <QuietHoursPane deviceTimezone="Europe/Madrid" />
        </>
      )
    );
    await waitFor(() => expect(screen.getByTestId("scoped-start").textContent).toBe("22:00"));
    fireEvent.click(screen.getByTestId("quiet-switch"));
    fireEvent.change(screen.getByTestId("quiet-start"), { target: { value: "23:00" } });
    fireEvent.click(screen.getByTestId("quiet-save"));
    await waitFor(() => expect(screen.getByTestId("scoped-start").textContent).toBe("23:00"));
    expect(notificationsQueryKeys.preferencesAll()).toEqual(["notifications", "preferences"]);
  });
});

describe("<CategorySwitches/> — two rows at once", () => {
  it("each pressed row keeps its own spinner until its own answer", async () => {
    const answers: (() => void)[] = [];
    const all = [
      ...CATEGORIES,
      { category: "announcements", title_key: "settings.notifications.announcements", mandatory: false, channels: [{ channel: "push", enabled: true, default: true }] },
    ];
    server.use(
      http.get(`${BASE}/preferences/`, () => HttpResponse.json(preferences({ enabled: false, start: "22:00", end: "07:00" }, all))),
      http.patch(`${BASE}/preferences/`, async () => {
        await new Promise<void>((resolve) => answers.push(resolve));
        return HttpResponse.json(preferences({ enabled: false, start: "22:00", end: "07:00" }, all));
      })
    );
    render(wrap(<CategorySwitches />));
    const rows = await screen.findAllByTestId("category-row");
    const loading = (r: HTMLElement) => within(r).getByRole("switch").className.includes("ant-switch-loading");
    fireEvent.click(within(rows[0] as HTMLElement).getByRole("switch"));
    fireEvent.click(within(rows[2] as HTMLElement).getByRole("switch"));
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(loading(rows[0] as HTMLElement)).toBe(true);
    expect(loading(rows[2] as HTMLElement)).toBe(true);
    answers[1]?.();
    await waitFor(() => expect(loading(screen.getAllByTestId("category-row")[2] as HTMLElement)).toBe(false));
    expect(loading(screen.getAllByTestId("category-row")[0] as HTMLElement)).toBe(true);
    answers[0]?.();
    await waitFor(() => expect(loading(screen.getAllByTestId("category-row")[0] as HTMLElement)).toBe(false));
  });
});

describe("the Russian copy", () => {
  it("says push notifications, a permission not yet asked, and how to enter the times", () => {
    expect(notificationsI18nBundleRu["notifications.categories.subtitle"]).toContain("push-уведомления по ней приходить не будут");
    expect(notificationsI18nBundleRu["notifications.devices.permission_unknown"]).toBe("Разрешение не запрошено");
    expect(notificationsI18nBundleRu["notifications.quiet.invalid"]).toBe(
      "Укажите время начала и окончания в формате ЧЧ:ММ; они должны различаться."
    );
  });
});
