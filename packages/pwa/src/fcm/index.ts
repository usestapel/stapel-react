/**
 * `@stapel/pwa/fcm` — web push through Firebase Cloud Messaging, the path
 * stapel-notifications delivers on (`PUSH_PROVIDER=fcm`, a `webpush` block
 * for `platform: "web"` devices).
 *
 * What the app supplies: its Firebase web config object and the project's Web
 * Push certificate public key (Cloud Messaging → Web configuration). What it
 * does NOT supply: a `firebase-messaging-sw.js`. The token is minted against
 * the app's own service worker (the one `stapelPwa()` emits and `PwaProvider`
 * registers), and that worker's `installPushHandlers` reads FCM's payload
 * (`{notification, data, fcmOptions}`) itself — show, badge, route the tap.
 * Importing Firebase's worker script as well would show every push twice.
 *
 * `firebase` is an OPTIONAL peer (13.x: built and tested against 13.5.1;
 * the six calls below have kept their shape since the modular SDK, but no
 * other major is tested): only an app that imports this entry needs it, and
 * even then it is loaded with a dynamic `import()` the first time a token is
 * asked for, so the first paint does not carry the SDK.
 *
 * The SDK call is `getToken(messaging, {vapidKey, serviceWorkerRegistration})`.
 * Firebase 13 marks it deprecated in favour of `register` + `onRegistered`
 * (an installation id, not a registration token); stapel-notifications sends
 * to registration tokens, so this stays on `getToken` until the server takes
 * installation ids. The SDK is a seam (`sdk`), so that swap stays local.
 */
import type { FirebaseApp } from "firebase/app";
import type { Messaging } from "firebase/messaging";
import { activeRegistration } from "../active.js";
import { urlBase64ToUint8Array } from "../push.js";
import type { PushTokenSeams } from "../push.js";

/** The Firebase web config object (Project settings → Your apps → Web app). */
export interface FirebaseWebConfig {
  readonly apiKey: string;
  readonly projectId: string;
  readonly messagingSenderId: string;
  readonly appId: string;
  readonly authDomain?: string;
  readonly storageBucket?: string;
  readonly measurementId?: string;
}

/** The slice of the Firebase JS SDK (v10+) this entry calls. */
export interface FcmSdk {
  initializeApp(config: FirebaseWebConfig, name: string): unknown;
  getApps(): readonly { readonly name: string }[];
  getMessaging(app: unknown): unknown;
  getToken(
    messaging: unknown,
    options: { vapidKey: string; serviceWorkerRegistration: ServiceWorkerRegistration }
  ): Promise<string>;
  deleteToken(messaging: unknown): Promise<boolean>;
  isSupported(): Promise<boolean>;
}

/** Loads `firebase/app` and `firebase/messaging` (dynamic: the app's bundler splits them out). */
export async function loadFirebaseMessaging(): Promise<FcmSdk> {
  const [app, messaging] = await Promise.all([import("firebase/app"), import("firebase/messaging")]);
  return {
    initializeApp: (config, name) => app.initializeApp({ ...config }, name),
    getApps: () => app.getApps(),
    getMessaging: (instance) => messaging.getMessaging(instance as FirebaseApp),
    getToken: (instance, options) => messaging.getToken(instance as Messaging, options),
    deleteToken: (instance) => messaging.deleteToken(instance as Messaging),
    isSupported: () => messaging.isSupported(),
  };
}

/** What {@link fcmTokenSeams} takes. */
export interface FcmTokenOptions {
  /** The Firebase web config object. */
  readonly firebaseConfig: FirebaseWebConfig;
  /** The Web Push certificate's PUBLIC key (base64url). */
  readonly vapidKey: string;
  /**
   * The app's service worker registration, e.g. `() => navigator.serviceWorker.ready`.
   * `getToken` waits about 10 s at most for it and for its active worker.
   */
  readonly registration: () => Promise<ServiceWorkerRegistration>;
  /** The Firebase app name; default `"stapel-push"` (stays clear of an app's own default app). */
  readonly appName?: string;
  /** Test seam: the SDK. Default {@link loadFirebaseMessaging}. */
  readonly sdk?: () => Promise<FcmSdk>;
}

/** {@link PushTokenSeams} plus what `enablePush` and a sign-out need. */
export interface FcmTokenSeams extends PushTokenSeams {
  /** `EnablePushOptions.toToken`: the FCM token for the subscription `enablePush` just made. */
  readonly toToken: (subscription: PushSubscription, registration: ServiceWorkerRegistration) => Promise<string>;
  /** Deletes the token at FCM and drops the subscription; false where there was none. */
  readonly deleteToken: () => Promise<boolean>;
  /** False where the SDK says FCM cannot work in this browser. */
  readonly supported: () => Promise<boolean>;
}

