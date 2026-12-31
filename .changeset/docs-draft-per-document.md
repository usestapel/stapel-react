---
"@stapel/docs-react": patch
---

Text typed in one document could be saved into another: when `documentId` changed in place, `DocEditor` (and so `DocSurface`) kept the draft, and Save wrote it into the newly opened document without a conflict.

- A draft now belongs to its document. It is kept in memory and shown again when that document is reopened; `queryClient.clear()` drops it, a page reload too.
- `DocEditor` remounts its children when `documentId` changes, so undo history and editor state no longer carry over. Typing in one document does not remount.
- A save under way finishes for its own document, and text typed while it runs stays unsaved instead of being discarded.
- A draft stays on the version it was typed over: if the document changed since (another author, a restored version), Save reports a conflict instead of overwriting.
- Two editors of the same document under one `QueryClient` now share the draft.
- The live co-editing surface sends edits still waiting out the debounce before it leaves a document.
- `RevisionsModal` resets its selection and pending rollback when `documentId` changes.
