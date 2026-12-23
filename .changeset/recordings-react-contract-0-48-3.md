---
"@stapel/recordings-react": patch
---

Regenerated from stapel-recordings 0.48.3: new error code `error.403.delegation_scope`; types: the recordings list `200` response is now `RecordingListResponse` (`RecordingDTO[] | RecordingPage`, was `RecordingDTO[]`; the plain array is still what the server returns without `anchor` and `limit`), new schema `RecordingPage`, new optional query parameters `anchor`, `direction` and `limit`; the published backend contract range is now `>=0.48 <0.49`.
