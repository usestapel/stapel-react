/**
 * Wire types for the stapel-auth HTTP contract — **derived from the generated
 * OpenAPI surface**, not hand-maintained (frontend-standard §2/§3).
 *
 * The single source of truth is `components["schemas"]` from this pair's own
 * package-LOCAL generated schema (`./generated/schema.js`, produced by
 * `pnpm gen:api` from stapel-auth's OWN `docs/schema.json` — the §17-native
 * per-module contract, not the unified monolith). This module is a thin
 * *adapter* over that surface: it re-exports the generated schemas under the names the pair uses
 * and applies four small, documented corrections where drf-spectacular +
 * openapi-typescript under-describe the runtime contract:
 *
 *  1. **Enum-discriminant repair.** openapi-typescript flattens an enum-valued
 *     property to the *schema name* (`status: "AuthResponse"`), while the real
 *     runtime values live in the sibling `*StatusEnum`. We re-attach the enum so
 *     discriminated unions (the login `oneOf`) narrow correctly.
 *  2. **Array element typing.** A few `unknown[]` payloads (verification
 *     `factors`, TOTP `backup_codes`) carry a known element type at runtime.
 *  3. **Present-but-optional.** `VerificationInitiate` always returns `data`;
 *     the generator marks it optional.
 *  4. **Untyped-string literal repair.** `AuthMethodInfo.placement`/
 *     `.interaction` are plain `string` in the generated surface — the
 *     backend declares them without an OpenAPI `enum` (prose-only in the
 *     description), so openapi-typescript can't narrow them. `ChannelPlacement`/
 *     `ChannelInteraction` re-declare the concrete literal unions stapel-auth's
 *     `AuthMethodInfo` docstring specifies (`"main"|"overflow"|"bottom"`,
 *     `"inline"|"modal"|"redirect"`).
 *
 * Everything the generated surface already describes cleanly is a *direct*
 * alias — no parallel definitions. Only genuinely un-generated shapes remain
 * hand-authored, each flagged with WHY the codegen does not cover it.
 */
import type { components } from "./generated/schema.js";

/** The generated schema table — the one source of truth for wire shapes. */
type Schemas = components["schemas"];

// ── Identity & session ───────────────────────────────────────────────────────

/** Result status of any flow that ends in a session. */
export type AuthStatus = Schemas["AuthResponseStatusEnum"];

/** The authenticated principal. */
export type StapelUser = Omit<Schemas["User"], "contacts_to_confirm"> & {
  /**
   * Contacts removed from this account that it has to confirm again. Absent on
   * stapel-auth 0.57. Read it through `contactsToConfirm`.
   */
  readonly contacts_to_confirm?: readonly OtpChannel[];
  /** In the answer of `me/`: the id of the session that asked. A server may not send it. */
  readonly session_id?: string;
};

/** Access/refresh JWT pair returned in the body (also set as cookies). */
export type AuthTokens = Schemas["TokenPairResponse"];

/**
 * Returned by every flow that results in a session.
 *
 * ADAPTER (1): the generated `AuthResponse.status` is the flattened literal
 * `"AuthResponse"`; the real values are in `AuthResponseStatusEnum`.
 */
export type AuthResponse = Omit<Schemas["AuthResponse"], "status" | "user"> & {
  readonly status: AuthStatus;
  readonly user: StapelUser;
  /**
   * The contact just proven was removed from another account, where it was
   * unconfirmed. Absent on an older backend.
   */
  readonly contact_released_from_another_account?: boolean;
  /**
   * Credentials set before the contact was confirmed that this sign-in removed
   * (`"password"`, `"passkeys"`, `"totp"`, `"oauth"`). Absent when there were none.
   * Sent once; the session keeps it (`useCredentialsRemoved`).
   */
  readonly credentials_removed?: readonly string[] | null;
};

/**
 * Returned instead of `AuthResponse` when the account has TOTP enabled.
 *
 * ADAPTER (1): re-attach the `"TOTP_REQUIRED"` discriminant so the login union
 * narrows on it.
 */
