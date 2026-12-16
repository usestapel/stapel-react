---
"@stapel/chat-react": minor
---

Follow stapel-chat 0.18.0. A reply's quote is drawn from `MessageResponse.reply_preview` when the original is not loaded (author, text, attachment kind and thumbnail, deleted, hidden or moved as of the read) instead of "Earlier message"; a loaded original still wins. New `useChatCapabilities` (`GET capabilities`: attachment and activity registries, limits, edit window) and `useChatMessage` (`GET` one message by id), with the `ReplyPreview`, `ChatCapabilities`, `ChatAttachmentTypeInfo` and `ChatActivityStateInfo` types.
