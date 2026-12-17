# @stapel/analytics

## 0.4.1

### Patch Changes

- cada9db: Delivery is idempotent by construction: a collector no longer receives the same event id again after full page loads, unloads with a batch in flight, or a second tab.

  Observed on a consumer's stand: duplicate rows by (source, event id), up to six copies of one page view, from sessions with many full page loads. The page-hide beacon was recorded by the second of two sequential IndexedDB writes, which an unloading page never finished, so every next page restored and sent the already delivered events again (same ids). A batch in flight at unload, a second tab restoring the same queue, and an attempt that timed out but still landed duplicated the same way.

  - The event id is minted with the call (the off-state replay keeps it) and never changes.
  - An event leaves the persisted queue only on a receipt: a 2xx answer, or a beacon the browser accepted. A late answer after `providerTimeoutMs` still counts, and an attempt that timed out is not beaconed again while it may land.
  - The attempt time is persisted before a request leaves; a page that loads while it may be in flight waits out a lease (2 minutes, or twice `providerTimeoutMs`) before sending it again, with the same id.
  - Each tab persists its own queue (`<persistKey>:q:<tab>`), written whole in the page-hide turn and released on unload; a tab silent past the lease is taken over by another, under a Web Lock where available. A queue persisted by 0.4 is taken over once.
  - The queue lives in `localStorage` by default (through `createRepository`, app scope), so the page-hide write lands; consent and the anonymous id stay in the core persist store. An asynchronous `storage` you pass may repeat a beacon sent during unload once, after the lease.
  - Offline (`navigator.onLine === false`) a page hide sends no beacon, in the facade and in the collector's hidden-page send; the queue goes with the next page.
  - Blocked storage (cookies off, a sandboxed frame: the `localStorage` getter throws) no longer stops `createAnalytics` at construction; the queue falls back to memory, also with an older `@stapel/core`.
  - `flush()` called while a delivery runs now waits for it.

  Exposure that remains by design: an accepted beacon is the receipt, so a beacon the collector refused or never received (429, 5xx, a dropped connection) is not re-sent; at most the unflushed tail at a hide (one batch, about 10 s). Once the collector drops a stored (source, event id) at write time, a beacon can stay in flight for the lease and be re-sent once with the same id.

  Still at-least-once (same id): a request that reached the collector but whose answer never arrived. A collector that drops an already stored (source, event id) at write time closes it.

## 0.4.0

### Minor Changes

