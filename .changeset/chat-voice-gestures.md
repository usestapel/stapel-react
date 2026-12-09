---
"@stapel/chat-react": minor
---

The composer's microphone runs the messenger voice gestures. Touch / pen: press to record, release to send; slide 96 toward the start edge to cancel, slide 80 up to lock (a lock badge rides above the mic while held). Mouse: a click starts a locked take and a click on the mic sends it; the keyboard toggles it with Space / Enter and Escape cancels. While recording, the pill becomes a bar with a blinking dot and an `m:ss.cs` timer. A take under 300 ms is dropped and the hint is shown; the length limit, or leaving the page mid-take, keeps a draft to play, delete or send — never an auto-send. A sent take is staged as `audio` and the message is posted the moment its upload settles. `VoiceAttachButton` stays exported for custom composers. New exports from `/default`: `useVoiceComposer`, `recordingClock`, `DEFAULT_VOICE_MAX_MS`.
