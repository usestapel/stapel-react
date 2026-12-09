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
| Authenticator change (instant) §9 | `createAuthenticatorChangeFlow` | `<AuthenticatorChange>` | **full** (delayed = CRUD hooks) |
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

Queries: `useCapabilities`, `useMe`, `useSecurityStatus`, `usePasswordMethods`,
`useSessions`, `usePasskeys`, `useAuditLog`, `useDelayedChangeStatus`,
`useSsoLookup`. Mutations (with invalidation): `useLogout`, `useRevokeSession`,
`useRevokeOtherSessions`, `useConfirmSession`, `useRemovePasskey`,
`useDisableTotp`, `useCancelDelayedChange`. Keys are namespaced under `["auth"]`
(`authQueryKeys`).

## Session & persist policy

`AuthSession` (via `createAuthRuntime`) holds `{ user, tokens, status }`,
exposes `getAccessToken` / `onAuthRefresh` wired into the client, and rotates
the refresh token on 401. `error.401.refresh_revoked` → `onTeardown("revoked")`
(hard logout); any other refresh failure → `"expired"`; explicit
`logout()` → `"logout"`. A recursion guard ensures the refresh request's own
401 does not re-enter refresh. Session persists `{ user, tokens }` to core's
`PersistStorage` (IndexedDB→localStorage) under `stapel-auth:session`; query
cache persistence is per-user via core's `setPersistUser` — call
`purgePersistedCache()` from `onTeardown` for GDPR-grade logout.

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
  from `capabilities().otp.{email,phone}_code_length` (fallback 6 for a
  pre-0.6.0 backend), never from a constant here; since stapel-auth 0.25.2 that
  number is the width the server ACTUALLY issues, so a stand with mocked OTP
  delivery reports its mock code's width and the panel follows with no change on
  this side. `capabilities().login.{email,phone}_mock` is the second: a mocked
  channel gets a hint on the code step saying nothing was really sent
  (`auth.otp.mock_delivery`). Mock is transparency, never a gate — the tab stays
  as available as its `AUTH_*_LOGIN` axis says, and the configured code itself is
  never rendered.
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
    `<SecuritySettings/>`;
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

  **Pending and the host's retries.** A gated panel renders nothing until the
  first answer. Waiting for `status === "error"` would hold it empty until the
  host QueryClient's retries run out (~7 s with TanStack's default 3 retries
  and exponential backoff). So the verdict opens on the first failed attempt
  (`failureCount > 0`) and the shared capabilities query keeps its retries for
  every other reader; a later successful retry still wins. Turning retries off
  for the capabilities query itself was rejected: it would change how the
  sign-in panel and every other reader react to a transient failure.
- **`<AccountMenu/>`** (`default/AccountMenu.tsx`) — the top-bar account control
  (identity line, "Account" when `onOpen` is given, sign-out). It is the pair's
  shell embed `auth.account_menu` (`src/nav/manifest.ts` `navEmbeds`:
  `topbar.end`, member, order 90, opens `account.root`), so a scaffolded shell
  places it from the manifest. Renders nothing signed out.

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
