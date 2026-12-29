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
  `installPushHandlers` plus any `importScripts` the app names (an offline
  cache; never Firebase's messaging worker, see FCM below); `serviceWorker:
  false` emits none.
  `enabled: false` turns the plugin into a no-op.
- **sw/** (`@stapel/pwa/sw`) — `installPushHandlers(self, options)` for an
  app that writes its own worker: `push` → `showNotification` (reads
  stapel-notifications' `{title, body, data}` and FCM's web payload
  `{notification: {title, body, icon, image}, data, fcmOptions: {link}}`;
  `data.group` → tag, `data.badge` → app badge) and a `{type: "stapel.push"}`
  message to every open app window; `notificationclick` → the tap target is
  `data.url`, else `fcmOptions.link`, else `notification.click_action`, else
  `defaultUrl`; a relative one resolves against the worker's scope (an app
  under a sub-path); only a same-origin URL inside the worker's scope is
  used, anything else falls back to the default. A tap spends the click's
  ONE window interaction exactly once (see "The notification tap" below).
  `foreground: "in-app"` skips the system notification while an app window
  is focused (never where iOS home-screen apps are served: iOS revokes a
  subscription whose pushes are not shown).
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
  `<DeviceRegistration>` and `useDeviceReport`, `setAppBadge`. Subscribing
  needs an active service worker (see "Waiting for the service worker").
- **fcm/** (`@stapel/pwa/fcm`) — `fcmTokenSeams({ firebaseConfig, vapidKey,
  registration })` → `{ getToken, currentToken, toToken, deleteToken,
  supported }`: the FCM registration token minted against the app's own
  worker. `firebase` 13.x is an optional peer (built and tested against
  13.5.1; no other major is tested), loaded by dynamic `import()` on first
  use. `getToken` refuses with `NotAllowedError` unless
  the permission is already granted (the SDK would otherwise prompt from
  wherever it was called); `currentToken` is null unless the permission is
  granted and the worker already holds a subscription. One mint at a time:
  concurrent asks (the report, the switch, `enablePush` on mount) share it.
  A subscription made with another key (an earlier Web Push transport) is
  dropped and made again first — the SDK would reuse it, and FCM cannot
  deliver to a token minted on it.
- **flow.ts** — `pushStep()` (`install` | `ask` | `denied` | `granted` |
  `unsupported`, never prompts) and `pushFlowError(ending)`, the named
  rejection `getPushToken` throws.
- **foreground.ts** — `onForegroundPush(listener)`: the pushes the worker
  forwards to an open page. `onPushOpen(route?, { scope? })`: the page's half
  of a tap — `route(path, url)` (the app's router) gets the path and returns
  false for a path it cannot route; without a router, or on false or a
  throw, the page navigates to the URL. Every tap is answered, and the
  listener asks the worker for a tap it missed on start and on
  `controllerchange`.
- **subscribed.ts** — `PUSH_SUBSCRIBED_EVENT` (`"stapel:push-subscribed"`, a
  window `CustomEvent` with `{token}`), dispatched by `enablePush` (and so by
  `offerPush`, `getPushToken`, the launch offer) once the permission is
  granted and the subscription exists; `onPushSubscribed(listener)`.
  notifications-react's `useDeviceReport` listens for it by name and reports
  the token at once (clearing that account's opt-out): neither package
  imports the other.
- **react/** — `<PwaProvider enabled onPushOpen>` (always installs the
  tap-route listener while enabled; `onPushOpen` is the app's router,
  `path => navigate(path)` — without it a tap still lands, by a full
  navigation) and
  `usePwa()` →
  `{ install, registration, requestInstall, enablePush, getPushToken,
  offerPush }`, and `useOfferPushOnLaunch`. `enablePush` is the "push after
  install" flow below; every result is data, including `subscribe_failed`.
  `registration` is null until the worker is active.
  `getPushToken` is the same flow as a token source (`<DeviceRegistration
  getToken>`), `offerPush` the same flow under the opportunistic
  `pwa.push.offer` scenario (cooldown after "Not now", "Don't ask again"
  kept).

## The push flow (the canon)

| Where | What happens |
|---|---|
| Desktop browser | after the first meaningful action (not at launch): `offerPush` → our rationale → the browser's prompt from its button → subscribe → register |
| iOS / iPadOS Safari in a tab | `enablePush` shows the Share → Add to Home Screen instructions and stops: `needs_install` (`PushNeedsInstallError` from `getPushToken`). No web push exists in a Safari tab, so nothing is asked |
| The installed app launched from the home screen | `useOfferPushOnLaunch({ when: signedIn, … })` on its first launch: our rationale, and its tap opens the browser's prompt (iOS requires the prompt to come from a tap inside the installed app) |
| Android browser tab with an install prompt | `enablePush` offers installing first (`installFirst`, default on Android only); installed → `installed` (the app's first launch asks); declined or dismissed → the push ask follows. `installFirst: false` where the app offers its native build instead (two installs would get every push twice) |
| Refused | `pushStep() === "denied"`: the settings screen says where to turn it back on; the device report sends `permission: "denied"` without a token. No repeated browser prompts |

With a `PermissionsHost` mounted there is no OS prompt without our rationale
first (unless a scenario says `explain: false`): every path above goes through
the permissions layer, whose "Not now" and "Don't ask again" are kept per
scenario. Without a host an essential ask goes straight to the browser.

## Waiting for the service worker

On a first visit `register()` answers while the worker is installing,
and `pushManager.subscribe` refuses a registration with no active worker. So:

- `usePwa().registration` is null until its worker is active. A worker update
  in an open tab keeps it: the old worker stays active while the new one
  installs.
- `enablePush`, `subscribePush`, `pushTokenSeams().getToken` and the FCM
  `getToken` / `toToken` wait for the active worker, about 10 s at most (the
  seams' `registration()` is inside the limit, so
  `navigator.serviceWorker.ready` is safe to pass).
- The refusal is an `Error` named `ServiceWorkerNotActiveError` (a failed
  `register()`, a discarded worker, or the limit), with the cause of a failed
  `register()` in `error.cause`. `enablePush` answers it as
  `{ type: "subscribe_failed", error }`. The next press tries again, and calls
  `register()` again if it failed. A push service's refusal keeps its own name.
- Reads that never subscribe (`currentPushSubscription`, `currentToken` with no
  subscription held) do not wait.

The permission prompt is asked inside the press: from our sheet's button, or,
where an essential ask has no sheet (no `PermissionsHost`, or `explain:
false`), by `enablePush` before it awaits anything. Two waits can still come
first: an Android install offer, and the stored prompt state while it has not
loaded yet. Presses made while that prompt is open share its answer.

## The notification tap

A browser lets one `notificationclick` spend ONE window interaction:
Chromium's `WindowClient.focus()` and `clients.openWindow()` draw from the
same allowance (an `openWindow` after a successful `focus` is refused, "Not
allowed to open a window"), and Firefox allows it only about a second after
the click. So nothing here ever opens a window after focusing one, and
nothing waits on a timer that would need the allowance again.

The worker, on a tap (the target resolved as above):

1. A window already on the target URL → `focus()` it. Done.
2. Else a window this worker controls (the focused one first) → `focus()` it
   (the one allowance), keep the route as pending for that window's id, and
   post it `{type: "stapel.push.open", url, tap}`.
3. Else (no controlled window: none open, or only a hard-reloaded one) →
   `openWindow(url)` (the one allowance).

The page (`onPushOpen`, installed by `<PwaProvider enabled>` whether or not
the app passes a router):

1. On a `stapel.push.open` whose URL is same-origin and inside the scope (any
   other is ignored): the app's router gets the path; without a router, or
   when it answers false or throws, `location.assign(url)` — a full
   navigation, the fallback only. A tap id already handled is not routed
   again.
2. It answers `{type: "stapel.push.opened", tap}` (before navigating), and the
   worker forgets that pending route.
3. When it starts, and on every `controllerchange`, it posts
   `{type: "stapel.push.ready"}`; the worker replies with the pending route
   kept for that window's id — else, when the window changed its id across
   a navigation, the newest pending route, unless the window that route was
   meant for still exists — once, and forgets it.

Pending routes live 30 s, at most 8 are kept, and they are kept in Cache
Storage (cache `stapel-push`, one entry under the worker's scope), so a
worker stopped between the tap and the page's ready loses nothing; without
Cache Storage they live in the worker's memory. An app whose worker deletes
every cache it does not know on `activate` deletes this one too (a route
pending across a worker update is then lost; the tapped window stays
focused on its page).

Without `onPushOpen` every tap on an open window is a full page load of the
link: the app's in-memory state (a half-typed message) is gone. Pass the
router, `onPushOpen={(path) => navigate(path)}`, and the SPA keeps it.

## FCM (the delivery path of stapel-notifications)

What the app supplies:

- the Firebase **web config object** (Project settings → Your apps → Web
  app) and the **Web Push certificate public key** (Cloud Messaging → Web
  configuration) — both public, e.g. `VITE_FIREBASE_*` env;
- the **service worker** `stapelPwa()` emits (`/sw.js`, or under Vite's
  `base`) and `<PwaProvider enabled>` registers. No
  `firebase-messaging-sw.js` and no `importScripts` of Firebase: the worker
  reads FCM's payload itself, and Firebase's worker script would show every
  push a second time;
- its **version string** for the device report (`app_version`).

The whole wiring, copied as is (the same block is in notifications-react's
MODULE.md):

```tsx
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { PwaProvider, usePwa } from "@stapel/pwa";
import { fcmTokenSeams } from "@stapel/pwa/fcm";
import { useAuthSession, useAuthSessionState } from "@stapel/auth-react";
import { useDeviceReport } from "@stapel/notifications-react";
import { PushSettingsPane } from "@stapel/notifications-react/default";

const WEB_PUSH_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY;
const APP_VERSION = import.meta.env.VITE_APP_VERSION;

const fcm = fcmTokenSeams({
  firebaseConfig: {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    messagingSenderId: import.meta.env.VITE_FIREBASE_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  },
  vapidKey: WEB_PUSH_KEY,
  registration: () => navigator.serviceWorker.ready,
});

// Inside <PermissionsProvider> (with a <PermissionsHost />) and the auth provider.
// A tap on a notification routes the open app with `navigate`; without
// onPushOpen it would still land, as a full page load of the link.
export function PushRuntime(props: { children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <PwaProvider enabled onPushOpen={(path) => navigate(path)}>
      {props.children}
    </PwaProvider>
  );
}

// Mounted once in the signed-in shell: reports on sign-in, start, every return
// to the foreground, a permission change, and at once after any grant
// (enablePush, offerPush, the launch offer dispatch `stapel:push-subscribed`).
export function useSignOutWithPush(): () => Promise<void> {
  const { user } = useAuthSessionState();
  const session = useAuthSession();
  const report = useDeviceReport({
    accountKey: user?.id ?? null,
    currentToken: fcm.currentToken,
    deleteToken: fcm.deleteToken,
    appVersion: APP_VERSION,
  });
  return async () => {
    await report.unregister();
    try {
      await session.logout();
    } catch (error) {
      report.resume();
      throw error;
    }
  };
}

export function NotificationSettings() {
  const pwa = usePwa();
  const { user } = useAuthSessionState();
  return (
    <PushSettingsPane
      accountKey={user?.id ?? null}
      getToken={() => pwa.getPushToken({ vapidPublicKey: WEB_PUSH_KEY, toToken: fcm.toToken })}
      currentToken={fcm.currentToken}
      appVersion={APP_VERSION}
    />
  );
}
```

`deleteToken` at sign-out follows the server's sequence (unregister, then
delete the token at the provider) and drops the browser's subscription, so
the next account on this browser starts with push off until it turns it on;
leave it out to keep the subscription for the next account. The switch never
deletes the token: its "off" is one account's, and the token is the
browser's.

Firebase 13 marks `getToken` deprecated in favour of `register` +
`onRegistered` (a Firebase installation id instead of a registration token).
stapel-notifications sends to registration tokens, so this entry stays on
`getToken`; the SDK is a seam (`sdk`), so moving to installation ids is a
change inside `fcm/` once the server accepts them.

## Security notes

- **Script on the page can forge both page-side signals.** Any script running
  in the app's origin can `window.dispatchEvent(new CustomEvent(
  "stapel:push-subscribed", …))` and can dispatch a synthetic `message`
  event carrying `{type: "stapel.push.open", url}` on
  `navigator.serviceWorker`. Neither grants anything that script could not
  do directly: the first makes `useDeviceReport` send this device's own
  report (it reads the token from `currentToken`, never from the event's
  `detail`) and clear this account's opt-out — the same as calling
  `setPushOptedOut(false, account)` and `report()`, both public, under the
  session the script already rides; the second makes the page route or
  `location.assign` to a same-origin URL inside the scope (anything else is
  ignored) — the same as calling the router or `location.assign` itself. The
  `stapel.push.opened` / `stapel.push.ready` messages a page posts to the
  worker only clear or read the pending tap route, a same-origin URL inside
  the scope. A script in the origin is already game over; these signals do
  not widen it, and a cross-origin frame cannot post to this origin's
  worker or dispatch on this window.
- **Push payloads are untrusted.** The tap target is used only when it is
  same-origin and inside the worker's scope, in the worker and again on the
  page; a cross-site link in a payload falls back to `defaultUrl`.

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

## Capability survey

| Capability | State here |
|---|---|
| Manifest, icons, theme colour, iOS meta | built (`defineWebAppManifest`, head tags) |
| Install prompt (Chromium) / iOS instructions | built (`pwa.install` kind) |
| Service worker registration | built (`PwaProvider`) |
| Push handler, notification click routing | built (`installPushHandlers`) |
| Push subscription | built (`subscribePush`, `pushTokenSeams`); FCM tokens via `@stapel/pwa/fcm` |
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
against a fake service-worker scope: FCM payload, link routing against the
scope, forwarding, `in-app`, and the tap against a scope that MODELS the
window allowance — one `focus`/`openWindow` per click, a second use
rejects — wired to the real page listener: no path spends it twice, a page
without a router or whose router refuses navigates, uncontrolled-only opens
a window, a mid-navigation window gets the route through the ready
handshake once, pending routes expire, are bounded and survive a worker
restart through the cache, cross-origin and out-of-scope links are never
used), the plugin, the
install kind on both paths, the push flow per platform (desktop, iOS tab,
installed iOS app, Android install-first), the offer's persistence and its
once-per-mount latch under StrictMode, the subscribed event, the tap-route
listener, the FCM seams over a stand-in SDK (single-flight mint, the
foreign-key subscription), and the wait for an active worker over a stand-in
registration (first visit, limit, discarded worker, update, unmount). Not covered anywhere: the real Firebase SDK, real
FCM delivery, and a real browser's window-interaction rules after a tap
(the allowance model above is what the browsers document, not a run of
them), message delivery to a navigating window, and Cache Storage in a
stopped-and-restarted worker. A headless Chromium run covers the manifest as the
browser parses it, the worker registering, the install rationale →
`prompt()`, the notification rationale → `requestPermission`, and a pushed
message reaching the shipped `sw.js`. iOS Safari (instructions sheet as a
real device sees it, push in the home-screen app) is not testable headless.
