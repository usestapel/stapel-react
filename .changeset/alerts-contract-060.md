---
"@stapel/alerts-react": patch
---

Regenerated from stapel-alerts 0.6.0; the published backend contract range is now `>=0.6 <0.7`. The generated schema types follow `POST /report`, which this package does not call: an optional `event_id` on a reported event, a 207 answer, and `duplicates`, `refused`, `schema`, `refused_events` and `retry_events` in the result. The routes this package calls are unchanged.
