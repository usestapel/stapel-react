---
"@stapel/auth-react": patch
---

Upgrade: no action. A renewal answered with anything other than 401 or 403 no longer ends the session: the session is kept and the failure is reported to the caller. This corrects the 0.37.3 note, which listed 405 among the answers that end the session.

Only 401 and 403 answers to `POST token/refresh/` sign the user out, after one request. Any other error status, no answer, a 2xx with an empty or `null` body and, in bearer mode, a 2xx whose body holds no usable `access` and `refresh` pair all keep the user, the tokens and the stored session: each waiting request rejects with its own 401 `StapelApiError`, `session:refresh-unavailable` is emitted, `onTeardown` and `onSessionLost` are not called, and the next request answered 401 renews again. In cookie mode the cookies are the result, so a 2xx with any other body is a renewal, as before. When it is the renewal at a cold start, the page starts signed out as before, and `session.getAccount()` is `"unknown"` instead of `"none"`. Sign-in, sign-out and `me/` answers are handled as before.
