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

/**
 * Routes a notification tap inside the open app instead of reloading it:
 * the worker focuses this window and posts the tap's URL; `route` gets its
 * path (`/chat/1?x=2#m`, same origin only) and returns false when it cannot
 * route it. Unanswered, the worker opens a new window, so a tap never does
 * nothing. Returns the unsubscribe. `<PwaProvider onPushOpen>` calls this.
 */
export function onPushOpen(route: (path: string, url: URL) => unknown): () => void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => undefined;
  const container = navigator.serviceWorker;
  const handler = (event: MessageEvent): void => {
    const message: unknown = event.data;
    if (typeof message !== "object" || message === null) return;
    const { type, url } = message as { type?: unknown; url?: unknown };
    if (type !== PUSH_OPEN_MESSAGE || typeof url !== "string") return;
    let parsed: URL;
    try {
      parsed = new URL(url, window.location.href);
    } catch {
      return;
    }
    if (parsed.origin !== window.location.origin) return;
    let handled = false;
    try {
      handled = route(`${parsed.pathname}${parsed.search}${parsed.hash}`, parsed) !== false;
    } catch {
      handled = false;
    }
    if (handled) event.ports[0]?.postMessage({ type: "stapel.push.opened" });
  };
  container.addEventListener("message", handler);
  return () => {
    container.removeEventListener("message", handler);
  };
}
