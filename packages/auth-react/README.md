# @stapel/auth-react

The **headless** React flow pair for [stapel-auth](../../../docs/reference/auth-sa.md)
(frontend-standard §2). Business + state only — **zero visual opinion**. Every
flow is a typed state machine; every headless component is a render prop. You
bring the markup and design; auth-react brings the auth journeys, the token
seam, and the flagship step-up verification flow.

Built entirely on [`@stapel/core`](../core): typed client + error envelope,
verification-403 interception, token refresh seam, TanStack Query layer, i18n
engine, and the analytics facade.

## Install

```
pnpm add @stapel/auth-react @stapel/core @tanstack/react-query react
```

The headless surface above (flows, `AuthProvider`, `createAuthRuntime`, the
render-prop components) has **zero UI dependency** — it works under any
renderer (MUI, Chakra, plain HTML/CSS) on React `>=19`. `antd` (6), `@stapel/tokens` and
`@stapel/tokens-antd` are declared as **optional** peer dependencies
(`peerDependenciesMeta`); npm/pnpm/yarn won't require or warn about them
unless you actually import the default skin below.

### Optional: the default AntD skin

```
pnpm add antd @stapel/tokens @stapel/tokens-antd
```

```tsx
import { AuthPanel } from "@stapel/auth-react/default";
```

`@stapel/auth-react/default` is a separate subpath entry (§54 pilot skin) —
importing it is the opt-in that pulls `antd` + `@stapel/tokens-antd` into your
bundle. The main `@stapel/auth-react` entry never imports from `./default`,
so consumers who bring their own visuals (or another design system) never pay
for AntD.

## Wire the app once

`createAuthRuntime` is the single place the flagship seams are connected: it
builds a `StapelClient` whose token refresh comes from the session and whose
`onVerificationChallenge` is the verification controller. Hand that client to
ONE `<StapelProvider>` (core's config + query + i18n composed — slim wave
§21/S4) and nest `<AuthProvider>` inside it.

```tsx
import { createStapelQueryClient, createI18n, StapelProvider } from "@stapel/core";
import {
  createAuthRuntime,
  AuthProvider,
  VerificationChallenge,
  registerAuthI18n,
} from "@stapel/auth-react";

const query = createStapelQueryClient({ cacheVersion: "0.1.0" });
const runtime = createAuthRuntime({
  baseUrl: "/auth/api/v1",
  // cookieMode: true,          // httponly JWT cookies instead of bearer
  onTeardown: (reason) => {     // auth-sa.md §19.3
    void query.purgePersistedCache();
  },
  // Session-lost policy (frontend-core-architecture-v2 §43.1): the HOST
  // decides — login redirect or anonymous auto-login — and resolves the
  // choice from ITS discovery config (e.g. `capabilities()`), never
  // hardcoded in the framework.
  onSessionLost: (reason) => {
    location.assign(reason === "revoked" ? "/sign-in?session_revoked=1" : "/sign-in");
    // …or, when the guest axis is on: void api.anonymous(deviceId);
  },
});

const i18n = createI18n({ locale: "en" });
registerAuthI18n(i18n); // auth-react's key bundle → core's engine

export function Root({ children }: { children: React.ReactNode }) {
  return (
    <StapelProvider client={runtime.client} queryRuntime={query} i18n={i18n} analytics={analytics}>
      <AuthProvider runtime={runtime}>
        {children}
        {/* Mount ONCE — renders your step-up modal on demand */}
        <VerificationChallenge>
          {({ state, chooseFactor, submitCode, cancel }) => (
            <YourModal open={state.step !== "idle"} onClose={cancel}>
              {/* render state.challenge.factors → chooseFactor(f) → submitCode({code}) */}
            </YourModal>
          )}
        </VerificationChallenge>
      </AuthProvider>
    </StapelProvider>
  );
}
```

### Auto-anonymous: a guest account nobody was asked about

`POST /anonymous/` has always been there, and `createAnonymousFlow` drives it
from a button. On a marketplace the button is the wrong shape: a stranger
cannot evaluate a "continue as guest" tier, and there is no tier — a signed-in
guest sees the same catalogue as everyone else. What they actually want is to
save the listing they are looking at. So the account is minted BY that act,
and they are never asked.

