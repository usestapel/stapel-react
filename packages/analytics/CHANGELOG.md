# @stapel/analytics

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
