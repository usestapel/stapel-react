# @stapel/auth-react

## 0.40.0

### Minor Changes

- 866596b: **Upgrade.** With the default skin (`AuthPanel`) there is nothing to draw. Two things to check in any host: code that passes the result of `logout()` or `useLogout()` on as a `Promise<void>` (below), and two independent sessions on one origin, which need two values of the new option `signOutKey`. A host with its own sign-in screen has to draw three states of `useAuthSessionState()`:

  - `signOut.reason === "unknown"`: ask the person, with two buttons, `session.finishSignOut()` ("Finish signing out") and `session.staySignedIn()` ("Stay in the account"). Without them a person who comes back from a provider with the same account after an unconfirmed sign-out is not let in.
  - `signOut.reason === "refused"`: say that the server refused the sign-out, with a button that calls `session.dismissSignOut()`. Without it the account, whose session is still there, stays hidden. `incomplete` is closed by the same call.
  - `startProblem`: `no_answer` means that nobody knows yet who is signed in; offer `session.restore()` in place of the form. `refused` carries the `error` to show.

  `unknown` arises for a session of the same account: where neither the session's id (`session_id` in `me/`) nor the server's time at the press was known for certain, or where the session that is there is another one than the page named and was not begun after the press. It also arises where the server answers 409 `session_mismatch` and `me/`, asked whose session is there, gives no answer or a 401: nobody can say then whether it is the same account. An API on another origin has to expose `Date` for the server's time (`Access-Control-Expose-Headers: Date`).

  `onTeardown("logout")` runs in every open tab of the account, not only in the one where the person pressed.

  `AuthSession.logout()` resolves with `SignOutOutcome` (`SignOutResult | void`) in place of `void`, and `useLogout()` has it as its data. A host's own session object whose `logout()` returns `Promise<void>` stays assignable. Code that passes the result of `logout()` or `useLogout()` on as a `Promise<void>` no longer compiles: `await` it, or take the new type. No exported type has a new required member.

  **The page tells the truth about the session.**

  A sign-out the server has not confirmed:

  - `logout()` resolves with `{ confirmed: true }` or `{ confirmed: false, reason: "no_answer" | "incomplete" | "refused" | "unknown" }`, and `getState().signOut` says the same until the server answers or somebody signs in. One exception: where a renewal was out at the press and the second `logout/` is answered 409 before the first has an answer, `logout()` may say `no_answer` while the state is `unknown`; the state counts. `AuthPanel` shows a notice above the form with "Try again"; `sessionsScreen` adds a sentence for apps that show a list of sessions.
  - A note is written at the press, before anything is awaited, without credentials: `localStorage`, key `stapel.sign-out`. The next page, offline included, shows nobody and repeats the sign-out first. It asks whose session the cookies are of and never ends one begun since, by another person or by the same one. Other tabs of the account sign out too. So in cookie mode a reload does not find the session again after an unconfirmed sign-out: that limit of the release before is gone.
  - A host may clear `localStorage` while it signs out (in `onTeardown`, in a logout hook, right after the call) or later, except while a repeat is on its way (Known limits), by `clear()` or by the prefix `stapel`. The page goes on by what it knows: the request of the press leaves with the session's name, `logout()` and `getState().signOut` tell its outcome, and each button of a notice acts, with the same exception. The page does not store the note again.
  - The note has a documented format (MODULE.md, "The shared note") that other applications of the origin read and write, whatever they are built with. A note of another application counts like one of a neighbouring tab: this page signs out too, and finishes the sign-out if the page of the press has not done so within 30 s. A reload of the page of the press does not wait: the next page of the same browser tab knows the note by its id (`sessionStorage`, key `stapel.sign-out.own`) and finishes at once. New option `signOutKey` of `createAuthRuntime()` and `createAuthSession()`: applications that share a session need the same key; **two independent sessions on one origin need two keys; another `persistKey` alone does not tell their notes apart.**
  - A `logout/` answered with a 4xx other than 401, 408, 409 `session_mismatch`, 425 or 429 is `refused`: said once above the form with "Got it", nothing is sent again. The account is not shown until that message is closed, over a reload too, though its session is still there.
  - In cookie mode a repeated sign-out is confirmed by two answers: the 200 to `logout/` and a 401 to a `me/` asked right after it. A page cannot see whether its cookies went along, and a 200 to a request without them ends nothing. If `me/` still names the session, or does not answer, the note stays. After the request of the press `me/` is asked only if a renewal was out at the press. For a host's mocks: a `me/` that still answers with the account after a repeated `logout/` leaves the sign-out unconfirmed.
  - The time of the press is the server's. The server's time at which the session was last known to be there (a sign-in, `me/`, a renewal) is stored with the user, so a page that was only restored and has read `capabilities/` knows it too.
  - `logout()` called again while the first call is still tearing the session down is the same sign-out, with the same outcome.
  - Tabs repeat a sign-out in turn (a Web Lock); one that is not let in within 15 s goes on without.
  - `unknown`: the browser has a session of the account, and nothing tells whether it is the one signed out of. The notice asks: "Finish signing out" (`finishSignOut()`) or "Stay in the account" (`staySignedIn()`). Nothing is sent before that. After "Stay in the account", and where `me/` names a newer session, the session is asked for directly, also with `bootstrapProbe: "off"` or without a readable hint cookie. A return from a provider with the same account is asked about too where the times cannot be compared; with another account the person is signed in.
  - A renewal that is out at the sign-out, in this tab or another, can still set live cookies. A 200 then confirms nothing: `logout()` resolves with `no_answer`, the note stays, and the tab that sent the renewal ends what it brings. If that tab is gone, another one or the next page does, within two minutes of the renewal's start. The notice is shown after 3 s. `localStorage`, keys `stapel.sign-out.renewals.<id>`, holds the start times.
  - In cookie mode nothing is sent while a sign-in begun since in another tab has no answer: the sign-out stays unconfirmed until that sign-in is made or refused; 5 minutes after its beginning the next repeat may send it, and "Finish signing out" sends it at once. Where two tabs have each begun a sign-in under the notice, "Try again" may send nothing for up to 5 minutes. A poll of a QR sign-in counts only once it is answered with a session. For a sign-in of the same page the first request waits five seconds and then leaves, as before; a later one does not.
  - A visitor marked anonymous from `onTeardown` while the sign-out is not confirmed: a request of theirs answered 401 repeats the sign-out first. If the cookies are of a session begun since, such as a guest session the host asked for itself, it is taken over and renewed. Once the sign-out is settled, by this tab or another, the visitor's session is renewed as usual.
  - `error.503.logout_incomplete` in cookie mode is not repeated: the answer has removed the cookies. The state is `incomplete` until `dismissSignOut()` or a sign-in.
  - In bearer mode a repeated `logout/` gets 15 s, as in cookie mode; then the reason is `no_answer` and it can be repeated. A 200 that comes later still confirms the sign-out.
  - A bearer-mode page reloaded after an unanswered sign-out ends in `incomplete`: the pair went with the page, and the server never confirmed anything.
  - New optional members: `retrySignOut()`, `dismissSignOut()`, `finishSignOut()`, `staySignedIn()`, `signInStarts()`. A host that signs in by its own request or redirect calls `signInStarts()` before it. A host's `markAuthenticated()` / `markAnonymous()` after a sign-out counts as a sign-in and removes the note.
  - In cookie mode the id sent with `logout/` and kept in the note is the one the latest answer named (the sign-in, `me/`, a renewal), never that of the stored user. Where the server answers 409 `session_mismatch` all the same, because the account has signed in again in another tab, the reason is `unknown` and the person is asked; another person's session is left alone, without a question. A renewal answered with the token of another account does not change the id; the token has to state the account (`user_id`), as those of stapel-auth do.
  - The page may be left, or go offline, before it hears that 409. So whoever finds the note compares more than the id: a session of the same account under another id is taken over without a question only if `sessions/` says that it was begun after the press. If it was there before, or `sessions/` does not answer, refuses, or names no current session or no time, the person is asked. A host's mocks see one `sessions/` more there. A `sessions/` that does not answer leads to `unknown` in place of `no_answer` in every other check of a note too.
  - The question is one for all tabs. "Stay in the account" in one tab: the others that ask go on to the account by themselves, one renewal after the other (in turn by the same Web Lock, the form shown meanwhile; one that is not let in within two minutes goes on without). Where the browser has no Web Locks, or refuses one, the renewals of three or more tabs may overlap. A tab with a sign-in on its way through `runtime.api` (a poll of a QR sign-in that is out counts here too) does not look: it shows its form, and if that sign-in fails, the person signs in there or reloads the page. A sign-in by a host's own request is not seen here. After "Finish signing out", or a sign-in, they look too, and show whoever is there: a `token/refresh/` answered 401 may be seen then.
  - In bearer mode a tab without the pair says `incomplete` to its own person only: a tab that still has the pair goes on and ends the session.
  - A tab signs out too when the note was written and settled before it looked.
  - The `session_id` of a stapel-auth whose `me/` carries it is read and sent with `logout/`. `AuthApi.logout(tokens?, sessionId?)` takes it.

  The start of a page:

  - The silent renewal and `me/` get 15 s each, and so does the wait for the renewal of another page before them, where `@stapel/core` has the pages renew in turn. After that wait the page asks by itself once it has its turn. A start whose first wait ends while a sign-in is on its way does not; a later wait does not look for one. If somebody has signed in, what is renewed is their session. No answer: `getState().startProblem` is `{ reason: "no_answer" }`, and `AuthPanel` offers to try again in place of the form, unless somebody has begun to use it, and once that has not helped, "Sign in", which opens the form. The renewal request itself goes on: trying again joins it, a second one is sent only once it is answered or 120 s old, and its late answer is taken over unless somebody has signed in meanwhile. The check of an unconfirmed sign-out shares it.
  - `me/` answering 400, 403, 404 or another status that is no verdict keeps the session; it used to clear it. A 401 clears it.
  - "Try again" says that it is busy, and its focus goes to what takes its place; so does that of a sign-out notice that closes, where the form has no tabs.
  - An account that is refused (`error.401.account_disabled`, `error.403.mfa_enrollment_required`, `error.403.password_change_required`): `{ reason: "refused", error }`, shown above the form.
  - An answer that comes after another session has begun is dropped: a guest's late renewal neither replaces the member's tokens in the page nor ends their session there (for the cookies see Known limits). The same holds for a stored session that is read after somebody has signed in. A request that waited for a renewal whose answer is dropped fails with its 401 and is not sent again.
  - A refused renewal ends only the session it was asked for. It ends nothing if there was a sign-out or another sign-in meanwhile, if the renewal was asked for before there was a session (in cookie mode an account restored from the storage meanwhile does end: the renewal went with its cookies), or if a later renewal has begun or succeeded; a late pair is dropped after a later one. A session that a host begins in `onSessionLost`, or a person while the logout hooks run, stays. Where the host signs somebody in there, `session:refresh-unavailable` is emitted in place of a second `session:lost` with `unknown`.

  Also:

  - A second-factor enrolment and a QR sign-in that end without a confirmed session say so and offer to try again; `onAuthenticated` is called only for a session that is there. A QR `login_request` fulfilled without tokens is an error. `MfaEnrollGate` hands out an optional `retry`.
  - A step-up that is open when the session ends is settled as refused.
  - Repeats of a failed `capabilities/` read vary by a fifth (the first after a second or more) and respect `Retry-After` of a 429 or 503, up to 60 s.
  - "Try again" on a form that did not load ends a `capabilities/` read that hangs and sends a new one; the late answer of the ended one is dropped. The message comes after 15 s without an answer, but a repeat by itself ends the unanswered read only once it is 45 s old, so there is never more than one on the wire and a slow answer is taken when it comes. The button and a screen reader say at once that it is loading, and more presses meanwhile send nothing. `AuthApi.capabilities(options?)` takes a `signal`.

  For the tests of a host: the note is in `localStorage`, so a test whose `logout/` fails leaves it to the next one; clear it between tests. A silent renewal or `me/` that a mock does not answer shows "try again" in place of the form.

  Known limits:

  - A person who signs in by a host's own code over another member, told by `markAuthenticated()` alone, is not seen as a new session: the status does not change. `adopt()` and `setTokens()` are.
  - Where neither the session's id nor the server's clock is known, whose session it is cannot be told, and the person is asked. That is an API on another origin that does not expose `Date`, or a user stored by an earlier version, until the next `me/` or renewal is answered: `capabilities/` alone, which may come from a cache, is not enough. The clock is that of the auth API's answers below 500, with `Age` added, and it never goes back; it is exact to about a second and the time the answer took, or to about 10 s where only `capabilities/` was answered on the page.
  - The person is asked too after a press on a restored page that had only what was stored, or a cached `capabilities/`, and where the device's clock was changed by 10 s or more since the session was last seen: another session of the account may have begun meanwhile. An answer of `me/` or a renewal on that page settles it.
  - In cookie mode a sign-out pressed on a page that has had no answer of `me/` or a renewal about its account since it was loaded, or with a server that names no session, names none and ends the session the cookies are of, as before this release. A page that has heard only of another account does the same.
  - An account that has signed in again in another tab, and a sign-out pressed in this one before `me/` or a renewal was answered here, not heard by the server: where the server's time at the press was not known (an API on another origin that does not expose `Date`), the next page shows the account signed in, without a question.
  - In bearer mode "Got it" in a tab that does not have the pair removes the shared note, also for a tab that still has the pair and has yet to end the session with it: that tab stops repeating the sign-out.
  - An open tab that knows the id of an earlier session of the account does not follow the sign-out of a later one in another tab; it shows the account until its next request.
  - On an open page the server's clock may stand still while the device sleeps: a session of the same account begun outside this library meanwhile counts as a newer one if the page has had no answer but of `capabilities/` since.
  - A note that a host has cleared is known to the open page only: after a reload an unconfirmed sign-out is neither repeated nor told, and a renewal that was out in another tab is not reckoned with. If another tab clears the storage while a notice is shown, that counts as the answer of that tab: the notice goes, and where it asked, the page shows whoever is there. So does a look at the page (`visibilitychange`, `pageshow`) after a clearing that the page has not come across.
  - If the page's own host clears the storage while a repeat of the sign-out is on its way, that counts as the answer of another tab too: the notice goes and nothing more is sent, though the session may still be there. After "Finish signing out" the account may be shown.
  - In bearer mode, where the tokens name no session, a pair renewed by another tab counts as a newer session's once a host has cleared the note: a page that starts again shows the account and does not end that session.
  - In cookie mode the browser sets the cookies of every answer, also of one that the page drops.
  - A provider mounted again while the logout hooks of a lost session run may read the ended account before it is deleted, and shows it until its next request.
  - Until a press has its outcome, only its own page tells it. If another tab finishes the sign-out in that time, the page of the press may still say `no_answer` or `unknown`; "Try again" settles it.
  - A note is dropped after 90 days. On a device whose clock is wrong by more than that, an unconfirmed sign-out may be neither repeated nor told.
  - A tab that was suspended while the sign-out was made and confirmed elsewhere shows the account until its next request.
  - A start after a sign-in begun beside an unconfirmed sign-out asks up to six questions in turn, each given 15 s: a server that does not answer is given up after 15 s, one that takes nearly 15 s for each holds the first screen for over a minute.
  - Times are compared strictly: where no session id is known, a session begun within that inexactness of the clock before the press counts as a newer one and is not ended.
  - Without `session_id` in `me/` a sign-in made outside this library in the moment between the check and the sign-out request cannot be ruled out.
  - A sign-in in another tab does not wait for a `logout/` that has already left: the answer can remove the cookies it has just set. The session itself is not ended.
  - A renewal whose tab is closed and which takes longer than two minutes is not reckoned with.
  - A visitor marked from `onTeardown` is shown as signed out again when a logout hook that takes more than 5 s ends. The next `@stapel/core` keeps the mark.
  - A device without `localStorage` keeps the note in the host's `storage`, not awaited; without that, in memory for the life of the page.
  - A page reloaded while a renewal is on its way sends its own; core waits for the earlier one for `refreshHandoffWindowMs` (3 s by default).
  - `Retry-After` and `Date` of an API on another origin are read only if it exposes them.
  - Where `@stapel/core` has the pages renew in turn, two independent sessions on one origin take turns with each other too: the name of core's lock cannot be passed on yet. The start of one says `no_answer` after 15 s while the other renews.

  Size caps, measured in `package.json`: index 35.65 -> 41.95 KB, default skin 87.25 -> 88.9 KB, ru 20.35 -> 20.8 KB, es 17.55 -> 17.95 KB.

## 0.39.1

### Patch Changes

- 54f530f: **Signing out in bearer mode names the session it ends.** `session.logout()`, `useLogout()` and the package's own sign-out buttons send `POST logout/` with the pair the session held: the access token in `Authorization`, the refresh token in the body as `refresh_token`. Affected: 0.5.2 to 0.39.0 with `cookieMode: false`. Upgrade; no code changes. After upgrading, people can review the session list of their account and end what they do not use. Cookie mode sends the same request as before, by its cookies alone.

  What a host may notice:

  - The screen, the stored session, the logout hooks and `onTeardown("logout")` come first, in the same order and once, whatever the network does. The request goes out in the task of `onTeardown`, also when `onTeardown` throws.
  - A 401 from `logout/` is final: the session is not renewed in order to sign out.
  - From a sign-out until the next session nothing is renewed: a request answered with 401 rejects with it. The next session is any sign-in the host commits, also one it only marks on the session manager (`markAuthenticated()`, `markAnonymous()`). A visitor marked anonymous from `onTeardown` counts once the server has confirmed the sign-out.
  - A renewal that was on its way is not stored, whenever it is answered. A second `logout/` ends what it brought, so a server log or a mock can see two.
  - The stored session is deleted unless another account's was stored meanwhile, by another tab for example. A host's storage sees a `get` before the `del`.
  - `error.503.logout_incomplete`, sent by stapel-auth 0.58.6 and later: in bearer mode the request is repeated in the background after 1, 3 and 9 seconds, without cookies. `logout()` resolves with the first answer. A page that is left meanwhile does not finish the repeats. In cookie mode nothing is repeated.
  - A sign-in through `runtime.api`, and `restore()`, wait for a running sign-out and for the renewal it met, at most three seconds from the start of the sign-out; in cookie mode about six, when the renewal is answered late and what it brought is ended. Tests in which `logout/` never answers see the sign-in request that much later.

  `AuthApi.logout(tokens?)` takes the pair to end, or `null` for the cookies alone; without an argument it is sent as before. A host with its own `AuthApi` object in bearer mode passes the pair on. A session built with `createAuthSession` alone takes `signOutRepeatApi`, an API without cookies for the repeats and for the pair of a late renewal; `createAuthRuntime` sets it.

  - Nothing that takes too long holds a sign-out. The request leaves five seconds after its start at the latest, whether or not the logout hooks and the storage are done; in cookie mode a sign-in that was sent meanwhile gets up to five more to be answered. `logout()` resolves ten seconds after that at the latest, and a later answer is still handled.
  - `restore()` waits five seconds for the storage. Then it goes on as if nothing were stored: nothing is deleted, and a later value is not used.

  Known limits:

  - When the server does not confirm a sign-out in cookie mode, a reload may find the session again.
  - Cookie mode names a session by the cookies of the browser, which its tabs share: a sign-out ends the session they belong to at that moment. Once somebody has signed in here, nothing more is sent for the session before: not after logout hooks that took more than three seconds, nor for a renewal answered that late. The person can end that session in the session list.
  - An answer to `logout/` or to a renewal that comes after a later sign-in still changes the cookies: the page may then be signed out, or work with the earlier session, until the next sign-in. Three seconds is how long a sign-in waits for them.
  - A page that is left does not send the second `logout/`.

  Size caps, measured in `package.json`: index 34.5 -> 35.65 KB, default skin 87 -> 87.25 KB.

## 0.39.0

### Minor Changes

