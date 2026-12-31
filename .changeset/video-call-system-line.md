---
"@stapel/video-react": minor
---

The call's line in a chat has words.

**Upgrade first:** nothing on the backend. To see the words, register this
package's i18n bundles on the chat's engine and pass the function to
`@stapel/chat-react`'s `slots.systemLine` (the slot comes with the chat-react
release of the same train).

- New export `videoSystemLine` (type `VideoSystemLine`): "Missed call",
  "Call declined" and "Call · 3:08" for `video.call.missed`,
  `video.call.declined` and `video.call.ended:<seconds>`, in en, ru and es;
  `null` for any other code, and where its bundles are not registered.
- New i18n keys: `video.call.line.missed`, `video.call.line.declined`.
