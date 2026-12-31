---
"@stapel/chat-react": patch
---

A sent file arrives with its name and size. Before, the send carried only
`{key, type}`, so the receiver saw an unnamed document: files added through
`useAttachmentDraft` / `MessageComposerBag.attachments` in
`@stapel/chat-react` 0.19.0 through 0.33.0, and files sent with
`MessageComposerBag.sendFiles` (the default skin's attach menu) in 0.32.0 and
0.33.0. The `name` and `bytes` the uploader answers in `descriptor` are sent,
else the chosen file's own. Voice messages are sent as before.

The type of `AttachmentDraftBag.payload` gains optional `name` and `bytes`.

Hosts have nothing to do. Messages already sent stay without a name.
