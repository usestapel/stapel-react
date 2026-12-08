# @stapel/pwa — module guide

The installable web app, opt-in. Off by default at both ends: the Vite plugin
emits nothing unless it is added, and `<PwaProvider>` registers nothing,
captures nothing and answers every action with "off" unless `enabled`.

## Layers

- **manifest.ts** — `defineWebAppManifest(input)` → a typed
  `WebAppManifest` (defaults: `id`, `start_url` and `scope` `/`, `display`
  `standalone`). It throws on what no browser would install
  (`manifestProblems`): no name, no 192 px or no 512 px icon, a `display` that
  is not app-like, `start_url` outside `scope`, a share target taking files
  without `POST multipart/form-data`, a protocol handler that is neither
  `web+…` nor a safelisted scheme. `manifestHeadTags` derives the head: the
  manifest link, `theme-color`, the iOS `apple-mobile-web-app-*` meta and the
  touch icon nearest 180 px.
- **vite/** (`@stapel/pwa/vite`) — `stapelPwa({ manifest, serviceWorker })`:
  emits `manifest.webmanifest` and `sw.js`, injects the head tags under
  Vite's `base`, serves both from the dev server. `sw.js` is the source of
  `installPushHandlers` plus any `importScripts` the app names (an FCM
  messaging script, an offline cache); `serviceWorker: false` emits none.
  `enabled: false` turns the plugin into a no-op.
- **sw/** (`@stapel/pwa/sw`) — `installPushHandlers(self, options)` for an
  app that writes its own worker: `push` → `showNotification` (reads
  stapel-notifications' `{title, body, data}` and FCM's
  `{notification, data}`; `data.group` → tag, `data.badge` → app badge),
  `notificationclick` → focus the window already on that URL, else open it —
  same-origin URLs only.
- **install.ts** — install as a permissions-layer kind, `pwa.install`.
  `captureInstallPrompt` stashes Chromium's `beforeinstallprompt` (and
  suppresses the mini-infobar); `installPath()` is `installed` (standalone),
  `prompt` (an event is stashed), `ios` (iOS Safari: no install API) or
  `unsupported`. `pwaInstallHandler()` makes the browser's `prompt()` the
  kind's `request`, so it runs inside the rationale's main button;
  `pwaInstallScenario()` picks the instruction copy on iOS.
- **push.ts** — `subscribePush(registration, vapidKey)`,
  `currentPushSubscription`, `pushTokenSeams({ registration, vapidPublicKey,
  toToken })` → `{ getToken, currentToken }` for notifications-react's
  `<DeviceRegistration>`, `setAppBadge`.
- **react/** — `<PwaProvider enabled>` and `usePwa()` →
  `{ install, registration, requestInstall, enablePush }`. `enablePush` is
  the "push after install" flow: on iOS Safari it runs the install scenario
  and stops (`needs_install` — web push there needs the home-screen app);
  elsewhere notifications (rationale → browser prompt) → subscribe → the app's
  `register(token)`. Every result is data, including `subscribe_failed`.

## Opting in

```ts
// vite.config.ts
import { defineWebAppManifest } from "@stapel/pwa";
import { stapelPwa } from "@stapel/pwa/vite";

export default {
  plugins: [stapelPwa({ manifest: defineWebAppManifest({ name: "Example", icons: [] }) })],
};
```

Then `<PwaProvider enabled>` inside `<PermissionsProvider>`, beside a
`<PermissionsHost />`. (`icons` above must hold a 192 px and a 512 px entry, or
the builder throws.)

## Backend gap: web push delivery

stapel-notifications registers devices (`POST
/notifications/api/v1/devices/ {token, platform: "web"}`) but delivers through
FCM only; it has no VAPID / Web Push (RFC 8030/8291) sender. So today:

- **With FCM:** the app passes `importScripts: ["/firebase-messaging-sw.js"]`
  to the plugin and `toToken` (the FCM registration token) to `enablePush` /
  `pushTokenSeams`; the backend's existing sender works, and the worker's push
  handler reads FCM's shape.
- **Without FCM:** the default token is the `PushSubscription` JSON. The
  backend would need a web-push sender (VAPID keys in settings, `pywebpush` or
  equivalent, the subscription JSON as the device token). Until then a
  subscription is stored but never pushed to.

## Capability survey

| Capability | State here |
|---|---|
| Manifest, icons, theme colour, iOS meta | built (`defineWebAppManifest`, head tags) |
| Install prompt (Chromium) / iOS instructions | built (`pwa.install` kind) |
| Service worker registration | built (`PwaProvider`) |
| Push handler, notification click routing | built (`installPushHandlers`) |
| Push subscription | built (`subscribePush`, `pushTokenSeams`) — delivery: see the gap above |
| App badge (Badging API) | built (`setAppBadge`, `data.badge` in pushes) |
| Shortcuts (long-press / right-click menu) | built (manifest `shortcuts`) |
| Share target (receive shares) | built (manifest `share_target`, checked); the app routes the `action` URL |
| Protocol handlers, file handlers | typed in the manifest (`protocol_handlers`, `file_handlers`, Chromium desktop only); the app handles the launch |
| Offline caching / precache | not built — an app adds its own (Workbox) via `importScripts`; a cache strategy is app-specific and a wrong one serves stale code |
| Background sync, periodic background sync | not built — Chromium only, periodic needs an installed app with engagement |
| Window controls overlay | not built — desktop Chromium only, needs layout work per app |
| Screen wake lock | not built — a one-liner (`navigator.wakeLock.request("screen")`) better owned by the feature (video, recipes) |
| Web Share (sending) | not built here — belongs to the sharing UI that calls it |
| Launch handler, `display_override`, tabbed mode | not built — Chromium only, niche |
| Contact picker, Web NFC, Bluetooth, USB | out of scope — device APIs, Android Chromium only |

## What can and cannot be tested

Unit tests (jsdom) cover the builder, the emitted worker (its source text run
against a fake service-worker scope), the plugin, the install kind on both
paths and the push flow. A headless Chromium run covers the manifest as the
browser parses it, the worker registering, the install rationale →
`prompt()`, the notification rationale → `requestPermission`, and a pushed
message reaching the shipped `sw.js`. iOS Safari (instructions sheet as a
real device sees it, push in the home-screen app) is not testable headless.