- 0165bb8: **Upgrade.** A host that uses the shipped panels changes no code. A skin of your own has two members that can now be `undefined`, because the number of cells is not known until the server has said it: `OtpChannelInfo.codeLength` (from `useOtpChannel`) and `ContactCodeForm.codeLength` (from `useContactConfirm` and `useDelayedContactChangeRequest`). TypeScript points at each place.

  ```tsx
  // before
  const { codeLength } = useOtpChannel(channel);
  <Cells length={codeLength} />;

  // after, in the component mounted for one code (`stage` is `otpStage(bag.state)`)
  const codeLength = useCodeLength(channel, stage.codeLength);
  if (codeLength === undefined) return <CellsPlaceholder />;
  <Cells length={codeLength} />;

  // after, with `useContactConfirm` or `useDelayedContactChangeRequest`
  {
    form.codeLength === undefined ? (
      <CellsPlaceholder />
    ) : (
      <Cells length={form.codeLength} />
    );
  }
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

## 0.38.0

### Minor Changes

- a331def: **Upgrade.** On stapel-auth 0.58.0 or later the default skin changes in three places without a code edit. On an older one two things are new: the reads of the account menu named below, and the cards give up a call to `request/` or `verify/` that is on its way when they are left. A skin of your own on `useContactConfirm` has one change: the form gives up its call when it is unmounted, so keep it mounted until `confirmed`. A test of yours that compares the options of `otpRequest` or `otpVerify` exactly needs a change: the calls that confirm a contact pass `signal` beside `forCurrentAccount: true`.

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

## 0.37.4

### Patch Changes

- 964db85: Upgrade: no action. A renewal answered with anything other than 401 or 403 no longer ends the session: the session is kept and the failure is reported to the caller. 0.37.3 and earlier also signed the user out on every other 4xx answer except 408 and 429.

  Only 401 and 403 answers to `POST token/refresh/` sign the user out, after one request. Any other error status, no answer, a 2xx with an empty or `null` body and, in bearer mode, a 2xx whose body holds no usable `access` and `refresh` pair all keep the user, the tokens and the stored session: each waiting request rejects with its own 401 `StapelApiError`, `session:refresh-unavailable` is emitted, `onTeardown` and `onSessionLost` are not called, and the next request answered 401 renews again. In cookie mode the cookies are the result, so a 2xx with any other body is a renewal, as before. When it is the renewal at a cold start, the page starts signed out as before, and `session.getAccount()` is `"unknown"` instead of `"none"`. Sign-out and `me/` answers are handled as before. A sign-in by code that needs the renewal while a guest is, or may be, signed in now ends in a retryable error on these answers, as it already did on 5xx.

## 0.37.3

### Patch Changes

- 842fd18: **Upgrade.** Roll out the front end with this version before the backend moves to a `stapel-auth` release that applies its session request check to `GET token/refresh/` too. No code changes; every `stapel-auth` release accepts the new request. Mocks and proxies of your own that answer only `GET token/refresh/` need `POST` as well.

  An app whose API is on another origin: the renewal now has a CORS preflight, like every other write of this package. The API's CORS settings have to allow the method `POST` and the header `X-Requested-With` for the app's origin. The `django-cors-headers` defaults, which `stapel-core` uses, allow both; a `CORS_ALLOW_HEADERS` list of your own needs `x-requested-with` in it. With `STAPEL_JWT_COOKIE_CSRF` on, nothing more is needed.

  **In cookie mode the session is renewed with `POST token/refresh/`.** It was a `GET`. The request has no body and carries `X-Requested-With: XMLHttpRequest`, as sign-out already did. With `cookieMode: false` a refresh token held by the page goes in the body of a `POST`, as before.

  What an answer means is as before: 401 and 403 sign the user out after one request; no answer, 429 and 5xx keep the session.

## 0.37.2

### Patch Changes

- d19aa61: **Upgrade.** Only for a skin of your own on `<PasswordlessLogin>`, `createOtpFlow` or `otpStage`: the step `alreadySignedIn` has a new optional field, `mismatch`. When it is `true`, say that the account may not be the one for the contact that was entered, let a screen reader hear it, and keep the initial focus off "Continue". Nothing breaks without it.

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

## 0.37.1

### Patch Changes

- 6cf87f2: **"Continue" on the signed-in step goes on only as an account the step has named.** Until now this held when the step named another account. When it named none ("You are signed in": the read of `me/` for the name failed, had not returned, or found a guest), "Continue" went on at once as the account `me/` gave, which 0.37.0 described as shown first. Now that account is shown, and the next "Continue" goes on as it. In a skin of your own, `continueSignedIn()` on a step whose `state.user` is `null` keeps the step and fills `state.user`; draw it again, as for any other account.

  **Going on as another account drops the token pair of the previous one.** 0.37.0 replaced the session's user and kept its pair, which with `cookieMode: false` was still sent and used to refresh. Now a held pair stays only when it is shown to be the new account's: the `user_id` claim of its access token is that account's id. Any other pair goes, from memory and from storage: another account's, a guest's, and one whose account was never read and whose token names somebody else or cannot be read. The same account going on keeps its pair. The claim is compared for consistency only; the server still decides what a token is worth.

  What a host with `cookieMode: false` has after such a change: requests are authenticated by the cookies alone, with no `Authorization`. The first refresh sends no previous token, is answered from the refresh cookie, and its pair is used from then on. A host whose requests carry no cookies keeps its pair: `me/` answers for the token it sends, so the account is the same.

  stapel-auth issues JWT access tokens with that claim. With a backend of your own whose access tokens are opaque, a pair whose account was never read is dropped at this step; without cookies the person then signs in again.

  What this package had read for a guest is dropped too when an account goes on in the guest's place, as it was for another account.

  Since 0.37.0 "Continue" needs an answer from `me/`: when it fails, the form comes back with the error and what was entered, and nobody goes on.

  Known limits:

  - The logout hooks do not run when the account changes this way, so what other packages keep for the previous account (cached reads, stored data) stays until it is read again or a sign-out.
  - With `cookieMode: false`, a refresh for the previous account that is under way while the account changes still stores its pair when it is answered. That answer sets the cookies back to the previous account too.

## 0.37.0

### Minor Changes

- 0045644: **Upgrade.** The code cells have no `stapel-auth-otp-N` class. A host stylesheet that targets it uses `.stapel-auth-code-cell` (with `data-filled` and `data-invalid`), or the host sets `codeCells: "antd"`.

  A host with its own design gets its own one-time-code cells in the default skin. The three ways, for every code field (sign-in, authenticator set-up, password and contact change):

  - **antd's own field**: `createAuthRuntime({ codeCells: "antd" })` draws `Input.OTP`, with its class names and its narrow cells. It does less on retyping, clearing, pasting and input methods; `MODULE.md`, "Restyling the code cells", lists what.
  - **Custom properties**: `--stapel-auth-code-cell-width`, `-height`, `-gap`, `-font-size`, `-font-weight`, `-color`, `-background`, `-border-width`, `-border-color`, `-radius`, `-shadow`.
  - **Selectors**: `.stapel-auth-code-row`, `.stapel-auth-code-cell` with `data-filled` and `data-invalid`.

  A host that sets none of these keeps its cells, in its theme's border, radius and colours. A theme with controls taller than 48 px gets cells of that height, and one with `fontSizeLG` above 22 px digits of that size.

  The `default` entry is 0.46 KB larger, measured 81.07 KB, for the properties, the states and the choice of antd's field; its size cap goes from 80.7 to 81.3 KB.

  Known limits: not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own. The look needs a browser with `revert-layer` and container units (`cqi`).

### Patch Changes

- e1a7b56: **A first email or phone can be added on the security page.** The change routes prove the current value first, so without one the server answers `error.400.no_current_value`. The contact panels follow the account:

  - no value: "Add phone" / "Add email" (`auth.sec.change.add_cta`; en, ru, es). The value, then the code, by `request/` and `verify/` with `for_current_account: true`: the form, errors, resend wait and notices of a contact that is confirmed again;
  - a value, confirmed or not: "Change", which starts with a code to that value;
  - a guest, or an account that neither `me/` nor the session gives: no action. A failed read is said on the card.

  **The sign-in step of a browser that is signed in already names the account.** The server's 409 names nobody, so where the session does not hold the account the step reads `me/` once, for the name only; the session adopts nothing before "Continue". A contact sent as an empty string counts as none, here and in `<AccountMenu/>`. Without a name the step says "You are signed in". "Continue" reads `me/` every time, also where the session holds an account: with shared cookies another tab may have signed in as somebody else. An account other than the one on screen is shown first, and going on as it replaces the session's. Without an answer the form comes back with the error.

  While the step is shown, `<AuthPanel>` offers "Continue" and "Sign out" only: the other tabs, passkey, QR, OAuth, SSO, password and link sign-in, the guest entry and the switch to registration come back after "Sign out". This holds in both variants and both chromes. A skin of your own does the same on the step `alreadySignedIn`.

  Closing a contact or password notice goes through on a host session that has no dismiss member and whose `subscribe` calls back at once.

  Known limits: this is not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own, nor against a live stapel-auth 0.58.0. While a released contact is reported, the session state carries a symbol-keyed report counter, which a strict deep-equality matcher in a host test sees as an extra key.

  The `default` entry measures 81.38 KB with the two; its size cap goes from 81.3 to 81.65 KB. The main entry measures 31.36 KB; its cap goes from 31.3 to 31.55 KB.

## 0.36.1

### Patch Changes

- c7efc68: `credentialsRemoved` and `useCredentialsRemoved()` hold the kinds the contract documents (`password`, `passkeys`, `totp`, `oauth`), each once; any other value from a sign-in answer, the address or storage is ignored. The 0.36.0 entry says that a custom skin reads the raw list, unknown values included: that is true of 0.36.0 and no longer true from this version. The `credentials_removed` and `contact_released_from_another_account` parameters are taken off the query in every percent-encoded spelling of their names, with the other parameters kept as they are.

  A host session object without `dismissContactReleased`, `dismissCredentialsRemoved` or `getAccount`, or an api object without `changeDelayedRequestNew`, is handled: closing a notice hides the report on screen and a later report is shown, a sign-in reads the account from the session state, and the delayed change request ends in an error. A development build names the missing member once in a console warning. The members stay required in the types.

  Known limits:

  - A host that builds the session state itself and has no `dismissContactReleased`: a second released-contact report for the same account stays hidden unless `contactReleased` was cleared in between.
  - A host that builds the session state itself and has no `dismissCredentialsRemoved`: copying the `credentialsRemoved` array on an unrelated update shows a closed notice again. Keep the same array until there is a new report.
  - As before, `restore()` called right after a notice is closed may read storage before the dismissal is written, and the notice is then shown again.

## 0.36.0

### Minor Changes

- 729a82e: ### Upgrade

  1. **Compile break for a host with its own `AuthSession` or `AuthApi` implementation, or a full mock of one.** `AuthSession` has three new required members:

     - `dismissContactReleased(): void` clears `contactReleased` in the state and notifies subscribers. Do nothing if your state never sets it.
     - `dismissCredentialsRemoved(): void` does the same for `credentialsRemoved`. Do nothing if your state never sets it.
     - `getAccount(): "none" | "unknown" | "guest" | "member"` says whose session is there now: `"none"` only when it is certain that nobody is signed in, `"guest"` for an anonymous user, `"unknown"` while you cannot tell. A guest reported as `"none"` signs in without keeping the guest's account.

     `AuthApi` has one: `changeDelayedRequestNew(channel, value)`, a `POST {email,phone}/change/delayed/request-new/` with the value. Hosts on `createAuthRuntime()` change nothing here.

  2. **This is the first release that sends `for_current_account`.** It is `true` only when a signed-in person confirms a contact in the settings, `false` for a code sign-in, and left out for a guest or while the session is not known yet. The package is generated for stapel-auth 0.58 and also reads 0.57 (`backend.contract` `>=0.57 <0.59`). 0.57 ignores the field and never answers `error.409.already_signed_in`, so the new step does not appear there. It reports neither the notices nor the delayed contact change, so the "No access to your old email/phone?" entry is hidden on it. From 0.58 on, a host that calls `api.otpRequest`/`api.otpVerify` itself to add a contact to the signed-in account passes `forCurrentAccount: true` to both, or uses `useContactConfirm`; without it the answer is 409.
  3. **A host with its own sign-in skin draws the `alreadySignedIn` step.** Until it does, that answer leaves the person on the form with no error and no way on. An exhaustive `switch` over `OtpState` or `OtpStage` needs the new steps.
  4. A code, QR or passkey sign-in whose session was refused carries `auth.sign_in.failed` in `error.code` instead of `error.401.invalid_credentials`.
  5. `@stapel/core` 0.40.0 or later. A typed mock of `Capabilities` adds `contact_change` and `contact_proof`.

  ### What is new

  The delayed contact change surface is shown only when the backend reports it enabled. `<EmailChangePanel/>` and `<PhoneChangePanel/>` (so `<SecuritySettings/>`) render the "No access to your old email/phone?" entry and its form only while the latest capabilities read, made in this session, carries an explicit `true`; an absent key, a failed read or a document restored from an earlier session hides them, and the instant change is unaffected. The form now sends a code to the new value and submits the value and the code together, with a resend, the remaining attempts and the server's waits stated; changing the value starts over. A request already pending is still shown and can be cancelled; where the backend reports the surface off, it is stated as on hold instead of dated, and the entry is not offered while it is pending. When the server answers the request as switched off, the form closes with a plain message (en/ru/es) and no retry. A failed status read is now stated beside the panel instead of replacing it, and a status refetch no longer restarts an open instant change. New for hosts with their own skin: `useDelayedContactChange(channel)` for the surface, `useDelayedContactChangeRequest(channel)` for the form (over `createDelayedContactChangeFlow`), `api.changeDelayedRequestNew`, an optional code on `api.changeDelayedInitiate`, their types, and the `delayedContactChange` door for `useAuthDoor`/`<AuthDoorGate>`; the raw hooks (`useInitiateDelayedChange`, `useCancelDelayedChange`, `useDelayedChangeStatus`) are not gated. `useInitiateDelayedChange` is deprecated in favour of `useDelayedContactChangeRequest`, which sends the code.

  Two notices about an account's contacts, shown only when the backend sends their fields. When the contact just proven was removed from another account (`contact_released_from_another_account` in the response or the OAuth redirect), `<ContactReleasedNotice/>` says so once, until dismissed; hosts with their own skin read `useContactReleasedNotice()`. The default sign-in panel then waits for "Continue" before it calls `onAuthenticated` or leaves; without the flag nothing changes. `restore()` takes the redirect's parameter off the address. When a contact was removed from this account (`user.contacts_to_confirm`), the contact panels say so and offer to add it again; hosts read `useContactsToConfirm()` or `contactsToConfirm(user)`.

  Confirming a contact from settings keeps the current account: `useContactConfirm(channel)` (over `createContactConfirmFlow`) for a skin's own form, and `forCurrentAccount` in the options of `api.otpRequest`/`api.otpVerify`. The code sign-in sends `forCurrentAccount: false`, so it goes on when an earlier session has expired; for a guest, or while the session is not known yet, it sends neither value, which keeps the guest's account (`session.getAccount()`, and `account` in the deps of `createOtpFlow`). A stale bearer token no longer fails it; without an answer from the refresh the sign-in goes out without the token. A code, QR or passkey sign-in whose session was refused now says "Sign-in failed. Try again." and carries `auth.sign_in.failed` in `error.code` instead of `error.401.invalid_credentials`; hosts that compare that code must update. Hosts that call the two methods themselves state which one they mean.

  A code sign-in in a browser that is signed in already has a screen of its own. When the server answers a code request or verify with `error.409.already_signed_in`, the sign-in panel shows who is signed in, with "Continue" (leaves the page as a sign-in does, without a new session) and "Sign out" (back to the form with the contact filled in). The answer is the same for any contact, and the screen does not name the one entered. For hosts with their own skin: the steps `alreadySignedIn` and `continued` of `<PasswordlessLogin>` and `createOtpFlow`, `continueSignedIn()`, `signOut()`, the `onContinue` prop, the stage `alreadySignedIn` of `otpStage`, and `value` on its `identifier` stage; a skin that does not draw the new step shows its form without an error there. `createOtpFlow` reports the answer as an ordinary error unless `session` is given in its deps. Texts and the error key in en, ru and es.

  A sign-in that reset the account's password says so. When the answer of a sign-in, or its OAuth, SSO or link redirect, carries `credentials_removed` with `"password"`, `<ContactReleasedNotice/>` shows a second notice, once, until dismissed: on the default sign-in panel before it leaves, on the default security page, and wherever a host has that component mounted; nothing else has to be mounted. It is kept with the session, across page loads when the runtime has a `storage`. The optional `onSetPassword` of `<ContactReleasedNotice/>` and `<AuthPanel/>` adds the button "Set a password", which dismisses the notice and calls the host (on the panel instead of `onAuthenticated`); without it there is only the dismissal. A custom skin reads the raw list, unknown values included, with `useCredentialsRemoved()` or `credentialsRemoved` of the session state; the default skin draws nothing for values other than `"password"`. The notices bring the skin's theme with them, so their buttons are 44px on a phone on any page. Texts in en, ru and es.

  Backend error texts follow stapel-auth 0.58.0 in en, ru and es.

- 9a3f97b: A flag in front of the phone field, decided by the typed prefix.

  - New entry `@stapel/core/phone`: `phoneCountry(input)` names the country of a number from its calling code (`+7` is `RU`, `KZ` when 6 or 7 follows; `+1` is split by area code; other shared codes give their main country) and returns `null` while none matches; `{ prefer }` names the country to show while the digits have not told the countries of a shared code apart; `flagEmoji(iso2)` draws it. No React, no dependency.
  - `createAuthRuntime({ phone: { flag: true } })` shows the flag, or a globe, in every phone field of the default skin, with the field's default country while national digits are being entered and the country read from the number once there is one. Off by default. `usePhoneEntry` reports it as `prefixCountry`, and `<AuthPanel phoneFlagOverrides>` replaces the images.

### Patch Changes

- 6e96b40: Session methods are called on the session object, so a host session implemented as a class works with the state hook, the sign-in panel and contact confirmation.

## 0.35.0

### Minor Changes

- 9968d5e: The QR return path is resolved before it is sent; address segments are encoded. A QR sign-in started with a return path that is not a relative path (`/...`) is refused before the request is sent, with the same error the server answers. Requires `@stapel/core` 0.39.0 or newer.

## 0.34.1

### Patch Changes

- 8860038: Regenerated from stapel-auth 0.57.2: schema description of the report `outcome` field (no type change).

## 0.34.0

### Minor Changes

- 71989be: The code step no longer depends on the inside of antd's `Input.OTP`: the cells are a row of the skin's own antd inputs, with the same size, look and entry rules on every antd 6. They are named by this package in en/ru/es ("Digit 2 of 6", new copy key `auth.otp.cell`) instead of antd's "OTP Input 2", which antd 6.7 renamed; a test that finds a cell by that label has to change.

  What a person can notice against the old field: the cells are one stop for Tab; after a paste or an autofill the focus follows the last digit filled, so a whole code leaves it on the last cell; typing over a digit in the middle keeps the digits after it; Delete clears a digit on the first press; a click on the form label focuses the first cell.

  **antd 5 is no longer supported.** The peer range is `>=6.0.0 <7`. This corrects the declaration: alerts of this skin already showed no text on antd 5.20.0, the old floor.

  `@tanstack/react-query` is now `^5.52.1`, the first version that can be installed with React 19, and `@stapel/tokens` `>=0.8.0`, which the default skin always imported, is declared as an optional peer.

- 1ae2908: Phone fields take a number in any common format and send E.164, and the code field works with SMS autofill. **What changed visually:** the phone field opens with the `+` and the dial code of the default country and groups the digits as they are typed; code cells are a fixed 44×48 with a 22px digit at every width (they used to stretch and shrink with the container) and break into two equal rows where one does not fit; on a phone the sign-in page keeps the fleet's 4px gutter and the card a 12px inset, so six cells fit a 320px screen.

  The country comes from the new `createAuthRuntime({ phone: { defaultCountry, lookup } })`, else the opted-in `usePhoneCountryDefault` lookup, else the browser locale's region, else a bare `+`. An international prefix (`+` or the country's own access code), pasted or typed, switches it; digits without one are read in the default country first, then as an international number, where another country's code is accepted only pasted or autofilled: typed, the field says to start with `+` and asks "Is this +380 67 123 4567?", a question to press; edits in the middle keep the caret on its digit; an over-long number is kept and refused with a reason, an unfinished one is refused on submit instead of being sent, and a possible number the bundled metadata does not know gets a warning and can be sent. Text composed by an input method is taken once, when the composition ends, in the phone field and in the code cells, which never submit before that. Undo and redo do nothing in the phone field. The same field serves sign-in, phone change and the operator's create-user form. The whole code pasted or autofilled into any cell fills all of them, digits of any script are accepted, and the group's accessible name says which code is asked for; authenticator codes get the numeric keyboard and `one-time-code`. New opt-in subpath `@stapel/auth-react/phone` (`usePhoneEntry`, `usePhoneCountry`, `phoneProblem`, `isKnownPhone`) for a host with its own markup. A change of dial code is said under the field and to a screen reader. New dependency `libphonenumber-js` (`min` metadata), bundled only by `/phone` and `/default`; the root entry does not import it. New copy keys `auth.phone.incomplete`, `auth.phone.too_long`, `auth.phone.invalid`, `auth.phone.unknown`, `auth.phone.country_changed`, `auth.phone.start_with_plus` and `auth.phone.suggestion` in en/ru/es.

  **What it costs:** a host that renders `AuthPanel` goes from about 25.1 to about 62 KB brotli, even with email-only sign-in, because the phone library ships with the default skin. A headless host pays about 0.2 KB. Loading the phone field lazily is the planned next change.

### Patch Changes

- f337202: The return path is resolved before it is checked; values that do not resolve to a same-origin path fall back to the default target.

## 0.33.0

### Minor Changes

- 9bed84c: Follow stapel-auth 0.57.1. The connected-applications wire is typed (`ConnectedApplication`, `ConnectedApplicationList`, `ConnectionActivityItem`, `ConnectionActivityPage`) and `Capabilities.oauth_server` (`OAuthServerCapabilities`) is documented as a door that gates no panel here yet. The error bundles gain `error.403.first_party_session_required`.

## 0.32.0

### Minor Changes

- ad87539: Regenerated against stapel-auth 0.55.1 (contract `>=0.55 <0.56`), whose `GET capabilities/` reports every configuration axis. The operator console now follows the new `admin` object: `<AdminUsersPanel/>`, `<StaffRolesPanel/>` and `<AdminAuditPanel/>` sit behind the new `adminApi` door (`admin.api`), `<ServiceKeysPanel/>` behind `serviceKeys` (`admin.service_api_keys`); where the server reports the door off, the screen states "This console is off on this server" and never sends its read. A failed capabilities read or a server that does not send `admin` keeps the screens as before. `Capabilities` gains the typed `password`, `step_up`, `admin`, `openid` objects and the `login.grant`/`grant_existing_accounts`/`legacy_token` and `registration.password_deanonymizes`/`closed_behavior`/`attribution` keys; new type exports `PasswordCapabilities`, `StepUpCapabilities`, `AdminCapabilities`, `OpenIDCapabilities`, `RegistrationClosedBehavior` (`"silent" | "request" | "verify"`) and `GrantExistingAccounts` (`"login" | "refuse" | "step_up"`). The error catalogue gains `error.403.delegation_scope`. While capabilities load, each console screen shows its frame with a skeleton, and it opens after 4 s without an answer, so a hanging read cannot leave it empty. The security page's contact and device widgets follow their doors too: `<EmailChangePanel/>`/`<PhoneChangePanel/>` (and `<AuthenticatorChangePanel channel>`) render nothing where both the channel's `login` and `registration` axes are off, `<QrDeviceLinkPanel/>` where `login.qr` is false, and `<SecuritySettings/>` drops its contact group when both are off; new `AuthDoor` values `email`, `phone`, `qr`.

## 0.31.0

### Minor Changes

- cefd4f3: Panels over a server door the deployment has switched off no longer read a route that answers 404. stapel-auth 0.55 does not mount a closed door, so each default-skin panel now checks capabilities first and never sends its request where the door is off: `<PasskeysManager/>` (`login.passkey`), `<TotpManager/>` (`mfa.totp`) and `<PasswordChangePanel/>` (`password.management`, when the server sends `password.*`) render nothing, and `<SsoOrgsPanel/>` states that SSO is off (`login.sso` and `registration.sso` both false). `<SecuritySettings/>` drops its password group with its panel and its two-factor group when both TOTP and passkeys are off. A failed capabilities read or an absent key keeps today's behaviour (the panel renders), so a server that does not report `password.*` is unaffected. The verdict stops waiting after the first failed attempt instead of the host's retries. New root exports for host screens: `useAuthDoor(door)`, `<AuthDoorGate door closed?>`, `authDoorVerdict`, types `AuthDoor` (`passkey`, `totp`, `sso`, `passwordManagement`, `passwordReset`), `AuthDoorState`, `AuthDoorGateProps`.

## 0.30.0

### Minor Changes

- 1dad656: Every pair's client now refreshes the session on 401. Only the auth pair's own
  client did: `createModuleRuntime` built the others with no token, no
  `onAuthRefresh` and no step-up handler, so an expired access cookie surfaced as
  a failed load on any screen backed by another pair. `createAuthRuntime` now
  registers the auth seam (`registerAuthSeam`), and `createModuleRuntime` (and a
  `StapelConfigProvider` given only `baseUrl`) follows it. Hosts change nothing.

## 0.29.0

### Minor Changes

- c98dc6e: The sign-in page logic that lived only inside the antd skin is exported from the root, so a page in any CSS paradigm drives the same behaviour: channel discovery and zones (`computeZones`, `enabledChannels`, `enabledRegistrationChannels`, `resolveInteraction`, `methodIconSvg`, `methodInteraction`, `methodCapabilityLabel`, `DEFAULT_CHANNEL_PRIORITY`, `REGISTRATION_ANCHORS`, types `ChannelId`, `AuthZones`) and the one-time-code screen (`otpStage`, `useOtpChannel`, `useResendCooldown`, `useOtpCodeEntry`, `DEFAULT_OTP_LENGTH`, `RESEND_COOLDOWN_FALLBACK_S`, types `OtpStage`, `OtpChannelInfo`, `ResendCooldown`, `OtpCodeEntry`, `OtpCodeEntryOptions`). The default skin's `OtpPanel` is built on them; `/default` keeps re-exporting the channel names.

## 0.28.3

### Patch Changes

- The sign-in screen always shows a form when it has one: with no channel placed in main (a password-only deployment), the first overflow channel that can be a tab is promoted there instead of hiding behind "More ways to sign in".

## 0.28.2

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.28.1

### Patch Changes

- auth-react: regenerated against stapel-auth 0.50.1. The password-OTP `method` is typed as `PasswordOtpMethodEnum` (`"email" | "phone"`, the wire values) instead of the old `Method204Enum` literals, and the password-change OTP request/verify bodies are checked against the generated schema (`PasswordOtpRequestBody`, `PasswordOtpVerifyBody`).

## 0.28.0

### Minor Changes

- c82f6f5: `<AuthPanel>` leaves the sign-in page once a sign-in lands on it. `onAuthenticated` hands the moment to the host's router; without it the panel goes to a safe `?next=` path, else to `afterSignInHref` (default `"/"`). It fires on the transition to a non-guest session only, so a signed-in person who opens the page is not bounced. After an OTP "Verified" the panel used to stay on `/login`.

## 0.27.1

### Patch Changes

- 90f23b5: Each sign-in form has its own antd form name, so field ids are unique in the page: the email and phone tabs no longer both render `id="value"`.

## 0.27.0

### Minor Changes

- 8db5052: `<AccountMenu/>` in `/default`: the top-bar account control (signed-in identity, "Account" when `onOpen` is given, sign-out). Offered as the `auth.account_menu` embed on `topbar.end` (member, order 90, opens `account.root`), so a scaffolded shell places it from the manifest. Renders nothing signed out; `onSignedOut` fires after the logout settles even though the menu unmounts with the session.

  The `@stapel/core` peer floor rises to `>=0.30.0` (the manifest imports `NavEmbed`).

## 0.26.0

### Minor Changes

- 02bd0b8: Email/phone OTP login now honours the TOTP step-up: a `TOTP_REQUIRED` verify answer parks `otpFlow` in `totpRequired` instead of adopting it as a session, and the new `submitTotp(proof)` (also on `PasswordlessLoginBag`) completes it, with 423 → `totpLocked`.
  `FIRST_LOGIN_REQUIRED` answers route to `passwordChangeRequired` / `mfaEnrollRequired` like the password flow, and `otpVerify` is typed as the `LoginResponse` union.
  The default `OtpPanel` renders the same inline TOTP step and first-login cards as `PasswordPanel`.

## 0.25.0

### Minor Changes

- `GET /jwt/status/`, as a typed call.

  stapel-auth 0.43.0 publishes the session probe in the contract: it decodes the
  caller's own access/refresh tokens and reports validity plus the two `exp`
  claims, together with the deployment's presented profile. `AllowAny`, and it
  mints nothing — asking is not a way to refresh.

  New: `api.jwtStatus()` and the `JwtStatus` / `JwtStatusTokens` types. `profile`
  stays an open object on purpose: its shape belongs to the swappable
  `USERS_PROFILE_PRESENTER`, so a reader narrows it rather than trusting a shape
  this pair invented. Nothing in the pair calls it — `useMe` and the session
  machine are untouched.

## 0.24.0

### Minor Changes

- The OTP doors declare the statuses they already answered with, and the backup-code
  count admits it can be absent.

  Regenerated against stapel-auth 0.41.1 (pin moved from 0.39.1; the span is 0.41.0
  and 0.41.1). `docs/errors.json` and `docs/flows.json` are byte-identical across it,
  so no error key, catalogue or flow moves — the whole change is in the generated
  schema.

  **Four operations gain response codes.** `POST /email/request/` and
  `POST /phone/request/` gain `429` (the 30-second resend cooldown and the hourly send
  budget); `POST /email/verify/` and `POST /phone/verify/` gain `423` (the cross-code
  failure counter crossed a lock tier) and `503` (the store behind either limit could
  not answer — nothing was checked, so this is not a rejection). All four are
  additive: the entries appear in `operations[...]["responses"]` alongside the codes
  already there, no existing response, payload or required set moves, and nothing in
  the pair branches on them. A host that switches on `StapelApiError.status` around
  the OTP panels now has these three cases typed instead of falling through to the
  generic branch.

  **`backup_codes_remaining` is `number | null`.** On `SecurityStatus.totp` the field
  was typed `number` and is now nullable, which is the reason this release is a minor
  rather than a patch: a host reading it off the exported schema type must handle
  `null`. Nothing in the pair changes — `<TotpManager/>` already coalesces the value
  to `0` before rendering it.

  The rest of the span is description text: the request and verify operations now
  document that `target` in the 200 body is masked, and spell out the 400 → 422/423
  sequence between a code that still has attempts, one whose own budget is spent, and
  an identifier locked across re-requested codes.

## 0.23.0

### Minor Changes

- 0be8f68: The deployment says what kind of stand it is, and a login grant stops being a
  door into an account that already exists.

  Regenerated against stapel-auth 0.37.0 (pin moved from 0.35.1; the span is
  0.36.0, 0.36.1 and 0.37.0). Three things reach a host from it.

  **`posture` on the capabilities bag.** `GET /capabilities/` now carries a
  required `posture` object — `PostureInfo { preset, stage }`, both nullable —
  next to `email_mock`/`phone_mock`, and `useCapabilities()` hands it through
  untouched. It is the companion of those two flags: they say a channel is
  stubbed, this says whether that is MEANT. A stand can be production — public
  host, real TLS, real data — and not yet advertised, and it declares that as
  `stage: "prototype"`. This is a READ-ONLY PASS-THROUGH: nothing in the pair
  branches on it, it gates nothing, and a host reads it to tell a prototype from
  prod in a banner or a monitor. It is also the only way stapel-core 0.64.0's
  posture stage reaches a React pair at all — core exposes no endpoint a pair
  calls, so the declaration travels on auth's contract. `PostureInfo` is exported
  from the package root, typed straight off the regenerated schema; a deployment
  that declared no posture answers `{ preset: null, stage: null }`, which is a
  distinct answer from one that declared a live stage and is not coerced into
  one.

  **`error.403.grant_existing_account`.** stapel-auth 0.37.0 closes security
  audit finding M-4: `LoginGrantService.exchange()` signed an existing address in
  and had no other answer, so a holder of the issuing seam could mail an
  MFA-free session into everything that address already owns. The deployment now
  picks its answer with `AUTH_LOGIN_GRANT_EXISTING_ACCOUNTS` — `login` (the
  default, unchanged), `refuse` (this 403) or `step_up` (a TOTP challenge). The
  new key arrives in the generated catalogue with en, ru and es, so a host that
  renders `t(code)` says the right sentence in all three without touching
  anything; `remediation` is `reauthenticate`, which is exactly what the message
  tells the person to do.

  **Fourteen route descriptions and three guest-stance notes.** stapel-auth
  0.36.0 answered `stapel_core.adoption.W003` for the seven views gated
  `[IsAuthenticated, DenyEnrollOnly]` — a companion about enrolment, not
  identity, which a guest passes — so `AuthenticatorChangeViewSet` now declares
  `ANONYMOUS_DENIED` and carries `IsNotAnonymousUser`, and the erasure and
  data-export reads say out loud that a guest reaches them on purpose. All of it
  lands as generated doc comments on the typed client: no path, payload, status
  code or required set moves, so no call site changes shape.

  The declared backend contract range moves `>=0.35 <0.36` → `>=0.37 <0.38`. A
  host on this version must run stapel-auth 0.37.x.

## 0.22.0

### Minor Changes

- 553d805: auth: the pair admits the release where `OPTIONS` answers instead of dying

  Pin → **stapel-auth v0.35.1**, so `backend.contract` moves `>=0.34 <0.35` →
  `>=0.35 <0.36`. A host on this range must run stapel-auth 0.35.x.

  **Why the range had to move.** Every viewset in stapel-auth is a
  `GenericViewSet` with per-action serializer seams and no `serializer_class`, so
  DRF's `GenericAPIView.get_serializer_class` answered with `AssertionError` —
  not an `APIException`, so it escaped the module's error handler. `SimpleMetadata`
  instantiates the view's serializer to build its `actions` block, which made
  `OPTIONS` on every auth route a 500 with an HTML body. That is what a
  cross-origin host's CORS preflight hits on the two pre-auth routes, before it
  can sign in. 0.35.0 derives `get_serializer_class()` from the seams; the pair
  could not take it while it declared `<0.35`.

  **No request or response shape moves with it.** `docs/schema.json` is
  byte-identical across stapel-auth v0.34.3..v0.35.0 (sha256 prefix
  `dc6848350f4d0010` on both sides), and no production call site reaches
  `get_serializer_class` — only DRF's metadata handler does. Every generated
  change in this bump comes from 0.35.1 re-emitting the contract against the
  dependency range CI installs, i.e. from shapes stapel-gdpr and stapel-core own:
  `closure_token` on the closure status body, the `X-Closure-Token` header
  parameter with its 401/403 on the closure status and cancel routes, the erasure
  report's `outcome` / `unanswered_owners` / `unanswered`, and the corrected
  `error_language` description. Three new error keys join the registry —
  `error.401.gdpr.closure_token_invalid`, `error.401.gdpr.closure_token_expired`,
  `error.403.gdpr.closure_token_scope` — with ru and es shipped upstream, so the
  locale bundles moved with the generator and nothing was hand-written.

  **Additive.** No field is removed, no required set narrows, and no exported type
  disappears. A host that upgrades the pair without touching its code keeps the
  behaviour it had, and gains an `OPTIONS` that answers.

## 0.21.0

### Minor Changes

- 0757117: auth: the OAuth door says where the sign-up came from, and the enum stops being three Google flavours

  Pin → **stapel-auth v0.34.3**. The contract range is unchanged (`>=0.34