```tsx
import { LISTINGS_ELEVATION_ACTIONS } from "@stapel/listings-react";
import { CHAT_ELEVATION_ACTIONS } from "@stapel/chat-react";
import { ElevationProvider } from "@stapel/core";

const runtime = createAuthRuntime({
  baseUrl: "/auth/api/v1",
  // THE AXIS. Which acts may mint is a product judgement, so it is required
  // rather than defaulted — resolve it from your own config.
  autoAnonymous: {
    actions: [
      LISTINGS_ELEVATION_ACTIONS.favorite,
      CHAT_ELEVATION_ACTIONS.startDirect,
    ],
  },
});

// Hand the seam down; every gated control reads it through core.
<ElevationProvider source={runtime.elevation}>…</ElevationProvider>
```

Omit `autoAnonymous` and `runtime.elevation` is `null` — no minting, no
behaviour change anywhere.

Four things it guarantees, because each is a way this goes wrong in
production:

- **Never on render.** Nothing mints on mount; `Elevation.run` is the only
  path, and a control calls it from a handler. Otherwise every crawler costs a
  User row and every metric is skewed.
- **One account per visitor.** An identity the session already holds
  short-circuits before any request; concurrent presses share one in-flight
  mint; and a `device_id` persisted in the runtime's storage lets the server
  return the SAME guest after a reload instead of abandoning the first one
  along with everything they saved.
- **A failed mint is not a silent no-op.** It rejects, and the write that was
  waiting on it never goes out. `AUTH_ANONYMOUS` closed server-side surfaces
  as a failed action, not as nothing happening.
- **The mandate is untouched.** A minted guest is `is_anonymous`, so the
  session status is `"anonymous"` and every act the host did not name keeps
  its wall for the same person in the same session.

One thing the host still owns: an elevated guest must be able to come BACK to
what they made. If your route gate admits only members, the guest who messaged
a seller can never read the reply — gate their own surfaces on "holds a
session" rather than "holds a mandate".

### The session substrate underneath (frontend-core-architecture-v2 §43)

`createAuthRuntime` builds on `@stapel/core`'s `createSessionManager`: auth
owns the **tokens** and the refresh HTTP call; the core `SessionManager` owns
the **lifecycle** — three-state status (`authenticated | anonymous |
unauthenticated`, guest sessions map from `user.is_anonymous`), single-flight
refresh (N concurrent 401s → ONE refresh call), the
`session:refreshed`/`session:lost`/`session:logout` events, the logout-hook
registry, and the per-session encryption key `createRepository` uses. Reach
it via `runtime.session.getSessionManager()` — e.g. for another module to
`registerLogoutHook(fn)` without depending on auth-react. `logout()` runs
EVERY registered hook (auth-react's own state/storage cleanup is registered
the same way); the refresh call itself rides a dedicated client without the
`onAuthRefresh` seam, so a failing refresh can never re-enter itself.

### The `status`/`user` invariant

`useAuthSessionState()` (and `session.getState()`) return `{ user, tokens,
status }`. **`status === "authenticated"` is guaranteed unreachable while
`user === null`** — a `ProtectedRoute` that checks BOTH (the correct check)
can rely on them never disagreeing:

```tsx
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { status, user } = useAuthSessionState();
  if (status !== "authenticated" || !user) return <Redirect to="/login" />;
  return children;
}
```

This wasn't always true. A bare token pair (a QR `login_request` fulfilment,
or a bearer-mode bootstrap probe discovering a cookie-minted session — see
below) used to be able to settle `status: "authenticated"` before a `user`
was ever resolved, because `setTokens()` hand-set `status` independently of
whether it actually knew who the tokens belonged to. Two things fixed it,
together (owner incident, 2026-07-20):

1. **`status` is derived, never hand-set.** Every state transition computes
   `status` from `user`/`tokens` — there is no code path left that can
   construct `{ status: "authenticated", user: null }`.
2. **A bare token pair resolves its user before settling.** `setTokens()`
   calls `me()` (via the seam-free refresh client — safe to call from
   inside a refresh) when it doesn't already know the user, and only then
   marks the session authenticated. If that resolution fails (network error,
   the tokens turned out to be dead), the tokens are cleared and the session
   settles unauthenticated instead — never a dangling, unconfirmed
   "authenticated" session.

### The bootstrap probe & `bootstrapProbe` (bearer-mode hosts)

Redirect-based logins — a `session_share` QR scan, a magic-link click, an SSO
or OAuth callback — mint fresh httponly JWT cookies via a plain HTTP
redirect, entirely outside this runtime. On a cold load with nothing
persisted locally, the ONLY way to discover that session is to actually
attempt the refresh call and see whether the browser's cookie jar carries a
live refresh cookie — that attempt is the **bootstrap probe**.