export type TOTPChallengeResponse = Omit<
  Schemas["TOTPChallengeResponse"],
  "status"
> & {
  readonly status: Schemas["TOTPChallengeResponseStatusEnum"];
};

/**
 * Which first-login step an org-provisioned account still owes
 * (org-program §C2): `"password_change"` → `POST /password/forced-change/`,
 * `"mfa_enroll"` → `POST /mfa/enroll/exchange/` for a limited enroll session.
 */
export type FirstLoginRequires = Schemas["RequiresEnum"];

/**
 * Returned instead of `AuthResponse` when an org-provisioned account's
 * first-login policy flag is up (stapel-auth ≥0.12.0, org-program §C2):
 * credentials were correct, but a first-login step (forced password change /
 * MFA enrollment) must be completed before a session is issued.
 *
 * ADAPTER (1): re-attach the `"FIRST_LOGIN_REQUIRED"` discriminant so the
 * login union narrows on it.
 */
export type FirstLoginChallengeResponse = Omit<
  Schemas["FirstLoginChallengeResponse"],
  "status"
> & {
  readonly status: Schemas["FirstLoginChallengeResponseStatusEnum"];
};

/**
 * The `oneOf` login union (discriminator: `status`). Narrow with
 * {@link isTotpChallenge} / {@link isFirstLoginChallenge}.
 */
export type LoginResponse =
  | AuthResponse
  | TOTPChallengeResponse
  | FirstLoginChallengeResponse;

/** Narrowing helper for the login union. */
export function isTotpChallenge(r: LoginResponse): r is TOTPChallengeResponse {
  return r.status === "TOTP_REQUIRED";
}

/** Narrowing helper for the login union's first-login intermediate. */
export function isFirstLoginChallenge(
  r: LoginResponse
): r is FirstLoginChallengeResponse {
  return r.status === "FIRST_LOGIN_REQUIRED";
}

/**
 * `POST /mfa/enroll/exchange/`'s 200 body (stapel-auth ≥0.12.0): a limited
 * enroll-only session — access token ONLY (deliberately no refresh: a
 * refresh would mint a claim-free full token, silently escalating the
 * limited session). Only TOTP setup/confirm, passkey registration and
 * logout are allowed until a strong factor is activated; activating one
 * returns the full-session `tokens` pair from the confirm/complete endpoint
 * itself.
 *
 * ADAPTER (1): re-attach the `"MFA_ENROLL_SESSION"` discriminant.
 */
export type MfaEnrollSessionResponse = Omit<
  Schemas["MfaEnrollSessionResponse"],
  "status"
> & {
  readonly status: Schemas["MfaEnrollSessionResponseStatusEnum"];
};

/** `{ message, target }` — target is the masked destination to display. The
 * answer to every request for a code. */
export type OtpRequestResponse = Schemas["OtpSentResponse"] & {
  /** Digits in the code just sent (stapel-auth ≥0.59). */
  readonly code_length?: number;
};

/** Simple `{ status }` envelope returned by several mutations. */
export type StatusResponse = Schemas["SimpleStatusResponse"];

/**
 * `GET /jwt/status/` 200 (stapel-auth 0.43.0) — what the caller's own tokens
 * say about themselves. `AllowAny`: it decodes what was presented, mints
 * nothing and refreshes nothing, so it is safe to ask before a session exists.
 *
 * `profile` is an OPEN object on purpose — its shape is the deployment's, set
 * by the swappable `USERS_PROFILE_PRESENTER` — so a reader narrows it itself
 * rather than trusting a shape this pair invented.
 */
export type JwtStatus = Schemas["JWTStatus"];

/** The `tokens` block of {@link JwtStatus}: validity plus the two `exp`
 * claims, in seconds since the epoch, or null when the token was absent. */
export type JwtStatusTokens = Schemas["JWTStatusTokens"];

