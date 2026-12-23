# @stapel/notifications-react

## 0.17.0

### Minor Changes

- a5ae1e4: Push settings without antd: `useDeviceRegistration` (state, `gate`, enable/disable this device, the device list), `usePushPermission` (status with `denied`, `unsupported` and `needs_install` told apart, and `request()`) and `useQuietHours` (the window as a draft with `saveGate` and `save`) are exported from the main entry. `<DeviceRegistration>` and the antd panes are built on them; their props are unchanged. The `DeviceRegistration` bag gains `gate`, `permission` and `enabling`. Turning push on always sends `device_id`, a second press while it runs is ignored, and a permission unblocked in the browser's settings shows without a reload.
- 853f9ff: The feed row link (`feedItemLink`, also what `onSelect` receives) and `readPushData().url` are the value `safeHref` from `@stapel/core/url` returns. Links with other schemes are shown as text. Upgrade: a push `url` with an application scheme is not passed on; only web addresses, `mailto:`, `tel:` and paths are. Requires `@stapel/core` 0.39.0 or newer.

## 0.16.0

### Minor Changes

- c8547ec: Pinned contract follows stapel-notifications 0.37.0 (was 0.35.0): contract pin and generated client updated.

  - The published backend contract range is now `>=0.37 <0.38`.
  - New error code `error.400.invalid_quiet_hours_mode` (en/ru/es strings included).
  - The generated types gain `FeedItemResponse.delivery_state`, the quiet-hours mode shapes and four required `NotificationCapabilities` fields (`feed_undelivered`, `push_cancel`, `quiet_hours_choice`, `quiet_hours_release`), so a hand-written capabilities mock must add them. The pair adds no hook or UI for them.

## 0.15.0

### Minor Changes

