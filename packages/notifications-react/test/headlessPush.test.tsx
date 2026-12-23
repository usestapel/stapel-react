/** The push hooks with no skin: permission, this device, the list, quiet hours. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import {
  createNotificationsRuntime,
  NOTIFICATIONS_I18N_KEYS as K,
  NotificationsProvider,
  useDeviceRegistration,
  usePushPermission,
  useQuietHours,
} from "../src/index.js";
import type { UseDeviceRegistrationOptions } from "../src/index.js";

const BASE = "https://api.example/notifications/api/v1";
const DEVICE = "install-0123456789abcdef";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

let permission: NotificationPermission;
let answer: NotificationPermission;
const prompt = vi.fn(async () => {
  // The answer arrives later, as a real prompt's does.
  await Promise.resolve();
  permission = answer;
  return answer;
});

beforeEach(() => {
  permission = "default";
  answer = "granted";
  prompt.mockClear();
  vi.stubGlobal("Notification", {
    get permission() {
      return permission;
    },
    requestPermission: prompt,
  });
  vi.stubGlobal("PushManager", vi.fn());
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
});
afterEach(() => {
  server.resetHandlers();
  vi.unstubAllGlobals();
  delete (navigator as unknown as Record<string, unknown>)["serviceWorker"];
});

function wrapper(): (props: { children: ReactNode }) => ReactElement {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const runtime = createNotificationsRuntime({ baseUrl: BASE });
  return ({ children }) => (
    <QueryClientProvider client={queryClient}>
      <NotificationsProvider runtime={runtime}>{children}</NotificationsProvider>
    </QueryClientProvider>
  );
}

const visible = (): void => {
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};

describe("usePushPermission", () => {
  it("mounting never prompts; request() does, once for two calls", async () => {
    const { result } = renderHook(() => usePushPermission());
    expect(result.current.status).toBe("prompt");
    expect(prompt).not.toHaveBeenCalled();
    let answers: readonly string[] = [];
    await act(async () => {
      answers = await Promise.all([result.current.request(), result.current.request()]);
    });
    expect(answers).toEqual(["granted", "granted"]);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("granted");
    expect(result.current.asking).toBe(false);
  });

  it("a refusal is denied, is not asked again, and clears when lifted in the settings", async () => {
    answer = "denied";
    const { result } = renderHook(() => usePushPermission());
    await act(async () => {
      expect(await result.current.request()).toBe("denied");
    });
    expect(result.current.status).toBe("denied");
    await act(async () => {
      expect(await result.current.request()).toBe("denied");
    });
    expect(prompt).toHaveBeenCalledTimes(1);
    permission = "granted";
    visible();
    expect(result.current.status).toBe("granted");
  });

  it("a prompt closed without an answer stays open", async () => {
    answer = "default";
    const { result } = renderHook(() => usePushPermission());
    await act(async () => {
      expect(await result.current.request()).toBe("prompt");
    });
    expect(result.current.status).toBe("prompt");
  });

  it("no Notification API, no Push API or no service worker is unsupported, not denied", async () => {
    vi.stubGlobal("Notification", undefined);
    const first = renderHook(() => usePushPermission());
    expect(first.result.current.status).toBe("unsupported");
    await act(async () => {
      expect(await first.result.current.request()).toBe("unsupported");
    });
    first.unmount();
    vi.unstubAllGlobals();
    vi.stubGlobal("Notification", { permission: "default", requestPermission: prompt });
    // Notification alone: PushManager is gone.
    const second = renderHook(() => usePushPermission());
    expect(second.result.current.status).toBe("unsupported");
    second.unmount();
    vi.stubGlobal("PushManager", vi.fn());
    delete (navigator as unknown as Record<string, unknown>)["serviceWorker"];
    expect(renderHook(() => usePushPermission()).result.current.status).toBe("unsupported");
    expect(prompt).not.toHaveBeenCalled();
  });

  it("pushStep tells an iOS tab apart; an own ask replaces the prompt and may throw", async () => {
    expect(renderHook(() => usePushPermission({ pushStep: () => "install" })).result.current.status).toBe(
      "needs_install"
    );
    const refuse = (): Promise<never> => Promise.reject(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    const { result } = renderHook(() => usePushPermission({ requestPermission: refuse }));
    await act(async () => {
      expect(await result.current.request()).toBe("denied");
    });
    expect(prompt).not.toHaveBeenCalled();
  });
});

interface Row {
  readonly id: number;
  readonly device_id: string | null;
}

/** A registry that upserts by device_id, as the server's contract says. */
function registry(initial: readonly Row[] = []) {
  const state = {
    rows: [...initial] as Row[],
    posts: [] as Record<string, unknown>[],
    deleted: [] as string[],
    fail: false,
    hold: Promise.resolve() as Promise<void>,
  };
  const wire = (row: Row) => ({
    ...row,
    token_fingerprint: "a".repeat(64),
    platform: "web",
    is_active: true,
    created_at: "2026-12-01T10:00:00Z",
    last_seen: "2026-12-20T08:00:00Z",
  });
  const refusal = () =>
    HttpResponse.json({ localizable_error: "error.500.x", error: "x", params: {} }, { status: 500 });
  server.use(
    http.get(`${BASE}/devices/`, () => HttpResponse.json(state.rows.map(wire))),
    http.post(`${BASE}/devices/`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      state.posts.push(body);
      await state.hold;
      if (state.fail) return refusal();
      const id = (body["device_id"] as string | undefined) ?? null;
      if (id === null || !state.rows.some((row) => row.device_id === id)) {
        state.rows.push({ id: 100 + state.rows.length, device_id: id });
      }
      return HttpResponse.json({ token: body["token"], platform: "web" }, { status: 201 });
    }),
    http.delete(`${BASE}/devices/by-id/:id/`, ({ params }) => {
      state.deleted.push(String(params["id"]));
      if (state.fail) return refusal();
      state.rows = state.rows.filter((row) => String(row.id) !== params["id"]);
      return new HttpResponse(null, { status: 204 });
    })
  );
  return state;
}