<0.35`); the wire moved additively inside it.

  **The contract half.** `ClickIdTypeEnum` widens from `gclid|gbraid|wbraid` to
  `gclid|gbraid|wbraid|yclid|fbclid|ttclid` — Yandex Direct, Meta, TikTok Ads —
  and `SignupAttribution` drops `click_id`/`click_id_type` from its required set:
  a landing that carries no click id at all (an email campaign, a price
  aggregator) attributes through `utm.source` instead of being reported as direct
  traffic. `error.400.attribution_invalid` restates itself around that and gains
  a `captured_at` param; ru and es ship upstream, so the locale bundles moved
  with the generator and nothing was hand-written.

  `SignupAttribution` is now a **direct alias** of the generated schema. It was
  hand-transcribed, for a reason that had expired — the pinned contract's verify
  serializers used to predate the field and no longer do — and the copy went
  stale exactly the way a parallel definition does: every host of this pair would
  have gone on being unable to send a `yclid` or a UTM-only record, at the type
  level, long after the server accepted both. New export: `ClickIdType`.

  **The door half.** `<OAuthPanel>` built its authorize address out of one thing,
  the redirect URI, and an OAuth sign-up is a REGISTRATION — an account created
  by "continue with Google" is exactly the conversion a campaign paid for. It was
  the one door of `<AuthPanel>` that could not say where it came from, so a
  storefront hand-built the URL or smuggled the tags inside `redirect_uri`, where
  they came back on its own address and had to be scrubbed.

  `<AuthPanel attribution>` — the same prop the email/phone panels already read —
  now reaches `<OAuthPanel>` (through the bottom row, where OAuth actually lives)
  and is written onto the authorize address as the flat query stapel-auth's
  `attribution_from_query()` reads:

  ```tsx
  <AuthPanel attribution={capturedOnLanding} />
  // → /oauth/google/authorize/?redirect_uri=…&click_id=…&click_id_type=yclid
  //   &captured_at=…&utm_source=…
  ```

  The redirect has no request body, so this is the only channel it has; the
  server parks the tags in the flow state the callback already opens, and the
  identifier never travels through the provider. A function prop is read when the
  door is BUILT — at submit for the verify call, at **render** for the OAuth
  `<a href>`, which has to be complete before anyone can click it.

  New export `attributionQuery(attribution)` does the flattening for a host
  building the address itself. Blank and absent are one statement and are written
  as absence (the server strips a blank identifier before it validates); a record
  the server would refuse is written verbatim rather than repaired, because the
  door answers a bad tag by dropping it and signing the person in anyway — a
  marketing tag must never take a sign-in down, and silently fixing it here would
  hide a broken capture from the one place that logs it.

  **Additive.** A host that passes no `attribution` gets the address this panel
  has always built — `redirect_uri` and not one parameter more — and the OTP
  verify body is byte-identical to before.

## 0.20.0

### Minor Changes

- c5460df: auth: the pin moves to stapel-auth 0.34.2, and the pair's generated surface gains an attribution object, a host→brand read, and one new error key

  The pin had been held at v0.30.0 with a written reason: the 0.31/0.32 span was
  the multibrand wave's per-host auth contract, `@stapel/auth-react` consumed none
  of those endpoints, and the regen belonged to that wave rather than to the
  picker train that hit the gate. That reason was true of the span it described.
  It stopped covering the span, so the hold is lifted rather than carried:

  **0.33.0/0.33.1 — a reload racing a refresh is a browser, not a replay.** The
  refresh now has a grace window, with the CAS race that the first cut left open
  closed behind it. Nothing in the generated artifacts moves for it, and it is the
  single most load-bearing change here: it is exactly the sequence this pair's
  token-refresh seam produces when a person reloads a tab mid-refresh, and until
  0.33.1 the second caller could be read as a replay of a stolen token.

  **0.34.0/0.34.1 — a registration can say which ad click produced it.**
  `schema.ts` gains `SignupAttribution` (`click_id`, `click_id_type` as the new
  `ClickIdTypeEnum` of `gclid | gbraid | wbraid`, `captured_at`, optional
  `SignupUtm`) and an optional `attribution` on `EmailAuthVerify`, `PhoneAuthVerify`
  and `OAuth`. Optional on every one of them, so no existing call changes shape —
  what changes is that a host that captures the click on its landing page now has
  a typed slot to put it in. `errors.json`/`AuthErrorCode` gain
  `error.400.attribution_invalid` (`fix_input`, no params: the object is written
  by capture code, so a shape error is a bug to fix and not a form for the person
  to correct). The module ships **both** `ru` and `es` for it, so `gen:errors`
  carried them and this pair authored nothing by hand.

  **0.34.2** adds the by-id user projection read for consumers, and the span also
  brings in the per-host work the original hold described — `GET /auth/api/v1/site/`
  (host → brand, `AllowAny`) is now in the generated paths, `manifest.json` and
  `llms.txt`.

  `manifest.json`'s declared backend contract moves `>=0.30 <0.31` → `>=0.34 <0.35`:
  the published pair now states the release it is actually generated from.

## 0.19.4

### Patch Changes

- **The ru/es 429 rate-limit sentence dropped the backend's `retry_after_minutes`, told storefront readers to "wait" without saying how long.** `error.429.rate_limit`'s hand-written ru mirror (`i18n/ru.ts`, next to the polished en copy in `keys.ts`) read "Подождите, прежде чем запрашивать код ещё раз." — no `{retry_after_minutes}` — while its neighbours `error.422.blocked` and `error.423.account_locked` kept the placeholder, the generated `errors.ru.gen.ts` floor underneath it already carries it, and stapel-auth's `error_429_rate_limit()`/`retry_params()` helpers always attach it (minimum 1 minute). The es mirror had the same gap. Both now read `{retry_after_minutes}` back into the sentence ("Подождите {retry_after_minutes} мин, прежде чем…" / "Espera {retry_after_minutes} min antes de…"), matching the corpus convention; a bare envelope with no `retry_after_minutes` still degrades to the raw template rather than throwing or rendering "undefined".

  Added a params-parity test over the hand-written backend-error mirror in both locales (previously only the generated bundle underneath it was checked against the canon's `{param}` slots — the gap that let this drift in unnoticed).

## 0.19.3

### Patch Changes

- `<SecuritySettings gutter>` — the security page stops adding a second page gutter inside a shell.

  Its `PAGE_STYLE` painted a flat `spacing[4]` on all four sides, which is right for a screen mounted straight into a router and wrong inside `@stapel/shell-react`, whose content box already carries `--stapel-page-gutter` (4px on a phone, 24px on a desktop): the security screen then sat further in than the header above it and the footer below it — the three-left-edges defect the shared token role exists to end.

  `"own"` (default) is byte-compatible. `"shell"` drops the INLINE half only: vertical rhythm between a header and a page's first line is this page's own business, and it was the inline half being paid twice. A prop rather than a context read, for the reason the same prop on `<CategoryPage>` and `<ListingDetailPane>` gives — whether there is a gutter outside this component is a fact about the composition, and only the composing surface knows it.

## 0.19.2

### Patch Changes

- `<AuthPanel headingLevel>`, extra query parameters on the OAuth authorize door, and the landing page's advertising capture carried to the call that registers an account.

  **The panel's own heading level.** Zone A's title was a fixed `level={3}`. Which level it should take is a fact about the document the panel was mounted into — its own `/sign-in` route (the page's `<h1>`), a host's branded card under the host's `<h1>` (`chrome="bare"`), a dialog (`<h2>`) — and only the composing surface knows. `headingLevel` (`1 | 2 | 3`, default `3`) says it. The copy is untouched.

  **`authUrls(base).oauthAuthorize(provider, target)` takes more than a redirect.** A full-page navigation has one channel for anything the host needs to say on the way out, and the thing a storefront needs to say at that door is where the sign-up came from: an advertising click identifier captured on the landing page, several navigations before anybody presses "continue with Google". The builder now takes `{ redirect_uri, params? }` beside the bare string it has always taken, writes every value through one encoder, and keeps `redirect_uri` its own — a key of that name in `params` cannot displace the address. The alternative hosts had was hand-building the URL or smuggling the tags inside `redirect_uri`, where they came back as parameters of the host's own landing route.

  **`attribution` on the verify call.** `AuthApi.otpVerify` takes an options object (`{ attribution }`) and puts it on the body verbatim; `createOtpFlow`, `<PasswordlessLogin>`, `<OtpPanel>` and `<AuthPanel>` each pass one through, as a value or as a function read at the moment of the call (a capture that is still landing when the screen mounts). The verify request is the one that REGISTERS on the email/phone channel, which is why it is the only call that carries this. Nothing is sent when the host has none: the body is byte-identical to what it always was. `SignupAttribution` is transcribed by hand from stapel-auth's released schema rather than generated, because this pair is built against the pinned contract and that contract's verify serializers predate the field.

  Measured with dependencies held constant: the main entry 23.25 → 23.4 KB, inside its 24 KB ceiling.

## 0.19.1

### Patch Changes

- cd39061: `refreshHandoffWindowMs` and `readSessionHint` reach core's session manager

  Both options existed on `@stapel/core`'s `createSessionManager` and stopped at
  this pair's constructor, which is the only thing that builds it — so a host that
  had measured its own refresh latency, or that keeps its own non-httponly hint
  that a session exists, could only fork the pair. They are now taken by
  `createAuthSession` and `createAuthRuntime` and passed straight through; core
  still owns both defaults, so a host that says nothing is unchanged.

## 0.19.0

### Minor Changes

- f89998b: Host chrome opt-out for `AuthPanel` (owner ruling: pair visuals must never
  force themselves on a host).

  `<AuthPanel/>` gains `chrome?: "card" | "bare"`. The default `"card"` is the
  existing behaviour, unchanged: the panel paints its own page ground
  (`surface="base"`) and floats its own raised card — a working sign-in screen
  out of the box. `"bare"` renders NO page surface and NO card of its own:
  zones A–D land directly in the host's frame, so the host keeps its exact
  pre-0.17 look — its own branded card, width, padding and background — instead
  of a card-in-card squeezed into that card's padding with truncated tab
  labels. The antd token algorithm still applies (`SkinTheme surface="bare"`
  themes without painting), and the brand/legal slots render only when passed:
  no dev-build `SlotPlaceholder` box, because a host that owns the chrome
  already states its identity outside the panel.

## 0.18.1

### Patch Changes

- 042a088: An anonymous visit costs zero auth requests in cookie mode.

  `bootstrapProbe: "auto"` consulted the `stapel_auth_hint` cookie only in
  bearer mode; cookie mode probed unconditionally. So a public storefront in
  cookie mode — the default — opened every cold `restore()` with a
  `/token/refresh/` call against an empty cookie jar: two 401s on every
  anonymous visit and every crawl, measured live on southgate.test, looking for a
  session the hint cookie already said was not there. On a classified where
  80–95% of traffic is exactly that visit, it was the first thing every visitor
  and every bot paid for.

  The gate is now one rule for both modes: `"auto"` probes when the hint cookie
  is present, `"always"` probes regardless, `"off"` never probes and still warns
  once. `stapel-auth` sets the hint alongside every httponly pair it mints, so a
  signed-in visitor is unaffected — the QR/magic-link/SSO cold-load discovery
  this probe exists for keeps working exactly as before.

  A LIVE 401 is untouched: `doRefresh`'s early-out stays bearer-only, so a
  cookie-mode request that meets a 401 mid-session refreshes as it always did.
  Only the cold bootstrap SEARCH — the one with no evidence a session ever
  existed — is gated.

## 0.18.0

### Minor Changes

- 5c6126d: Auto-anonymous: a gated action can mint an identity instead of refusing.

  A marketplace visitor who has not registered could read the catalogue and do
  nothing with it. Saving a listing and writing to a seller are the two acts the
  product exists for, and both answered "sign in first". They no longer do: the
  press mints a guest account silently and then performs the act.

  - `@stapel/core` gains the elevation seam — `ElevationSource`,
    `<ElevationProvider>`, `useElevation(action)`. It is per-ACTION on purpose.
    The mandate axis is untouched by a mint, so a minted guest stays
    `"anonymous"` and every action a deployment did not name keeps its wall.
  - `@stapel/auth-react` gains `createAuthRuntime({ autoAnonymous: { actions } })`
    and `createAnonymousElevation`, implementing that seam over
    `POST /anonymous/`. It never mints on render, collapses concurrent presses
    onto one mint, and persists a `device_id` so a reload does not abandon the
    first guest along with what they saved.
  - `@stapel/listings-react` exports `LISTINGS_ELEVATION_ACTIONS` and
    `useElevatableMandateGate`; the favourite heart takes the named action.
    Publishing deliberately does not.
  - `@stapel/chat-react` exports `CHAT_ELEVATION_ACTIONS`; "message the seller"
    takes the named action.
  - `@stapel/reviews-react` exports `REVIEWS_ELEVATION_ACTIONS` and now refuses a
    mandate-less visitor BEFORE the click rather than after it. It also
    recognises `error.403.reviews_anonymous_not_allowed`: a signed-out visitor
    is refused with 401 and a minted guest with 403, and both mean "you need an
    account", so `isSignInRequired` reads both.

  `@stapel/auth-react` also gains `<AuthPanel showGuestEntry>`. With the axis
  open the backend advertises `registration.anonymous` and the panel would draw
  "Continue as a guest" — on a host that mints automatically that button mints a
  session and leaves the person on the sign-in screen, which is the silent
  control that got the capability switched off somewhere once already. The
  server's statement stays true; the host says whether it is obtained by
  pressing that.

  WHICH actions may mint is a host's list, not a library default. A host that
  wires nothing sees no change: every gated control refuses exactly as before.

## 0.17.1

### Patch Changes

- 31f1af6: Close the third visual review's blockers in the default skin: the flagship page renders, the panel family is on the token layer, and the showcase stops shipping debug cards.

  **The composed security page drew nothing.** `demo/fixtures.ts` answered
  `GET /password/methods/` with a bare array where the contract sends
  `{ methods, has_password }`, so `PasswordChangePanel` reached `matchList`'s
  ready arm with `undefined`, threw inside render, and React unmounted the whole
  tree — an all-white `SecuritySettings` page (and `change-password`) with
  nothing in the console. The fixture matches the contract now, every
  `mapLoad` projection over an optional array degrades to the designed empty
  state instead of throwing, and `test/demos.test.tsx` asserts what a reviewer
  looks for on **every variant of every demo**, not just "it mounted": ink on
  the canvas, no raw i18n key in the rendered text, no console error.

  **One seam, thirteen dark-mode failures.** `TotpManager`, `QrDeviceLinkPanel`
  and the four `*ChangePanel`s never wrapped themselves in `SkinTheme`, so they
  painted a light card on a dark document and shipped antd's stock `#1677ff`
  beside the project's indigo. The token layer now lives inside the new
  `SecurityCard` primitive that every security and console widget wears, so a
  widget cannot forget it; the `<Badge color="blue">` backup-codes chip is a
  token-neutral `Tag`; and the two hand-rolled `toLocaleDateString()` helpers
  are `@stapel/core`'s `useFormat` (no more `9/1/2026`).

  `SecurityCard` also replaces antd's `<Card title extra>` header, whose title is
  `nowrap` + ellipsis: `Active se…`, `Two-factor au…` and the passkeys header
  painting over its own rule are all gone, the header wraps instead. Audit rows
  (both the security log and the operator console) moved onto `SecurityListRow`,
  so the `Unrecognized activity` badge occupies grid space beside the timestamp
  instead of floating over it, and connected-accounts rows stop breaking
  `Goo`/`gle` mid-word.

  **A refusal is not a fault.** A 403 on any of the four operator consoles now
  renders a stated refusal — padlock, explanation, no `Try again` — and gates the
  page's own primary action through `GatedButton` with the reason beside it,
  instead of a generic alert under a live `Issue a key`. The audit filters use
  the design system's `DatePicker` rather than a bare `<input type="date">`.

  **Stories.** 13 of the 15 legacy harness demos are deleted — every screen they
  stood in for has a real skin story, now declared through `covers:` (the two
  whose headless component has no skin yet, `PasswordReset` and
  `VerificationChallenge`, stay and are filed as a gap). The
  `authenticator-change` story mounted the email panel and photographed
  identically to it; it now mounts both channels, which is the claim it makes.
  Byte-identical sibling variants are seeded apart or removed, the MFA-enrol
  happy path answers `POST /totp/setup/` instead of rendering its own failure,
  and the demo fixtures use error codes that exist in the bundle — `error.500.server`
  and `error.503.unavailable` were invented, so the refusal states printed the raw key.

  Copy: a channel label interpolated into a sentence takes a new inline form
  (`auth.ui.channel_{email,phone}_inline`), so "Your old Phone has been notified"
  reads "Your old phone…" and `Current Email:` / `Change Email` are sentence case;
  step-up scopes render `Wallet withdraw`, never `wallet.withdraw`. New keys ship
  in en/ru/es.

