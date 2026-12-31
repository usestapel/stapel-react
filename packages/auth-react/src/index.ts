/**
 * `@stapel/auth-react` — the headless React flow pair for stapel-auth
 * (frontend-standard §2). Business + state only, zero visual opinion. Built on
 * `@stapel/core`'s StapelClient (verification-403 interception, token refresh,
 * i18n, analytics, query layer).
 */

// ── api ──────────────────────────────────────────────────────────────────────
export { createAuthApi } from "./api/authApi.js";
export type { AuthApi } from "./api/authApi.js";
export {
  attributionQuery,
  authUrls,
  validRedirectUrl,
  safeNextPath,
  safeScanRedirect,
} from "./api/urls.js";
export type { AuthUrls, OauthAuthorizeTarget } from "./api/urls.js";
export {
  isTotpChallenge,
  isAuthResponse,
  isFirstLoginChallenge,
} from "./api/types.js";
export type {
  AuthStatus,
  StapelUser,
  AuthTokens,
  AuthResponse,
  TOTPChallengeResponse,
  FirstLoginChallengeResponse,
  FirstLoginRequires,
  MfaEnrollSessionResponse,
  LoginResponse,
  OtpRequestResponse,
  StatusResponse,
  JwtStatus,
  JwtStatusTokens,
  PasswordOtpChangeResponse,
  PasswordRegisterRequest,
  OtpChannel,
  OtpRequestOptions,
  OtpVerifyOptions,
  SignupAttribution,
  ClickIdType,
  OAuthProviderInfo,
  RegistrationCapabilities,
  LoginCapabilities,
  MFACapabilities,
  RegistrationClosedBehavior,
  GrantExistingAccounts,
  PasswordCapabilities,
  StepUpCapabilities,
  AdminCapabilities,
  OpenIDCapabilities,
  OAuthServerCapabilities,
  ConnectedApplication,
  ConnectedApplicationList,
  ConnectionActivityItem,
  ConnectionActivityPage,
  ChannelPlacement,
  ChannelInteraction,
  AuthMethodInfo,
  OtpMeta,
  PostureInfo,
  Capabilities,
  PasswordChangeMethod,
  PasswordMethodEntry,
  PasswordMethods,
  SecurityStatus,
  LinkedOAuthAccount,
  SessionDeviceType,
  AuthSession as AuthSessionRecord,
  TotpSetupRequest,
  TotpSetupResponse,
  TotpSetupConfirmResponse,
  TotpDisableRequest,
  VerificationFactorId,
  VerificationEnvelope,
  VerificationInitiateResponse,
  VerificationCompleteResponse,
  QrType,
  QrGenerateResponse,
  QrStatusValue,
  QrStatusResponse,
  Passkey,
  PasskeyRegistered,
  PasskeyRegisterBeginResponse,
  PasskeyAuthenticateBeginResponse,
  ChangeOldVerifiedResponse,
  DelayedChangeInitiatedResponse,
  DelayedChangeStatus,
  SsoLookupResponse,
  AuditEvent,
  AuditPage,
  RefreshResponse,
} from "./api/types.js";

// ── flows ────────────────────────────────────────────────────────────────────
// The flow-machine primitive now lives in `@stapel/core` (one reviewed copy for
// every pair — frontend-core-architecture §4b). Re-exported here for one minor
// so existing `@stapel/auth-react` imports keep resolving.
export { createFlowMachine, useFlow, isErrorCode } from "@stapel/core";
export type {
  FlowMachine,
  FlowMachineOptions,
  FlowStateBase,
  FlowError,
} from "@stapel/core";
export { toFlowError, toPasskeyFlowError, passkeyFailureOf } from "./flows/errors.js";