In `cookieMode: true` (the default) this always happens — there is no other
way to bootstrap a cookie-mode session at all. In `cookieMode: false`
(bearer/header mode — native/mobile apps, or a web host that opted out of
cookies), it used to never happen: no local bearer token meant an immediate,
silent "anonymous", even when a QR scan had just minted a perfectly valid
cookie session moments earlier. `bootstrapProbe` controls this for bearer
mode:

```tsx
const runtime = createAuthRuntime({
  baseUrl: "/auth/api/v1",
  cookieMode: false,
  bootstrapProbe: "auto", // default — see below
});
```

- **`"auto"`** (default): probes when `cookieMode` is `true`, OR — in bearer
  mode — when the non-httponly `stapel_auth_hint` cookie is present (a plain
  `document.cookie` check; `stapel-auth` sets this cookie alongside every
  httponly refresh cookie it mints, specifically so a bearer host can tell
  "a cookie session might exist" apart from "there was never one" without
  paying a network round trip on every cold load).
- **`"always"`**: probes bearer mode unconditionally, hint cookie or not —
  for backends that don't set it.
- **`"off"`**: never probes bearer mode (the historical behavior). Logs a
  one-time `console.warn` so this coverage gap can't silently recur — set
  this only if you're certain your host never touches a redirect-based
  login flow.

A successful probe adopts the discovered session through the same path a
normal token refresh uses — `isAuthenticated` flips true, tokens are in
memory (bearer mode still never persists them to storage; this is
discovery-and-adopt, not a new persistence path). A failed probe (no cookie,
expired, or a network error) settles quietly to anonymous — never a thrown
exception, never a false "session expired" banner on a visitor who was never
signed in.

The `queryRuntime` / `i18n` props are escape hatches: this host needs
`query.purgePersistedCache()` in `onTeardown` and registers the pair's i18n
bundle at module scope, so it creates both and hands them in. A host that
needs neither passes just `client` (+ optional `cacheVersion` / `locale`).
The individual providers (`StapelConfigProvider`, TanStack's
`QueryClientProvider`, `I18nProvider`) remain exported for bespoke
composition — `<StapelProvider>` is composition, not deprecation.

## Use a headless component

```tsx
import { PasswordlessLogin } from "@stapel/auth-react";
import { useT } from "@stapel/core";

function SignIn() {
  const t = useT();
  return (
    <PasswordlessLogin>
      {({ state, requestCode, submitCode, resend, continueSignedIn, signOut }) => {
        if (state.step === "codeSent" || state.step === "codeError")
          return (
            <CodeForm
              hint={t("auth.otp.sent_to", { target: state.target })}
              error={state.step === "codeError" ? t(state.error.code, state.error.params) : null}
              onSubmit={submitCode}
              onResend={() => resend()}
            />
          );
        if (state.step === "alreadySignedIn")
          return (
            <SignedInAs user={state.user} mismatch={state.mismatch} onContinue={continueSignedIn} onSignOut={signOut} />
          );
        if (state.step === "authenticated" || state.step === "continued")
          return <Redirect to="/app" />;
        return <EmailForm onSubmit={(email) => requestCode("email", email)} />;
      }}
    </PasswordlessLogin>
  );
}
```

### Confirming the contact after a sign-up

The default `<AuthPanel>` follows a sign-up with a password with a code to the
contact, unless the server is older than stapel-auth 0.58.0 or sends no codes to
it. The person can put it off with "Not now". `onAuthenticated`, or the return
path, follows either way, once, also after a reload. Leave the page from there: a
redirect of your own on the session's status comes before the step, because the
account is signed in by then.

`<PasswordRegister>` asks for no code. In your own skin, name the contact once the
sign-up is done and draw the step:

```tsx
import { PasswordRegister, contactToConfirm, useCapabilities, useContactConfirm } from "@stapel/auth-react";
import type { ContactToConfirm } from "@stapel/auth-react";

function ConfirmStep({ contact, onDone }: { contact: ContactToConfirm; onDone: () => void }) {
  // Sends the first code at once.
  const confirm = useContactConfirm(contact.channel, { sendTo: contact.value });
  const { step } = confirm.state;
  useEffect(() => {
    if (step === "confirmed") onDone();
  }, [step, onDone]);
  if (step === "sessionEnded") return <SignInAgain onPress={confirm.signInAgain} />;
  return (
    <>
      {confirm.onCodeStep ? (
        <CodeForm onSubmit={confirm.submitCode} onResend={confirm.resend} onChangeAddress={confirm.restart} />
      ) : (
        <AddressForm initial={contact.value} onSubmit={confirm.requestCode} />
      )}
      <NotNow onPress={onDone} />
    </>
  );
}

function SignUp({ onDone }: { onDone: () => void }) {
  const capabilities = useCapabilities().data;
  return (
    <PasswordRegister>
      {({ state, register }) => {
        if (state.step !== "registered") return <SignUpForm onSubmit={register} />;
        const contact = contactToConfirm(state.result.user, capabilities);
        return contact ? <ConfirmStep contact={contact} onDone={onDone} /> : <Done onShown={onDone} />;
      }}
    </PasswordRegister>
  );
}
```

