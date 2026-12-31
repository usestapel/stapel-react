---
"@stapel/drive-react": patch
---

`fetchArchiveEntry` now runs through the `@stapel/core` client: it carries the token of the registered auth seam, refreshes once on a 401 and handles step-up verification. A `fetch` you pass is still the one that sends the request.