/**
 * `POST /password/change/otp/verify/`'s response (stapel-auth ≥0.7.0):
 * ordinarily a bare `StatusResponse` (status=password_changed — no session
 * change). If the caller was an anonymous guest session, a successful
 * contact OTP verification there is itself an identity anchor (the same one
 * email_verify/phone_verify promote on) — the account is promoted and this
 * instead returns a full `AuthResponse` (status=REGISTERED, fresh tokens),
 * since promoting invalidated the session that request itself was using.
 * Narrow with {@link isAuthResponse}.
 */
export type PasswordOtpChangeResponse = AuthResponse | StatusResponse;

/** Narrowing helper for {@link PasswordOtpChangeResponse} — only a real
 * `AuthResponse` carries `user`, which is what `session.adopt()` needs. */
export function isAuthResponse(r: PasswordOtpChangeResponse): r is AuthResponse {
  return "user" in r;
}

/** Body of POST /password/change/otp/request/ (`method` = the channel name). */
export type PasswordOtpRequestBody = Schemas["PasswordOtpRequest"];
/**
 * Body of `POST /logout/`: the refresh token of the session to end, and its id,
 * against which a stapel-auth whose `me/` carries `session_id` holds the session of the cookies.
 */
export type LogoutBody = Schemas["LogoutRequest"] & { session_id?: string };

/** Body of POST /password/change/otp/verify/. */
export type PasswordOtpVerifyBody = Schemas["PasswordOtpVerify"];

/** `{ access, refresh }` from POST /token/refresh/. */
export type RefreshResponse = Schemas["TokenPairResponse"];

/** Which identifier channel an OTP flow uses. */
export type OtpChannel = "email" | "phone";

/**
 * WHERE A SIGN-UP CAME FROM — the optional `attribution` object a
 * registration request may carry (stapel-auth ≥0.34): an advertising click
 * identifier read off the landing URL, which platform issued it, when the
 * client captured it, and the campaign tags off the same URL.
 *
 * A DIRECT ALIAS, and it used to be hand-authored. The transcription was
 * written when the pinned contract's verify serializers predated the field;
 * they do not any more, and the copy went stale exactly the way a parallel
 * definition does — 0.34.3 widened `ClickIdTypeEnum` past the three Google
 * Ads flavours and made both halves of the identifier optional, and a
 * transcription would have kept every host of this pair unable to send a
 * `yclid` or a UTM-only record while the server had been accepting both since
 * the pin moved. Deriving costs nothing and cannot drift.
 *
 * Two things the generated types cannot say, and the server enforces:
 * `click_id` and `click_id_type` travel TOGETHER (an identifier with no type
 * has no upload field to post to, a type with no identifier is a label over
 * nothing), and a record with no identifier must name its channel in
 * `utm.source` — an email campaign or a price aggregator attributes that way
 * rather than being reported as direct traffic. A record failing either is
 * refused with `error.400.attribution_invalid`; unknown keys inside the
 * object are ignored, so a capture library that learns a new tag does not
 * start refusing sign-ups.
 *
 * Nothing here is a value this pair can invent: the whole object is captured
 * on the host's landing page, minutes before any auth screen is mounted, and
 * is handed to the call that registers the account. It is stored only when
 * the call REGISTERS, and ignored on a login.
 */
export type SignupAttribution = Schemas["SignupAttribution"];

/** Which platform issued the click identifier — see {@link SignupAttribution}. */
export type ClickIdType = Schemas["ClickIdTypeEnum"];

/** What both code calls may carry beside the contact. */
export interface OtpRequestOptions {
  /**
   * Whom the code is for; sent as given, and no field when omitted.
   *
   * - `true`: the signed-in account, for a settings screen. Refused when nobody
   *   is signed in.
   * - `false`: a sign-in or sign-up with no session to keep. It goes on when the
   *   access token of an earlier session has expired.
   * - omitted: refused with a 401 while that earlier session can be refreshed.
   *   For a guest, whose account the sign-in keeps, and while it is not known
   *   yet whether the session is a guest's.
   *
   * A server that does not know the field ignores it.
   */
  readonly forCurrentAccount?: boolean;
  /** Send this call without the session's token (core's `omitToken`). */
  readonly omitToken?: boolean;
  /** Gives the call up (core's `signal`). */
  readonly signal?: AbortSignal;
}

