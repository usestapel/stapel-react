/**
 * The device report, over the real transport (MSW answers with the bodies the
 * server sends): what is sent, on which trigger, how a failure is retried,
 * when nothing is sent, and the tokenless `denied` report — including the 400
 * a 0.34 server answers it with, which must end quietly.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { createNotificationsRuntime } from "../src/model/runtime.js";
import { NotificationsProvider } from "../src/headless/NotificationsProvider.js";
import {
  createDeviceReporter,
  deviceReportBody,
  pushInstallationId,
  pushOptedOut,
  setPushOptedOut,
} from "../src/model/deviceReport.js";
import type { DeviceReportOutcome, ReportStorage } from "../src/model/deviceReport.js";
import { PUSH_SUBSCRIBED_EVENT, useDeviceReport } from "../src/model/useDeviceReport.js";
import type { UseDeviceReportOptions } from "../src/model/useDeviceReport.js";
import type { PushPermission } from "../src/api/types.js";

const BASE = "https://notifications.stapel.test/notifications/api/v1";
const DEVICE = "install-0123456789abcdef";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

/** A `Repository`-shaped store in memory: persists across reporters in one test. */
function memoryStore(): ReportStorage & { readonly map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    get: (key) => Promise.resolve(map.get(key)),
    set: (key, value) => {
      map.set(key, value);
      return Promise.resolve();
    },
    del: (key) => {
      map.delete(key);
      return Promise.resolve();
    },
  };
}

/** Records every POST devices/ body and answers with `answer(n)` for the n-th. */
function recordPosts(answer: (n: number, body: Record<string, unknown>) => Response = () => created()) {
  const bodies: Record<string, unknown>[] = [];
  server.use(
    http.post(`${BASE}/devices/`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      bodies.push(body);
      return answer(bodies.length, body);
    })
  );
  return bodies;
}

function created(token = "tok-1"): Response {
  return HttpResponse.json({ token, platform: "web", device_id: DEVICE, session_bound: true }, { status: 201 });
}

function api() {
  return createNotificationsRuntime({ baseUrl: BASE }).api;
}

const snapshot = (token: string | null, permission: PushPermission = "granted") => () =>
  Promise.resolve({ token, permission });

const zone = () => "Europe/Berlin";
const locale = () => "de-DE";

describe("the report body", () => {
  it("carries token, device id, permission, zone, locale and app version", () => {
    expect(
      deviceReportBody(
        { token: "t", permission: "granted" },
        { platform: "web", deviceId: DEVICE, appVersion: "2.4.1", timezone: "Asia/Tokyo", locale: "ja" }
      )
    ).toEqual({
      platform: "web",
      token: "t",
      device_id: DEVICE,
      permission: "granted",
      timezone: "Asia/Tokyo",
      locale: "ja",
      app_version: "2.4.1",
    });
  });

  it("denied without a token is a tokenless report; anything else without a token is nothing", () => {
    expect(deviceReportBody({ token: null, permission: "denied" }, { platform: "web", deviceId: DEVICE })).toEqual({
      platform: "web",
      device_id: DEVICE,
      permission: "denied",
    });
    expect(deviceReportBody({ token: null, permission: "granted" }, { platform: "web", deviceId: DEVICE })).toBeNull();
    expect(deviceReportBody({ token: "", permission: "unknown" }, { platform: "web", deviceId: DEVICE })).toBeNull();
  });
});