## 0.17.0

### Minor Changes

- 308e3d6: The operator console, the step-up preferences screen, passkey rename, and Spanish — the pair's admin half and its last untranslated locale.

  - **Passkey rename (stapel-auth 0.28.0).** `PATCH /passkey/{id}/` is in the regenerated contract, so `PASSKEY_RENAME_SUPPORTED` is `true` and `<PasskeysManager/>` renders the rename row and its dialog. The compile-time tripwire on `paths[…]["patch"]` stays live in both directions: a regen against a backend without the route fails the build at that one constant rather than shipping a control that answers 405. A **404 from rename or remove is read as "this row is stale"** — the backend scopes both per-credential routes by an ownership _lookup_, so somebody else's id and a deleted id are byte-identical answers and neither is a permission problem; the list is refetched and the sentence says the credential is gone.
  - **New: `@stapel/auth-react/default/admin`** — five staff-only screens over the admin half of the contract: `SsoOrgsPanel` (organizations, their domain routing, and the identity-provider connection), `ServiceKeysPanel` (issue, switch off, delete; the secret is handed over once, in a dialog that says so), `StaffRolesPanel`, `AdminUsersPanel`, `AdminAuditPanel`. A separate subpath so a consumer shipping only the end-user surface never bundles them; five nav entries under the container-owned `admin.root`, `surface: "member"` declared rather than derived. The identity-provider form states that it **cannot show the current values** — the contract has `PUT`/`PATCH` on an org's config and no `GET` — and saves the whole connection instead of composing a patch against values nobody could read.
  - **New: `VerificationPreferences`** (`./default`, and a section on `SecuritySettings`). Rows are sparse by contract, so a scope with no preference row renders with **no selection** and the line "Follows this app's default": the client is never told the endpoint's own level, and a switch drawn in the off position would be a confident lie about a security setting. The cost of switching a scope off — it is itself step-up protected — is printed beside the controls, not raised by the 403 that follows.
  - **Spanish UI copy.** `./i18n/es` carried generated error texts and English screens; it now carries the pair's own 352 keys plus the 33 error codes the pair re-words, so an `es` host reads one language. `ru` gains the same 33 re-worded error texts, which it had been silently falling back to the plainer generated sentence for.
  - **21 default-skin demos** — every `src/default` export and every nav `component.export` is drawn, each with a phone variant and its states seeded at named steps (empty, refused, blocked, mid-cooldown), replacing stories that photographed the headless debug harness.
  - Doctrine cleanup: the last three `Popconfirm`s (`AuthenticatorChangePanel`, `TotpManager`, `OAuthLinks`) are `SkinConfirm`; the last three raw `<Empty>`s (`AuditLogPanel`, `OAuthLinks`, `PasswordChangePanel`) are `EmptyState` with a hint; the audit log's suspicious marker is a **named chip** rather than a bare `!` a screen reader announces as nothing, and its timestamps use the app's locale, not the browser's. Per-row destructive and connect controls carry an `aria-label` naming what they act on.
  - **Breaking (pre-1.0, hence minor):** `SecuritySettings` gained a `verificationScopes` prop and an "Extra verification" section; `OAuthLinks`' disconnect button's accessible name is now `Disconnect {provider}`; peer floors move to `@stapel/core >=0.18.0 <1.0.0` and `@stapel/tokens-antd >=0.6.0`.

- 95e8eec: The passkeys settings row is about a credential, not about signing in.

  It showed a name and a green button whose label is the SIGN-IN button's copy
  in every locale — offered to someone who is, necessarily, already signed in.
  That came from the add-journey's success step reusing `auth.ui.submit` as its
  dismiss button; it says `auth.sec.passkeys.done` now, which is what the button
  does.

  The row itself answers what a credential-management row has to answer: the
  device name, WHAT the credential lives in (read from `transports[]` — the
  fingerprint reader in this laptop, a security key, a phone over Bluetooth: three
  very different answers to "can I use this right now", and none of them was on
  screen), when it was added, and when it was last used — or, honestly, that it
  never has been, which is how a person spots the key they enrolled and lost.
  "Add a passkey" becomes "Add another" once one exists.

  Removal confirms in the fleet's `SkinDialog` instead of a `Popconfirm`: a
  popover anchored to a small link button renders off-viewport on a phone with
  Ok/Cancel below the touch minimum, and this particular Ok permanently deletes
  a sign-in credential.

  "Add" is now BLOCKED, with its reason printed beside it as text, where the
  browser has no WebAuthn and no binding is injected. The screen always knew that
  fact; it used to spend it only after the click, from inside a ceremony that can
  never complete.

  RENAME IS DELIBERATELY ABSENT and not faked: the contract is `GET /passkey/`,
  `POST /passkey/register/{begin,complete}/` and `DELETE /passkey/{id}/`, so
  `device_name` is writable exactly once, at register-complete. A rename button
  here would be the same defect as the sign-in button it replaced. The backend
  needs one additive route — `PATCH /passkey/{id}/ {"device_name": …}` — and the
  row is shaped so that adding it is a button, not a redesign.

  Also in this package: `AuthPanel`, `QrDeviceLinkPanel` and `TotpManager`'s two
  dialogs now render through `@stapel/tokens-antd/skin`'s `SkinDialog`, so they
  are bottom sheets on a phone. The TOTP pair mattered most — a QR code and a
  six-digit field are the worst possible content for a centred desktop modal on a
  phone.

- 95e8eec: The passkey flow is inverted: the system prompt is the first screen, and our
  sheet appears only when the ceremony did not sign the person in.

  Clicking "Passkey" used to open OUR dialog, which contained a "Use a passkey"
  button, which raised the browser's WebAuthn prompt. Two screens of ours in
  front of the one screen that decides anything, on neither of which the person
  had a choice to make. `pick("passkey")` now calls
  `navigator.credentials.get()` immediately and renders nothing; the button
  carries the pending state, because with no dialog of ours it is the only place
  anything can be seen to be happening.

  **Five outcomes, five sentences.** A ceremony rejection is a `DOMException`,
  not a `StapelApiError`, so `toFlowError` folded cancelled / no-credential /
  timed-out / insecure-origin / authenticator-refused into one shrug —
  "Something went wrong. Please try again." — which is wrong for four of them
  and worst for the most common, where "try again" is advice to repeat what
  cannot work. `classifyWebauthnError` reads the `DOMException` name,
  `toPasskeyFlowError` maps it to its own i18n key, and the fallback sheet
  branches on `passkeyFailureOf` to decide which ACTION to show: a retry for a
  timeout, the other methods for a decline, and nothing to retry at all for a
  browser that cannot do this. Cancelled and no-credential stay ONE outcome
  whose copy says both — WebAuthn refuses to separate them, because reporting
  the difference would make the prompt an oracle for whether an account exists
  on the device.

  A browser with no WebAuthn now starts no ceremony at all, where it used to run
  a `begin` round trip and park on `awaitingAssertion` behind a spinner.

  New public surface: `usePasskeyLogin()` (the hook `<PasskeyLogin>` is now a
  thin wrapper over — a render prop cannot be driven from outside the subtree it
  renders, and the button that starts this is outside), `classifyWebauthnError`,
  `WebauthnFailure`, `toPasskeyFlowError`, `passkeyFailureOf`.

