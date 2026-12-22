/**
 * The page's half of a push: the service worker posts every push it receives
 * to the app's open windows (`installPushHandlers`), and a page in front
 * listens here — to refresh its bell, or to show its own banner where the
 * worker runs with `foreground: "in-app"`.
 */

/** The message type the worker posts. */
export const FOREGROUND_PUSH_MESSAGE = "stapel.push";

/** One push, as the worker read it. */
export interface ForegroundPush {
  readonly title: string;
  readonly body: string;
  /** The tap target the worker resolved (`data.url`, FCM's link, or the default). */
  readonly url: string;
  /** The payload's `data` map (`readPushData` in notifications-react types it). */
  readonly data: Readonly<Record<string, unknown>>;
}

function asPush(message: unknown): ForegroundPush | null {
  if (typeof message !== "object" || message === null) return null;
  const { type, push } = message as { type?: unknown; push?: unknown };
  if (type !== FOREGROUND_PUSH_MESSAGE || typeof push !== "object" || push === null) return null;
  const p = push as Record<string, unknown>;
  return {
    title: typeof p.title === "string" ? p.title : "",
    body: typeof p.body === "string" ? p.body : "",
    url: typeof p.url === "string" ? p.url : "/",
    data: typeof p.data === "object" && p.data !== null ? (p.data as Record<string, unknown>) : {},
  };
}

/** Calls `listener` for every push the worker forwards; returns the unsubscribe. */
export function onForegroundPush(listener: (push: ForegroundPush) => void): () => void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => undefined;
  const container = navigator.serviceWorker;
  const handler = (event: MessageEvent): void => {
    const push = asPush(event.data);
    if (push !== null) listener(push);
  };
  container.addEventListener("message", handler);
  return () => {
    container.removeEventListener("message", handler);
  };
}

/** The message the worker posts when a tap should route an open window. */
export const PUSH_OPEN_MESSAGE = "stapel.push.open";

/** What {@link onPushOpen} takes besides the router. */
export interface PushOpenOptions {
  /**
   * The service worker's scope (default `"/"`, resolved against the page):
   * a tap URL outside it is neither routed nor navigated to.
   */
  readonly scope?: string;
}

/**
 * The page's half of a notification tap. The worker focuses this window and
 * posts the tap's URL; `route` (the app's router) gets its path
 * (`/chat/1?x=2#m`) and returns false for a path it cannot route. Without a
 * router, or when it returns false or throws, the page NAVIGATES to the URL
 * (`location.assign`): the tap always lands, even on a screen with no router.
 * Every tap is then answered (`stapel.push.opened`), so the worker forgets
 * it. Only same-origin URLs inside `scope` are taken; a tap delivered twice
 * is routed once.
 *
 * On start, and whenever a new worker takes control, it asks the worker for
 * a tap this window could not hear (`stapel.push.ready`): one that arrived
 * mid-navigation or before the app mounted. Returns the unsubscribe.
 * `<PwaProvider enabled>` calls this, with its `onPushOpen` as the router.
 */
export function onPushOpen(route?: (path: string, url: URL) => unknown, options: PushOpenOptions = {}): () => void {
  const container = typeof navigator === "undefined" ? undefined : (navigator.serviceWorker as ServiceWorkerContainer | undefined);
  if (typeof container?.addEventListener !== "function") return () => undefined;
  const seen = new Set<string>();
  const tell = (worker: { postMessage(message: unknown): void } | null | undefined, message: unknown): void => {
    try {
      worker?.postMessage(message);
    } catch {
      /* the worker is being replaced: its successor asks again on controllerchange */
    }
  };
  const handler = (event: MessageEvent): void => {
    const message: unknown = event.data;
    if (typeof message !== "object" || message === null) return;
    const { type, url, tap } = message as { type?: unknown; url?: unknown; tap?: unknown };
    if (type !== PUSH_OPEN_MESSAGE || typeof url !== "string") return;
    let parsed: URL;
    let scope: string;
    try {
      parsed = new URL(url, location.href);
      scope = new URL(options.scope ?? "/", location.href).href;
    } catch {
      return;
    }
    if (parsed.origin !== location.origin || !parsed.href.startsWith(scope)) return;
    const key = typeof tap === "string" ? tap : null;
    const source = event.source as { postMessage?: unknown } | null;
    const worker = source !== null && typeof source.postMessage === "function"
      ? (source as unknown as ServiceWorker)
      : container.controller;
    // A tap delivered twice (the route message, then the ready reply) is
    // answered twice and routed once.
    const fresh = key === null || !seen.has(key);
    if (key !== null) seen.add(key);
    let handled = !fresh;
    if (fresh && route !== undefined) {
      try {
        handled = route(`${parsed.pathname}${parsed.search}${parsed.hash}`, parsed) !== false;
      } catch {
        handled = false;
      }
    }
    tell(worker, { type: "stapel.push.opened", tap: key });
    if (!handled) location.assign(parsed.href);
  };
  const ready = (): void => {
    tell(container.controller, { type: "stapel.push.ready" });
  };
  container.addEventListener("message", handler);
  container.addEventListener("controllerchange", ready);
  container.startMessages?.();
  ready();
  return () => {
    container.removeEventListener("message", handler);
    container.removeEventListener("controllerchange", ready);
  };
}
