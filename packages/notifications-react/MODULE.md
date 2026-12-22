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
| start | first mount while signed in |
| foreground | `visibilitychange` → visible, `pageshow` from the back/forward cache |
| permission change | the Permissions API's `change` on `notifications` (and every foreground) |
| token rotation | a different token is a different report, sent at the next trigger |

- **Body** (`POST devices/`): `platform`, `token`, `device_id` (the
  installation id, `pushInstallationId()`, kept in an app-scope repository),
  `permission` (`granted` / `denied` / `unknown`), `timezone`
  (`Intl.DateTimeFormat().resolvedOptions().timeZone`), `locale`
  (`navigator.language`, or the app's), `app_version` (the app's).
- **Denied** is reported WITHOUT a token, under the installation id. A
  0.34 server answers that with 400 `{"token": [...]}`; the report treats a
  4xx on its body (400, 404, 409, 410, 413, 422) as settled for that exact
  report — no retry, nothing on screen — and sends it again only when it
  changes or goes stale.
- **Retry** on a transport failure, 408, 425, 429 or 5xx: after 10 s, 30 s,
  2 min, then at the next trigger. A new trigger replaces a pending retry.
- **Idempotent**: a report byte-identical to the last one the server
  acknowledged for this account, less than an hour ago (`freshForMs`), is
  not sent. After the hour it is sent again — that refresh is what moves
  `last_seen`.
- **Nothing** is sent with no token and no refusal (push never enabled
  here), or after the person turned the switch off (`setPushOptedOut`, which
  `<DeviceRegistration>`'s `disable` sets and `enable` clears).
- **Sign-out**: `await report.unregister()` BEFORE signing out (it needs the
  session); the server also drops session-bound rows when the session ends.

Until the contract pin moves to stapel-notifications 0.35, the new fields are
typed in `api/types.ts` (`DeviceStateFields`, `DeviceReportRequest`); a 0.34
server ignores them.

`<DeviceRegistration>` finds this device by `device_id` first (so a tokenless
`denied` row and a rotated token are still "this device"), then by token
fingerprint; reads `permission()` on mount (`denied` is its own state with
the way back); and tells the flow's endings apart by error name
(`NotAllowedError` → denied, `PushNeedsInstallError` → `needs_install`,
`AbortError` → nothing to say, `NotSupportedError` → unsupported) — the
names `@stapel/pwa`'s `getPushToken` throws.

## Preferences UI (`/default`)

- `<CategorySwitches channel="push">` — one switch per category that uses the
  channel, in the server's order; mandatory categories locked with the reason
  beside them; the position is the `PATCH preferences/` answer (no
  optimistic flip; a refusal leaves the switch and says why).
- `<QuietHoursPane>` — the one window: on/off, start, end (may cross
  midnight, said under the fields), and the zone. Unpinned (`timezone:
  null`) the server follows the latest device's zone; "Keep <zone>" pins this
  browser's. Save is gated (invalid, unchanged) with the reason shown.
- `<PushDeviceList>` / `<PushSettingsPane>` — each device with "Notifications
  blocked" for a `denied` report, "Last seen", and its app version.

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
