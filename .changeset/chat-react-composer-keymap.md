---
"@stapel/chat-react": minor
---

The default composer follows the composer keymap: Ctrl+Enter and ⌘+Enter now insert a line break at the caret instead of sending (Enter still sends, Shift+Enter still breaks the line, now at the caret through the same code path). On a touch-only device with the on-screen keyboard up, Enter is a new line and the send disc sends. The attach preview's caption field takes the same keymap, so Enter there is Send. The keymap is re-exported from the main entry (`composerKeyAction`, `enterSends`, `breakLine`, `handleComposerKeyDown`, `isImeKey`, `SOFT_KEYBOARD_THRESHOLD_PX` and their types) for custom composers. The `@stapel/core` peer floor rises to `>=0.37.0` (the release that ships the keymap).
