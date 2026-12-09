---
"@stapel/chat-react": minor
---

The default thread draws a messenger: bubbles with an 18 radius, 6 toward a grouped neighbour and a tail on the last line of a run; the reader's lines on the accent-tinted surface and the other side's on the raised one; the time, the edited mark and the ticks (sent / delivered / read from the participants' markers) inline at the end of the last text line; day chips with a floating copy while scrolling; 2 between lines of a run and 6 between runs. A right-click opens the message actions at the pointer and a long press opens them as a sheet (reply, copy, edit and delete for the author); a double click, a double tap or a swipe toward the start edge replies, and the quoted line is drawn in the bubble and jumps to the original.

A send now empties the box at once and stays on screen as an outgoing line — a clock while it is in flight, an error mark with "Send again" / "Discard" when it fails — drawn from the send mutation's own state.

Headless additions: `threadLayout`, `messageReceipt`, `dayKeyOf`, `dayLabelKind`, `DEFAULT_GROUP_GAP_MS` and their types; `useEditMessage` / `useDeleteMessage` (`PATCH` / `DELETE …/messages/{id}`, folded in place) and `ChatApi.editMessage` / `deleteMessage`; `chatQueryKeys.send(conversationId)` as the send mutation's key; `<MessageComposer replyTo clearOnSubmit onSubmit>` and `bag.reset()`; `SendMessageVariables.descriptors` (local only, never sent).