`confirm.error` is the refusal to show, `confirm.sendGate` the wait before another
code. Entering the code answers with a new session of the same account; the hook
gives it to `session.adopt()`. An answer that comes after the form is unmounted,
after a sign-out or while another account is signed in is ignored, so keep the form
mounted until `confirmed`.

## Panels the server does not offer

stapel-auth (0.55+) does not mount a door that is switched off, so its routes
answer 404. Panels over such a door read `capabilities()` first and stay out of
the way, and none of them sends its request where the door is off:

| Panel | Hidden where capabilities report |
|---|---|
| `<PasskeysManager/>` | `login.passkey: false` |
| `<TotpManager/>` | `mfa.totp: false` |
| `<PasswordChangePanel/>` | `password.management: false` |
| `<EmailChangePanel/>` | `login.email` and `registration.email` both false |
| `<PhoneChangePanel/>` | `login.phone` and `registration.phone` both false |
| `<QrDeviceLinkPanel/>` | `login.qr: false` |
| `<SsoOrgsPanel/>` | `login.sso` and `registration.sso` both false (says "SSO is off" instead) |
| `<AdminUsersPanel/>`, `<StaffRolesPanel/>`, `<AdminAuditPanel/>` | `admin.api: false` (says "This console is off" instead) |
| `<ServiceKeysPanel/>` | `admin.service_api_keys: false` (says "This console is off" instead) |

The console screens show their frame with a skeleton while capabilities load,
and open after 4 s without an answer.

`<SecuritySettings/>` follows: its password group goes with its panel, its
two-factor group when both TOTP and passkeys are off, its contact group when
both e-mail and phone are off, unless the session already knows that a contact was
removed: that is still said, without a button. A failed capabilities
read or a missing key keeps the panel — a server that does not send
`password.*` keeps the password panel. Until the first answer
`<SecuritySettings/>` shows its title and one placeholder, and a panel mounted on
its own shows a placeholder card that names nothing; `<QrDeviceLinkPanel/>` shows
nothing. The first failed read ends the wait.

The delayed contact change (the "No access to your old email?" entry inside the
two contact panels) works the other way round: it is shown only once a
capabilities answer read in this session reports it enabled, so a missing key or
a failed first read keeps it hidden. A later read that fails leaves it; an answer
that says "off" takes it away. A request already pending stays visible and cancellable.
The form sends a code to the new value and submits the two together.

A host with its own skin must use `useDelayedContactChange(channel)`: show the
entry and the form only while `available` (never while a request is pending),
show `pending` always, and state `refused` without a retry. Drive the form with
`useDelayedContactChangeRequest(channel, { onRequested, onUnavailable })`,
passing `reportRequestError` as `onUnavailable`: draw the value step or the code
step by `onCodeStep`, take the code while `canEnterCode`, and gate sending with
`sendGate`. Once a code was sent, keep the form open while `canContinue`: a
failed capabilities read does not end it, the server saying "off" does.
`schedule` says how to word the pending date: `"scheduled"` (the option is on,
or the backend does not report it) promises it, `"onHold"` (reported off) shows
none, `"unknown"` (capabilities not read) names the requested date without
promising it. The raw hooks (`useInitiateDelayedChange`,
`useCancelDelayedChange`, `useDelayedChangeStatus`) are not gated;
`useInitiateDelayedChange` sends no code and is deprecated.

The remaining keys stapel-auth 0.55.1 reports (`step_up.*`, `openid.*`,
`login.grant`, `login.grant_existing_accounts`, `login.legacy_token`,
`registration.password_deanonymizes`, `registration.closed_behavior`,
`registration.attribution`) hide no panel of this pair; they are typed on
`Capabilities` (`RegistrationClosedBehavior`, `GrantExistingAccounts`,
`StepUpCapabilities`, …) for host screens. The sign-in panel already orders its
methods by `methods[].placement` and `order`.