describe("createDeviceReporter", () => {
  it("sends, then skips an identical report while it is fresh, and sends again once it changed", async () => {
    const bodies = recordPosts();
    const storage = memoryStore();
    let token = "tok-1";
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: () => Promise.resolve({ token, permission: "granted" }),
      accountKey: "u1",
      deviceId: DEVICE,
      appVersion: "2.4.1",
      timezone: zone,
      locale,
      storage,
    });
    expect((await reporter.report("start")).type).toBe("sent");
    expect(bodies[0]).toEqual({
      platform: "web",
      token: "tok-1",
      device_id: DEVICE,
      permission: "granted",
      timezone: "Europe/Berlin",
      locale: "de-DE",
      app_version: "2.4.1",
    });
    expect((await reporter.report("foreground")).type).toBe("fresh");
    token = "tok-2"; // FCM rotated the token
    expect((await reporter.report("foreground")).type).toBe("sent");
    expect(bodies).toHaveLength(2);
    expect(bodies[1]?.token).toBe("tok-2");
  });

  it("the freshness survives a reload (same store), but not a different account or the window's end", async () => {
    const bodies = recordPosts();
    const storage = memoryStore();
    let clock = 1_000_000;
    const make = (accountKey: string) =>
      createDeviceReporter({
        send: (r) => api().reportDevice(r),
        snapshot: snapshot("tok-1"),
        accountKey,
        deviceId: DEVICE,
        timezone: zone,
        locale,
        storage,
        freshForMs: 60_000,
        now: () => clock,
      });
    await make("u1").report("start");
    expect((await make("u1").report("start")).type).toBe("fresh");
    expect((await make("u2").report("start")).type).toBe("sent");
    clock += 61_000;
    expect((await make("u2").report("start")).type).toBe("sent");
    expect(bodies).toHaveLength(3);
  });

  it("sign-in and manual reports are sent even when fresh", async () => {
    const bodies = recordPosts();
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "u1",
      deviceId: DEVICE,
      storage: null,
    });
    await reporter.report("start");
    await reporter.report("sign_in");
    await reporter.report("manual");
    expect(bodies).toHaveLength(3);
  });

  it("retries a failed report with backoff until the server acknowledges it", async () => {
    const bodies = recordPosts((n) =>
      n < 3 ? new HttpResponse(null, { status: 503 }) : created()
    );
    const outcomes: DeviceReportOutcome[] = [];
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "u1",
      deviceId: DEVICE,
      storage: null,
      retryDelaysMs: [20, 40, 80],
      onOutcome: (o) => outcomes.push(o),
    });
    const first = await reporter.report("start");
    expect(first).toEqual({ type: "failed", status: 503, retryIn: 20 });
    await waitFor(() => expect(outcomes.at(-1)?.type).toBe("sent"));
    expect(bodies).toHaveLength(3);
    expect(outcomes.map((o) => o.type)).toEqual(["failed", "failed", "sent"]);
    reporter.dispose();
  });

  it("a network failure is retried too; once the backoff is spent it waits for the next trigger", async () => {
    let calls = 0;
    server.use(
      http.post(`${BASE}/devices/`, () => {
        calls += 1;
        return HttpResponse.error();
      })
    );
    const outcomes: DeviceReportOutcome[] = [];
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "u1",
      deviceId: DEVICE,
      storage: null,
      retryDelaysMs: [10, 10],
      onOutcome: (o) => outcomes.push(o),
    });
    await reporter.report("start");
    await waitFor(() => expect(outcomes).toHaveLength(3));
    expect(outcomes.at(-1)).toMatchObject({ type: "failed", retryIn: null });
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toBe(3);
    await reporter.report("foreground");
    expect(calls).toBe(4);
    reporter.dispose();
  });

  it("a later trigger replaces a pending retry instead of stacking a second one", async () => {
    let calls = 0;
    server.use(
      http.post(`${BASE}/devices/`, () => {
        calls += 1;
        return calls === 1 ? new HttpResponse(null, { status: 502 }) : created();
      })
    );
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "u1",
      deviceId: DEVICE,
      storage: null,
      retryDelaysMs: [30],
    });
    await reporter.report("start");
    expect((await reporter.report("foreground")).type).toBe("sent");
    await new Promise((r) => setTimeout(r, 60));
    expect(calls).toBe(2);
  });

  it("reports a refusal WITHOUT a token, under the installation id", async () => {
    const bodies = recordPosts(() => created(""));
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot(null, "denied"),
      accountKey: "u1",
      deviceId: DEVICE,
      timezone: zone,
      locale,
      storage: null,
    });
    expect((await reporter.report("permission")).type).toBe("sent");
    expect(bodies[0]).toEqual({
      platform: "web",
      device_id: DEVICE,
      permission: "denied",
      timezone: "Europe/Berlin",
      locale: "de-DE",
    });
    expect(bodies[0]).not.toHaveProperty("token");
  });

  it("a 0.34 server's 400 on the tokenless report ends quietly: no retry, no storm, no throw", async () => {
    const bodies = recordPosts(() =>
      HttpResponse.json({ token: ["This field is required."] }, { status: 400 })
    );
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot(null, "denied"),
      accountKey: "u1",
      deviceId: DEVICE,
      storage: memoryStore(),
      retryDelaysMs: [5, 5, 5],
    });
    expect(await reporter.report("start")).toMatchObject({ type: "refused", status: 400, settled: true, retryIn: null });
    await new Promise((r) => setTimeout(r, 40));
    expect(bodies).toHaveLength(1);
    // Every foreground return in the next hour finds the same report settled.
    expect((await reporter.report("foreground")).type).toBe("fresh");
    expect((await reporter.report("permission")).type).toBe("fresh");
    expect(bodies).toHaveLength(1);
  });

  it("nothing to report — no token, not refused — sends nothing", async () => {
    const bodies = recordPosts();
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot(null, "unknown"),
      accountKey: "u1",
      deviceId: DEVICE,
      storage: null,
    });
    expect((await reporter.report("start")).type).toBe("nothing");
    expect(bodies).toHaveLength(0);
  });

  it("disposed, it stops: a pending retry never fires", async () => {
    const bodies = recordPosts(() => new HttpResponse(null, { status: 500 }));
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "u1",
      deviceId: DEVICE,
      storage: null,
      retryDelaysMs: [10],
    });
    await reporter.report("start");
    reporter.dispose();
    await new Promise((r) => setTimeout(r, 40));
    expect(bodies).toHaveLength(1);
    expect((await reporter.report("foreground")).type).toBe("stopped");
  });
});

