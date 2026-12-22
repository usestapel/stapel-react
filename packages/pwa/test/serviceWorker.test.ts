/**
 * The push handlers, run the way they ship: the plugin's emitted `sw.js`
 * SOURCE is evaluated against a fake service-worker scope, so what is tested
 * is the string a browser loads, not the module.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineWebAppManifest, onPushOpen } from "../src/index.js";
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
    expect(scope.clients.openWindow).not.toHaveBeenCalled();
    const empty = fakeScope();
    boot(serviceWorkerSource(), empty.scope);
    await fire(empty.listeners, "notificationclick", { notification: { close, data: { url: "https://evil.example/x" } } });
    expect(empty.scope.clients.openWindow).toHaveBeenCalledWith("https://app.example/");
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

  it("a tap with no window on the URL focuses an open app window FIRST, then posts it the route — never navigates it", async () => {
    const calls: string[] = [];
    const focus = vi.fn(() => {
      calls.push("focus");
      return Promise.resolve();
    });
    const navigate = vi.fn(() => Promise.resolve());
    const postMessage = vi.fn((message: unknown) => {
      const { type, url } = message as { type: string; url: string };
      calls.push(`post ${type} ${url}`);
    });
    const { scope, listeners } = fakeScope([{ url: "https://app.example/feed", focus, navigate, postMessage }]);
    boot(serviceWorkerSource(), scope);
    await fire(listeners, "notificationclick", { notification: { close: vi.fn(), data: { url: "/polls/4" } } });
    expect(calls).toEqual(["focus", "post stapel.push.open https://app.example/polls/4"]);
    expect(navigate).not.toHaveBeenCalled();
    expect(scope.clients.openWindow).not.toHaveBeenCalled();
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

// ── the click's window allowance ─────────────────────────────────────────────
//
// A browser lets one `notificationclick` spend ONE window interaction: in
// Chromium `WindowClient.focus()` and `clients.openWindow()` draw from the same
// allowance, so an `openWindow` after a successful `focus` is refused ("Not
// allowed to open a window"), and Firefox allows it only for about a second
// after the click. The scope below models that: each tap grants one use, a
// second use rejects. The page side is the real `onPushOpen` from the package,
// wired to the fake worker through a stand-in `navigator.serviceWorker`.

type FakeCacheStore = Map<string, string>;

function fakeCaches(store: FakeCacheStore = new Map()) {
  return {
    store,
    open: () =>
      Promise.resolve({
        match: (key: string) => {
          const hit = store.get(key);
          return Promise.resolve(hit === undefined ? undefined : { json: () => Promise.resolve(JSON.parse(hit) as unknown) });
        },
        put: async (key: string, response: Response) => {
          store.set(key, await response.text());
        },
      }),
  };
}

interface TapWindow {
  readonly id: string;
  url: string;
  controlled: boolean;
  focused: boolean;
  readonly inbox: unknown[];
  deliver?: (message: unknown, transfer?: Transferable[]) => void;
  readonly focus: ReturnType<typeof vi.fn>;
  readonly postMessage: ReturnType<typeof vi.fn>;
}

function tapWorld(options: { registrationScope?: string; caches?: ReturnType<typeof fakeCaches>; push?: Record<string, unknown> } = {}) {
  const log: string[] = [];
  const errors: unknown[] = [];
  let allowance = 0;
  const spend = (what: string): Promise<void> => {
    log.push(what);
    if (allowance <= 0) return Promise.reject(new TypeError("Not allowed to open a window."));
    allowance -= 1;
    return Promise.resolve();
  };
  const windows: TapWindow[] = [];
  const listeners = new Map<string, Listener>();
  const scope = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    registration: { scope: options.registrationScope ?? "https://app.example/", showNotification: vi.fn(() => Promise.resolve()) },
    clients: {
      claim: vi.fn(() => Promise.resolve()),
      matchAll: vi.fn((o?: { includeUncontrolled?: boolean }) =>
        Promise.resolve(o?.includeUncontrolled === true ? [...windows] : windows.filter((w) => w.controlled))
      ),
      openWindow: vi.fn((url: string) => spend(`open ${url}`).then(() => null)),
      get: vi.fn((id: string) => Promise.resolve(windows.find((w) => w.id === id))),
    },
    ...(options.caches !== undefined ? { caches: options.caches } : {}),
    location: { origin: "https://app.example" },
  };
  boot(serviceWorkerSource({ push: options.push ?? {} }), scope);
  const addWindow = (id: string, url: string, flags: { controlled?: boolean; focused?: boolean } = {}): TapWindow => {
    const w: TapWindow = {
      id,
      url,
      controlled: flags.controlled ?? true,
      focused: flags.focused ?? false,
      inbox: [],
      focus: vi.fn(() => spend(`focus ${id}`)),
      postMessage: vi.fn((message: unknown, transfer?: Transferable[]) => {
        w.inbox.push(message);
        w.deliver?.(message, transfer);
      }),
    };
    windows.push(w);
    return w;
  };
  const removeWindow = (w: TapWindow): void => {
    windows.splice(windows.indexOf(w), 1);
  };
  const tap = async (url: unknown): Promise<void> => {
    allowance = 1;
    await fire(listeners, "notificationclick", { notification: { close: vi.fn(), data: { url } } }).catch((e: unknown) => {
      errors.push(e);
    });
    allowance = 0;
  };
  const message = (data: unknown, source: TapWindow): Promise<void> => fire(listeners, "message", { data, source });
  /** Runs the package's page runtime in `w`: its messages reach `onPushOpen`, its answers reach the worker. */
  const page = (w: TapWindow) => {
    const container = Object.assign(new EventTarget(), {
      controller: { postMessage: (data: unknown) => void message(data, w) },
      startMessages: () => undefined,
    });
    vi.stubGlobal("navigator", { ...navigator, serviceWorker: container });
    w.deliver = (data, transfer) => {
      container.dispatchEvent(new MessageEvent("message", { data, ports: (transfer ?? []) as MessagePort[] }));
    };
    return container;
  };
  return { scope, log, errors, windows, addWindow, removeWindow, tap, message, page };
}

