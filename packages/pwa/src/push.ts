/**
 * Web push on the client: the subscription and the seam that hands it to a
 * backend.
 *
 * The order matters on iOS: Safari delivers web push only to an INSTALLED web
 * app (iOS / iPadOS 16.4+), and `Notification` does not even exist in a Safari
 * tab there. So the flow is install → notifications → subscribe, and
 * `usePwa().enablePush` walks it in that order.
 *
 * Subscribing needs an active service worker. Every call here that subscribes
 * waits for it (about 10 s at most) and refuses with
 * `ServiceWorkerNotActiveError`; reads answer at once.
 *
 * The backend: `stapel-notifications` registers a device with
 * `POST /notifications/api/v1/devices/ { token, platform: "web" }` (what
 * `@stapel/notifications-react`'s `<DeviceRegistration getToken currentToken>`
 * calls) and delivers through FCM. An FCM web token is minted by the Firebase
 * SDK, not by a raw `PushManager.subscribe` — so a standards Web Push
 * subscription (endpoint + keys) has nowhere to go on that backend today.
 * {@link pushTokenSeams} therefore takes the token-minting step as a seam:
 * pass Firebase's `getToken` for the FCM path, or keep the default (the
 * subscription's JSON) for a backend that speaks Web Push with VAPID.
 */

import { activeRegistration } from "./active.js";

/** VAPID public keys arrive base64url-encoded; `applicationServerKey` wants bytes. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** True when this browser can subscribe to web push at all. */
export function pushSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof window !== "undefined" &&
    "PushManager" in window
  );
}

/** The subscription this device already holds, or null. Never prompts. */
export async function currentPushSubscription(registration: ServiceWorkerRegistration): Promise<PushSubscription | null> {
  return registration.pushManager.getSubscription();
}

/**
 * Subscribes this device (reusing an existing subscription), waiting for the
 * registration's worker to be active. Needs the
 * notifications permission granted first — call it after the layer's
 * notifications ask, never before.
 */
export async function subscribePush(
  registration: ServiceWorkerRegistration,
  vapidPublicKey: string
): Promise<PushSubscription> {
  const existing = await registration.pushManager.getSubscription();
  if (existing !== null) return existing;
  const active = await activeRegistration(registration);
  return active.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
  });
}

/** What {@link pushTokenSeams} takes. */
export interface PushTokenSeamsOptions {
  /**
   * The service worker registration, e.g. `() => navigator.serviceWorker.ready`.
   * `getToken` waits about 10 s at most for it and for its active worker.
   */
  readonly registration: () => Promise<ServiceWorkerRegistration>;
  /** The app's VAPID public key (base64url). */
  readonly vapidPublicKey: string;
  /**
   * The token the backend registers for this subscription. Default: the
   * subscription's JSON (a Web Push backend). For the FCM-backed
   * stapel-notifications, pass the Firebase SDK's `getToken`.
   */
  readonly toToken?: (subscription: PushSubscription, registration: ServiceWorkerRegistration) => Promise<string>;
}

/** `getToken` / `currentToken` in the shape `<DeviceRegistration>` takes. */
export interface PushTokenSeams {
  /** Subscribes (MAY prompt — call from a deliberate act) and answers the token. */
  readonly getToken: () => Promise<string>;
  /** The token this device already holds, or null. Never prompts. */
  readonly currentToken: () => Promise<string | null>;
}

function defaultToken(subscription: PushSubscription): Promise<string> {
  return Promise.resolve(JSON.stringify(subscription.toJSON()));
}

/**
 * The two seams `@stapel/notifications-react`'s `<DeviceRegistration>` takes,
 * over this device's push subscription:
 *
 * ```tsx
 * const seams = pushTokenSeams({ registration: () => navigator.serviceWorker.ready, vapidPublicKey });
 * <DeviceRegistration getToken={seams.getToken} currentToken={seams.currentToken}>…</DeviceRegistration>
 * ```
 */
export function pushTokenSeams(options: PushTokenSeamsOptions): PushTokenSeams {
  const toToken = options.toToken ?? defaultToken;
  return {
    getToken: async () => {
      const registration = await activeRegistration(options.registration());
      const subscription = await subscribePush(registration, options.vapidPublicKey);
      return toToken(subscription, registration);
    },
    currentToken: async () => {
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return null;
      const registration = await options.registration();
      const subscription = await currentPushSubscription(registration);
      return subscription === null ? null : toToken(subscription, registration);
    },
  };
}

/** Sets the installed app's icon badge; false where the Badging API is missing. */
export async function setAppBadge(count: number): Promise<boolean> {
  const nav = typeof navigator === "undefined" ? undefined : (navigator as Navigator & {
    setAppBadge?: (n?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  });
  try {
    if (count > 0 && typeof nav?.setAppBadge === "function") {
      await nav.setAppBadge(count);
      return true;
    }
    if (count <= 0 && typeof nav?.clearAppBadge === "function") {
      await nav.clearAppBadge();
      return true;
    }
  } catch {
    /* not installed, or no permission to badge: nothing to show */
  }
  return false;
}
