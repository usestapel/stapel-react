---
"@stapel/core": minor
---

Test ids behind a switch and the interaction-seam types (interaction canon §2.6).
`<StapelProvider testIds>` / `<StapelConfigProvider testIds>` (default false; an omitted
prop on a nested config provider inherits), `TestIdsContext`, `useTestIds()`. Types
`MarkDef`, `InteractionKind`, `AnalyticsRateLimit`; `AnalyticsOptions.rateLimit` and
`AnalyticsOptions.freeText`; optional `AnalyticsProvider.capture(event)`, called synchronously
for every accepted event. Additive.
