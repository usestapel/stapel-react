---
"@stapel/core": minor
---

One request instead of two after a 401 that answers what was sent.

- `error.401.invalid_credentials` is handed on as it is: no refresh, no repeat. The same for `refresh_invalid`, `refresh_not_provided`, `refresh_revoked`, `share_passcode_required`, `gdpr.closure_token_invalid` and `gdpr.closure_token_expired`.
- New, optional: `checksProof: true` in the options of a request that carries a password, a one-time code or a single-use token. Its 401 is refreshed and repeated only with `error.401.unauthorized`, `sign_in_required` or `qr_auth_required`; with another code, or none, one request is sent.
- Every other 401 is refreshed and repeated once, as before.
- A `ReadableStream` body is not sent a second time: after a refresh the call ends with its 401, and where a step-up is asked for it ends with its 403, without `onVerificationChallenge`.

Nothing to change in host code for this. `@stapel/auth-react` up to and including 0.40.0 does not set the option: with it the codes of the first point apply.
