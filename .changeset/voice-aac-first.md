---
"@stapel/cdn-react": patch
---

Voice messages recorded in the browser are AAC in an MP4 file (`.m4a`) where the
browser can write it, so they play on an iPhone and in other Apple players.
Before, such a browser recorded WebM, which those players do not open. Messages
already sent do not change.

For a host: `RECORDING_CANDIDATES` now starts with
`audio/mp4;codecs=mp4a.40.2`, and `pickRecordingType` returns it where the
browser admits it, or where the browser cannot be asked. The uploaded file is
named `.m4a` and typed `audio/mp4`, which the audio intake accepts. A host that
reads that list gets the new order; a host that passes a list of accepted upload
extensions of its own must have `.m4a` on it, or the recording is refused.

Known limit: a browser with no AAC encoder, Firefox and some Chromium builds
among them, still records WebM or Ogg, which Apple's players do not open.
