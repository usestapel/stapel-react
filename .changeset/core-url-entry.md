---
"@stapel/core": minor
---

New entry `@stapel/core/url`: one place that decides where a link leads. No React, and nothing reads `window` at import.

- `safeReturnPath(raw, origin)` and `relativeReturnPath(raw)` return the path to go to for a `?next=`-style value, or `null`. The value is resolved before it is checked, so navigate to the returned path.
- `pageOrigin()` is the page's origin, `undefined` without a `window`.
- `safeHref(raw, { schemes?, base? })` returns the `href` for an address that came as data, or `null`; links with other schemes are shown as text. The default schemes are `LINK_SCHEMES` (`https:`, `http:`, `mailto:`, `tel:`); `WEB_SCHEMES` is the first two. An address with a user name or password is `null`. With `base`, relative values resolve against it and an empty value stays `null`. Blanks around the value are trimmed first. An accepted `https:` link can still lead to any site; the check is about the form of the address, not who owns it.
- `trustedUrl(url, reason)` returns `url` unchanged and states why it needs no check.

Additive: the main entry does not export these names and has not grown.