export { createOtpFlow } from "./flows/otpFlow.js";
export type { OtpFlow, OtpFlowDeps, OtpFlowSession, OtpState } from "./flows/otpFlow.js";
export { createPasswordLoginFlow } from "./flows/passwordLoginFlow.js";
export type {
  PasswordLoginFlow,
  PasswordLoginFlowDeps,
  PasswordLoginState,
  TotpProof,
} from "./flows/passwordLoginFlow.js";
export { createPasswordChangeFlow } from "./flows/passwordChangeFlow.js";
export type {
  PasswordChangeFlow,
  PasswordChangeFlowDeps,
  PasswordChangeState,
} from "./flows/passwordChangeFlow.js";
export { createPasswordResetFlow } from "./flows/passwordResetFlow.js";
export type {
  PasswordResetFlow,
  PasswordResetFlowDeps,
  PasswordResetState,
} from "./flows/passwordResetFlow.js";
export { createPasswordRegisterFlow } from "./flows/passwordRegisterFlow.js";
export type {
  PasswordRegisterFlow,
  PasswordRegisterFlowDeps,
  PasswordRegisterState,
} from "./flows/passwordRegisterFlow.js";
export { createVerificationController } from "./flows/verificationFlow.js";
export type {
  VerificationController,
  VerificationControllerDeps,
  VerificationState,
} from "./flows/verificationFlow.js";
export { createTotpSetupFlow } from "./flows/totpSetupFlow.js";
export type {
  TotpSetupFlow,
  TotpSetupFlowDeps,
  TotpSetupState,
} from "./flows/totpSetupFlow.js";
export {
  createForcedPasswordChangeFlow,
  createMfaEnrollFlow,
} from "./flows/firstLoginFlow.js";
export type {
  ForcedPasswordChangeFlow,
  ForcedPasswordChangeFlowDeps,
  ForcedPasswordChangeState,
  MfaEnrollFlow,
  MfaEnrollFlowDeps,
  MfaEnrollMethod,
  MfaEnrollState,
} from "./flows/firstLoginFlow.js";
export { createOAuthFlow } from "./flows/oauthFlow.js";
export type { OAuthFlow, OAuthFlowDeps, OAuthState } from "./flows/oauthFlow.js";
export { createQrLoginFlow } from "./flows/qrLoginFlow.js";
export type {
  QrLoginFlow,
  QrLoginFlowDeps,
  QrLoginState,
} from "./flows/qrLoginFlow.js";
export {
  createPasskeyRegistrationFlow,
  createPasskeyLoginFlow,
} from "./flows/passkeyFlow.js";
export type {
  PasskeyRegistrationFlow,
  PasskeyRegistrationFlowDeps,
  PasskeyRegisterState,
  PasskeyLoginFlow,
  PasskeyLoginFlowDeps,
  PasskeyLoginState,
} from "./flows/passkeyFlow.js";
// The browser WebAuthn binding the passkey flows drive by default — exported
// so a host can call, wrap, or feature-detect the very same ceremony code it
// gets for free (see `./webauthn.ts` and MODULE.md "WebAuthn binding").
export {
  base64UrlToArrayBuffer,
  arrayBufferToBase64Url,
  toCreationOptions,
  toRequestOptions,
  encodeAttestation,
  encodeAssertion,
  isWebauthnSupported,
  defaultWebauthnCreate,
  defaultWebauthnGet,
  resolveWebauthnCreate,
  resolveWebauthnGet,
  classifyWebauthnError,
  WEBAUTHN_UNSUPPORTED,
  WEBAUTHN_NO_CREDENTIAL,
} from "./webauthn.js";
export type { WebauthnFailure } from "./webauthn.js";
export { createMagicLinkFlow } from "./flows/magicLinkFlow.js";
export type {
  MagicLinkFlow,
  MagicLinkFlowDeps,
  MagicLinkState,
} from "./flows/magicLinkFlow.js";
export { createAnonymousFlow } from "./flows/anonymousFlow.js";
export type {
  AnonymousFlow,
  AnonymousFlowDeps,
  AnonymousState,
} from "./flows/anonymousFlow.js";
export { createSsoFlow } from "./flows/ssoFlow.js";
export type { SsoFlow, SsoFlowDeps, SsoState } from "./flows/ssoFlow.js";
export { createAuthenticatorChangeFlow } from "./flows/authenticatorChangeFlow.js";
export type {
  AuthenticatorChangeFlow,
  AuthenticatorChangeFlowDeps,
  AuthenticatorChangeState,
} from "./flows/authenticatorChangeFlow.js";
export { createContactConfirmFlow } from "./flows/contactConfirmFlow.js";
export type {
  ContactConfirmFlow,
  ContactConfirmFlowDeps,
  ContactConfirmState,
} from "./flows/contactConfirmFlow.js";
export type { ContactCodeFlow, ContactCodeState, ContactCodeWait } from "./flows/contactCodeFlow.js";
export { createDelayedContactChangeFlow } from "./flows/delayedContactChangeFlow.js";
export type {
  DelayedContactChangeFlow,
  DelayedContactChangeFlowDeps,
  DelayedContactChangeState,
  DelayedContactChangeWait,
} from "./flows/delayedContactChangeFlow.js";

