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
 * (`{ notification: { title, body }, data }`). A tap opens `data.url` only
 * when it is same-origin; anything else opens `defaultUrl`.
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
}

/** The slice of a service worker's global scope the handlers use. */
export interface PushHandlerScope {
  addEventListener(type: string, listener: (event: never) => void): void;
  readonly registration: {
    showNotification(title: string, options?: Record<string, unknown>): Promise<void>;
  };
  readonly clients: {
    claim(): Promise<void>;
    matchAll(options?: Record<string, unknown>): Promise<readonly { url: string; focus?: () => Promise<unknown>; navigate?: (url: string) => Promise<unknown> }[]>;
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
      : payload) as { title?: unknown; body?: unknown };
    const data = (typeof payload.data === "object" && payload.data !== null ? payload.data : {}) as Record<string, unknown>;
    const title = typeof shown.title === "string" && shown.title !== "" ? shown.title : (options.defaultTitle ?? "");
    const url = typeof data.url === "string" ? data.url : defaultUrl;
    const tasks: Promise<unknown>[] = [
      scope.registration.showNotification(title, {
        body: typeof shown.body === "string" ? shown.body : "",
        ...(options.icon !== undefined ? { icon: options.icon } : {}),
        ...(options.badge !== undefined ? { badge: options.badge } : {}),
        ...(typeof data.group === "string" ? { tag: data.group } : {}),
        data: { url },
      }),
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
    let target = new URL(defaultUrl, origin).href;
    const wanted = event.notification.data?.url;
    if (typeof wanted === "string") {
      try {
        const resolved = new URL(wanted, origin);
        if (resolved.origin === origin) target = resolved.href;
      } catch {
        /* not a URL: the default */
      }
    }
    event.waitUntil(
      scope.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
        const exact = windows.find((w) => w.url === target && typeof w.focus === "function");
        if (exact?.focus !== undefined) return exact.focus();
        const any = windows.find((w) => typeof w.navigate === "function" && typeof w.focus === "function");
        if (any?.navigate !== undefined && any.focus !== undefined) {
          const focus = any.focus;
          return any.navigate(target).then(() => focus());
        }
        return scope.clients.openWindow(target);
      })
    );
  }) as (event: never) => void);
}
