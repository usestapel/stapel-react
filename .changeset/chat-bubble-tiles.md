---
"@stapel/chat-react": minor
---

Attachment tiles drawn as a messenger draws them. Pictures, clips and map points make an edge-to-edge media bubble (1px inset, the stack takes the bubble's corners and squares its bottom off above a caption, the time and ticks on a translucent badge); a picture is at most 240 wide with its box clamped to 0.6..2 and goes through `@stapel/image` (variant from slot x DPR), several stack 2 apart. A clip is its poster with a play disc and the length in a chip; the `<video>` mounts only on the tap. A voice note is a 40 play disc, the waveform with its playhead and the length under it, 200 wide, with the bubble's time on the same line. A document is one row that downloads through `href` (`<a download>`): a 40 type disc with the extension, the name cut in the middle so the extension always shows, and the size. New export from `/default`: `isMediaAttachment`; `MessageAttachments` takes `inBubble` and `captioned`.
