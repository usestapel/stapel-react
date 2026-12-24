---
"@stapel/auth-react": patch
---

**A first email or phone can be added on the security page.** The change routes prove the current value first, so without one the server answers `error.400.no_current_value`. The contact panels follow the account:

- no value: "Add phone" / "Add email" (`auth.sec.change.add_cta`; en, ru, es). The value, then the code, by `request/` and `verify/` with `for_current_account: true`: the form, errors, resend wait and notices of a contact that is confirmed again;
- a value, confirmed or not: "Change", which starts with a code to that value;
- a guest, or an account that neither `me/` nor the session gives: no action. A failed read is said on the card.

**The sign-in step of a browser that is signed in already names the account.** The server's 409 names nobody, so where the session does not hold the account the step reads `me/` once, for the name only; the session adopts nothing before "Continue". A contact sent as an empty string counts as none, here and in `<AccountMenu/>`. Without a name the step says "You are signed in". "Continue" reads `me/` every time, also where the session holds an account: with shared cookies another tab may have signed in as somebody else. An account other than the one on screen is shown first, and going on as it replaces the session's. Without an answer the form comes back with the error.

While the step is shown, `<AuthPanel>` offers "Continue" and "Sign out" only: the other tabs, passkey, QR, OAuth, SSO, password and link sign-in, the guest entry and the switch to registration come back after "Sign out". This holds in both variants and both chromes. A skin of your own does the same on the step `alreadySignedIn`.

Closing a contact or password notice goes through on a host session that has no dismiss member and whose `subscribe` calls back at once.

Known limits: this is not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own, nor against a live stapel-auth 0.58.0. While a released contact is reported, the session state carries a symbol-keyed report counter, which a strict deep-equality matcher in a host test sees as an extra key.

The `default` entry measures 81.38 KB with the two; its size cap goes from 81.3 to 81.65 KB. The main entry measures 31.36 KB; its cap goes from 31.3 to 31.55 KB.
