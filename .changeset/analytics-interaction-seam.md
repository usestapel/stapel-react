---
"@stapel/analytics": minor
---

The interaction seam (interaction canon §2.1–2.4, §2.6).

- `useInteraction()` returns `ix`: `ix(event, handlers, opts)`, `ix.mark`, `ix.flow`,
  `ix.untracked(mark, reason, handlers)`, `ix.scroll(event)`, `ix.handlers(event, handlers)`.
  One record per handler call with the interaction `kind` (from `HANDLER_KINDS`); `data-testid`
  (`name` / `name#key`) only while the provider's `testIds` is on. Without an analytics instance
  the handlers run unchanged and `stapel.analytics NOT ARMED` is logged once; it never throws.
- `defineMark`, `testId`, `useScreenScroll`, `recordingProvider({ expose })`.
- `@stapel/analytics/testing`: `tid`, `act`, `see`, `scenario`, `bindScenario`, coverage lines.
- bin `stapel-events gen | --check`: the static extractor (moved from the monorepo scripts),
  now with marks and a failing check for non-literal declarations; output
  `{ events: [{ name, description, props, kind, flow?, file, line }] }`. `typescript` is an
  optional peer.

Behaviour change in `createAnalytics`: a per-name rate cap (20 per 10 s, option `rateLimit`,
`false` to lift) and a free-text guard on `track` props (a string longer than 64 characters or
holding whitespace is dropped with `stapel.analytics pii rejected <name> <prop>`; thrown under
`NODE_ENV=test`; option `freeText`). Events that sent such values or bursts lose them.
Peer floor `@stapel/core >=0.35.0`.