/** What a verify call may carry BESIDES the code — see
 * {@link SignupAttribution}. */
export interface OtpVerifyOptions extends OtpRequestOptions {
  readonly attribution?: SignupAttribution;
}

// ── Capabilities ─────────────────────────────────────────────────────────────
// GENERATED as of stapel-auth 0.6.0: `GET /auth/api/v1/capabilities/` now
// carries a real response serializer (`AuthCapabilities`) — the endpoint used
// to be `@extend_schema`-annotated with no body, which is why these were
// hand-transcribed before. `login`/`registration` keep the same shape pairs
// have always read; `methods`/`otp` are new (see `AuthMethodInfo`/`OtpMeta`
// below and `../model/channels.ts`'s `computeZones`, which is what actually
// consumes `methods`).

export type OAuthProviderInfo = Schemas["OAuthProviderInfo"];
export type MFACapabilities = Schemas["MFACapabilities"];

/** What a stranger sees on the OTP doors when their channel's registration is
 *  off (stapel-auth ≥0.55.1, `AUTH_REGISTRATION_CLOSED_BEHAVIOR`): `"silent"`
 *  answers "code sent" and delivers nothing, `"request"` refuses the request
 *  with `error.403.registration_closed`, `"verify"` sends and refuses at verify. */
export type RegistrationClosedBehavior = "silent" | "request" | "verify";

/** What a login grant does to an address that already has a full account
 *  (stapel-auth ≥0.55.1, `AUTH_LOGIN_GRANT_EXISTING_ACCOUNTS`). `"step_up"`
 *  answers `TOTP_REQUIRED`; `"refuse"` answers `error.403.grant_existing_account`. */
export type GrantExistingAccounts = "login" | "refuse" | "step_up";

/** ADAPTER (4): `closed_behavior` re-typed from the generated plain `string`. */
export type RegistrationCapabilities = Omit<Schemas["RegistrationCapabilities"], "closed_behavior"> & {
  readonly closed_behavior: RegistrationClosedBehavior;
};

/** ADAPTER (4): `grant_existing_accounts` re-typed from the generated plain `string`. */
export type LoginCapabilities = Omit<Schemas["LoginCapabilities"], "grant_existing_accounts"> & {
  readonly grant_existing_accounts: GrantExistingAccounts;
};

/** Which password routes beside sign-in are mounted (stapel-auth ≥0.55.1):
 *  `management` = `password/methods/` + `password/change/*`, `reset` =
 *  `password/reset/*`. Read by the `passwordManagement`/`passwordReset` doors. */
export type PasswordCapabilities = Schemas["PasswordCapabilities"];

/** Which sign-in methods are followed by a TOTP challenge for an account with
 *  an active device (stapel-auth ≥0.55.1). Informational: the flows react to
 *  the `TOTP_REQUIRED` answer itself, never to this prediction. */
export type StepUpCapabilities = Schemas["StepUpCapabilities"];

/** Which staff surfaces are mounted (stapel-auth ≥0.55.1). Read by the
 *  `adminApi`/`serviceKeys` doors that gate the operator console. */
export type AdminCapabilities = Schemas["AdminCapabilities"];

/** Token-verification surfaces for neighbouring services (stapel-auth ≥0.55.1).
 *  No screen in this pair reads them; a pass-through for hosts. */
export type OpenIDCapabilities = Schemas["OpenIDCapabilities"];
/** `Capabilities.oauth_server` (stapel-auth ≥0.57): `connections` is true when
 * the deployment serves third-party applications as an OAuth authorization
 * server and mounts the connections API. Gates no panel in this pair yet. */
