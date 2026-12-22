/**
 * The push handlers, run the way they ship: the plugin's emitted `sw.js`
 * SOURCE is evaluated against a fake service-worker scope, so what is tested
 * is the string a browser loads, not the module.
 */
import { describe, expect, it, vi } from "vitest";
import { defineWebAppManifest } from "../src/index.js";
import { serviceWorkerSource, stapelPwa } from "../src/vite/index.js";

type Listener = (event: unknown) => void;

type FakeWindow = {
  url: string;
  focused?: boolean;
  /** Controlled by this worker (default true). */
  controlled?: boolean;
  focus?: () => Promise<unknown>;
  navigate?: (u: string) => Promise<unknown>;
  postMessage?: (m: unknown, transfer?: Transferable[]) => void;
};

function fakeScope(windows: FakeWindow[] = [], registrationScope?: string) {
  const listeners = new Map<string, Listener>();
  const scope = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    registration: {
      showNotification: vi.fn(() => Promise.resolve()),
      ...(registrationScope !== undefined ? { scope: registrationScope } : {}),
    },
    clients: {
      claim: vi.fn(() => Promise.resolve()),
      matchAll: vi.fn((options?: { includeUncontrolled?: boolean }) =>
        Promise.resolve(options?.includeUncontrolled === true ? windows : windows.filter((w) => w.controlled !== false))
      ),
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

  it("FCM's web payload: the notification's icon and image, and fcmOptions.link as the tap target", async () => {
    const { scope, listeners } = fakeScope();
    boot(serviceWorkerSource({ push: { icon: "/icons/192.png" } }), scope);
    await fire(
      listeners,
      "push",
      pushData({
        notification: { title: "Outage", body: "Water off", icon: "/icons/alert.png", image: "/img/map.png" },
        data: { v: "1", badge: "1" },
        fcmOptions: { link: "https://app.example/news/7" },
      })
    );
    expect(scope.registration.showNotification).toHaveBeenCalledWith("Outage", {
      body: "Water off",
      icon: "/icons/alert.png",
      image: "/img/map.png",
      data: { url: "https://app.example/news/7" },
    });
  });

  it("data.url wins over fcmOptions.link — the server sets the link only for same-origin URLs", async () => {
    const { scope, listeners } = fakeScope();
    boot(serviceWorkerSource(), scope);
    await fire(
      listeners,
      "push",
      pushData({ notification: { title: "T" }, data: { url: "/appeals/3" }, fcmOptions: { link: "https://app.example/x" } })
    );
    expect(scope.registration.showNotification).toHaveBeenCalledWith("T", { body: "", data: { url: "/appeals/3" } });
  });

  it("a tap with no window on the URL focuses an open app window FIRST, then asks it to route — never navigates it", async () => {
    const calls: string[] = [];
    const focus = vi.fn(() => {
      calls.push("focus");
      return Promise.resolve();
    });
    const navigate = vi.fn(() => Promise.resolve());
    const postMessage = vi.fn((message: unknown, transfer?: Transferable[]) => {
      calls.push(`post ${JSON.stringify(message)}`);
      (transfer?.[0] as MessagePort | undefined)?.postMessage({ type: "stapel.push.opened" });
    });
    const { scope, listeners } = fakeScope([{ url: "https://app.example/feed", focus, navigate, postMessage }]);
    boot(serviceWorkerSource(), scope);
    await fire(listeners, "notificationclick", { notification: { close: vi.fn(), data: { url: "/polls/4" } } });
    expect(calls).toEqual(["focus", 'post {"type":"stapel.push.open","url":"https://app.example/polls/4"}']);
    expect(navigate).not.toHaveBeenCalled();
    expect(scope.clients.openWindow).not.toHaveBeenCalled();
  });

  it("an app that does not answer the route message gets a new window, so a tap never does nothing", async () => {
    const focus = vi.fn(() => Promise.resolve());
    const navigate = vi.fn(() => Promise.resolve());
    const { scope, listeners } = fakeScope([{ url: "https://app.example/feed", focus, navigate, postMessage: vi.fn() }]);
    boot(serviceWorkerSource({ push: { routeTimeoutMs: 20 } }), scope);
    await fire(listeners, "notificationclick", { notification: { close: vi.fn(), data: { url: "/polls/4" } } });
    expect(focus).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(scope.clients.openWindow).toHaveBeenCalledWith("https://app.example/polls/4");
  });

  it("an uncontrolled window (a hard reload) is not messaged: a new window opens", async () => {
    const postMessage = vi.fn();
    const navigate = vi.fn(() => Promise.reject(new TypeError("not controlled")));
    const { scope, listeners } = fakeScope([
      { url: "https://app.example/feed", controlled: false, focus: vi.fn(() => Promise.resolve()), navigate, postMessage },
    ]);
    boot(serviceWorkerSource(), scope);
    await fire(listeners, "notificationclick", { notification: { close: vi.fn(), data: { url: "/polls/4" } } });
    expect(postMessage).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(scope.clients.openWindow).toHaveBeenCalledWith("https://app.example/polls/4");
  });

  it("a relative link and the default resolve against the worker's scope (an app under a sub-path)", async () => {
    const { scope, listeners } = fakeScope([], "https://app.example/app/");
    boot(serviceWorkerSource({ push: { defaultUrl: "notifications" } }), scope);
    await fire(listeners, "notificationclick", { notification: { close: vi.fn(), data: { url: "chat/1" } } });
    expect(scope.clients.openWindow).toHaveBeenLastCalledWith("https://app.example/app/chat/1");
    await fire(listeners, "notificationclick", { notification: { close: vi.fn(), data: {} } });
    expect(scope.clients.openWindow).toHaveBeenLastCalledWith("https://app.example/app/notifications");
  });

  it("FCM's notification.click_action is the tap target when data.url and fcmOptions.link are absent", async () => {
    const { scope, listeners } = fakeScope();
    boot(serviceWorkerSource(), scope);
    await fire(listeners, "push", pushData({ notification: { title: "T", click_action: "/console/9" } }));
    expect(scope.registration.showNotification).toHaveBeenCalledWith("T", { body: "", data: { url: "/console/9" } });
  });

  it("a cross-origin link, from data.url or from FCM's link, opens the default URL instead", async () => {
    const { scope, listeners } = fakeScope();
    boot(serviceWorkerSource({ push: { defaultUrl: "/notifications" } }), scope);
    await fire(listeners, "push", pushData({ notification: { title: "T" }, fcmOptions: { link: "https://evil.example/" } }));
    const shown = (scope.registration.showNotification.mock.calls[0] as unknown as [string, { data: { url: string } }])[1];
    await fire(listeners, "notificationclick", { notification: { close: vi.fn(), data: shown.data } });
    expect(scope.clients.openWindow).toHaveBeenCalledWith("https://app.example/notifications");
  });

  it("forwards every push to the open windows, and still shows it by default (iOS keeps the subscription)", async () => {
    const postMessage = vi.fn();
    const { scope, listeners } = fakeScope([{ url: "https://app.example/", focused: true, postMessage }]);
    boot(serviceWorkerSource(), scope);
    await fire(listeners, "push", pushData({ title: "Hi", body: "B", data: { url: "/x", v: "1" } }));
    expect(postMessage).toHaveBeenCalledWith({
      type: "stapel.push",
      push: { title: "Hi", body: "B", url: "/x", data: { url: "/x", v: "1" } },
    });
    expect(scope.registration.showNotification).toHaveBeenCalledTimes(1);
  });

  it('foreground: "in-app" leaves a focused window to show its own banner', async () => {
    const postMessage = vi.fn();
    const focused = fakeScope([{ url: "https://app.example/", focused: true, postMessage }]);
    boot(serviceWorkerSource({ push: { foreground: "in-app" } }), focused.scope);
    await fire(focused.listeners, "push", pushData({ title: "Hi" }));
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(focused.scope.registration.showNotification).not.toHaveBeenCalled();

    const background = fakeScope([{ url: "https://app.example/", focused: false, postMessage }]);
    boot(serviceWorkerSource({ push: { foreground: "in-app" } }), background.scope);
    await fire(background.listeners, "push", pushData({ title: "Hi" }));
    expect(background.scope.registration.showNotification).toHaveBeenCalledTimes(1);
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