- ad5710e: The device report and the preferences UI. `useDeviceReport({ accountKey, currentToken, deleteToken?, permission?, platform?, appVersion?, locale?, sessionKey?, deviceId?, freshForMs?, retryDelaysMs?, storage?, onOutcome? })` → `{ report, unregister, resume }` reports `POST devices/` with `device_id`, `permission`, `timezone`, `locale` and `app_version` on sign-in, on start (once per page load even when fresh), on every return to the foreground, every permission change, and at once on the `stapel:push-subscribed` window event `@stapel/pwa` dispatches after a grant (`PUSH_SUBSCRIBED_EVENT`). Retries transport/5xx/429 failures after 10 s, 30 s and 2 min, then at the next trigger; skips a foreground/permission report identical to the one acknowledged for this account, installation and session (default the access token's `sid`) for an hour, never on a future-stamped acknowledgement. A refused `timezone`/`locale` (400 `invalid_timezone`/`invalid_locale`) is dropped, the report resent at once and the value not sent again for seven days (`DEVICE_REFUSED_FIELD_MS`) or until `appVersion` changes; placeholder zones (`Etc/Unknown`) are never sent. Only refusals no retry can fix are settled (a 400 on the tokenless report or on `token`, a 403 guest session, a 404/405/410); any other 4xx is retried once and then sent at the next trigger (`refused` outcomes carry `code`, `settled`, `retryIn`). `unregister()` waits for the report in flight, then `POST devices/unregister/ {device_id}` (the deprecated `DELETE devices/{token}/` only for a server without it), forgets the acknowledgement, calls `deleteToken` when given, answers `removed`/`absent`/`failed`, and leaves the reports stopped until `resume()` or a new account (in development, a trigger still answered `stopped` more than five seconds later, for the same account, logs one warning about the missing `resume()`). The engine is `createDeviceReporter` (`drain`, `resume`, `settled`, `installationId`); also `deviceReportBody`, `pushInstallationId`, `pushOptedOut(account)`/`setPushOptedOut(value, account)` (per account), `browserTimezone`, `usableTimezone`, `browserLocale`, `browserNotificationPermission`, `api.reportDevice`, `api.unregisterInstallation`, and the types `PushPermission` (the generated `PermissionEnum`) and `DeviceReportRequest` (the generated `DeviceTokenRequest`, `platform` narrowed); the contract pin moves to stapel-notifications 0.35.0, so `DeviceListItem` and `DeviceTokenRequest` carry `permission`, `timezone`, `locale` and `app_version` and `DeviceTokenRequest.token` is optional and nullable. The installation id is a stable per-browser identifier across accounts and is not cleared at sign-out (pass your own `deviceId` to control it). `<DeviceRegistration>` (and the push skins) take `deviceId`, `appVersion`, `permission`, `accountKey`: this device is found by installation id first, a row that reported `denied` is off, a browser that refused shows `denied` on mount, `enable` sends the device state (dropping a refused zone) and clears the account's opt-out, `disable` sets it before the removal (after the report in flight lands) and restores it if the removal fails. **Widened unions:** `PushState` and `PushBlockedReason` gain `needs_install` (iOS Safari in a tab, drawn with the Add to Home Screen instructions) — an exhaustive `switch` over either needs the new arm. A closed rationale (`AbortError`) is not an error. New default components `QuietHoursPane` (reseeds an untouched draft on refetch, saves a disabled window with equal times, moves every cached scope) and `CategorySwitches` (a spinner per pressed row); `PushDeviceList` shows a denied device and the app version, and its date label changes from "Last registered" to **"Last seen"** (it moves on every report from clients that run the device report, only on registration for older ones); quiet-hours draft helpers `isClockTime`, `crossesMidnight`, `quietHoursValid`, `sameQuietHours`, `quietHoursPatch`; `notificationsQueryKeys.preferencesAll()`. Copy in en/ru/es. The `@stapel/core` peer floor rises to 0.34.0 (`getAuthSeam`, read for the session marker).

## 0.14.0

### Minor Changes

- 7453167: Follow stapel-notifications 0.32.1: the inbox (`useInfiniteInbox`, `useInboxUnreadCount`, `useMarkInboxRead`), preferences with quiet hours (`useNotificationPreferences`, `useUpdateNotificationPreferences`), the `inbox.new` / `inbox.read` signals in `/live` (`onInboxItem`), and `readPushData` for the push `data` contract v1. Error bundles gain the five preference/inbox codes and `error.403.delegation_scope`.

## 0.13.2

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.13.1

### Patch Changes

- 90f23b5: Contract pins to stapel-notifications 0.28.0 (device-token registration may answer 409) and stapel-listings 0.26.0 (publish may answer 409 for a paused or sold listing).

## 0.13.0

### Minor Changes

- 253a0d9: The nav manifest now offers `NotificationBell` as an embed: `notifications.bell` in the `topbar.end` slot, for members, opening the `notifications.feed` entry. A scaffold that reads `nav-manifest.json` can place the bell in the shell's top bar without hand-written chrome.

  The `@stapel/core` peer floor rises to `>=0.30.0`, the release that ships the slot types this package now imports.

## 0.12.0

### Minor Changes

- The feed anchor is carried back as whatever the envelope sent.

  The core anchor envelope now declares `next_anchor` / `prev_anchor` as the RAW
  value of the field the paginator orders by — `string | number`, because the
  same paginator serves lists ordered by a datetime and by a sequence — while
  the `?anchor=` parameter every one of these routes documents takes a string.

  `useInfiniteNotificationFeed` stringifies at that one boundary instead of
  assuming the datetime spelling. The feed is ordered by `created_at` today and
  the envelope no longer promises it always will be.

## 0.11.2

### Patch Changes

- 1f8df08: Regenerated against **stapel-notifications 0.21.0**: the pin was two minors
  behind (0.19.1), which failed the fleet's contract-freshness gate. The
  declared backend contract moves from `>=0.19 <0.20` to `>=0.21 <0.22` in
  `manifest.json` and `llms.txt`.

  Nothing on the wire changed beyond a cosmetic description string.
  `docs/schema.json` moves by exactly the `error_language` field description
  stapel-core 0.62.0 already corrected in every other pair (this package's own
  0.19.2 had already picked it up once against a stale local venv; this bump
  re-confirms it against the pinned contract). `docs/errors.json` and
  `docs/flows.json` are byte-identical across 0.19.1..0.21.0. 0.20.0/0.21.0
  themselves are explicitly "no schema change, no API change" per their own
  changelog — three new billing-letter notification types and an
  `EMAIL_PROVIDER`-family environment switch, both server-side.

## 0.11.1

### Patch Changes

- f79bdc3: tokens-antd: a gated control is semantically off and interactively ALIVE — it can be tapped, focused, and can say why it will not do the thing

  `GatedControl` handed callers `bind.disabled` and its own JSDoc told them to spread it straight onto the control. That produced an html-`disabled` element, which fires no events in any browser: it cannot be clicked, cannot take focus, cannot be described to a screen reader that never reaches it, and cannot carry the one gesture that mattered — the tap that should open the sign-in door standing behind the gate. Every gated control across the ~20 pairs using it was inert, and the wrong instruction was half the defect: the docs taught the shape that broke it.

  Measured on a live deployment: an anonymous visitor taps the favourite heart and nothing happens at all — no sentence, no tooltip, no door (walker defects D45/D72).

  **The corrected contract.** While the gate is shut a control is now `aria-disabled="true"` and NOT html-disabled, so it stays focusable and keeps receiving events. The ACTION is suppressed by `GatedControl` itself, in a capture-phase wrapper (`display: contents`, so no pair's layout moves by a pixel): the caller's `onClick`, keyboard activation, typing, IME input, paste and drop are swallowed before the control sees them. Callers write their handlers exactly as if the gate did not exist. The activation comes back as the new `onBlockedActivate`, which is where a pair opens its door. The reason stays where it was — visible text wired by `aria-describedby` — and where a `PaneGate` pools it into one footnote, the gesture now brings a `role="status"` copy of the sentence back to the control it belongs to. A blocked `GatedButton` keeps antd's exact disabled paint (its own `-disabled` class, which sets no `pointer-events`), so nothing about any screen looks different.

  `GatedControlProps.whenBlocked` holds the two deliberate opt-outs, neither of them the default:

  - `"inert"` — html `disabled`, for the rare control that must be switched off at the browser level. `attributes-react`'s catalogue lock is the one place in the fleet that asks for it, and now says so.
  - `"annotate"` — the control stays fully usable and only gains the sentence, for a gate that judges the VALUE rather than refusing the person: `calendar-react`'s slot-length field must stay editable, because editing it is how the reason goes away, and `search-react`'s sort must still pick the options that are not the blocked one.

  `useBlockedButtonClassName()` is exported for render-prop call sites that paint their own button and want the same unavailable look rather than a second grey.

  **⚠️ The readiness-signal hazard, and its cure.** `element.disabled` is now permanently `false` on every gated control in the fleet. Any test using it as a readiness signal — `await waitFor(() => expect(save.disabled).toBe(false))`, meaning "wait until this is allowed" — returns instantly and mis-times SILENTLY: every assertion after it reads an unseeded component, and the failure looks like broken product logic rather than a gate that had not opened. One pair's suite went green → 21 failures across unrelated files on exactly this. Wait on the stamp instead, which is what such a wait was always asking:

  ```ts
  await waitFor(() =>
    expect(
      screen.getByTestId("save-gate").getAttribute("data-stapel-gated")
    ).toBe("available")
  );
  ```

  `data-stapel-gated="available" | "blocked"` is on the wrapper of every gated control in all three modes (`GatedButton` names it `<testId>-gate`). For a point assertion on one element, read `aria-disabled`. Never `disabled`.

  **ChoiceChips** carried the same defect on its own chips and is fixed the same way: a chip at the cap is `aria-disabled` and focusable, and the tap is refused in the handler, so the row's sentence reaches a keyboard.

  **The consumers.** Every `GatedButton` call site (64 imports across 20 pairs) is fixed with no code change — the correction is in the substrate. The render-prop call sites that consumed the binding field-by-field now spread it whole: `billing-react`'s auto-recharge switch, `calendar-react`'s RSVP buttons, `moderation-react`'s sanction checkbox, `notifications-react`'s push switch, `attributes-react`'s at-max add button. `tasks-react`'s assignee picker is a host slot rendering its own control out of reach of the suppression, so it is handed a plain verdict on purpose. `workspaces-react` had two hand-rolled gates that never went through `GatedControl` at all — a row-action column and the create button on a failed roster read — and both now use the same anatomy.

## 0.11.0

### Minor Changes

- 686024f: Read state: the bell finally clears.

  Against **stapel-notifications 0.18.0** (`read_at` on the feed row, `unread_count` on the page envelope, `POST feed/read/`, `notification.read` on the stream this pair already listened to). Pre-1.0, and `NotificationFeedBag` gains fields, so this is a minor.

  - **The badge is the feed's own number.** `useUnreadCount()` subscribes to the SAME query key as `useInfiniteNotificationFeed()`, because `unread_count` rides the page envelope rather than an endpoint of its own — a bell in the nav and an open feed page share one cache entry and one request. A badge answered separately disagrees with the rows under it for exactly one round trip, and that round trip is the one right after somebody clears something. It is a `LoadState`, so a failed read and a cleared inbox are not both "all caught up".
  - **`<NotificationBell/>`** (`/default`) — the nav entry with the count in the badge AND in its accessible name, `99+` past a hundred, and NOTHING drawn at zero or on a failed read. It is a component and not a field on the nav manifest on purpose: a count is a subscription, and a nav contract that could hold subscriptions would make every shell's menu a set of queries.
  - **The row says which it is.** Unread rows carry a labelled dot and a bold title; read rows drop both. Opening a linked row marks it read (modified clicks included — a row opened in a background tab has been opened); a row with no deep link gets an explicit "Mark as read" button while it is unread, rather than the dead click target this skin already refuses to draw for navigation.
  - **"Mark all as read"** as a `GatedButton`: switched OFF with the sentence saying why when there is nothing unread. `POST feed/read/ {all:true}` on a read feed is legal, successful and pointless (`marked: 0`), and a person who presses a live button and sees nothing change learns nothing.
  - **Optimistic, with a real way back.** `useMarkFeedRead()` stamps the rows and moves the badge before the request goes, keeps the whole pre-write cache, and restores it on failure — the badge and the rows moved together, so they return together. It subtracts what CHANGED rather than what was asked for (the endpoint's own `filter(read_at__isnull=True)` arithmetic), so a repeat on an already-read row cannot drive the badge negative, and an already-read row sends no request at all.
  - **`notification.read` applied to the cache**, not invalidated: the frame carries both which rows moved and the badge value that is now true. The transforms live in `model/feedCache.ts` (`markReadLocally`, `applyReadSignal`, `mergeArrivedItem`, `unreadCountOf`) rather than in `/live`, so marking a row read never pulls `@stapel/realtime` into a polling deployment — which reaches the same state on the documented 60-second poll plus the mutation's own invalidation.
  - New: `useUnreadCount`, `useMarkFeedRead`, `NotificationBell`, `isFeedItemUnread`, `feedReadBody`, `FEED_READ_MAX_IDS`, `NOTIFICATION_READ_SIGNAL`, the four cache transforms, and `notifications.feed.unread*` / `mark_read` / `mark_all_read*` / `bell.*` keys in en+ru+es. `NotificationFeedBag` gains `unreadCount`, `unreadState`, `markAll`, `markAllRead`, `markRead`, `isMarkingRead`, `markReadError`.

- 57bd738: Delete the legacy harness demos, and fix the feed and push defects the VISUAL3 pass filed.

  **Removed stories (breaking for anyone deep-importing a demo id).** `notifications.provider`, `notifications.feed` and `notifications.device_registration` shipped alongside the skins they duplicate, still drawing a `state.step` chip, a component name as a heading, and the two-button push control the toggle replaced. They are gone; `NotificationsProvider`, `NotificationFeed` and `DeviceRegistration` are now covered by the skin demos that actually render them. The demo harness keeps only providers and canned server state — no demo-local card, chip or button.

  **Copy that said the wrong thing.**

  - The end-of-list footnote said "You're all caught up." — the empty state's sentence, used under rows that exist. "There is no more" and "there is nothing" are different claims and now read differently.
  - The polling indicator narrated the client's plumbing ("This site has no live connection, so the list refreshes every minute while this tab is open"). It now states what is true for the reader — "Updates within a minute" — in one line. `notifications.live.polling_hint` is removed.
  - "Not delivered to" and "Registered, but not being delivered to" were unfinished phrases; both are finished.

  **Feed row anatomy.** The title/time line no longer wraps, so a long title cannot push the time onto a second line and give one list two different row shapes. The title truncates; the time keeps its own column.

  **Push registry.** Row removal is red text, matching every other pair's destructive row action, instead of the only outlined button on the screen. A platform the backend adds later renders a human label with the raw wire value as a caption underneath, never as the row title.

  **Page geometry.** The notifications page centres its reading measure, so a wide monitor no longer leaves the feed hugging the left edge.

  **Fixture.** The demo feed is ordered newest-first, as `GET /feed/` documents. It was not, which made the skin look like it sorted wrongly.

  Unread state and mark-read remain unbuilt: `FeedItemResponse` carries no read flag and `/feed/` is GET-only, so both need a backend change first.

### Patch Changes

- 0e33d0b: `<PushDeviceList/>`'s registry test waited on the wrong async chain. Two
  independent ones feed that render: `GET /devices/` produces the rows, while
  `currentToken()` → `crypto.subtle.digest` produces the fingerprint that marks
  one row as THIS device. The test awaited the rows and then asserted
  `push-device-current` synchronously, which assumes the digest always lands
  first. It usually does; under a loaded runner it does not, and the failure
  reads as a missing marker on a list that clearly rendered. The assertion now
  sits inside the same `waitFor`, so it waits for the state that needs both
  chains.

  Also shims the pseudo-element form of `getComputedStyle` in
  `test/vitest.setup.ts`. jsdom refuses it and antd 6's scroll locker calls it on
  every dialog mount, emitting each refusal as a `jsdomError` with a full React
  stack. Answering the element form is the honest degradation: a document with no
  stylesheets has no pseudo-element styles, so an empty declaration is the
  correct answer.

## 0.10.0

### Minor Changes

- 80617e9: The push toggle stops lying and the feed stops being a log.

  Against **stapel-notifications 0.17.0** (`GET /devices/`, `DELETE /devices/by-id/{id}/`, the `notifications:user:<id>` stream). Pre-1.0, so the shape changes below are a minor.

  - **The switch draws the server's answer.** `PushNotificationToggle` had a `useState(false)`: it rendered OFF on every mount whether or not this device was receiving push, and after a reload it held no token, so turning it OFF sent **no request at all** while telling the person push was disabled — the server kept sending. `DeviceRegistration` now derives one `PushState` (`on`/`off`/`inactive`/`unknown`/`denied`/`unsupported`/`loading`/`failed`) from `GET /devices/` matched on SHA-256 of the token this device holds (`currentToken`, a new optional prop that must not prompt). There is no boolean to flip: a failed registration leaves the switch where it was, a refused permission prompt is a visible sentence instead of a swallowed rejection, and a device we cannot identify says so and gates the control rather than no-op'ing.
  - **`PushDeviceList` / `PushSettingsPane`** — new default skins over the registry: every device the account sends to, this one marked, a provider-rejected token flagged rather than hidden, and removal by row id behind `SkinConfirm` (a bottom sheet on a phone).
  - **The feed renders all six wire fields.** Type glyph per family, title, one-line body, relative time in a `<time>` carrying the exact instant, and the whole row as a link when `data` carries `listing_url` / `chat_url` / `notifications_chat_url`. "You're all caught up" is a footnote under rows again; the empty state stands alone.
  - **Live feed, and the polling policy said out loud.** `@stapel/notifications-react/live` (`<NotificationsLive userId>`) consumes `@stapel/realtime`'s `useStream` on `notifications:user:<id>` and merges arriving rows into the feed cache by id. With no socket the newest page is refetched every 60s **while the tab is visible and never while it is hidden**, plus on focus — the backend's own interval, not a guess. Either way `useFeedDelivery()` reports the mode and the skin draws it: `live`, `connecting`, `reconnecting`, a NAMED refusal with Reconnect, or `polling`. Never a silent degradation.
  - **`NotificationsPage`** — the nav's top-level bell now opens a page instead of a 340px settings card, and a second `submenu` entry under `profiles.settings` routes `PushSettingsPane`.
  - **es reaches parity.** The Spanish bundle carried zero pair-owned UI keys (Spanish errors inside an English screen); every key now has es and ru copy, asserted per key.
  - Adopts the shared substrate: local `ErrorAlert.tsx` deleted, `SkinTheme`/`LoadList`/`EmptyState`/`ErrorAlert`/`GatedControl`/`SkinConfirm` from `@stapel/tokens-antd/skin`, spacing from `@stapel/tokens` (0 raw dimensions), aria-labelled switch, element-width geometry.
  - New: `useDevices`, `useUnregisterDeviceById`, `notificationsQueryKeys.devices()`, `feedItemLink`, `tokenFingerprint`, `formatFeedTime`/`formatDateTime`. Renamed: `feedSettingsTitle`/`feedSettingsSubtitle` → `feedTitle`/`feedSubtitle`; `feedRetry` dropped (the substrate's floor owns "Try again"); `deviceRegister`/`deviceUnregister`/`deviceRegistering`/`deviceRegistered` replaced by the `notifications.push.*` state keys.

  Peers: `@stapel/core >=0.18.0`, `@stapel/tokens-antd >=0.6.0` (optional), `@stapel/realtime >=0.1.0` (optional — only the `/live` subpath imports it).

## 0.9.1

### Patch Changes

- a8bd3f4: Raise the `@stapel/core` peer floor to the version that actually exports what each package imports.

  `@stapel/workspaces-react` 0.15.0 shipped declaring `>=0.12.0` while importing
  `LoadState`, which core did not export until 0.13.0. npm installed it happily;
  the host's typecheck then failed on a type the package's own `.d.ts` referenced
  and the host could not resolve. Nine packages were wrong the same way — most by
  a wider margin (`recordings-react` allowed 0.3.0).

  Nothing here could have caught it by building: in this monorepo every package
  compiles against the workspace core, always the newest one, so a declared floor
  is never the version anything is compiled against. `pnpm check:peer-floors` now
  reads each package's imports from `@stapel/core`, asks core's own tagged history
  which release first exported each name, and fails when the floor is older —
  wired into CI **and** the publishing path, since a gate only on the merge path
  does not stop a release.

  Also invalidates the workspace audit query after an invite, a role change and a
  removal: the history sits beside the roster and an admin who acts on one expects
  to see it in the other. Its key is its own root, so the members invalidation did
  not reach it.

## 0.9.0

### Minor Changes

- 400f9e6: Headless bags hand out a `LoadState` instead of a flattened array, so a failed
  read can no longer be mistaken for an empty one: `DocumentListBag`,
  `FolderTreeBag`, `BreadcrumbsBag`, `RevisionHistoryBag`, `TrashBag`,
  `MediaViewerBag` and `NotificationFeedBag` expose `state` (plus `urlState` on
  the media bag) and drop their `isLoading`/`isError`/`error` read fields; the
  default skins render through `matchList`/`matchLoad`, so the empty state is
  reachable only from a load that actually succeeded.

  Controls that switch off because a read failed now say why: "Empty trash"
  (`TrashPane`) and the download button (`FileCard`) go through
  `useActionGate` and render the reason as text beside the control.

## 0.8.0

### Minor Changes

- a5b8faa: Spanish ships as a locale of the pairs: the `./i18n/es` subpath

  Each of these five pairs gains a generated Spanish error bundle
  (`src/i18n/generated/errors.es.gen.ts`) and the `@stapel/<pair>/i18n/es` subpath
  that makes it reachable — `registerXI18nEs(engine)`, mirroring the existing `ru`
  contour. Key counts, complete over each backend's error registry by
  construction: auth 127, workspaces 67, profiles 53, billing 53,
  notifications 43.

  **Declared coverage — read this before adopting.** The `es` bundle translates
  the BACKEND ERROR CODES only. The pairs' own UI copy (`AUTH_I18N_KEYS` and its
  siblings) has no hand-written Spanish yet, and `registerXI18nEs` deliberately
  registers the en floor UNDERNEATH the Spanish texts, so those keys resolve to
  their English text — never to a raw key. A Spanish-speaking user therefore reads
  Spanish error messages and English UI copy. That boundary is asserted in each
  pair's `test/i18nEs.test.ts`, not left to be discovered. Hand-written Spanish UI
  copy lands later, additively: the subpath and the `xI18nBundleEs` export keep
  their names and shapes when it does.

  The locale stays out of the main entry (size-limit budget per subpath + a
  module-graph purity test), so hosts that never register it carry none of it.

  Regenerated against bumped contract pins — auth v0.20.1, notifications v0.7.1,
  billing v0.6.1, workspaces v0.22.1 (profiles was already pinned at v0.12.0,
  which already carried its catalogue). Besides the catalogues, those pins bring:

  - **auth** — two new error codes, `error.403.privileged_account` and
    `error.403.registration_closed`; and the OTP `code` field's documented length
    goes 4 → 8 digits across the password/TOTP/disable-otp request bodies. In the
    emitted TypeScript this is a doc-comment change only (`maxLength` is a runtime
    validation, not a TS type), so no generated type moved.
  - **workspaces** — one new error code, `error.503.profiles_not_configured`: the
    deployment-has-no-profiles-service half of the member-rename 503, distinct
    from `error.503.profiles_unavailable` (the call was made and failed).
  - **notifications** — the push-token register/unregister permission is restated
    as `IsNotAnonymousUser`; OpenAPI description prose only.
  - **billing** — nothing but the catalogue and the backend-version pin.

  No path, method, field or type was added, removed or retyped in any pair's
  generated `schema.ts`. `calendar-react` and `recordings-react` are deliberately
  untouched: `stapel-calendar` and `stapel-recordings` ship no locale catalogues at
  all (they have no Russian either), and a fabricated empty Spanish file would only
  make the set look uniform.

## 0.7.0

### Minor Changes

- c5c0a11: Default skins render the error surface through core's split copy: the human
  sentence as the alert's message, and the technical detail (`HTTP 500`) as a
  muted, small description beside it instead of a protocol number spliced into
  the sentence. Requires `@stapel/core >= 0.12.0`.

## 0.6.1

### Patch Changes

- 3ac8297: fix: the error surface a 500 puts on screen — readable, and in the user's language

  Two defects an owner hit behind a backend 500 on a live sandbox, both fixed at
  their root rather than at the one alert that showed them.

  **The alert was unreadable on a dark deployment.** `@stapel/tokens-antd`'s
  `readLiveCssVar` served the host's LIVE `--stapel-*` custom properties for
  whatever mode the caller asked for — but those properties resolve through the
  document's active `data-theme`, so they are the DOCUMENT's mode, not the
  caller's. A default skin defaulting `mode` to `"light"` inside
  `<html data-theme="dark">` therefore got antd's LIGHT algorithm (deriving
  `--ant-color-error-bg: #fff2f0`, near-white) welded to a LIVE DARK
  `--ant-color-text: #f4f5f7` — measured 1.00:1 contrast.

  - `resolveThemeMode()` (new export) reads the same `data-theme` attribute
    `@stapel/tokens`' `tokens.css` keys its dark block on. `mode` is now optional
    on `toAntdTheme`/`toAntdThemeConfig` and defaults to it.
  - `readLiveCssVar` serves a live value only when the document is in the mode
    being asked for; otherwise the compiled-in default for the REQUESTED mode.
    The bridge can no longer emit a blended theme.
  - Every `@stapel/profiles-react` default skin defaults `mode` to
    `resolveThemeMode()` instead of `"light"`, so it self-themes with no host
    wiring. Pass `mode` explicitly to pin a side.

  **The alert showed `Request failed with status 500`.** That is
  `parseErrorEnvelope`'s own diagnostic for a response with no error envelope (a
  Django 500 under `DEBUG=False` returns HTML) — the HTTP client's internals, in
  English, on a Russian UI. The one-dialect machinery existed but had no rung a
  query/mutation-driven skin could reach, and no catalogue behind the codes core
  itself mints.

  - `@stapel/core` now ships an error FLOOR (`stapel.http.*`,
    `stapel.transport.failed`, `stapel.error.unknown`) in en and ru, seeded by
    `createI18n` under every locale before any caller bundle — a host wires
    nothing, and any pair or host bundle registered later still wins the key.
  - `useErrorText()` (new export) folds ANY thrown value into that dialect in one
    call, which is what a skin holding `error: unknown` needed.
  - `formatFlowError` exposes the error's HTTP `{status}` to templates and widens
    core's OWN `stapel.http.<status>` codes to a class-wide `stapel.http.5xx`
    entry. Real backend codes are never widened — two different 404s stay two
    different states.
  - Default skins across profiles-react, auth-react, notifications-react and
    workspaces-react now render `useErrorText(...)` instead of `error.message`.

## 0.6.0

### Minor Changes

- 58ea7b5: Add this pair's nav-manifest entry (`src/nav/manifest.ts`, `notifications.feed`) for the scripted-fullstack navigation contract. New i18n key `notifications.nav.feed` (en + ru).

## 0.5.0

### Minor Changes

- 6ef6c44: Gate top-level "the caller's own …" query hooks on `@stapel/core`'s new
  `useActiveSessionReady()` (owner-diagnosed live incident, 2026-07-17): a hook
  with no natural `enabled` condition of its own (`useWorkspaces`, `useWallet`,
  `useTransactions`, `useSubscription`, `useNotificationFeed`/
  `useInfiniteNotificationFeed`, `useCalendar`/`useEvents`/`useAvailability`,
  `useRecordings`) fires the instant a component mounts — which used to race a
  session still bootstrapping and read a live one as "expired". Detail hooks
  keyed by an id (`useWorkspace`/`useMembers`/`useEvent`/`useRecording`) now
  ALSO gate on session readiness in addition to their existing non-empty-id
  check, since an id can be known synchronously (e.g. a URL param) before the
  session settles.

  Deliberately NOT gated: `useCatalog` (billing) and `useLanguages` (profiles,
  unaffected by this changeset but worth noting for symmetry) — both are
  public reference lists a signed-out visitor legitimately needs.

  Zero manual wiring at any call site: `useActiveSessionReady()` reads
  whichever `SessionManager` a session-owning module (e.g.
  `@stapel/auth-react`'s `createAuthRuntime`) registered as "active", and
  defaults to `true` (never blocks) when no such module exists in the host at
  all.

## 0.4.0

### Minor Changes

- f15c6be: Add the pair's first `/default` settings skin: `PushNotificationToggle` (bind/unbind this device's push token — the module has no endpoint to list a caller's already-registered devices, so a persisted multi-device on/off state isn't representable yet) and `NotificationFeedList` (the paginated in-app notification history with load-more). Note: the category × channel notification _preference_ toggles ("email for messages", "push for system alerts") actually live on `Profile`/`ProfileUpdate` in `@stapel/profiles-react`, not on this module — see that pair's new `NotificationPreferences` default skin.

## 0.3.2

### Patch Changes

- ae57230: v1 canon sweep §60 (api-versioning.md §2, §6): regenerated schema.ts /
  flows / manifest / llms.txt against the backends' `/…/api/v1/` contracts;
  gen scripts and manifest tag prefixes repointed to `/api/v1/`; documented
  `baseUrl` examples and the auth QR same-origin guard now use
  `/<mod>/api/v1/`. Public TS types unchanged — only the fetch base / path
  literals carry the new version segment. Mount your runtimes at
  `/<mod>/api/v1/`.

## 0.3.1

### Patch Changes

- 2fa025a: §17 arch-contract-pipeline Wave 2 + Wave 3 — the five original pairs are now
  self-contained per-module contracts, aligned to their backend minor.

  **Wave 2 (contract isolation).** Each pair generates its typed surface from its
  backend module's OWN committed `docs/{schema,flows}.json` (byte-identical to the
  former monolith slice) instead of the unified monolith aggregate:

  - `gen:api` emits a package-LOCAL `src/api/generated/schema.ts` per pair (via the
    `API_SCHEMA`/`API_OUT` knobs — the calendar/recordings §17-native shape);
    `api/types.ts` aliases `components` from `./generated/schema.js`, no longer from
    `@stapel/core`. `@stapel/core` stays a RUNTIME peer (client / react-query),
    not the type source.
  - `gen:flows` reads `../stapel-<mod>/docs/flows.json`; `gen:manifest` reads the
    per-module `docs/schema.json`. Public types are unchanged — the repoint is a
    zero-diff source-swap (byte-identity proven), so no consumer breaks.

  **Wave 3 (version scheme B).** Each pair's minor now tracks its backend minor:
  `auth-react → 0.5.0` (stapel-auth 0.5.x), `notifications-react → 0.3.0`,
  `profiles-react → 0.3.0`, `billing-react → 0.4.0`, `workspaces-react → 0.3.0`.
  `manifest.backend.contract` records the one-minor compatibility window
  (`>=0.5 <0.6` etc.), auto-derived from the backend `pyproject.toml`.

