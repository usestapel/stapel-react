---
"@stapel/docs-react": patch
---

Text typed in one document no longer shows up in another or gets saved into it: when `documentId` changed in place, `DocEditor` (and so `DocSurface`) kept the unsaved text, and Save wrote it into the newly opened document without a conflict. Unsaved text of a document is dropped when another document is opened in place or the editor is closed, as closing did before.

- `DocEditor` remounts its children when `documentId` changes, so undo history and editor state no longer carry over. Typing in one document does not remount.
- A save under way finishes for its own document, and text typed while it runs stays unsaved instead of being discarded.
- Unsaved text stays on the version it was typed over: if the document changed since (another author, another editor on the page, a restored version), Save reports a conflict instead of overwriting.
- `RevisionsModal` resets its selection and pending rollback when `documentId` changes.
- The error registry is shipped once instead of three times, and the editor subpaths no longer carry the English texts: `editors/codemirror`, `editors/milkdown` and `editors/collab` are about 3 kB smaller.
