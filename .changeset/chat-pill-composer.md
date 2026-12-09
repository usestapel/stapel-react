---
"@stapel/chat-react": minor
---

The default composer is a messenger row: an attach disc, a pill holding the text (up to five lines) with the send disc inside it, and the microphone outside — the mic while the field is empty, the send disc as soon as there is something to send. Above the row: the reply / edit strip (accent bar, optional thumbnail, close), then the staged attachments. Enter sends and Shift+Enter breaks a line; editing a line puts its text in the box and Save sends `PATCH …/messages/{id}`. The character counter appears only near the cap. The attach disc opens a menu anchored to it on pointer / wide layouts and a bottom sheet on narrow touch screens: Photo and Video through the system camera (`<input capture>`, touch devices only), Gallery, File. New export from `/default`: `AttachMenu`.
