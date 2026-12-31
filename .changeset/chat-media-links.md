---
"@stapel/chat-react": patch
---

A voice message or a video that stops loading is tried again, and a poster shows when the site and the API are on different addresses.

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
