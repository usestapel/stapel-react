/**
 * `@stapel/pwa/fcm`: the token seams over a stand-in Firebase SDK (the real
 * one does not run in jsdom), and the entry's promise that `firebase` is
 * loaded only on first use.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fcmTokenSeams } from "../src/fcm/index.js";
import type { FcmSdk } from "../src/fcm/index.js";

const config = { apiKey: "k", projectId: "p", messagingSenderId: "1", appId: "a" };

function standIn() {
  const apps: { name: string }[] = [];
  const sdk = {
    initializeApp: vi.fn((_config: unknown, name: string) => {
      const app = { name };
      apps.push(app);
      return app;
    }),
    getApps: vi.fn(() => apps),
    getMessaging: vi.fn((app: unknown) => ({ app })),
    getToken: vi.fn(() => Promise.resolve("fcm-token-1")),
    deleteToken: vi.fn(() => Promise.resolve(true)),
    isSupported: vi.fn(() => Promise.resolve(true)),
  } satisfies FcmSdk;
  const load = vi.fn(() => Promise.resolve<FcmSdk>(sdk));
  return { sdk, load };
}

function registration(subscribed: boolean) {
  return {
    active: {},
    pushManager: { getSubscription: vi.fn(() => Promise.resolve(subscribed ? {} : null)) },
  } as unknown as ServiceWorkerRegistration;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fcmTokenSeams", () => {
  it("mints against the app's own worker with the VAPID key; the SDK loads once, one app", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const { sdk, load } = standIn();
    const reg = registration(true);
    const seams = fcmTokenSeams({ firebaseConfig: config, vapidKey: "BKEY", registration: () => Promise.resolve(reg), sdk: load });
    expect(await seams.getToken()).toBe("fcm-token-1");
    expect(await seams.currentToken()).toBe("fcm-token-1");
    expect(sdk.getToken).toHaveBeenLastCalledWith(expect.anything(), { vapidKey: "BKEY", serviceWorkerRegistration: reg });
    expect(load).toHaveBeenCalledTimes(1);
    expect(sdk.initializeApp).toHaveBeenCalledTimes(1);
    expect(sdk.initializeApp).toHaveBeenCalledWith(config, "stapel-push");
  });

  it("never lets the SDK prompt: without a granted permission getToken refuses as NotAllowedError", async () => {
    vi.stubGlobal("Notification", { permission: "default" });
    const { sdk, load } = standIn();
    const seams = fcmTokenSeams({ firebaseConfig: config, vapidKey: "B", registration: () => Promise.resolve(registration(true)), sdk: load });
    await expect(seams.getToken()).rejects.toMatchObject({ name: "NotAllowedError" });
    expect(await seams.currentToken()).toBeNull();
    expect(sdk.getToken).not.toHaveBeenCalled();
  });

  it("currentToken does not subscribe a device that never turned push on", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const { sdk, load } = standIn();
    const seams = fcmTokenSeams({ firebaseConfig: config, vapidKey: "B", registration: () => Promise.resolve(registration(false)), sdk: load });
    expect(await seams.currentToken()).toBeNull();
    expect(sdk.getToken).not.toHaveBeenCalled();
  });

  it("toToken is the enablePush hook; deleteToken and supported reach the SDK", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const { sdk, load } = standIn();
    const reg = registration(true);
    const seams = fcmTokenSeams({ firebaseConfig: config, vapidKey: "B", registration: () => Promise.resolve(reg), sdk: load, appName: "x" });
    expect(await seams.toToken({} as PushSubscription, reg)).toBe("fcm-token-1");
    expect(await seams.deleteToken()).toBe(true);
    expect(await seams.supported()).toBe(true);
    expect(sdk.initializeApp).toHaveBeenCalledWith(config, "x");
  });

  it("a failed SDK load is retried on the next call, and supported() answers false meanwhile", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const { sdk } = standIn();
    const load = vi.fn<() => Promise<FcmSdk>>().mockRejectedValueOnce(new Error("chunk load failed")).mockResolvedValue(sdk);
    const seams = fcmTokenSeams({ firebaseConfig: config, vapidKey: "B", registration: () => Promise.resolve(registration(true)), sdk: load });
    expect(await seams.supported()).toBe(false);
    expect(await seams.getToken()).toBe("fcm-token-1");
  });
});

describe("fcmTokenSeams — the subscription and concurrent mints", () => {
  function keyed(key: Uint8Array | null) {
    const unsubscribe = vi.fn(() => Promise.resolve(true));
    const subscription = { options: { applicationServerKey: key === null ? null : key.buffer }, unsubscribe };
    const reg = {
      active: {},
      pushManager: { getSubscription: vi.fn(() => Promise.resolve(subscription)) },
    } as unknown as ServiceWorkerRegistration;
    return { reg, unsubscribe };
  }

  it("a subscription made with another key is dropped before the token is minted", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const { sdk, load } = standIn();
    const { reg, unsubscribe } = keyed(new Uint8Array([1, 2, 3]));
    const seams = fcmTokenSeams({ firebaseConfig: config, vapidKey: "BAQ", registration: () => Promise.resolve(reg), sdk: load });
    expect(await seams.getToken()).toBe("fcm-token-1");
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(unsubscribe.mock.invocationCallOrder[0]).toBeLessThan(sdk.getToken.mock.invocationCallOrder[0] ?? 0);
  });

  it("a subscription made with this key is kept", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const { load } = standIn();
    // "BAQ" is base64url for the bytes 0x04 0x04.
    const { reg, unsubscribe } = keyed(new Uint8Array([4, 4]));
    const seams = fcmTokenSeams({ firebaseConfig: config, vapidKey: "BAQ", registration: () => Promise.resolve(reg), sdk: load });
    expect(await seams.currentToken()).toBe("fcm-token-1");
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("concurrent asks share one mint", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    const { sdk, load } = standIn();
    let release: (token: string) => void = () => undefined;
    sdk.getToken.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        })
    );
    const reg = registration(true);
    const seams = fcmTokenSeams({ firebaseConfig: config, vapidKey: "B", registration: () => Promise.resolve(reg), sdk: load });
    const asks = [seams.getToken(), seams.currentToken(), seams.toToken({} as PushSubscription, reg)];
    await new Promise((r) => setTimeout(r, 10));
    release("shared");
    expect(await Promise.all(asks)).toEqual(["shared", "shared", "shared"]);
    expect(sdk.getToken).toHaveBeenCalledTimes(1);
    expect(await seams.getToken()).toBe("fcm-token-1");
  });
});

describe("the entry's weight", () => {
  it("imports firebase only dynamically (types aside), so an app pays for it on first use", () => {
    const source = readFileSync(resolve(__dirname, "../src/fcm/index.ts"), "utf8");
    const staticImports = source.match(/^import (?!type ).*from "firebase[^"]*";$/gm) ?? [];
    expect(staticImports).toEqual([]);
    expect(source).toContain('import("firebase/app")');
    expect(source).toContain('import("firebase/messaging")');
  });
});
