---
"@stapel/chat-react": minor
---

A message stays with its conversation, and is one message however often it is sent.

**Upgrade.** Nothing to change in host code, with the exceptions in the list below and one for types: `CHAT_WS_ERRORS.attachmentNotOwned` widens the `ChatWriteRefusal` union, so a `switch` that must be exhaustive needs a case for it. No exported type gained a required member. What a host sees without editing anything:

- `POST …/messages` carries `client_msg_id` in every request body. A mock or a test that compares the whole body needs `client_msg_id: expect.any(String)`; one that answers a send should answer a repeated key with the row it already stored, as the server does.
- `useSendMessage().variables` has `clientMsgId`. A failed send is in the mutation cache for five minutes (`gcTime`), as before. A delivered one leaves the cache at once, so a host that read delivered sends through `useMutationState` finds none.
- `MessageComposer`'s `error` is `null` once the message is delivered, discarded, on its way again, or cleared with the `QueryClient`, whichever control did it.
- An attachment's `meta_reason` is in `data-reason`; the element `chat-attachment-reason` is gone. A picture or clip with no link is a frame with a sentence, not a button. `attachmentSource` and `attachmentUrl` answer `null` for `meta_reason: "unknown_ref"`, whose link answers 404.
- Five new strings (en, ru, es): `chat.message.file_refused`, `chat.attachment.not_authorized`, `chat.attachment.unavailable`, `chat.attachment.gone`, `chat.attachment.processing`. A host with its own bundles adds them.
- Another `conversationId` starts `ConversationThreadPanel` and `MessageComposer` anew, with everything drawn inside them. `initialText` and `initialValue` are for the conversation they were given with; a new value given with another conversation seeds that one. The same text for another conversation needs a `key={conversationId}`.
- `StartDirectChat` and `StartCall` remount their children when the person or the subject changes, so state kept inside those children starts anew.
- A host that draws its own thread from the headless parts gets the key and the kept text; to show failed messages it draws `useChatOutbox`.

**Affected versions: up to and including 0.30.1.** In them a host that shows one conversation after another in the same mounted component could have content of one attributed to the other. Update to this version; that needs no change in host code. A `key={conversationId}` set as a stopgap may stay, it costs nothing.

**What changed**

- What is started in a conversation never reaches another one, in the components and in the hooks: messages, files, recordings, drafts, edits, older history, read markers. A message that was sent, or failed, stays with its conversation; what was not sent yet is dropped when the conversation is left. `mutate` of `useSendMessage`, `useMarkRead` and `useLoadOlderMessages`, and the `socket` of `ConversationThread`, belong to the conversation of the render they were taken from. Used after it has changed, `mutate` sends to its own conversation; `socket` writes nothing and answers `sent: false`. Leaving a conversation ends a recording and releases the microphone at once.
- `StartDirectChat`, `StartCall` and the leave and rejoin controls stay about the person or conversation they were pressed for.
- The error over the composer goes when the message is delivered by a retry, or discarded.
- One key per message, from its first attempt until it is confirmed: a lost answer followed by a retry is one message. The query library's retries, a resume after the network returns, "Send again", and a repeat over REST of a message that left over the socket (pass its `clientMsgId`) all send the same key. A key never carries two messages: changed text or another file is a new message under a new key, and when a key the host brought turns out to hold clearly another message, the send counts as not sent, the text is kept, and sending again takes a new key. A text the server only writes down differently is delivered. A live row and its pending line are one bubble.
- `attachment_not_owned`, the socket's refusal of a file, has a sentence: `chatSocketRefusalKey` answers `chat.message.file_refused`.
- A message delivered while the thread is loading is on screen once the thread has loaded.
- Without `clearOnSubmit` a delivered message leaves the composer part by part, also when the thread shows it because its answer was lost: the text while it is the text that was sent, and the files that were sent. Other words and files added since stay, and are the next message. The quote is the host's `replyTo`; close it in `onSubmit`.
- An attachment without a link says why in words, in every language, and no server code is drawn.
- A document tile fits its bubble on a 320 px screen.
- New exports: `useChatOutbox`, `attachmentNoticeKey`; `clientMsgId` on `SendMessageVariables`, `unsent` on `MessageAttachments`, `CHAT_WS_ERRORS.attachmentNotOwned`.

Works with stapel-chat `>=0.18 <0.22`; no server change is needed.

**Known limits**

- A message that is not delivered lives in memory. A page reload forgets it; one that did reach the server is in the history.
- A message that failed is kept for five minutes, the newest one of an open screen for as long as the screen is open, and at most 100 per `QueryClient`. A message still waiting for the network has no such limit.
- Unsent messages are not tied to a person: in a thread with messages a failed one is drawn for whoever has the screen open, and the text in a composer that stays mounted stays in it. On sign-out unmount the chat screen and clear the `QueryClient` (`queryClient.clear()`, or `purgePersistedCache()` of `@stapel/core`).
- In a thread without messages a message that was not sent is not drawn, as in earlier versions: the reason is over the composer, and the line is there once the thread has messages. A location is the exception, also as in earlier versions: that it failed is not shown until the thread has messages.
- An unsent draft, a message whose file is still uploading and a recording in progress are dropped when the conversation is left, in every arrangement.
- Editing a message whose answer was lost and sending it again can leave two messages: the first may have been stored.
- A browser suite does not cover this; it was looked at in Chrome only, against a stand-in server, and the socket path is tested against a socket double.
