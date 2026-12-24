---
"@stapel/auth-react": patch
---

`credentialsRemoved` and `useCredentialsRemoved()` hold the kinds the contract documents (`password`, `passkeys`, `totp`, `oauth`), each once; any other value from a sign-in answer, the address or storage is ignored. The 0.36.0 entry says that a custom skin reads the raw list, unknown values included: that is true of 0.36.0 and no longer true from this version. The `credentials_removed` and `contact_released_from_another_account` parameters are taken off the query in every percent-encoded spelling of their names, with the other parameters kept as they are.

A host session object without `dismissContactReleased`, `dismissCredentialsRemoved` or `getAccount`, or an api object without `changeDelayedRequestNew`, is handled: closing a notice hides the report on screen and a later report is shown, a sign-in reads the account from the session state, and the delayed change request ends in an error. A development build names the missing member once in a console warning. The members stay required in the types.

Known limits:

- A host that builds the session state itself and has no `dismissContactReleased`: a second released-contact report for the same account stays hidden unless `contactReleased` was cleared in between.
- A host that builds the session state itself and has no `dismissCredentialsRemoved`: copying the `credentialsRemoved` array on an unrelated update shows a closed notice again. Keep the same array until there is a new report.
- As before, `restore()` called right after a notice is closed may read storage before the dismissal is written, and the notice is then shown again.
