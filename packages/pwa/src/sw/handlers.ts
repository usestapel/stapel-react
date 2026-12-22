/**
 * The service worker's push half: show the notification a push carries,
 * badge the installed app's icon, and open (or focus) the app on a tap.
 *
 * `installPushHandlers` is SELF-CONTAINED on purpose — no imports, no
 * references outside its own body — so the Vite plugin can emit it as a
 * classic `sw.js` from `installPushHandlers.toString()` (classic, because
 * module service workers are not everywhere). An app that bundles its own
 * service worker imports it from `@stapel/pwa/sw` and calls it on `self`.
 *
 * Payloads read: stapel-notifications' push message (`{ title, body, data }`,
 * `docs/push.json` — `data.url` is the deep link, `data.badge` the unread
 * count, `data.group` the thread) and FCM's web shape
 * (`{ notification: { title, body, icon, image, click_action }, data,
 * fcmOptions: { link } }` — the worker handles FCM pushes itself, no Firebase
 * script needed). The tap target is `data.url`, else FCM's `fcmOptions.link`
 * (which the server sets only for same-origin links), else
 * `notification.click_action` (where FCM's backend puts the console's link),
 * else `defaultUrl`; a relative one resolves against the worker's scope, and
 * only a URL inside the worker's scope is ever used.
 *
 * A tap may spend ONE window interaction: `WindowClient.focus()` and
 * `clients.openWindow()` draw from the same allowance (Chromium refuses the
 * second; Firefox allows it only about a second after the click). So a tap
 * does exactly one of: focus a window already on the URL; focus a window
 * this worker controls and post it the route
 * (`{ type: "stapel.push.open", url, tap }`); or, with no controlled window,
 * open one. Never a window after a focus.
 *
 * The page runtime (`onPushOpen`, always on under `<PwaProvider enabled>`)
 * answers every route: the app's router, else a same-origin navigation, then
 * `{ type: "stapel.push.opened", tap }`. A window that cannot hear the route
 * now (mid-navigation, reloading, not yet mounted) gets it later: the route
 * is kept, per window id, for 30 seconds in Cache Storage (so it survives the
 * worker being stopped), and the page asks for it with
 * `{ type: "stapel.push.ready" }` when its runtime starts and on
 * `controllerchange`. A window that changed its id across a navigation gets
 * the newest route, unless the window it was meant for still exists.
 *
 * Every push is also posted to the app's open windows
 * (`{ type: "stapel.push", push }`, read by `onForegroundPush`), so a page in
 * front can update its bell or show its own banner. By default the system
 * notification is shown as well: iOS revokes the subscription of a web app
 * whose pushes are not shown (firebase-js-sdk #8010). `foreground: "in-app"`
 * skips the system notification while an app window is focused — for a
 * deployment that has no iOS home-screen users.
 */

/** Options of {@link installPushHandlers} — plain data, so the plugin can inline them as JSON. */
export interface PushHandlerOptions {
  /** Where a tap goes without a usable `data.url`. Default `"/"`. */
  readonly defaultUrl?: string;
  /** Title when the payload has none. */
  readonly defaultTitle?: string;
  /** Notification icon URL. */
  readonly icon?: string;
  /** Monochrome badge icon URL (Android's status bar). */
  readonly badge?: string;
  /** Take control of open pages on activation. Default true. */
  readonly claimClients?: boolean;
  /**
   * `"notify"` (default): always show the system notification. `"in-app"`:
   * not while an app window is focused (it gets the message and shows its
   * own banner). Never `"in-app"` where iOS home-screen apps are served.
   */
  readonly foreground?: "notify" | "in-app";
}

/** A window of the app, as the worker sees it. */
export interface PushHandlerWindow {
  readonly url: string;
  readonly id?: string;
  readonly focused?: boolean;
  focus?: () => Promise<unknown>;
  navigate?: (url: string) => Promise<unknown>;
  postMessage?: (message: unknown) => void;
}

/** The Cache Storage slice the handlers keep a pending tap route in. */
export interface PushHandlerCaches {
  open(name: string): Promise<{
    match(key: string): Promise<{ json(): Promise<unknown> } | undefined>;
    put(key: string, response: Response): Promise<void>;
  }>;
}

