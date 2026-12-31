---
"@stapel/docs-react": patch
---

Text typed in one document no longer shows up in another or gets saved into it: when `documentId` changed in place, `DocEditor` (and so `DocSurface`) kept the unsaved text, and Save wrote it into the newly opened document without a conflict.

- Unsaved text now belongs to its document and comes back when that document is reopened. It is kept in memory until the page is reloaded or the person signs out; it is never written to the query cache or to persisted storage.
- It is also dropped, in an open editor too, when the session is lost, when a guest or another account signs in, and on `queryClient.clear()`. Another account that signs in without a sign-out is recognised by the user id (`user_id` or `sub`) in a JWT access token; a host whose token is not readable signs out first or calls `queryClient.clear()`.
- `DocEditor` remounts its children when `documentId` changes, so undo history and editor state no longer carry over. Typing in one document does not remount.
- A save under way finishes for its own document, and text typed while it runs stays unsaved instead of being discarded.
- Unsaved text stays on the version it was typed over: if the document changed since (another author, another editor on the page, a restored version), Save reports a conflict instead of overwriting.
- The live co-editing surface sends edits still waiting out the debounce before it leaves a document, but only in the session they were typed in. When the session ends under an open editor, it reads the document again after the next sign-in.
- `RevisionsModal` resets its selection and pending rollback when `documentId` changes.
- The error registry is shipped once instead of three times, and the editor subpaths no longer carry the English texts: `editors/codemirror`, `editors/milkdown` and `editors/collab` are about 3 kB smaller.