The default skin has no forgot-password screen. The `passwordReset` door
(`password.reset`) is for yours, and the gate is exported for any host screen.
The query hooks (`usePasskeys`, `useSsoOrgs`, …) are not gated: code that calls
them directly gates its own screen.

```tsx
import { AuthDoorGate, PasswordReset, useAuthDoor } from "@stapel/auth-react";

<AuthDoorGate door="passwordReset">
  <PasswordReset>{(bag) => <ForgotPasswordForm bag={bag} />}</PasswordReset>
</AuthDoorGate>;

const sso = useAuthDoor("sso"); // "pending" | "open" | "closed"
```

### Contact notices

The server says three things about an account's contacts and what confirming one
changed. The fields are absent on an older backend, and then nothing is shown.

- The contact just proven was listed in another account, unconfirmed, and was
  removed from it (`AuthResponse.contact_released_from_another_account`, or the
  query parameter of the same name after an OAuth redirect). The session raises
  it from every response given to `session.adopt()` and from the address on
  `restore()`, which takes the parameter off the address. It is kept until it is
  dismissed, across pages when the runtime has a `storage`.
  `<ContactReleasedNotice/>` from `@stapel/auth-react/default` or
  `useContactReleasedNotice()` shows it; the default security page has it. The
  default sign-in panel shows it before it leaves its page: `onAuthenticated`
  (or the panel's own redirect) runs once the person has dismissed it.
- A contact was removed from this account (`user.contacts_to_confirm`). The
  contact panels say so per kind and offer to add it again with a code, as they
  do for an account that never had one ("Add phone"). Your own
  skin reads `useContactsToConfirm(signedIn)` or `contactsToConfirm(user)`.
- The sign-in confirmed a contact for the first time and removed credentials set
  before that (`AuthResponse.credentials_removed`, e.g. `["password"]`, or the
  query parameter of the same name, comma-separated, after an OAuth, SSO or link
  sign-in). The server says it once. The session takes and keeps it exactly as
  the first notice. `<ContactReleasedNotice/>` draws it too, so a host that has
  that component on the page people land on, or uses the default sign-in panel or
  security page, mounts nothing more. The text is for `"password"` only: other
  kinds draw nothing, and `useCredentialsRemoved()` gives your own skin the
  list with its `dismiss()`. The list holds the documented kinds (`"password"`,
  `"passkeys"`, `"totp"`, `"oauth"`), each once; any other value, from an answer,
  the address or storage, is ignored, and a repeated parameter keeps the known
  values. Pass `onSetPassword` to
  `<ContactReleasedNotice/>` and `<AuthPanel/>` to add "Set a password": it
  dismisses the notice and calls you to open the place where a password is set
  (on the panel, instead of `onAuthenticated`). Without it the notice can only be
  dismissed. It also goes once `<PasswordChange>` has set a password.

A sign-in page in your own skin, or a route guard that leaves the sign-in page by
itself, holds its redirect while `useContactReleasedNotice().visible` or
`useCredentialsRemoved().credentials` has something your skin says; or it
renders the notice on the page people land on, with a `storage` configured so
that a full page load keeps it.

Adding a first contact, or confirming one, from settings keeps the current
account. The change routes need a current value to prove, so offer the change only
where there is one. For the rest use
`useContactConfirm(channel)` for the form, not `<PasswordlessLogin>`, which signs
in to whichever account the contact belongs to. When the session is over, or
another account is signed in by then, it ends in the step `sessionEnded`: say so
and offer `signInAgain` while it is there. A refresh that got no answer is an
ordinary error there, to be tried again.

Signing in to another account is the person's own step: a control that offers it
calls `session.logout()` first and requests the code after that. When a code is
requested or entered over a valid session, stapel-auth 0.58 answers 409
`error.409.already_signed_in`, whoever the contact belongs to, and the sign-in
screen offers that step itself: it says who is signed in, with "Continue" (the
way a sign-in leaves the page) and "Sign out" (back to the form, the contact
filled in). In your own skin that is the step `alreadySignedIn` of
`<PasswordlessLogin>` with `continueSignedIn()` and `signOut()`; `state.user` is
the account, read from `me/` when the session does not hold it. It is `null` until
then and without an answer: leave the name out. "Continue" reads `me/` each time
and needs its answer: without one the form comes back with the error. An account
that `state.user` did not name is put there and the step stays, so draw the name
again; the next "Continue" goes on as it. Draw no other way to sign in beside
that step. `state.mismatch` is `true` when the account is not shown to have the
contact that was entered as a verified one: say so, let a screen reader hear it, and keep the
initial focus off "Continue". The session may not change on "Continue", so leave the page in the
`onContinue` prop or on the step `continued`. An older server applies the code to the valid
session. A sign-in page shown because the session ran out needs no sign-out. With `bootstrapProbe: "off"` and the session
hint cookie present, a code sign-in over an expired session that can still be
refreshed counts as one over a valid session, so there too a host that offers
switching accounts signs out first.

A sign-in page that shares its `onSessionLost` handler with the rest of the app
should ignore the call while it is on screen: the stale session can end in the
middle of a sign-in, just before the request is repeated without it.

## What the server offers, before the form

The sign-in methods and the code lengths come from one public request,
`GET capabilities/`. `<AuthProvider>` sends it as it mounts, and every widget reads
that answer: a form opened later is there at once. The answer belongs to the
server, not to an account or a language, so it is not asked for again on a sign-in,
a sign-out or another locale; after five minutes a newly mounted widget reads it
again in the background.

| | What is on the screen |
|---|---|
| no answer yet | a placeholder of the form's shape: no field, no method, no code cell |
| the read failed, or 15 s without an answer | a message with "Try again"; it is repeated by itself after 1, 2, 4 … 60 s (a request without an answer may still be answered until it is 45 s old; the pause starts then), when the network returns and when the tab is looked at, while a form is on the screen |
| an answer | the form; a later read that fails or changes something does not touch a form somebody has pressed or typed in, nor a settings card somebody has started in |

The answer is kept beside your `QueryClient`, with the runtime. A host that calls
`queryClient.clear()` at a sign-out or a lost session has the sign-in form at once,
without another request, and a read that was on its way is taken up. Create the
runtime once: another one reads for itself. What you set in the client's
`defaultOptions.queries` (`throwOnError`, `suspense`, `retry` …) does not change
this query.

To force a fresh read, invalidate the query; clearing or removing it does not:

```ts
void queryClient.invalidateQueries({ queryKey: authQueryKeys.capabilities() });
```

It is read again at once where a widget that needs it is mounted, otherwise by the
next one. In the pause after a failed read nothing is asked, whoever asks and
whatever the host clears; only "Try again" (`retry()` of `useCapabilitiesGate`), the
network returning and the tab being looked at end the pause. A request without an answer
is ended before its 45 s by "Try again" alone. An invalidation inside
the pause is not repeated when it ends: the next look at the tab or the next widget
that mounts reads again.

An answer without `login`, `registration` or a list of `methods` is a failed read.

The number of cells belongs to the code: `code_length` in the answer that sent it
(stapel-auth 0.59+), else the capabilities. It changes with the next code only.

A host that has the document already hands it in, and the first frame has the form:

```tsx
const saved = JSON.parse(localStorage.getItem("capabilities") ?? "null");
const runtime = createAuthRuntime({
  baseUrl: "/auth/api/v1",
  // `readAt`: no form asks again within five minutes of it. Left out, the
  // document is drawn at once and read again in the background.
  capabilities: { initial: saved?.document, readAt: saved?.readAt },
});
```

The delayed contact change alone waits for an answer read in this session, and asks
for it until there is one. A later read that fails does not take it away.

A server that renders the page passes the document the same way; the provider sends
no request there. `capabilities: { read: "demand" }` leaves the request to the first
widget that needs it, for an app that seldom shows one. The provider reads through
the nearest `QueryClientProvider`; without one above it, the first widget does.

## A sign-in page in any skin

The antd `AuthPanel` is one rendering of rules the root exports, so a page
written in Tailwind (or anything else) behaves the same:

```tsx
import {
  PasswordlessLogin, computeZones, enabledChannels, useCapabilitiesGate,
  otpStage, useCodeLength, useOtpChannel, useResendCooldown, useOtpCodeEntry,
} from "@stapel/auth-react";

const gate = useCapabilitiesGate();
if (gate.state === "loading") return <FormSkeleton />;        // yours: no field, no method
if (gate.state === "failed") return <Failed onRetry={gate.retry} />; // repeated by itself too
const caps = gate.document;
const zones = computeZones(enabledChannels(caps.login), caps.methods);
// zones.main → tabs, zones.bottom → icon row, zones.overflow → "more ways"

<PasswordlessLogin>
  {(bag) => {
    const stage = otpStage(bag.state); // identifier | code | totp | passwordChange | mfaEnroll | alreadySignedIn | authenticated
    // stage.kind === "code": { target, codeLength, error, submitting, resendAfter }
  }}
</PasswordlessLogin>;

// In a component mounted for one code:
const length = useCodeLength("phone", stage.codeLength); // undefined → draw no field yet
const info = useOtpChannel("phone");          // codeLength, mockDelivery, labelKey, placeholderKey, inputMode
const wait = useResendCooldown(resendAfter);  // { secondsLeft, canResend, gate, restart }
const entry = useOtpCodeEntry({ length, error, submitting, onSubmit });
```

`useResendCooldown` starts from the SERVER's `resend_cooldown_seconds` (30 only
for a backend that sends none) and hands back a gate whose reason is
`auth.ui.resend_in` — keep the control's label stable and state the wait.
`useOtpCodeEntry` submits once when every cell is filled and re-arms on a fresh
error, which also clears the field (`onCleared` to refocus).

