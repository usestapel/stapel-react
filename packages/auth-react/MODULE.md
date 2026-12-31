# @stapel/auth-react — MODULE.md

Headless auth flow pair for stapel-auth (frontend-standard §2/§5). First
instance of the framework's **flow-machine** pattern; later `-react` pairs copy
it. Layers: `api/` (typed client over `@stapel/core`) → `model/` (runtime,
session, query hooks) → `flows/` (state machines) → `headless/` (render props)
→ `i18n/` (key bundle).

## Documentation source: the generated SA-doc (do not duplicate prose)

Per docs/flow-system.md §5, the flow source of truth is `flows.json`
(`generate_flow_docs`). It fans out to five projections; this pair consumes two
of them — the **SA-doc** (people) and the **flow machines** (code) — plus the
typed client from the OpenAPI projection. The prose for each documented flow
lives in the **generated SA-doc**, not here:

- Index: [`stapel-auth/docs/flows/en/README.md`](../../../stapel-auth/docs/flows/en/README.md)
  · [RU](../../../stapel-auth/docs/flows/ru/README.md)
- [`auth.password_login`](../../../stapel-auth/docs/flows/en/auth.password_login.md)
  · [`auth.passwordless_login`](../../../stapel-auth/docs/flows/en/auth.passwordless_login.md)
  · [`auth.step_up_verification`](../../../stapel-auth/docs/flows/en/auth.step_up_verification.md)

## Client & machines are generated projections (drift-gated)

- **Client types** — `api/types.ts` is a thin adapter over the generated
  `components["schemas"]` in `@stapel/core` (`pnpm gen:api`, drift gate
  `pnpm gen:api:check`). It re-exports the generated schemas under the pair's
  names and applies only four documented corrections (enum-discriminant repair,
  array-element typing, present-but-optional, untyped-string literal repair)
  where the codegen under-describes the runtime. No parallel hand-written
  response shapes.
- **Flow registry** — `flows/generated/flows.gen.ts` is scaffolded from
  `flows.json` (`pnpm gen:flows`, drift gate `pnpm gen:flows:check`). The three
  documented flows bind their machine `id` to the canonical registry id, so the
  analytics funnel (`flow.<id>.<step>`) and the endpoint contract match the
  backend flow. `test/flowsContract.test.ts` proves the coupling (id binding +
  "machine HTTP surface ⊆ registry endpoints"). Machines for journeys the
  backend has not annotated yet keep local ids until they appear in `flows.json`.
- **E2E** — the generated Gherkin `.feature` projection (docs/flow-system.md §3)
  is **not yet wired**: `arch-flow-gherkin` (the step-implementation generator)
  is still blocked. When it lands, generated `.feature` files run against the
  same `flows.json`; until then the vitest happy-path suites (MSW-mocked) are the
  behavioural gate. See "Follow-up" at the end.

## The `createFlowMachine` pattern (reusable primitive)

A flow is a tiny state container whose state is a discriminated union keyed by
`step`. `createFlowMachine({ id, initial, analytics })` gives every flow three
things for free:

- **Typed transitions** — `to(next)` swaps state (immutable snapshots) and
  notifies React via `useFlow` (`useSyncExternalStore`).
- **Human-wait vs async steps** — a resting step waits for user input (`to`);
  an async step goes through `run(pending, task, { resolve, reject })`, which
  parks in `pending`, awaits, then transitions on the result. `run` **never
  throws** — rejections fold into an error state, so hosts render errors
  instead of catching them. `run` is **staleness-guarded** (an epoch counter
  bumped on every `to`): if a newer transition happens while the task is in
  flight — double-submit, cancel, navigate, challenge expiry — the late result
  is dropped, never clobbering the newer state nor running its resolve/reject
  side effects (analytics still fires). This guard lives in the primitive so
  every future pair inherits it.
- **Auto-instrumentation** — each transition emits `flow.<id>.<step>` started;
  each `run` emits `completed`/`failed` for its pending step
  (analytics-standard §1.2). Funnels exist without hand-written tracking.

Each flow is a factory `createXxxFlow(deps) → { machine, ...actions }`. Deps are
`{ api, analytics?, onAuthenticated? }`. Copy this shape for new pairs.

## Flows & headless components

Flows marked **[flows.json]** bind to a canonical registry id and are
drift-gated against the backend flow; the rest keep local ids until the backend
annotates them.

| Journey (auth-sa.md) | Flow factory | Headless | Status |
|---|---|---|---|
| Email/Phone OTP §1–2 **[flows.json: `auth.passwordless_login`]** | `createOtpFlow` | `<PasswordlessLogin>` | **full** |
| Password login + TOTP branch §3/§11 **[flows.json: `auth.password_login`]** | `createPasswordLoginFlow` | `<PasswordLogin>` | **full** |
| Password change §4 | `createPasswordChangeFlow` | `<PasswordChange>` | **full** |
| Password reset §5 | `createPasswordResetFlow` | `<PasswordReset>` | **full** |
| Step-up verification §11 **[flows.json: `auth.step_up_verification`]** | `createVerificationController` | `<VerificationChallenge>` | **full** |
| TOTP setup §11 | `createTotpSetupFlow` | `<TotpSetup>` | **full** |
| OAuth token exchange §7 | `createOAuthFlow` | — (+ `authUrls().oauthAuthorize`, which carries `attributionQuery()` tags) | **full** |
| Sessions §12 | model hooks/mutations | — | **full** |
| Token refresh §13 | `AuthSession.onAuthRefresh` | — | **full** |
| QR login/session-share §8 | `createQrLoginFlow` | `<QrLogin>` | **full** (polling) |
| Magic link §15 | `createMagicLinkFlow` | `<MagicLink>` | **full** (request side) |
| Anonymous §6 | `createAnonymousFlow` | `<AnonymousSession>` | **full** |
| Authenticator change (instant) §9 | `createAuthenticatorChangeFlow` | `<AuthenticatorChange>` | **full** |
| Contact confirmation (signed in) | `createContactConfirmFlow` | `useContactConfirm` | **full** |
| Authenticator change (delayed) §9 | `createDelayedContactChangeFlow` | `useDelayedContactChangeRequest` | **full** (status and cancel = model hooks) |
| SSO discovery §18 | `createSsoFlow` | `<SsoDiscovery>` | **full** (redirect handoff) |
| Passkeys §17 | `createPasskeyRegistrationFlow` / `createPasskeyLoginFlow` | `<PasskeyRegistration>` / `<PasskeyLogin>` | **full** (browser binding built in, host override wins) |

### WebAuthn binding (default in the library; override still wins)

The former "Thin-WebAuthn TODO" is **closed** (`src/webauthn.ts`). The single
browser step — `navigator.credentials.create()` / `.get()` — used to be the
host's job entirely, and every host that never wrote it got a passkey flow
wedged forever in `awaitingCredential` / `awaitingAssertion`. It now ships
here:

1. **Default (nothing to do)** — `createPasskeyRegistrationFlow` /
   `createPasskeyLoginFlow` / `createVerificationController` /
   `createAuthRuntime` / `<Passkey*>` drive the ceremony through the built-in
   binding wherever `navigator.credentials` exists. No host code, no
   `@simplewebauthn` dependency: the base64url⇄`ArrayBuffer` conversion is
   ~60 lines, hand-written, dependency-free.
2. **Override (still supported, unchanged)** — pass `webauthnCreate` /
   `webauthnGet` to the flow, the `<Passkey*>` components, or
   `createAuthRuntime({ webauthnGet })`, and yours is used instead (native
   bridge, react-native-passkeys, a conditional-UI ceremony, a test double).
3. **Drive it manually (still supported)** — read the
   `awaitingCredential` / `awaitingAssertion` state's `options`, run the
   ceremony yourself, call `submitCredential` / `submitAssertion` /
   `submitPasskey`.

**Wire format.** stapel-auth speaks the JSON projection py_webauthn emits and
parses (`mfa/services.py`: `_build_registration_credential` /
`_build_authentication_credential`, `options_to_json`): every binary field is
**unpadded base64url**. Decoded on the way in — `challenge`, `user.id`,
`excludeCredentials[].id` / `allowCredentials[].id`; encoded on the way out —
`rawId` and the `response.*` buffers (`clientDataJSON`, `attestationObject` /
`authenticatorData`, `signature`, `userHandle`). Unknown members pass through
untouched, and `{ publicKey: … }`-wrapped options are unwrapped.

**No browser API (SSR, an old browser, an insecure context).** Support is
probed **per ceremony** (`isWebauthnSupported()`), never memoized at import,
so an SSR-rendered module graph still finds the API after hydration. Where
there is none, the resolved binding is *nothing* and the pre-default thin
behaviour is intact: the machine parks on `awaiting*` (no crash, no phantom
`error`) and the /default skin swaps its "follow your browser's prompt" copy
for the honest `auth.passkey.unsupported` one.

Exported for hosts that want the same pieces: `defaultWebauthnCreate`,
`defaultWebauthnGet`, `resolveWebauthnCreate`, `resolveWebauthnGet`,
`isWebauthnSupported`, `toCreationOptions`, `toRequestOptions`,
`encodeAttestation`, `encodeAssertion`, `base64UrlToArrayBuffer`,
`arrayBufferToBase64Url`.

No "no credentials" heuristics — per auth-sa.md §19.6 that leak works against
the privacy property; show the single copy key `auth.passkey.no_credentials`.

## Verification challenge lifecycle

Exactly one challenge is live at a time. The controller holds the core
request's awaited resolver, so it must always release it:

- **Success** → `settle({ retry: true, token })`; core replays with
  `X-Verification-Token`.
- **Cancel** → `settle({ retry: false })`; the original 403 propagates.
- **Expiry** → the envelope's `expires_at` schedules an auto-release: an
  abandoned modal (user walks away, never cancels) resolves `{ retry: false }`
  instead of hanging the core `fetch` forever — and because the resolver is
  cleared, subsequent challenges are handled rather than declined (no wedge).
- **Factor initiate failure** → a 404 (challenge gone) ends the whole challenge
  (`unavailable` + settle `retry:false`); any other failure (a 423-locked or
  invalid factor, network) returns to the **picker** carrying the error, so a
  different, still-valid factor remains choosable.

## Model hooks

Queries: `useCapabilities` (`useCapabilitiesGate`: loading / failed / ready), `useMe`, `useSecurityStatus`, `usePasswordMethods`,
`useSessions`, `usePasskeys`, `useAuditLog`, `useDelayedChangeStatus`,
`useSsoLookup`. Mutations (with invalidation): `useLogout`, `useRevokeSession`,
`useRevokeOtherSessions`, `useConfirmSession`, `useRemovePasskey`,
`useDisableTotp`, `useCancelDelayedChange`. Keys are namespaced under `["auth"]`
(`authQueryKeys`).

## Session & persist policy

`AuthSession` (via `createAuthRuntime`) holds `{ user, tokens, status }`,
exposes `getAccessToken` / `onAuthRefresh` wired into the client, and rotates
the refresh token on 401. `error.401.refresh_revoked` → `onTeardown("revoked")`
(hard logout); any other 401 or a 403 → `"expired"`; explicit
`logout()` → `"logout"`. Only 401 and 403 answer for the session: after any other
status, none, or (bearer mode) a 2xx without a token pair, it is kept, the waiting requests reject with their own 401,
`session:refresh-unavailable` is emitted and the next 401 renews again. A recursion guard ensures the refresh request's own
401 does not re-enter refresh. Renewal and sign-out are `POST` requests with
`X-Requested-With: XMLHttpRequest`; in cookie mode without a body.
Sign-out clears the session first and sends `logout/` in the task of `onTeardown`: in bearer
mode with the pair it held (header and `refresh_token` in the body), in cookie mode by the
cookies. A 401 is final. `error.503.logout_incomplete` is repeated in bearer mode after 1, 3 and
9 s. Nothing is renewed from a sign-out until the next session (`adopt()`, `setTokens()`, `restore()`, or
the manager marked signed in after `onTeardown`); a
renewal answered later is not stored, and a second `logout/` ends what it brought (cookie mode:
unless somebody has signed in, or begun to, in any tab). A sign-in through `runtime.api` waits for the renewal and the
sign-out, 3 s at most from its start, and so does `restore()`. The stored session is deleted unless
it is another account's (`model/signOut.ts`). Limits: 5 s for the hooks, 10 s for the answer, 5 s for
the storage in `restore()`.

**A sign-out the server has not confirmed** (`model/signOutNote.ts`). `logout()` first writes the shared note
(below). The server's answer removes it, and so does any sign-in here: `adopt()`, `setTokens()`, a host's
`markAuthenticated()` / `markAnonymous()` on the core manager, except from `onTeardown`: that shows a visitor.
`logout()` resolves with `{ confirmed: true }` or `{ confirmed: false, reason }`, and `getState().signOut` holds
the reason:
- `no_answer`: `retrySignOut()`; repeated by itself at the next start and when the network returns.
- `incomplete`: the server ended part of it and nothing is left here to repeat it with; `dismissSignOut()`.
- `refused`: a 4xx other than 401, 408, 409 `session_mismatch`, 425 and 429. Not sent again; the account is not
  shown until `dismissSignOut()`, though its session is still there.
- `unknown`: it cannot be told whether the session that is there is the one signed out of. Nothing is sent until
  the person decides: `finishSignOut()` ends it, `staySignedIn()` keeps it and shows it. Call either on a press only.