const settleAll = () => new Promise((r) => setTimeout(r, 20));
const openMessages = (w: TapWindow) =>
  w.inbox.filter((m) => typeof m === "object" && m !== null && (m as { type?: unknown }).type === "stapel.push.open");

describe("a tap spends the click's one window allowance", () => {
  let assign: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    assign = vi.fn();
    vi.stubGlobal("location", { href: "https://app.example/feed", origin: "https://app.example", assign });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("a window already on the link: one focus, nothing else", async () => {
    const world = tapWorld();
    world.addWindow("A", "https://app.example/chat/1");
    await world.tap("/chat/1");
    expect(world.log).toEqual(["focus A"]);
    expect(world.errors).toEqual([]);
  });

  it("an app window on another page: one focus, the route delivered, never a window after it", async () => {
    const world = tapWorld();
    const a = world.addWindow("A", "https://app.example/feed", { focused: true });
    world.page(a);
    const routed: string[] = [];
    const stop = onPushOpen((path) => {
      routed.push(path);
    });
    await world.tap("/polls/4");
    await settleAll();
    expect(world.log).toEqual(["focus A"]);
    expect(routed).toEqual(["/polls/4"]);
    expect(assign).not.toHaveBeenCalled();
    expect(world.errors).toEqual([]);
    stop();
  });

  it("a page with no router (the host passed no onPushOpen) still lands on the link — by navigation, no second window", async () => {
    const world = tapWorld();
    const a = world.addWindow("A", "https://app.example/feed");
    world.page(a);
    const stop = onPushOpen();
    await world.tap("/polls/4");
    await settleAll();
    expect(world.log).toEqual(["focus A"]);
    expect(assign).toHaveBeenCalledWith("https://app.example/polls/4");
    expect(world.errors).toEqual([]);
    stop();
  });

  it("a router that answers false falls back to navigation", async () => {
    const world = tapWorld();
    const a = world.addWindow("A", "https://app.example/feed");
    world.page(a);
    const stop = onPushOpen(() => false);
    await world.tap("/unknown/1");
    await settleAll();
    expect(world.log).toEqual(["focus A"]);
    expect(assign).toHaveBeenCalledWith("https://app.example/unknown/1");
    stop();
  });

  it("a window that cannot hear the route (mid-navigation) is only focused: no openWindow that would be refused", async () => {
    const world = tapWorld();
    world.addWindow("A", "https://app.example/feed");
    await world.tap("/polls/4");
    await new Promise((r) => setTimeout(r, 1_000));
    expect(world.log).toEqual(["focus A"]);
    expect(world.scope.clients.openWindow).not.toHaveBeenCalled();
    expect(world.errors).toEqual([]);
  });

  it("…and the new document gets the route through the ready handshake, once", async () => {
    const world = tapWorld();
    const a = world.addWindow("A", "https://app.example/feed");
    await world.tap("/polls/4");
    // The navigation finishes: the old document is gone, the new one has a new id.
    world.removeWindow(a);
    const b = world.addWindow("B", "https://app.example/feed");
    world.page(b);
    const stop = onPushOpen();
    await settleAll();
    expect(assign).toHaveBeenCalledWith("https://app.example/polls/4");
    expect(openMessages(b)).toHaveLength(1);
    await world.message({ type: "stapel.push.ready" }, b);
    await settleAll();
    expect(openMessages(b)).toHaveLength(1);
    expect(assign).toHaveBeenCalledTimes(1);
    stop();
  });

  it("the same window, reloaded under its own id, gets its route on ready", async () => {
    const world = tapWorld();
    const a = world.addWindow("A", "https://app.example/feed");
    await world.tap("/polls/4");
    // The route message went to a document that was unloading; the reloaded
    // one asks, and the same route comes again, under the same tap.
    expect(openMessages(a)).toHaveLength(1);
    await world.message({ type: "stapel.push.ready" }, a);
    expect(openMessages(a)).toHaveLength(2);
    expect(openMessages(a)[1]).toEqual(openMessages(a)[0]);
    expect(openMessages(a)[1]).toMatchObject({ url: "https://app.example/polls/4" });
  });

  it("a route that was answered is not delivered again by a later ready", async () => {
    const world = tapWorld();
    const a = world.addWindow("A", "https://app.example/feed");
    world.page(a);
    const routed: string[] = [];
    const stop = onPushOpen((path) => {
      routed.push(path);
    });
    await world.tap("/polls/4");
    await settleAll();
    await world.message({ type: "stapel.push.ready" }, a);
    await settleAll();
    expect(routed).toEqual(["/polls/4"]);
    expect(openMessages(a)).toHaveLength(1);
    stop();
  });

  it("another live window's ready does not take a route meant for a window that still exists", async () => {
    const world = tapWorld();
    const a = world.addWindow("A", "https://app.example/feed", { focused: true });
    const b = world.addWindow("B", "https://app.example/other");
    await world.tap("/polls/4");
    await world.message({ type: "stapel.push.ready" }, b);
    expect(openMessages(b)).toHaveLength(0);
    await world.message({ type: "stapel.push.ready" }, a);
    expect(openMessages(a)).toHaveLength(2);
  });

  it("a pending route expires after 30 seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
    const world = tapWorld();
    const a = world.addWindow("A", "https://app.example/feed");
    await world.tap("/polls/4");
    world.removeWindow(a);
    vi.setSystemTime(new Date("2026-12-01T10:00:31Z"));
    const b = world.addWindow("B", "https://app.example/feed");
    await world.message({ type: "stapel.push.ready" }, b);
    expect(openMessages(b)).toHaveLength(0);
  });

  it("the pending route survives the worker being stopped and started again (Cache Storage)", async () => {
    const caches = fakeCaches();
    const first = tapWorld({ caches });
    const a = first.addWindow("A", "https://app.example/feed");
    await first.tap("/polls/4");
    // A new worker instance: in-memory state is gone, the cache is not.
    const second = tapWorld({ caches });
    const b = second.addWindow("B", "https://app.example/feed");
    first.removeWindow(a);
    await second.message({ type: "stapel.push.ready" }, b);
    expect(openMessages(b)).toEqual([expect.objectContaining({ url: "https://app.example/polls/4" })]);
  });

  it("pending routes are bounded", async () => {
    const caches = fakeCaches();
    const world = tapWorld({ caches });
    const all = Array.from({ length: 12 }, (_, i) => world.addWindow(`W${String(i)}`, "https://app.example/feed"));
    for (const w of all) {
      for (const other of all) other.focused = other === w;
      await world.tap(`/item/${w.id}`);
    }
    const stored = [...caches.store.values()].map((v) => JSON.parse(v) as unknown[]);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.length).toBeLessThanOrEqual(8);
  });

  it("no controlled window (a hard reload, or none open): openWindow, once", async () => {
    const world = tapWorld();
    const a = world.addWindow("A", "https://app.example/feed", { controlled: false });
    await world.tap("/polls/4");
    expect(world.log).toEqual(["open https://app.example/polls/4"]);
    expect(a.postMessage).not.toHaveBeenCalled();
    expect(world.errors).toEqual([]);
  });

  it("cross-origin and out-of-scope links are never opened, routed or navigated to", async () => {
    const world = tapWorld({ registrationScope: "https://app.example/app/", push: { defaultUrl: "notifications" } });
    await world.tap("https://evil.example/x");
    await world.tap("/admin/x");
    expect(world.scope.clients.openWindow.mock.calls).toEqual([
      ["https://app.example/app/notifications"],
      ["https://app.example/app/notifications"],
    ]);
  });

  it("the page ignores a cross-origin or out-of-scope route message", async () => {
    const world = tapWorld();
    const a = world.addWindow("A", "https://app.example/feed");
    const container = world.page(a);
    const route = vi.fn();
    const stop = onPushOpen(route, { scope: "/app/" });
    container.dispatchEvent(new MessageEvent("message", { data: { type: "stapel.push.open", url: "https://evil.example/x", tap: "t1" } }));
    container.dispatchEvent(new MessageEvent("message", { data: { type: "stapel.push.open", url: "https://app.example/admin", tap: "t2" } }));
    await settleAll();
    expect(route).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    stop();
  });
});
