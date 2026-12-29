---
"@stapel/auth-react": minor
---

**Upgrade.** On stapel-auth 0.58.0 or later the default skin changes in three places without a code edit. On an older one two things are new: the reads of the account menu named below, and the cards give up a call to `request/` or `verify/` that is on its way when they are left. A skin of your own on `useContactConfirm` has one change: the form gives up its call when it is unmounted, so keep it mounted until `confirmed`. A test of yours that compares the options of `otpRequest` or `otpVerify` exactly needs a change: the calls that confirm a contact pass `signal` beside `forCurrentAccount: true`.

- **`<AuthPanel>` that signs people up with a password** (`registrationAnchors` with `"password"`): after the sign-up the panel shows one more step, the code sent to the contact, before it calls `onAuthenticated` or follows `?next=`. End-to-end tests of such a host need that code, or press "Not now". A host that leaves the page by itself as soon as the session is authenticated takes the person past the step: leave from `onAuthenticated`.
- **The email and phone cards** (`<SecuritySettings>`, `<AuthenticatorChangePanel>`, `<EmailChangePanel>`, `<PhoneChangePanel>`) of an account whose contact is not confirmed: a notice with "Confirm email" or "Confirm phone", and "Change" opens the form for the new value, filled in with the present one, instead of the code to the present one. An end-to-end test of "Change" on such an account enters the new value, presses "Send code" and enters one code; give the test account a confirmed contact to keep the change with two codes.
- **`<AccountMenu onOpen>`** of such an account: one more item, "Email not confirmed" or "Phone number not confirmed", which calls `onOpen`. For it the menu reads `me/` and the capabilities when it is opened by an account that the session has as not confirmed, on any version of stapel-auth, so mocks need to answer both.

**A sign-up with a password confirms its contact right away.** The account is created and signed in first. Then the same panel names the email or phone, sends a code to it and takes the code.

- "Change address" or "Change number" beside the contact: the code goes to the new value, and once it is entered the account has that value in place of the first one.
- "Resend code" counts the wait down.
- "Not now" goes on without the code. The step says what that means: the contact can be confirmed later and cannot be used to reset the password until then.
- When no code can be sent, the error is shown and "Not now" is there. A contact that another account has confirmed is said to be taken; the person stays in the account just created.
- Both ways on call `onAuthenticated`, or follow the return path, once. A reload during the step goes there too and does not bring the step back.
- A guest who signs up with a password gets the same step.
- An answer to the code that arrives after the person has left the step or signed out, or while another account is signed in, is ignored, and the call is given up where it can be. A form left open through a sign-out starts empty for the next account. The same goes for the cards of the security page and for `useContactConfirm`. If the server had accepted the code, the next read of `me/` shows the contact as confirmed.

There is no step when the contact is confirmed already, when the account has none, or when the capabilities do not say both that the server sends codes to that kind of contact and that it keeps them to the signed-in account (`contact_proof.current_account`).

**A contact that is not confirmed is said to be so.** The email and phone cards of the security page show "Email not confirmed" or "Phone number not confirmed" with "Confirm email" or "Confirm phone", which sends the code at once. "Change" on such a contact asks for the new value and one code to it, with none to the unconfirmed one. While a delayed change is under way, its banner alone is shown. All of this only where the capabilities say what the step needs. `<AccountMenu onOpen>` has the same line as an item that opens the account section; it reads `me/` and the capabilities for that, only while the menu is open and the session has an unconfirmed contact.

A skin of your own adds the step itself: `contactToConfirm(user, capabilities)` names the contact or `null`, and `useContactConfirm(channel, { sendTo })` sends the first code without a form. `<PasswordRegister>` takes `onRegistered(result)`, called just before the session takes the answer. `useCapabilities(enabled)` can wait, as `useMe(enabled)` does. `createContactConfirmFlow` has `stop()`, which the hook calls on unmounting, on a sign-out and for another account; a host that drives the flow itself calls it there. `otpRequest` and `otpVerify` take an `AbortSignal` as `options.signal`.

New keys, in en, ru and es: `auth.confirm.email_title`, `auth.confirm.phone_title`, `auth.confirm.sending`, `auth.confirm.change_email`, `auth.confirm.change_phone`, `auth.confirm.later_note`, `auth.confirm.not_now`, `auth.confirm.email_not_confirmed`, `auth.confirm.phone_not_confirmed`. New funnel steps: `flow.auth.after_sign_in.confirmContact`, `contactConfirmed`, `contactSkipped`, and those of `flow.auth.contact_confirm`.

Known limits:

- The panel's own sign-up form asks for an email only; an account that comes back with a phone and no email gets the step for the phone.
- A password signs in with the email of the account or its username. An account signed up with a phone alone has that number as its username, and correcting the number in the step does not change the username.
- For a reload the step keeps the account id and the path of the page in local storage, until the step is over or the person signs out on any page that runs this package. A second tab opened on the same page meanwhile goes straight on, without the step. Without local storage, a reload with the session restored before the panel is drawn shows the sign-up form. After closing the tab on the step, the next visit to the same page goes on from there once.
- The step sends no captcha token. Where the server asks for one, its refusal is shown and "Not now" goes on.
- Not checked in Safari or Firefox, on a real phone, with a screen reader, or against a live server.

Size caps: the main entry 31.65 -> 32.45 KB (measured 32.4), `default` 82 -> 83.95 KB (83.89), `i18n/ru` 20.05 -> 20.25 KB (20.22), `i18n/es` 17.2 -> 17.4 KB (17.36).
