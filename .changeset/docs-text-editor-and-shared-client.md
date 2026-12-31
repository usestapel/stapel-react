---
"@stapel/docs-react": patch
---

- A plain text or live (CRDT) document now opens with its editor when the editor engine loads before the content; before, only the Save button could appear.
- A save is reported as a version conflict only for `error.409.docs_seq_conflict` (or a 412). Any other 409 rejects with its own error key and the typed text stays in the editor. The conflict's `headSeq`, `savedBy` and `savedAt` are now filled from the error's `params`; against a real server they were always `null`.
- Saving, content reads, exports and revision downloads now go through the `@stapel/core` client: the registered auth seam, the refresh on a 401, the step-up handler. A save uses the `client` given to `createDocsApi`, including its `fetch`. Reads use the auth seam and the `fetch`, `credentials` and default headers of the runtime; a token wired only into a hand-built client is not applied to them.
