/**
 * The device report, over the real transport (MSW answers with the bodies the
 * server sends): what is sent, on which trigger, how a failure is retried,
 * when nothing is sent, and the tokenless `denied` report — including the 400
 * a 0.34 server answers it with, which must end quietly.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { createNotificationsRuntime } from "../src/model/runtime.js";
import { NotificationsProvider } from "../src/headless/NotificationsProvider.js";
import {
  createDeviceReporter,
  deviceReportBody,
  pushInstallationId,
  setPushOptedOut,
} from "../src/model/deviceReport.js";
import type { DeviceReportOutcome, ReportStorage } from "../src/model/deviceReport.js";
import { useDeviceReport } from "../src/model/useDeviceReport.js";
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
    expect(await reporter.report("start")).toEqual({ type: "refused", status: 400 });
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
    expect(outcomes[0]).toEqual({ type: "refused", status: 400 });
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
    await setPushOptedOut(true, storage);
    const outcomes: DeviceReportOutcome[] = [];
    renderHook(() => useDeviceReport(base({ storage, onOutcome: (o) => outcomes.push(o) })), { wrapper });
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect(outcomes[0]?.type).toBe("nothing");
    expect(bodies).toHaveLength(0);
  });

  it("unregister() deletes this device's row before sign-out, and a row already gone is fine", async () => {
    recordPosts();
    const deleted: string[] = [];
    server.use(
      http.delete(`${BASE}/devices/:token/`, ({ params }) => {
        deleted.push(String(params.token));
        return HttpResponse.json(
          { localizable_error: "error.404.token_not_found", error: "Device token not found.", params: {} },
          { status: 404 }
        );
      })
    );
    const { result } = renderHook(() => useDeviceReport(base()), { wrapper });
    await act(async () => {
      await result.current.unregister();
    });
    expect(deleted).toEqual(["tok-1"]);
  });
});