describe("pushInstallationId", () => {
  it("is generated once and kept, in the server's device_id shape", async () => {
    const storage = memoryStore();
    const first = await pushInstallationId(storage);
    expect(first).toMatch(/^[A-Za-z0-9\-._~:+/=]{16,255}$/);
    expect(await pushInstallationId(storage)).toBe(first);
    const [a, b] = await Promise.all([pushInstallationId(memoryStore()), pushInstallationId(storage)]);
    expect(b).toBe(first);
    expect(a).not.toBe(first);
  });
});

// ── the hook: the browser's triggers ─────────────────────────────────────────

function wrapper(props: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <NotificationsProvider runtime={createNotificationsRuntime({ baseUrl: BASE })}>{props.children}</NotificationsProvider>
    </QueryClientProvider>
  );
}

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useDeviceReport — the triggers", () => {
  let permissionStatus: { onchange: (() => void) | null };
  beforeEach(() => {
    permissionStatus = { onchange: null };
    vi.stubGlobal("navigator", {
      ...navigator,
      language: "es-ES",
      permissions: { query: () => Promise.resolve(permissionStatus) },
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function base(overrides: Partial<UseDeviceReportOptions> = {}): UseDeviceReportOptions {
    return {
      accountKey: "u1",
      currentToken: () => Promise.resolve("tok-1"),
      permission: () => "granted",
      deviceId: DEVICE,
      appVersion: "2.4.1",
      storage: memoryStore(),
      freshForMs: 0,
      ...overrides,
    };
  }

  it("reports on start, on every return to the foreground, and on a permission change", async () => {
    const bodies = recordPosts();
    const options = base();
    renderHook(() => useDeviceReport(options), { wrapper });
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ token: "tok-1", device_id: DEVICE, permission: "granted", locale: "es-ES", app_version: "2.4.1" });
    expect(typeof bodies[0]?.timezone).toBe("string");

    act(() => {
      setVisibility("hidden");
    });
    act(() => {
      setVisibility("visible");
    });
    await waitFor(() => expect(bodies).toHaveLength(2));

    await waitFor(() => expect(permissionStatus.onchange).not.toBeNull());
    act(() => {
      permissionStatus.onchange?.();
    });
    await waitFor(() => expect(bodies).toHaveLength(3));
  });

  it("signed out reports nothing; signing in reports at once, even inside the freshness window", async () => {
    const bodies = recordPosts();
    const storage = memoryStore();
    const { rerender } = renderHook((props: { account: string | null }) =>
      useDeviceReport(base({ accountKey: props.account, storage, freshForMs: 3_600_000 })),
      { wrapper, initialProps: { account: null as string | null } }
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(bodies).toHaveLength(0);
    rerender({ account: "u1" });
    await waitFor(() => expect(bodies).toHaveLength(1));
    rerender({ account: null });
    rerender({ account: "u1" });
    await waitFor(() => expect(bodies).toHaveLength(2));
  });

  it("a denied permission is reported without a token; a 400 from an old server stays silent", async () => {
    const bodies = recordPosts(() => HttpResponse.json({ token: ["This field is required."] }, { status: 400 }));
    const outcomes: DeviceReportOutcome[] = [];
    const currentToken = vi.fn(() => Promise.resolve("tok-1"));
    renderHook(
      () =>
        useDeviceReport(
          base({ permission: () => "denied", currentToken, freshForMs: 3_600_000, onOutcome: (o) => outcomes.push(o) })
        ),
      { wrapper }
    );
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect(outcomes[0]).toMatchObject({ type: "refused", status: 400, settled: true });
    expect(bodies[0]).not.toHaveProperty("token");
    expect(bodies[0]).toMatchObject({ permission: "denied", device_id: DEVICE });
    expect(currentToken).not.toHaveBeenCalled();
    act(() => {
      setVisibility("visible");
    });
    await waitFor(() => expect(outcomes).toHaveLength(2));
    expect(outcomes[1]?.type).toBe("fresh");
    expect(bodies).toHaveLength(1);
  });

  it("after the switch turned push off, the browser's token is not registered again", async () => {
    const bodies = recordPosts();
    const storage = memoryStore();
    await setPushOptedOut(true, "u1", storage);
    const outcomes: DeviceReportOutcome[] = [];
    renderHook(() => useDeviceReport(base({ storage, onOutcome: (o) => outcomes.push(o) })), { wrapper });
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect(outcomes[0]?.type).toBe("nothing");
    expect(bodies).toHaveLength(0);
  });
});

// ── refusals: what is settled, what is retried, what is dropped ─────────────

function refusal(code: string, params: Record<string, unknown> = {}, status = 400): Response {
  return HttpResponse.json({ localizable_error: code, error: code, params }, { status });
}

describe("createDeviceReporter — refused state fields", () => {
  it("never sends a placeholder zone the engine answers when it cannot map the OS zone", async () => {
    const bodies = recordPosts();
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "zone-a",
      deviceId: DEVICE,
      timezone: () => "Etc/Unknown",
      locale,
      storage: null,
    });
    expect((await reporter.report("manual")).type).toBe("sent");
    expect(bodies[0]).not.toHaveProperty("timezone");
    expect(bodies[0]).toMatchObject({ token: "tok-1", locale: "de-DE" });
  });

  it("a 400 invalid_timezone drops the zone and resends the token at once; the zone is never sent again", async () => {
    const bodies = recordPosts((_n, body) =>
      "timezone" in body ? refusal("error.400.invalid_timezone", { timezone: body.timezone }) : created()
    );
    const storage = memoryStore();
    const make = () =>
      createDeviceReporter({
        send: (r) => api().reportDevice(r),
        snapshot: snapshot("tok-1"),
        accountKey: "zone-b",
        deviceId: DEVICE,
        timezone: () => "Europe/Kyiv",
        locale,
        storage,
      });
    const outcome = await make().report("manual");
    expect(outcome.type).toBe("sent");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({ token: "tok-1", timezone: "Europe/Kyiv" });
    expect(bodies[1]).toMatchObject({ token: "tok-1", locale: "de-DE" });
    expect(bodies[1]).not.toHaveProperty("timezone");
    // A reload (same store): the refused zone stays out, and the report is fresh.
    expect((await make().report("foreground")).type).toBe("fresh");
    expect((await make().report("manual")).type).toBe("sent");
    expect(bodies[2]).not.toHaveProperty("timezone");
  });

  it("a 400 invalid_locale drops the locale the same way", async () => {
    const bodies = recordPosts((_n, body) =>
      "locale" in body ? refusal("error.400.invalid_locale", { locale: body.locale }) : created()
    );
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "locale-a",
      deviceId: DEVICE,
      timezone: zone,
      locale: () => "x-bogus",
      storage: null,
    });
    expect((await reporter.report("manual")).type).toBe("sent");
    expect(bodies[1]).toEqual({ platform: "web", token: "tok-1", device_id: DEVICE, permission: "granted", timezone: "Europe/Berlin" });
  });

  it("any other 4xx on a token report is not taken for an acknowledgement: retried ONCE, then sent at the next trigger", async () => {
    const outcomes: DeviceReportOutcome[] = [];
    const bodies = recordPosts((n) => (n <= 2 ? refusal("error.409.conflict", {}, 409) : created()));
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "conflict-a",
      deviceId: DEVICE,
      storage: memoryStore(),
      retryDelaysMs: [5, 5, 5],
      onOutcome: (o) => outcomes.push(o),
    });
    expect(await reporter.report("manual")).toEqual({
      type: "refused",
      status: 409,
      code: "error.409.conflict",
      settled: false,
      retryIn: 5,
    });
    await waitFor(() => expect(outcomes).toHaveLength(2));
    expect(outcomes.at(-1)).toMatchObject({ type: "refused", settled: false, retryIn: null });
    // A hopeless refusal does not walk the whole backoff: nothing more is sent.
    await new Promise((r) => setTimeout(r, 40));
    expect(bodies).toHaveLength(2);
    expect((await reporter.report("foreground")).type).toBe("sent");
    expect(bodies).toHaveLength(3);
  });

  it("a 400 on a token report that is not a zone or locale refusal and does not name the token is retried, not settled", async () => {
    const outcomes: DeviceReportOutcome[] = [];
    const bodies = recordPosts((n) => (n === 1 ? refusal("error.400.field.invalid", { field: "app_version" }) : created()));
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "bad-field-a",
      deviceId: DEVICE,
      storage: memoryStore(),
      retryDelaysMs: [5],
      onOutcome: (o) => outcomes.push(o),
    });
    expect(await reporter.report("manual")).toMatchObject({ type: "refused", status: 400, settled: false, retryIn: 5 });
    await waitFor(() => expect(outcomes.map((o) => o.type)).toEqual(["refused", "sent"]));
    expect(bodies).toHaveLength(2);
  });

  it("a refused zone is forgotten after seven days", async () => {
    let clock = 1_000_000_000_000;
    const bodies = recordPosts((_n, body) =>
      "timezone" in body && clock < 1_000_000_000_000 + 7 * 86_400_000
        ? refusal("error.400.invalid_timezone", { timezone: body.timezone })
        : created()
    );
    const storage = memoryStore();
    const make = () =>
      createDeviceReporter({
        send: (r) => api().reportDevice(r),
        snapshot: snapshot("tok-1"),
        accountKey: "zone-life-a",
        deviceId: DEVICE,
        appVersion: "1.0.0",
        timezone: () => "Europe/Kyiv",
        locale,
        storage,
        now: () => clock,
      });
    expect((await make().report("manual")).type).toBe("sent");
    clock += 6 * 86_400_000;
    await make().report("manual");
    expect(bodies.at(-1)).not.toHaveProperty("timezone");
    clock += 86_400_000;
    await make().report("manual");
    expect(bodies.at(-1)).toMatchObject({ timezone: "Europe/Kyiv" });
  });

  it("a refused zone is forgotten when the app version changes", async () => {
    const bodies = recordPosts((_n, body) =>
      "timezone" in body && body.app_version === "1.0.0"
        ? refusal("error.400.invalid_timezone", { timezone: body.timezone })
        : created()
    );
    const storage = memoryStore();
    const make = (appVersion: string) =>
      createDeviceReporter({
        send: (r) => api().reportDevice(r),
        snapshot: snapshot("tok-1"),
        accountKey: "zone-life-b",
        deviceId: DEVICE,
        appVersion,
        timezone: () => "Europe/Kyiv",
        locale,
        storage,
      });
    await make("1.0.0").report("manual");
    await make("1.0.0").report("manual");
    expect(bodies.at(-1)).not.toHaveProperty("timezone");
    await make("1.1.0").report("manual");
    expect(bodies.at(-1)).toMatchObject({ timezone: "Europe/Kyiv", app_version: "1.1.0" });
  });

  it("a 400 that names the token is settled: the same report is not sent again while fresh", async () => {
    const bodies = recordPosts(() => refusal("error.400.field.max_length", { field: "token" }));
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("t".repeat(600)),
      accountKey: "long-token",
      deviceId: DEVICE,
      storage: memoryStore(),
      retryDelaysMs: [5],
    });
    expect(await reporter.report("manual")).toMatchObject({ type: "refused", settled: true, retryIn: null });
    await new Promise((r) => setTimeout(r, 30));
    expect((await reporter.report("foreground")).type).toBe("fresh");
    expect(bodies).toHaveLength(1);
  });

  it("a guest session's 403 is settled: one request, not one per return to the foreground", async () => {
    const bodies = recordPosts(() => refusal("error.403.forbidden", {}, 403));
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "guest-a",
      deviceId: DEVICE,
      storage: memoryStore(),
      retryDelaysMs: [5],
    });
    expect(await reporter.report("manual")).toMatchObject({ type: "refused", status: 403, settled: true });
    expect((await reporter.report("foreground")).type).toBe("fresh");
    await new Promise((r) => setTimeout(r, 20));
    expect(bodies).toHaveLength(1);
  });
});

