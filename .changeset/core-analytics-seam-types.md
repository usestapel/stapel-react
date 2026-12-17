---
"@stapel/core": minor
---

Analytics seam types for the first consumer's adoption fixes: `AnalyticsOptions.hashSalt` (opt-in salt of the user hash, `sha256(hashSalt + userId)` like the backend's `USER_HASH_SALT`; default unsalted, so no hash changes), `AnalyticsOptions.purgeWhenOff`, `AnalyticsProvider.reset?()` (called in call order after the events before the facade's `reset()`), `PropSpec.optional` with `ResolveProps` making those props optional (new `OptionalPropKeys`), and the documented contract of an empty provider list (off; the last identify and page and the persisted queue wait for the first `register`). Existing consumers: no change unless they declare optional props.