export type OAuthServerCapabilities = Schemas["OAuthServerCapabilities"];

// ── Connected applications (stapel-auth ≥0.57) ──────────────────────────────
// Wire types of `GET connections/`, `DELETE connections/{id}/` and
// `GET connections/activity/`: the applications a user consented to, and what
// they did. Typed here for a host's own screen; this pair ships no client
// method or panel for them. First-party sessions only — a connected
// application is refused with `error.403.first_party_session_required`.

/** One application the user connected to the account (one consent). */
export type ConnectedApplication = Schemas["ConnectedApplication"];
/** `GET connections/` 200 body. */
export type ConnectedApplicationList = Schemas["ConnectedApplicationList"];
/** One activity record of a connection. */
export type ConnectionActivityItem = Schemas["ConnectionActivityItem"];
/** `GET connections/activity/` 200 body (a page of activity). */
export type ConnectionActivityPage = Schemas["ConnectionActivityPage"];

/**
 * Where a sign-in method's control renders in the default skin, and how it is
 * triggered (stapel-auth ≥0.6.0). `"main"` sits inline as a tab, `"overflow"`
 * sits behind the "More ways to sign in" three-dot menu, `"bottom"` sits in
 * the icon row beneath the primary form (alongside social buttons).
 */
export type ChannelPlacement = "main" | "overflow" | "bottom";

/**
 * `"inline"` renders the method's panel directly where it's placed (a `main`
 * tab's body). `"modal"` opens the panel in a dialog when the method is picked
 * from `overflow`/`bottom`. `"redirect"` performs the action immediately on
 * pick with no dialog — stapel-auth always sends this for oauth/sso.
 */
export type ChannelInteraction = "inline" | "modal" | "redirect";

/**
 * One method's display descriptor (stapel-auth ≥0.6.0 — every field is
 * server-derived: `placement` from `AUTH_<METHOD>_PLACEMENT`, `order` and
 * `interaction` computed so the frontend never has to guess). `id` matches a
 * `ChannelId` (`../model/channels.ts`) for every method the default skin
 * knows how to render. Correction (4): `placement`/`interaction` re-typed from
 * the generated surface's plain `string`.
 *
 * ADAPTER (5, stapel-auth ≥0.7.0): `can_login`/`can_register` are dataclass
 * fields with a Python default (`False`), which drf-spectacular marks
 * `?:` (optional) even though the backend always serializes both — re-typed
 * required here so callers don't have to `?? false` everywhere. `can_login`
 * mirrors `enabled` (kept for back-compat); `can_register` is `false` for
 * passkey/qr/magic_link (THE IDENTITY MODEL: no registration axis for those).
 */
export type AuthMethodInfo = Omit<
  Schemas["AuthMethodInfo"],
  "placement" | "interaction" | "can_login" | "can_register"
> & {
  readonly placement: ChannelPlacement;
  readonly interaction: ChannelInteraction;
  readonly can_login: boolean;
  readonly can_register: boolean;
};

/**
 * Server-authoritative OTP parameters (stapel-auth ≥0.6.0) — read these
 * instead of guessing a fixed digit count; a guard test on the backend keeps
 * them from silently drifting off the actual DB/serializer field widths.
 */
export type OtpMeta = Schemas["OtpMeta"];

/**
 * What kind of installation the host is talking to, as the DEPLOYMENT declares
 * it (stapel-auth ≥0.36.0, carrying stapel-core 0.64.0's posture stage — core
 * exposes no endpoint of its own, so auth's capabilities body is the only way
 * the declaration reaches a pair).
 *
 * The companion of `email_mock`/`phone_mock`: those say a channel is stubbed,
 * this says whether that is MEANT. A stand can be production — public host,
 * real TLS, real data — and not yet advertised, and declares that as
 * `stage: "prototype"`. Both fields are `null` when no posture is declared.
 *
 * READ-ONLY PASS-THROUGH: nothing in this pair branches on it and it gates
 * nothing. It is here so a host's monitor/banner can tell a prototype from
 * prod without a second read.
 */
