/**
 * The settings surfaces the device report feeds: this device found by its
 * installation id (also a tokenless `denied` row), the permission and last
 * seen on each device, the flow's endings as states, the quiet-hours window
 * and the category switches — each against the wire.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