function mountDevice(options: UseDeviceRegistrationOptions = {}) {
  const getToken = vi.fn(() => Promise.resolve("tok"));
  const hook = renderHook(
    () =>
      useDeviceRegistration({
        deviceId: DEVICE,
        getToken,
        currentToken: () => Promise.resolve(null),
        ...options,
      }),
    { wrapper: wrapper() }
  );
  return { ...hook, getToken };
}

describe("useDeviceRegistration", () => {
  it("registers with device_id and permission; a double call is one token and one request", async () => {
    const api = registry();
    const { result, getToken } = mountDevice();
    await waitFor(() => expect(result.current.state).toBe("off"));
    expect(getToken).not.toHaveBeenCalled();
    act(() => {
      result.current.enable();
      result.current.enable();
    });
    expect(result.current.enabling).toBe(true);
    await waitFor(() => expect(result.current.state).toBe("on"));
    await waitFor(() => expect(result.current.enabling).toBe(false));
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(api.posts).toHaveLength(1);
    expect(api.posts[0]).toMatchObject({ token: "tok", device_id: DEVICE, permission: "granted", platform: "web" });
    expect(result.current.thisDevice?.device_id).toBe(DEVICE);

    // Again, later: the same row.
    act(() => {
      result.current.enable();
    });
    await waitFor(() => expect(api.posts).toHaveLength(2));
    await waitFor(() => expect(result.current.enabling).toBe(false));
    expect(api.rows).toHaveLength(1);
  });

  it("sends an installation id even when enable() runs before the stored one is read", async () => {
    const api = registry();
    const { result } = renderHook(() => useDeviceRegistration({ getToken: () => Promise.resolve("tok") }), {
      wrapper: wrapper(),
    });
    act(() => {
      result.current.enable();
    });
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(String(api.posts[0]?.["device_id"]).length).toBeGreaterThanOrEqual(16);
  });

  it("the low-level register does not send one token twice at once", async () => {
    const api = registry();
    const { result } = mountDevice();
    act(() => {
      result.current.register("raw", "web");
      result.current.register("raw", "web");
    });
    await waitFor(() => expect(result.current.registered).not.toBeNull());
    expect(api.posts).toHaveLength(1);
  });

  it("a failed registration stays off, says why, and can be tried again", async () => {
    const api = registry();
    api.fail = true;
    const { result } = mountDevice();
    await waitFor(() => expect(result.current.state).toBe("off"));
    act(() => {
      result.current.enable();
    });
    await waitFor(() => expect(result.current.error?.status).toBe(500));
    await waitFor(() => expect(result.current.enabling).toBe(false));
    expect(result.current.state).toBe("off");
    api.fail = false;
    act(() => {
      result.current.enable();
    });
    await waitFor(() => expect(result.current.state).toBe("on"));
  });

  it("reset() releases an enable() that never finished and drops its late answer", async () => {
    const api = registry();
    const answers: ((token: string) => void)[] = [];
    const getToken = vi.fn(() => new Promise<string>((resolve) => answers.push(resolve)));
    const { result } = mountDevice({ getToken });
    await waitFor(() => expect(result.current.state).toBe("off"));
    act(() => {
      result.current.enable();
    });
    expect(result.current.enabling).toBe(true);
    act(() => {
      result.current.reset();
    });
    expect(result.current.enabling).toBe(false);
    act(() => {
      result.current.enable();
    });
    expect(getToken).toHaveBeenCalledTimes(2);

    // The abandoned answer arrives while the new attempt is still waiting.
    await act(async () => {
      answers[0]?.("late");
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(api.posts).toHaveLength(0);
    expect(result.current.enabling).toBe(true);
    act(() => {
      result.current.enable();
    });
    expect(getToken).toHaveBeenCalledTimes(2);

    await act(async () => {
      answers[1]?.("tok");
    });
    await waitFor(() => expect(result.current.state).toBe("on"));
    await waitFor(() => expect(result.current.enabling).toBe(false));
    expect(api.posts.map((body) => body["token"])).toEqual(["tok"]);
    act(() => {
      result.current.disable();
    });
    await waitFor(() => expect(result.current.state).toBe("off"));
    expect(api.deleted).toEqual(["100"]);
  });

  it("disable() removes this device once; a failure leaves it on", async () => {
    const api = registry([{ id: 9, device_id: DEVICE }]);
    api.fail = true;
    const { result } = mountDevice();
    await waitFor(() => expect(result.current.state).toBe("on"));
    act(() => {
      result.current.disable();
      result.current.disable();
    });
    await waitFor(() => expect(result.current.error?.status).toBe(500));
    expect(api.deleted).toEqual(["9"]);
    expect(result.current.state).toBe("on");
    api.fail = false;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
      result.current.disable();
    });
    await waitFor(() => expect(result.current.state).toBe("off"));
    expect(api.deleted).toEqual(["9", "9"]);
  });

  it("denied and unsupported are separate states with separate reasons", async () => {
    registry();
    permission = "denied";
    const denied = mountDevice();
    expect(denied.result.current.state).toBe("denied");
    expect(denied.result.current.gate.block?.code).toBe(K.pushDeniedHint);
    permission = "default";
    visible();
    await waitFor(() => expect(denied.result.current.state).toBe("off"));
    denied.unmount();

    vi.stubGlobal("PushManager", undefined);
    delete (globalThis as unknown as Record<string, unknown>)["PushManager"];
    const none = mountDevice();
    expect(none.result.current.state).toBe("unsupported");
    expect(none.result.current.gate.block?.code).toBe(K.pushUnsupportedHint);
    none.unmount();

    // A native shell has no web push and does not need it.
    const native = mountDevice({ platform: "ios" });
    await waitFor(() => expect(native.result.current.state).toBe("off"));
  });

  it("a refusal from getToken is denied until it is lifted", async () => {
    registry();
    const { result } = mountDevice({
      getToken: () => {
        permission = "denied";
        return Promise.reject(Object.assign(new Error("no"), { name: "NotAllowedError" }));
      },
    });
    await waitFor(() => expect(result.current.state).toBe("off"));
    act(() => {
      result.current.enable();
    });
    await waitFor(() => expect(result.current.blocked).toBe("denied"));
    permission = "granted";
    visible();
    await waitFor(() => expect(result.current.state).toBe("off"));
  });

  it("lists the account's devices and removes another one by id", async () => {
    const api = registry([
      { id: 9, device_id: DEVICE },
      { id: 7, device_id: "another-installation" },
    ]);
    const { result } = mountDevice();
    await waitFor(() => expect(result.current.devices.status).toBe("ready"));
    expect(result.current.thisDevice?.id).toBe(9);
    act(() => {
      result.current.remove(7);
    });
    await waitFor(() =>
      expect(result.current.devices.status === "ready" && result.current.devices.data.map((d) => d.id)).toEqual([9])
    );
    expect(api.deleted).toEqual(["7"]);
  });

  it("a failed list is failed, not empty", async () => {
    server.use(http.get(`${BASE}/devices/`, () => HttpResponse.json({}, { status: 500 })));
    const { result } = mountDevice();
    await waitFor(() => expect(result.current.state).toBe("failed"));
    expect(result.current.devices.status).toBe("failed");
    expect(result.current.gate.available).toBe(false);
  });
});

