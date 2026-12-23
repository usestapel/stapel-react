---
"@stapel/notifications-react": minor
---

The feed row link (`feedItemLink`, also what `onSelect` receives) and `readPushData().url` are the value `safeHref` from `@stapel/core/url` returns. Links with other schemes are shown as text. Upgrade: a push `url` with an application scheme is not passed on; only web addresses, `mailto:`, `tel:` and paths are. Requires `@stapel/core` 0.39.0 or newer.
