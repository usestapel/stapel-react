/**
 * The install flow through the permissions layer, and the runtime switch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import {
  browserPermissionPlatform,
  createPermissions,
  memoryPromptStore,
  PermissionsProvider,
  PermissionStatuses,
} from "@stapel/permissions-react";
import type { Permissions } from "@stapel/permissions-react";
import { PermissionsHost, PERMISSION_PROMPT_TESTIDS } from "@stapel/permissions-react/default";
import { captureInstallPrompt, installPath, pushTokenSeams, PwaProvider, resetInstallCapture, usePwa } from "../src/index.js";
import type { PwaBag } from "../src/index.js";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

function fireBeforeInstallPrompt(outcome: "accepted" | "dismissed") {
  const prompt = vi.fn(() => Promise.resolve());
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome }),
  });
  window.dispatchEvent(event);
  return { prompt, event };
}

let bag: PwaBag | null = null;
function Probe() {
  bag = usePwa();
  return null;
}

function mount(permissions: Permissions, enabled: boolean) {
  render(
    <PermissionsProvider permissions={permissions}>
      <PwaProvider enabled={enabled}>
        <Probe />
        <PermissionsHost surface="sheet" />
      </PwaProvider>
    </PermissionsProvider>
  );
}

beforeEach(() => {
  resetInstallCapture();
  bag = null;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the switch", () => {
  it("is off by default: no service worker, no capture, every action a no-op", async () => {
    const register = vi.fn(() => Promise.resolve({}));
    vi.stubGlobal("navigator", { ...navigator, serviceWorker: { register } });
    const permissions = createPermissions({ platform: browserPermissionPlatform(), store: memoryPromptStore() });
    mount(permissions, false);
    await act(async () => {
      await Promise.resolve();
    });
    expect(register).not.toHaveBeenCalled();
    expect(bag?.install).toBe("off");
    expect(await bag?.requestInstall()).toBeNull();
    expect(await bag?.enablePush({ vapidPublicKey: "AA" })).toEqual({ type: "off" });
  });

  it("enabled: registers the service worker", async () => {
    const register = vi.fn(() => Promise.resolve({ scope: "/" }));
    vi.stubGlobal("navigator", { ...navigator, serviceWorker: { register } });
    const permissions = createPermissions({ platform: browserPermissionPlatform(), store: memoryPromptStore() });
    mount(permissions, true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
  });
});

describe("install as a permission kind", () => {
  it("Chromium: our rationale first; its main button calls prompt() inside the click", async () => {
    captureInstallPrompt();
    const { prompt, event } = fireBeforeInstallPrompt("accepted");
    expect(event.defaultPrevented).toBe(true);
    expect(installPath()).toBe("prompt");
    const permissions = createPermissions({ platform: browserPermissionPlatform(), store: memoryPromptStore() });
    mount(permissions, true);
    let outcome: unknown;
    await act(async () => {
      void bag?.requestInstall().then((o) => {
        outcome = o;
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByText("Install the app?")).toBeTruthy();
    expect(prompt).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.primary));
      expect(prompt).toHaveBeenCalledTimes(1);
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(outcome).toEqual({ type: "granted", status: PermissionStatuses.granted() });
  });

  it("iOS Safari: the ask is the Share → Add to Home Screen instructions", async () => {
    vi.stubGlobal("navigator", { ...navigator, userAgent: IPHONE, maxTouchPoints: 5 });
    expect(installPath()).toBe("ios");
    const permissions = createPermissions({ platform: browserPermissionPlatform(), store: memoryPromptStore() });
    mount(permissions, true);
    let result: unknown;
    await act(async () => {
      void bag?.enablePush({ vapidPublicKey: "AA" }).then((r) => {
        result = r;
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByText("Add to Home Screen")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.primary));
      await new Promise((r) => setTimeout(r, 0));
    });
    // Push on iOS needs the installed app: the flow stops at install, it never asks for notifications.
    expect(result).toMatchObject({ type: "needs_install" });
  });

  it("no install path (Firefox desktop) is unsupported, so a flow goes on", async () => {
    const permissions = createPermissions({ platform: browserPermissionPlatform(), store: memoryPromptStore() });
    mount(permissions, true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(await bag?.requestInstall()).toEqual({
      type: "granted",
      status: PermissionStatuses.unsupported("no_such_permission"),
    });
  });
});

describe("enablePush", () => {
  function grantedPermissions() {
    return createPermissions({
      platform: {
        status: () => Promise.resolve(PermissionStatuses.granted()),
        request: () => Promise.resolve({ status: PermissionStatuses.granted(), prompted: false }),
        openSettings: () => Promise.resolve(false),
      },
      store: memoryPromptStore(),
    });
  }
  function stubPush(subscribe: () => Promise<unknown>) {
    const reg = { active: {}, pushManager: { getSubscription: () => Promise.resolve(null), subscribe } };
    vi.stubGlobal("navigator", {
      ...navigator,
      serviceWorker: { register: () => Promise.resolve(reg), ready: Promise.resolve(reg) },
    });
    vi.stubGlobal("PushManager", function PushManager() {});
    vi.stubGlobal("Notification", { permission: "granted" });
  }

  it("granted: subscribes and hands the token to register", async () => {
    const json = { endpoint: "https://push.example/2", keys: { p256dh: "k", auth: "a" } };
    stubPush(() => Promise.resolve({ toJSON: () => json }));
    mount(grantedPermissions(), true);
    await act(async () => {
      await Promise.resolve();
    });
    const register = vi.fn(() => Promise.resolve());
    const result = await bag?.enablePush({ vapidPublicKey: "AAAA", register });
    expect(result?.type).toBe("subscribed");
    expect(register).toHaveBeenCalledWith(JSON.stringify(json));
  });

  it("the push service refusing is a result, not a throw", async () => {
    stubPush(() => Promise.reject(new DOMException("Registration failed - permission denied", "AbortError")));
    mount(grantedPermissions(), true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(await bag?.enablePush({ vapidPublicKey: "AAAA" })).toMatchObject({ type: "subscribe_failed" });
  });
});

describe("push seams", () => {
  it("currentToken never prompts and is null without a granted permission", async () => {
    vi.stubGlobal("Notification", { permission: "default" });
    const registration = vi.fn();
    const seams = pushTokenSeams({ registration, vapidPublicKey: "AA" });
    expect(await seams.currentToken()).toBeNull();
    expect(registration).not.toHaveBeenCalled();
  });

  it("getToken subscribes with the VAPID key and answers the subscription JSON by default", async () => {
    const json = { endpoint: "https://push.example/1", keys: { p256dh: "k", auth: "a" } };
    const subscribe = vi.fn(() => Promise.resolve({ toJSON: () => json }));
    const reg = { active: {}, pushManager: { getSubscription: () => Promise.resolve(null), subscribe } };
    const seams = pushTokenSeams({
      registration: () => Promise.resolve(reg as unknown as ServiceWorkerRegistration),
      vapidPublicKey: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
    });
    expect(await seams.getToken()).toBe(JSON.stringify(json));
    const options = (subscribe.mock.calls[0] as unknown as [{ userVisibleOnly: boolean; applicationServerKey: Uint8Array }])[0];
    expect(options.userVisibleOnly).toBe(true);
    expect(options.applicationServerKey).toHaveLength(65);
  });
});
