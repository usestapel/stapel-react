---
"@stapel/notifications-react": patch
---

Pinned contract follows stapel-notifications 0.37.0 (was 0.35.0): contract pin and generated client updated.

- The published backend contract range is now `>=0.37 <0.38`.
- New error code `error.400.invalid_quiet_hours_mode` (en/ru/es strings included).
- The generated types gain `FeedItemResponse.delivery_state`, the quiet-hours mode shapes and four required `NotificationCapabilities` fields (`feed_undelivered`, `push_cancel`, `quiet_hours_choice`, `quiet_hours_release`), so a hand-written capabilities mock must add them. The pair adds no hook or UI for them.