In cookie mode the session is named by the latest answer about it: the sign-in, `me/`, a renewal whose token states
the same account (`user_id`); never by the stored user. The second `logout/`, after a renewal that was out at the press, names the same one. A `logout/` answered 409 `session_mismatch` ended nothing. If the session that is there is of another account, it
stays and nobody is asked. Otherwise the note is replaced by one without `sid`, `begun` and `renewal` and with `device: true`, which reads as
`unknown`. The question is one for all tabs: when the note goes, a tab that shows the question looks whose session is
there, one tab after the other (a Web Lock), and not while a sign-in is on its way in it.

**A host with its own sign-in screen** has to draw `signOut.reason === "unknown"` with both of these buttons,
`refused` with one that calls `dismissSignOut()`, and `startProblem` (below). Without the first a person back from a
provider with the same account is not let in, without the second the account stays hidden. `session_id`
in `me/`, or the server's time at the press, avoids the question; an API on another origin has to expose `Date` for
the time (`Access-Control-Expose-Headers`). `onTeardown("logout")` runs in every open tab of the account.

A page that finds a note shows nobody and asks whose session the cookies are of before it sends anything:
`me/`, then the session's id (`session_id` of `me/`, else the current row of `sessions/`), else that row's
`created_at` against the time of the press. `verdictOn()` decides, with one addition: a page may have named an earlier
session of the account and never heard the 409, so another `sid` of the same account is a newer session only if its row
in `sessions/` was begun after the press (`at`, unless `device`); if not, or if that cannot be learnt, it is `unknown`. Another account or a newer session: signed in,
whatever `bootstrapProbe` and the hint cookie say; the same after `staySignedIn()`. `signInStarts()` before a sign-in that leaves the page or that the host sends itself keeps the repeat
off it for 5 minutes, except for `finishSignOut()`; the package's own doors call it, a poll of a QR sign-in once it is answered with a session. A return from a provider with
the same account is `unknown` too where the times cannot be compared: the person is asked.

In cookie mode a page cannot see whether the cookies went along with `logout/`. After a 200 to a repeated one it asks
`me/` once more, without a renewal: a 401 confirms the sign-out; the same session, or no answer, keeps the note
(`no_answer`); another session is taken over. The request of the press is checked so only if a renewal was out at
the press; otherwise its 200 is enough. In bearer mode the pair names the session, and nothing is asked. In both modes a
repeated `logout/` gets 15 s.

**The shared note.** `localStorage["stapel.sign-out"]`, bare JSON, one for every application of the origin that
shares the session, whatever it is built with; `signOutKey` sets another key, the same in all of them, and a host
with two independent sessions on one origin has to. Without `localStorage`: the host's `storage`, else memory.
Fields: `account` (id or `null`), `at` (ms, the server's clock by the `Date` and `Age` headers of the auth API's answers below 500,
never set back, and not before `seen` of the stored session; an API on another origin has to expose them), `device`
(`true`: `at` is this device's clock and is never compared), `id`, `sid` (the session's id),
`signIn` (ms), and the flags `begun`, `incomplete`, `refused`. A bearer page without the pair does not write
`incomplete`: another tab may have it, and that one goes by its pair whatever the note says. An `id` or `sid` that is no string is as if absent. Unknown fields are kept in a rewrite; a note without
`account` or `at`, or older than 90 days, is none. Never a token, a code or a contact. The samples in
`test/sign-out-note.samples.json` are the contract, the same file for every writer.
`device: true` is written where the page has had no answer, or only one of `capabilities/`. That one may be cached,
so it counts only if it agrees within 10 s with `seen` and `seenAt` of the stored session.
An open page reads it at a `storage` event, `pageshow`, `visibilitychange` and before a renewal. Unless its session
is known to be another one, the page signs out too and starts no renewal. A note that is `begun` is left
to its page for 30 s, then finished here; one that is not, at once. The next page of the same browser tab does
not wait either: `sessionStorage["stapel.sign-out.own"]` (`<signOutKey>.own`) holds the note's `id`; without
`sessionStorage` it waits like any other. A renewal without an answer, in any tab,
can still set live cookies: until it has one, or for 120 s from its start
(`localStorage["stapel.sign-out.renewals.<id>"]`, one key each), a 200 to `logout/` does not remove the note. The
tab that sent it ends what it brings; if that tab is gone, another one or the next page does.
A host may clear the storage at any point of a sign-out, except while a repeat is on its way. The page keeps what the
note last said: its requests, its outcome and the buttons of its notice go by that, unless another note is stored or
another tab has begun a sign-in. It does not store the note again. A removal by another tab after the press has its
outcome counts as the answer there. Limit: so does a clearing by the page's own host while a repeat is on its way. The
notice goes and nothing more is sent, though the session may still be there; after `finishSignOut()` the account may
be shown.

