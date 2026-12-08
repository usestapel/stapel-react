---
"@stapel/eslint-plugin": minor
"@stapel/analytics": minor
---

`stapel/interaction-needs-event` extends the "interactive element needs an analytics event" rule from clicks to every user interaction: drag and drop, swipe/pan/pinch gestures, selection-control changes (antd, native and the fleet's own callbacks), key actions, scroll-driven actions and hook-style gesture/dnd/hotkey APIs, driven by a data table (`lib/interactions.js`) with a documented exclusion line (streams, typing, dismissals, state reports). `stapel/clickable-needs-event` stays as a deprecated alias pinned to its original click family. `recommended` warns on the added kinds, `strict` errors.

`@stapel/analytics`: `tracked()` / `trackedSubmit()` accept `props` as a function of the handler's arguments, so a drop target, swipe direction or changed value can ride on the event.