- 6ef760c: Fixes from the first consumer adopting the interaction seam.

  - **No user hash changes on upgrade.** `userHash` stays SHA-256 of the bare user id by default. New opt-in `hashSalt`: SHA-256 of `hashSalt + userId` (plain concatenation, UTF-8), byte for byte the backend's `hash_user_id` with the same `USER_HASH_SALT` (pinned by shared test vectors computed with the backend function). To salt, set the same value on the web, the backend and every mobile client; the KMP client has no salt option yet, so do not salt while you have mobile clients. Documented as pseudonymous data.
  - **No providers is off, without losing data.** With an empty provider list nothing new is queued or persisted and no anonymous id is created. The last `identify` and the last `page` are kept in memory and replayed on the first `register`, which also restores and delivers a queue an earlier page persisted. A facade without providers never deletes that queue (it may be another tab's); new option `purgeWhenOff: true` deletes it at start; unregistering the last provider deletes it. Calls other than the last identify and page made while off are dropped.
  - **identify and reset in call order.** Calls made while `identify` is hashing are parked behind it (in call order, with their own time and subject, at most `batch.maxQueued`) and carry the hash; a page hide sends them without waiting. `reset()` is an ordered barrier: each provider receives the identify, the events before the reset, then its own `reset`, then the events after it (also when consent arrives later, and split across the page-hide beacon). A call parked behind the hash is dropped if consent is denied meanwhile. Without WebCrypto (an insecure context) or when the digest does not settle within 2 s, nobody is identified, one development warning says so, and later calls go on without a hash.
  - **User-only scroll, anchor end.** `ix.scroll` and `useScreenScroll` count only the person's scrolling (wheel/trackpad along the axis, a touch gesture decided along the axis once per gesture, scroll keys outside text fields, a scrollbar press; for the page, a press on the root or in its scrollbar gutter). The mark lasts one settle window, extended by scrolling inside it, but never past `SCROLL_FLING_MAX_MS` (1.5 s) after the last input. An app-made scroll moves the baseline; that depth is recorded only once the person scrolls back above it and down into it again. `ix.scroll(event, { anchor: "end" })` measures depth from the bottom. `ix.scroll` returns capture-phase input props next to `onScroll`. New exports `createUserScroll`, `SCROLL_FLING_MAX_MS`, `ScrollAnchor`, `UserScrollEvents`; `ScrollSampler.rebase`.
  - **memoryProvider** gains `log` (what a stateful adapter sees, in delivery order: track, page, identify with `kind` and the envelope, and each `reset` where it falls) and the envelope fields (`id`, `userHash`, `anonId`, `sessionId`) on `events`; the existing fields are unchanged.
  - **Field handler types.** `ix.field(…)` returns wrappers typed as the handlers given (or taking any arguments), so a wrapper can pass the DOM event through. New types `FieldHandler`, `FieldHandlers`; `FieldProps` takes the handlers as a type parameter (default kept).
  - **Optional props.** `prop.optional(spec)`: an emit may omit the prop; the extractor projects `optional: true` (absent = required; schema stays 1) and the production strip blanks the inner description.
  - Size: the index budget is raised 7.75 → 9.15 KB (measured 9.09 KB) with two import budgets for the facade (4.65 KB) and seam (4.4 KB) halves; see the package's size-limit notes.

  Upgrading:

  - Give providers to `createAnalytics({ providers })` at creation when you can. A provider registered later still gets the last identify and page and the persisted queue, but other calls made before it are dropped.
  - Apps that want "no providers" to also clear what an earlier page stored: `purgeWhenOff: true`, but not when another tab or surface shares the same `persistKey` (an unarmed tab with it deletes an armed tab's queue).
  - Spread the whole `ix.scroll(…)` result on the scrolling element (the capture-phase input props, not only `onScroll`).
  - Tests that fire `scroll` must send an input event (a wheel, a key) first, or the scroll counts as the app's and is not recorded. The app's own scroll is no longer recorded: a thread the app pins to its end on open records no depth 100 / `reached_end` until the person scrolls there.
  - Stateful adapters (an SDK that keeps a user): `reset` now arrives after the events made before the facade's `reset()` and before the ones after it; events right after `identify` carry the user hash.
  - Peer: `@stapel/core >=0.36.0 <1.0.0` (the options and provider types it reads, `hashSalt`, `purgeWhenOff`, `AnalyticsProvider.reset`, `OptionalPropKeys`, ship in core 0.36.0). Until the version commit bumps the workspace core to 0.36.0, pnpm and `changeset status` print an unmet-peer / "must depend on the current version" warning locally; that is expected.

## 0.3.0

### Minor Changes

- 1bee54c: The interaction seam (interaction canon §2.1–2.4, §2.6) and the adapter facade.

  - `useInteraction()` returns `ix`: `ix(event, handlers, opts)` (one counting handler per
    call), `ix.mark`, `ix.flow`, `ix.untracked(mark, reason, handlers)`, `ix.field(event)`
    (one `edit` on blur of a changed field), `ix.scroll(event)`, `ix.handlers(event, handlers)`.
    Returned handlers are stable across renders. `data-testid` (`name` / `name#key`) only while
    the provider's `testIds` is on. Structural privacy: seam events carry only declared
    `oneOf` / `id` / `number` / `boolean` props; free-text props, undeclared props, nested
    values and per-keystroke text-field records are refused. Without an analytics instance
    the handlers run unchanged and `stapel.analytics NOT ARMED` is logged once.
  - `defineMark`, `testId`, `prop.id`, `useScreenScroll`. `kind` is a reserved prop name.
  - `@stapel/analytics/testing`: `memoryProvider`, `tid`, `act` (settle window, exactly one
    record), `see`, `scenario`, `bindScenario`, coverage lines; `violations()`,
    `clearViolations()`, `expectNoViolations()` and `failOnViolations(afterEach)`, so a seam
    violation inside a React event handler fails the test.
  - `@stapel/analytics/vite`: `stapelStrip()` blanks every description and every mark name in
    production builds with test ids off (app code must not read them), with an exact source map.
  - bin `stapel-events gen | --check`: the extractor (moved from the monorepo scripts) resolves
    declarers through aliases and namespaces, reads .js/.jsx too, fails on a declarer that is not
    called directly or is re-exported under another name; output `{ schema: 1, events: [{ name, description, props, kind, flow?, file }] }`
    with `file` relative to the output. `typescript` is an optional peer.
  - Facade: per-provider delivery timeout (`batch.providerTimeoutMs`, default 10 s) and
    `getStatus()`; consent per provider class (`firstParty` + `firstPartyConsent`); delivery
    tracked per provider per event, so the synchronous `beacon` on page hide neither loses the
    events a consent-pending provider waits for nor sends anything twice; `userHash` / `anonId` /
    `sessionId` on every event and `reset()`; queue writes debounced.
    The collector posts to `/analytics/api/v1/events` with `anon_id`, `session_id`, `context`.

  ### Breaking for existing `track()` callers

  Three new defaults of `createAnalytics` drop data that 0.2.0 delivered:

  1. **Rate cap**: at most 20 events per name per 10 s; the rest are dropped and logged as
     `stapel.analytics throttled <name> <n>`. Tune with `rateLimit: { max, windowMs }`, lift with
     `rateLimit: false`.
  2. **Free-text guard**: a string prop value longer than 64 characters or holding whitespace,
     at any depth of objects and arrays, is removed and logged as
     `stapel.analytics pii rejected <name> <path>`. Plain `track()` never throws for it; opt into
     throwing with `freeText: "throw"`. There is no switch to keep free text.
  3. **Queue cap**: at most 1000 events are held while consent is pending or delivery fails
     (`batch.maxQueued`); beyond it the oldest are dropped, counted in `getStatus().dropped` and
     logged once as `stapel.analytics queue full`.

  Event ids are random UUIDs, stable across retries, beacons and reloads (0.2.0:
  `<ms>-<seq>`, which collided across page loads); a provider that parsed the old shape must not.
  A queue persisted by 0.2.0 is read as before.

  Also: the collector's path moved to `/analytics/api/v1/events` (the backend serves it since the
  v1 routes; the legacy alias may be disabled by the host). Peer floor `@stapel/core >=0.35.0`.

## 0.2.0

### Minor Changes

- 85b239a: `stapel/interaction-needs-event` extends the "interactive element needs an analytics event" rule from clicks to every user interaction: drag and drop, swipe/pan/pinch gestures, selection-control changes (antd, native and the fleet's own callbacks), key actions, scroll-driven actions and hook-style gesture/dnd/hotkey APIs, driven by a data table (`lib/interactions.js`) with a documented exclusion line (streams, typing, dismissals, state reports). `stapel/clickable-needs-event` stays as a deprecated alias pinned to its original click family. `recommended` warns on the added kinds, `strict` errors.

  `@stapel/analytics`: `tracked()` / `trackedSubmit()` accept `props` as a function of the handler's arguments, so a drop target, swipe direction or changed value can ride on the event.

## 0.1.1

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

## 0.1.0

### Minor Changes

- e4a29b7: New package: **`@stapel/analytics`** — the Stapel analytics facade
  implementation, restratified out of `@stapel/core` (slim wave §21/S1). Initial
  release 0.1.0; frontend-infra versioning (independent of the pair⇄backend
  minor-tracking scheme).

  - `createAnalytics` — consent gate, PII guard, offline queue on the shared
    persist storage, batched provider fan-out with exponential-backoff retries.
  - Provider adapters: `consoleProvider`, `stapelCollectorProvider` (sendBeacon
    final batch).
  - Typed events: `defineEvent` + `prop` builders, `createTracked`,
    `useTracked` (the types they implement stay in `@stapel/core`).
  - Re-exports the core type seam (`Analytics`, `AnalyticsProvider`,
    `EventDef`, …) so the package is self-sufficient for consumers.

  Dependency direction: `@stapel/analytics` → `@stapel/core` (peer). Mandatory
  analytics is a stapel-studio policy — scaffolded apps always wire this
  package; OSS consumers may bring their own provider behind the core seam.
