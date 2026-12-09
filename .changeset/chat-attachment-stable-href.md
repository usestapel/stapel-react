---
"@stapel/chat-react": patch
---

Attachments open at the wire's stable `href`. `attachmentUrl(attachment, base?)` now prefers the module's non-expiring link (resolved against the chat API's origin) over the ladder's signed URL, so a document row gets its download link instead of "no link", and a video or voice clip plays through a URL that does not lapse while the thread is open. New export `resolveAttachmentHref(href, base?)`.
