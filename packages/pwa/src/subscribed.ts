/**
 * "This device just subscribed": `enablePush` (and every flow built on it —
 * `offerPush`, `getPushToken`, `useOfferPushOnLaunch`) dispatches this window
 * event once the permission is granted and the subscription exists, so the
 * device report can register the token at once instead of at the next
 * trigger. `@stapel/notifications-react`'s `useDeviceReport` listens for it
 * by name; neither package imports the other.
 */

/** The window event's name (a `CustomEvent` whose `detail` is {@link PushSubscribedDetail}). */
export const PUSH_SUBSCRIBED_EVENT = "stapel:push-subscribed";

/** The event's `detail`. */
export interface PushSubscribedDetail {
  /** The token `enablePush` produced (`toToken`'s answer). */
  readonly token: string;
}

/** Dispatches {@link PUSH_SUBSCRIBED_EVENT}. */
export function announcePushSubscribed(token: string): void {
  if (typeof window === "undefined" || typeof CustomEvent === "undefined") return;
  window.dispatchEvent(new CustomEvent<PushSubscribedDetail>(PUSH_SUBSCRIBED_EVENT, { detail: { token } }));
}

/** Calls `listener` after every subscription; returns the unsubscribe. */
export function onPushSubscribed(listener: (detail: PushSubscribedDetail) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = (event: Event): void => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (typeof detail === "object" && detail !== null && typeof (detail as { token?: unknown }).token === "string") {
      listener(detail as PushSubscribedDetail);
    }
  };
  window.addEventListener(PUSH_SUBSCRIBED_EVENT, handler);
  return () => {
    window.removeEventListener(PUSH_SUBSCRIBED_EVENT, handler);
  };
}