describe("useQuietHours", () => {
  const WINDOW = { enabled: false, start: "22:00", end: "08:00", timezone: null as string | null };

  function preferences(refuse = false) {
    const state = { window: { ...WINDOW }, patches: [] as unknown[] };
    const body = () => ({ categories: [], quiet_hours: state.window, scope_key: null });
    server.use(
      http.get(`${BASE}/preferences/`, () => HttpResponse.json(body())),
      http.patch(`${BASE}/preferences/`, async ({ request }) => {
        const patch = (await request.json()) as { quiet_hours: typeof WINDOW };
        state.patches.push(patch);
        if (refuse) {
          return HttpResponse.json(
            { localizable_error: "error.400.invalid_quiet_hours", error: "x", params: {} },
            { status: 400 }
          );
        }
        state.window = patch.quiet_hours;
        return HttpResponse.json(body());
      })
    );
    return state;
  }
  const mount = () =>
    renderHook(() => useQuietHours({ deviceTimezone: "Europe/Madrid" }), { wrapper: wrapper() });

  it("edits a draft, gates the save with a reason, and saves once", async () => {
    const api = preferences();
    const { result } = mount();
    expect(result.current.saveGate.available).toBe(false);
    await waitFor(() => expect(result.current.window.status).toBe("ready"));
    expect(result.current.saveGate.block?.code).toBe(K.quietUnchanged);
    expect(result.current.timezone).toBe("Europe/Madrid");

    act(() => {
      result.current.edit({ enabled: true });
      result.current.edit({ end: "22:00" });
    });
    expect(result.current.saveGate.block?.code).toBe(K.quietInvalid);
    act(() => {
      result.current.edit({ end: "07:00" });
      result.current.pinTimezone();
    });
    expect(result.current.overnight).toBe(true);
    expect(api.patches).toHaveLength(0);
    act(() => {
      result.current.save();
      result.current.save();
    });
    await waitFor(() => expect(result.current.saved).toBe(true));
    expect(api.patches).toEqual([
      { quiet_hours: { enabled: true, start: "22:00", end: "07:00", timezone: "Europe/Madrid" } },
    ]);
    expect(result.current.changed).toBe(false);
    act(() => {
      result.current.followTimezone();
    });
    expect(result.current.saved).toBe(false);
    act(() => {
      result.current.discard();
    });
    expect(result.current.changed).toBe(false);
  });

  it("a refused save keeps the draft; an untouched draft follows a refetch", async () => {
    const api = preferences(true);
    const { result } = mount();
    await waitFor(() => expect(result.current.window.status).toBe("ready"));
    api.window = { ...WINDOW, start: "21:00" };
    act(() => {
      result.current.refetch();
    });
    await waitFor(() => expect(result.current.window).toMatchObject({ data: { start: "21:00" } }));
    act(() => {
      result.current.edit({ end: "06:00" });
    });
    act(() => {
      result.current.save();
    });
    await waitFor(() => expect(result.current.error?.code).toBe("error.400.invalid_quiet_hours"));
    expect(result.current.window).toMatchObject({ data: { end: "06:00" } });
    expect(result.current.saved).toBe(false);
  });
});
