---
"@stapel/chat-react": minor
---

The last line of a conversation in the list says what the message was.

**Upgrade first:** the new words need stapel-chat 0.21.7, which sends `body` and
`attachment_kind` in `last_message`. With an older one the list keeps the labels
it had ("System message", "Attachment"). The accepted backend range does not
change. To have the call codes worded, upgrade `@stapel/video-react` too,
register its bundles on the chat's engine (`registerVideoI18n`,
`registerVideoI18nRu`, `registerVideoI18nEs`) and pass its `videoSystemLine` as
`slots.systemLine`.

Visible changes with any server:

- The thread no longer prints a system code nobody words (`video.call.ended:188`):
  it reads "System message", as the list does. A system line that is prose (not
  a code, with or without an argument) is shown as written, and with a server
  that sends `body` the list shows it too, on one line of at most 140
  characters.
- A conversation row is as wide as the list: the date stands at its end and the
  text is cut only where the row ends. It was as wide as its words.

Visible changes with such a server:

- A system line is worded as in the thread: "Anna left the conversation", a room
  closed or reopened, and a host's own codes. It read "System message".
- A message with attachments and no text says what was attached and how many:
  "Photo", "3 photos", "Voice message" (any audio), "Video", "File",
  "Location", "GIF", "2 attachments" for a mix. It read "Attachment". The `+N`
  mark is dropped where the words give the number.
- A screen reader hears the mark of a captioned attachment by its kind
  ("Photo") instead of "Attachment".

For a host:

- Two optional slots on `createChatRuntime`: `systemLine` words your own system
  codes, in the list and in the thread; `attachmentKind` words attachment kinds
  you define, with the count. Call codes such as `video.call.missed` have no
  words in this package (`@stapel/video-react` has `videoSystemLine`): without
  `systemLine` the list and the thread say "System message".
  `renderSystemMessage` still draws the thread and does not reach the list.
  A slot that throws or answers with no string leaves that line to the package
  and is reported with `console.error` once.
- `inboxPreviewLine` takes an optional fourth argument, `InboxPreviewWords`.
  Called with three, it words one attachment of a known kind and this package's
  system lines, and says "Attachment" for several.
- New exports: `systemLineWords`, `InboxPreviewWords`, `ChatSystemLine`,
  `ChatSystemLineSlot`, `ChatAttachmentKind`, `ChatAttachmentKindSlot`.
- New i18n keys, in en, ru and es: `chat.list.voices`, `chat.list.gifs`,
  `chat.list.locations` (plural families).
