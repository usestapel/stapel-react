# @stapel/pwa

## 0.2.1

### Patch Changes

- 66d199c: `usePwa().registration` is null until the service worker is active.

  What you notice:

  - On a first visit `registration` appears once the worker is active, not as
    soon as `register()` answers. A worker update in an open tab does not clear it.
  - Subscribing waits for an active worker for about 10 s at most. This covers
    `enablePush`, `subscribePush`, `pushTokenSeams().getToken` and the FCM
    `getToken` / `toToken`, including the time the seams' `registration()` takes.
  - When no worker gets active, the error is named `ServiceWorkerNotActiveError`.
    `enablePush` answers it as `{ type: "subscribe_failed", error }`, and
    `getPushToken` rejects with it.
  - A seam whose `registration()` answers no registration (for example
    `usePwa().registration` while it is null) gets the same error at once.

  Fixed:

  - The first press on a first visit ended in `subscribe_failed` ("no active
    Service Worker").
  - A press hung for ever when no worker got active or when `register()` failed.
    A failed `register()` is tried again on the next press.
  - After the service worker was unregistered in an open tab, every press failed
    until a reload. The next press registers it again.
  - An essential ask with no sheet (no `PermissionsHost`, or `explain: false`)
    reached `Notification.requestPermission()` after several awaits, outside the
    press that Safari requires. `enablePush` asks inside the press, unless an
    Android install offer comes first or the stored prompt state has not loaded.

  Known limits:

  - Checked in Chromium with a real service worker; the unit tests use a
    stand-in. Not checked in Safari, in Firefox or on a slow phone.
  - `currentToken` waits on your `registration()` itself, so with
    `navigator.serviceWorker.ready` it stays pending while no worker is active.
  - The seams' `getToken` does not open the permission prompt inside the press for
    you: ask for the permission first.
  - An opportunistic ask with `explain: false` still goes through the permissions
    layer, which awaits before it asks.
  - The direct ask does not wait behind another prompt and is not counted in the
    prompt history.
  - A stand-in registration in your own tests needs an `active` property.

## 0.2.0

### Minor Changes

- 1f0c903: FCM web push as a supported path, and the push flow per platform. New entry `@stapel/pwa/fcm`: `fcmTokenSeams({ firebaseConfig, vapidKey, registration, appName?, sdk? })` → `{ getToken, currentToken, toToken, deleteToken, supported }`, the FCM registration token minted against the app's own service worker; `firebase` 13.x is an optional peer (built and tested against 13.5.1) loaded by dynamic `import()` on first use; `getToken` refuses with `NotAllowedError` unless the permission is already granted, `currentToken` is null unless it is granted and the worker holds a subscription; concurrent asks share one mint, and a subscription made with another key is dropped and made again before minting. The service-worker handlers read FCM's web payload themselves (`notification.icon`/`image`; the tap target is `data.url`, then `fcmOptions.link`, then `notification.click_action`, resolved against the worker's scope, used only when same-origin and inside that scope); a tap spends the click's one window interaction exactly once — it focuses the window already on the URL, else focuses a controlled app window and posts it the route (`{ type: "stapel.push.open", url, tap }`), else (nothing controlled) opens a window; it never opens a window after focusing one. The page half, the new `onPushOpen(route?, { scope? })`, is installed by `<PwaProvider enabled>` whether or not the app passes `onPushOpen`: the app's router, else (no router, `false`, a throw) a same-origin `location.assign`, then an answer to the worker; a window that could not hear the route (mid-navigation, not yet mounted) asks for it with `stapel.push.ready` on start and on `controllerchange`, and the worker keeps it for 30 s per window in Cache Storage (`PushHandlerScope.caches`, so it survives the worker being stopped). Every push is forwarded to open windows (`onForegroundPush`, `FOREGROUND_PUSH_MESSAGE`), and `foreground: "in-app"` skips the system notification while a window is focused — no `firebase-messaging-sw.js` is needed, and importing it would show pushes twice. `enablePush` offers installing first on Android when an install prompt is held (`installFirst`, ends `installed` when accepted) and, once subscribed, dispatches the `stapel:push-subscribed` window event (`PUSH_SUBSCRIBED_EVENT`, `onPushSubscribed`) that notifications-react's `useDeviceReport` reports on at once; `usePwa()` gains `getPushToken` (the flow as a token source, rejecting with `pushFlowError`'s names) and `offerPush` (the opportunistic `pwa.push.offer` scenario); new `useOfferPushOnLaunch` for the installed app's first launch (once per mount, StrictMode included), `pushStep()`, `pushFlowError`, `isAndroid`. Size budgets: index 4.4 KB (4.32 KB measured), sw 1.5 KB (1.42 KB), fcm 1.2 KB (1.06 KB).

## 0.1.1

### Patch Changes

- af6a821: First release through the trusted publisher; no code change.

## 0.1.0

### Minor Changes

- New package: the installable web app, off by default — typed manifest builder and head tags, a Vite plugin emitting the manifest and a push service worker, the install flow as the `pwa.install` permission kind (Chromium's install dialog, iOS Safari's instructions), push after install with subscription seams for notifications-react's device registration, the app badge, shortcuts and share target.
