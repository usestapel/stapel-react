---
"@stapel/auth-react": minor
---

The QR return path is resolved before it is sent; address segments are encoded. A QR sign-in started with a return path that is not a relative path (`/...`) is refused before the request is sent, with the same error the server answers. Requires `@stapel/core` 0.39.0 or newer.