A host that passes `onAuthenticated` and returns people to where they came from
puts the value of the address through `safeNextPath` and goes to its result:

```tsx
import { safeNextPath } from "@stapel/auth-react";

const next = new URLSearchParams(window.location.search).get("next");
<AuthPanel onAuthenticated={() => navigate(safeNextPath(next) ?? "/app")} />;
```

## Phone numbers

Every phone field of the default skin takes a number in any common format and
sends E.164; the `+` and the dial code are supplied. Name the country national
numbers belong to:

```tsx
const runtime = createAuthRuntime({
  baseUrl: "/auth/api",
  phone: { defaultCountry: "DE" },
});
```

Without `defaultCountry` the field asks `phone.lookup` (the options of
`usePhoneCountryDefault`, off unless `enabled`), then falls back to the browser
locale's region, then to a bare `+`.

With your own markup, take the same logic from the opt-in subpath. It carries
phone-number metadata (`libphonenumber-js`, about 35 KB brotli); the root entry
does not.

```tsx
import { usePhoneCountry, usePhoneEntry } from "@stapel/auth-react/phone";

const phone = usePhoneEntry({ country: usePhoneCountry(), value, onChange });
<input {...phone.input} />; // onChange receives E.164, "" while empty
```

`phoneProblem(e164)` answers `null`, `"incomplete"`, `"too_long"` or
`"invalid"`, by length only. `isKnownPhone(e164)` is `false` for a possible
number the bundled metadata does not know: warn, but let it be sent. Digits
without a `+` are read in the default country first, then as an international
number; another country's code is accepted pasted or autofilled, not typed.
For digits that would be a number abroad, `phone.suggestion` holds
`{ e164, formatted, accept }`: ask, and call `accept` only when told to.
`onChange` gets a note second, `{ mayLackPlus, suggested }`; `mayLackPlus` is
`true` where a refusal is better worded "start with +" than "too many digits".
`phone.switched` changes when an edit changes the dial code: announce it. Undo
does nothing in the field. The full behaviour is specified in MODULE.md, "Phone
and one-time-code entry".