## 0.16.1

### Patch Changes

- Bumps the `stapel-auth` contract pin from v0.20.1 to **v0.25.2** and regenerates
  `api/generated/schema.ts`, `i18n/generated/errors.*`, `manifest.json` and
  `llms.txt` against it — and closes the tracked gap **#141** (`email_mock` /
  `phone_mock` reported by the backend and read by nobody).

  The pin bump is what makes a mocked stand usable. Until v0.25.2 the backend
  computed the OTP code width twice — the issuing path read `MOCK_OTP_CODE`, the
  capabilities contract reported `OTP_LENGTH` — so a stand with mocked delivery
  handed out a four-character code while telling this pair codes are six digits.
  `<OtpPanel/>` was already doing the right thing (reading `otp.email_code_length`
  instead of hardcoding) and therefore drew six boxes nobody could fill. The
  backend now derives both from one function, so the panel renders the right
  number of cells with **no change on this side**: the pair reads the number, it
  never computes one.

  The gap #141 half is new UI: when capabilities say the active channel's delivery
  is mocked (`login.email_mock` / `login.phone_mock`), the code step now carries a
  subtle hint that nothing was actually sent — otherwise "Code sent to
  a\*\*\*@b.com" is a sentence the user waits on forever. It never renders the
  configured code itself, which is a credential. English and Russian copy ship
  with it (`auth.otp.mock_delivery`); Spanish falls through the en floor like the
  pair's other UI keys.

  The v0.20.1..v0.25.2 span also lands, by regeneration: the GDPR surface auth now
  exposes (`/dsar`, `/erasures`, `/me/erasures`) and its 15 `stapel_gdpr`-owned
  error keys, QR sign-in on the desktop, the user projection, and the 2026-08-11
  security wave (OTP codes in stapel-core's TTL store, hourly OTP send limits,
  anonymous minting caps, default-deny permissions, the legacy `POST /token/`
  bypass closed). No flow machine moves — `docs/flows.json` is unchanged.

## 0.16.0

### Minor Changes

- 777f6d2: The `login_request` QR sign-in had no second half.

  The pair renders a `login_request` QR on the sign-in screen and polls it, and
  stapel-auth's `/qr/{key}/scan/` redirects a signed-in scanner to
  **`/qr-confirm?key=…`** — a path hardcoded in the backend. Nothing in this pair
  rendered at that path, listed it in the nav manifest, or documented it. Every
  host therefore resolved it through its own catch-all: the phone landed on the
  home page looking like a success, `POST /qr/{key}/confirm/` was never sent, and
  the device showing the code polled a key nobody would ever fulfil. Neither
  device raised anything — no error was possible, because nothing failed; a route
  simply was not there.

  - `<QrConfirmPanel/>` (`@stapel/auth-react/default`) is that screen: it states
    what is being approved, approves (`useConfirmQrLogin`) or declines
    (`useRejectQrLogin` — a decline is _sent_, so the waiting device is answered
    instead of left staring at a code for the full TTL), and states a refusal
    from either call. It reads `?key=` off the address when the host does not
    pass one, so the nav scaffold's prop-free mount works.
  - `navEntries` now declares `auth.qr_confirm` at `/qr-confirm`, so a host that
    mounts the pair's routes gets the screen the backend already redirects to.
  - `useConfirmQrLogin` / `useRejectQrLogin` are exported for hosts with their
    own visuals.

  Separately, the sign-in QR channel no longer fails in silence. `QrPanel` mapped
  every failure onto `<QRCode status="expired">` and nothing else — a slightly
  greyed square, indistinguishable from a code that merely aged out, with no
  message and no console line. `error.403.qr_device_mismatch` (polling a key this
  browser did not mint) is the case that made it unmissable: waiting cannot fix
  it, and waiting was the only thing the panel suggested. It now states the
  reason and offers a retry, the way its sibling `QrDeviceLinkPanel` always has.

  And a delivered grant the session refuses is no longer announced as a success.
  `login_request` fulfilment hands the polling device a bare token pair;
  `AuthSession.setTokens` answers `null` when the server rejects it, and
  `createQrLoginFlow` used to discard that answer — it settled `fulfilled`, the
  panel drew a success, and the person was not signed in and was told nothing.
  `onAuthenticated` may now report its outcome, and a `null` settles
  `error` with `auth.qr.error.session_not_adopted`.

## 0.15.1

### Patch Changes

- a8bd3f4: Raise the `@stapel/core` peer floor to the version that actually exports what each package imports.

  `@stapel/workspaces-react` 0.15.0 shipped declaring `>=0.12.0` while importing
  `LoadState`, which core did not export until 0.13.0. npm installed it happily;
  the host's typecheck then failed on a type the package's own `.d.ts` referenced
  and the host could not resolve. Nine packages were wrong the same way — most by
  a wider margin (`recordings-react` allowed 0.3.0).

  Nothing here could have caught it by building: in this monorepo every package
  compiles against the workspace core, always the newest one, so a declared floor
  is never the version anything is compiled against. `pnpm check:peer-floors` now
  reads each package's imports from `@stapel/core`, asks core's own tagged history
  which release first exported each name, and fails when the floor is older —
  wired into CI **and** the publishing path, since a gate only on the merge path
  does not stop a release.

  Also invalidates the workspace audit query after an invite, a role change and a
  removal: the history sits beside the roster and an admin who acts on one expects
  to see it in the other. Its key is its own root, so the members invalidation did
  not reach it.

## 0.15.0

### Minor Changes

- 400f9e6: Security skins no longer render a failed read as an empty one: the sessions,
  passkeys, connected-accounts, password-methods and audit-log surfaces render
  through `matchList`, so "there is nothing here" is reachable only from a load
  that actually succeeded, and a failure states itself with a retry. A failed
  capabilities read also keeps the "Connected accounts" section instead of
  deleting it, and OAuth "Connect" now prints its blocked reason as visible text
  (`useActionGate`) rather than a tooltip on a disabled button.

## 0.14.0

### Minor Changes

- a5b8faa: Spanish ships as a locale of the pairs: the `./i18n/es` subpath

  Each of these five pairs gains a generated Spanish error bundle
  (`src/i18n/generated/errors.es.gen.ts`) and the `@stapel/<pair>/i18n/es` subpath
  that makes it reachable — `registerXI18nEs(engine)`, mirroring the existing `ru`
  contour. Key counts, complete over each backend's error registry by
  construction: auth 127, workspaces 67, profiles 53, billing 53,
  notifications 43.

  **Declared coverage — read this before adopting.** The `es` bundle translates
  the BACKEND ERROR CODES only. The pairs' own UI copy (`AUTH_I18N_KEYS` and its
  siblings) has no hand-written Spanish yet, and `registerXI18nEs` deliberately
  registers the en floor UNDERNEATH the Spanish texts, so those keys resolve to
  their English text — never to a raw key. A Spanish-speaking user therefore reads
  Spanish error messages and English UI copy. That boundary is asserted in each
  pair's `test/i18nEs.test.ts`, not left to be discovered. Hand-written Spanish UI
  copy lands later, additively: the subpath and the `xI18nBundleEs` export keep
  their names and shapes when it does.

  The locale stays out of the main entry (size-limit budget per subpath + a
  module-graph purity test), so hosts that never register it carry none of it.

  Regenerated against bumped contract pins — auth v0.20.1, notifications v0.7.1,
  billing v0.6.1, workspaces v0.22.1 (profiles was already pinned at v0.12.0,
  which already carried its catalogue). Besides the catalogues, those pins bring:

  - **auth** — two new error codes, `error.403.privileged_account` and
    `error.403.registration_closed`; and the OTP `code` field's documented length
    goes 4 → 8 digits across the password/TOTP/disable-otp request bodies. In the
    emitted TypeScript this is a doc-comment change only (`maxLength` is a runtime
    validation, not a TS type), so no generated type moved.
  - **workspaces** — one new error code, `error.503.profiles_not_configured`: the
    deployment-has-no-profiles-service half of the member-rename 503, distinct
    from `error.503.profiles_unavailable` (the call was made and failed).
  - **notifications** — the push-token register/unregister permission is restated
    as `IsNotAnonymousUser`; OpenAPI description prose only.
  - **billing** — nothing but the catalogue and the backend-version pin.

  No path, method, field or type was added, removed or retyped in any pair's
  generated `schema.ts`. `calendar-react` and `recordings-react` are deliberately
  untouched: `stapel-calendar` and `stapel-recordings` ship no locale catalogues at
  all (they have no Russian either), and a fabricated empty Spanish file would only
  make the set look uniform.

## 0.13.0

### Minor Changes

- c5c0a11: Default skins render the error surface through core's split copy: the human
  sentence as the alert's message, and the technical detail (`HTTP 500`) as a
  muted, small description beside it instead of a protocol number spliced into
  the sentence. Requires `@stapel/core >= 0.12.0`.

## 0.12.3

### Patch Changes

- 3ac8297: fix: the error surface a 500 puts on screen — readable, and in the user's language

  Two defects an owner hit behind a backend 500 on a live sandbox, both fixed at
  their root rather than at the one alert that showed them.

  **The alert was unreadable on a dark deployment.** `@stapel/tokens-antd`'s
  `readLiveCssVar` served the host's LIVE `--stapel-*` custom properties for
  whatever mode the caller asked for — but those properties resolve through the
  document's active `data-theme`, so they are the DOCUMENT's mode, not the
  caller's. A default skin defaulting `mode` to `"light"` inside
  `<html data-theme="dark">` therefore got antd's LIGHT algorithm (deriving
  `--ant-color-error-bg: #fff2f0`, near-white) welded to a LIVE DARK
  `--ant-color-text: #f4f5f7` — measured 1.00:1 contrast.

  - `resolveThemeMode()` (new export) reads the same `data-theme` attribute
    `@stapel/tokens`' `tokens.css` keys its dark block on. `mode` is now optional
    on `toAntdTheme`/`toAntdThemeConfig` and defaults to it.
  - `readLiveCssVar` serves a live value only when the document is in the mode
    being asked for; otherwise the compiled-in default for the REQUESTED mode.
    The bridge can no longer emit a blended theme.
  - Every `@stapel/profiles-react` default skin defaults `mode` to
    `resolveThemeMode()` instead of `"light"`, so it self-themes with no host
    wiring. Pass `mode` explicitly to pin a side.

  **The alert showed `Request failed with status 500`.** That is
  `parseErrorEnvelope`'s own diagnostic for a response with no error envelope (a
  Django 500 under `DEBUG=False` returns HTML) — the HTTP client's internals, in
  English, on a Russian UI. The one-dialect machinery existed but had no rung a
  query/mutation-driven skin could reach, and no catalogue behind the codes core
  itself mints.

  - `@stapel/core` now ships an error FLOOR (`stapel.http.*`,
    `stapel.transport.failed`, `stapel.error.unknown`) in en and ru, seeded by
    `createI18n` under every locale before any caller bundle — a host wires
    nothing, and any pair or host bundle registered later still wins the key.
  - `useErrorText()` (new export) folds ANY thrown value into that dialect in one
    call, which is what a skin holding `error: unknown` needed.
  - `formatFlowError` exposes the error's HTTP `{status}` to templates and widens
    core's OWN `stapel.http.<status>` codes to a class-wide `stapel.http.5xx`
    entry. Real backend codes are never widened — two different 404s stay two
    different states.
  - Default skins across profiles-react, auth-react, notifications-react and
    workspaces-react now render `useErrorText(...)` instead of `error.message`.

## 0.12.2

### Patch Changes

- 3dfb47e: The /default skin can be imported by Node, not only by a bundler.

  Found while auditing why the passkey fix (0.12.1) still looked absent in a
  host: a client's frontend could not write a single test that renders a real
  `@stapel/auth-react/default` component. Importing the barrel under plain Node
  ESM threw `ERR_MODULE_NOT_FOUND` on `dist/default/OtpField`.

  Four emitted modules — `default/panels.js`, `default/FirstLoginPanels.js`,
  `default/security/PasswordChangePanel.js`,
  `default/security/AuthenticatorChangePanel.js` — imported `"./OtpField"`
  without the `.js` extension. Every package here is `"type": "module"` and tsc
  copies relative specifiers verbatim, so the extension a Node ESM resolver
  requires was simply never there. A bundler (Vite/webpack) guesses the
  extension, which is why `vite build` and every browser were fine and nothing
  in CI noticed: the package's own tests import from `src/`, never from the
  emitted specifier. What broke was every consumer that loads the package under
  plain Node — vitest with the dependency externalized (the default), SSR, a
  node script. Present since 0.11.0, when `OtpField` was extracted.

  The extensions are added, and the shape is now mechanically closed rather than
  remembered: an ESLint `no-restricted-syntax` pair rejects any relative
  import/re-export without an explicit extension, repo-wide.

  No API change; `.mjs`/`.cjs`/asset specifiers are unaffected.

## 0.12.1

### Patch Changes

- Passkeys work with no host code: the browser WebAuthn ceremony ships in the library

  `navigator.credentials.create()/get()` used to be the host's job entirely
  ("Thin-WebAuthn TODO") — and a host that never wrote it got a passkey flow
  wedged forever in `awaitingCredential`/`awaitingAssertion`. The default
  binding now lives in the pair (`src/webauthn.ts`, no new runtime dependency:
  the base64url⇄ArrayBuffer conversion stapel-auth's wire format needs is
  hand-written), so registration, passkey login and the `passkey` verification
  factor drive themselves.

  Backwards compatible: an injected `webauthnCreate`/`webauthnGet` (flow,
  `<Passkey*>` prop, `createAuthRuntime`) still wins, and an environment with no
  `navigator.credentials` (SSR, an old browser) keeps the previous thin
  behaviour — the machine parks on `awaiting*` for the host to drive, and the
  /default skin shows the new honest `auth.passkey.unsupported` copy instead of
  pointing at a prompt that will never appear.

## 0.12.0

### Minor Changes

- OTP boxes are rectangles, and the resend countdown is the server's number.

  **Shape.** 1:1 made each box read as a button rather than a slot for one
  character. They are now 3:4 — taller than wide, the shape every familiar OTP
  field uses — and still shrink proportionally instead of flattening.

  **Countdown.** The skin counted down a hardcoded 30 s while the backend
  enforced `OTP_RESEND_COOLDOWN`, a setting. Two copies of one truth, and the
  UI's copy is the one users obey: raise the setting and the button unlocks
  early into a rate-limit error; lower it and people wait for nothing. The OTP
  flow now carries `resendAfter` from the send response
  (`resend_cooldown_seconds`) into `codeSent`, and the skin counts that. The 30 s
  constant survives only as a floor for a backend too old to send the field.

  Noted while wiring it: the generated API type for the OTP-request response
  does not carry `resend_cooldown_seconds` even though the OpenAPI schema
  declares it, so the value is read defensively rather than through a cast that
  would claim more than the client type knows.

## 0.11.1

### Patch Changes

- OTP boxes stay square when they have to shrink.

  0.11.0 diagnosed this backwards. I assumed the row was STRETCHING and capped
  its width; `.ant-otp` is `inline-flex` with no width of its own, so it never
  stretched. The boxes were being SQUEEZED: each inner input is a normal antd
  Input at `width: 100%` with the default `flex-shrink: 1`, so when the row has
  less inline space than the boxes need, flexbox takes the difference out of
  their width while their height stays put — square becomes rectangle. The
  0.11.0 fix therefore changed nothing on a phone, which is exactly what was
  reported back.

  The fix belongs on the boxes, not the row. Via antd v6's `input` slot each box
  now gets `aspect-ratio: 1` with `height: auto` (so width and height shrink
  together and a box that must get smaller stays square), `min-width: 0` (a flex
  item will not shrink past its content width without it — the whole problem),
  and `flex: 1 1 0` (all boxes shrink at the same rate instead of one collapsing
  first). A caller passing the function form of `styles` keeps full control.

## 0.11.0

### Minor Changes

- Guest entry is a button, and the OTP boxes keep their shape on mobile.

  **Guest entry.** "Continue as guest" was a `Typography.Link` small enough to
  miss, so every host that cared about it drew its own prominent CTA beside it —
  and ended up with TWO guest entries on one screen (a client host,
  2026-07-29). The canonical form is now a full-width `Button` with a hint line
  underneath, which removes the reason to add a second one. It stays
  `type="default"` rather than primary: guest entry is the alternative to signing
  in, not the recommended action. New key `auth.ui.continue_as_guest_hint`
  (en + ru).

  **OTP shape.** antd's OTP boxes are flex children that grow to fill the row. In
  a desktop form the row has a fixed width so nothing stretches; inside a
  full-bleed mobile layout the same row is viewport-wide, and the boxes stretch
  horizontally while keeping their height — squares become flattened rectangles.
  All five OTP call sites now go through one `OtpField` wrapper that gives the
  field its natural width and centres the BLOCK. Deliberately not fixed by
  padding the container until it looks right: centring by squeezing is a
  coincidence that breaks at the next breakpoint.

## 0.10.3

### Patch Changes

- e98ac8d: A negative bootstrap probe is no longer reported as a session loss.

  Second and deeper cause of the redirect strobe (owner-reported, 2026-07-26).
  `restore()` runs a bootstrap probe when it finds none of its own persisted
  state — a SEARCH for a session, not a check of one. Its 401 was settled
  through the same path a live 401 uses, so if anything had marked the manager
  authenticated in the meantime, the probe's negative answer tore that session
  down and fired the host's redirect policy.

  That race is ordinary, not exotic: a host with its own auth context calling
  `GET /me/` on mount will win it routinely. Against a server holding a live
  access cookie and a dead refresh cookie — a state it is entitled to be in —
  /me answered 200 while the probe answered 401, and the two verdicts chased
  each other: teardown, hard redirect to /sign-in, reload, /me 200 again,
  sign-in bounces to /app, probe 401 again. 222 requests before it happened to
  settle.

  Finding nothing is not losing something. A probe now settles quietly and
  never tears down; a live 401 still does, unchanged.

## 0.10.2

### Patch Changes

- 8aa7b30: The persisted user is really gone before a teardown reports done.

  Owner-reported live incident (2026-07-26): opening the app produced a
  strobe of redirects between `/app` and `/sign-in` — 222 requests in a loop
  before it happened to settle.

  The trigger was a server in a legitimate but inconsistent state: `GET /me/`
  answered 200 off a still-live access cookie while `GET /token/refresh/`
  answered 401 off a dead refresh cookie. A client has to survive that. What
  turned it into a redirect storm was here: the logout hook started an async
  wipe of the persisted user snapshot and returned `undefined`. Since
  `runLogoutHooks` awaits its hooks, the session manager considered teardown
  finished while the delete was still in flight; the host's `onSessionLost`
  policy then ran a hard `window.location.href` redirect, and the page died
  before IndexedDB committed. The reloaded page restored the very user it had
  just been told to forget, the sign-in screen saw a session and bounced back
  to `/app`, whose refresh 401'd again — and the loop only ended when a wipe
  happened to win a race against a navigation. "It flickered and then settled"
  is exactly what that looks like from outside.

  The hook returns its promise now, so the wipe is part of the teardown rather
  than a race against it.

## 0.10.1

### Patch Changes

