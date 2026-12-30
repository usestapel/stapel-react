---
"@stapel/chat-react": minor
---

A picture, a file or a voice message that was sent arrives, wherever the person goes meanwhile.

**Upgrade.** Nothing to change in host code. No exported type gained a required member and there are no new strings. What a host sees without editing anything:

- "Send" in the preview, and sending a voice recording, puts the message in the thread at once, as a line that says it is uploading and has "Discard" to cancel it. Before, the files stayed in the composer until they were stored. A test that looks for a chip or an upload step in the composer after "Send" looks for `chat-outbox-uploading` instead. The line says "Uploading…" and not which step the uploader is on.
- The uploader given as `upload` can be running after the thread is unmounted. It gets an `AbortSignal` as before; the signal fires when the message is cancelled or the person changes, not when the thread is closed.
- The composer is free during the upload. A text sent then can reach the server before the picture; the thread shows messages in the server's order, and what is not delivered is below them.
- Each "Send" is one message with one key, also with several files in it. Several sends at once are independent.
- A message that was not sent is drawn, with "Send again" and "Discard", also in a thread without messages, a location included. `chat-thread-empty` is not on screen while there is such a line.
- Unsent messages belong to the person who sent them. A logout through the session manager of `@stapel/core` removes them, texts included. So does another known `viewerId` in `ConversationThreadPanel` or `ConversationListPanel`; a `viewerId` that is unknown for a moment does not. When a session is lost without a logout, uploads end and their messages stand as not sent for the same person.

**Affected versions: up to and including 0.31.0.** In them, leaving the conversation while a sent file was uploading ended the upload, and the message was lost without a word.

**What changed**

- The upload belongs to the message, not to the screen. Opening another conversation or another section of the app does not end it, and the message reaches its own conversation once.
- If the upload or the send fails, its line is marked as not sent in its conversation, also after coming back. "Send again" repeats it under the same key and uploads only what is not stored yet.
- The line shows the picture itself. It is not a link and does not open until it is delivered.
- After a sign-out or a change of person the upload ends, and nothing is sent or shown under the next person's name.
- New and optional: `sendFiles` in the bag of `MessageComposer` and the type `SendFilesOptions`, `uploading` on the lines of `useChatOutbox`, `uploads` on `SendMessageVariables`.

A host that draws its own composer from `useAttachmentDraft` keeps the behaviour it has: files upload while they are in the draft, and leaving drops them. Sending with `sendFiles` gives it the new one.

**Known limits**

- Closing the tab or reloading the page loses a message that is not delivered.
- An unsent draft and a recording in progress are dropped when the conversation is left.
- A message with files that was not sent is kept while the page lives, a text for five minutes; at most 100 messages per `QueryClient`.
- A message whose request has already left for the server cannot be called back by a cancel or a sign-out; it is the sender's own.
- A host that names no `viewerId`, has no session manager and does not call `queryClient.clear()` on sign-out gives the package no way to see that the person changed.
- A guest who signs in under another id counts as another person: an upload in progress ends.
- The reason of a failure is over the composer it was sent from. After coming back there is only the mark on the line.
- Text typed in a composer that stays mounted through a change of person stays in it.

Size caps, measured in `package.json`: index 23.5 -> 24.75 KB, default skin 48 -> 49.5 KB.
