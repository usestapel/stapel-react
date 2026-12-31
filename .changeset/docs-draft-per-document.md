---
"@stapel/docs-react": patch
---

Text typed in one document no longer shows up in another or gets saved into it: when `documentId` changed in place, `DocEditor` (and so `DocSurface`) kept the unsaved text, and Save wrote it into the newly opened document without a conflict.

- Unsaved text now belongs to its document. It comes back when that document is reopened only where the access token names the user (`user_id` or `sub` in a JWT). It is kept in memory until the page is reloaded or the person signs out; it is never written to the query cache or to persisted storage. In cookie mode, or with an opaque or async token, this is off, as before this release.
- Kept text is also dropped, in an open editor too, when the session is lost, when a guest or another account signs in, and on `queryClient.clear()` or `queryClient.removeQueries()` without a filter. Another account that signs in without a sign-out is recognised by the user id in the access token.
- `DocEditor` remounts its children when `documentId` changes, so undo history and editor state no longer carry over. Typing in one document does not remount.
- A save under way finishes for its own document, and text typed while it runs stays unsaved instead of being discarded.
- Unsaved text stays on the version it was typed over: if the document changed since (another author, another editor on the page, a restored version), Save reports a conflict instead of overwriting.
- The live co-editing surface sends edits still waiting out the debounce before it leaves a document, only where the access token names the user and it is the same user who typed them. In cookie mode, or with an opaque or async token, nothing is sent on leaving, as before this release. When the session ends under an open editor, it reads the document again after the next sign-in.
- `RevisionsModal` resets its selection and pending rollback when `documentId` changes.
- The error registry is shipped once instead of three times, and the editor subpaths no longer carry the English texts: `editors/codemirror`, `editors/milkdown` and `editors/collab` are about 3 kB smaller.