/** A refusal named the way `<DeviceRegistration>` reads it. */
function notAllowed(): Error {
  const error = new Error("Notifications are not allowed for this site");
  error.name = "NotAllowedError";
  return error;
}

function permission(): NotificationPermission | "unsupported" {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

/**
 * The token seams over FCM, for `<DeviceRegistration>` / `useDeviceReport`
 * and for `usePwa().enablePush({ toToken })`:
 *
 * ```ts
 * const fcm = fcmTokenSeams({ firebaseConfig, vapidKey, registration: () => navigator.serviceWorker.ready });
 * useDeviceReport({ accountKey: user?.id ?? null, currentToken: fcm.currentToken, appVersion });
 * ```
 *
 * `getToken` never opens the browser's prompt itself (the SDK would, from
 * whatever called it): it refuses with `NotAllowedError` unless the
 * permission is already granted — the prompt belongs to the rationale flow.
 * `currentToken` answers null unless the permission is granted AND the
 * worker already holds a push subscription, so a person who never turned
 * push on is never subscribed behind their back. While both hold, it calls
 * the SDK, which also refreshes a token older than a week (FCM's rotation
 * on the web).
 */
export function fcmTokenSeams(options: FcmTokenOptions): FcmTokenSeams {
  const appName = options.appName ?? "stapel-push";
  const load = options.sdk ?? loadFirebaseMessaging;
  let sdkPromise: Promise<FcmSdk> | null = null;
  let messagingPromise: Promise<{ sdk: FcmSdk; messaging: unknown }> | null = null;

  const sdk = (): Promise<FcmSdk> => {
    sdkPromise ??= load().catch((error: unknown) => {
      sdkPromise = null;
      throw error;
    });
    return sdkPromise;
  };

  const messaging = (): Promise<{ sdk: FcmSdk; messaging: unknown }> => {
    messagingPromise ??= sdk().then((loaded) => {
      const existing = loaded.getApps().find((app) => app.name === appName);
      const app = existing ?? loaded.initializeApp(options.firebaseConfig, appName);
      return { sdk: loaded, messaging: loaded.getMessaging(app) };
    });
    return messagingPromise;
  };

  // The SDK reuses whatever subscription the worker holds; one made with
  // another key (an earlier Web Push transport, another project) yields a
  // token FCM cannot deliver to, so it is dropped and made again.
  const dropForeignSubscription = async (registration: ServiceWorkerRegistration): Promise<void> => {
    const subscription = await registration.pushManager.getSubscription();
    const settings = subscription?.options as PushSubscriptionOptions | undefined;
    const held = settings?.applicationServerKey;
    if (subscription === null || held === null || held === undefined) return;
    const mine = urlBase64ToUint8Array(options.vapidKey);
    const theirs = new Uint8Array(held);
    if (theirs.length === mine.length && theirs.every((byte, i) => byte === mine[i])) return;
    await subscription.unsubscribe();
  };

  // One mint at a time: the device report, the switch and enablePush can
  // all ask on mount, and concurrent first calls would register twice.
  let minting: Promise<string> | null = null;
  const mint = (registration: ServiceWorkerRegistration): Promise<string> => {
    if (permission() !== "granted") return Promise.reject(notAllowed());
    minting ??= (async () => {
      // Before anything is dropped: the SDK subscribes, which needs an active worker.
      const active = await activeRegistration(registration);
      await dropForeignSubscription(active);
      const { sdk: loaded, messaging: instance } = await messaging();
      return loaded.getToken(instance, {
        vapidKey: options.vapidKey,
        serviceWorkerRegistration: active,
      });
    })().finally(() => {
      minting = null;
    });
    return minting;
  };

  return {
    getToken: async () => {
      // Refused here too, so that a missing permission is not waited on.
      if (permission() !== "granted") throw notAllowed();
      return mint(await activeRegistration(options.registration()));
    },
    currentToken: async () => {
      if (permission() !== "granted") return null;
      const registration = await options.registration();
      const subscription = await registration.pushManager.getSubscription();
      if (subscription === null) return null;
      return mint(registration);
    },
    toToken: (_subscription, registration) => mint(registration),
    deleteToken: async () => {
      const { sdk: loaded, messaging: instance } = await messaging();
      return loaded.deleteToken(instance);
    },
    supported: async () => {
      try {
        return await (await sdk()).isSupported();
      } catch {
        return false;
      }
    },
  };
}