describe("createDeviceReporter — freshness", () => {
  const ackOf = (account: string, session: string, body: Record<string, unknown>, at: number) => ({
    account,
    session,
    key: JSON.stringify(body),
    at,
  });
  const fullBody = { platform: "web", token: "tok-1", device_id: DEVICE, permission: "granted", timezone: "Europe/Berlin", locale: "de-DE" };

  it("the first start of a page load is sent even when the stored acknowledgement is fresh", async () => {
    const bodies = recordPosts();
    const storage = memoryStore();
    await storage.set("report", ackOf("reload-a", "", fullBody, Date.now()));
    const make = () =>
      createDeviceReporter({
        send: (r) => api().reportDevice(r),
        snapshot: snapshot("tok-1"),
        accountKey: "reload-a",
        deviceId: DEVICE,
        timezone: zone,
        locale,
        storage,
      });
    expect((await make().report("start")).type).toBe("sent");
    expect((await make().report("start")).type).toBe("fresh");
    expect((await make().report("foreground")).type).toBe("fresh");
    expect(bodies).toHaveLength(1);
  });

  it("a forced start that failed is retried even though the old acknowledgement is fresh", async () => {
    const bodies = recordPosts((n) => (n === 1 ? new HttpResponse(null, { status: 503 }) : created()));
    const storage = memoryStore();
    await storage.set("report", ackOf("reload-b", "", fullBody, Date.now()));
    const outcomes: DeviceReportOutcome[] = [];
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "reload-b",
      deviceId: DEVICE,
      timezone: zone,
      locale,
      storage,
      retryDelaysMs: [5],
      onOutcome: (o) => outcomes.push(o),
    });
    await reporter.report("start");
    await waitFor(() => expect(outcomes).toHaveLength(2));
    expect(outcomes.map((o) => o.type)).toEqual(["failed", "sent"]);
    expect(bodies).toHaveLength(2);
  });

  it("a new session never finds the previous session's acknowledgement fresh", async () => {
    const bodies = recordPosts();
    const storage = memoryStore();
    await storage.set("report", ackOf("session-a", "sid-1", fullBody, Date.now()));
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "session-a",
      sessionKey: () => Promise.resolve("sid-2"),
      deviceId: DEVICE,
      timezone: zone,
      locale,
      storage,
    });
    expect((await reporter.report("foreground")).type).toBe("sent");
    expect((await reporter.report("foreground")).type).toBe("fresh");
    expect(bodies).toHaveLength(1);
  });

  it("an acknowledgement stamped in the future (the clock went back) is not fresh", async () => {
    const bodies = recordPosts();
    const storage = memoryStore();
    await storage.set("report", ackOf("skew-a", "", fullBody, 5_000_000));
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "skew-a",
      deviceId: DEVICE,
      timezone: zone,
      locale,
      storage,
      now: () => 1_000_000,
    });
    expect((await reporter.report("foreground")).type).toBe("sent");
    expect(bodies).toHaveLength(1);
  });
});