- 8c4f9c2: An unreachable backend no longer logs the user out.

  Owner-reported live incident (2026-07-26, a client host mid-redeploy):
  "сервак явно не отвечал, но фронт меня выкинул на sign-in page. Ну да, не
  получилось отрефрешиться или auth/me вызвать, но это же не повод сессию
  терминейтить, юзера не разлогинило, бэк прилёг."

  A refresh had two outcomes — success, or "session lost" — so every way of
  _not_ getting an answer (fetch threw, DNS/TLS failed, the request timed out,
  nginx answered 502/503/504 because the upstream was restarting, the service
  5xx'd on its own crash) was filed under the same verdict as a clean 401, tore
  the session down, ran the logout hooks, purged user-scoped storage and fired
  the host's redirect-to-login policy. On a signed-in user whose credential was
  perfectly valid.

  Only the auth service can retire a credential, and only by answering. So
  there is now a third outcome, `REFRESH_UNAVAILABLE`: no verdict was obtained,
  the session is left exactly as it was, `refresh()` still resolves `false` (the
  caller's request genuinely got no token and should surface its own error), and
  `session:refresh-unavailable` is emitted for hosts that want an "offline /
  reconnecting" affordance. The next attempt, once the backend is back, simply
  succeeds. A `doRefresh` that _throws_ is treated the same way — an exception is
  not evidence a credential is dead, and the old behavior turned any bug in the
  refresh path into a forced logout.

  `@stapel/auth-react` classifies: 401/403 (and other 4xx that are genuine
  rejections) are verdicts; transport failures, 5xx, 408 and 429 are not. 429
  especially — being rate-limited is a "come back later", and logging the user
  out over it is exactly backwards. The same rule now governs the token-adoption
  path: a `me()` that never reached the server keeps the tokens instead of
  discarding them. A COLD start against a dead backend still settles (quietly,
  no banner) so nothing gated on `whenReady()` hangs.

## 0.10.0

### Minor Changes

- b8e82c7: `<SecuritySettings/>` now hides the whole "Connected accounts" group when the deployment has no OAuth providers configured (`capabilities.registration.oauth` empty) instead of showing the group's heading over `<OAuthLinks/>`'s empty-state card ("No providers configured.") — dead chrome for an end user on a deployment that never wired OAuth. Standalone `<OAuthLinks/>` usage is unchanged (its own empty state is still there for hosts that render it outside `SecuritySettings`).

## 0.9.0

### Minor Changes

- 2f27177: Org-program wave (spec §E, stapel-auth 0.12.0 contract): login grant + first-login enforcement.

  - **api**: `exchangeLoginGrant(grantToken)` (`POST /grant/exchange/` — the workspaces invite-claim seam; adopt the result via the runtime session), `completeForcedPasswordChange({challengeToken, newPassword})` (`POST /password/forced-change/`), `mfaEnrollExchange(challengeToken)` (`POST /mfa/enroll/exchange/` → limited enroll-only session). `passkeyRegisterComplete` now returns `PasskeyRegistered` (passkey + optional full-session `tokens` from an enroll-only session).
  - **types**: `FirstLoginChallengeResponse` / `FirstLoginRequires` / `isFirstLoginChallenge` — `LoginResponse` is now a three-way union (`AuthResponse | TOTPChallengeResponse | FirstLoginChallengeResponse`); `MfaEnrollSessionResponse`; `TotpSetupConfirmResponse.tokens`.
  - **flows**: `passwordLoginFlow` routes the `FIRST_LOGIN_REQUIRED` intermediates into the new `passwordChangeRequired` / `mfaEnrollRequired` resting steps (same pattern as the TOTP challenge). New `createForcedPasswordChangeFlow` (retry-in-place on a rejected password; chains into the mfa_enroll challenge when both policy flags are set) and `createMfaEnrollFlow` (exchange → enroll → `complete(tokens)`), both under the canonical `auth.first_login` registry id. `TotpSetupState.done` / `PasskeyRegisterState.registered` now carry the enroll-upgrade token pair.
  - **headless**: `ForcedPasswordChange` (render-prop: newPassword/set/submit/error; adopts the session through the runtime) and `MfaEnrollGate` (exchanges the challenge, then provides a NESTED auth runtime context scoped to the enroll access token so the pair's existing `TotpSetup`/`PasskeyRegistration` work unchanged against the limited session; `complete(tokens)` commits the full session via `session.setTokens`).
  - **default**: `ForcedPasswordChangeCard` and `MfaEnrollPanel` (AuthPanel canon — self-themed via ConfigProvider + tokens-antd; the enroll panel dresses the setup journeys directly because the status-driven security managers read endpoints outside the enroll-only surface). `AuthPanel`'s password path renders both intermediates inline.
  - **i18n**: `auth.forcedChange.*`, `auth.mfaEnroll.*` (en + ru).
  - Contract pin: stapel-auth → v0.12.0 (`08caee5`), regen'd together.

## 0.8.0

### Minor Changes

- c56ec88: Registration surface — identity model, now configurable.

  - `<AuthPanel variant="register"/>` renders ONLY verified identity anchors by default — email/phone/oauth/sso. Password is a credential, not an anchor: setting one does not create an identity (it only makes a guest account portable), so it no longer appears on the "create an account" screen even if the backend sends `can_register: true` for it. Fixes the wrong-model behaviour where password leaked onto the register surface.
  - New configurable seam: `enabledRegistrationChannels(methods, priority, anchors)` takes an anchor set, and `<AuthPanel>` gains a `registrationAnchors` prop (defaulting to the exported `REGISTRATION_ANCHORS`). A deployment that deliberately wants classic login/password accounts ("90s-style" — password IS the account and deanonymizes) opts password in via this prop, wired from its app env, paired with the backend's new `AUTH_PASSWORD_DEANONYMIZES=True`. `REGISTRATION_ANCHORS` is now exported from `@stapel/auth-react/default`.
  - Regenerated the error i18n bundle from the current stapel-auth contract (adds `totp_proof_required`, `totp_not_enabled` and other keys the committed bundle had drifted behind).

## 0.7.0

### Minor Changes

- 2a7dd6f: TOTP change UI for stapel-auth's ≥0.9.0 TOTP-change surface (`/totp/setup/` proof-gated replace + `/totp/change/delayed/*` removal) — the API client was regenerated against the new backend schema first (`pnpm gen:api`/`gen:errors`/`gen:manifest`), then the UI built against the resulting generated types.

  - **`TotpSetup` headless flow / `TotpSetupBag.start()`** now accepts an optional `{ code?, backup_code? }` proof. Replacing an already-active device without proof surfaces the backend's 400 `totp_proof_required` as a new `"proofRequired"` step (rather than the generic `"startError"`) — `error` on that step is only set once a _supplied_ proof was rejected, so the first, un-proved attempt doesn't flash a spurious error.
  - **New delayed-removal ("lost device") surface**: `useTotpDelayedChangeStatus` (query), `useInitiateTotpDelayedChange`/`useCancelTotpDelayedChange` (mutations) — plain CRUD hooks mirroring the existing email/phone `useDelayedChangeStatus`/`useInitiateDelayedChange`/`useCancelDelayedChange`, reusing the SAME `DelayedChangeInitiatedResponse`/`DelayedChangeStatus` response shapes (the backend runs the identical `AuthenticatorChangeRequest` machine — 14-day cooldown, day-1/7/13 notifications, cancel window — just ending in a TOTP disable instead of a contact swap).
  - **`<TotpManager/>`** (default skin) now offers, when a device is active: a **Replace** action that opens straight on a proof-collection form (never fires a proof-less request the backend would just 400 on) and, from there, a **"Lost your authenticator?"** link into the delayed-removal flow — mirroring `AuthenticatorChangePanel`'s instant/delayed split and its "no access to old {channel}?" placement. A pending delayed removal short-circuits the whole card to a pending banner (scheduled date, days remaining, cancel) on mount, same rule `AuthenticatorChangePanel` already follows. `no_verified_contact` on initiate renders a dead-end `Result` (contact support), not another retry of the same form.
  - New i18n keys (en + ru) for all of the above; no new headless component (the new UI reuses the existing `TotpSetup` headless export, now with a wider `start()` signature), so no new demo was needed — `gen:demos`'s completeness gate already passes.
  - `dist/index.js`/`dist/i18n/ru.js` size-limit budgets bumped (15 KB→15.5 KB, 9.5 KB→10 KB) for the added surface.

- cff85d2: `useMe` is now cache-first / stale-while-revalidate: `staleTime: 0` makes it unconditionally revalidate on every mount via TanStack Query's default `refetchOnMount`, regardless of how fresh a hydrated `/me` snapshot looks. Pair it with `@stapel/core`'s new `createMeCachePersister` — wire `<StapelProvider meCacheQueryKeys={[authQueryKeys.me()]}>` — and a cold load paints the last-known user instantly from `localStorage`, then updates once the network responds. No wiring, no persister: behavior is unchanged (a normal fetch-on-mount query).

## 0.6.0

### Minor Changes

- 8caba53: Owner-diagnosed live incident (a client fleet's migrators, composes with the bearer-mode `bootstrapProbe` fix): `AuthSession` could settle into `{ status: "authenticated", user: null }` — an inconsistent state this library neither prevented nor documented. Path: bearer mode, only a QR-minted httponly cookie present. Cold load → `restore()` finds nothing locally → `bootstrapProbe()` → `sessionManager.refresh()` → `doRefresh()` → `setTokens()`, which spread the (still-null) prior `state.user` and hand-set `status: "authenticated"` regardless — only `adopt()` ever set `user`. A `ProtectedRoute` that correctly checks BOTH `status` and `user` (`!isAuthenticated || !user`) saw a contradiction and bounced a signed-in user back to login on every navigation.

  Two layers, both shipped (documentation alone was explicitly not acceptable — the fix makes the illegal state unrepresentable):

  - **`status` is now DERIVED, never hand-set.** Every state transition computes `status` from `user`/`tokens` via one internal `computeStatus()` — `{ status: "authenticated", user: null }` cannot be constructed through this module's public surface anymore, from any call site (this also closes the same shape of bug in `setTokens()`'s OTHER caller, `QrLogin.tsx`'s `login_request` fulfilment, which is token-only too).
  - **`setTokens()` resolves the user before settling authenticated.** stapel-auth's `GET/POST /token/refresh/` returns tokens only (`TokenPairResponse`/`RefreshResponse` — access+refresh, never a user), so a bare token pair with no already-known user now calls `me()` (via the seam-free refresh client — safe to call from inside a refresh, no reentrancy) and only marks the session authenticated once a user comes back. If that resolution fails (dead tokens, network error), the tokens are cleared and the session settles unauthenticated instead of leaving a dangling, unconfirmed "authenticated" session — this never throws.
  - `createAuthRuntime`'s dedicated refresh-only client now also carries a `getToken` (sourced from the session's own state) so this in-flight `me()` call authenticates correctly in bearer mode without reintroducing the `onAuthRefresh`-seam reentrancy the refresh-only client exists to avoid.
  - `doRefresh`'s return value to core's `SessionManager` is now read back from what `setTokens()` actually settled, instead of a hardcoded `"authenticated"` — this also fixes a latent inconsistency where a guest (`is_anonymous`) token refresh would flip the core `SessionManager` back to `"authenticated"` a moment after `setTokens()` correctly called `markAnonymous()`.

  See the README's new "The `status`/`user` invariant" section for the contract and a `ProtectedRoute` example.

- 3747681: Consumer-reported gap (a client fleet's migrators, real production incident): `bootstrapProbe()` silently no-op'd in bearer mode (`cookieMode: false`) whenever nothing was persisted locally — exactly the shape of a `session_share` QR scan, magic-link click, SSO, or OAuth callback, all of which mint fresh httponly JWT cookies via a plain HTTP redirect entirely outside this runtime. A bearer-mode host cold-loading afterwards had a perfectly valid server-side session and no way to discover it — it just looked logged out.

  - **New runtime option `bootstrapProbe?: "auto" | "always" | "off"`** (`createAuthRuntime` and `createAuthSession`), default `"auto"`:
    - `"auto"` probes bearer mode when the non-httponly `stapel_auth_hint` cookie is present (a plain `document.cookie` check, SSR-safe) — this cookie is set by `stapel-auth ^0.7.6` alongside every httponly refresh cookie it mints, so a bearer host pays **zero** extra network calls on a cold load that never touched a cookie-minting flow (verified via a mock-fetch call-count assertion).
    - `"always"` probes bearer mode unconditionally, for backends that don't set the hint.
    - `"off"` reproduces the old silent bearer behavior, but now logs a one-time `console.warn` so this coverage gap can't recur invisibly.
    - Cookie mode (`cookieMode: true`) is unaffected — it already probed unconditionally and still does.
  - A successful bearer-mode probe adopts the discovered session through the exact same `setTokens()` path a normal refresh uses — no separate bearer-mode adoption code, no new persistence (bearer mode still never writes tokens to storage).
  - The refresh-only client built by `createAuthRuntime` now defaults its `credentials` to `"include"` **regardless of `cookieMode`** (previously bearer mode left it at the browser default, which silently drops cross-origin cookies) — this is what lets the probe's refresh call actually see the cookie jar. The main client's `credentials` default is unchanged (still `cookieMode`-gated). An explicit `credentials` option still overrides both clients identically.
  - A genuine network/transport failure during any refresh attempt (not a clean 401) now logs a `console.warn` before settling anonymous — previously indistinguishable from "there was never a session".
  - Fixed the `bootstrapProbe()`/`cookieMode` doc comments, which read as describing a cookie-mode-only mechanism and were the direct cause of a consumer removing their own workaround under the mistaken impression this was already a general fix.

  See the package README's new "The bootstrap probe & `bootstrapProbe`" section for the full contract and an example.

- 99c93fd: THE IDENTITY MODEL, end to end on the frontend (pairs with stapel-auth 0.8.0's promote-not-orphan backend fix): an account is REGISTERED iff it carries a verified identity anchor (email, phone, or a federated identity) — credentials (password/passkey/TOTP) never promote on their own.

  - **New registration surface**: `<AuthPanel variant="register"/>` (a new `variant` prop, distinct from the light/dark `mode` prop) renders only channels whose backend `methods[].can_register===true` (stapel-auth ≥0.7.0) — never passkey/qr/magic_link, which have no registration axis. The `password` channel renders a new `PasswordRegisterPanel` (email optional + password + confirm — a SET-password form calling the new `passwordRegister` API/`createPasswordRegisterFlow`/`<PasswordRegister>` headless component), not the login `PasswordPanel`. The guest-entry link is login-surface only.
  - **Per-method capability labels**: `channels.ts` gains `enabledRegistrationChannels()` and `methodCapabilityLabel(id, methods, isAnonymous)` — "For sign-in" / "For registration" / "Sign-in and registration", derived from the new `AuthMethodInfo.can_login`/`.can_register` fields. `PasswordChangePanel` now shows this caption for the `password` method, with a special case: an ANONYMOUS viewer sees "Sign in to your guest account from another device" instead of the generic label — password never means "registered" for them, only portable.
  - **`session.adopt()` on promotion**: `password/change/otp/verify/`'s response is now a union (`PasswordOtpChangeResponse` = `AuthResponse | StatusResponse`, narrowed by the new `isAuthResponse()`); `passwordChangeFlow.ts`'s `submitOtp` calls the new `onAuthenticated` dep only when the response is a real `AuthResponse` (i.e. the backend promoted an anonymous caller), so `session.adopt()` fires and flips anon→registered. `passwordRegisterFlow.ts`/`<PasswordRegister>` always adopt, since `register()` always returns a full `AuthResponse`.
  - New i18n keys (en + ru): `uiRegisterTitle`/`uiRegisterConfirmLabel`/`uiRegisterMismatch`/`uiRegisterSubmit`, `secMethodCapLogin`/`secMethodCapRegister`/`secMethodCapBoth`/`secMethodCapPortableAnon`.
  - Generated `api/generated/schema.ts` regenerated from stapel-auth's updated `docs/schema.json` (adds `AuthMethodInfo.can_login`/`.can_register`, the `sso` `AuthTypeEnum` member, `PasswordOtpChangeResponse`).

- fdaf339: Add this pair's nav-manifest entries (`src/nav/manifest.ts`, `auth.login` and `auth.security`) for the scripted-fullstack navigation contract, and a new composed `<SecuritySettings/>` default-skin component (`@stapel/auth-react/default`) that stacks the six existing standalone security widgets (`SessionsList`, `TotpManager`, `PasskeysManager`, `PasswordChangePanel`, `OAuthLinks`, `QrDeviceLinkPanel`) into one page — the component the `auth.security` nav entry points at. Each widget stays individually exported for hosts that want them separately. Two new i18n keys (`auth.nav.login`, `auth.nav.security`, en + ru).
- 303abb6: `SecuritySettings` was six widgets stacked in one `<Card>` with `<Divider>`s — no page title, no per-section structure, each widget's own heading a bare `Typography.Title` that vanished if a host ever mounted a widget outside that composed page (the exact failure mode a downstream consumer hit). Rebuilt as a real settings page:

  - Every `default/security/*` widget (`SessionsList`, `TotpManager`, `PasskeysManager`, `PasswordChangePanel`, `OAuthLinks`, `QrDeviceLinkPanel`) now self-wraps in its **own `<Card title=…>`** — the section heading moved into the Card title, so each widget reads as a distinct settings section even mounted bare, not just inside `SecuritySettings`.
  - **New `EmailChangePanel`/`PhoneChangePanel`** (default-skin, `default/security/`), both thin `channel`-parametrized wrappers around a new shared `AuthenticatorChangePanel` — built entirely on the EXISTING `<AuthenticatorChange>` headless flow (instant: request-old → verify-old → request-new → verify-new) and the existing `useDelayedChangeStatus`/`useCancelDelayedChange` hooks, no flow rebuilt. Shows the masked current email/phone, a primary "Change email/phone" action (instant, default), and a secondary "No access to your old email/phone?" path into the delayed (14-day) strategy via the new `useInitiateDelayedChange` mutation. A pending delayed change — on mount, or freshly started — short-circuits straight to a pending-status banner ("Changing to … in N days", with a cancel action) instead of the change form.
  - **New `AuditLogPanel`** (default-skin) — re-adds the security audit log UI dropped during the client port, over the existing `useAuditLog` query: an antd `List` with loading/empty/error states and "Load more" pagination.
  - `SecuritySettings` is now `Typography.Title level={2}` "Security" + a subtitle, then the widgets in grouped, titled sections: Contact details (email/phone change) → Password → Two-factor authentication (TOTP, passkeys) → Devices & sessions (sessions, QR device link) → Connected accounts (OAuth) → Security log (audit).
  - New i18n keys (en + ru) for all of the above; `EmailChangePanel`/`PhoneChangePanel`/`AuditLogPanel`/`AuthenticatorChangePanel` exported from `@stapel/auth-react/default`; `useInitiateDelayedChange` now exported from the main entry (it existed on the API client already — `changeDelayedInitiate` — just had no query hook wired to it).
  - `size-limit` budgets bumped (14 KB → 15 KB main entry, 8.5 KB → 9.5 KB `i18n/ru`) to fit the new keys; both stay well under their new ceilings.

  TOTP "change" (as opposed to enable/disable) stays out of scope — it needs a new backend endpoint, tracked separately.

## 0.5.2

### Patch Changes

- c20f56f: Bumps the `stapel-auth` contract pin (`contract-pins.json`) from v0.6.0 to v0.7.5 and regenerates `api/generated/schema.ts`, `i18n/generated/errors.*`, `manifest.json`, and `llms.txt` against it. This removes the orphaned `totp_step_up` operation/types/error (`TOTPStepUp`, `TOTPStepUpResponse`, `error.403.step_up_required`) that had drifted into the generated output from a locally-ahead checkout — the backend's v0.7.0 release scrubbed the legacy `X-Step-Up-Token` surface entirely (superseded by the unified `/verification/` step-up flow), and this regen catches auth-react's generated contract up to that removal. Also picks up v0.7.1-0.7.5's additive changes: QR `generate` now echoes back the accepted `redirect_url`/`allow_unauthenticated_scanner`, and capabilities/login-config gain `mock`/`email_mock`/`phone_mock` flags for mocked OTP delivery.
- c20f56f: Fixes a live-incident race (owner-diagnosed finisher, a host project): `AuthSession.logout()` used to await the server-side revoke call BEFORE any local teardown. In the window between the server honoring that revoke and this session getting back around to tearing itself down, a parallel authenticated request (e.g. a Navbar still holding a stale `useWorkspaces` query) would 401, retry its own refresh against the now-revoked token, fail, and race a `sessionLost('expired'/'revoked')` teardown in ahead of the explicit logout — rendering a "session expired" banner on a logout the user asked for themselves.

  Two changes, combined:

  - `@stapel/core`'s `SessionManager.logout()` now holds a `loggingOut` guard for its full duration (set synchronously before its first `await`). `sessionLost()` is a no-op while that guard is up — in addition to its existing idempotent no-op once already `"unauthenticated"` — and now reports which case applies via its return value (`Promise<boolean>`: `true` only if it actually performed a teardown).
  - `@stapel/auth-react`'s `AuthSession.logout()` now runs the local teardown (`sessionManager.logout()` + `onTeardown('logout')`) FIRST — instant, no network dependency — and treats the server revoke as best-effort afterward. `settleRefreshFailure` only calls `onTeardown(reason)` when `sessionLost()` reports it actually tore the session down, so a racing refresh failure during an in-flight logout never fires a contradictory `onTeardown('expired'|'revoked')`.

## 0.5.1

### Patch Changes

- 784cb9f: Removes four orphaned i18n keys (`secPasskeysAddTitle`/`secPasskeysNameLabel`/`secPasskeysNamePlaceholder`/`secPasskeysBeginCta`) left over from a passkey-registration modal that no longer exists in `<PasskeysManager/>` — dead keys with no reader, in both the `en` bundle (`i18n/keys.ts`) and the `ru` bundle (`i18n/ru.ts`).

## 0.5.0

### Minor Changes

- 6ef6c44: Owner UX audit of the default settings skins (2026-07-17) + a live P0 session
  incident, fixed together:

  **Session / cookie-mode canon (the P0 incident)**

  - **`cookieMode` now defaults to `true`** in both `createAuthSession` and
    `createAuthRuntime` (was `false`). Cookie mode is the right default for a
    web app; header/bearer is a native/mobile concern (no shared cookie jar) —
    opt in explicitly with `cookieMode: false`.
  - `createAuthRuntime`'s `credentials` default and the session's `cookieMode`
    used to each independently re-derive their own default from
    `options.cookieMode`, and disagreed — now resolved ONCE and shared, so
    `credentials: "include"` reliably rides cookie-mode requests.
  - `restore()` now runs a **cookie-mode bootstrap probe**: when nothing
    authenticated was found locally, it attempts the cookie-backed refresh
    directly (not through `sessionManager.refresh()`, whose failure path
    assumes an existing session is ending) — discovers a session set entirely
    outside this JS runtime (e.g. a QR `session_share` scan's plain-redirect
    cookies) instead of settling "expired" without ever trying.
  - `onAuthRefresh` now resolves `""` (not `null`) on a successful cookie-mode
    refresh — pairs with the `@stapel/core` client fix so a cookie-mode 401
    retry actually re-issues the request instead of throwing the original
    error (see that package's changeset).
  - **No more "your session expired" banner on a cold visit or after an
    explicit logout.** A refresh failure now settles two different ways
    depending on whether the session had ever left `"initializing"` BEFORE the
    attempt: genuinely established (`authenticated`/`anonymous`) → real
    teardown, `onTeardown`/`onSessionLost` fire (the host's banner policy).
    Still `"initializing"` (a cold visit, or the bootstrap probe finding
    nothing) → quiet `markUnauthenticated()`, no callback, no banner — there
    was nothing to lose. One function (`settleRefreshFailure`) now covers
    every path that can call `doRefresh` (the bootstrap probe AND a live 401
    retry), so the wrong banner has nowhere left to sneak back in from.

  **Settings-tab UX audit**

  - `QrDeviceLinkPanel` ("sign in on another device") now opens its journey in
    a `Modal` (desktop) / bottom `Drawer` (phone) instead of revealing inline
    below the trigger row — matches every other security dialog
    (`TotpManager`/`PasskeysManager`).
  - The QR flow gained `pollNow()` + a `visibilitychange` listener: a
    backgrounded tab (the exact moment a user turns to their phone to scan)
    throttles `setTimeout`-driven polling; the instant the tab is foregrounded
    again, status is re-checked immediately. An explicit "that code
    expired — getting you a new one…" caption now shows during an
    auto-regenerate (client-frontend reference semantics), instead of
    silently swapping the old code for an unexplained spinner.
  - `PasswordChangePanel` gained a "confirm new password" field (both the
    old-password and OTP-verified tabs) with cross-field match validation.
  - `SessionsList`/`PasskeysManager`/`OAuthLinks`'s empty states use a
    consistent, plain shield-outline glyph (`emptyIcon` prop to override)
    instead of antd's default cartoon "no data" illustration — out of place
    next to the `icon_svg` auth-contract's plain line-art aesthetic.
  - Two developer-facing i18n strings fixed to read as user copy: OAuth
    link/unlink-unavailable hints no longer mention `getAccessToken` or
    "this backend has no unlink endpoint".
  - **Passkey = direct trigger, never a modal** (owner UX audit): clicking
    "Add a passkey" in `PasskeysManager` now begins the WebAuthn ceremony
    immediately — no name-entry dialog, no `Modal` wrapper (the browser's own
    prompt IS the UI, matching the sign-in `PasskeyPanel`'s existing
    behavior). A device name is inferred from the user agent.
  - **QR codes are now actually scannable.** `QrDeviceLinkPanel` and the
    sign-in `QrPanel` render at 240px (was 200px) with explicit black-on-white
    - a white quiet-zone padding, instead of antd's transparent default (which
      renders unscannable low-contrast over anything but a plain white page —
      the same bug already fixed once for the in-room QR modal in a client
      host app). A new live scan-decodability test
      (`test/qrScannability.test.ts`) renders the same value/contrast/size with
      a spec-compliant encoder and decodes it with a real QR reader (`jsqr`),
      including a negative case proving low contrast fails to decode — not just
      "the props look right".
  - **No more duplicate tab-label text** ("Email" tab + "Email" field label
    reading as "Email Email"): a main-tab channel with its own field label
    matching the tab (`OtpPanel`'s email/phone) now suppresses that label —
    the placeholder still carries the affordance. A lone main channel (no
    tab strip in view) keeps its label; only the overflow/bottom dialog and
    the multi-tab case differ.
  - **Anonymous ("continue as guest") entry added to `AuthPanel`**: when the
    backend's `capabilities.registration.anonymous` is `true`, a fixed
    "Continue as guest" link now appears under the sign-in form
    (client-frontend placement parity) — previously there was no way to
    reach the existing headless `AnonymousSession` flow from the default
    skin at all. Deliberately NOT modeled as a `methods[]`-tracked channel
    (no placement/order/interaction) — a fixed skin element is enough for
    what every real deployment treats as a single, unconditional entry point.

## 0.4.0

### Minor Changes

- 6ecee8b: Adds `<QrDeviceLinkPanel/>` (`@stapel/auth-react/default`) — a default-skin `session_share` QR device-handoff panel: a logged-in device generates a QR immediately on trigger (no extra "generate" click), shows a live TTL countdown, silently auto-refreshes on a backend-reported `expired`, and surfaces `fulfilled`/`rejected`/error status with retry. Built entirely on the pair's existing `QrLogin` headless flow (`qrGenerate`/`qrStatus`/`qrReject`) — no new backend surface. `allowUnauthenticatedScanner` defaults to `true` (stapel-auth 403s an unauthenticated `session_share` scan unless this is set, since the whole point of this component is an unauthenticated phone scanning to sign in). Generic by design, not settings-bound: title/subtitle/`redirectUrl` are props so a host can place it on e.g. a live call/meeting page (its primary intended use — "continue this on your phone") as well as a security-settings "add a device" card, where it ships alongside `SessionsList`/`TotpManager`/`PasskeysManager`/`OAuthLinks`.

  The underlying `createQrLoginFlow`/`QrLogin` headless layer gains a `cancel()` action alongside the existing `dispose()`: `dispose()` keeps its current client-only stop behavior (no server call — existing callers like the sign-in `QrPanel` are unaffected), while `cancel()` best-effort calls the existing `/qr/{key}/reject/` endpoint before disposing, so a user-initiated cancel actually invalidates the pending key server-side instead of just going quiet locally.

  `i18n/ru` size-limit budget raised 8kB→8.5kB for the new copy.

## 0.3.0

### Minor Changes

- 569d7b2: Contract pin bumped to stapel-auth 0.6.0: `capabilities()` is now a fully generated response (`AuthCapabilities`) instead of hand-transcribed — it gains `methods` (per-method `placement`/`order`/`interaction`/`icon_svg`) and `otp` (server-authoritative `email_code_length`/`phone_code_length`/`totp_code_length`/`ttl_seconds`/`resend_cooldown_seconds`). The `/oauth/links/` list/link/unlink trio also ships in this contract.

  Default-skin tuning (owner directive): alt sign-in methods picked from the bottom icon row or the "More ways to sign in" overflow menu now open in a dialog (Modal on tablet/desktop, a bottom Drawer "sheet" on phone via `@stapel/core`'s `useBreakpoint`) — fixing a bug where an overflow pick set `active` to a channel absent from the tab strip's own `items`, so nothing rendered. Main tabs are capped at 3 and never grow from an overflow/bottom pick. SSO and OAuth are never a tab (SSO gets a real domain-lookup dialog; OAuth renders as direct per-provider redirect buttons). Channel `placement`/`interaction`/`icon_svg` come from the backend's `capabilities().methods` via `computeZones`/`resolveInteraction`/`methodIconSvg`; a channel `methods[]` is silent on falls back to a per-channel default (email/phone → main, password/magic_link → overflow, sso/oauth/qr/passkey → bottom — stapel-auth's own defaults). "Magic link" is renamed "Email link" (ru: "Ссылка на почту").

  BREAKING (alpha-canon, owner directive): the old backend compatibility mode is removed. `computeZones` no longer falls back to a fixed placement table when the backend omits `methods[]` entirely — there is no supported pre-0.6.0 backend to fall back for (every real deployment is kept upgraded to the latest stapel-auth). A missing/empty `methods[]` on a non-empty channel list now throws loudly (`"backend older than stapel-auth 0.6.0 is not supported"`) instead of silently reproducing a layout the backend never asked for. The email/phone OTP step now auto-submits once every `Input.OTP` cell is filled (no "Confirm" button) — digit count from `capabilities().otp` (fallback 6) — and clears + refocuses on a wrong code; the same server-authoritative length now backs `TotpManager`'s and `PasswordChangePanel`'s OTP inputs too.

  Ships the pair's first security-settings default-skin components (`@stapel/auth-react/default`): `SessionsList`, `TotpManager`, `PasskeysManager`, `PasswordChangePanel`, `OAuthLinks`. `OAuthLinks` (`useOAuthLinks`/`useLinkOAuth`/`useUnlinkOAuth`) is real end to end for read + unlink; its "Connect" action and `PasskeysManager`'s "Add" both take a thin host binding (`getAccessToken`/`webauthnCreate`) for the browser-side ceremony this pair cannot perform itself, same boundary as the existing WebAuthn TODO.

  Adds `usePhoneCountryDefault` (in `model/`, not `headless/` — it's a plain hook) — an opt-in (default OFF) IP→country phone-prefix hook; not wired into `AuthPanel` automatically.

  `size-limit` budgets raised (12kB→13.5kB main, 7kB→8kB ru locale) for the new UI copy.

## 0.2.3

### Patch Changes

- ae57230: v1 canon sweep §60 (api-versioning.md §2, §6): regenerated schema.ts /
  flows / manifest / llms.txt against the backends' `/…/api/v1/` contracts;
  gen scripts and manifest tag prefixes repointed to `/api/v1/`; documented
  `baseUrl` examples and the auth QR same-origin guard now use
  `/<mod>/api/v1/`. Public TS types unchanged — only the fetch base / path
  literals carry the new version segment. Mount your runtimes at
  `/<mod>/api/v1/`.

## 0.2.2

### Patch Changes

- b7646cb: Document the already-optional `antd` / `@stapel/tokens-antd` peer dependencies
  in the README: the headless core (flows, `AuthProvider`, `createAuthRuntime`)
  has zero UI dependency and works under any renderer on React `>=19` (MUI,
  Chakra, plain HTML); only `@stapel/auth-react/default` (the §54 AntD skin)
  needs `antd`/`@stapel/tokens-antd`, and `npm install` won't require or warn
  about them otherwise.

  Verified by fact-check (frontend-core-architecture-v2 §54 audit): `antd` and
  `@stapel/tokens-antd` imports are confined to `src/default/*`; the main entry
  never imports from `./default`. No React-19-only APIs (`use()`,
  `useOptimistic`, `useFormStatus`, `useActionState`) are used anywhere in the
  package — the `react: ">=19"` floor is a deliberate policy choice, not an API
  constraint, so it is left unchanged. Confirmed with a `pnpm pack`'d tarball
  smoke test: a minimal Vite + React 19 app with `@stapel/core` +
  `@stapel/auth-react` installed and NO `antd` in `node_modules` builds and
  initializes `createAuthRuntime()` cleanly.

## 0.2.1

### Patch Changes

- 1ef690c: Re-publish `@stapel/auth-react` on the pre-1.0 `0.2.x` line (the npm-published
  `1.0.0` was published in error and is deprecated — see its deprecation
  notice). This release carries the actual HEAD API, which had drifted from
  what was live on npm:

  - `onSessionLost` — `createAuthRuntime({ onSessionLost })` /
    `createAuthSession({ onSessionLost })`, the host's involuntary-session-loss
    policy (login redirect vs anonymous auto-login), fired only for
    `revoked`/`expired`, never for explicit `logout()`.
  - `authI18nBundleEn` — the English error/UI i18n bundle export, alongside the
    existing `/i18n/ru` subpath.
  - The `@stapel/auth-react/default` themed `<AuthPanel/>` skin (§54).

  Also fixes `peerDependencies["@stapel/core"]`, which on the published `1.0.0`
  was pinned to `^0.2.0` against the actual current `@stapel/core` `0.4.x` —
  consumers had to override peer resolution to install cleanly. HEAD's range
  (`>=0.3.0 <1.0.0`) already covers `0.4.x`.

## 1.0.0

### Minor Changes

- 48188d9: Add the **§54 pilot default skin** behind a new `@stapel/auth-react/default`
  subpath: `<AuthPanel/>` — the pair's existing headless layer (flows +
  `useCapabilities`) rendered with an Ant Design skin whose theme comes
  AUTOMATICALLY from the user's `@stapel/tokens` via `@stapel/tokens-antd`. Import
  it and you have a working, themed sign-in screen; zero hand-written UI.

  - Follows domain-guidelines-auth: four zones A-D in fixed order, channels
    discovered from the backend and sorted by the ratified priority, cut into ≤3
    primary tabs + ≤2 secondary buttons + a "More" overflow, exactly one primary
    button, inline errors at the source (`t(code, params)`), OTP via `Input.OTP`
    with a per-flow resend cooldown, inline TOTP step-up, and an inline QR panel
    (never a modal).
  - Separate entry point so apps that build their own visuals never pull `antd`
    into their bundle — the main `index.js` stays antd-free (size-gate holds at
    11.25 kB < 12 kB). `antd` and `@stapel/tokens-antd` are OPTIONAL peer
    dependencies; only `/default` needs them.
  - Pure channel-discovery/zone-splitting helpers (`enabledChannels`,
    `splitZones`, `DEFAULT_CHANNEL_PRIORITY`) are exported and unit-tested; a
    render test proves `<AuthPanel/>` mounts a themed screen and that
    `toAntdThemeConfig` flips antd's runtime token to the tokens' light/dark
    container colour. Adds the `auth.ui.*` UI keys (en + ru).

- 9ed6a4b: `createAuthSession` now builds on `@stapel/core`'s `createSessionManager`
  (frontend-core-architecture-v2 §43): auth keeps owning the tokens and the
  refresh HTTP call; the core SessionManager owns the lifecycle — single-flight
  refresh, status, events, the logout-hook registry, and the per-session
  encryption key.

  - New: `AuthSession.getSessionManager()` — other modules register logout
    hooks / read three-state status (guest sessions map from
    `user.is_anonymous` → `"anonymous"`) without depending on auth-react.
  - New: `createAuthRuntime({ onSessionLost })` / `createAuthSession({
onSessionLost })` — the host's involuntary-loss policy (login redirect vs
    anonymous auto-login, resolved from the host's discovery config). Fires
    only for `revoked`/`expired`, never for explicit `logout()`; `onTeardown`
    keeps firing for all three.
  - New: `createAuthSession({ refreshApi })` — the token-refresh call now rides
    a dedicated client WITHOUT the `onAuthRefresh` seam (wired automatically by
    `createAuthRuntime`), replacing the old in-module recursion flag.
  - `logout()` now fans out through the core logout-hook registry; auth-react's
    own state/persisted-storage cleanup is registered as a hook like everyone
    else's, and hooks also run on involuntary session loss.
  - Removed duplicate state: single-flight/dedup bookkeeping now lives only in
    core. Public API and existing behavior (teardown reasons, cookie mode,
    persistence shape) are unchanged.

### Patch Changes

- 2fa025a: §17 arch-contract-pipeline Wave 2 + Wave 3 — the five original pairs are now
  self-contained per-module contracts, aligned to their backend minor.

  **Wave 2 (contract isolation).** Each pair generates its typed surface from its
  backend module's OWN committed `docs/{schema,flows}.json` (byte-identical to the
  former monolith slice) instead of the unified monolith aggregate:

  - `gen:api` emits a package-LOCAL `src/api/generated/schema.ts` per pair (via the
    `API_SCHEMA`/`API_OUT` knobs — the calendar/recordings §17-native shape);
    `api/types.ts` aliases `components` from `./generated/schema.js`, no longer from
    `@stapel/core`. `@stapel/core` stays a RUNTIME peer (client / react-query),
    not the type source.
  - `gen:flows` reads `../stapel-<mod>/docs/flows.json`; `gen:manifest` reads the
    per-module `docs/schema.json`. Public types are unchanged — the repoint is a
    zero-diff source-swap (byte-identity proven), so no consumer breaks.

  **Wave 3 (version scheme B).** Each pair's minor now tracks its backend minor:
  `auth-react → 0.5.0` (stapel-auth 0.5.x), `notifications-react → 0.3.0`,
  `profiles-react → 0.3.0`, `billing-react → 0.4.0`, `workspaces-react → 0.3.0`.
  `manifest.backend.contract` records the one-minor compatibility window
  (`>=0.5 <0.6` etc.), auto-derived from the backend `pyproject.toml`.

- c3482e7: README wave (slim wave §21/S4): every pair now documents its setup — a new
  Install + "Wire the app once" section built on core's `<StapelProvider>`
  (previously only auth-react's README showed any wiring, as a 5-level provider
  nest). auth-react's wiring example moves to the one-provider shape with the
  `queryRuntime`/`i18n` escape hatches spelled out.
- Updated dependencies [48188d9]
  - @stapel/tokens-antd@0.2.0

## 0.2.0

Version reset: this release was previously tagged `1.0.0`/`1.1.0` in error. The
ecosystem is pre-1.0 (semver convention here: minor = breaking) and every other
pair sits at 0.x; auth-react's 1.x came from an unadjusted `npm init` default on
the hand-built etalon, before the scaffold (which correctly emits `0.0.0`)
existed. The erroneous pre-contract `1.0.0` was unpublished from npm (<72h
window) and never had a real release under that number. The entries below are
the unified, renumbered history of both former sections — no changes were
added, removed, or altered.

### Minor Changes

- 9289a17: Russian locale as an opt-in `@stapel/auth-react/i18n/ru` subpath (i18n-shipping
  wave 1 — the reference pattern for every pair).

  - `errors.ru.gen.ts` — generated per-locale error bundle: `gen-errors.mjs` now
    reads the backend's locale catalogs (`translations/errors.<lang>.json` beside
    the canonical `docs/errors.json`; auto-discovered, or pinned via
    `ERRORS_LOCALES` / `ERRORS_CATALOG_DIR`). The generator fails on a missing
    registry code or a broken `{param}` slot, and `pnpm gen:errors:check` remains
    the drift gate. Existing en outputs are byte-identical.
  - `@stapel/auth-react/i18n/ru` — `authI18nBundleRu` (generated backend ru +
    hand-written ru UI copy) and `registerAuthI18nRu(engine)`, which registers
    the en floor UNDER the ru texts so a missing key degrades to English, never
    to a raw key. Host bundles registered after the pair's win (merge-priority
    convention, now documented on `registerAuthI18n`).
  - Tree-shake purity is gated twice: the main-entry size-limit budget is
    unchanged (10.63 kB — the ru locale is not in its graph; the ru subpath is
    its own 5.62 kB chunk, budget 7 kB) and `test/i18nRu.test.ts` walks the
    compiled `dist/index.js` module graph asserting the ru modules never appear.

- 4a024a8: Self-describing SDK surface + generated backend-error map (frontend-core
  -architecture §2.4, §2.5, §4c) — closes failure mode F8 (an agent no longer
  guesses the package's surface from training priors).

  - **`manifest.json` + `llms.txt`** (new `./manifest` and `./llms.txt` exports,
    in the tarball, drift-gated). Generated by `scripts/gen-manifest.mjs` from the
    same codegen artifacts as the code — the operation catalog (schema.json), the
    documented flows (flows.json), the error map, the i18n keys, and the package
    exports. `manifest.json` is the machine-readable catalog; `llms.txt` is a
    ≤4k-token prose surface slice a harness drops into a coder's context instead
    of reading 11.8k lines of `schema.ts`.
  - **Generated error map** `errors.map` surface (`AUTH_ERRORS`,
    `AUTH_ERROR_CODES`, `authErrorBundleEn`, `explainAuthError`, `Remediation`).
    `scripts/gen-errors.mjs` reads the stapel-auth + stapel-core verification error
    registries and emits `code → { status, params, remediation, en }`. The English
    fallback bundle is spread into `authI18nBundleEn`, so **every** backend
    `error.*` key now has an en fallback — the 43 uncovered keys the pair review
    flagged (qr\_\*, oauth_failed, email_taken, refresh_invalid, …) no longer render
    as raw keys. A `gen:errors:check` drift gate + an `errorsBundle` test keep new
    backend keys from slipping through silently. `remediation` is a provisional
    heuristic until the backend declares it (task `error-remediation`).
  - **`scripts/gen-flows.mjs` parametrized by module** (`FLOW_MODULE`/`FLOW_OUT`/
    `FLOW_REGISTRY`/`FLOW_TYPE_PREFIX`) and now filters `flows.json` to the
    module's own flows, so a second module annotating `@flow_step` can't leak its
    flows into this pair's registry (and redden its drift gate on a foreign
    change). Auth output is unchanged bar a JSDoc reflow.

  Size budget raised 10→12 KB for the added en fallback bundle (matches the
  `@stapel/core` budget).

- 4a024a8: Flow-machine primitive moved into `@stapel/core` (frontend-core-architecture §4b).

  `createFlowMachine`, `useFlow`, and the `FlowError` helpers (`toFlowError`,
  `isErrorCode`) now live in `@stapel/core` — the single reviewed implementation
  every `@stapel/<module>-react` pair builds on, instead of each pair copying the
  primitive and forking its staleness/re-entrancy fixes. The primitive's tests
  travel with it. `@stapel/core.toFlowError(error, fallbackCode?)` takes an
  optional module-scoped fallback (default `stapel.error.unknown`).

  `@stapel/auth-react` now imports the primitive from core and **re-exports** it
  (`createFlowMachine`, `useFlow`, `FlowMachine`, `FlowError`, …) for one minor so
  existing imports keep resolving; its `toFlowError` wrapper pins the
  `auth.error.unknown` fallback. No behavior change — the machine implementation
  is byte-for-byte the reviewed one.

- 43e9624: `gen:errors` now consumes the backend's canonical `errors.json` artifact
  instead of parsing Python sources (frontend-core-architecture §2.5; backend
  task `error-remediation`).

  **Driver migration.** `scripts/gen-errors.mjs` reads
  `stapel-auth/docs/errors.json` — a byte-stable, code-sorted array of
  `{ code, status, params, remediation, en }` emitted by the backend alongside
  `schema.json`/`flows.json` (path override: `AUTH_ERRORS_JSON`). The three
  sibling-checkout Python parse (auth `errors.py` + stapel-core verification
  `grants.py`/`errors.py`) is gone, along with the ported remediation/en
  heuristics: the backend now declares remediation on the registry, so the
  `PROVISIONAL` note is dropped and the map is consumed verbatim. The driver
  validates every `remediation` against the finite vocabulary.

  **Superset surface.** The catalog grows from 75 to **114 keys** — the backend
  set adds the captcha, network, common, and field families. Every new key ships
  its en fallback, so `authErrorBundleEn` stays total by construction and the
  `errorsBundle` coverage test is green. `manifest.errors` and the generated
  `AUTH_ERRORS`/`AUTH_ERROR_CODES` reflect the full set.

  **llms.txt** trims the Errors section to a digest (remediation histogram +
  param-bearing keys) pointing at `manifest.json §errors` for the full catalog,
  keeping the pair's slice within its §2.4 token budget.

  CI drops the stapel-core verification-registry checkout (it existed only for the
  old parse); only the stapel-auth artifact checkout remains.

- a6c34e2: Design-system showcase (frontend-guardrails §4, task G7): `defineDemo` + a
  generated viewer + the headless-coverage completeness gate.

  **New package `@stapel/showcase`** — the demo SOURCE format. `defineDemo({ id,
title, description, component, covers?, flow?, tokens?, decorator?, variants })`
  is a literal, statically-extractable registration (mirrors `defineEvent`), plus
  `renderDemoVariant`/`variantIds` for stories and smoke tests. Viewer-agnostic:
  one `defineDemo` feeds four projections that can't drift from the component.

  **Hybrid viewer** (user-approved deviation from the spec's self-rolled Vite
  shell): the format stays ours; the VIEWER is a commodity. `gen:demos` projects
  each demo into CSF, and a thin private **Ladle** app (`@stapel/showcase-viewer`,
  Vite) renders them — chosen over Storybook for a clean, light pnpm-monorepo fit.
  `pnpm showcase` serves the whole workspace; the theme toggle drives
  `data-theme`, so demos re-theme through the G1 tokens with no JS in the token
  layer. The viewer is introspection-only — not published, not in any prod bundle
  (§5).

  **`gen:demos` driver + drift gate + completeness gate.** From
  `demo/**/*.demo.tsx` it emits `demo/generated/demos.json` + CSF stories
  (byte-stable, `pnpm gen:demos:check`), and enforces §4.2: every headless
  component a pair exports must be covered by ≥1 demo, else CI is red. Demos embed
  into `manifest.demos` + `llms.txt` (canonical compiled/linted/rendered examples)
  via `gen:manifest`.

  **`@stapel/eslint-plugin`**: new rule `demo-literal-meta` (recommended preset) —
  keeps `defineDemo` meta literal so extraction stays possible, the analogue of
  `event-literal-meta`.

  **`@stapel/auth-react`**: 13 demos covering all 14 headless exports (OTP,
  passkey login/registration, QR are the rich pilots; the rest mount + show their
  bag state). Demos are first-class code — token-styled (`cssVar`), i18n labels,
  flow-instrumented clicks (`data-analytics="flow"`), typechecked, linted with the
  product ruleset, and smoke-rendered. The pair's completeness gate is green.

  **`@stapel/tokens`**: a `Token palette` auto-demo that enumerates the generated
  token surface (L1 ramps, L2 core live var-refs, L3 component, scales) — always
  reflects the catalog, never a hardcoded list.

- 809b706: New package: headless React auth flow pair for stapel-auth (frontend-standard
  §2), built on `@stapel/core`. First instance of the framework's
  `createFlowMachine` pattern (typed steps, human-wait vs async `run`,
  auto-instrumented `flow.<id>.<step>` analytics).

  Full journeys: Email/Phone OTP, password login (with TOTP challenge branch),
  password change/reset, the step-up **verification factor flow** wired into
  core's verification-403 interception (the flagship cross-module seam), TOTP
  setup, OAuth token exchange, sessions, token refresh with rotation + teardown,
  QR login polling, magic-link request, anonymous, instant authenticator change,
  and SSO discovery. Passkeys + the passkey verification factor are flow-complete
  with a thin injectable WebAuthn binding (see MODULE.md).

  Ships typed API client (CSRF on mutations), open-redirect guards (§19.2),
  namespaced TanStack Query hooks/mutations, `createAuthRuntime` (session token
  seam + verification controller wired into the client), render-prop headless
  components, and an i18n key bundle.

### Patch Changes

- dc2a02c: Etalon re-review fixes (post G1–G8 pair review):

  - **`manifest.backend.contract`** — the manifest now states the backend semver
    range the surface was generated against (`>=0.5 <0.6`, derived from the
    stapel-auth pyproject at gen time; `MANIFEST_BACKEND_PYPROJECT` override).
    Drift becomes addressable per frontend-core-architecture §2.4/§3.4.2: a
    backend minor bump reddens the manifest drift gate exactly like a schema
    change. llms.txt header carries the same range.
  - **Demo harness: unit-correct spacing shorthands.** Size tokens are unitless
    numbers; React auto-appends `px` only to single numeric style values, so the
    two-value `padding` shorthands built by interpolation produced invalid CSS
    ("8 16") that browsers silently dropped. The canonical demos now spell the
    unit (`` `${spacing["2"]}px ${spacing["4"]}px` ``) — demos are the snippets
    agents copy, so the broken pattern must not replicate.
  - **Explicit `@stapel/core` peer range** (`>=0.3.0 <1.0.0`, floor = the release
    that ships the flow primitive the pair re-exports) instead of `workspace:^`.
    With a caret peer on a 0.x core, every core minor left the range and
    Changesets force-MAJORED the pair (the unpublished pair was heading for a
    2.0.0 first release). The wide floor+ceiling states real compatibility; the
    new `onlyUpdatePeerDependentsWhenOutOfRange` policy in the changeset config
    keeps in-range core bumps from cascading. Local dev linking is unchanged
    (devDependency stays `workspace:^`).

- c5886da: Frontier adversarial-review residuals (verification passkey auto-drive + cookie-mode session):

  - **Passkey auto-drive success path (stale credential).** The identity guard that
    keeps a late-rejecting native prompt from resurrecting a dead challenge now
    also guards the SUCCESS path: a native prompt resolving after the challenge
    moved on (cancel + a NEW challenge reaching `awaitingPasskey`) no longer
    submits the stale credential against the newer challenge's `session_key`.
  - **Cookie mode stops persisting JWTs.** `createAuthSession({ cookieMode: true })`
    no longer mirrors the token pair into JS-readable storage (IndexedDB/
    localStorage) — doing so reopened exactly the XSS-theft hole HTTP-only
    cookies exist to close. Only the user snapshot is persisted (optimistic user
    cache); `restore()` now treats a stored user as an authenticated session in
    cookie mode, and a dead cookie pair tears down via the refresh seam on the
    first request.

- 864ae02: **Manifest `hooks` section** (frontend-core-architecture §2.4 — the manifest
  promised a query-hook catalog; now it ships one). `gen:manifest` statically
  projects the model layer's exported `use*` hooks into `manifest.hooks`: each
  entry carries its `kind` (`query`/`mutation`), the operation(s) it calls
  (`api.*`/`session.*`), and — resolved against the key factory — the literal
  `queryKey` for queries (e.g. `useCapabilities → ["auth","capabilities"]`) or the
  key arrays a mutation `invalidates`. So an agent finds "the hook to read this
  resource" and "what a write refreshes" without reading the source, and review
  can confirm the SDK's hooks were used, not a hand-rolled `useQuery`. llms.txt
  gains a compact hooks list (still within the ≤4000-token budget, ~3510). Extraction
  knobs mirror the existing `MANIFEST_*` family (`MANIFEST_MODEL_DIR`,
  `MANIFEST_QUERYKEYS_FILE`); a pair without a model dir degrades to an empty
  section. Drift-gated like every other manifest section (`pnpm gen:manifest:check`).
- 6c33abc: Adversarial-review fixes (pre-release):

  - **createFlowMachine staleness guard (R1).** `run` now captures a per-run epoch
    after parking in `pending` and only applies its terminal transition (and its
    resolve/reject side effects) if no newer `to` happened meanwhile. A stale
    result from a double-submit, cancel, navigate, or expiry can no longer clobber
    the newer state. The guard lives in the primitive so every future pair
    inherits it.
  - **createFlowMachine re-entrancy (R2, frontier pass).** The staleness epoch is
    now captured atomically with the pending transition, BEFORE listeners are
    notified. Previously a subscriber that re-entrantly called `to()` from the
    pending notification advanced the generation before the run captured it, so
    the guard read the listener's epoch and the late result clobbered the
    re-entrant transition.
  - **createFlowMachine mapper fault isolation (frontier pass).** A throwing
    `resolve` mapper is no longer mistaken for a task failure (which
    double-emitted `completed`+`failed` and applied a reject state built from the
    mapper's own exception) — the task's settlement is folded into data first;
    mapper/listener throws propagate loudly out of `run`.
  - **Passkey prompt vs cancel/expiry (frontier pass).** A native WebAuthn prompt
    rejecting AFTER the challenge was cancelled or expired no longer resurrects
    the dead challenge UI as `factorError`.
  - **Expiry timer int32 overflow (frontier pass).** A far-future `expires_at`
    (> ~24.8 days) no longer expires the challenge instantly (setTimeout folds
    overflowed delays to ~1ms); bounded timers are chained instead.
  - **Cookie mode (frontier pass).** `createAuthRuntime({ cookieMode: true })`
    now defaults the client to `credentials: "include"` (overridable via the new
    `credentials` option) so HTTP-only JWT cookies actually ride cross-origin
    requests — including refresh and verification retries.
  - **Verification controller lifecycle (A2).** The controller now self-releases
    the awaited core request on the envelope's `expires_at`: an abandoned modal
    resolves `{ retry: false }` instead of hanging the original request forever
    and wedging all future challenges. A factor whose `initiate` fails
    recoverably (e.g. a 423-locked factor) returns to the picker so a different
    factor stays choosable; only a 404 (challenge gone) ends the whole challenge.

  Still NOT released — awaits final review sign-off.

- 2785f83: Harden the shared codegen drivers so a pair with **no** annotated flows
  scaffolds and builds (arch-npm-pairs prep) — auth output stays equivalent.

  - **`scripts/gen-flows.mjs`** — the emitted `flowEndpoints` now guards the
    empty-registry case. For a module the backend has not yet annotated with
    `@flow_step`, `<Module>FlowId` is `never` and `<MODULE>_FLOWS` is `{}`, so the
    old `REGISTRY[id].steps.flatMap(...)` body did not type-check and reddened a
    fresh pair's build. The body now widens to an optional spec
    (`REGISTRY[id] as {…} | undefined`) and returns `[]` when absent — valid for a
    zero-flow scaffold and unchanged in behavior once the registry fills in. Auth's
    `flows.gen.ts` is regenerated; only this function body changes (equivalent).
  - **`scripts/gen-manifest.mjs`** — the `llms.txt` prose and the i18n-key scan are
    no longer hardcoded to auth. The narrative's entry-point names
    (`<XProvider>`, `explainXError`, `xQueryKeys`, `registerXI18n`), the flow
    snippet, and the `x.` i18n namespace now derive from the react module slug and
    are each overridable via `MANIFEST_*` knobs (phase-1 style). The Machines
    section and the flow snippet are emitted only when the pair has flow
    factories. Auth defaults reproduce its surface: `manifest.json` is byte-identical
    and `llms.txt` differs only in the illustrative snippet (a real auth flow,
    generic comment).

- 0db568b: Typed analytics — `defineEvent` / `tracked` over the facade (frontend-guardrails §3, G3):

  - **`defineEvent` + `prop`** (`@stapel/core`). A typed event is a literal object:
    a namespaced `name`, a one-line `description`, and a `props` schema where every
    prop carries its OWN docstring (`prop.string`/`number`/`boolean`/`oneOf`). The
    facade's `track` gains a typed overload — `track(event, props)` checks props
    against the schema (required props enforced, unknown props rejected, `oneOf`
    narrowed to its literal union), while `track(name, props?)` stays for library
    auto-instrumentation. A tsc consumer fixture (`@ts-expect-error` proofs) locks
    the enforcement in.
  - **`tracked()` / `useTracked()`** (`@stapel/core`). `tracked(event, props, handler)`
    wraps a clickable so the click both emits the typed event and runs the original
    handler; `useTracked()` binds it to the facade from context (SSR-safe — no
    mutable module singleton). `trackedSubmit` is the `onSubmit` twin.
  - **Double-count exclusion by construction.** A click that STEPS a flow machine is
    already instrumented (`flow.<id>.<step>`), so it must be marked
    `data-analytics="flow"` and NOT wrapped in `tracked()`. G4 forbids the double
    wrap statically; the facade backs it in dev — while a `tracked()` handler runs,
    a `flow.*` emission on the same instance is flagged with a teaching warning (a
    flow transition fires `started` synchronously, before the first await, so a sync
    scope catches it).
  - **Runtime-configurable flow instrumentation.** `createFlowMachine({ instrument })`
    can silence a machine's auto-funnel while keeping the facade for hand-rolled
    events (default stays on when `analytics` is present).
  - **`events.json` (generated, drift-gated).** New `gen:events` driver projects a
    pair's event registry — `defined` (defineEvent call sites, AST-extracted) +
    `flows` (auto-instrumented funnels from flows.json) — into
    `src/analytics/generated/events.json`, the single source the analytics lint (G4)
    and report (G5) read. `gen:manifest` embeds it into `manifest.json` (`events`)
    and `llms.txt`. auth-react ships its funnel registry and a typed-events
    demonstration (no full annotation of the pair).

- Updated dependencies [5dfa61e]
  - @stapel/core@0.2.0

## 0.1.0 (unreleased)

Initial headless auth flow pair for stapel-auth (frontend-standard §2), built on
`@stapel/core`. First instance of the framework's `createFlowMachine` pattern.

- **flows/** — `createFlowMachine` primitive (typed steps, human-wait vs async
  `run`, auto-instrumented `flow.<id>.<step>` analytics) + machines for OTP,
  password login (with TOTP branch), password change/reset, step-up
  verification, TOTP setup, OAuth, QR login, magic link, anonymous,
  authenticator change, SSO, and passkeys.
- **api/** — typed client over `StapelClient` for the auth-sa.md endpoints
  (CSRF header on mutations), browser-redirect URL builders, and the §19.2
  open-redirect guards.
- **model/** — `createAuthRuntime` (wires the session token seam and the
  verification-403 controller into the client), `AuthSession` (refresh rotation
  - teardown + persistence), namespaced TanStack Query hooks and mutations.
- **headless/** — render-prop components incl. the flagship
  `<VerificationChallenge>` factor UI, plus `<AuthProvider>`.
- **i18n/** — auth-react key bundle registered into core's engine.

Passkeys and the passkey verification factor are flow-complete; the WebAuthn
browser binding is a thin injectable seam (see MODULE.md).

**NOT released** — awaits independent adversarial review.