// ── model (runtime wiring, session, query hooks) ─────────────────────────────
export { createAuthRuntime } from "./model/runtime.js";
export type { AuthRuntime, CreateAuthRuntimeOptions } from "./model/runtime.js";

// Auto-anonymous: `POST /anonymous/` with no button, as core's
// `ElevationSource`. Normally reached through
// `createAuthRuntime({ autoAnonymous })`; exported for a host that builds
// its runtime by hand.
export {
  createAnonymousElevation,
  ANONYMOUS_DEVICE_ID_KEY,
} from "./model/anonymousElevation.js";
export type { AnonymousElevationOptions } from "./model/anonymousElevation.js";
export { createAuthSession } from "./model/session.js";
export type {
  AuthSession,
  AuthSessionState,
  SessionStartProblem,
  SignOutState,
  SignOutResult,
  SignOutOutcome,
  SessionAccount,
  AuthSessionOptions,
  TeardownReason,
} from "./model/session.js";
export {
  AuthRuntimeContext,
  useAuthRuntime,
  useAuthApi,
  useAuthSession,
  useVerification,
  useAuthAnalytics,
  useAuthSessionState,
} from "./model/context.js";
export { authQueryKeys } from "./model/queryKeys.js";
export { useCapabilitiesGate } from "./model/capabilitiesGate.js";
export type { CapabilitiesGate } from "./model/capabilitiesGate.js";
export type { AuthCapabilitiesOptions } from "./model/capabilities.js";
export type { SentCode } from "./flows/codeLength.js";
export {
  contactsToConfirm,
  useContactReleasedNotice,
  useContactsToConfirm,
  useCredentialsRemoved,
} from "./model/contactNotices.js";
export type { ContactReleasedNotice, CredentialsRemoved } from "./model/contactNotices.js";
export {
  useCapabilities,
  useMe,
  useSecurityStatus,
  usePasswordMethods,
  useSessions,
  usePasskeys,
  useOAuthLinks,
  useAuditLog,
  useDelayedChangeStatus,
  useTotpDelayedChangeStatus,
  useSsoLookup,
} from "./model/queries.js";
export {
  useLogout,
  useRevokeSession,
  useRevokeOtherSessions,
  useConfirmSession,
  useRemovePasskey,
  useDisableTotp,
  useLinkOAuth,
  useUnlinkOAuth,
  useCancelDelayedChange,
  useInitiateDelayedChange,
  useCancelTotpDelayedChange,
  useInitiateTotpDelayedChange,
  useConfirmQrLogin,
  useRejectQrLogin,
} from "./model/mutations.js";
export {
  usePhoneCountryDefault,
  DEFAULT_DIAL_CODES,
} from "./model/usePhoneCountryDefault.js";
export type {
  UsePhoneCountryDefaultOptions,
  PhoneCountryDefault,
} from "./model/usePhoneCountryDefault.js";
export type { AuthPhoneOptions } from "./model/usePhoneCountry.js";

