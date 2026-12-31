---
"@stapel/chat-react": patch
---

Pressing play on a video message keeps the player the size of its poster.
Before, in Chromium and WebKit, a video message without a caption collapsed to
an empty 2x2 bubble while the file played; with a caption or a quote the player
shrank to the width of the longest word, and several clips in one message
collapsed the same way. Affects `@stapel/chat-react` 0.26.0 through 0.32.0.

Hosts have nothing to do.
