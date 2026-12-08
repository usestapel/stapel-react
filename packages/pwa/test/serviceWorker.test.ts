/**
 * The push handlers, run the way they ship: the plugin's emitted `sw.js`
 * SOURCE is evaluated against a fake service-worker scope, so what is tested
 * is the string a browser loads, not the module.
 */
import { describe, expect, it, vi } from "vitest";
import { defineWebAppManifest } from "../src/index.js";
import { serviceWorkerSource, stapelPwa } from "../src/vite/index.js";

type Listener = (event: unknown) => void;

function fakeScope(windows: { url: string; focus?: () => Promise<unknown>; navigate?: (u: string) => Promise<unknown> }[] = []) {
  const listeners = new Map<string, Listener>();
  const scope = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    registration: { showNotification: vi.fn(() => Promise.resolve()) },
    clients: {
      claim: vi.fn(() => Promise.resolve()),
      matchAll: vi.fn(() => Promise.resolve(windows)),
      openWindow: vi.fn(() => Promise.resolve(null)),
    },
    location: { origin: "https://app.example" },
    navigator: { setAppBadge: vi.fn(() => Promise.resolve()), clearAppBadge: vi.fn(() => Promise.resolve()) },
  };
  return { scope, listeners };
}

function boot(source: string, scope: unknown): void {
  // The emitted file calls installPushHandlers(self, …); `self` is the fake scope.
  new Function("self", "importScripts", source)(scope, () => undefined);
}

async function fire(listeners: Map<string, Listener>, type: string, event: Record<string, unknown>): Promise<void> {
  const waits: Promise<unknown>[] = [];
  listeners.get(type)?.({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
  await Promise.all(waits);
}

const pushData = (json: unknown) => ({ data: { json: () => json, text: () => JSON.stringify(json) } });

describe("the emitted service worker", () => {
  it("shows stapel-notifications' push message and badges the icon", async () => {
    const { scope, listeners } = fakeScope();
    boot(serviceWorkerSource({ push: { icon: "/icons/192.png" } }), scope);
    await fire(
      listeners,
      "push",
      pushData({ title: "New reply", body: "Hi", data: { v: "1", badge: "3", url: "/chat/1", group: "messages" } })
    );
    expect(scope.registration.showNotification).toHaveBeenCalledWith("New reply", {
      body: "Hi",
      icon: "/icons/192.png",
      tag: "messages",
      data: { url: "/chat/1" },
    });
    expect(scope.navigator.setAppBadge).toHaveBeenCalledWith(3);
  });

  it("reads FCM's web shape, and a zero badge clears", async () => {
    const { scope, listeners } = fakeScope();
    boot(serviceWorkerSource(), scope);
    await fire(listeners, "push", pushData({ notification: { title: "T", body: "B" }, data: { badge: "0" } }));
    expect(scope.registration.showNotification).toHaveBeenCalledWith("T", { body: "B", data: { url: "/" } });
    expect(scope.navigator.clearAppBadge).toHaveBeenCalled();
  });

  it("a tap focuses the open window on that URL, else opens it — same origin only", async () => {
    const focus = vi.fn(() => Promise.resolve());
    const { scope, listeners } = fakeScope([{ url: "https://app.example/chat/1", focus }]);
    boot(serviceWorkerSource(), scope);
    const close = vi.fn();
    await fire(listeners, "notificationclick", { notification: { close, data: { url: "/chat/1" } } });
    expect(close).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
    await fire(listeners, "notificationclick", { notification: { close, data: { url: "https://evil.example/x" } } });
    expect(scope.clients.openWindow).toHaveBeenCalledWith("https://app.example/");
  });

  it("imports the app's scripts first", () => {
    const source = serviceWorkerSource({ importScripts: ["/firebase-messaging-sw.js"] });
    expect(source.startsWith('importScripts("/firebase-messaging-sw.js");')).toBe(true);
  });
});

describe("the Vite plugin", () => {
  const manifest = defineWebAppManifest({
    name: "Example",
    themeColor: "#101010",
    icons: [
      { src: "/i/192.png", sizes: "192x192" },
      { src: "/i/512.png", sizes: "512x512" },
    ],
  });

  it("emits the manifest and sw.js, and injects the head tags under the base", () => {
    const plugin = stapelPwa({ manifest });
    plugin.configResolved({ base: "/app/" });
    const emitted: { fileName: string; source: string }[] = [];
    plugin.generateBundle.call({
      emitFile: (f) => {
        emitted.push(f);
        return f.fileName;
      },
    });
    expect(emitted.map((f) => f.fileName)).toEqual(["manifest.webmanifest", "sw.js"]);
    expect(JSON.parse(emitted[0]?.source ?? "{}")).toEqual(manifest);
    expect(plugin.transformIndexHtml()).toContainEqual({
      tag: "link",
      attrs: { rel: "manifest", href: "/app/manifest.webmanifest" },
      injectTo: "head",
    });
  });

  it("does nothing when disabled", () => {
    const plugin = stapelPwa({ manifest, enabled: false });
    const emitFile = vi.fn(() => "");
    plugin.generateBundle.call({ emitFile });
    expect(emitFile).not.toHaveBeenCalled();
    expect(plugin.transformIndexHtml()).toEqual([]);
  });
});
