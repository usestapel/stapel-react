---
"@stapel/notifications-react": patch
---

The feed row link (`feedItemLink`, also what `onSelect` receives) and `readPushData().url` are the value `safeHref` from `@stapel/core/url` returns. Links with other schemes are shown as text.
