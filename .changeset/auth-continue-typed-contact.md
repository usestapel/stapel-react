---
"@stapel/auth-react": patch
---

**Upgrade.** Only for a skin of your own on `<PasswordlessLogin>`, `createOtpFlow` or `otpStage`: the step `alreadySignedIn` has a new optional field, `mismatch`. When it is `true`, say that the account may not be the one for the contact that was entered, let a screen reader hear it, and keep the initial focus off "Continue". Nothing breaks without it.

**The signed-in step says when its account is not the contact that was entered.** With an email or phone entered and another account signed in, the step named that account with the focus on "Continue", so one more Enter went on as it. Now the step adds "This is not the address you entered" or "This is not the number you entered", and the focus is on the step as a whole, which has a visible focus ring and which a screen reader reads out with both sentences. Enter does nothing there; "Continue" still works once it is pressed or reached with Tab. The same holds when "Continue" finds that the server names another account: the focus leaves the button.

- Compared are email with email, trimmed and in any case, and phone with phone by the digits, country code included. An account without a contact of that kind counts as another one.
- The contact has to be verified on the account (`is_email_verified`, `is_phone_verified`): proving one that is not may open another account. The same contact unverified gives "This may be another account" and no focus on "Continue". So does a server that does not send the flags, and an account named by a username that is the contact entered.
- While no account is named ("You are signed in"), the step says "This may be another account". When the account is then named and has the contact, the sentence goes and "Continue" gets the focus.
- The same verified contact, or none entered: as before.
- The contact that was entered is not repeated on the step.

New keys, in en, ru and es: `auth.sign_in.not_this_email`, `auth.sign_in.not_this_phone`, `auth.sign_in.maybe_other`.

Known limits:

- A contact written in a way that only the server reads as the same one (a phone without its country code, passed by a skin of your own) counts as another.
- The sentence is in the description of the focused step and in a live region, so a screen reader may say it twice.

Size caps: the main entry 31.55 -> 31.65 KB (measured 31.63), `default` 81.65 -> 82 KB (81.92), `i18n/ru` 20 -> 20.05 KB (20.01).
