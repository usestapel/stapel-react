---
"@stapel/auth-react": patch
---

**Upgrade.** Roll out the front end with this version before the backend moves to a `stapel-auth` release that applies its session request check to `GET token/refresh/` too. No code changes; every `stapel-auth` release accepts the new request. Mocks and proxies of your own that answer only `GET token/refresh/` need `POST` as well.

An app whose API is on another origin: the renewal now has a CORS preflight, like every other write of this package. The API's CORS settings have to allow the method `POST` and the header `X-Requested-With` for the app's origin. The `django-cors-headers` defaults, which `stapel-core` uses, allow both; a `CORS_ALLOW_HEADERS` list of your own needs `x-requested-with` in it. With `STAPEL_JWT_COOKIE_CSRF` on, nothing more is needed.

**In cookie mode the session is renewed with `POST token/refresh/`.** It was a `GET`. The request has no body and carries `X-Requested-With: XMLHttpRequest`, as sign-out already did. With `cookieMode: false` a refresh token held by the page goes in the body of a `POST`, as before.

- A server that answers 405 to the `POST` is asked by `GET`, and by `GET` from then on until the page is reloaded.
- Any other answer is final, as before: 401 and 403 sign the user out after one request; no answer, 429 and 5xx keep the session.

Size cap of the main entry: 31.65 -> 31.75 KB (measured 31.71).
