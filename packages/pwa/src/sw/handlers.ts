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
 * it is opened only when it is same-origin.
 *
 * A tap focuses a window already on that URL. Otherwise it focuses a window
 * this worker controls FIRST (browsers allow focus only right after the tap),
 * then asks the app to route there (`{ type: "stapel.push.open", url }`,
 * answered by `onPushOpen` / `<PwaProvider onPushOpen>`): the SPA keeps its
 * state, a half-typed message included. Without a controlled window, or with
 * no answer within `routeTimeoutMs`, a new window is opened. An open window
 * is never navigated away.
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
  /** How long a tap waits for the app to say it routed, before opening a window. Default 800 ms. */
  readonly routeTimeoutMs?: number;
}

/** A window of the app, as the worker sees it. */
export interface PushHandlerWindow {
  readonly url: string;
  readonly id?: string;
  readonly focused?: boolean;
  focus?: () => Promise<unknown>;
  navigate?: (url: string) => Promise<unknown>;
  postMessage?: (message: unknown, transfer?: Transferable[]) => void;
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
  };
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

/** Registers `push`, `notificationclick` and `activate` handlers on `scope`. */
export function installPushHandlers(scope: PushHandlerScope, options: PushHandlerOptions = {}): void {
  const defaultUrl = options.defaultUrl ?? "/";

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
    const origin = scope.location.origin;
    const base = typeof scope.registration.scope === "string" && scope.registration.scope !== ""
      ? scope.registration.scope
      : `${origin}/`;
    // Same origin only: a push link can never take the app's window to
    // another site, whatever the payload says.
    const resolve = (value: unknown): string | null => {
      if (typeof value !== "string" || value === "") return null;
      try {
        const resolved = new URL(value, base);
        return resolved.origin === origin ? resolved.href : null;
      } catch {
        return null;
      }
    };
    const target = resolve(event.notification.data?.url) ?? resolve(defaultUrl) ?? `${origin}/`;
    const open = (): Promise<unknown> => scope.clients.openWindow(target);
    const routed = (client: PushHandlerWindow): Promise<boolean> =>
      new Promise((done) => {
        if (typeof client.postMessage !== "function" || typeof MessageChannel === "undefined") {
          done(false);
          return;
        }
        const channel = new MessageChannel();
        const finish = (ok: boolean): void => {
          clearTimeout(timer);
          channel.port1.close();
          done(ok);
        };
        const timer = setTimeout(() => {
          finish(false);
        }, options.routeTimeoutMs ?? 800);
        channel.port1.onmessage = (reply: MessageEvent) => {
          const answer = reply.data as { type?: unknown } | null;
          finish(answer !== null && typeof answer === "object" && answer.type === "stapel.push.opened");
        };
        try {
          client.postMessage({ type: "stapel.push.open", url: target }, [channel.port2]);
        } catch {
          finish(false);
        }
      });
    event.waitUntil(
      Promise.all([
        scope.clients.matchAll({ type: "window", includeUncontrolled: true }),
        scope.clients.matchAll({ type: "window" }),
      ]).then(([windows, controlled]) => {
        const exact = windows.find((w) => w.url === target && typeof w.focus === "function");
        if (exact?.focus !== undefined) return exact.focus().catch(open);
        const mine = windows.filter((w) =>
          controlled.some((c) => c === w || (c.id !== undefined && c.id === w.id))
        );
        const client = mine.find((w) => w.focused === true) ?? mine[0];
        if (client === undefined) return open();
        const focus = typeof client.focus === "function" ? client.focus().catch(() => undefined) : Promise.resolve();
        return focus
          .then(() => routed(client))
          .then((ok) => (ok ? undefined : open()));
      })
    );
  }) as (event: never) => void);
}