## The look of the code cells

The default skin draws one-time-code cells in the host's theme, large enough to
tap. To change them:

- set `--stapel-auth-code-cell-*` custom properties (width, height, gap, radius,
  font size, border, colours), or style `.stapel-auth-code-cell`;
- or draw every code field with antd's own `Input.OTP`:

```ts
const runtime = createAuthRuntime({
  baseUrl: "/auth/api",
  codeCells: "antd",
});
```

antd's cells are about as wide as a digit and do less on retyping, pasting and input
methods. The names, the defaults and that list are in `MODULE.md`, "Restyling the
code cells".

## Where a sign-up came from

An advertising click identifier is read off the LANDING URL — minutes and
several navigations before any auth screen exists — so only the host can hold
it. Hand it to `<AuthPanel attribution>` and it reaches every door of the panel
that can register an account:

```tsx
<AuthPanel attribution={capturedOnLanding} />
```

```ts
// what the host captured, straight off the landing URL
const capturedOnLanding = {
  click_id: params.get("yclid") ?? "",
  click_id_type: "yclid",          // gclid|gbraid|wbraid|yclid|fbclid|ttclid
  captured_at: new Date().toISOString(),
  utm: { source: "yandex", medium: "cpc" },
};
```

Two doors, two channels, because the wire gives them no choice:

- **email / phone** — the object rides the BODY of the verify call, which is
  the request that registers on that channel.
- **OAuth** — the redirect has no body, so the same object is written onto the
  authorize address as the flat query stapel-auth's `attribution_from_query()`
  reads (`click_id`, `click_id_type`, `captured_at`, `utm_source` …). The
  server parks it in the flow state the callback already opens, so the
  identifier never travels through the provider and the browser never
  re-presents it.