export type PostureInfo = Schemas["PostureInfo"];

/**
 * `methods`/`otp` are REQUIRED on this (0.6.0+) generated shape — this
 * backend version always sends them. Alpha-canon (owner directive): there is
 * no supported older backend — every real deployment is kept upgraded to the
 * latest stapel-auth — so `computeZones` (`../model/channels.ts`) treats a
 * missing/empty `methods[]` as a configuration error rather than a signal to
 * fall back to a fixed placement table. `methods` is re-typed to correction
 * (4)'s `AuthMethodInfo`, not the generated one.
 *
 * `posture` (stapel-auth ≥0.36.0) rides through untouched — see
 * {@link PostureInfo}.
 *
 * `password`/`step_up`/`admin`/`openid` (stapel-auth ≥0.55.1) and `oauth_server`
 * (≥0.57) and `contact_change`/`contact_proof` (≥0.58) are required on
 * the wire, but the door reads in `../model/doors.ts` treat a missing key as
 * "open" (the delayed contact change: as closed): a body from an older server is
 * still accepted at runtime.
 */
export type Capabilities = Omit<
  Schemas["AuthCapabilities"],
  "methods" | "login" | "registration"
> & {
  readonly methods: readonly AuthMethodInfo[];
  readonly login: LoginCapabilities;
  readonly registration: RegistrationCapabilities;
};

/**
 * `POST /password/register/` request body (auth-sa.md §5; gated by
 * `RegistrationCapabilities.password` / `AUTH_PASSWORD_REGISTRATION`).
 * `password` is the only required field — email/phone/username are each
 * optional, but see `PasswordRegisterPanel`'s doc: calling this WITHOUT
 * email or phone on an anonymous session only sets a password on the guest
 * account (portable-anon — THE IDENTITY MODEL), it does not promote it.
 */
export type PasswordRegisterRequest = Schemas["PasswordRegister"];

// ── Password change / reset methods ──────────────────────────────────────────

export type PasswordChangeMethod = Schemas["PasswordMethodMethodEnum"];
export type PasswordMethodEntry = Schemas["PasswordMethod"];
export type PasswordMethods = Schemas["PasswordMethodsResponse"];

// ── Security status ──────────────────────────────────────────────────────────

export type SecurityStatus = Schemas["SecurityStatusResponse"];

// ── OAuth account links (security settings, requires auth) ──────────────────
// GENERATED as of stapel-auth 0.6.0: `/oauth/links/` (list/link) and
// `/oauth/links/{provider}/` (unlink) now ship in the pinned contract
// (contract-pins.json). Was hand-transcribed against the sibling's
// work-in-progress while this was being built, before it was committed/
// released/pinned — see git history for that interim version.

/** One OAuth provider account connected to the current user. `primary` marks
 * the account the user originally registered/logged in with — immutable
 * through this endpoint; a secondary link is added via `oauthLink`/removed
 * via `oauthUnlink`. */
export type LinkedOAuthAccount = Schemas["LinkedOAuthAccountDTO"];

// ── Sessions ─────────────────────────────────────────────────────────────────

/**
 * NOT GENERATED as an enum: `SessionResponse.device_type` is a bare string in
 * the schema. This convenience union documents the icon-rendering categories
 * (auth-sa.md §12); it is assignable from the generated `string` field.
 */
export type SessionDeviceType =
  | "phone"
  | "tablet"
  | "desktop"
  | "api"
  | "unknown";

export type AuthSession = Schemas["SessionResponse"];

// ── TOTP ─────────────────────────────────────────────────────────────────────

export type TotpSetupResponse = Schemas["TOTPSetupResponse"];

/**
 * Optional replace-proof body for `POST /totp/setup/` (stapel-auth ≥0.9.0):
 * both fields are optional because first-time enrollment (no active device
 * yet) needs neither, but if an active device already exists, one of `code`/
 * `backup_code` must prove it — omitting both raises 400
 * `totp_proof_required` (see `TotpSetupState`'s `"proofRequired"` step in
 * `../flows/totpSetupFlow.js`). Lost the device entirely (neither proof
 * available)? That's the delayed-removal flow below, not this request body.
 */
