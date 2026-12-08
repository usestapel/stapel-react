---
"@stapel/chat-react": minor
---

The notification ask moves onto `@stapel/permissions-react` (new peer). It is still an inline line at the first message exchanged, with the same props and test ids, but its cooldown is now the layer's stored 24 h one rather than per mount, and a refusal evolves: the browser's "no" turns the line into where-the-switch-is copy, a later showing adds "Don't show again" (`chat.notify.never`, en/ru/es). A browser that already refused sees that sentence once at the value moment, never an Allow button that cannot work. `CHAT_NOTIFY_SCENARIO` is exported for hosts that want to read or reset it.