**The start** (`getState().startProblem`): the renewal and `me/` get 15 s each, and so does the wait for the renewal of
another page before them, where core has the pages renew in turn (one lock for all sessions of the origin, also for
independent ones: its name cannot be passed on yet). After that wait the page asks by itself once it has its turn. A
start whose first wait ends while a sign-in is on its way does not; a later wait does not look for one. If somebody
has signed in, what is renewed is their session. `no_answer`: nobody is known to be signed in or out, the default
screen offers to ask again (`restore()`) in place of a form nobody has begun to use, and once that has
not helped, the form too. The limit is the screen's: the renewal request goes on, asking again joins it (a second one within 120 s would be a replay to a
server that rotates), and its late answer is taken over unless somebody has signed in. `refused`: the
account is known and not let in (`error.401.account_disabled`, `error.403.mfa_enrollment_required`,
`error.403.password_change_required`); the form shows with the server's words. For `me/` only a 401 and these
codes count as an answer. An answer to a renewal or to `me/` that was asked for by an earlier session is
dropped, also when the account is the same; so is a refusal of a renewal that began before there was a session (in
cookie mode an account restored from the storage meanwhile does end: the renewal went with its cookies), or
after which a later one has begun.
Session persists `{ user, tokens, seen, seenAt }` to core's
`PersistStorage` (IndexedDB→localStorage) under `stapel-auth:session` (`seen`: the server's time in ms at which the
session was last known to be there: a sign-in, a renewal, the first `me/` of a page; `seenAt`: the device's then); query
cache persistence is per-user via core's `setPersistUser` — call
`purgePersistedCache()` from `onTeardown` for GDPR-grade logout.

Contact notices (`model/contactNotices.ts`): `adopt()` raises `contactReleased`
from `contact_released_from_another_account`, `restore()` from the OAuth
redirect's parameter of that name, which it takes off the address
(`history.replaceState`, everything else kept). It is persisted with the session,
dismissal included, and goes with the account. `credentials_removed` goes the same
way (`credentialsRemoved`, `useCredentialsRemoved`; stored as
`removedCredentials`, empty once dismissed), for every sign-in whose answer is
given to `adopt()`; a QR sign-in answers with tokens only and carries neither.
`knownCredentials` (`api/urls.ts`) admits the documented kinds from the address,
`adopt()` and storage. `model/sessionMembers.ts` covers a host session or api
object that lacks a member: closing a notice hides the report on screen, and
a later report is shown. While a released contact is reported, the session state
carries a symbol-keyed counter of the reports, an extra key for a host test that
compares the state with a strict deep-equality matcher.
`<ContactReleasedNotice/>` draws both, the second for the value `"password"` only.
`useAfterSignIn` holds the leave from the sign-in panel until what is drawn is
dismissed. `user.contacts_to_confirm` is read
through `contactsToConfirm`/`useContactsToConfirm`.

Confirming a contact from settings (`flows/contactConfirmFlow.ts`) keeps the
current account. It also adds a first email or phone: the change routes prove the
current value first and answer `error.400.no_current_value` without one, so
`default/security/AuthenticatorChangePanel.tsx` offers "Add" there, "Change" only
over a value, and neither to a guest. It uses the code calls of the sign-in with
`{ forCurrentAccount: true }` (body field `for_current_account`), which makes the
server refuse a caller that is not signed in; the client's usual 401 → refresh →
retry applies. The flow also reads `me/` before each call and compares the
account. The answer to a code replaces the session only while that is the one it
was submitted from. `stop()` aborts the call and ignores its answer;
`useContactConfirm` calls it on unmounting, on a sign-out and for another account.
The contact is confirmed on the server all the same, and the next `me/` says so.
A server that does not report `contact_proof.current_account` in its
capabilities ignores the field, so there the access token is refreshed before
each call too, and nothing is sent when that fails. An answer for another account
is never adopted: the session is signed out and the person signs in again.

The sign-in (`createOtpFlow`) sends `forCurrentAccount: false` in both calls, so
it goes on over an expired session. For a guest session it sends
neither value: the server then keeps the guest's account. The same while the
session is not known (`session.getAccount()` is `"unknown"`): it is still being
restored, or the refresh at the start of the page got no answer. A host that calls
`api.otpRequest`/`otpVerify` itself follows the same rule. A stale bearer token is
refreshed; failing that, the sign-in goes out without it (`flows/signInCall.ts`,
core's `omitToken`), except for a guest whose session is, or may be, still there:
that is an error to try again.

Switching accounts is one rule: sign out first (`session.logout()`), then request
the code. A host's own control follows it, and so does the sign-in screen: a code
request or verify answered 409 `error.409.already_signed_in` puts `createOtpFlow`
in `alreadySignedIn` (deps `session`; wired by `<PasswordlessLogin>`), drawn by
`default/AlreadySignedIn.tsx`.

- The answer is the same for any contact. The screen never names the one that was
  entered; it only compares it with the account's own.
- `state.user` is the account the session holds. For a guest, or no user, it is
  `null` until `me/` is read once, for the name only: nothing is adopted. Without
  an answer it stays `null`, and the screen says "You are signed in". The 409
  itself names nobody.
- `state.mismatch` (optional; also on `otpStage`): `true` when a contact was
  entered and the account is not shown to have it: another one, none of that
  channel, the same one while `is_email_verified` / `is_phone_verified` is not
  `true` (proving it may open another account), or `user` is `null`. Compared are
  email with email, trimmed and in any case, and phone with phone by the digits,
  country code included. The screen says so without the contact ("may be another
  account" where the contact is the same or nobody is named), and the focus is on the step as a whole, not on
  "Continue", so the Enter that sent the form cannot go on as that account. It
  moves there as well when "Continue" finds such an account.
- While the step is shown, `<AuthPanel>` draws none of its other ways to sign in,
  the guest entry and the switch to registration included (`SignedInStepShown`).
- `continueSignedIn()` reads `me/`, also when the session holds an account: with
  shared cookies another tab may have signed in as somebody else. One that is not
  the account on screen, or any account while none is named there, is put in
  `state.user` and the step stays: the next call goes on. The session then keeps
  its account or adopts that user. It ends in `continued` (`otpStage`:
  `authenticated`) and calls `onContinue`, by which `<AuthPanel>` leaves as after
  a sign-in. Without an answer from `me/` the form comes back with the error.
- Adopting a user the session did not hold keeps a held token pair only when the
  `user_id` claim of its access token is that user's id (`model/tokenOwner.ts`: a
  consistency check, not authentication). Any other pair is dropped: another
  account's, a guest's, one whose token is no readable JWT. The cookies then
  carry the session: with `cookieMode: false` no `Authorization` is sent until a
  refresh, answered from the refresh cookie, brings a pair of the new account. A
  host without cookies keeps its pair: `me/` answers for the token it sends. The logout hooks do
  not run, so what other modules keep for the account that left stays.
- `signOut()` calls `session.logout()`, drops the module's cached reads except the
  capabilities, and returns to `idle` with the entered value.
- Without `session` in the deps the answer is an ordinary error of its step.

## Extension points (fork-free, frontend-standard §7)

- **Client injection** — every flow/hook uses the client from
  `createAuthRuntime` (host-built); a divergent backend injects its own
  generated client into the same machines.
- **Steps/guards** — flows are plain factories; wrap or replace actions.
- **Headless layer** — render props are replaceable by definition; shadcn-copy
  them into the app.
- **i18n** — override any key via core's `loadLocale`, or statically by
  registering a host bundle AFTER the pair's (registration order = override
  priority, later wins per key — i18n-shipping.md §3). Layering inside one
  locale: generated en floor → pair polish/UI copy → pair locale bundle
  (`@stapel/auth-react/i18n/ru`: generated from the backend's
  `translations/errors.ru.json` catalog + hand-written ru UI copy; it registers
  the en floor UNDER ru so a missing key degrades to English, never a raw key)
  → host bundle last. The ru subpath is opt-in and stays out of the main entry
  (size-limit budget + module-graph test in `test/i18nRu.test.ts`). The `es` subpath
  (`@stapel/auth-react/i18n/es`) is the same contour with a DECLARED partial
  coverage: generated backend error texts only, no hand-written Spanish UI copy
  yet, so pair-owned keys resolve through the en floor registered beneath it
  (asserted in `test/i18nEs.test.ts`).

## Ambiguities / conflicts surfaced from auth-sa.md

1. **Legacy step-up — decided (arch-stepup-unification): NOT in this pair.**
   §11 documents a legacy `POST /totp/step-up/` + `X-Step-Up-Token` path
   (§19.4's interceptor handled `403 error.403.step_up_required`). The
   unification decision is a **server-side bridge**: the backend maps any
   legacy step-up requirement onto the standard verification envelope, so the
   client implements **one** contract. auth-react therefore ships **only** the
   envelope flow (`error.403.verification_required` → `verification` object),
   matching `@stapel/core`'s interception seam. The legacy `X-Step-Up-Token`
   client path is an **invariant absence** — do not reintroduce it; a legacy
   endpoint that still emits the old 403 is a backend-bridge bug, not a client
   gap.
2. **QR error codes diverge.** The §8 status polling uses a `{status}` body
   (`rejected`/`expired`) while the Error reference lists `error.409.qr_*` /
   `error.403.qr_*` HTTP errors. The flow treats the status body as
   authoritative for polling and surfaces HTTP errors as `error` state.
3. **OAuth redirect (option A) shapes.** §7 option A + §19.1 imply a
   `/app/oauth/callback` frontend route and a `/totp-challenge` alias; those are
   **host routing** concerns (the backend sets cookies), so auth-react provides
   only `authUrls().oauthAuthorize` and the token-exchange flow (option B), not
   the callback route. The authorize door is nonetheless a REGISTRATION door,
   so it carries the landing page's advertising capture: `<AuthPanel
   attribution>` reaches `<OAuthPanel>` and is written onto the address as the
   flat query `attribution_from_query()` reads (`attributionQuery` does the
   flattening; the redirect has no body to put the object in, and the
   identifier never travels through the provider).
4. **Magic-link / SSO landings** (`/login?...` params, §15/§18.2) are backend
   redirects to host routes; auth-react provides the `safeNextPath` /
   `safeScanRedirect` guards (§19.2) but the route components are app-layer.
5. **Capabilities `password` under registration** is documented but no
   password-registration endpoint exists in §1–18; treated as display-only.

## Default skin (`/default` subpath) — sign-in + security settings

`@stapel/auth-react/default` ships two families of Ant Design components over
the SAME headless layer above — see each file's own doc comment for the
owner-directive tuning history (channel placement/modal rework, OTP
auto-submit, the reference responsive alt-method sheet):

- **`<AuthPanel/>`** (`default/AuthPanel.tsx`) — the sign-in screen. Channel
  zones (`main`/`bottom`/`overflow`) come from `default/channels.ts`'s
  `computeZones`, driven by the backend's `capabilities().methods` (stapel-auth
  ≥0.6.0 — per-method `placement`/`order`/`interaction`/`icon_svg`,
  `AuthMethodInfo` in `api/types.ts`) with a fixed default-placement-table
  fallback for older backends (matches stapel-auth's own defaults:
  email/phone → main, password/magic_link → overflow, the rest → bottom).
- **`<OtpPanel/>`'s two server-authoritative numbers** — the cell count comes
  from the answer that sent the code (`code_length`, stapel-auth 0.59+) or
  `capabilities().otp.{email,phone}_code_length` (6 only where an answer came
  without it), and is unknown until there is one: `useCodeLength` holds it for as
  long as one code is on the screen; since stapel-auth 0.25.2 that
  number is the width the server ACTUALLY issues, so a stand with mocked OTP
  delivery reports its mock code's width and the panel follows with no change on
  this side. `capabilities().login.{email,phone}_mock` is the second: a mocked
  channel gets a hint on the code step saying nothing was really sent
  (`auth.otp.mock_delivery`). Mock is transparency, never a gate — the tab stays
  as available as its `AUTH_*_LOGIN` axis says, and the configured code itself is
  never rendered.
- **The contact after a sign-up** (`default/afterSignIn.ts`,
  `default/ConfirmContactStep.tsx`) — after a sign-up with a password the panel
  asks for the code to the contact before it leaves. `useAfterSignIn` holds what
  comes between the sign-in and the leave as a flow of its own
  (`auth.after_sign_in`: `confirmContact` → `contactConfirmed` or
  `contactSkipped`), then the notices, then one leave. `contactToConfirm(user,
  capabilities)` decides: an unconfirmed contact whose door is open, on a server
  that reports `contact_proof.current_account`. The step is never mandatory.
  `model/signUpStep.ts` keeps the account id and the path of the page for a
  reload, which leaves without the step; `createAuthSession` clears it at every
  sign-out.
- **A contact that is not confirmed** (same rule, `isConfirmable`) — its card
  says so and confirms it with one code; "Change" there asks for the new value
  and one code to it, because the change routes would send the first code to a
  value nobody has confirmed. While a delayed change is pending, its banner
  stands alone. `<AccountMenu onOpen>` has an item for it that opens the account
  section; the session may be older than the confirmation, so `me/` and the
  capabilities are read first, while the menu is open.
- **Security-settings components** (`default/security/`) — `SessionsList`,
  `TotpManager`, `PasskeysManager`, `PasswordChangePanel`, `OAuthLinks`. Each
  wraps EXISTING query/mutation hooks and headless flows; `OAuthLinks`
  (`useOAuthLinks`/`useLinkOAuth`/`useUnlinkOAuth`, `AuthApi.oauthLink*`) is
  the pair's newest real surface — `/oauth/links/` list/link/unlink, part of
  the same 0.6.0 contract. Its "Connect" action and `PasskeysManager`'s "Add"
  "Connect" action still carries a THIN host binding (`getAccessToken`) for a
  browser-side step this pair cannot perform itself; `PasskeysManager`'s "Add"
  no longer needs one — `webauthnCreate` is now an OVERRIDE over the built-in
  browser binding (see "WebAuthn binding" above).
- **Server doors** (`model/doors.ts`, `headless/AuthDoorGate.tsx`) — stapel-auth
  0.55 does not mount a closed door, so a panel over one would read a 404.
  `useAuthDoor(door)` answers `pending`/`open`/`closed` from
  `capabilities()`, and `<AuthDoorGate door>` mounts its children only when
  open, so a closed door's request is never sent. A failed capabilities read or
  an absent key is `open` (unmeasured is not off); the verdict is latched
  against refetch flicker, and a refetch error with cached data keeps the
  cached answer. Doors:
  - `passkey` = `login.passkey` (`AUTH_PASSKEY_LOGIN`) → `<PasskeysManager/>`;
  - `totp` = `mfa.totp` (`AUTH_TOTP`, which also gates
    `totp/change/delayed/status/`) → `<TotpManager/>`;
  - `passwordManagement` = `password.management` → `<PasswordChangePanel/>`
    and the password group of `<SecuritySettings/>`;
  - `passwordReset` = `password.reset` → no default-skin screen (the skin has
    no forgot-password UI); for a host's `<PasswordReset>` entry;
  - `sso` = `login.sso || registration.sso` → `<SsoOrgsPanel/>`, which states
    "SSO is off" instead of its list;
  - `email` = `login.email || registration.email` (`AUTH_EMAIL_LOGIN` or
    `AUTH_EMAIL_REGISTRATION`, which mount `email/change/*`) and `phone` =
    `login.phone || registration.phone` → `<AuthenticatorChangePanel channel>`
    (so `<EmailChangePanel/>`, `<PhoneChangePanel/>`) and the contact group of
    `<SecuritySettings/>`. A closed channel still names a contact the server
    removed (`contacts_to_confirm`) once that is known, asking nothing for it;
  - `qr` = `login.qr` (`AUTH_QR_LOGIN`, `qr/*`) → `<QrDeviceLinkPanel/>`.
    `<QrConfirmPanel/>` stays ungated: only the backend's `qr/{key}/scan/`
    redirect reaches it, and that route exists only with QR on;
  - `adminApi` = `admin.api` (`AUTH_ADMIN_API`: `admin-users/`, `admin/audit/`,
    `staff-roles/`) → `<AdminUsersPanel/>`, `<StaffRolesPanel/>`,
    `<AdminAuditPanel/>`;
  - `serviceKeys` = `admin.service_api_keys` (`AUTH_SERVICE_API_KEYS`) →
    `<ServiceKeysPanel/>`. Both console doors render the screen frame with
    "This console is off on this server" (`AdminDoor`,
    `default/admin/AdminScreen.tsx`) instead of the live screen. While the
    answer is pending they render the frame with a skeleton, and open after
    `ADMIN_DOOR_WAIT_MS` (4 s) without one: the core client has no request
    timeout, so a hanging read must not leave the console empty.
  - `delayedContactChange`
    (`{email,phone}/change/delayed/{request-new,initiate}/`, one axis for both
    channels) is OPT-IN: it opens only with an explicit `true` in a document read
    in this session; an absent key, a failed read or a restored document does not
    open it. A failed read is repeated. Once open, only an answer without that
    `true` closes it, not a later read that fails or a cleared cache. `useDelayedContactChange(channel)` (`model/delayedContactChange.ts`)
    is the surface a skin reads: `available` gates the entry and the form (and
    is `false` while a request is pending); `canContinue` keeps a form whose
    code was already sent through a failed or running re-read, until the server
    says off; `pending` ignores the door, since the status read and the cancel
    work with the surface off; `schedule` words its date: `scheduled` for `true`
    and for an absent key after a successful read, `onHold` for an explicit
    `false`, `unknown` while the capabilities are not read; `error` is a settled
    failure, stated beside the content, never instead;
    `reportRequestError(error)` turns a switched-off answer to either call into
    `refused` (say so, no retry). The form is `useDelayedContactChangeRequest`:
    a code goes to the new value, which is then fixed; both are submitted
    together; the waits come from the capabilities or the refusal's
    `retry_after`; a refused value goes back to the value step. A late answer
    never closes another journey. The raw hooks `useInitiateDelayedChange`,
    `useCancelDelayedChange` and `useDelayedChangeStatus` are NOT gated: a
    custom skin offers the request only while `available`. The delayed TOTP
    removal does not follow this door.

  Keys without a door (stapel-auth 0.55.1): `step_up.*` predicts a
  `TOTP_REQUIRED` the flows already take from the answer; `openid.*` serves
  neighbouring services; `login.grant`/`grant_existing_accounts`/
  `legacy_token` and `registration.password_deanonymizes`/`closed_behavior`/
  `attribution` gate no panel here. They are typed on `Capabilities`, the two
  string axes re-typed to literal unions (`GrantExistingAccounts`,
  `RegistrationClosedBehavior`). `methods[].placement` is read by
  `computeZones` (`model/channels.ts`).

  The password doors read only the `password` object, never `login.password`
  (management outlives password sign-in). A server that does not send
  `password.*` leaves both open, which is the behaviour before the object
  existed. `<SecuritySettings/>` drops the two-factor group when both of its
  doors are closed. The query hooks (`usePasskeys`, `useSsoOrgs`,
  `useSecurityStatus`, …) stay ungated: host code calling them directly gates
  its own screen with `useAuthDoor`/`<AuthDoorGate>`.

  **Pending.** `<AuthDoorGate pending>` is what stands there until the first
  answer (default: nothing); the default skin's cards name nothing in it. The
  verdict opens on the first failed read and a later answer wins.
- **One read of the capabilities** (`model/capabilities.ts`) — the query has its
  own rules instead of the host client's defaults (`OWN_RULES` in
  `model/useCapabilities.ts`, which also follows a client the host replaces;
  `retry: false`, `networkMode: "always"`), fresh for 5 min.
  The answer, the request on its way, and a failure with the pause after it are
  kept per `AuthApi` as well, so a cleared cache is filled again from there and
  starts no request before its time (`ask()`); an answer that is not the document
  is a failure. `<AuthProvider>` prefetches it
  (`createAuthRuntime({ capabilities: { initial, readAt, read } })`). A failed read is repeated in one
  place per query client, one row of pauses per api, and only while a `useCapabilities` reader is mounted
  in a visible tab. The pauses vary by a fifth, the first is never below a second, and `Retry-After` of a 429 or
  503 is respected up to 60 s (`model/answerHeaders.ts`; another origin has to expose the header).
  A request without an answer counts as failed after 15 s and stays the only one until it is 45 s old: a late
  answer is taken, a late refusal starts its pause, and no repeat by itself ends it earlier.
  A press of "Try again" (`retryCapabilities()`) ends the pause and a request that hangs, whose late answer is
  dropped, and sends one; while that one is on its way a press sends nothing.
  `useCapabilitiesGate` (`model/capabilitiesGate.ts`) keeps the first answer
  through failed re-reads and a reset query. A card that was started in keeps its
  door open until its dialog is closed, the change is finished or the page is left
  (`useDoorHold`, `model/doorHolds.ts`). `default/FormWait.tsx` draws its
  first two states: the form's shape and the message share one grid cell, so the
  height does not change between them.
- **`<AccountMenu/>`** (`default/AccountMenu.tsx`) — the top-bar account control
  (identity line, "Account" when `onOpen` is given, sign-out). It is the pair's
  shell embed `auth.account_menu` (`src/nav/manifest.ts` `navEmbeds`:
  `topbar.end`, member, order 90, opens `account.root`), so a scaffolded shell
  places it from the manifest. Renders nothing signed out.

## Phone and one-time-code entry — the platform-neutral rule

What a phone field and a code field do in every skin of this pair, on every
platform. It names behaviour, not components, so a client with another UI
toolkit and another phone library reproduces it as is.

**Phone**

1. **Nothing entered silently becomes a different valid number**, at any
   keystroke. The value is the number entered, or one that is unfinished,
   warned about or refused.
2. The `+` is supplied by the field. It shows `+` and the dial code of the
   default country; a person types digits only. A field with nothing after the
   dial code is empty. Spaces, brackets, dashes and digits of any script are
   accepted; a recognised extension in a pasted number is dropped. The value is
   E.164; a prefill in another form is handed back as E.164 once, and is read
   again if the default country arrives later.
3. Input with a `+` is international, with no other reading. The access code
   dialled abroad from the default country (`00`, `0011`, `010`, `011`…) means
   the same as `+`; `00` also works where the country's own code is another one,
   when what follows is a valid number.
4. Input without a `+` is read as a national number of the default country
   first, with or without the trunk prefix, and as an international number
   second. If only one reading is valid, it is taken, but **typed digits never
   take another country's dial code**: that needs a paste, an autofill, or a
   typed `+` (or access code). Countries that share the default country's code
   (US/CA, RU/KZ and the like) are not foreign here. If both readings are valid,
   the default country wins, with one exception: digits that open with
   its own dial code are the international number when the country writes that
   national number with a trunk prefix and the entry has none. (Myanmar is
   pinned to the national reading.) Digits valid both ways never move to another
   country by themselves; where the default country takes many foreign numbers
   for its own (AT, BR, CN, DE, ID, IN, LU, PK, RS), the field asks about digits
   that do not open like a mobile of that country, see rule 11. The field shows the result with its dial code before it is sent.
5. While digits are typed the whole entry is read again at each one, never the
   previous result. A reading may take a prefix off; it never adds a digit
   nobody typed (an area code completing a local number). Digits that may still
   grow into a national number stay national; past the national length, digits
   opening with the country's own code are an unfinished international number.
6. Extra digits are never cut off. They are kept and refused at once, but only
   when neither reading is valid: a national number that has become the
   country's code and a number, or a trunk prefix and a number, is that number. A typed
   digit too many never makes it a number of another dial code.
7. Only an impossible length is an error: too long at once, unfinished on
   submit. A number of a possible length that the bundled numbering data does
   not know gets a warning as it is typed and can be sent; the server decides,
   and its refusal is said at the field, which keeps the number.
8. The default country comes from the project's setting, else from the backend's
   country lookup when the project turned it on, else from the device locale's
   region, else there is none and the field shows a bare `+`. The locale is a
   hint: under it any number can still be entered, nationally or with a `+`.
9. Formatting never moves the caret off its digit: insert, Backspace, Delete, a
   replaced selection and autofill all leave it after the digit just edited.
   Backspace over a separator deletes the digit before it. Clearing the whole
   field returns to the default dial code; deleting the dial code digit by digit
   leaves a bare `+` for another one. Undo and redo do nothing in the field: the
   platform would restore text the field never saw.
10. When an edit changes the dial code, the field says so once, in view and to a
    screen reader ("Country changed to United States (+1)"), and again when it
    changes back. Nothing is said while the dial code stays.
11. Digits without a `+` that are refused but are, or are becoming, another
    country's number are not just "too many": the message is "Number of another
    country? Start with +". After a whole national number, or with an extension
    typed after it, they are "too many". When the digits would be a valid number
    after a `+`, the field also asks, in a secondary style, "Is this
    +380 67 123 4567?"; it asks too about a number it does not know, or took for
    a national one under rule 4. Pressing the question takes the number and says
    the change as in rule 10; nothing takes it by itself. Its line is always
    reserved, so the submit button never moves. The question is a button outside
    the live region, which speaks its text. A `+` typed in front of refused
    digits does the same, with a trunk prefix that was taken off put back.
12. **Typing and insertion are told apart by the edit event, not by timing.**
    One character in one event is typing. Several characters in one event are an
    insertion and follow the paste rules. On the web:

    | Event | Read as |
    |---|---|
    | `insertText`, one character | typing |
    | `insertText`, several characters (suggestion bar, contact, dictation) | insertion |
    | a composition (`compositionstart` to `compositionend`) | one edit, made when it ends: typing if it grew a character at a time, insertion if any step added several |
    | `insertFromPaste`, `insertFromDrop`, `insertReplacementText` | insertion, of any length |
    | `input` with no or an empty `inputType` (browser or password-manager autofill, a script) | insertion replacing the whole value |

    **While a composition is on, the field leaves the text and the caret to the
    keyboard**: no formatting, no reading, no change of value. Touching either
    makes the browser drop the composition and the keyboard send its text again,
    which doubles the digits. When it ends the text counts once, wherever the
    caret says it went; typed text is read digit by digit, so it gives what the
    same keys give without a composition. Cancelled, it changes nothing; ended by
    leaving the field, it is kept.

    An insertion whose `beforeinput` carries no text is read from its result.
    Digits inserted into the middle of an entry only complete it, and count as
    typed unless they are a whole number themselves.
13. The field is a telephone field to the platform: telephone keyboard,
    telephone autofill, left-to-right in every locale.
14. Where the project turns it on, the field starts with a flag at every
    keystroke. While digits entered without a `+` are not yet a number, it is the
    default country's: the dial code shown is the field's, not the person's.
    Otherwise (a `+`, `00`, or a finished number) it is the country the phone
    library reads in the number, the one rule 10 names; while it reads none, the
    prefix decides: `+7` is Russia unless 6 or 7 follows (Kazakhstan), `+1` is
    split by area code, a shared code not settled by its digits gives the default
    country if it is one of them. A globe while no calling code matches. The box
    keeps one width. There is no country picker. The prefix rules and their table
    are `@stapel/core/phone`, with a decision table other platforms run
    (`packages/core/test/fixtures/phone-cases.json`).

Turn it on with `createAuthRuntime({ phone: { flag: true } })`; it is off by
default. A headless host reads `usePhoneEntry(...).prefixCountry`; the antd
sign-in screen takes its own images through `<AuthPanel phoneFlagOverrides>`,
keyed by ISO code, plus `globe`. The security and admin panels draw the emoji.
An emoji flag shows as two letters where the system font has no flags (Windows);
pass images there.

**Known limits.** The bundled metadata has no number types and, for some
countries, accepts almost any digits of a possible length. So, without a `+`:

- a foreign number that a default country takes for its own is read nationally.
  Under AT and DE that is every one, under BR, CN, ID, LU, PK and RS about half,
  under IN a fifth; the field asks about most of them. Elsewhere it is up to a
  tenth in the countries measured, and the field does not ask;
- bare landlines of those nine countries, written without their trunk prefix,
  are sometimes asked about. Mobiles are not;
- under ID the access code `001` is not told from a national number;
- some short numbers, mostly landlines, typed after the country's own code (PH,
  IT, rarely ZA) are read nationally and sent, usually with a warning;
- a 7-digit Gabonese number of the old plan, written after 0, is a current one;
- under KZ a stray digit can make a mobile another Kazakh number, because
  `7 771…` is accepted without a `+`; in Myanmar a longer number is accepted.

Scenario tests for number entry run over the library's full country table, not a
handful of countries.

**One-time code**

1. One logical input drawn as cells, as many as the server says the code has.
2. Numeric keyboard and the platform's one-time-code autofill. Digits only, of
   any script; they are turned into ASCII. The group is named after the code it
   asks for: one that was sent, or one from an authenticator.
3. The whole code, pasted or autofilled into any cell, fills every cell. Typing
   moves on and replaces the digit there, the same one included. Backspace clears
   the cell wherever its caret is; on an empty one it moves back and clears that
   one. The cells are one stop for Tab, which leaves them from any cell, arrows
   move between them, and each says its place ("Digit 2 of 6").
4. On the sign-in screen the last digit submits, once. A wrong code is stated,
   the cells clear and stay editable, focus returns to the first one.
5. A cell is at least 44 wide and 48 high with a digit of at least 20, the same
   size on a wide screen, unless the host sets another. In a narrow container the gap shrinks, then the
   cells break into two equal rows; they never shrink or overflow.
6. **While a composition is on, no cell takes its text, the focus stays and
   nothing is submitted.** The text goes into the cells once, when the
   composition ends, as if it had been typed or pasted there.
7. An authenticator code gets the same keyboard and autofill; a backup code gets
   neither.

**Restyling the code cells**

The names below are public API, held by `test/codeCellsLook.test.tsx`.

1. *The theme.* The cells are antd inputs inside `SkinTheme`: border, radius,
   colours, focus, error and disabled looks are the host's own (`--stapel-*`
   theme properties, antd tokens). The height follows `controlHeight` above 48
   and the digit follows `fontSizeLG` above 22.
2. *Custom properties*, set on `:root`, on any ancestor, or on the cells by class
   and state. `…` is `--stapel-auth-code-cell`.

   | Property | Default |
   | --- | --- |
   | `…-width` | `44px` |
   | `…-height` | the larger of `48px` and `controlHeight` |
   | `…-gap` | `8px`; up to `4px` in a narrow container |
   | `…-font-size` | the larger of `22px` and `fontSizeLG` |
   | `…-font-weight`, `…-color`, `…-background` | the theme's |
   | `…-border-width`, `…-border-color`, `…-radius`, `…-shadow` | the theme's |

   A colour, border or shadow set for every cell also replaces the focus and
   error looks; give those states their own value.
3. *Selectors.* The row is `stapel-auth-code-row`, a cell `stapel-auth-code-cell`,
   with `data-filled` while it holds a digit and `data-invalid` after an error.
   Focus and disabled are `:focus` and `:disabled`. Width, height, gap and digit
   size are set by their properties only.

```css
.stapel-auth-code-cell:focus {
  --stapel-auth-code-cell-border-color: var(--stapel-brand);
}
```

4. *antd's own field.* `createAuthRuntime({ codeCells: "antd" })` draws every code
   field of this skin with antd's `Input.OTP`, with its class names (`ant-otp`,
   `ant-otp-input`) and its look: cells about as wide as their digit
   (the browser sizes them by the font: under 20px on a Mac, 32px on Linux), not a touch
   target. The names above do not apply. Digits only, in any script; the numeric
   keyboard, sending on the last digit and clearing after a refusal stay. Behaviour
   inside the row is antd's and differs between its versions (measured on 6.0.0,
   6.5.0 and 6.7.4). Missing there:
   - on 6.0 and 6.5 a digit typed over the same one does not move on, so a code
     retyped over a full row comes out wrong;
   - Backspace clears a filled cell only when the caret is after its digit;
   - a whole code fills the row from the first cell only; from a later one it
     loses its end;
   - on 6.0 and 6.5 a code pasted with a space in it loses its last digit;
   - text composed by an input method comes out doubled or is lost;
   - `one-time-code` autofill is asked for on 6.5 and 6.7, not on 6.0;
   - each cell is a stop for Tab, and its label is antd's, in antd's locale.

**Here**: `model/phoneNumber.ts` is the only module that imports the phone
library (`libphonenumber-js`, `min` metadata). That build accepts any code
under +7, so the module keeps a small table of the codes in use, held to the
full metadata by `test/plusSevenCodes.test.ts`, and another of how mobiles open
in the nine countries of rule 4 (`test/phoneSwallowed.test.ts`); `model/maskedEdit.ts` is the
caret model; `usePhoneEntry` joins them for any skin and `default/PhoneField.tsx`
is the antd face of it. `default/OtpField.tsx` is a row of
antd `Input`s of its own, not `Input.OTP`, whose cells change name, focus and
composition handling between antd minors; it uses no antd internals.
`default/AntdCodeCells.tsx` is `Input.OTP` for the hosts that choose it. The root entry never reaches the phone library
(`test/phoneLibraryBoundary.test.ts`); it is opt-in through
`@stapel/auth-react/phone` or the default skin.

**antd range**: `>=6.0.0 <7`. The screens with these fields are tested on every
run on both ends, `antd-floor` (6.0.0) and `antd-latest` (6.7.4), beside the
repository's own antd: in jsdom by `pnpm test` (`vitest.config.ts`), which needs
no browser, and the code step also in a real Chrome, with pastes and input-method
compositions, by `pnpm test:browser` (`test/browser`). The same entry was
measured once on 6.5.0 and 6.6.2. Bump `antd-latest` when a new antd 6 minor is
out.

`pnpm test:browser` is part of the root `pnpm run ci` and fails without a
browser; it is never skipped. It takes the binary named by `STAPEL_CHROMIUM`,
else a Chrome or Chromium on `PATH`, else the one in `/Applications`, prints its
path and version first and the number of scenarios executed last.

## Follow-up

- **Generated `.feature` E2E** awaits `arch-flow-gherkin` (step-implementation
  generator, currently blocked). Wiring is a drop-in against the same
  `flows.json` once it lands; the vitest happy-path suites hold the line until
  then.
- **Verification preferences** endpoints (`GET`/`PUT /verification/preferences/`)
  appear in the `auth.step_up_verification` flow but are not yet surfaced on
  `AuthApi` (the pair covers the challenge write-path; preferences are optional
  CRUD).
- **`TotpManager`'s disable dialog** ships authenticator-code and backup-code
  disable only; SMS-based disable (`_TOTPDisableByOTP`, needs
  `totpDisableOtpRequest` wired to a code-request step first) is a follow-up.
- **`PasswordChangePanel`** renders `"password"`/`"email"`/`"phone"` tabs from
  `usePasswordMethods()`; a `"totp"` entry is informational only — the
  headless `PasswordChange` flow's OTP channel is email/phone-only, so there
  is no verification path for it to drive yet.
- **Console menu entries follow no door** — the screens state "off" (see
  Server doors), but `admin.*` nav entries stay in the menu: `NavEntry` has no
  capability condition yet. Hiding them needs a `@stapel/core` nav field.
- **`exchangeLoginGrant` is typed `AuthResponse`** — with
  `login.grant_existing_accounts: "step_up"` the server answers a
  `TOTP_REQUIRED` challenge instead; widening the return type is a breaking
  change for its callers (workspaces-react's invite flow).

## Status

**NOT released** — Opus-authored first instance; awaits independent adversarial
review of the pair (fable) before any npm publish (no-Fable protocol).