- 4e6f442: Internal plumbing swap (slim wave §21/S2) — the pair's stamped
  `model/runtime.ts` / `model/context.tsx` / `headless/<Mod>Provider.tsx`
  boilerplate (byte-identical across the six standard pairs) now binds
  `@stapel/core`'s `createModuleRuntime` / `createModuleContext` factories
  instead of carrying its own copy. Public API preserved exactly: same exported
  names and signatures (`create<Mod>Runtime`, `<Mod>Runtime`,
  `Create<Mod>RuntimeOptions`, `<Mod>RuntimeContext`, `use<Mod>Runtime`,
  `use<Mod>Api`, `use<Mod>Analytics`, `<Mod>Provider>`), same guard-hook error
  messages. No behavior change.
- c3482e7: README wave (slim wave §21/S4): every pair now documents its setup — a new
  Install + "Wire the app once" section built on core's `<StapelProvider>`
  (previously only auth-react's README showed any wiring, as a 5-level provider
  nest). auth-react's wiring example moves to the one-provider shape with the
  `queryRuntime`/`i18n` escape hatches spelled out.
- d3232a9: Zero-flow scaffolding removed (slim wave §21/S3). These six backends annotate
  no `@flow_step`, so `gen:flows` now skips emission for them and the pair's
  `src/flows/generated/` files are gone. The public flow surface is preserved
  exactly by a tiny hand-written shim (`src/flows/registry.ts`): `<MOD>_FLOWS`
  (still `{}`), `<Mod>FlowId`/`<Mod>FlowSpec` (still `never`), `FlowEndpoint`,
  and `flowEndpoints` keep their names, types, and behavior. `toFlowError` and
  the core flow-machine re-exports are untouched. No public-surface delta; the
  generated registry returns automatically once the backend documents its first
  flow.

