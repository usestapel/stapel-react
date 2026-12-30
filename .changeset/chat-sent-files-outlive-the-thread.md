---
"@stapel/chat-react": minor
---

A picture, a file or a voice message that was sent arrives, wherever the person goes meanwhile.

**Delivery with the chat closed needs a session manager of `@stapel/core`. Without one, a message whose upload ends, or whose network returns, while the chat is closed waits until the chat is open again for the same `viewerId`.**

**Upgrade.** Nothing to change in host code. No exported type gained a required member. What a host sees without editing anything:

- "Send" in the preview, and sending a voice recording, puts the message in the thread at once, as a line that says it is uploading and has "Cancel". Before, the files stayed in the composer until they were stored. A test that looks for a chip or an upload step in the composer after "Send" looks for `chat-outbox-uploading` instead. The line says "Uploading…" and not which step the uploader is on.
- The uploader given as `upload` can be running after the thread is unmounted. It gets an `AbortSignal` as before; the signal fires when the message is cancelled or the person changes, not when the thread is closed.
- The composer is free during the upload. A text sent then can reach the server before the picture; the thread shows messages in the server's order, and what is not delivered is below them.
- Each "Send" is one message with one key, also with several files in it. Several sends at once are independent.
- A message that was not sent is drawn, with "Send again" and "Discard", also in a thread without messages, a location included. `chat-thread-empty` is not on screen while there is such a line.
- "Cancel", "Discard", a sign-out and a lost session are not reported as failures: the `onError` of the host's own `MutationCache` is not called for them, and `mutate` says nothing. A `mutateAsync` of `useSendMessage` that waits for such a message rejects for its caller with a `DOMException` named `AbortError`, or with `chat.message.failed` when the session was lost (catch it, or use `mutate`); the `signal` an uploader gets has the same reason. `isPending` and `isSending` are `false` again.
- `api.sendMessage` takes a third argument, `{ signal }`, and gets it with every message sent through the hooks. A mock that compares all arguments needs it.
- After "Cancel" and "Discard" the focus goes to the field of the composer, on a touch screen to the messages. A failure that no alert on screen explains is announced to screen readers once, also after coming back.
- One new string (en, ru, es): `chat.message.cancel`. A host with its own bundles adds it.
- A message that had to wait, for its files, the network or a repeat, is posted only while its person is known to be the same. With a session manager the session says so, from anywhere in the app. Without one a panel that names the same `viewerId` does; until then the message waits, and another known `viewerId` drops it. A host that names nobody and has no session manager: it goes while the chat has stayed on screen since the press, otherwise it stands as not sent. A text sent online goes at once, as before.
- Unsent messages belong to the person who sent them. A logout through the session manager of `@stapel/core` removes them, texts included. So does another known `viewerId` in `ConversationThreadPanel` or `ConversationListPanel`; a `viewerId` that is unknown for a moment, or empty, does not. An open attach preview closes with the change. When a session is lost without a logout, or a guest signs in (`anonymous` to `authenticated`), nothing goes out by itself any more: every message that is not delivered, a text that waits for the network included, stands as not sent, with "Send again", for the same `viewerId`, and is removed for another one. In 0.31.0 such a text left by itself when the network returned.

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
- A host that names no `viewerId` and has no session manager gives the package no way to see that the person changed while the chat stays on screen. It calls `queryClient.clear()` on sign-out.
- One member replaced by another through the session manager, with no sign-out in between and no panel on screen, cannot be seen: the session stays `authenticated`. Sign out first, or call `queryClient.clear()`.
- A guest who signs in and keeps the id has to press "Send again" for what was not delivered yet. One who gets another id loses what was not delivered yet, also when the guest's account is merged into the new one, because nothing here can tell a merge from another person. A host can wait for uploads (`uploading` on the lines of `useChatOutbox`) before the sign-in step.
- A message sent before any panel had a `viewerId`, in a chat that was then closed, stands as not sent for whoever opens the conversation next: nothing tells whether that is the same person. It is not posted unless that person presses "Send again". Render the panel when `viewerId` is known. When its session is lost, such a message is removed.
- The reason of a failure is over the composer it was sent from. After coming back there is only the mark on the line.
- Text typed in a composer that stays mounted through a change of person stays in it.

Size, measured: index 25.14 KB, default skin 50.23 KB.
