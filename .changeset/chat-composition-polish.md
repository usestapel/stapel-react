---
"@stapel/chat-react": patch
---

The composer, the attach menu and the location tile load the composition's stylesheet themselves, so a thread with no messages yet is styled too. A picture or clip frame states its own width (a bubble sized to its content had none to lend), the static map is placed from its centre so a narrow bubble still shows the pin over the point, the location preview has a width, and the slide-to-cancel words slide inside a clipped lane instead of over the timer. New catalogue demo `chat.thread-composition`.

One message is one bubble: a message with words and pictures draws the stack on top (inset 1, corners one less than the bubble's) and the words as a caption under it; the bubble is as wide as its media and the caption wraps to it, and a quote above the media never widens it. A lone file carries its time and ticks at the end of its size line (`MessageAttachments` gains `meta` for that). While a recording is on screen it owns the composer row (the attach disc steps aside); the held hint lane ends before the grown, sliding mic disc and fades out at its end (and at its start while sliding) instead of running under it. The lock badge sits on the overlay surface with a border, in light and dark.