/** The slice of a service worker's global scope the handlers use. */
export interface PushHandlerScope {
  addEventListener(type: string, listener: (event: never) => void): void;
  readonly registration: {
    readonly scope?: string;
    showNotification(title: string, options?: Record<string, unknown>): Promise<void>;
  };
  readonly clients: {
    claim(): Promise<void>;
    matchAll(options?: Record<string, unknown>): Promise<readonly PushHandlerWindow[]>;
    openWindow(url: string): Promise<unknown>;
    get?(id: string): Promise<PushHandlerWindow | undefined>;
  };
  /** Where a pending tap route survives the worker being stopped; absent, it is kept in memory. */
  readonly caches?: PushHandlerCaches;
  readonly location: { readonly origin: string };
  readonly navigator?: {
    setAppBadge?: (n?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
}

interface WaitableEvent {
  waitUntil(promise: Promise<unknown>): void;
}

interface PushEventLike extends WaitableEvent {
  readonly data: { json(): unknown; text(): string } | null;
}

interface ClickEventLike extends WaitableEvent {
  readonly notification: { close(): void; readonly data?: { readonly url?: string } | null };
}

interface MessageEventLike {
  readonly data: unknown;
  readonly source?: PushHandlerWindow | null;
  waitUntil?(promise: Promise<unknown>): void;
}

/** A tap route not yet answered: the tap, the window it was meant for, the URL, when. */
interface PendingRoute {
  readonly tap: string;
  readonly client: string;
  readonly url: string;
  readonly at: number;
}

/** Registers `push`, `notificationclick` and `activate` handlers on `scope`. */
export function installPushHandlers(scope: PushHandlerScope, options: PushHandlerOptions = {}): void {
  const defaultUrl = options.defaultUrl ?? "/";
  const origin = scope.location.origin;
  const base = typeof scope.registration.scope === "string" && scope.registration.scope !== ""
    ? scope.registration.scope
    : `${origin}/`;
  const routeKey = `${base}__stapel-push-route`;
  let memory: PendingRoute[] = [];
  let queue: Promise<unknown> = Promise.resolve();
  // Read-change-write of the pending routes, one at a time: kept in Cache
  // Storage (the worker can be stopped between a tap and the page's ready),
  // in memory where there is none. Entries live 30 s; at most 8 are kept.
  const pending = <T>(change: (routes: PendingRoute[]) => Promise<[PendingRoute[], T]> | [PendingRoute[], T]): Promise<T> => {
    const step = queue.then(async () => {
      let routes: unknown = memory;
      const store = scope.caches === undefined ? undefined : await scope.caches.open("stapel-push").catch(() => undefined);
      if (store !== undefined) {
        try {
          const hit = await store.match(routeKey);
          if (hit !== undefined) routes = await hit.json();
        } catch {
          /* unreadable: start empty */
        }
      }
      const now = Date.now();
      const live = (Array.isArray(routes) ? (routes as PendingRoute[]) : []).filter(
        (r) => typeof r === "object" && r !== null && typeof r.url === "string" && r.at <= now && now - r.at < 30_000
      );
      const [next, result] = await change(live);
      memory = next.slice(-8);
      if (store !== undefined) await store.put(routeKey, new Response(JSON.stringify(memory))).catch(() => undefined);
      return result;
    });
    queue = step.catch(() => undefined);
    return step;
  };

  scope.addEventListener("message", ((event: MessageEventLike) => {
    const data = event.data as { type?: unknown; tap?: unknown } | null;
    const source = event.source;
    if (typeof data !== "object" || data === null) return;
    let done: Promise<unknown> | undefined;
    if (data.type === "stapel.push.opened") {
      done = pending((routes) => [routes.filter((r) => r.tap !== data.tap), undefined]);
    } else if (data.type === "stapel.push.ready" && source !== null && source !== undefined && typeof source.postMessage === "function") {
      const id = source.id ?? "";
      done = pending(async (routes): Promise<[PendingRoute[], PendingRoute | undefined]> => {
        let route = routes.find((r) => r.client === id);
        const latest = routes[routes.length - 1];
        // The window changed its id across a navigation: it gets the newest
        // route, unless the window that route was meant for is still there.
        if (route === undefined && latest !== undefined) {
          const meant = scope.clients.get === undefined ? undefined : await scope.clients.get(latest.client).catch(() => undefined);
          if (meant === undefined || meant === null) route = latest;
        }
        return [routes.filter((r) => r !== route), route];
      }).then((route) => {
        if (route !== undefined) source.postMessage?.({ type: "stapel.push.open", url: route.url, tap: route.tap });
      });
    }
    if (done !== undefined) event.waitUntil?.(done.catch(() => undefined));
  }) as (event: never) => void);

  scope.addEventListener("activate", ((event: WaitableEvent) => {
    if (options.claimClients !== false) event.waitUntil(scope.clients.claim());
  }) as (event: never) => void);

  scope.addEventListener("push", ((event: PushEventLike) => {
    let payload: Record<string, unknown> = {};
    if (event.data !== null) {
      try {
        const parsed = event.data.json();
        if (typeof parsed === "object" && parsed !== null) payload = parsed as Record<string, unknown>;
      } catch {
        payload = { body: event.data.text() };
      }
    }
    const shown = (typeof payload.notification === "object" && payload.notification !== null
      ? payload.notification
      : payload) as { title?: unknown; body?: unknown; icon?: unknown; image?: unknown; click_action?: unknown };
    const data = (typeof payload.data === "object" && payload.data !== null ? payload.data : {}) as Record<string, unknown>;
    const fcm = (typeof payload.fcmOptions === "object" && payload.fcmOptions !== null
      ? payload.fcmOptions
      : typeof payload.fcm_options === "object" && payload.fcm_options !== null
        ? payload.fcm_options
        : {}) as { link?: unknown };
    const title = typeof shown.title === "string" && shown.title !== "" ? shown.title : (options.defaultTitle ?? "");
    const body = typeof shown.body === "string" ? shown.body : "";
    const url = typeof data.url === "string" && data.url !== ""
      ? data.url
      : typeof fcm.link === "string" && fcm.link !== ""
        ? fcm.link
        : typeof shown.click_action === "string" && shown.click_action !== ""
          ? shown.click_action
          : defaultUrl;
    const icon = typeof shown.icon === "string" && shown.icon !== "" ? shown.icon : options.icon;
    const notify = (): Promise<unknown> =>
      scope.registration.showNotification(title, {
        body,
        ...(icon !== undefined ? { icon } : {}),
        ...(typeof shown.image === "string" && shown.image !== "" ? { image: shown.image } : {}),
        ...(options.badge !== undefined ? { badge: options.badge } : {}),
        ...(typeof data.group === "string" ? { tag: data.group } : {}),
        data: { url },
      });
    const tasks: Promise<unknown>[] = [
      scope.clients.matchAll({ type: "window", includeUncontrolled: true }).then(
        (windows) => {
          let focused = false;
          for (const w of windows) {
            if (w.focused === true) focused = true;
            if (typeof w.postMessage === "function") {
              w.postMessage({ type: "stapel.push", push: { title, body, url, data } });
            }
          }
          return options.foreground === "in-app" && focused ? undefined : notify();
        },
        () => notify()
      ),
    ];
    const badge = typeof data.badge === "string" ? Number(data.badge) : Number.NaN;
    const nav = scope.navigator;
    if (Number.isFinite(badge) && nav !== undefined) {
      if (badge > 0 && typeof nav.setAppBadge === "function") tasks.push(nav.setAppBadge(badge));
      if (badge <= 0 && typeof nav.clearAppBadge === "function") tasks.push(nav.clearAppBadge());
    }
    event.waitUntil(Promise.all(tasks).catch(() => undefined));
  }) as (event: never) => void);

  scope.addEventListener("notificationclick", ((event: ClickEventLike) => {
    event.notification.close();
    // Same origin and inside the worker's scope only: a push link can never
    // take the app's window to another site or another app, whatever the
    // payload says.
    const resolve = (value: unknown): string | null => {
      if (typeof value !== "string" || value === "") return null;
      try {
        const resolved = new URL(value, base);
        return resolved.origin === origin && resolved.href.startsWith(base) ? resolved.href : null;
      } catch {
        return null;
      }
    };
    const target = resolve(event.notification.data?.url) ?? resolve(defaultUrl) ?? base;
    // One window interaction per tap: each branch below spends it at most once.
    event.waitUntil(
      Promise.all([
        scope.clients.matchAll({ type: "window", includeUncontrolled: true }),
        scope.clients.matchAll({ type: "window" }),
      ]).then(([windows, controlled]) => {
        const exact = windows.find((w) => w.url === target && typeof w.focus === "function");
        if (exact?.focus !== undefined) return exact.focus();
        const client = controlled.find((w) => w.focused === true) ?? controlled[0];
        if (client === undefined) return scope.clients.openWindow(target);
        const focused = typeof client.focus === "function" ? client.focus().catch(() => undefined) : undefined;
        const tap = `${String(Date.now())}-${Math.random().toString(36).slice(2)}`;
        const id = client.id ?? "";
        const kept = pending((routes) => [
          [...routes.filter((r) => r.client !== id), { tap, client: id, url: target, at: Date.now() }],
          undefined,
        ]);
        return Promise.all([focused, kept]).then(() => {
          client.postMessage?.({ type: "stapel.push.open", url: target, tap });
        });
      }).catch(() => undefined)
    );
  }) as (event: never) => void);
}