## 0.1.0

### Minor Changes

- f46666e: Russian locale as an opt-in `@stapel/notifications-react/i18n/ru` subpath
  (i18n-shipping wave 2, following the auth-react etalon — wave 1).

  - `errors.ru.gen.ts` — generated per-locale error bundle, auto-discovered by
    the shared `gen-errors.mjs` driver from stapel-notifications's
    `translations/errors.ru.json` catalog. `pnpm gen:errors:check` remains the
    drift gate; existing en outputs are byte-identical.
  - `@stapel/notifications-react/i18n/ru` — `notificationsI18nBundleRu`
    (generated backend ru + hand-written ru UI copy) and
    `registerNotificationsI18nRu(engine)`, which registers the en floor UNDER
    the ru texts so a missing key degrades to English, never to a raw key. Host
    bundles registered after the pair's win (merge-priority convention, now
    documented on `registerNotificationsI18n`).
  - Tree-shake purity is gated twice: the main-entry size-limit budget is
    unchanged (the ru locale is not in its graph; the ru subpath is its own
    chunk with its own budget) and `test/i18nRu.test.ts` walks the compiled
    `dist/index.js` module graph asserting the ru modules never appear.

- c3acbad: New pair: **`@stapel/notifications-react`** — the headless React pair for
  stapel-notifications, the first pipeline pair scaffolded from the re-etalon
  (`stapel-new-react-lib`, G1–G8) after auth-react.

  - **API layer** — typed operations over the injected `StapelClient`
    (`registerDevice`, `unregisterDevice`, `feed`) with schema aliases from the
    unified OpenAPI (`DeviceTokenResponse`, `FeedItem`, `NotificationFeedPage`)
    and one documented correction (`Platform` narrowed from the schema's bare
    `string` to `"ios" | "android" | "web"`, matching the backend's
    `VALID_PLATFORMS`). The staff-only `/notification-keys/` collector is
    deliberately omitted.
  - **Model hooks** — `useNotificationFeed` (single page) and
    `useInfiniteNotificationFeed` (anchor-paginated load-more) reads;
    `useRegisterDevice` / `useUnregisterDevice` writes. Query keys come from the
    namespaced `notificationsQueryKeys` factory.
  - **Headless components** — `NotificationFeed` and `DeviceRegistration`
    (renderless render-prop bags), plus the scaffold's `NotificationsProvider`.
    Every headless export is covered by a demo (completeness gate green).
  - **i18n** — English fallback bundle for the pair's UI keys plus the generated
    backend error bundle (43 keys from stapel-notifications `docs/errors.json`,
    each with a `remediation` hint). 0 flows — notifications annotates no
    `@flow_step`, which the zero-flow codegen handles as a valid empty registry.
  - **Tests** — happy-path hook + headless render tests (feed pagination, device
    registration, and a localizable-error path over msw), the generated
    errors-bundle and demo-smoke families, and the prod-bundle-purity gate.

## 0.0.0

- Scaffolded by `stapel-new-react-lib` from the auth-react etalon
  (frontend-standard §9, frontend-core-architecture §4 checklist). Layers
  api → model → flows → headless → i18n; drift-gated generated surfaces
  (flows registry, backend error map, manifest + llms.txt) via the shared
  monorepo `gen:*` drivers.
