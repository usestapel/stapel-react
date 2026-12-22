---
"@stapel/tasks-react": minor
---

A task's comment box follows the composer keymap from `@stapel/core/dom`: Enter sends; Ctrl+Enter, ⌘+Enter and Shift+Enter insert a line break at the caret (Ctrl/⌘+Enter used to send); an IME composition never sends; on a touch-only device with the on-screen keyboard up, Enter is a new line and the Send button sends. The hint under the box says so in every locale ("Enter — send, Ctrl/⌘/Shift+Enter — new line"). The `@stapel/core` peer floor rises to `>=0.37.0`.