describe("createDeviceReporter — disposal and draining", () => {
  it("disposed while the snapshot is read, nothing is sent", async () => {
    const bodies = recordPosts();
    let release: (value: { token: string; permission: PushPermission }) => void = () => undefined;
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
      accountKey: "dispose-a",
      deviceId: DEVICE,
      storage: null,
    });
    const pending = reporter.report("manual");
    await new Promise((r) => setTimeout(r, 5));
    reporter.dispose();
    release({ token: "tok-1", permission: "granted" });
    expect((await pending).type).toBe("stopped");
    expect(bodies).toHaveLength(0);
  });

  it("drain() waits for the report in flight and stops the next ones; resume() takes them again", async () => {
    const order: string[] = [];
    server.use(
      http.post(`${BASE}/devices/`, async () => {
        await new Promise((r) => setTimeout(r, 30));
        order.push("report");
        return created();
      })
    );
    const reporter = createDeviceReporter({
      send: (r) => api().reportDevice(r),
      snapshot: snapshot("tok-1"),
      accountKey: "drain-a",
      deviceId: DEVICE,
      storage: null,
    });
    void reporter.report("manual");
    await new Promise((r) => setTimeout(r, 5));
    await reporter.drain();
    order.push("drained");
    expect(order).toEqual(["report", "drained"]);
    expect((await reporter.report("foreground")).type).toBe("stopped");
    reporter.resume();
    expect((await reporter.report("manual")).type).toBe("sent");
  });
});

