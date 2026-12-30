---
"@stapel/auth-react": minor
---

**Upgrade.** A host that uses the shipped panels changes no code. A skin of your own has two members that can now be `undefined`, because the number of cells is not known until the server has said it: `OtpChannelInfo.codeLength` (from `useOtpChannel`) and `ContactCodeForm.codeLength` (from `useContactConfirm` and `useDelayedContactChangeRequest`). TypeScript points at each place.

```tsx
// before
const { codeLength } = useOtpChannel(channel);
<Cells length={codeLength} />;

// after, in the component mounted for one code (`stage` is `otpStage(bag.state)`)
const codeLength = useCodeLength(channel, stage.codeLength);
if (codeLength === undefined) return <CellsPlaceholder />;
<Cells length={codeLength} />;

// after, with `useContactConfirm` or `useDelayedContactChangeRequest`
{form.codeLength === undefined ? <CellsPlaceholder /> : <Cells length={form.codeLength} />}
```

`useOtpCodeEntry({ length })` takes `undefined` and submits nothing then. Do not write `codeLength ?? 6`: that is the six cells that turn into four.

- **When the capabilities are read.** `<AuthProvider>` sends `GET capabilities/` once as it mounts, also on pages that never show a form; before, the first widget did. It is one public request for the whole page: a sign-in, a sign-out, another language, StrictMode or a second provider on the same `QueryClient` add none. After five minutes a newly mounted widget reads it again in the background. Mocks and tests that fail on an unknown request need an answer for it wherever `<AuthProvider>` is mounted; `createAuthRuntime({ capabilities: { read: "demand" } })` leaves it to the first widget.
- **A mock without capabilities shows no form.** Tests that left `capabilities/` out and relied on six cells or on the default methods must answer it.
- **An answer has to be the document.** One without `login` (with its `oauth` list), `registration` or a non-empty list of `methods` counts as a failed read. Every supported stapel-auth sends all three; a mock with `methods: []` needs its methods.
- **The query has its own rules.** What you set in `defaultOptions.queries` of your `QueryClient` (`throwOnError`, `suspense`, `select`, `placeholderData`, `initialData`, `retry`, `networkMode`, `gcTime`, `staleTime`, the `refetch…` options) does not apply to the capabilities. A failed read is repeated by this package after 1, 2, 4, 8, 16, 32 and then every 60 seconds, when the network returns and when the tab is looked at, only while something that needs the answer is on the screen. No answer in 15 seconds counts as failed; a late answer is still taken.
- **Loading and error states.** Until the answer `<AuthPanel>` shows its title and a placeholder of the form's shape, without a field, a method, "Create an account" or "Continue as guest". A failed read shows "The form did not load…" with "Try again" in the same place. The cards for password, email, phone, authenticator app and passkeys, mounted on their own, show a placeholder card where they rendered nothing, and `<SecuritySettings>` shows its title and one placeholder, then all sections at once. Snapshots of these states change.
- **End-to-end tests** wait for the field, not for the panel: `await page.getByRole("textbox").waitFor()` before typing. `[data-testid="auth-form-wait"]` is on the screen until then.

**The sign-in form is drawn once, with the methods and the number of cells the server has.** A code of four digits no longer starts as six cells: no length and no list of methods exists before the answer, in the panels or in the hooks. The documented default of six is used only where an answer came without the length, or with one that is not a whole number from 1 to 8.

**The number of cells belongs to the code.** It is `code_length` from the answer that sent the code where the server says it, and the capabilities' length of that channel otherwise. `code_length` is announced for stapel-auth 0.59; it is read whenever the server sends it, in sign-in, registration, contact change and confirmation, password change and password reset. This has not been checked against a server that sends it. A later read of the capabilities never changes the cells of a code that was sent; a code sent again with another length does, and the cells are then empty with the focus in the first.

**`queryClient.clear()` takes nothing away.** The answer is kept with the runtime, so the sign-in form after a sign-out or a lost session is there at once, without a request. Cleared, removed, reset or cancelled while the read is on its way, the read goes on and the form appears. After a failed read a clear asks nothing before the pause is over, also in a host that clears on every query error: the message with "Try again" stays, and the button asks at once. The pauses belong to the runtime, so two query clients on one runtime share them. A clear is therefore no way to read again: `queryClient.invalidateQueries({ queryKey: authQueryKeys.capabilities() })` is, outside such a pause.

**A form in use is left alone.** A background read that fails does not touch any form. One that brings other methods leaves `<AuthPanel>` as it is from the first press or key in its form; the focus the form takes by itself does not count, so an untouched form is drawn anew. The cards for password, email, phone, authenticator app and passkeys stay from the moment somebody has started in them, also when the server turned that feature off meanwhile: until the dialog is closed where the card opens one (authenticator app, passkeys), otherwise until the change is finished or the page is left. The entry and the form of the delayed contact change go only when the server says so; a failed read takes them away no more, and one that failed before they were offered is repeated. `<OAuthLinks>` keeps its list through a failed background read.

**A host that has the document hands it in**: `createAuthRuntime({ capabilities: { initial, readAt } })`. The first frame has the form, also in HTML rendered on a server. With `readAt` nothing is asked within five minutes of it; without it the document is read again in the background. The delayed contact change alone still waits for an answer read in this session.

Also new: `useCapabilitiesGate()` (`loading`, `failed` with `retry()`, `ready` with the document) for a page of your own, `useCodeLength`, `useTotpCodeLength`, `<AuthDoorGate pending>`, `codeLength` on the code states of the flows and on `OtpStage`, `OtpRequestResponse.code_length`. `<MfaEnrollPanel>` without `totpCodeLength` takes the length from the capabilities, and the resend wait of the sign-in step takes `resend_cooldown_seconds` from there instead of 30 seconds. New keys, in en, ru and es: `auth.ui.form_loading`, `auth.ui.form_failed`, `auth.ui.form_ready` (read out once where the form that arrives does not take the focus).

Size caps, each with its measurement in `package.json`: index 32.45 -> 34.5 KB, ru 20.25 -> 20.35 KB, es 17.4 -> 17.55 KB, default skin 83.95 -> 87 KB.

Known limits:

- The placeholder has the shape of what stapel-auth offers as installed: a code by email. Where the server offers tabs, more methods or a guest entry, the card grows once when the answer comes, and in a card centred on the page the title moves with it. Hand in the document to avoid it.
- A 404 from `capabilities/` is a failure like any other: every supported stapel-auth has the endpoint.
- The security cards open after a failed read, as before; a code field in them waits for the length.
- `<QrDeviceLinkPanel>` still renders nothing while it waits, and it and the staff screens go when a later read turns their feature off.
- The authenticator-app copy says "6-digit" whatever length the server reports.
- Not checked in Safari or Firefox, on a real phone, with a screen reader, or against a live server.
