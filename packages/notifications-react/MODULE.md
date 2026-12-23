# @stapel/notifications-react — module guide

Headless React flow pair for **stapel-notifications**. This is the human companion to the
generated `llms.txt` (agent context) and `manifest.json` (machine catalog).

## Layers

- **api/** — `createNotificationsApi(client)`; types are aliases over the generated
  `components["schemas"]` from `@stapel/core` (never parallel hand-written
  bodies). Named typed operations arrive with gen-api v2 (`core-typed-ops`);
  hand-authored, un-generatable surface lives in `api/extensions.ts`.
- **model/** — `notificationsQueryKeys` (single key factory, `["notifications"]`
  namespace), `createNotificationsRuntime`, React context/hooks. Declare the
  persist/optimistic policy here as you add read hooks and mutations.
- **flows/** — `createFlowMachine`-based machines (primitive imported from
  `@stapel/core`), bound to the generated `NOTIFICATIONS_FLOWS` registry. Scaffold
  new machines from flows.json; keep them under `gen:flows:check`.
- **headless/** — render-prop components; `<NotificationsProvider>` wires the
  runtime into context. shadcn-copyable (frontend-standard §7).
- **i18n/** — `NOTIFICATIONS_I18N_KEYS` + en bundle; the generated backend error
  bundle is merged in so every `error.*` code has a fallback. Override any key
  via core's `loadLocale`, or statically by registering a host bundle AFTER
  the pair's (registration order = override priority, later wins per key —
  i18n-shipping.md §3). Layering inside one locale: generated en floor → pair
  polish/UI copy → pair locale bundle (`@stapel/notifications-react/i18n/ru`:
  generated from the backend's `translations/errors.ru.json` catalog +
  hand-written ru UI copy; it registers the en floor UNDER ru so a missing key
  degrades to English, never a raw key) → host bundle last. The ru subpath is
  opt-in and stays out of the main entry (size-limit budget + module-graph
  test in `test/i18nRu.test.ts`). The `es` subpath
  (`@stapel/notifications-react/i18n/es`) is the same contour and is complete
  over the pair's own keys as well as the generated backend errors, asserted
  key by key in `test/i18nEs.test.ts`.
- **analytics/** — `generated/events.json`, the typed-event registry projected
  from `defineEvent` call sites + flow funnels (`pnpm gen:events`). Read by the
  analytics lint and embedded into `manifest.json`; nothing to hand-edit.
- **demo/** — first-class demos (`defineDemo`, `@stapel/showcase`): `_harness.tsx`
  wires a mock runtime + i18n + query client; each `<Name>.demo.tsx` is compiled,
  product-linted, smoke-rendered, and projected to a Ladle story (`pnpm gen:demos`).
  The completeness gate requires ≥1 demo per exported headless component; the
  starter `Notifications.demo.tsx` covers `NotificationsProvider`. Demos never ship.

## Read state — one number, one cache entry, three writers

Against **stapel-notifications 0.18.0**: a feed row carries `read_at`
(`null` while unread), the page envelope carries `unread_count` counted over
the WHOLE feed, `POST feed/read/` takes `{ids}` **xor** `{all: true}` and
answers `{marked, unread_count}`, and the existing
`notifications:user:<id>` stream gained `notification.read`.

The badge rides the feed's own page envelope, so this pair never opens a second
read for it. `useUnreadCount()` subscribes to the SAME query key as
`useInfiniteNotificationFeed()` — a bell in the nav and an open feed page share
one cache entry and one request, which is what keeps the number and the rows
under it from disagreeing for a round trip after somebody clears something.

Three callers write read state into that entry, and all three go through the
transforms in `model/feedCache.ts` so the rows and the badge can never move
apart:

| Writer | Transform | Notes |
|---|---|---|
| `useMarkFeedRead()` (a row opened, or "mark all") | `markReadLocally` | Optimistic; the whole pre-write cache is kept and restored on failure. `onSettled` invalidates, so the server's `read_at`/`unread_count` replace the local approximation either way. |
| `notification.read` frame (`/live`) | `applyReadSignal` | Another screen of the same account cleared something. `unread_count` is taken from the frame verbatim — it counts the whole feed, this cache holds pages. |
| `notification.new` frame (`/live`) | `mergeArrivedItem` | Upsert by id; the badge goes up with the row unless the delivery arrived already read. |

`markReadLocally` subtracts what CHANGED, not what was asked for — the same
arithmetic the endpoint's idempotent `filter(read_at__isnull=True)` does — so a
repeat on an already-read row cannot drive the badge negative.

**A polling deployment needs no socket for any of this.** `feedCache.ts` lives
in `model/`, not in `/live`, so marking a row read never pulls
`@stapel/realtime` in. Another tab's mark-all reaches a socket-less client on
the documented 60-second feed poll — late, never wrong: the columns on the
server are the record and the frame was only ever a shortcut.

Skin: `<NotificationBell/>` (badge + accessible name carrying the count; nothing
drawn at zero **or** on a failed read), the unread dot and de-emphasised read
rows in `FeedItemRow`, and a `GatedButton` "Mark all as read" that is switched
OFF with a stated reason when nothing is unread — `POST feed/read/` on a read
feed is a legal, successful, pointless request, and a person who presses a live
button and sees nothing change learns nothing.

## Inbox and preferences (stapel-notifications 0.32)

The inbox is a second list, separate from the push feed: one row per
notification of an inbox-enabled type, whatever push did. Headless only; the
default skin does not draw it yet.

| Surface | What it does |
|---|---|
| `useInfiniteInbox(filters)` | `GET inbox/` with `category` / `scopeKey` / `unread`; key `inboxList(filters)`, polled like the feed when no socket is live. |
| `useInboxUnreadCount(scopeKey?)` | `GET inbox/unread-count/` — total plus per-category counts; key `inboxUnread(scopeKey)`. |
| `useMarkInboxRead()` | `POST inbox/read/` with `{ids}` or `{all, category?, scopeKey?}` (`InboxReadTarget`); stamps cached rows and writes the server's `unread_count` into unscoped lists and the unscoped badge, re-reads the scoped badges. |
| `useNotificationPreferences(scopeKey?)` / `useUpdateNotificationPreferences()` | `GET/PATCH preferences/` — category × channel switches and quiet hours; the PATCH answer replaces the cache. Refusals: `error.400.notification_category_mandatory`, `unknown_notification_category`, `unknown_category_channel`, `invalid_quiet_hours`, `invalid_timezone`. |
| `inbox.new` (`/live`) | `applyInboxArrival`: prepended to every cached list that admits it; every in-scope list's `unread_count` and the unscoped badge go up. |
| `inbox.read` (`/live`) | `applyInboxReadSignal`: named ids are stamped; `all` re-reads the lists, because the frame does not carry the category or scope the write was narrowed by. |
| `readPushData(data)` | The push `data` map (`docs/push.json`, `v: "1"`) typed: `inboxId`, `category`, `priority`, `badge`, `digest` for the quiet-hours summary. |

A reconnect of the `/live` socket re-reads the feed, the inbox lists and the
badges: the stream is ephemeral, so frames missed while it was down are gone.

## The device report (the canon for every client)

Every installation tells the server, whenever it comes up, what its push
token is, whether it may show notifications, and its time zone, language and
app version. The server uses it to skip `denied` devices, to prune devices
that stopped reporting (`last_seen`), and to read quiet hours in the zone of
the most recently seen device. `useDeviceReport` is that client:

| Trigger | Signal |
|---|---|
| sign-in | `accountKey` becomes an account (from null or another one) — sent even when fresh |
| start | first mount while signed in — sent once per page load even when fresh (the server's `last_seen` needs every start) |
| foreground | `visibilitychange` → visible, `pageshow` from the back/forward cache |
| permission change | the Permissions API's `change` on `notifications` (and every foreground) |
| subscribed | the `stapel:push-subscribed` window event `@stapel/pwa` dispatches after a grant and a subscription (`enablePush`, `offerPush`, `getPushToken`, the launch offer) — clears the account's opt-out, sent at once (`PUSH_SUBSCRIBED_EVENT`) |
| token rotation | a different token is a different report, sent at the next trigger |

- **Body** (`POST devices/`): `platform`, `token`, `device_id` (the
  installation id, `pushInstallationId()`, kept in an app-scope repository),
  `permission` (`granted` / `denied` / `unknown`), `timezone`
  (`Intl.DateTimeFormat().resolvedOptions().timeZone`; never `Etc/Unknown`
  or an empty name), `locale` (`navigator.language`, or the app's),
  `app_version` (the app's).
- **Denied** is reported WITHOUT a token, under the installation id.
- **A refused zone or locale** (400 `error.400.invalid_timezone` /
  `invalid_locale` — a zone newer than the server's tzdata) is dropped and
  the report is sent again at once without it; that value is remembered and
  not sent again for seven days (`DEVICE_REFUSED_FIELD_MS`) or until
  `appVersion` changes, whichever comes first — a server update may have
  learned the zone (the switch's registration drops it the same way).
- **Settled refusals** — not sent again until the report changes or goes
  stale, outcome `refused` with `settled: true`: a 400/413/422 on the
  tokenless report or naming `token` (a 0.34 server's `{"token": [...]}`), a
  403 (a guest session), a 404/405/410 (no device registry on this server).
- **Any other 4xx** on a token report is NOT an acknowledgement: retried
  once, after the first backoff step (`refused`, `settled: false`,
  `retryIn`; `retryIn: null` on that retry), then sent again at the next
  trigger — a hopeless refusal does not walk the whole backoff. A refused
  token never reads as a registered one.
- **Retry** on a transport failure, 408, 425, 429 or 5xx: after 10 s, 30 s,
  2 min, then at the next trigger. A new trigger replaces a pending retry; a
  retry is sent even when fresh.
- **Idempotent**: a foreground or permission report byte-identical to the
  last one the server acknowledged for this account, installation and
  session (`sessionKey`, default the `sid` of the auth seam's access token),
  less than an hour ago (`freshForMs`), is not sent. After the hour it is
  sent again — that refresh is what moves `last_seen`. An acknowledgement
  stamped in the future (the clock went back) is not fresh.
- **Nothing** is sent with no token and no refusal (push never enabled
  here), or after this account turned the switch off (`setPushOptedOut(true,
  account)`, per account: another account on this browser keeps reporting).
  `<DeviceRegistration>`'s `disable` sets it BEFORE asking the server to
  let go of the row, after letting the report in flight land, so no report
  can re-register the row between the removal and the opt-out; a failed
  removal restores the previous value (the row is still there, and the
  report keeps it truthful). `enable` and the subscribed event clear it.
- **Sign-out**: `await report.unregister()` BEFORE signing out (it needs the
  session). It stops the reports and waits for the one in flight (so it
  cannot land after the unregister and re-create the row), sends
  `POST devices/unregister/ {device_id}` (every row of the installation for
  the account: the token row, a rotated one, the tokenless one — no token
  needed, so a push service that is down does not matter), falls back to
  the deprecated `DELETE devices/{token}/` only on a 404/405 that is not the
  server's `device_not_found`, forgets the acknowledgement and, with
  `deleteToken`, deletes the token at the provider. It answers `removed` /
  `absent` / `failed` and never rejects. The reports stay stopped; a
  sign-out that is cancelled or fails calls `report.resume()`. Forgetting
  it is silent in production (this browser stops reporting for the account
  until the next page load), so in development the hook logs one
  `console.warn` the first time a trigger is answered `stopped` more than
  five seconds after `unregister()` while it is still mounted for the same
  account (the grace covers the sign-out request itself). The server also
  drops session-bound rows when the session ends.
- **Stable options**: the seams, `retryDelaysMs` and `storage` are read
  through a ref when the reporter is built for an account, so inline arrows
  and literals do not rebuild it (a rebuild would drop a pending retry).
- **Privacy**: the installation id is a stable identifier of this browser
  profile across accounts — that is its job (the server drops the previous
  account's rows of the installation on a new sign-in). It is never cleared
  by a sign-out. An app that must not link accounts on a shared browser
  passes its own `deviceId` (and clears it itself).
- **No storage** (a private window that refuses `localStorage`): the id
  lives for the page, so every load is a new installation; the tokenless
  rows that leaves behind go when the server prunes them.

The wiring, end to end (the same block is in `@stapel/pwa`'s MODULE.md):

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

**Security note.** Any script on the page can dispatch
`stapel:push-subscribed`. It grants nothing that script could not do
already: the hook ignores the event's `detail` (the token is read from
`currentToken`), so the event only makes this device send its own report
and clears this account's opt-out — what the public `setPushOptedOut(false,
account)` and `report()` do, under the session that script already rides.
`@stapel/pwa`'s MODULE.md covers the tap-route messages the same way.

The device fields are the generated ones (contract pin stapel-notifications
0.35.0); `DeviceReportRequest` only narrows `platform`. A 0.34 server
ignores the four state fields and answers the tokenless report with a 400 on
`token`, which is settled.

`<DeviceRegistration>` finds this device by `device_id` first (so a tokenless
`denied` row and a rotated token are still "this device"), then by token
fingerprint; a row that reported `denied` is off whatever `is_active` says;
reads `permission()` on mount (`denied` is its own state with the way back);
and tells the flow's endings apart by error name
(`NotAllowedError` → denied, `PushNeedsInstallError` → `needs_install`,
`AbortError` → nothing to say, `NotSupportedError` → unsupported) — the
names `@stapel/pwa`'s `getPushToken` throws.

## Push without a skin

`<DeviceRegistration>` is the render prop over `useDeviceRegistration`, and
`<QuietHoursPane>` draws `useQuietHours`; the antd panes hold no push logic of
their own.

- **Permission** (`usePushPermission`, also `bag.permission`): read from the
  browser, never on a prompt; re-read when the page becomes visible, on the
  Permissions API's `change` and after every ask, so a refusal lifted in the
  browser's settings shows without a reload. `request()` prompts only while
  the status is `prompt`; concurrent calls share one prompt.
- **Support**: the hooks check for the Notification API, a service worker and
  the Push API on `platform: "web"`. `<DeviceRegistration>` (and so the antd
  panes) defaults to `supported: true` and learns it from `getToken`'s
  `NotSupportedError`.
- **One request at a time**: `enable` and `disable` are ignored while either
  runs. `enable` always sends `device_id`, so a repeat refreshes the same row.
- **Not wrapped**: `quiet_hours_modes` (the per-type choice) has no hook of
  its own; read and write it with `useNotificationPreferences` /
  `useUpdateNotificationPreferences`.

## Preferences UI (`/default`)

- `<CategorySwitches channel="push">` — one switch per category that uses the
  channel, in the server's order; mandatory categories locked with the reason
  beside them; the position is the `PATCH preferences/` answer (no
  optimistic flip; a refusal leaves the switch and says why).
- `<QuietHoursPane>` — the one window: on/off, start, end (may cross
  midnight, said under the fields), and the zone. Unpinned (`timezone:
  null`) the server follows the latest device's zone; "Keep <zone>" pins this
  browser's. Save is gated (invalid, unchanged) with the reason shown; times
  must differ only while the window is on (a stored empty window can be
  switched off). A refetch reseeds an untouched draft; a save moves the
  window in every cached scope (it is per user).
- `<PushDeviceList>` / `<PushSettingsPane>` — each device with "Notifications
  blocked" for a `denied` report, "Last seen", and its app version. "Last
  seen" is the server's `last_seen` (the row's last write): it moves on every
  report from clients that run the device report, and only on registration
  for older clients.

## Extension seams (frontend-standard §7)

- Client is injected via `<NotificationsProvider>` / core's `StapelConfigProvider`
  (per-module override) — pairs never hard-import a client.
- Flow deps are injected through `create<X>Flow(deps)` factories.
- The headless layer is fully replaceable (copy-and-own).

## TODO after scaffold

1. `pnpm install && pnpm gen` — materialize the generated surfaces.
2. Alias the stapel-notifications schemas you use in `api/types.ts`.
3. Add read hooks + mutations in `model/` and a persist/optimistic policy.
4. Once stapel-notifications annotates `@flow_step`, scaffold flow machines from
   flows.json and put them under `gen:flows:check`.
5. Fill `MODULE.md`'s machine table and link the SA-doc flows.
