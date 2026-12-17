---
"@stapel/core": minor
---

Analytics seam types for the first consumer's adoption fixes: `AnalyticsOptions.hashSalt` (per-app namespace of the user hash), `AnalyticsProvider.reset?()` (called by the facade's `reset()`), `PropSpec.optional` with `ResolveProps` making those props optional (new `OptionalPropKeys`), and the documented contract that an empty provider list is off. Existing consumers: no change unless they declare optional props.