export type TotpSetupRequest = Schemas["TOTPSetupRequest"];

/**
 * ADAPTER (2): the generated `backup_codes` is `unknown[]`; the endpoint
 * returns a list of string codes.
 */
export type TotpSetupConfirmResponse = Omit<
  Schemas["TOTPSetupConfirmResponse"],
  "backup_codes"
> & {
  readonly backup_codes: readonly string[];
};

/** `oneOf` discriminated by `method` (totp / backup / otp). */
export type TotpDisableRequest = Schemas["TOTPDisableRequest"];

// ── Verification / step-up ───────────────────────────────────────────────────

/**
 * NOT GENERATED as an enum: the challenge `factors` field is `unknown[]` in the
 * schema. The interchangeable factor ids are a closed set (auth-sa.md §11 /
 * flows-and-verification.md §2).
 */
export type VerificationFactorId =
  | "otp_email"
  | "otp_phone"
  | "totp"
  | "passkey";

/**
 * The `verification` object inside the 403 envelope.
 *
 * ADAPTER (2): type `factors` down to the known factor-id set.
 */
export type VerificationEnvelope = Omit<
  Schemas["VerificationChallengeInfoResponse"],
  "factors"
> & {
  readonly factors: readonly VerificationFactorId[];
};

/**
 * ADAPTER (3): `initiate` always returns `data` (masked target for OTP, or
 * `{ session_key, options }` for passkey); the generator marks it optional.
 */
export type VerificationInitiateResponse = Omit<
  Schemas["VerificationInitiateResponse"],
  "data"
> & {
  readonly data: Record<string, unknown>;
};

export type VerificationCompleteResponse =
  Schemas["VerificationCompleteResponse"];

// ── QR ───────────────────────────────────────────────────────────────────────

export type QrType = Schemas["QRGenerateTypeEnum"];
export type QrGenerateResponse = Schemas["QRGenerateResponse"];
export type QrStatusValue = Schemas["QRStatusResponseStatusEnum"];
export type QrStatusResponse = Schemas["QRStatusResponse"];

// ── Passkeys ─────────────────────────────────────────────────────────────────

export type Passkey = Schemas["PasskeyItem"];

/**
 * `POST /passkey/register/complete/`'s 200 body (stapel-auth ≥0.12.0): the
 * stored {@link Passkey}, plus a full-session `tokens` pair ONLY when the
 * registration was made from a limited enroll-only session (first-login
 * mfa_enroll policy, org-program §C2) — activating the strong factor
 * upgrades the limited session. `tokens` is null/absent everywhere else
 * (ordinary security-settings registration).
 */
export type PasskeyRegistered = Schemas["PasskeyRegisterCompleteResponse"];

// NOT GENERATED: the WebAuthn `begin` endpoints return opaque
// PublicKeyCredential*Options JSON with no named response serializer in the
// schema. Kept as opaque `Record` carriers — `src/webauthn.ts` (the built-in
// browser binding) is the one place that reads inside them; see MODULE.md
// "WebAuthn binding".
export interface PasskeyRegisterBeginResponse {
  /** PublicKeyCredentialCreationOptions (JSON form). */
  readonly options: Record<string, unknown>;
}

export interface PasskeyAuthenticateBeginResponse {
  readonly session_key: string;
  /** PublicKeyCredentialRequestOptions (JSON form). */
  readonly options: Record<string, unknown>;
}

// ── Authenticator change ─────────────────────────────────────────────────────

export type ChangeOldVerifiedResponse = Schemas["InstantVerifyOldResponse"];
export type DelayedChangeInitiatedResponse = Schemas["DelayedInitiateResponse"];
export type DelayedChangeStatus = Schemas["DelayedStatusResponse"];

