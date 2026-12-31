# @stapel/chat-react

## 0.33.1

### Patch Changes

- a3b8d70: A reply quoting a system line that is loaded in the thread showed the line's
  code, ids included. The quote now says what the thread and the conversation
  list say: the host's `slots.systemLine` words, then this package's, then
  "System message" for an unknown code (prose as written). Seen in the tagged
  releases 0.26.0 through 0.33.0.

  For a host drawing quotes itself: `chatQuote` of a system line now has an empty
  `text` and carries the body in `systemBody`; `chatQuoteLine` words it, and takes
  an optional fourth argument (`ChatQuoteWords`) with the host's `systemLine`, the
  conversation and `nameOf`.

- 5e5130f: A sent file arrives with its name and size. Before, the send carried only
  `{key, type}`, so the receiver saw an unnamed document: files added through
  `useAttachmentDraft` / `MessageComposerBag.attachments` in
  `@stapel/chat-react` 0.19.0 through 0.33.0, and files sent with
  `MessageComposerBag.sendFiles` (the default skin's attach menu) in 0.32.0 and
  0.33.0. The `name` and `bytes` the uploader answers in `descriptor` are sent,
  else the chosen file's own. Voice messages are sent as before.

  The type of `AttachmentDraftBag.payload` gains optional `name` and `bytes`.

  Hosts have nothing to do. Messages already sent stay without a name.

## 0.33.0

### Minor Changes

- c59fe6c: The last line of a conversation in the list says what the message was.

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

### Patch Changes

- 959479a: Pressing play on a video message keeps the player the size of its poster.
  Before, in Chromium and WebKit, a video message without a caption collapsed to
  an empty 2x2 bubble while the file played; with a caption or a quote the player
  shrank to the width of the longest word, and several clips in one message
  collapsed the same way. Affects `@stapel/chat-react` 0.26.0 through 0.32.0.

  Hosts have nothing to do.

## 0.32.0

### Minor Changes

- 33ea2d0: A picture, a file or a voice message that was sent arrives, wherever the person goes meanwhile.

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

### Patch Changes

- 79678b6: A voice message or a video that stops loading is tried again, and a poster shows when the site and the API are on different addresses.

  **For a person**

  - If a voice message or a video fails to load, the player asks for it once more and goes on from the same second, at the same speed. After a pause it waits for "play".
  - If it fails again, the message says "This file could not be played here" and offers the file to download. A file in a format the device cannot play ends the same way.

  **For a host**

  - Nothing to change in host code. A poster or a picture address that the server sends as a path (`/media/…`) is now resolved against the origin of the runtime's `baseUrl`, as `href` already is. With the site and the API on two origins such posters and pictures were requested from the site. Absolute addresses are used as they are; without a mounted runtime nothing changes.
  - `attachmentToImage(attachment, base?)` takes the base as a new optional argument; `attachmentSource` and `attachmentUrl` apply it to the addresses of `variants` too.
  - A local file (`blob:`, `data:`) is never requested again.
  - One new string (en, ru, es): `chat.attachment.play_failed`. A host with its own bundles adds it.

  **Known limit**

  - The retry starts when the browser reports a media error. A browser that keeps waiting instead of reporting one is not retried; in a test with WebKit, a link that expired in the middle of playback did not raise an error, so the player is not reloaded there. Safari itself, on a Mac or an iPhone, was not tested.

## 0.31.0

### Minor Changes

- 90b4d64: A message stays with its conversation, and is one message however often it is sent.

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

## 0.30.1

### Patch Changes

- fca3e58: Upgrade: `ChatErrorCode` gains two members, so a host's own exhaustive `Record<ChatErrorCode, …>` needs entries for them. Nothing else to change.

  The pair declares stapel-chat `>=0.18 <0.22`. Between 0.20 and 0.21 the endpoints and their bodies are the same; the error catalog adds `error.400.expected_account_invalid` and `error.409.account_mismatch`, with English, Russian and Spanish texts.

## 0.30.0

### Minor Changes

- e4fe2e4: Pairs stapel-chat 0.20.0 (workspace boundary, disabled conversation kinds).

  ### Upgrade

  - **Backend range: `>=0.18 <0.21`** (was `>=0.18 <0.19`). Nothing changes on the wire for hosts on older backends.
  - **New texts** (en, ru, es): `error.403.chat_workspace_boundary`, `error.403.chat_kind_disabled`, `error.503.chat_workspaces_unavailable`, `error.400.chat_too_many_participants`, and `chat.transport.degraded.workspace_boundary` for the kick of that name. A host with its own bundles adds them.
  - After a send, edit, delete, hide or unhide refused with one of the two 403 codes, the conversation is read again and the composer follows the server's `can_post`. A direct thread across a boundary still answers `can_post: true`: the composer stays and the refusal is shown.
  - The default thread now shows a refused edit or delete (any code, on every backend); before, both failed silently. A failed line in a read-only thread states its error.
  - `ChatCapabilities`: `workspace_boundary`, `disabled_kinds_readable`, and the fields 0.19 added (`max_group_participants`, `blocks_enforced`, `direct_message_push`, `viewing_lease_s`) are optional, because older backends omit them.
  - **Compile-time break for TypeScript hosts:** conversation `kind` and `membership` (responses and request bodies), message `kind`, participant `role` and `ChatCapabilities.chat_kinds` are now string unions, as the 0.19 schema declares them. Code that puts a plain `string` into one of them (creating a conversation with a computed `kind`, hand-built fixtures) or compares one with another literal needs to narrow it. Nothing changes at runtime.
  - Socket writers: `CHAT_WS_ERRORS` gains `workspaceBoundary` and `kindDisabled`, `CHAT_KICK_REASONS` gains `workspaceBoundary`, and `chatSocketRefusalKey(code)` gives the i18n key for a refusal that has one.

## 0.29.0

### Minor Changes

- 38bb733: Links with other schemes are shown as text. `attachmentUrl` returns an address for a link; use `attachmentSource` for a media source. Requires `@stapel/core` 0.39.0 or newer.

## 0.28.0

### Minor Changes

- d948780: The default composer follows the composer keymap: Ctrl+Enter and ⌘+Enter now insert a line break at the caret instead of sending (Enter still sends, Shift+Enter still breaks the line, now at the caret through the same code path). On a touch-only device with the on-screen keyboard up, Enter is a new line and the send disc sends. The attach preview's caption field takes the same keymap, so Enter there is Send. The keymap is re-exported from the main entry (`composerKeyAction`, `enterSends`, `breakLine`, `handleComposerKeyDown`, `isImeKey`, `SOFT_KEYBOARD_THRESHOLD_PX` and their types) for custom composers. The `@stapel/core` peer floor rises to `>=0.37.0` (the release that ships the keymap).

## 0.27.0

### Minor Changes

- 9bed84c: Follow stapel-chat 0.18.0. A reply's quote is drawn from `MessageResponse.reply_preview` when the original is not loaded (author, text, attachment kind and thumbnail, deleted, hidden or moved as of the read) instead of "Earlier message"; a loaded original still wins. New `useChatCapabilities` (`GET capabilities`: attachment and activity registries, limits, edit window) and `useChatMessage` (`GET` one message by id), with the `ReplyPreview`, `ChatCapabilities`, `ChatAttachmentTypeInfo` and `ChatActivityStateInfo` types.

## 0.26.1

### Patch Changes

- 7d04def: A loaded thread stays on screen when a later read of it fails. The thread's refetch is its poll; a failed tick used to turn the whole conversation into the error arm (and a jump in progress into "Couldn't reach that message") until a later tick succeeded. The window now stays, the socket stays enabled, and the next tick asks again. The error arm is for a thread that never loaded.

## 0.26.0

### Minor Changes

- 4e31f67: Nothing is sent without a confirm step. A picked or captured picture opens full size with a caption field, Cancel and Send; a clip shows its first frame, a document its row, each with Cancel and Send. Send stages the files, puts the caption in the box and posts the message the moment the uploads settle. An image editor plugs in through `renderImageEditor?: (props: { source: File; onDone(result: { blob: Blob; edit: unknown }): void; onCancel(): void }) => ReactNode` on the thread and split panels; the Edit button exists only when it is passed, and the edited blob is what uploads.

  Location sharing for stapel-chat 0.16.0's `LOCATION_ATTACHMENTS`: `<ConversationThreadPanel location>` (`true`, or `{ getPosition }`) offers a Location item in the attach menu only while `@stapel/permissions-react`'s host is mounted; the ask runs the `chat.share_location` scenario (its rationale sheet first; straight through when already granted), then a map preview, then the message carries `{type: "location", lat, lon, accuracy_radius_m?, title?}` with no key. A received point draws as a static map composed client-side from OpenStreetMap raster tiles (zoom 14, a centre pin, the credit), with no map service and no permission; a tap opens `geo:` on Android, otherwise Yandex Maps in a Russian interface and Google Maps elsewhere. Tiles, attribution, zoom and the link builder are overridable through `map` / `ChatMapProvider`. Attachments with `key: null` are now read (a location is not a CDN object); `AttachmentMedium` gains `"location"`. New exports: `readLocation`, `locationDescriptor`, `pointFromPosition`, `LOCATION_ATTACHMENT_TYPE`, `LOCATION_TITLE_MAX`, `attachmentIdentity`, the map helpers (`tilesAround`, `worldPixel`, `mapLinkFor`, `defaultMapLink`, `geoUri`, `geoUriHandled`, `DEFAULT_MAP_TILE_URL`, `DEFAULT_MAP_ZOOM`, `MAP_TILE_SIZE`), and from `/default` `ThreadComposer`, `PillComposer`, `AttachPreview`, `LocationTile`, `StaticMap`, `ChatMapProvider`, `useChatMapOptions`, `useSendWhenSettled`, `CHAT_LOCATION_SCENARIO`.

- e889391: Attachment tiles drawn as a messenger draws them. Pictures, clips and map points make an edge-to-edge media bubble (1px inset, the stack takes the bubble's corners and squares its bottom off above a caption, the time and ticks on a translucent badge); a picture is at most 240 wide with its box clamped to 0.6..2 and goes through `@stapel/image` (variant from slot x DPR), several stack 2 apart. A clip is its poster with a play disc and the length in a chip; the `<video>` mounts only on the tap. A voice note is a 40 play disc, the waveform with its playhead and the length under it, 200 wide, with the bubble's time on the same line. A document is one row that downloads through `href` (`<a download>`): a 40 type disc with the extension, the name cut in the middle so the extension always shows, and the size. New export from `/default`: `isMediaAttachment`; `MessageAttachments` takes `inBubble` and `captioned`.
- 0bea240: The default skin fills the picture preview's edit seam with `@stapel/image/editor`'s `<ImageEditor>`, imported lazily so the editor is fetched the first time Edit is pressed and stays out of the chat bundle until then; an unchanged result hands back the source. `renderImageEditor={null}` takes the Edit button away, a host's own slot replaces the default. New export from `/default`: `defaultImageEditor`. The `@stapel/image` peer floor rises to `>=0.5.0` (the release that ships `/editor`). The size budgets move with measured figures (see `size-limit`).
- 1d21086: The default thread draws a messenger: bubbles with an 18 radius, 6 toward a grouped neighbour and a tail on the last line of a run; the reader's lines on the accent-tinted surface and the other side's on the raised one; the time, the edited mark and the ticks (sent / delivered / read from the participants' markers) inline at the end of the last text line; day chips with a floating copy while scrolling; 2 between lines of a run and 6 between runs. A right-click opens the message actions at the pointer and a long press opens them as a sheet (reply, copy, edit and delete for the author); a double click, a double tap or a swipe toward the start edge replies, and the quoted line is drawn in the bubble and jumps to the original.

  A send now empties the box at once and stays on screen as an outgoing line — a clock while it is in flight, an error mark with "Send again" / "Discard" when it fails — drawn from the send mutation's own state.

  Headless additions: `threadLayout`, `messageReceipt`, `dayKeyOf`, `dayLabelKind`, `DEFAULT_GROUP_GAP_MS` and their types; `useEditMessage` / `useDeleteMessage` (`PATCH` / `DELETE …/messages/{id}`, folded in place) and `ChatApi.editMessage` / `deleteMessage`; `chatQueryKeys.send(conversationId)` as the send mutation's key; `<MessageComposer replyTo clearOnSubmit onSubmit>` and `bag.reset()`; `SendMessageVariables.descriptors` (local only, never sent).

- da18845: The default composer is a messenger row: an attach disc, a pill holding the text (up to five lines) with the send disc inside it, and the microphone outside — the mic while the field is empty, the send disc as soon as there is something to send. Above the row: the reply / edit strip (accent bar, optional thumbnail, close), then the staged attachments. Enter sends and Shift+Enter breaks a line; editing a line puts its text in the box and Save sends `PATCH …/messages/{id}`. The character counter appears only near the cap. The attach disc opens a menu anchored to it on pointer / wide layouts and a bottom sheet on narrow touch screens: Photo and Video through the system camera (`<input capture>`, touch devices only), Gallery, File. New export from `/default`: `AttachMenu`.
- 53ed77d: Regenerated against stapel-chat 0.16.0 (contract `>=0.16 <0.17`). `Attachment` now carries `lat`, `lon`, `accuracy_radius_m` and `title`, and its `key` is `string | null`; `readLocation` reads those generated fields directly. `LocationDescriptor` is now the location member of the generated `SendMessageRequest["attachments"]` union, and the new `SendAttachment` export names one item of that union; `useSendMessage`'s `attachments` takes the keyed and location members and sends them without a cast. The schema also narrows `access_mode`, `state` and `preview_reason` to their enums. The Location item is still offered only when the host passes `location`: stapel-chat has no runtime capabilities endpoint, so `LOCATION_ATTACHMENTS` cannot be read from the client.
- 1333e54: Replies. A quote always shows its author and a content line: the original's text on one line, or for a wordless original its kind with the detail it has — "Photo", "GIF", "Video 0:42", "Voice message 0:14", the file's name, the location's title (or "Location"), "3 photos" / "2 attachments" for several — with a thumbnail for a picture or a clip through `@stapel/image`. A deleted, hidden or moved original says so; one not loaded says "Earlier message", and one the history was paged to its start for says "Message unavailable" and stops being a control. The reply strip above the composer shows the same content. Pressing a quote scrolls to the original and flashes it (about 1.5 s); an original older than the loaded window is reached by loading older pages (at most 30, with a "Finding the message…" note and a stated stop when it is gone or a page fails). `focusMessageId` on `<ConversationThreadPanel>` and `<ConversationSplitPanel>` opens a thread on one message with the same jump and flash, in every conversation kind. New in the main entry: `chatQuote`, `chatQuoteLine`, `useMessageJump`, `MESSAGE_JUMP_MAX_PAGES`, `attachmentClock`. Fixes a reply to a single-attachment message quoting a generic word (or only its author), and adds the missing way to open a thread on one message.
- b14a65f: The composer's microphone runs the messenger voice gestures. Touch / pen: press to record, release to send; slide 96 toward the start edge to cancel, slide 80 up to lock (a lock badge rides above the mic while held). Mouse: a click starts a locked take and a click on the mic sends it; the keyboard toggles it with Space / Enter and Escape cancels. While recording, the pill becomes a bar with a blinking dot and an `m:ss.cs` timer. A take under 300 ms is dropped and the hint is shown; the length limit, or leaving the page mid-take, keeps a draft to play, delete or send — never an auto-send. A sent take is staged as `audio` and the message is posted the moment its upload settles. `VoiceAttachButton` stays exported for custom composers. New exports from `/default`: `useVoiceComposer`, `recordingClock`, `DEFAULT_VOICE_MAX_MS`.

### Patch Changes

- 1d83c07: Attachments open at the wire's stable `href`. `attachmentUrl(attachment, base?)` now prefers the module's non-expiring link (resolved against the chat API's origin) over the ladder's signed URL, so a document row gets its download link instead of "no link", and a video or voice clip plays through a URL that does not lapse while the thread is open. New export `resolveAttachmentHref(href, base?)`.
- 1f54e27: The composer, the attach menu and the location tile load the composition's stylesheet themselves, so a thread with no messages yet is styled too. A picture or clip frame states its own width (a bubble sized to its content had none to lend), the static map is placed from its centre so a narrow bubble still shows the pin over the point, the location preview has a width, and the slide-to-cancel words slide inside a clipped lane instead of over the timer. New catalogue demo `chat.thread-composition`.

  One message is one bubble: a message with words and pictures draws the stack on top (inset 1, corners one less than the bubble's) and the words as a caption under it; the bubble is as wide as its media and the caption wraps to it, and a quote above the media never widens it. A lone file carries its time and ticks at the end of its size line (`MessageAttachments` gains `meta` for that). While a recording is on screen it owns the composer row (the attach disc steps aside); the held hint lane ends before the grown, sliding mic disc and fades out at its end (and at its start while sliding) instead of running under it. The lock badge sits on the overlay surface with a border, in light and dark.

## 0.25.0

### Minor Changes

- a2438c6: The notification ask moves onto `@stapel/permissions-react` (new peer). It is still an inline line at the first message exchanged, with the same props and test ids, but its cooldown is now the layer's stored 24 h one rather than per mount, and a refusal evolves: the browser's "no" turns the line into where-the-switch-is copy, a later showing adds "Don't show again" (`chat.notify.never`, en/ru/es). A browser that already refused sees that sentence once at the value moment, never an Allow button that cannot work. `CHAT_NOTIFY_SCENARIO` is exported for hosts that want to read or reset it.

## 0.24.1

### Patch Changes

- 056edc6: Regenerated against stapel-chat 0.15.1, stapel-posts 0.2.2 and the stapel-core 0.100.0 catalog: the error bundles gain `error.403.delegation_scope` in en/ru/es. chat-react's test suite now proves a mid-socket 4401 renews the token, reconnects and resumes from the last seq seen.

## 0.24.0

### Minor Changes

- 4c75cb3: Follow stapel-chat 0.15.0 (contract pin moved, schema and errors regenerated). Rooms: `useUpdateConversation` (`PATCH /conversations/{id}`), `conversationWriteState` / `conversationWriteNoticeKey` from `state` and `can_post`, list filters `rooms: { hidden, pinned, membership, subject, subjectType }`, and the `chat.room.updated` / `chat.inbox.room_updated` signals applied into the cached conversation and list rows (signal kind `room`). Moderation: `useHideMessage`, `useUnhideMessage`, `useMoveMessage`; socket payloads read `hidden`, `hidden_at`, `moved_to`, `moved_from`; a hide, a move and an unhide re-delivery are applied in place as revisions; `chatMessageState` / `chatMessageNoticeKey` name the row. The inbox line says "Message hidden" for `preview_reason: "hidden"` instead of "Attachment", and the default bubble draws a notice instead of an empty box. `mentionIds` on send (REST and socket). Socket refusals `write_forbidden`, `room_closed`, `hidden`; kick reason `access_revoked` carried as `degraded.kickReason` with its own sentence; system lines for room close/reopen. Eight new error codes with ru/es texts.

## 0.23.3

### Patch Changes

- 0d13830: Schema types regenerated against stapel-chat 0.14.1: `next_anchor` / `prev_anchor` on the conversation list are an opaque `string` (was `string | number`). The message history anchor is unchanged; `anchorValue` still accepts both.

## 0.23.2

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.23.1

### Patch Changes

- 90f23b5: Contract pin to stapel-chat 0.11.0 (wire unchanged). Tests pin the close-code behaviour against stapel-realtime 0.2.3's periodic re-authorization: a 4403 on a long-open socket is a named `forbidden` refusal that is never retried, and a 1011 from a failing authorizer reconnects.

## 0.23.0

### Minor Changes

- 3152054: cdn-react: an image upload target names its asset type (`{ kind: "image", assetType }`), and every upload hook and component takes its target explicitly. The generic intake used to store an untyped image under whatever type came first, so gallery photos could land as avatars and miss the per-type policies (sizes, watermark). Contract moves to stapel-cdn >=0.28, which refuses an untyped image with `error.400.image_type_required` (localized in ru/es).

  chat-react: `useCdnAttachmentUpload({ imageAssetType })` stores pictures and GIFs as `chat` by default (`DEFAULT_CHAT_IMAGE_ASSET_TYPE`); the type must be in the deployment's `ASSET_TYPES`. Requires @stapel/cdn-react >=0.8.0.

## 0.22.0

### Minor Changes

- A page anchor can be a number.

  stapel-chat 0.10.1 types `next_anchor` / `prev_anchor` on both paginated
  envelopes as `string | integer`: the anchor is the raw value of the ordering
  field, a timestamp for the inbox and a `seq` for a thread. The pair typed it
  `string`, which was one numeric ordering away from handing a number to string
  code. The generated members are `(string | number) | null`, and the anchor is
  normalized to the decimal string the query parameter carries in one place
  (`anchorValue`), so `ChatThreadWindow.olderAnchor` and the inbox's page param
  keep the type they had. A string anchor is unchanged.

## 0.21.0

### Minor Changes

- 08527b0: Voice messages — the audio hole is closed, both ways.

  `ComposeAttachments.tsx` used to carry a header titled "the audio hole": the
  recorder existed (`@stapel/cdn-react`'s `useMediaRecorder`), stapel-cdn had no
  audio intake, and so this pair shipped no voice control rather than one that
  refused, with `STORABLE_ATTACHMENT_TYPES` saying so. stapel-cdn 0.21.0 mounts
  `POST /upload/audio/` and `@stapel/cdn-react` 0.6.0 reaches it, so the peer
  floor moves to `>=0.6.0` and the map gains its one line — `audio` is stored.

  **Compose.** `<VoiceAttachButton>` is cdn-react's `<VoiceRecordButton>` with
  its take wrapped as a `File` named from the container the engine chose (the
  extension the audio intake reads) and handed to the draft as an `audio`
  attachment — `draft.add` with `{type: "audio"}`, the option
  `useAttachmentDraft` has carried since 0.19.0. From there it is a chip like
  any other: the step named while it goes, remove and retry, the send blocked
  until it is stored, `{key, type: "audio"}` on the wire. The chip says «Voice
  message» rather than the timestamped filename it is stored under. Nothing in
  the headless entry moved; a host that wired `upload={useCdnAttachmentUpload()}`
  for photos has wired voice too.

  The control is behind `<ConversationThreadPanel voice>` (and
  `<ConversationSplitPanel voice>`, forwarded) — `true` for the defaults, or
  `{maxMs, interaction: "hold"}` — because a microphone in a thread is a
  product decision, not a consequence of being able to attach a file. It draws
  nothing without `upload`, for the reason the pickers draw nothing.

  **Read.** The voice arm of `<MessageAttachments>` is a player now: a row whose
  height is reserved (`VOICE_ROW_MIN_HEIGHT_PX`) before the strip, the length or
  the playhead arrives; play/pause as one control with `aria-pressed`; a playhead
  drawn over the CDN's waveform from the element's own `timeupdate`, with the
  server's measured length as its denominator — or the element's decoded one for
  a clip nobody measured, so the «not measured» sentence stays until the clip
  actually plays; and the elapsed clock beside the total while it plays. One new
  key, `chat.attachment.progress`, in en/ru/es.

  **Inbox.** The row's glyph for a voice note was already there — one mark per
  type from stapel-chat 0.10.0's `attachment_types`, since 0.20.0 — so nothing
  moves; `test/inboxAttachmentMarks.test.tsx` keeps pinning the microphone mark.

  Tests (`test/voiceMessage.test.tsx`, 12) drive both ends over a mocked wire:
  `useCdnAttachmentUpload` routes an `audio` attachment to `POST /upload/audio/`
  with the recorded blob's own MIME and hands back `audio/<hash>`; two presses of
  a fake engine put an `audio` chip on the draft and, through the REAL uploader,
  an `audio/<hash>` on the message that leaves; the bubble's playhead follows
  `timeupdate` against the measured length and falls back to the decoded one;
  the microphone is drawn only behind `voice`, and only with `upload`. 481 tests
  in the package.

## 0.20.0

### Minor Changes

- aab68ca: An inbox row says WHICH kind of attachment, not just "some".

  `preview_reason: "attachment"` is one word that is true of every attachment and
  descriptive of none, so a photo, a voice note and a PDF all drew the same
  paperclip. `model/previews.ts` said so in its own doc comment and named the
  missing upstream field as the thing that would make five marks possible.

  **stapel-chat 0.10.0 ships it**, and the manifest moves `>=0.9 <0.10` →
  `>=0.10 <0.11`: `LastMessageResponse.attachment_types` (the DISTINCT types the
  last message carries, in order of appearance) and `attachment_count` (the
  TOTAL), computed from the message's own stored descriptors inside the query the
  list already runs. No CDN call per row — the same batch discipline that keeps
  this pair from describing a bubble.

  `inboxPreviewMarks(last)` is the new rule: one glyph per distinct kind —
  image/gif → picture, video → film, audio → microphone, file → clip — capped at
  three, plus the `+N` for whatever the marks do not already stand for
  (`count - glyphs.length`, so six photos read "picture +5" and not "+6", which
  would count the one the mark is showing twice). The registry is OPEN on both
  sides, so the table is explicitly **not an enum**: a type this build has never
  heard of draws the generic clip rather than vanishing off the row.
  `inboxPreviewGlyph` is kept for hosts drawing their own row and now answers the
  first of those marks.

  A **captioned** photo draws its caption AND its mark, which is why the marks are
  read off `attachment_types` rather than off `preview_reason` (that field only
  ever spoke for the wordless case). In that arm — and only there — the strip
  enters the accessibility tree as `role="img"` with the "Attachment" label,
  because the sentence beside it no longer says so; where the sentence does say
  it, the strip stays `aria-hidden` rather than making a reader hear the same fact
  twice.

  A **tombstone** draws its own mark and nothing else, and the rule checks
  `preview_reason` rather than trusting the list to be empty: a withdrawn message
  must not announce what it had, whichever half of the wire is answering.

  A server OLDER than 0.10.0 sends neither field, and **absent is not empty**: the
  row keeps the single generic clip it drew before, exactly where it drew it. A
  blank strip there would be this pair reporting "nothing attached" about a
  message it cannot see inside — a rollout lags its pair every day it runs.

## 0.19.1

### Patch Changes

- c8a1302: The identity disc gets an edge, so it reads as a disc rather than as two letters floating beside a name.

  The disc is 1.04:1 against a pale page at its worst — a pale tint on a pale
  ground has almost no luminance contrast, which the module said out loud when it
  shipped and declined to paper over. The initials carry the identity at 8.4:1;
  what was missing is the boundary that makes the thing an avatar.

  `IdentityTint` now carries a third colour, `border` — the family's own
  {@link IDENTITY_TINT_EDGE_SHADE} (shade 4), between the disc (2) and the ink
  (10): a border darker than the letters reads as a ring somebody drew on
  purpose, and one lighter than the disc is invisible by construction.

  **It is a hairline, not a ring, and the measurement says why.** Against the
  page, worst family of thirteen, both algorithms: shade 4 is 1.13:1 light /
  1.42:1 dark, shade 5 is 1.21 / 1.76, shade 6 is 1.38 / 2.23, shade 7 is 2.08 /
  3.46. None is a 3:1 boundary — and that is the wrong bar rather than a failure
  here, because the design system's OWN hairlines measure 1.14 / 1.40
  (`colorBorderSecondary`) and 1.41 / 1.83 (`colorBorder`) against the same
  ground. Shade 4 is exactly the weight of a normal border in this system. Shade
  7 would clear 3:1 in the dark algorithm only, and draws an outlined badge.

  **It costs no geometry**, which is the other reason it is safe to add
  everywhere at once: antd's `<Avatar>` already reserves `border: 1px solid
transparent` and sizes itself `box-sizing: border-box`. Measured in headless
  Chromium over 26 rendered discs in both themes, every box is still exactly
  40x40 or 72x72, the border computes to 1px, and the initials still fit and sit
  centred on both axes in all 26 — with the ink-on-disc ratio unchanged at 9.27:1
  light and 10.44:1 dark for those keys.

  Both surfaces that draw a person read the same third colour, so the seller
  line, the seller page, the listing page's seller block and the chat inbox grow
  the same edge in one release.

## 0.19.0

### Minor Changes

- 925f4ec: Attachments: the contract stapel-chat has been sending for five minors finally
  has a reader.

  Contract `>=0.8 <0.9` -> `>=0.9 <0.10` (pin bumped to stapel-chat v0.9.1).

  **Read.** `MessageResponse.attachments[]` is decoded and drawn by MEDIUM, and the
  medium is the registry `type` — which is the CDN's own kind name, one vocabulary
  by construction since 0.9.0 — never a sniff of the mime or the extension. Four
  arms: image/gif through `@stapel/image` over the ladder with `preview_b64` as the
  blur placeholder and a lightbox on tap; video as the CDN's poster plus a native
  player at `preload="none"`, so a thread with six clips does not pull six videos to
  draw six stills; audio as the rendered waveform (which for a voice message IS the
  render), one play control and the length; file as its extension, name and size.
  An unknown type is drawn as a document rather than dropped — the registry is OPEN
  and a thread that silently lost a sticker would be lying about what was said —
  and one unresolvable ref costs the message nothing, `meta_status` / `meta_reason`
  saying which of "still generating" and "this deployment has no ffmpeg" it is.

  **No layout jump, which is the whole claim.** Every box is reserved before
  anything loads: the measured `aspect`, then `width/height`, then the shape
  `preview_kind` implies — known from `type` alone, so known while the preview is
  still null — and then deliberately NOTHING for a still with no geometry, because a
  photograph can be any shape and a guessed box has to jump twice.

  **No describe request, ever.** stapel-chat resolves every key through one
  `cdn.describe_many` inside the query that fetched the page, so descriptors arrive
  WITH the thread; a bubble that asked per attachment would undo that batch. The
  socket path needs no N+1 either: it carries raw stored descriptors rather than
  rendered ones, and `flows/freshness.ts` already collapses a burst of frames into
  ONE refetch of the window.

  **Write.** `useSendMessage` sends `attachments: [{key, type}]`. `useAttachmentDraft`
  is the pending list — per-file step, abort handles and object URLs kept out of
  state, remove and retry — and it takes the upload as a SEAM rather than an import,
  so the headless entry pulls no other pair's client into a bundle that only wanted
  to read a thread. `/default` supplies `useCdnAttachmentUpload()` over
  `@stapel/cdn-react` (both it and `@stapel/image` are OPTIONAL peers, reached only
  from the opt-in subpath). A composer with no seam reports `attachments: null` and
  draws NO control, because a paperclip over a picker whose files can never be
  stored is the "visible but does nothing" shape this pair refused attachments over
  in the first place. An attachment IS a message: an empty box with a stored photo
  may be sent, which is the server's own shape for one.

  **Inbox.** A wordless row carries a mark before its sentence instead of the bare
  word "Attachment". One mark and not one per type, because `LastMessageResponse`
  deliberately carries no attachments — recorded upstream rather than guessed at.

  NOT in this release: a voice control. `@stapel/cdn-react` records a webm/opus clip
  today, and stapel-cdn has the entire audio write side — the `Audio` model, the
  storage, the `post_save` that queues the waveform, `audio/<hash>` refs, the
  describe branch, `ALLOWED_AUDIO_EXTENSIONS`, `MAX_AUDIO_SIZE` — and **no HTTP
  intake**, so nothing in the fleet can turn that Blob into the key the `audio`
  attachment type needs. Routing it through `POST /upload/file/` was refused: it is
  a 400 today, and a deployment that widened the allowlist to make it pass would get
  a `file/<hash>` ref with no waveform and no duration ever. One line in
  `ComposeAttachments.tsx` when the intake lands; `useCdnAttachmentUpload` already
  refuses the type by name so an early wiring learns which seam is missing.

  452 tests (was 425).

### Patch Changes

- 3dc36ed: The inbox's faces wear the same disc as every other surface.

  `<CounterpartyAvatar>` is this package's own avatar — the other three surfaces a
  classified draws a person on go through `@stapel/profiles-react`'s
  `<PersonAvatar>`, and the two components may not import one another. Both now
  read `useIdentityTint` from `@stapel/tokens-antd/skin`, so one person is one
  colour across the inbox, the seller page, the listing page's seller block and a
  result card's seller line. Keyed on the counterparty's id, so a rename does not
  repaint them, and only where there is exactly one counterparty — the same
  condition the initial itself is drawn under.

  The background it replaced was `colorFillQuaternary`: a TRANSLUCENT fill, which
  has no luminance of its own and therefore no contrast ratio that can honestly be
  claimed for it — it is whatever is behind it. The disc is opaque by
  construction, which is what makes the number below a number. Measured in
  headless Chromium with both operands read as computed styles off the rendered
  nodes: worst **8.40:1 in light and 10.33:1 in dark**, against a 4.5:1 bar.

  The UNKNOWN arm — a conversation whose people this deployment cannot name — is
  deliberately left as it was, neutral and untinted: a colour is an identity, and
  there is nobody to identify.

  The `@stapel/tokens-antd` peer floor rises to `>=0.20.0`, the release that
  carries `useIdentityTint`.

## 0.18.1

### Patch Changes

- 5c3c637: The desktop inbox's empty right pane is a pane, and the divider between the two
  runs the full height.

  Measured by the reviewers at 1440: the thread pane was roughly 950 by 700 of
  nothing with a caption floating near its top, and the rule between the panes was
  a 130px stub stopping in mid-air while the list beside it ran about 330px
  further down.

  Both come from one declaration each. The grid is `align-items: start` — which is
  right, and stays: a short list must not stretch a long thread's card. But the
  divider is the thread pane's own border, so with nothing selected the pane was
  as tall as one `<Empty>` and the line was as long as the empty state rather than
  as long as the screen it divides. Only that pane now takes the row's height
  (`align-self: stretch`); the list beside it is untouched. And the empty state
  carried a top margin and nothing else, which in a pane that tall reads as a
  stray caption: it now stands in a box that centres it on both axes over the
  pane's whole height, with a half-viewport floor so the invitation is still in
  the middle of something when the list beside it is short.

  A host's own `empty` node is centred by the same box: where the right pane's one
  piece of content sits is a decision about this arrangement's layout, and this
  component is the one that makes those.

## 0.18.0

### Minor Changes

- chat-react: an inbox row's clock says what distinguishes it, not a full stamp

  The row's clock was `dateStyle: "short", timeStyle: "short"` — seventeen
  characters in Russian — and the cell it lives in is `flex: 0 0 auto`, so every
  one of them came off the counterparty's name beside it. On a 300px row a
  three-word trading name rendered as two letters and an ellipsis, to say a year
  the reader already knows.

  It is now the conventional inbox clock: today → the time alone, this year →
  day and short month, older → the short date. Each arm is still `Intl`, so it is
  the host locale's own order, separators and month names. `formatTime` on
  `<ConversationListPanel>` (forwarded by `<ConversationSplitPanel>`) hands a
  deployment the stamp, the locale and the moment, for an inbox that wants
  "2 hours ago" instead; `inboxClock` is exported so a host can build on the
  default rather than replace it.

  search-react: the phone toolbar's view switch is glyphs, and the pair folds as
  one unit

  At 390px the switch shared a line with the sort select, which holds a floor
  (the width of its own longest label) — so the switch was what gave, and its
  trailing option was cut mid-word behind the select's leading edge, with nothing
  on screen to say a control had been cut. Below the pane's phone breakpoint each
  option is now its glyph, named through `aria-label` from the same i18n keys the
  wide form prints; the compact sort select states its floor as a floor
  (`flex: 0 0 auto`, `min-inline-size: max-content`) instead of shrinking into
  its neighbour; and the two controls wrap as one group, so a short line breaks
  between them rather than through one of them.

## 0.17.0

### Minor Changes

- df257aa: `<ConversationSplitPanel listWidth>`: the desktop inbox's list rail is a
  proportion with a floor and a ceiling, not a constant.

  The rail was 360px flat, and a fixed rail is wrong at one end of the range it
  has to cover. Measured on a 1440 desktop of a client storefront: 360px of list
  beside 1040px of EMPTY thread pane, and inside the rail a 49px avatar, a 130px
  clock and a row menu left ~70px for the name, so a 22-character shop name
  arrived as its first five letters.

  The default is now `clamp(360px, 32%, 480px)` — the floor keeps the reference
  rail on a narrow laptop, the ceiling stops a 2560px screen spending a third of
  itself on previews, and between them the rail grows with the window. A host
  whose names are longer or shorter says so with `listWidth`, a number of pixels
  or any CSS length as written.

## 0.16.0

### Minor Changes

- ae128b6: A row's subject line becomes a seam, and a thread can open on the question
  somebody already chose.

  Two rows of the closing-wave comparison inventory, and a third that is already
  closed and is reported rather than rebuilt.

  **`<ConversationListPanel renderSubject>` — the row's own line, drawn by the
  host.** The strip under an inbox row already says WHAT the thread is about:
  the subject card's thumbnail, its title (a link to the listing, D420) and its
  price, read off the card stapel-chat inlines in the list response by asking the
  subject type's registered `card_function`. That covers every deployment whose
  provider serves the conventional fields, and it stops exactly where the card
  does — a provider answering a different shape, or answering nothing and leaving
  the envelope with the opaque `(subject_type, subject_key)` it always carries,
  left the row saying only who it is with. There was no way in: `slots.subjectCard`
  is the THREAD's pinned card and has never reached an inbox row.

  `renderSubject(conversation)` is that row's half. A render-prop and not a slot
  because a row is drawn for a CONVERSATION, not for a subject this pair could
  resolve: a host holding the catalogue needs the key, and the key is on the
  envelope. It is called for every row, including the ones with no card at all;
  its answer replaces the default one and `null` is an ANSWER — "this thread has
  nothing to show", never a quiet fall back to the card the host just declined.
  The indent stays this pane's, because that half is layout: whatever comes back
  sits in the row's text column as a SIBLING of the row control, since a link
  inside a `role="button"` is a control inside a control. Forwarded through
  `<ConversationSplitPanel/>` for the reason every other slot on it is — the
  arrangement mounts the list panel itself, so one deployment would otherwise
  draw two different rows for the same thread.

  No backend ask. The conversation envelope already carries the whole card
  inline, annotated for a page in the query the list already costs — a
  `subject_title` / `subject_summary` pair would be a narrower copy of something
  that is already there.

  **`<MessageComposer initialValue>`, forwarded as `initialText` through
  `<ConversationThreadPanel/>` and `<ConversationSplitPanel/>`.**
  `@stapel/listings-react` 0.30.0 put four canned questions above a listing's
  contact control and the press had nowhere to land: the text travelled in router
  state, the thread opened on an empty composer, and the person retyped the
  sentence they had just picked. This is the landing place.

  Two things it is not. It is not a controlled value — it seeds the state ONCE,
  at mount, and a later change is ignored, because a prop that kept writing into
  the box would overwrite what had been typed since, on a parent re-render
  nothing on screen caused. And it is not an INTERACTION: `pristine` stays true,
  so a seeded composer is as neutral as an empty untouched one and prints no
  refusal under words the product wrote. Nothing is sent — the person still reads
  it, edits it and presses send.

  **The unread/important chips: one is live, the other has no wire.** The inbox
  toolbar has carried an "Unread" chip since 0.11.0 and it is the SERVER's own
  `?unread=` (stapel-chat 0.8.2) rather than a client-side pass over
  `unread_count > 0` — it narrows the whole inbox instead of the pages this
  client happens to hold, so the chip and the badge on a row cannot disagree, and
  it is controlled-or-not (`unreadOnly` / `defaultUnreadOnly` /
  `onUnreadOnlyChange`) with copy in en/ru/es. Nothing was added for it. There is
  no `important` flag anywhere on the wire — not on `ConversationResponse`, not
  as a list parameter — so no chip was invented for one: a control that filters on
  a field the server does not have is a control that can only ever be empty. The
  upstream ask is a per-participant flag on the conversation envelope plus an
  `?important=` list parameter, in the shape `unread` already has.

## 0.15.0

### Minor Changes

- f650634: The composer says who is writing — a refusal for a visitor, a warning for a guest.

  `<MessageComposer>` had no mandate gate at all, while every other control in
  this pair has one. A walk of a listing page found the call control beside it
  stating "Sign in to call." and the composer — live, enabled, one gesture from a
  first message — saying nothing.

  Two arms, because they are two different facts:

  - `anonymous` is now BLOCKED with `chat.composer.blocked.sign_in`. `POST
/conversations/{id}/messages/` is `IsAuthenticated`, so the press bought a 401
    delivered after the click — the same refusal `<StartDirectChat>` moved in
    front of the click for the same reason.
  - `guest` is NOT blocked. An issued anonymous identity is authenticated and the
    send goes through; refusing it would overrule the server, and on a host that
    mints a guest to open the thread it would strand the person in a room they
    were let into. `MessageComposerBag.signInHint` carries
    `chat.composer.sign_in` instead — the account is browser-local, so the
    conversation is reachable from this device and no other until they sign in.
    The default skin renders it beside the send control, before the gesture rather
    than after it.

  `member`, `asking` and `unavailable` are unchanged: the last stays available
  because "we could not ask" is not "you may not". Both sentences ship in en, ru
  and es.

## 0.14.1

### Patch Changes

- dcac226: chat: report and block wait for the person they are about

  The thread's overflow menu opens on the FIRST paint — the trigger is in the
  header before `GET /conversations/` has answered — and until now it drew the
  host's `report` and `block` entries in that frame, with
  `ChatThreadActionSlotProps.counterpartyId: null`. The header has no
  counterparty yet at that moment (`ConversationThreadPanel.tsx` computes
  `others` off a conversation that is still `undefined`, so it hands `null`
  down), which means a person could open the menu and press "block" against a
  target this package had not read yet. A slot that takes `counterpartyId` as
  the subject of its call — which is what both peers' controls do — was being
  handed nothing to act on; a slot that guards on `null` was being asked to
  invent a disabled state this package never specified.

  **The entry is not drawn until there is a target.**
  `default/ThreadActionsMenu.tsx` builds the slot props once, or not at all: a
  `null` counterparty yields no props and neither host entry renders. When the
  conversation settles the entries appear. The same rule answers the GROUP and
  support cases, where there is no single other person and never will be — a
  "block them" among three people is the identical guess, one that no amount of
  waiting resolves.

  **The menu is still never empty.** Leaving is this pair's own verb (stapel-chat
  0.8.5, `DELETE /conversations/{id}`) and needs no target, so it is offered in
  every one of those states — on the first paint, in a group, and on a
  deployment that wired neither slot. Nothing about the dialog surface moves: a
  bottom sheet on a phone, a modal above it, `@stapel/tokens-antd/skin`.

  **No API change.** `ChatThreadActionSlotProps.counterpartyId` stays
  `string | null` — a host may mount `<ThreadActionsMenu>` itself, and an
  existing slot's `null` arm keeps compiling — but the shipped menu no longer
  reaches it, which the type and the README now say out loud.

  **The test the defect was found by.** `test/threadActions.test.tsx` asserted
  `seen[0]?.counterpartyId` on the slot's FIRST render and was RED on CI and
  green here: whether the conversation had settled by the time the menu opened
  was a race between one `waitFor` tick and one canned fetch. That is now
  deterministic in both directions. The menu is opened with no `await` before
  it — the pre-settle frame, on purpose — the settled props are read with
  `waitFor` + `seen.at(-1)`, and a separate assertion pins that NO render of
  either slot was ever handed a null target, which is the part sampling the
  settled props alone cannot see. A fifth case drives a three-participant
  thread: the host entries never arrive, the leave entry does, and the slots are
  not called at all. Both new assertions fail against the previous behaviour.

  Measured on this dist with dependencies held constant: `dist/default` 18.77 KB
  against the 18.78 KB the same entry measured for 0.14.0 — one conditional
  replacing two, inside the rounding. Every ceiling is unchanged.

## 0.14.0

### Minor Changes

- 0f69ea4: chat: the threads you left have a listing, and a way back

  Pin → **stapel-chat v0.8.6** (commit `e6486cd`, the commit the tag is cut from
  — `13ad78b` is the annotated tag OBJECT, which is not what a pin names).
  Contract range `>=0.8 <0.9` is unchanged; `docs/errors.json` is
  BYTE-IDENTICAL across 0.8.5..0.8.6 — the one refusal already existed — so
  `gen:errors` regenerates unchanged and no locale bundle shifts.
  `docs/schema.json` is what moves, and with it this pair's generated client,
  its query layer and its inbox.

  **What the backend did.** 0.8.5 gave a person a way out of a thread and no way
  back into it: it was off `inbox_of`, out of the counts and out of `?search=`,
  and deliberately not destroyed — so it existed, in full, somewhere nothing
  would ever list it, and somebody who pressed «Покинуть диалог» by mistake could
  reach it only by a URL they had kept. That was this pair's one open upstream
  ask, and it is closed:

  - `GET /conversations?left=true` — the **exact complement** of the default
    list. `services.left_of` is written as the negation of `services.inbox_of`,
    so every thread a person is party to is on one of the two and never on both,
    and none can fall between them. Ordered by **when the caller left**, newest
    departure first, so `anchor` on this list is a `left_at` where the inbox's is
    an `updated_at`; `search`, `unread` and the paging trio compose exactly as
    they do on the inbox.
  - `POST /conversations/{id}/rejoin` → **204**, idempotent. It clears the
    caller's `left_at` and that is the entire verb: read markers untouched (the
    thread returns with the badge it had) and `updated_at` untouched (it returns
    where the departure left it, not at the top of the inbox). No participant row
    is created — a non-party gets `error.403.chat_not_participant`, the same key
    `GET` and `DELETE` on that thread already give them.
  - `ConversationResponse.left_at` — the requesting user's own departure, at the
    top level, nullable and absent from the schema's `required` list, so a body
    from a 0.8.5 server reads as "nobody has left" rather than as a broken
    contract.

  **Two lists, two cache entries, and that is the whole design.** The inbox pane
  now carries a tab pair — «Диалоги» / «Оставленные» — rather than a "show left
  ones too" switch, because a switch says the two can be seen together and the
  endpoint cannot produce that answer. The left list takes its own query key and
  its own page chain: it is ordered by a different column, so a `next_anchor`
  taken from one list is a timestamp of a different thing on the other, and one
  shared entry would let a «Показать ещё» pressed on one tab page the other with
  the wrong cursor — a real question, answered, with a plausible wrong list
  coming back rather than an error anybody would notice.

  **A left row is a different row.** It draws the date the person walked out
  («покинут <дата>») off the row's own top-level `left_at`, which needs no
  `viewerId` and is what the list is ordered by; and it carries «Вернуться в
  диалог» instead of the overflow menu whose one entry was the exit already
  taken. Both sit below the row control as its siblings — the row is one control
  that opens the thread, so a button inside it would be a control inside a
  control (D420). The way back asks **no** confirmation: leaving is the half of
  that choice that needs a question, and a speed bump here is one aimed at the
  recovery from the mistake rather than at the mistake.

  On the `204` the row leaves every narrowing of the left list and the whole
  `["chat","conversations"]` prefix is invalidated, so the inbox re-reads.
  Nothing is spliced into the inbox by hand: `rejoin` touches neither the read
  markers nor `updated_at`, so the position is the server's answer, and a client
  that chose one would be re-sorting a person's list under their eyes a moment
  before the server disagreed. `forgetConversationRow` therefore takes a side —
  the two lists live under one prefix and every act moves a thread BETWEEN them,
  so a helper that swept the prefix would delete the row from the list it had
  just arrived on.

  **One thing cannot be detected from a listing, and the pair says so.** A 0.8.5
  server ignores the unknown `?left=` rather than refusing it, so the tab there
  shows the inbox and looks like a good answer. The `404` on `…/rejoin` is the
  only signal a deployment predates the verb, and it is recorded against the
  DEPLOYMENT (`useRejoinSupported`) and not the row: every rejoin control on the
  screen goes at once, because a control known not to work must not be offered
  for a second press. It is hidden rather than disabled-with-a-sentence — there
  is nothing a person can do about our release train, and chrome about it
  standing in somebody's inbox is worse than no control.

  **The search box promises less on the left tab, on purpose.** The server's rule
  is identical on both lists, but a left thread's last line IS the departure
  marker, an unlabelled marker draws nothing and is found by nothing — so the
  placeholder there is «Имя или объявление» and not the inbox's «Имя, объявление
  или сообщение». Keeping the third promise would send a person hunting for a
  word they can genuinely remember reading.

  New in the main entry: `useRejoinConversation`, `useRejoinSupported`,
  `conversationLeftAt`, `ChatInboxView`, and `ConversationListParams.left` /
  `<ConversationList view>`. New in `/default`:
  `<RejoinConversationButton/>`, and `<ConversationListPanel/>` /
  `<ConversationSplitPanel/>` gain `view` / `defaultView` / `onViewChange` /
  `leftView` / `onRejoined`. en/ru/es all move together.

## 0.13.0

### Minor Changes

- a3e99c2: chat: a person can leave a conversation, and the screen says that is not a delete

  Pin → **stapel-chat v0.8.5** (commit `500c54e`, the commit the tag is cut
  from — `f98201a` is the annotated tag OBJECT, which is not what a pin names).
  Contract range `>=0.8 <0.9` is unchanged; `docs/errors.json` is
  BYTE-IDENTICAL across 0.8.4..0.8.5, so `gen:errors` regenerates unchanged and
  no locale bundle shifts. `docs/schema.json` is what moves, and with it this
  pair's generated client.

  **What the backend did.** `DELETE /chat/api/v1/conversations/{id}` answered
  **405** — there was no way off a thread at all — and now answers **204**: the
  caller's participant row is stamped `left_at`, the thread drops off _their_
  list, unread counts and `?search=`, their live subscription is revoked, and a
  `system` line records it as `chat.participant.left:<user_id>`. It deletes
  nothing: every message stays, the other party keeps the thread untouched, the
  leaver still reaches their own history by id, and any **authored** message from
  the other side clears the marker and brings the thread back (a system line
  resurfaces nobody). `DELETE` is idempotent, and a non-participant gets the
  module's one membership refusal, `error.403.chat_not_participant`.

  Two wire surfaces regenerate here: the new `delete` operation, and
  `ParticipantResponse.left_at` — nullable, and absent from the schema's
  `required` list, so a body from a 0.8.4 server reads as "nobody has left"
  rather than as a broken contract.

  **The confirmation is the feature.** The verb is `DELETE` and the act is not a
  delete, and two people press this control meaning two different things — "tidy
  my inbox" and "destroy this for both of us". So «Покинуть диалог» opens one
  sentence that states both halves before anything is sent: **«Диалог исчезнет из
  вашего списка. Собеседник сохранит переписку.»** The affirmative is «Покинуть»,
  never «Удалить», in all three locales.

  **Where it is offered, and why it is two components.** The thread's overflow
  sheet — which now always exists, because leaving is this pair's own verb and
  not a host slot, so the menu is never empty — and an **inbox row's own menu**,
  because the inbox is where a person decides a thread is finished with. Both are
  built from `LeaveConversationTrigger` + `LeaveConversationDialog` and never from
  one nested component: a `SkinDialog` destroys its children when it hides, so a
  confirmation rendered inside either menu would be unmounted by the press that
  opened it. Each menu owns the flag, closes itself, and renders the dialog as its
  sibling. The row's menu is likewise a **sibling of the row control**, not a
  child — a button inside an anchor is the nesting D420 already moved the subject
  strip out of.

  **On the 204, not on the press.** `useLeaveConversation` takes the id as its
  mutation VARIABLE (one hook serves a whole inbox) and, on the answer, removes
  the row from **every** cached narrowing of the list through the
  `["chat","conversations"]` prefix — the unfiltered entry, the unread chip's, and
  one per search — then invalidates. It does **not** retry: the only refusal this
  request has is `chat_not_participant`, a settled answer the confirmation stays
  open to render rather than closing over an inbox that did not change.

  **Nothing remembers "I left".** There is no client-side set of left ids, and
  that is the design: an authored reply clears the marker for everyone, so the row
  has to simply APPEAR on the next inbox frame. A client suppressing it would need
  to be told to forget, by an event nobody sends. `test/leaveConversation.test.tsx`
  drives that end to end over the inbox socket.

  **The marker becomes a sentence.** `model/systemLines.ts` holds
  `CHAT_SYSTEM_LINE_LABELS` — **stapel-chat's own markers and nothing else** —
  and turns `chat.participant.left:<uuid>` into «<имя> покинул(а) диалог», with
  the name resolved through the host people seam and «Собеседник» when nothing
  can name them (a uuid at a reader is the machine vocabulary this contour exists
  to keep off the screen). The host's `renderSystemMessage` still wins, and
  another module's marker (`video.call.ended:188`) still falls through to it and
  then to the body: a chat renderer carrying a table of other modules' event names
  would be a copy going stale from the day it was written. The thread panel's
  `PeopleScope` moved up to wrap the transcript as well as the header — one batch,
  every participant, because the person a departure line names is the READER when
  they open a thread they left by id.

  **The header stops claiming presence for somebody who left.**
  `<PresenceLine>` reads `participants[].left_at` and renders «покинул(а) диалог»
  with `data-online="false"`, replacing the presence sentence rather than joining
  it — "Online" about somebody who is not in the room is the same lie the old
  transport tag told, one layer down, and "Last seen 5 minutes ago" invites a
  reply to somebody who will not see it. Read off the conversation body, never off
  a system line this session happened to receive.

  **The screen showing the thread closes with it.**
  `<ConversationThreadPanel onLeft>` is where a thread SCREEN navigates back;
  `<ConversationSplitPanel>` needs no wiring at all — it owns which thread its
  right pane shows and empties it, from either door (the thread's menu or the
  row's), while still calling `onLeft` because `selectedId` is usually the host's
  route.

  New exports — main entry: `useLeaveConversation`, `participantHasLeft`,
  `participantLeftAt`, `CHAT_SYSTEM_LINE_LABELS`, `CHAT_MARKER_PARTICIPANT_LEFT`,
  `readSystemMarker`, `systemLineText`, `ChatSystemMarker`. `/default`:
  `LeaveConversationDialog`, `LeaveConversationTrigger`,
  `LeaveConversationDialogProps`, `ThreadActionsMenuProps.onLeft`,
  `ConversationThreadPanelProps.onLeft`, `ConversationListPanelProps.onLeft`,
  `ConversationSplitPanelProps.onLeft`. Seven new i18n keys in en/ru/es.

  Measured on a clean dist with dependencies held constant, this package's src at
  HEAD and then with the change: `dist/index` 11.219 → **11.631 KB** (limit 11.6 →
  12), `dist/default` 16.990 → **18.068 KB** (17.3 → 18.5). `i18n/ru` 5.135 →
  5.317 KB and `i18n/es` 4.236 → 4.399 KB both stay under their standing
  ceilings.

## 0.12.1

### Patch Changes

- 630b418: **An inbox line with no words says WHICH kind of no words it is.** Pinned to
  stapel-chat **v0.8.4**, which adds `LastMessageResponse.preview_reason`
  (`services.last_line_reason`, decided over the same columns `drawn_last_line`
  reads). `inboxPreviewLine` reads it and nothing else: `deleted` draws
  `chat.list.preview_deleted` — the sentence this pair has carried the copy for
  since it had an inbox and had no way to reach — `attachment` and `system` draw
  theirs, and `null` means the line has words, which the row draws.

  The guess is deleted rather than kept beside it. A tombstone and an
  attachment-only message arrived as one `null` with `kind: "text"`, so the row
  said "Attachment" over a message somebody had deleted: right for the common
  case, and a lie about their words for the other. `kind` decides nothing about
  this line any more. The one arm that still reads it is a 0.8.3 server, which is
  inside the `>=0.8 <0.9` range this pair announces and sends no `preview_reason`
  at all — there the previous reading stands, marked as the degradation it is,
  because a blank line would say "nothing has been said here" and that is a
  different row's sentence.

  The schema declares no enum for the field (a bare nullable string), so the
  union is narrowed at this pair's own edge as `LastMessagePreviewReason` — the
  same documented correction `MessageKind` and `ConversationKind` already carry —
  and `previewReason()` is exported beside `inboxPreviewLine` for a host drawing
  its own row. The follow-up named in `MODULE.md` is met and marked closed.

## 0.12.0

### Minor Changes

- 5050615: chat: the inbox is searched by the server, and a row carries the line it draws

  Contract pin bumped to **stapel-chat v0.8.3** (from v0.8.0), which closes the
  two NAMED UPSTREAM GAPS this pair had been carrying — one in
  `src/default/inboxFilter.ts`, one in `src/model/previews.ts` — and turns both
  of them from workarounds into wire.

  **`?search=` and `?unread=true` (0.8.2).** The toolbar shipped in 0.11.0 could
  only narrow the rows this client had already loaded: a search box that reads
  one page of twenty and answers "nothing found" over an inbox of three hundred.
  Both controls are now the endpoint's own parameters, matching the three things
  a row DRAWS (counterpart's display name, subject card's title, last line) and
  filtering BEFORE the page is taken.

  - The filter is **in the query key** (`chatQueryKeys.conversationList`), so a
    search has its own cache entry and its own pages; the two-element
    `conversations()` key stays the invalidation PREFIX, so a sent message, a
    read marker and an inbox frame still reach every variant at once.
  - **Paging restarts** on any change — a new key is a new entry — and a "load
    more" pressed under a search walks the FILTERED list, anchor and all.
  - **Typing is debounced 300 ms** (`INBOX_SEARCH_DEBOUNCE_MS`, overridable per
    panel with `searchDebounceMs`, `0` to disable), in the query layer rather
    than at a call site, so every consumer of `useConversations` gets the same
    pause. The chip is not debounced; the field itself never lags, only the
    query does.
  - **The client predicate is gone, and not as an optimisation.** Re-applying it
    over a server-filtered page is a DOUBLE filter: the server matches on the
    counterpart's name (which lives behind the host's people seam and may still
    be pending) and on the subject card's title (matched at fields only that
    subject type knows), so a local predicate reads those absences as "no match"
    and blinks a correctly-returned row out of the list for the length of the
    debounce and the round trip. `matchesInboxFilter` and `previewSearchText`
    are removed; `inboxFilterActive` and `InboxRowText` moved to the main entry
    (`model/inboxQuery.ts`) and are still re-exported from `/default`.
  - The **"among the conversations loaded so far" line is removed** from all
    three locales (`chat.list.filter.scope`): it described a scope that no
    longer exists, and a caveat that is no longer true is worse than none.
  - The toolbar is **hoisted out of the list's state machine**. A search is a
    new query, so the list passes back through `loading`; a toolbar drawn inside
    that arm would be torn down by the very keystroke that moved it, taking the
    focus and the caret with it. The two empty answers stay two sentences, and
    the filtered one keeps the toolbar — it is the way back out.

  **`last_message` (0.8.3).** `ConversationResponse` now carries the row's own
  line — `{seq, kind, sender_id, created_at, body_preview}`, annotated for the
  whole page inside the query the list already runs. A row paints its preview on
  FIRST load; nobody spends a `GET /messages?limit=1` per row. `useThreadPreviews`
  / `ChatPreviews` are **removed** rather than kept as a fallback (a second
  source for one line is a second answer to disagree with), and `inboxPreviewLine`
  replaces them.

  - `last_message: null` → the row draws no line (a thread nobody has written in
    is not a message that could not be shown).
  - The reader's own line is prefixed, "You: …", comparing `sender_id` as a
    string.
  - `body_preview: null` with kind `system` → "System message" (an unlabelled
    marker like `video.call.ended:188` is machine vocabulary, not a sentence);
    otherwise → "Attachment".
  - **Follow-up, named:** that second null is ambiguous. `services.drawn_last_line`
    collapses a tombstone and an attachment-only message into one absent string,
    so the row cannot say "Message deleted" any more — the key stays in the
    catalogue, dormant, until the projection says WHY it is null.

  New: `LastMessage` type, `ChatInboxFilter`, `ChatConversationsKeyFilter`,
  `INBOX_SEARCH_DEBOUNCE_MS`, `normalizeInboxSearch`, `useDebouncedValue`,
  `useSettledInboxFilter`, `inboxPreviewLine`; `<ConversationList>` takes
  `search` / `unreadOnly` / `searchDebounceMs` and `<ConversationListPanel>`
  forwards them.

## 0.11.0

### Minor Changes

- 8710bf4: The thread list can be searched, and can show only what is unread.

  The two-pane inbox had neither. A seller with three hundred threads reached
  the one they wanted by scrolling — the reference classified leads its message
  list with a search field and an unread tab, and this pair shipped a list with
  no way to narrow it at all.

  `<ConversationListPanel/>` now draws a toolbar under the pane heading: a
  search field over the three things a row actually shows — the counterpart's
  name, the listing the thread is about, and the last line when this client
  holds one — and an **Unread** chip over the server's own `unread_count`, the
  same number the row's badge carries. One row that wraps, so a narrow phone
  pane drops the chip onto a second line rather than squeezing the field to
  nothing; the chip is antd's `Tag.CheckableTag`, which is `role="checkbox"`
  with `tabIndex={0}` and answers Space, so the filter is operable without a
  mouse. The search field carries an accessible NAME rather than only a
  placeholder — a placeholder disappears exactly when somebody arriving on a
  filled field needs to be told what it is.

  **Both are controlled-or-not, and the storefront needs no change.** Passing
  nothing gives a working toolbar; `search` + `onSearchChange` (and
  `unreadOnly` + `onUnreadOnlyChange`) hand the value to a host that wants the
  filter in its URL, and a panel handed one never moves it on its own.
  `defaultSearch` / `defaultUnreadOnly` seed a self-managing toolbar, and
  `filters={false}` hides the CONTROLS while keeping the filter, for a host
  driving both from chrome of its own. `<ConversationSplitPanel/>` forwards all
  seven, for the reason it forwards `renderHeaderActions`: it mounts the list
  panel itself, so a host composing the panes by hand could keep the filter in
  the URL and a host taking the arrangement could not.

  **The filter is client-side, and the pane says so.** `GET /conversations`
  takes `anchor`, `direction` and `limit` and nothing else — no search term, no
  unread filter (stapel-chat 0.8.0, the contract pin this pair is generated
  against) — so the toolbar narrows the pages already loaded. Rather than let
  that pass unstated, the pane prints "Filtering among the conversations loaded
  so far" whenever a filter is on **and** another page exists; with everything
  loaded the filter really is total and the line is absent, because a standing
  caveat nobody can act on is the sentence people learn to stop reading. Named
  as an upstream ask in `MODULE.md`: a `search` parameter over those fields and
  an `unread=true` filter on the list endpoint.

  **The two empty states stayed two sentences.** "No conversations yet" is an
  empty inbox and draws no toolbar at all; "Nothing found." is the filter
  finding nothing in an inbox that has plenty, with the toolbar still on screen
  so there is a way back out. Telling somebody with three hundred threads that
  they have none is the shape of failure this pair has shipped before in other
  clothes.

  Two things are deliberately NOT searchable: a deleted message and a system
  line. Both render as something other than their body — a tombstone, and the
  word "System" — so matching the body would find rows by text that is nowhere
  on the screen.

  Ceilings raised deliberately, measured with dependencies held constant (src at
  HEAD, then with the change): `default` 16.26 → 17.00 KB (16.5 → 17.3), the
  `i18n/ru` bundle 5.02 → 5.17 KB (5.2 → 5.5) and `i18n/es` 4.14 → 4.25 KB (4.3
  → 4.5) for five keys, and the headless `index` 10.80 → 10.93 KB inside its
  unchanged 11.25 KB — the toolbar is skin, only its English floor is not. Most
  of the skin's 740 B is antd's: `Input` and `Tag.CheckableTag` are two
  components this subpath did not import before. The field measured LARGER
  without `allowClear` (17.04 KB, inside the rounding), so the clear button
  costs nothing and stays.

## 0.10.3

### Patch Changes

- The call button stops swallowing the tap that was meant to explain it.

  `<StartCallButton>` rendered `<Button disabled={gate.disabled}>`. An html-disabled button is inert — it takes no focus and receives no pointer events — so on a phone, where there is no hover to fall back on, a blocked "Call" answered a press with nothing at all, and the sentence beside it was bound to nothing.

  It is `aria-disabled` with a live handler now, the same shape `<FavoriteHeart>` and the `GatedControl` substrate follow, plus `aria-describedby` tying the button to its reason. Nothing leaks: the refusal lives in `<StartCall>` — `call()` is a no-op while the gate is blocked — so a press on a blocked control cannot place a call however it arrives. The reason keeps its `chat-call-blocked` test id, which is why the shape is written out here rather than wrapped in `GatedControl` (the substrate owns that element and stamps it differently).

## 0.10.2

### Patch Changes

- `<ConversationThreadPanel renderSystemMessage>` (forwarded by `<ConversationSplitPanel>`) — a system line a reader can read.

  A system message's body is written by whichever module wrote the line, for a reader that does not exist yet: the call surface posts `video.call.ended:188`, and the thread printed exactly that at a person, in every language, under a "system message" label. The chat pair cannot do better on its own — the vocabulary belongs to the module that emitted the line and to the deployment that installed it, and a table of other modules' event names kept in a chat renderer would go stale the day it was written.

  So the host is handed the ROW (the seconds are in the line, and only the host knows what to do with them) and draws the sentence: «Звонок · 3:08». Called only for `kind: "system"` and only in place of the body; returning `undefined` or `null` for a line the host does not recognise gives back the body, which is what every host renders today. The split panel forwards it beside `limit`/`maxLength`/`notifications`, for the same reason it now forwards the header-actions slot: it mounts the thread panel itself.

  Measured with dependencies held constant: the `default` bundle 16.13 → 16.22 KB, inside the 16.5 KB ceiling this wave already raised.

## 0.10.1

### Patch Changes

- The call button reaches the desktop split, and can gate a thread that does not exist yet.

  **`<ConversationSplitPanel renderHeaderActions>`.** The slot lived on `<ConversationThreadPanel>` and the desktop arrangement mounts that panel itself, so a host composing the two panes by hand could pass a call button and a host taking this arrangement could not — the same deployment grew one on the phone's thread screen and had none beside the desktop thread. Forwarded verbatim, with the same context on both surfaces; a host that passes nothing gets exactly the header it had.

  **`<StartCall ensureConversation>` (and `<StartCallButton>`'s pass-through).** A call needs a conversation because that is what the server's authorizer reads, and on a listing page there is none yet: nobody has written to this seller. With only `conversationId` to go on the control had one honest answer there — blocked, "open the conversation first" — which is a true sentence on the screen where "Call" is exactly what the person wants, and it left hosts either hiding the button or pre-creating an empty thread for every listing anyone looked at. Supplied, an absent `conversationId` stops blocking and the thread becomes a step of the press: the seam is the host's, because creating one is (`POST /conversations/` needs the subject and participants only the host knows). Every OTHER gate is untouched — a visitor, a missing counterpart, calling yourself, being mid-call all still block before the press, which is the whole point of the component. Resolving to nothing places no call, and anything thrown reaches `bag.error` and, in the skinned button, the pair's own error surface — a press that had to make the thread first can fail before there is a call to fail, and a blocked REASON cannot say that.

  Ceilings raised deliberately, measured with dependencies held constant (src at HEAD, then with the change): index 10.66 → 10.80 KB (11 → 11.25 KB), default 15.95 → 16.13 KB (16.2 → 16.5 KB) — the old line had 70 B of room left, which is a gate that fails on the next honest byte.

## 0.10.0

### Minor Changes

- A call button that places no call.

  `<StartCall>` (headless) and `<StartCallButton>` (skin) answer the question chat owns — may these two people talk, about this thing, right now — and call back. The host wires `onCall` to `@stapel/video-react`'s `useCalls().place(…)`; neither package depends on the other, so a host that shows conversations and never calls carries no WebRTC stack.

  Every blocked arm is a refusal the server would otherwise deliver AFTER the press, which is the one moment a refusal is useless: no counterpart, calling yourself, a visitor with no identity, no conversation to hang the call off (the server's authorizer requires one — a user id is not a phone number), and one the caller cannot see from this screen at all: **you are already on a call**, which is happening over some other page, and which a greyed button with no sentence would read as a bug.

  One arm differs from `<StartDirectChat>` deliberately: `anonymous` has no elevation path. Minting an account so somebody's typed message can be delivered is a trade they understand; minting one so a stranger's phone can ring is not, and it is not a bargain this component makes on a host's behalf.

  `<ConversationThreadPanel>` gains **`renderHeaderActions`** — a slot, not a built-in call button, because a deployment without stapel-video installed must not grow a control that 404s. It is given the counterparty's id in a direct thread and `null` in a group, since a call is between two people.

## 0.9.3

### Patch Changes

- 705ce7f: chat-react: the inbox row reaches the listing, and its thumbnail keeps its shape

  The inbox held zero links to a listing. A row carried the subject's title,
  price and photo — everything but a way to open the thing being asked about —
  so the one move a seller standing in their messages wants to make had to be
  made by searching for the listing again. And the photo behind that thumbnail
  is 120×160, drawn into a 24×24 square.

  The subject title is now a link. `href` defaults to the card's own `url`, the
  field the subject provider already serves, so a deployment that resolves
  subjects at all gets the link without wiring one; `<ConversationListPanel>`
  and `<ConversationSplitPanel>` gain `subjectHref` (an explicit resolver whose
  answer wins, `undefined` included) and `linkComponent` (the router's link, for
  a client-side navigation).

  Only the title, and outside the row's own control: the row opens the
  CONVERSATION and the title opens the LISTING, and neither may contain the
  other — an anchor inside an anchor is not a document, a link inside a
  `role="button"` is a control inside a control. The subject strip therefore
  sits beneath the row control as a sibling, indented to the same text column.

  The row thumbnail is now a 24×32 portrait frame off the token scale, drawn
  `object-fit: cover`, so a marketplace's photos are cropped to the frame rather
  than squeezed into a square that had nothing to do with them.

## 0.9.2

### Patch Changes

- 31dc54a: The pooled sign-in door is reachable from a hand-composed control

  `<StartChatButton refusal="pooled">` is not the only compact card control: a
  host with its own card geometry composes the headless `<StartDirectChat>` with
  the skin's `<GatedButton>` itself, and that pairing could not reach the door at
  all — the portal lived inside this pair's own skin component. Such a pane
  printed the pooled sentence with nothing to press, which is the half-answer
  pooling was fixed for. `usePooledRefusal(reason)` and `<PooledSignInDoor>` are
  now exported (the latter reading its scope from the ambient
  `GateReasonScopeContext` when none is passed), and they share one claim with
  this pair's own button: one door per pane and reason, whoever wrote the
  controls.

## 0.9.1

### Patch Changes

- `<StartChatButton refusal="pooled">` gets its sign-in door back.

  0.9.0 fixed the right defect — fourteen listing cards printing "Sign in to message the seller." fourteen times — by pooling the sentence into the enclosing `PaneGate`'s footnote. It also dropped the thing the inline arm has and this module's own rule requires: the door. A pooled pane stated the reason and left the visitor to find the header themselves, which is exactly the half-answer `SignInLink` was written to end (storefront Wave D, G-3): a reason whose next action is a link nobody can find is half an answer.

  The door now stands IN the pooled sentence, and there is one sentence, so there is one door — not one under each of fourteen cards, which is the noise pooling had just removed. It is rendered through the scope's own published address (`GateReasonScope.idFor`), so it lands inside the very element every button's `aria-describedby` points at: assistive tech reads the reason and its way out together. A claim elects one control per pane to render it and hands it on when that control unmounts, so a card scrolled out of a virtualised list cannot take the pane's only way out with it.

  The inline arm is untouched — one control, one sentence, its own door — and a pane whose host passes no `signIn` still gets the reason alone, as it always did.

  `react-dom` joins the declared peers (`>=19`) for the portal. It is not a new install for anyone: `antd`, already a peer here, requires it.

## 0.9.0

### Minor Changes

- bcc524b: One sentence, fourteen buttons: `<StartChatButton refusal>` decides where the
  "why is this off" line goes.

  Measured on the host's phone results page: fourteen cards, fourteen copies of
  "Sign in to message the seller" down one column — the same sentence, about the
  same session, printed once per listing. The rule this control has always
  followed ("a switched-off control says why") is right for ONE control and wrong
  for a list of them. The reason had not changed; only the number of places it was
  printed had.

  Every arm keeps the sentence reachable:

  - **`"inline"`** — the default, and what the control has always drawn: the
    sentence beside this button, with the sign-in door on it. Right for a listing
    page, where there is one of them. Nothing already on screen moves.
  - **`"pooled"`** — the button is drawn through `GatedButton`, so its reason is
    registered with the enclosing `PaneGate` and printed ONCE for the pane while
    every button's `aria-describedby` keeps pointing at that single copy. A screen
    reader still reads the reason WITH the control it belongs to: the sentence
    moves, it does not disappear, which is the difference between pooling and
    hiding. Outside a `PaneGate` it behaves exactly like the inline arm, so a host
    that asks for pooling and forgets the scope loses nothing.
  - **`"none"`** — this control says nothing because the HOST has said it (a
    banner over the list, its own sign-in bar). The one arm that can leave a
    switched-off control unexplained, which is why it is opt-in and named for what
    the caller is taking on. The gate itself is untouched; what is dropped is the
    copy.

  `StartChatRefusal` is exported. The pooled arm goes through the skin's
  `GatedButton` rather than hand-wiring a `GatedControl` binding, so the blocked
  paint and the reason's placement stay one decision made in `tokens-antd`.

## 0.8.1

### Patch Changes

- a9a0bed: The inbox row shows the listing's thumbnail and price, not only its title.

  `ConversationListPanel`'s row used to draw a conversation's subject
  (stapel-chat 0.6.0) as a bare title line, even though the same card already
  carries a price and a photo (`readSubjectCard`). The row now draws all three
  on one line — thumbnail, title, price — while the avatar, unread badge and
  timestamp behave exactly as before. A conversation with no subject, or one
  whose card could not be built, renders exactly as it always did.

  New export: `SubjectRowSummary` (`@stapel/chat-react/default`), for a host
  composing its own inbox row who wants the same line.

## 0.8.0

### Minor Changes

- 62901b7: Replace `<Space direction="vertical">` with `<Space orientation="vertical">` (antd 6's non-deprecated prop) in `StartChatButton`, `ConversationThreadPanel`, `ConversationListPanel` and `ChatNotificationsPrompt` — silences the antd 6 deprecation warning; spacing and alignment unchanged.

  This is a MINOR, not a patch: `Space orientation` does not exist in antd 5 — the prop is antd 6's, and a host on antd 5 would get an unstyled vertical stack from the same code. `peerDependencies.antd` therefore moves from `>=5.20.0 <7` to `>=6.0.0 <7`: this release requires antd 6.

## 0.7.3

### Patch Changes

- 9587386: The conversation row shows that it has focus

  D65 made the whole row the control by wrapping it in an element styled
  `color: inherit; text-decoration: none` — a hit area with no chrome of its
  own. What went with the chrome was the focus ring: a keyboard walk of a live
  inbox landed on this element and measured `outline-style: none` with no
  box-shadow, so a person tabbing their conversations could not see which one
  Enter would open. The largest focus target on the screen was the one with
  nothing to show for it.

  `conversationRowCss()` and `ROW_OPEN_CLASS` are exported so the rule is
  something a test can read.

## 0.7.2

### Patch Changes

- a9dbe3e: The message composer no longer refuses a box nobody has touched.

  Measured on a phone: the instant a message was sent, the now-empty "Write a
  message…" field drew a validation refusal — "Write something first." under a
  disabled send button — for something nobody had done. Same on first paint. The
  composer derived its validation state from "the value is empty", and an empty
  box is exactly what a freshly drawn and a just-sent composer both are.

  Validation state now comes from "the person has addressed this field", not from
  the value:

  - `MessageComposerBag` gains **`visibleAvailability`** (the same verdict as
    `availability`, withheld until the person has typed or pressed send) and
    **`pristine`**. `availability` is unchanged and stays the ENFORCEMENT gate —
    a disabled send button is not an error state.
  - `send()` over an empty box still posts nothing, and now marks the composer
    touched, so asking and being refused is what puts the reason on screen.
  - A successful send resets to PRISTINE rather than to "empty and therefore
    invalid"; the caption goes with the message.
  - `<ConversationThreadPanel>` draws its blocked caption from
    `visibleAvailability` and stamps `data-pristine` on the input, so neutrality
    is measurable rather than a colour. Enter over an empty draft sends nothing
    and now says why, exactly as pressing the button does.

  A skin that renders `availability` keeps its old behaviour; the new field is
  what a skin should print.

## 0.7.1

### Patch Changes

- 21e4cc5: The notification ask stops taking the screen hostage (D64), and the whole
  inbox row opens its thread (D65).

  - `<ChatNotificationsPrompt>` renders in the thread's own flow instead of a
    modal sheet. As a modal it opened over the open thread a second after the
    first message and its mask swallowed every click outside its own box — the
    composer, the message list, the other conversation in the split; a walker
    run sat at the input for 30s and failed. Nothing is gated behind the ask, so
    refusing to answer it must cost nothing. Same moment, same copy, same
    `usePermission` state machine, plus a denied arm that says where the switch
    is; new copy keys `chat.notify.allow` / `chat.notify.not_now`.
  - A conversation row is now one control rather than a 60×20 name button inside
    a 300×80 box: an `openHref` row is a real anchor over the whole row
    (right-clickable, in the browser's history), an `onOpen` row is a
    keyboard-operable button with the same hit area. Clicking the preview, the
    subject or the clock opens the thread.

## 0.7.0

### Minor Changes

- The selected-row axis and the desktop split inbox arrangement.

  Measured on a wide desktop viewport (1440×900) of a live classified
  deployment: the chat thread page was ONE full-width lane — the composer
  stretched to 1230px, a reader's own bubbles a screen away from the avatar
  that named them — and no conversation list beside the open thread, which
  lived on a separate screen. The reference design for a desktop inbox is two
  panes, and the pair had no two-pane arm to mount.

  - `<ConversationListPanel/>` gains `selectedId?: string | null`: the matching
    row is painted with the theme's selected-item background (token bag, never
    a literal) and carries `aria-current="page"` — the same fact stated once
    for the eye and once for the reader. Default undefined; existing hosts are
    untouched.
  - New `<ConversationSplitPanel/>` (exported from `./default`): the two
    existing panels on a `360px minmax(0, 1fr)` grid with a `colorSplit`
    divider — list left, thread right, and a quiet "Pick a conversation" empty
    state (new key `chat.split.empty`, en/ru/es) until something is selected.
    Thread pass-throughs (`limit`, `maxLength`, `notifications`) forward to the
    thread; `empty` lets a host bring its own right pane. The thread pane caps
    its reading measure at 48rem so a message lane never stretches across a
    wide pane — the cap lives in the split arrangement, not in
    `<ConversationThreadPanel/>`, whose solo behaviour is unchanged.
  - Mounting the split is the HOST's viewport decision (the `CategoryPage`
    rule): a phone host keeps the two screens and never mounts it.

## 0.6.2

### Patch Changes

- 6bf6f2d: Enter sends. The thread composer's textarea treated a hardware keyboard's
  Enter as a newline, so the draft sat in the field with a `\n` in it and only
  the button posted. Plain Enter now sends the draft through the same gate the
  button obeys (an empty or blocked composer still refuses), Shift+Enter keeps
  the newline, and an IME mid-composition is left alone — its Enter commits the
  candidate, never the message. Phone soft keyboards are untouched.

## 0.6.1

### Patch Changes

- b802daf: An "online" the header never took back.

  `chat.presence.changed` is announced from a **disconnect**. A lease running
  out announces nothing — nothing happens, so there is no event for the server
  to send — and the lease exists for exactly the case where no disconnect ever
  runs: a killed tab, a lost worker. So at the moment a peer vanishes most
  abruptly, a header told only `online: true` heard nothing more and kept saying
  it. Seen live on a stand: online ninety seconds after the peer was gone, while
  the server had already said offline.

  Against stapel-chat 0.7.3 (pin bumped), `online_until` — the deadline the
  server itself evaluates — reaches the client, on `participants[]` and in the
  presence frame:

  - `presenceExpired` / `presenceAt` / `presenceExpiryDelay` in the model;
  - `<PresenceLine/>` arms **one timer per rendered participant** for that
    deadline, fired once. No interval, no refetch, no traffic. When it fires the
    line re-renders and reads offline — the answer the server was already
    giving.

  A fix by data rather than by event: the reader is handed what the server
  evaluates instead of the server inventing a message for a non-happening.

  Degradation is unchanged in both directions that matter. A body with no
  deadline (an older server) arms nothing and behaves exactly as before, and an
  unparseable deadline is treated the same — blinking a participant offline
  because of a field their backend has never heard of would be a worse lie than
  the one this fixes. `last_seen_at` is left untouched when a deadline passes,
  because it is still the last time anybody saw them.

## 0.6.0

### Minor Changes

- f38c320: The thread header stops calling the reader's own socket "the other person".

  The tag beside the seller's name read "Live" ("На связи") whenever THIS
  browser's websocket was up. Everyone using the product read it as "the seller
  is online". It never meant that — it meant the reader's network could still
  reach the server, wearing somebody else's name.

  Against stapel-chat 0.7.0 (pin bumped), three things replace it:

  - **`<PresenceLine/>`** under the counterparty's name — "Online", or "Last
    seen 5 minutes ago" on core's own relative-time ladder (`useFormat`), from
    `participants[].online` / `.last_seen_at`. It takes no transport argument
    and cannot be built from one. It renders only for a single counterparty: in
    a group "online" names nobody, and an adjective about four people would be
    the same overreach.
  - **`chat.presence.changed`** — `readChatPresenceFrame` and a `presence`
    signal kind. `applyConversationPresence` writes the flip straight into the
    cached conversation rather than invalidating it: the frame carries both
    fields the header renders, so a refetch buys nothing and several peers
    arriving at once would be a refetch storm for a line of text.
  - **`<TransportTag/>` says nothing while the socket is healthy.** Every named
    degradation is untouched — that is the whole reason the control exists — but
    the expected state gets no chrome. A permanent label in a thread header is
    read as a fact about the person named next to it, which is how this began.

  `participantPresence` degrades to offline-with-nothing-to-say for a server too
  old to send the fields, for a participant not on the thread, and for a frame
  whose `online` is anything other than literally `true`. A false "online" is
  the defect, so that is the direction it fails in.

  **Notifications, on the shared permission substrate.**
  `<ChatNotificationsPrompt/>` asks via core's `usePermission("notifications")`
  and `PermissionSheet` from `@stapel/tokens-antd/skin` — no second permission
  component. It asks at the first message exchanged in the open thread, never
  on page load: `denied` is terminal, so an early prompt does not merely annoy,
  it spends the only chance the browser gives. "Not now" is a dismissal that
  never reaches the browser.

  `useChatNotifications` spends a granted permission and asks for nothing:
  one notification only while the tab is hidden, never for your own message,
  never for a tombstone or a system line, one `tag` per thread so a burst is one
  line of news rather than twenty alerts.

  `<ConversationThread onSignal>` is the new observer seam these use — every
  signal, already applied, for the facts a query cache cannot hold.

## 0.5.0

### Minor Changes

- 5c6126d: The inbox names people, and a thread says what it is about.

  A seller with ten conversations saw ten rows all titled "Личная переписка" —
  the row title was the conversation KIND — distinguishable only by timestamp.
  And a buyer writing "still available?" about one of five listings landed in
  the same thread as every other subject, so neither party could tell which.

  - Rows now carry the counterparty's avatar and name, the subject, a preview
    and an unread badge. Names come from a host seam on the runtime
    (`slots.people`), shaped like listings-react's `resolveImage`, because chat
    may not import profiles-react. It is a component rather than a function
    because the answer is a network read. `<PeopleScope>` resolves a whole
    screen in ONE batch, never per row, and the test counts the fetches rather
    than asserting the shape. With no seam wired a row reads "name unavailable"
    — never a fallback that looks deliberate.
  - `StartChatButton` / `useStartDirectChat` take `subjectType`/`subjectKey`,
    and the thread pins a subject card above the messages. Both halves or
    neither: a half pair is dropped rather than sent, because upstream answers
    `chat_incomplete_subject`.
  - The thread header gains report and block, both host slots, in a
    `SkinDialog` — a bottom sheet on a phone, a modal above it. With neither
    wired the control is not drawn.

  Two honest limits, both recorded in MODULE.md rather than papered over. The
  conversation contract carries no last message, so a row shows a preview only
  for threads this client already holds — a `last_message` projection upstream
  is what would let every row paint one on first load; a per-row
  `GET /messages?limit=1` was refused and a fabricated line is worse than a
  blank one. And widening `direct_key` means the first contact WITH a subject
  opens a new thread beside a pair's existing subjectless one: the skin makes
  the two visibly different rather than hiding it.

- 5c6126d: Auto-anonymous: a gated action can mint an identity instead of refusing.

  A marketplace visitor who has not registered could read the catalogue and do
  nothing with it. Saving a listing and writing to a seller are the two acts the
  product exists for, and both answered "sign in first". They no longer do: the
  press mints a guest account silently and then performs the act.

  - `@stapel/core` gains the elevation seam — `ElevationSource`,
    `<ElevationProvider>`, `useElevation(action)`. It is per-ACTION on purpose.
    The mandate axis is untouched by a mint, so a minted guest stays
    `"anonymous"` and every action a deployment did not name keeps its wall.
  - `@stapel/auth-react` gains `createAuthRuntime({ autoAnonymous: { actions } })`
    and `createAnonymousElevation`, implementing that seam over
    `POST /anonymous/`. It never mints on render, collapses concurrent presses
    onto one mint, and persists a `device_id` so a reload does not abandon the
    first guest along with what they saved.
  - `@stapel/listings-react` exports `LISTINGS_ELEVATION_ACTIONS` and
    `useElevatableMandateGate`; the favourite heart takes the named action.
    Publishing deliberately does not.
  - `@stapel/chat-react` exports `CHAT_ELEVATION_ACTIONS`; "message the seller"
    takes the named action.
  - `@stapel/reviews-react` exports `REVIEWS_ELEVATION_ACTIONS` and now refuses a
    mandate-less visitor BEFORE the click rather than after it. It also
    recognises `error.403.reviews_anonymous_not_allowed`: a signed-out visitor
    is refused with 401 and a minted guest with 403, and both mean "you need an
    account", so `isSignInRequired` reads both.

  `@stapel/auth-react` also gains `<AuthPanel showGuestEntry>`. With the axis
  open the backend advertises `registration.anonymous` and the panel would draw
  "Continue as a guest" — on a host that mints automatically that button mints a
  session and leaves the person on the sign-in screen, which is the silent
  control that got the capability switched off somewhere once already. The
  server's statement stays true; the host says whether it is obtained by
  pressing that.

  WHICH actions may mint is a host's list, not a library default. A host that
  wires nothing sees no change: every gated control refuses exactly as before.

## 0.4.0

### Minor Changes

- 2087398: The default skin becomes visible, and the pair is regenerated against
  stapel-chat 0.6.0.

  **Four skin demos, 4/4 under the strict default-skin gate.** `ConversationListPanel`,
  `ConversationThreadPanel`, `StartChatButton` and `SignInLink` each get a demo
  that imports the component from `src/default`, carries a `viewport: "phone"`
  variant and declares a distinct `step`. Every variant is SEEDED through the
  harness's new `seedInbox`/`seedThread`, so its first paint is the state it is
  named for — a shot runner keeps the first frame, and four spinners under four
  names is worse than one honest demo.

  `test/demos.test.tsx` now runs `assertVariantsRenderDistinctly`, the runtime
  half of the C-SAMESHOT guard this package was missing. It immediately caught a
  demo that declared `step: "sign_in"` and rendered the signed-in button:
  "signed out" is not derived from `viewerId`, it is read off core's mandate axis,
  so the demo now names its principal through `<MandateProvider>`.

  **Two accessibility/mobile defects fixed, both found by drawing the phone.**

  - The unread badge carried its sentence in `title=` — a browser hover, which
    does not exist on touch, cannot be reached by keyboard, and is announced
    inconsistently (some readers say it INSTEAD of the label). It is now the
    badge's accessible name: `role="img"` + `aria-label`, because an `aria-label`
    on a bare `<span>` names nothing.
  - The thread header was a nowrap row holding a title and the transport tag. The
    degradation copy is a full sentence, so at 390px the flex line could not
    shrink below its content and the one thing on the screen a person can act on
    went off the edge. The header wraps and the tag's text wraps inside it.

  **Regenerated against stapel-chat 0.6.0** (the released tag; 0.6.1 is in flight
  and not on PyPI). The typed surface gains `MessageResponse.rev_seq` — the
  journal cursor, required — plus `client_msg_id`, `edited`/`deleted` and their
  timestamps, `ConversationResponse.subject`/`stream_key`/`socket_path`, and the
  subject endpoints: 10 paths, 13 operations, 65 error keys (was 54).

  The 11 new stapel-chat-owned error codes are authored in `ru` and `es` — the
  module ships no `translations/` of its own, so a key the pair does not write is
  a key a Russian or Spanish host reads in English. `error.403.chat_send_refused`
  and `error.503.chat_blocks_unavailable` deliberately do not name the block:
  upstream refuses a send and a new direct thread with one and the same code so
  that a block cannot be detected from outside, and a translation that named it
  would leak what the contract is built to withhold.

  **Declares `@stapel/tokens-antd`.** `src/default/` imports it; the package
  never listed it, so the pair did not typecheck.

  **Not fixed here, and now stated at the top of MODULE.md**: `src/realtime/`
  speaks stapel-chat's pre-0.3.0 wire and cannot read a single frame a released
  backend sends — including `ping`, so the heartbeat is never answered. Tracked
  as CHAT-RT-CUTOVER against `@stapel/realtime`.

- 9893527: **The wire cutover: chat's realtime works again.** This pair's socket half
  implemented stapel-chat's own pre-0.3.0 protocol, and stapel-chat 0.3.0 deleted
  it. Run this pair's decoder against the frames a 0.6 server actually sends and
  every one of them came back `null` — `live`, `replay`, `welcome`, `ping`,
  `resync`. So no message ever arrived over the socket; the heartbeat was never
  answered, so the server closed 4408 every 35 s; the retry budget drained; and
  the pair fell to polling and stayed there, telling the person "Refreshing every
  few seconds" while reporting that websockets were done. That is the defect the
  owner met on a live product.

  `src/realtime/chatSocket.ts`, `closePolicy.ts` and `credential.ts` — 715 lines
  and ~50 socket tests — are **deleted**. The wire is now `@stapel/realtime`, one
  reconnect/resume runtime for the fleet: the v1 envelope, resume by cursor, the
  replay/live dedup, backoff with full jitter, the shared close-code table, and
  the `pong` whose absence caused the 4408 loop.

  **BREAKING (pre-1.0, so a minor).**

  - **`@stapel/realtime >=0.1.0` is a required peer.** Install it.
  - **`ChatRealtimeOptions` changes shape.** `credential` and `renewCredential`
    are gone: a browser cannot put a header on `new WebSocket()`, so the
    handshake is the cookie one (or `protocols` for a non-browser host), and a
    4401 goes to core's single-flight `SessionManager.refresh()`. `socketUrl` is
    now the socket ORIGIN (`wss://host`), not a `/ws/chat/` base — the paths are
    the streams'. Everything else the substrate's client takes (`webSocket`,
    `schedule`, `random`, `now`, `heartbeat`, `reconnect`, `protocols`,
    `session`, `degradation`) passes straight through.
  - **The removed exports**, all of them the deleted client's:
    `createChatSocket`, `browserWebSocketFactory`, `canOpenWebSocket`,
    `chatClosePolicy` and the nine `CHAT_WS_CLOSE_*` constants,
    `chatSocketTarget` + `CHAT_WS_BEARER_SUBPROTOCOL` +
    `CHAT_WS_TOKEN_QUERY_PARAM`, `decodeServerFrame`, `parseServerFrame`,
    `CHAT_WS_REPLAY_LIMIT`, `CHAT_WS_RESYNC`, `deriveChatSocketBase`,
    `chatStreamId`, and the types around them (`ChatSocket*`, `Chat*Frame`,
    `ChatClosePolicy`/`ChatCloseAction`/`ChatCloseReason`, `ChatCredential*`,
    `ChatConnectionState`, `ChatReconnectOptions`, `ChatWebSocketFactory`,
    `ChatStreamKey`, `ChatConversationStream`, `ChatInboxStream`).
    The close codes, the frame decoder and the transport are
    `@stapel/realtime`'s now — one table, one implementation. What replaces the
    chat-specific half is `ChatStream` + `chatStreamForConversation` +
    `deriveChatSocketOrigin` + `chatSocketUrlForStreamKey`, and the payload
    readers `readChatMessageFrame` / `readChatMarkerFrame` /
    `readChatActivityFrame` / `readChatInboxFrame`.
  - **`ChatDegradedReason` changes.** `renewing_credential` and `unreachable` are
    gone; `never_connected`, `reconnecting_long`, `revoked` and
    `origin_not_allowed` are new. Their i18n keys move with them, in en, ru and
    es.
  - **The bags change.** `ConversationThreadBag.connection` is replaced by
    `status` (the substrate's `RealtimeStreamStatus`), and both bags gain
    `reconnect()`; the thread bag gains `socket`.

  **The inbox has a socket now.** `ws/chat/inbox` (stream `chat:user:<id>`) has
  existed since stapel-chat 0.4.0 while `streams.ts` declared, as a fact about
  the backend, that the conversation list had none — so it polled forever, and a
  chat that polls its inbox is a polling chat however live the open thread is.
  `<ConversationList viewerId={me.id}>` subscribes to it. The id is required
  rather than inferred: the route carries no user segment, the server derives the
  key from the session, and a client that guessed would open a socket that
  silently delivers nothing. Without it the list polls and says `no_socket`.

  **The resume cursor is `rev_seq`, not `seq`.** The envelope's `seq` is the
  journal cursor; the payload's `seq` is the message's place in the thread.
  `hello{last_seq}` now carries `threadLastRevSeq()` — a max over the window,
  because editing an old message gives it the newest `rev_seq` while it stays
  where it is. Conflating them dropped every edit and every tombstone across a
  resume; `applyRevision` folds those in where no anchored refetch can reach
  them, over the fields both transports spell identically.

  **Chat is the substrate's one documented socket-WRITE exception**, and
  `createChatSocketWrites` types all six frames —
  `send`/`edit`/`delete`/`read`/`delivered`/`activity` — each carrying a
  `client_msg_id` the server echoes back, so a retry after a dropped socket is
  one bubble and not two. It is a seam, not the default: `useSendMessage` still
  POSTs, because a socket refusal is a protocol code with no i18n key while the
  REST answer is the persisted row and a real error envelope.

  **Degradation is named, including "configured but never connects".**
  `RealtimeState.degradation` gives `never_connected` — the state a deployment
  can sit in for months, and the state this pair was in — as a different sentence
  from `reconnecting`. The substrate's version was verified against the built
  package before being depended on, not assumed.

  **The tests stopped lying.** Before `test/handshake.test.ts` was added, all
  eighteen of this package's socket tests injected a fake factory standing
  exactly where the only `new WebSocket()` call stands, so 100% of them bypassed
  the line that decides whether a credential travels — which is how a green suite
  coexisted with a chat that had never authenticated a socket, and the shape the
  50 tests deleted here still mostly had. Nothing is injected in front of that
  seam any more: the double stands at `globalThis.WebSocket` and speaks the real
  wire —
  `test/chatServer.ts` reproduces `ResumableStreamConsumer` (welcome, bounded
  replay, `resync`, `seq` dedup) and `_heartbeat_loop` — including the 4408 it
  closes with when no `pong` comes back. `test/wire.test.ts` proves the two
  things that were false: a frame the server builds decodes to a message, and
  thirty heartbeat windows later it is still the same socket, never reopened.

  Also: the conversation list gained the transport tag the thread already had
  (one `<TransportTag/>`, so a new degradation cannot be wired into one screen
  and forgotten on the other), and the `i18n/ru` size budget rises to 4.5 KB for
  the four new named degradations.

- f452cfe: Stop showing the degradation sentence on healthy screens, and theme the default skin.

  **"Refreshing every few seconds" was a standing banner, and that is a
  regression of the defect it was written for.** `TransportTag` renders the named
  degradation when there is one and falls back to a TRANSPORT label when there is
  not. `transport` reads `"polling"` for every state that is not live — including
  the three healthy ones: a socket still connecting, a socket deliberately held
  back until the thread window loads (`socketEnabled: loaded`), and a `resync`
  catching up. The label for `"polling"` was "Refreshing every few seconds", so a
  perfectly healthy thread printed the pair's own complaint copy from its first
  frame until the socket opened, and a thread whose window was still loading
  printed it for as long as the read took. `chatDegradation` was right the whole
  time; the sentence was keyed on the polling timer being armed rather than on
  anything the seam could prove.

  The original defect was a true sentence nobody could act on. This was the same
  sentence shown when it was false, which leaves a person no way to tell a fixed
  chat from a broken one and teaches them to skip the one message that matters.

  `chat.transport.polling` is DELETED in all three locales rather than left
  unused — an unreachable key is a sentence waiting to be wired back up by the
  next person who needs "a polling label". The healthy fallback now says the true
  thing: `chat.transport.connecting` ("Connecting…"), and
  `chat.transport.catching_up` for a `resync`, which the tag can now tell apart
  because it takes the stream `status` the bag already carried. Every sentence
  about refreshing on a timer belongs to a named degradation — the only place the
  seam can prove it. `test/degradation.test.tsx` asserts a live socket renders
  the live label with no `data-degraded` and nothing matching /refreshing/, that a
  still-connecting socket says nothing about refreshing either, that a socket
  which really never connects still SAYS SO, and that no healthy-path label in
  en/ru/es mentions refreshing.

  **The default skin had no theme root.** `src/default/**` rendered antd
  `Card`/`Typography`/`Tag` with no `ConfigProvider` of its own, so in a dark
  document with none above it antd fell back to its LIGHT algorithm — tracker
  \#26's failure, and how six of this pair's stories were photographed as white
  text on a black field. New `ChatSkinTheme` delegates to
  `@stapel/tokens-antd/skin`'s `SkinTheme` (reactive `useThemeMode()`, painted
  surface, 44px phone control height) and every shipped surface wraps itself in
  it. A hand-painted background would not have fixed it: the Card, the tag's
  semantic colours and every border come from the algorithm.

  **The demos photographed the broken deployment as the normal one.** The harness
  turned the socket off for every variant, so every frame of the catalogue wore
  "Live messages are off here — refreshing every few seconds instead". It also
  meant the freshness seam POLLED, and a poll refetches with `type: "active"`,
  which walks straight through `staleTime` and replaces a seeded variant three
  seconds after anyone opens it. The harness now mounts a realtime client that is
  already live on its first synchronous read (`useStream` seeds its state from
  `client.streamStatus` during render, which is the only way a static shot can
  show a live chat at all), and `socket: "off"` is opt-in — used by one variant,
  `no-live-socket`, which is where the named degradation is photographed. A `dark`
  variant photographs the theme root.

- 45450c7: **`renewing_credential` comes back, as a question.** The wire cutover deleted
  this named degradation deliberately: `@stapel/realtime` reported a stream
  mid-refresh as plain `reconnecting`, so the pair could not tell a credential
  renewal from a network blip, and a module that cannot know a thing must not
  print a sentence claiming it. The substrate publishes
  `RealtimeState.refreshing: { since } | null` now — set when a 4401 enters
  core's single-flight `SessionManager.refresh()`, cleared when it lands, for all
  three outcomes alike — so the pair can, and does.

  `ChatDegradedReason` gains `renewing_credential`, with
  `chat.transport.degraded.renewing_credential` in **en, ru and es**. The copy is
  a question ("Checking your session — live messages are waiting on the answer."),
  because at the moment it is on screen nobody knows the answer and one of the
  three things it can land on is being signed out.

  **It renders off `refreshing`, never off a state.** The aggregate reads
  `reconnecting` in this window, which is also what an ordinary drop reads;
  `refreshing` is the only thing that knows which of the two is happening. The
  seam's own `transport` flattens to `idle` there — no socket, no timer armed —
  and `chat.transport.idle` is "Paused", which a person reads as "all is well" at
  the exact moment their credential is being renewed. That is the trap, and
  `test/refreshWindow.test.tsx` asserts explicitly that the tag says neither
  "Paused" nor "Live".

  **Debounced on `since`: `RENEWING_CREDENTIAL_DEBOUNCE_MS` = 750 ms**, one
  exported constant with its reasoning beside it. A healthy refresh is one round
  trip and lands well inside that; a sentence about someone's sign-in that
  flashes for 80 ms is worse than saying nothing. 750 sits above a healthy
  refresh even on a slow mobile link (where the round trip alone can be
  300–500 ms, so 500 would still flash) and below the ~1 s at which a stalled
  screen stops reading as latency and starts reading as broken. `useChatFreshness`
  arms one timer, from the same constant, for the moment the window crosses it.

  **It never becomes a promise.** `withRenewingCredential` (also exported, for a
  host skin that replaces the tag) is pure and reads only the CURRENT field —
  no latch, no "was refreshing". An answer outranks a question, so it cannot
  speak over `sign_in_required`, `forbidden`, `revoked`, `origin_not_allowed`,
  `unsupported` or `no_socket`; it only sharpens a silence already being reported
  (`reconnecting`, `reconnecting_long`, `never_connected`). The instant the field
  clears, the three landings read exactly as they did before: renewed reconnects
  at once, no verdict backs off with the session intact, refused says
  `sign_in_required` — each pinned by a test that puts the window on screen
  first.

  New exports: `RENEWING_CREDENTIAL_DEBOUNCE_MS`, `withRenewingCredential`.

## 0.3.1

### Patch Changes

- The floor states what the imports already require: `@stapel/core >=0.16.0`

  `SignInCta` and `SignInCtaProp` first shipped in `@stapel/core@0.16.0`, and
  this package has imported them since. The declared peer floor still said
  `>=0.15.0`, which npm would have honoured — installing a core with no such
  exports, and failing the host's typecheck on symbols this package's own
  `.d.ts` references.

## 0.3.0

### Minor Changes

- 3e2e2a3: A blocked control now carries the door, not just the reason: `signIn`

  `actionBlocked` ended the grey-rectangle incident by making every switched-off
  control state its reason. It did not end the next one. "Sign in to save this",
  "sign in to leave a review", "sign in to message the seller" are reasons whose
  next action is a LINK, and no pair took one — so the storefront had to put its
  own notice a screen away from each of the three controls it was about, and
  named it a gap rather than shipping it (Wave D, G-3).

  All three now take the same prop, core's `SignInCta`:

  ```tsx
  <ListingCard listing={row} signIn={{ href: `/login?next=${here}` }} />
  <ReviewsPanel target={target} signIn={{ href: `/login?next=${here}` }} />
  <StartChatButton sellerId={sellerId} signIn={{ onSignIn: () => openModal() }} />
  ```

  `{href}` **or** `{onSignIn}`, never both. Omit it and the reason renders alone,
  with no trailing whitespace where the link is not — a host with no sign-in
  route is a supported host.

  Two more things each pair had to fix to make the door reachable:

  - **listings**: the favourite's reason lived only in a `title` on a DISABLED
    button, which receives no pointer events in any browser — core's own
    `actionGate.ts` calls that "a reason nobody can read". It is now text beside
    the heart (`listings-card-favorite-blocked`), with the link inside it. The
    heart is still never hidden from a visitor.
  - **chat**: `StartDirectChat` had no mandate gate at all, so a visitor could
    press "message the seller" and collect a 401 — a refusal delivered at the one
    moment it is useless. The axis is now the first arm of its `firstBlock`, read
    through core's `MandateSource` seam. `member` may write; `guest`/`anonymous`
    are told to sign in; `asking` says we are still asking. `unavailable` stays
    AVAILABLE on purpose: that is what core answers outside a `<MandateProvider>`
    too, and a host that never wired the axis must not lose its button — "we
    could not ask" is not "you may not". This raises chat-react's `@stapel/core`
    floor to `>=0.15.0`, where `useMandate`/`matchMandate` shipped.

  The link's LABEL is each pair's own (`listings.card.sign_in`,
  `reviews.form.sign_in`, `chat.start.sign_in`), in all three locales — core
  floors `en` and `ru`, and these pairs also ship `es`.

## 0.2.0

### Minor Changes

- ca35e19: New pair: `@stapel/chat-react` — the React half of `stapel-chat`, wiring both
  of its transports behind one seam.

  The storefront spec ruled polling-only for chat v1, and it was right about the
  fleet it surveyed: the resumable consumer existed but `stapel_chat.routing`
  exported nothing, so no host could mount it. stapel-chat 0.2.2 ships that mount
  (`ws/chat/<uuid:conversation_id>`). So this pair carries **two transports and
  one seam** — `useChatFreshness(streamKey, mapToQueryKeys, { fallbackRefetchInterval })`,
  deliberately the signature the realtime substrate reserves for
  `useSignalInvalidate`:

  - a typed client for the module's own protocol — `hello{last_seq}` → `welcome`
    → replay → `replay_done` → live frames, seq-deduped on both ends, resume from
    the cursor the STORE holds (not the one the socket opened with), `error{resync}`
    forwarded verbatim, close codes 4401/4403 treated as answers rather than
    faults (no reconnect), everything else reconnected with jittered backoff;
  - polling by `seq`, visibility-aware, with exponential backoff on consecutive
    failures — used whenever the socket is not carrying the stream, and for the
    inbox, which has no socket at all (the module fans out per thread).

  Both ends do the same thing with what they learn: refetch the thread query,
  whose query function advances the window BY SEQ
  (`?direction=prev&anchor=<tip>`). The screens are written once and the tests
  run against both transports. Writes never go over the socket: the `send` frame
  is typed (a mirror must be complete) and never emitted, because its refusals
  carry socket-local codes with no i18n key and no remediation, while
  `POST …/messages` answers with the persisted row and a real error envelope.

  Surface: `<ConversationList>` (server-computed unread counts, as a LoadState so
  a badge cannot read "0" during an outage), `<ConversationThread>` (a contiguous
  seq-ordered window — a hole is re-read, never stitched — with backfill and an
  automatic, monotonic read marker), `<MessageComposer>` (code-point length
  counting, so an emoji is one character on both sides of the wire), and
  `<StartDirectChat>` — "message the seller", get-or-create over the module's own
  participant-pair idempotency. An opt-in antd skin at `@stapel/chat-react/default`
  and a member-surface nav entry.

  Two contract facts recorded rather than papered over:
  `CreateConversationRequest.scope_key` is ignored by the server, so a direct
  thread cannot be scoped to a listing and the pair exposes no argument that
  pretends otherwise; and stapel-chat ships no `translations/` directory, so the
  pair authors ru/es for the twelve error keys the module owns (the
  stapel-forms/stapel_attributes precedent) while the cross-cutting keys come from
  stapel-core's catalogue.