// ── headless (renderless components) ─────────────────────────────────────────
export { AuthProvider } from "./headless/AuthProvider.js";
export { AuthDoorGate } from "./headless/AuthDoorGate.js";
export type { AuthDoorGateProps } from "./headless/AuthDoorGate.js";
export { useContactConfirm } from "./headless/useContactConfirm.js";
export type { ContactConfirm, ContactConfirmOptions } from "./headless/useContactConfirm.js";
export { contactToConfirm } from "./model/contactToConfirm.js";
export type { ContactToConfirm } from "./model/contactToConfirm.js";
export type { ContactCodeForm } from "./headless/useContactCode.js";
export { useDelayedContactChangeRequest } from "./headless/useDelayedContactChangeRequest.js";
export type {
  DelayedContactChangeRequest,
  DelayedContactChangeRequestOptions,
} from "./headless/useDelayedContactChangeRequest.js";
export { authDoorVerdict, useAuthDoor } from "./model/doors.js";
export type { AuthDoor, AuthDoorState } from "./model/doors.js";
export { useDelayedContactChange } from "./model/delayedContactChange.js";
export type { DelayedContactChange } from "./model/delayedContactChange.js";
export { PasswordlessLogin } from "./headless/PasswordlessLogin.js";
export type { PasswordlessLoginBag } from "./headless/PasswordlessLogin.js";
export { PasswordLogin } from "./headless/PasswordLogin.js";
export type { PasswordLoginBag } from "./headless/PasswordLogin.js";
export { PasswordReset } from "./headless/PasswordReset.js";
export type { PasswordResetBag } from "./headless/PasswordReset.js";
export { PasswordChange } from "./headless/PasswordChange.js";
export type { PasswordChangeBag } from "./headless/PasswordChange.js";
export { PasswordRegister } from "./headless/PasswordRegister.js";
export type { PasswordRegisterBag } from "./headless/PasswordRegister.js";
export { VerificationChallenge } from "./headless/VerificationChallenge.js";
export type { VerificationChallengeBag } from "./headless/VerificationChallenge.js";
export { TotpSetup } from "./headless/TotpSetup.js";
export type { TotpSetupBag } from "./headless/TotpSetup.js";
export { ForcedPasswordChange, MfaEnrollGate } from "./headless/FirstLogin.js";
export type {
  ForcedPasswordChangeBag,
  MfaEnrollGateBag,
} from "./headless/FirstLogin.js";
export { QrLogin } from "./headless/QrLogin.js";
export type { QrLoginBag } from "./headless/QrLogin.js";
export { PasskeyRegistration, PasskeyLogin, usePasskeyLogin } from "./headless/Passkey.js";
export type {
  WebauthnBinding,
  PasskeyRegistrationBag,
  PasskeyLoginBag,
} from "./headless/Passkey.js";
export {
  MagicLink,
  AnonymousSession,
  SsoDiscovery,
  AuthenticatorChange,
} from "./headless/misc.js";
export type {
  MagicLinkBag,
  AnonymousBag,
  SsoDiscoveryBag,
  AuthenticatorChangeBag,
} from "./headless/misc.js";

// ── sign-in page model (any skin) ────────────────────────────────────────────
// Which channels a sign-in page offers and where (tabs / icon row / overflow),
// and the one-time-code screen's state: stage, channel metadata, resend wait,
// auto-submitting code entry. The antd skin is built on these; a page in any
// other CSS paradigm drives the same ones.
export {
  DEFAULT_CHANNEL_PRIORITY,
  REGISTRATION_ANCHORS,
  computeZones,
  enabledChannels,
  enabledRegistrationChannels,
  methodCapabilityLabel,
  methodIconSvg,
  methodInteraction,
  resolveInteraction,
} from "./model/channels.js";
export type { AuthZones, ChannelId } from "./model/channels.js";
export {
  DEFAULT_OTP_LENGTH,
  RESEND_COOLDOWN_FALLBACK_S,
  otpStage,
  useCodeLength,
  useOtpChannel,
  useOtpCodeEntry,
  useResendCooldown,
  useTotpCodeLength,
} from "./model/otpSignIn.js";
export type {
  OtpChannelInfo,
  OtpCodeEntry,
  OtpCodeEntryOptions,
  OtpStage,
  ResendCooldown,
} from "./model/otpSignIn.js";

// ── i18n ─────────────────────────────────────────────────────────────────────
export {
  AUTH_I18N_KEYS,
  authI18nBundleEn,
  registerAuthI18n,
} from "./i18n/keys.js";
export type { AuthI18nKey } from "./i18n/keys.js";

// ── errors map (code → status/params/remediation/en; generated) ──────────────
export {
  AUTH_ERRORS,
  AUTH_ERROR_CODES,
  authErrorBundleEn,
  explainAuthError,
} from "./i18n/errorsMap.js";
export type {
  AuthErrorCode,
  AuthErrorSpec,
  Remediation,
} from "./i18n/errorsMap.js";
