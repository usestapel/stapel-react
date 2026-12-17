---
"@stapel/analytics": minor
---

The interaction seam (interaction canon §2.1–2.4, §2.6) and the adapter facade.

- `useInteraction()` returns `ix`: `ix(event, handlers, opts)` (one counting handler per
  call), `ix.mark`, `ix.flow`, `ix.untracked(mark, reason, handlers)`, `ix.field(event)`
  (one `edit` on blur of a changed field), `ix.scroll(event)`, `ix.handlers(event, handlers)`.
  Returned handlers are stable across renders. `data-testid` (`name` / `name#key`) only while
  the provider's `testIds` is on. Structural privacy: seam events carry only declared
  `oneOf` / `id` / `number` / `boolean` props; free-text props, undeclared props, nested
  values and per-keystroke text-field records are refused. Without an analytics instance
  the handlers run unchanged and `stapel.analytics NOT ARMED` is logged once.
- `defineMark`, `testId`, `prop.id`, `useScreenScroll`. `kind` is a reserved prop name.
- `@stapel/analytics/testing`: `memoryProvider` / `recordingProvider`, `tid`, `act` (settle
  window, exactly one record), `see`, `scenario`, `bindScenario`, coverage lines.
- `@stapel/analytics/vite`: `stapelStrip()` blanks descriptions and mark strings in production
  builds with test ids off.
- bin `stapel-events gen | --check`: the extractor (moved from the monorepo scripts) resolves
  declarers through aliases and namespaces, reads .js/.jsx too, fails on a declarer that is not
  called directly; output `{ schema: 1, events: [{ name, description, props, kind, flow?, file }] }`
  with `file` relative to the output. `typescript` is an optional peer.
- Facade: per-provider delivery timeout (`batch.providerTimeoutMs`, default 10 s) and
  `getStatus()`; consent per provider class (`firstParty` + `firstPartyConsent`); synchronous
  `beacon` on page hide; `userHash` / `anonId` / `sessionId` on every event and `reset()`.
  The collector posts to `/analytics/api/v1/events` with `anon_id`, `session_id`, `context`.

### Breaking for existing `track()` callers

Two new defaults of `createAnalytics` drop data that 0.2.0 delivered:

1. **Rate cap**: at most 20 events per name per 10 s; the rest are dropped and logged as
   `stapel.analytics throttled <name> <n>`. Tune with `rateLimit: { max, windowMs }`, lift with
   `rateLimit: false`.
2. **Free-text guard**: a string prop value longer than 64 characters or holding whitespace,
   at any depth of objects and arrays, is removed and logged as
   `stapel.analytics pii rejected <name> <path>`. Plain `track()` never throws for it; opt into
   throwing with `freeText: "throw"`. There is no switch to keep free text.

Also: the collector's path moved to `/analytics/api/v1/events` (the backend serves it since the
v1 routes; the legacy alias may be disabled by the host). Peer floor `@stapel/core >=0.35.0`.