// ── the hook: sign-out, the pwa bridge, the per-account opt-out ─────────────

/** One runtime and one query client for the whole test, so a re-render keeps the api. */
function stableWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const runtime = createNotificationsRuntime({ baseUrl: BASE });
  return function StableWrapper(props: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <NotificationsProvider runtime={runtime}>{props.children}</NotificationsProvider>
      </QueryClientProvider>
    );
  };
}

describe("useDeviceReport — sign-out, subscription, opt-out", () => {
  let wrapper: ReturnType<typeof stableWrapper>;
  beforeEach(() => {
    wrapper = stableWrapper();
    vi.stubGlobal("navigator", { ...navigator, language: "es-ES", permissions: undefined });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function base(overrides: Partial<UseDeviceReportOptions> = {}): UseDeviceReportOptions {
    return {
      accountKey: "hook-a",
      currentToken: () => Promise.resolve("tok-1"),
      permission: () => "granted",
      deviceId: DEVICE,
      storage: memoryStore(),
      freshForMs: 3_600_000,
      sessionKey: () => null,
      ...overrides,
    };
  }

  function recordUnregister(answer: () => Response = () => new HttpResponse(null, { status: 204 })) {
    const seen: Record<string, unknown>[] = [];
    server.use(
      http.post(`${BASE}/devices/unregister/`, async ({ request }) => {
        seen.push((await request.json()) as Record<string, unknown>);
        return answer();
      })
    );
    return seen;
  }

  it("unregister() removes the installation by device_id, after the report in flight landed", async () => {
    const order: string[] = [];
    server.use(
      http.post(`${BASE}/devices/`, async () => {
        await new Promise((r) => setTimeout(r, 40));
        order.push("report");
        return created();
      }),
      http.post(`${BASE}/devices/unregister/`, async ({ request }) => {
        order.push(`unregister ${JSON.stringify(await request.json())}`);
        return new HttpResponse(null, { status: 204 });
      })
    );
    // The token source answers the report, then fails by sign-out time.
    const currentToken = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce("tok-1")
      .mockRejectedValue(new Error("push service down"));
    const { result } = renderHook(() => useDeviceReport(base({ accountKey: "unreg-a", currentToken })), { wrapper });
    await new Promise((r) => setTimeout(r, 5));
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.unregister();
    });
    expect(outcome).toBe("removed");
    expect(order).toEqual(["report", `unregister {"device_id":"${DEVICE}"}`]);
  });

  it("after unregister() the triggers report nothing; resume() (sign-out cancelled) reports again", async () => {
    const bodies = recordPosts();
    recordUnregister();
    const outcomes: DeviceReportOutcome[] = [];
    const { result } = renderHook(
      () => useDeviceReport(base({ accountKey: "unreg-b", onOutcome: (o) => outcomes.push(o) })),
      { wrapper }
    );
    await waitFor(() => expect(bodies).toHaveLength(1));
    await act(async () => {
      await result.current.unregister();
    });
    act(() => {
      setVisibility("visible");
    });
    await waitFor(() => expect(outcomes.at(-1)?.type).toBe("stopped"));
    expect(bodies).toHaveLength(1);
    act(() => {
      result.current.resume();
    });
    // The acknowledgement was forgotten with the row: the next trigger sends.
    act(() => {
      setVisibility("visible");
    });
    await waitFor(() => expect(bodies).toHaveLength(2));
  });

  it("a server without devices/unregister/ (405) gets the token-keyed DELETE; nothing there is fine", async () => {
    recordPosts();
    recordUnregister(() => new HttpResponse(null, { status: 405 }));
    const deleted: string[] = [];
    server.use(
      http.delete(`${BASE}/devices/:token/`, ({ params }) => {
        deleted.push(String(params.token));
        return refusal("error.404.token_not_found", {}, 404);
      })
    );
    const { result } = renderHook(() => useDeviceReport(base({ accountKey: "unreg-c" })), { wrapper });
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.unregister();
    });
    expect(deleted).toEqual(["tok-1"]);
    expect(outcome).toBe("absent");
  });

  it("a 404 that is not device_not_found (no such route) falls back to the token-keyed DELETE", async () => {
    recordPosts();
    recordUnregister(() => new HttpResponse(null, { status: 404 }));
    const deleted: string[] = [];
    server.use(
      http.delete(`${BASE}/devices/:token/`, ({ params }) => {
        deleted.push(String(params.token));
        return new HttpResponse(null, { status: 204 });
      })
    );
    const { result } = renderHook(() => useDeviceReport(base({ accountKey: "unreg-404" })), { wrapper });
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.unregister();
    });
    expect(deleted).toEqual(["tok-1"]);
    expect(outcome).toBe("removed");
  });

  it("device_not_found answers absent and does NOT fall back to the DELETE", async () => {
    recordPosts();
    recordUnregister(() => refusal("error.404.device_not_found", {}, 404));
    const deleted: string[] = [];
    server.use(
      http.delete(`${BASE}/devices/:token/`, ({ params }) => {
        deleted.push(String(params.token));
        return new HttpResponse(null, { status: 204 });
      })
    );
    const { result } = renderHook(() => useDeviceReport(base({ accountKey: "unreg-absent" })), { wrapper });
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.unregister();
    });
    expect(outcome).toBe("absent");
    expect(deleted).toEqual([]);
  });

  it("a forgotten resume() after a failed sign-out is said once in development, after a grace for the sign-out itself", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      recordPosts();
      recordUnregister();
      const outcomes: DeviceReportOutcome[] = [];
      const { result } = renderHook(
        () => useDeviceReport(base({ accountKey: "resume-a", onOutcome: (o) => outcomes.push(o) })),
        { wrapper }
      );
      await waitFor(() => expect(outcomes).toHaveLength(1));
      await act(async () => {
        await result.current.unregister();
      });
      // The sign-out is still running: no warning.
      act(() => {
        setVisibility("visible");
      });
      await waitFor(() => expect(outcomes.at(-1)?.type).toBe("stopped"));
      expect(warn).not.toHaveBeenCalled();
      // Long after, still signed in as the same account, still stopped.
      vi.setSystemTime(Date.now() + 6_000);
      act(() => {
        setVisibility("visible");
      });
      await waitFor(() => expect(outcomes).toHaveLength(3));
      act(() => {
        setVisibility("visible");
      });
      await waitFor(() => expect(outcomes).toHaveLength(4));
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain("resume()");
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("deleteToken runs after the server let go, and not when the unregister failed", async () => {
    recordPosts();
    let status = 503;
    recordUnregister(() => (status === 204 ? new HttpResponse(null, { status }) : refusal("stapel.http.503", {}, status)));
    const deleteToken = vi.fn(() => Promise.resolve(true));
    const { result } = renderHook(() => useDeviceReport(base({ accountKey: "unreg-d", deleteToken })), { wrapper });
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.unregister();
    });
    expect(outcome).toBe("failed");
    expect(deleteToken).not.toHaveBeenCalled();
    status = 204;
    await act(async () => {
      outcome = await result.current.unregister();
    });
    expect(outcome).toBe("removed");
    expect(deleteToken).toHaveBeenCalledTimes(1);
  });

  it("the pwa's subscribed event reports at once (even when fresh) and clears this account's opt-out", async () => {
    const bodies = recordPosts();
    const storage = memoryStore();
    let token: string | null = "tok-1";
    const { rerender } = renderHook(
      () => useDeviceReport(base({ accountKey: "sub-a", storage, currentToken: () => Promise.resolve(token) })),
      { wrapper }
    );
    await waitFor(() => expect(bodies).toHaveLength(1));
    await setPushOptedOut(true, "sub-a", storage);
    token = "tok-2";
    rerender();
    act(() => {
      window.dispatchEvent(new CustomEvent(PUSH_SUBSCRIBED_EVENT, { detail: { token: "tok-2" } }));
    });
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]?.token).toBe("tok-2");
    expect(await pushOptedOut("sub-a", storage)).toBe(false);
    expect(PUSH_SUBSCRIBED_EVENT).toBe("stapel:push-subscribed");
  });

  it("the opt-out is per account: one account's switch does not silence another on this browser", async () => {
    const bodies = recordPosts();
    const storage = memoryStore();
    await setPushOptedOut(true, "optout-a", storage);
    const outcomes: DeviceReportOutcome[] = [];
    const { rerender } = renderHook(
      (props: { account: string }) =>
        useDeviceReport(base({ accountKey: props.account, storage, onOutcome: (o) => outcomes.push(o) })),
      { wrapper, initialProps: { account: "optout-a" } }
    );
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect(outcomes[0]?.type).toBe("nothing");
    rerender({ account: "optout-b" });
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]?.token).toBe("tok-1");
  });

  it("new array and store literals on every render do not rebuild the reporter", async () => {
    const bodies = recordPosts();
    const store = memoryStore();
    const outcomes: DeviceReportOutcome[] = [];
    const { rerender } = renderHook(
      () =>
        useDeviceReport(
          base({
            accountKey: "stable-a",
            retryDelaysMs: [10, 20],
            storage: { get: store.get, set: store.set, del: store.del },
            onOutcome: (o) => outcomes.push(o),
          })
        ),
      { wrapper }
    );
    await waitFor(() => expect(bodies).toHaveLength(1));
    rerender();
    rerender();
    await new Promise((r) => setTimeout(r, 30));
    expect(outcomes).toHaveLength(1);
    expect(bodies).toHaveLength(1);
  });
});
