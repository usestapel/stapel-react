---
"@stapel/core": minor
---

Test ids behind a switch and the interaction-seam types (interaction canon §2.6).
`<StapelProvider testIds>` / `<StapelConfigProvider testIds>` (default false; an omitted
prop on a nested config provider inherits), `TestIdsContext`, `useTestIds()`. Types
`MarkDef`, `InteractionKind`, `AnalyticsRateLimit`, `AnalyticsProviderStatus`;
`PropSpec.pattern` (id props); `AnalyticsEvent.anonId` / `sessionId`;
`AnalyticsOptions.rateLimit`, `freeText`, `firstPartyConsent`, `batch.providerTimeoutMs`,
`batch.maxQueued`;
optional `AnalyticsProvider.capture`, `beacon`, `firstParty`; optional `Analytics.reset` and
`getStatus`. Additive: every new member of the seam interfaces is optional.