/**
 * TOTP's delayed-removal ("lost device") flow (stapel-auth ≥0.9.0,
 * `/totp/change/delayed/*`) is server-side the SAME `AuthenticatorChangeRequest`
 * machine as email/phone delayed change — same cooldown, same day-1/7/13
 * notifications, same cancel window — and reuses these exact response
 * dataclasses; `new_value_masked` is always the literal `"authenticator app"`.
 * The only difference is what applies at the end (a TOTP disable, not a
 * contact swap), which is invisible to these response shapes. No separate
 * alias needed — `DelayedChangeInitiatedResponse`/`DelayedChangeStatus` cover
 * both.
 */

// ── SSO ──────────────────────────────────────────────────────────────────────

export type SsoLookupResponse = Schemas["SSODomainLookupResponse"];

// ── Audit log ────────────────────────────────────────────────────────────────

export type AuditEvent = Schemas["AuditLogEntry"];
export type AuditPage = Schemas["AuditLogPage"];

// ── Step-up verification preferences (auth-sa.md §11, stapel-auth ≥0.25) ─────

/**
 * One scope the person has taken a decision about. `enabled: false` switches a
 * `default_on` scope OFF, `enabled: true` switches an `opt_in` scope ON; a
 * scope with no row follows the endpoint's own level, and `strict` scopes
 * ignore preferences entirely (`stapel_auth.verification.views`).
 */
export type VerificationPreferenceRow = Schemas["VerificationPreferenceRow"];

/**
 * ADAPTER: `preferences` is the whole point of the response, and a body
 * without it means "no decisions taken", not "field absent" — the generator
 * marks it optional because DRF serializes an empty list by default.
 */
export type VerificationPreferences = Omit<
  Schemas["VerificationPreferencesResponse"],
  "preferences"
> & {
  readonly preferences: readonly VerificationPreferenceRow[];
};

// ── Operator console (auth-sa.md §18–20) ─────────────────────────────────────

/** An enterprise-SSO organization: the domain → IdP binding admins manage. */
export type SsoOrg = Schemas["_Org"];
/** Fields a `POST /sso/orgs/` accepts (the server owns `id`/`created_at`). */
export type SsoOrgWrite = Omit<SsoOrg, "id" | "created_at">;
/** Fields a `PATCH /sso/orgs/{slug}/` accepts. */
export type SsoOrgPatch = Partial<SsoOrgWrite>;

/** Which protocol an org's identity provider speaks. */
export type SsoProtocol = Schemas["ProtocolEnum"];
/** SAML/OIDC connection details for one org. */
export type SsoOrgConfig = Schemas["_SSOConfig"];
export type SsoOrgConfigPatch = Schemas["Patched_SSOConfig"];

/**
 * A machine credential. `key` is READ-ONLY and the server returns its full
 * value only in the `POST` response — every later read carries the stored
 * (masked or truncated) form, so the create screen is the one and only place
 * it can be copied.
 */
export type ServiceKey = Schemas["ServiceAPIKey"];
/** Fields a `POST /service-keys` accepts. */
export type ServiceKeyWrite = Omit<
  ServiceKey,
  "id" | "key" | "created_at" | "last_used_at"
>;
export type ServiceKeyPatch = Partial<ServiceKeyWrite>;

/** One user → staff-role assignment. */
export type StaffRoleAssignment = Schemas["StaffRoleAssignment"];
export type StaffRoleAssignRequest = Schemas["StaffRoleAssignRequest"];

/** Operator-provisioned account: request and the created summary. */
export type AdminUserCreateRequest = Schemas["AdminUserCreateRequest"];
export type AdminUserCreateResponse = Schemas["AdminUserCreateResponse"];

/** Filters the global audit stream accepts (`GET /admin/audit/`). */
export interface AdminAuditQuery {
  readonly page?: number;
  readonly event_type?: string;
  readonly user_id?: string;
  readonly date_from?: string;
  readonly date_to?: string;
}