Pass a **function** instead of an object for a capture that is itself still
landing when the screen mounts. It is read when the door is built: at submit
for the verify call, at render for the OAuth `<a href>`, which has to be
complete before it can be clicked.

The click identifier is **optional**, as long as `utm.source` names the
channel — an email campaign or a price aggregator puts no click id on the URL
at all, and a click-id-only record reports every one of those accounts as
direct traffic. What the server refuses (`error.400.attribution_invalid`) is an
identifier with no type, a type naming no identifier, and a record carrying
neither.

Building the address yourself instead? `attributionQuery(attribution)` is the
same flattening, and `authUrls(base).oauthAuthorize(provider, { redirect_uri,
params })` writes it — `redirect_uri` stays first and cannot be displaced from
`params`.

Nothing here is invented by this pair, and none of it is a login concern: the
server stores the record only when the call REGISTERS, and ignores it on a
sign-in.

## Rendering a flow error

Every flow error state carries a `FlowError` (`{ code, params, status,
message, language }`) — `code` is a backend `localizable_error` key,
`params` feed `{param}` interpolation. **Don't** hand-roll
`bundle[code] ?? code`: use core's `useFormatFlowError()`, which chains
1) your i18n bundle's translation for `code` (interpolated), 2) the
backend's own `message` text (ONLY when its `language` matches the host's
current locale — never an off-locale string), 3) the raw `code` as the
last resort:

```tsx
import { useFormatFlowError } from "@stapel/core";

function OtpError({ error }: { error: FlowError }) {
  const formatError = useFormatFlowError();
  return <Alert type="error" message={formatError(error)} />;
}
```

The default skin (`@stapel/auth-react/default`) already renders every
inline error this way — nothing to wire yourself if you use `<AuthPanel/>`.

auth-react ships an English fallback bundle (`registerAuthI18n`) covering
both its UI keys and the auth-sa.md error codes, so `formatError`'s bundle
step always has an en floor to fall back on.

### Russian locale — one line to register (opt-in subpath)

auth-react ships a COMPLETE `ru` bundle (`authI18nBundleRu`/
`registerAuthI18nRu`) — every UI key hand-translated, every backend error
code generated from stapel-auth's own `translations/errors.ru.json` catalog
(`pnpm gen:errors`, drift-gated). It's a separate subpath so it never bloats
the main entry (size-limit gated — the locale stays out of hosts that don't
register it), but registering it is exactly ONE extra line:

```tsx
import { registerAuthI18nRu } from "@stapel/auth-react/i18n/ru";

registerAuthI18n(i18n);      // en floor + polish (always register this first)
registerAuthI18nRu(i18n);    // ← the one line: full ru locale, backend + UI copy
await i18n.setLocale("ru");  // live switch; a missing key degrades to English, never a raw key
```

Register your own bundle AFTER the pair's to override any key — registration
order is override priority (last registered wins per key).

### Spanish locale (opt-in subpath — backend errors today, UI copy later)

The `es` bundle ships as its own subpath on the same terms as `ru`, with one
difference stated up front: **it translates the 127 backend error codes, not
the pair's own UI copy.** `registerAuthI18nEs` registers the en floor UNDER the
Spanish texts, so a Spanish-speaking user reads Spanish error messages and
English UI copy — never a raw key.

```tsx
import { registerAuthI18nEs } from "@stapel/auth-react/i18n/es";

registerAuthI18n(i18n);      // en floor + polish
registerAuthI18nEs(i18n);    // es locale (generated from the backend catalog)
await i18n.setLocale("es");    // live switch; untranslated UI keys read English
```

Error texts are generated from stapel-auth's `translations/errors.es.json`
catalog (`pnpm gen:errors`, drift-gated) and are complete over the error
registry by construction. The coverage boundary is asserted in
`test/i18nEs.test.ts`; when hand-written Spanish UI copy lands, it lands
additively — this subpath and `authI18nBundleEs` keep their names.

## Shadcn mode (frontend-standard §7)

Every headless component is app-layer by definition — copy it into your repo
and own it while keeping `api/`/`model/`/`flows/` as a dependency. Visual
divergence never forks the package.

See **[MODULE.md](./MODULE.md)** for the full flow/hook catalogue, extension
points, and the WebAuthn binding contract (passkeys work out of the box — the
browser ceremony is built in; `webauthnCreate`/`webauthnGet` override it).
