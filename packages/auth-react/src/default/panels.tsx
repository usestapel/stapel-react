/**
 * Zone-B channel panels for the default auth skin (domain-guidelines-auth).
 * Each panel is the pair's existing headless component (state + flow) dressed
 * in Ant Design per the guideline rules: one primary button (RULE 5),
 * inline errors at the source (RULE 8), OTP via `OtpField` (RULE 9),
 * inline TOTP step-up (RULE 10), QR as an inline panel — never a modal
 * (RULE 6). No colour/px literals: theming comes entirely from the
 * `ConfigProvider` fed by `toAntdThemeConfig` (RULE 12).
 */
import { spacing } from "@stapel/tokens";
import { useEffect, useRef, useState } from "react";
import type { ElementRef, ReactElement, ReactNode } from "react";
import {
  Alert,
  Avatar,
  Button,
  Flex,
  Form,
  Input,
  Result,
  Typography,
} from "antd";
import { ErrorAlert, GatedButton } from "@stapel/tokens-antd/skin";
import {
  useDescribeFlowError,
  useFormatFlowError,
  useT,
} from "@stapel/core";
import type { FlowErrorDisplay } from "@stapel/core";
import type { FlowError } from "../flows/errors.js";
import type {
  AuthResponse,
  OAuthProviderInfo,
  OtpChannel,
  SignupAttribution,
} from "../api/types.js";
import { attributionQuery, authUrls } from "../api/urls.js";
import type { TotpProof } from "../flows/passwordLoginFlow.js";
import type { QrLoginState } from "../flows/qrLoginFlow.js";
import type { SsoState } from "../flows/ssoFlow.js";
import {
  otpStage,
  useCodeLength,
  useOtpChannel,
  useOtpCodeEntry,
  useResendCooldown,
} from "../model/otpSignIn.js";
import { useFormName } from "./formName.js";
import { PasswordlessLogin } from "../headless/PasswordlessLogin.js";
import { PasswordLogin } from "../headless/PasswordLogin.js";
import { PasswordRegister } from "../headless/PasswordRegister.js";
import { QrLogin } from "../headless/QrLogin.js";
import { PasskeyLogin } from "../headless/Passkey.js";
import { MagicLink, SsoDiscovery } from "../headless/misc.js";
import { useAuthApi, useAuthSession } from "../model/context.js";
import { useCapabilities } from "../model/queries.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { isWebauthnSupported } from "../webauthn.js";
import { AlreadySignedIn } from "./AlreadySignedIn.js";
import { ForcedPasswordChangeCard, MfaEnrollPanel } from "./FirstLoginPanels.js";
import { OtpField } from "./OtpField.js";
import { PhoneField, usePhoneItem } from "./PhoneField.js";
import type { PhoneFlagOverrides } from "./PhoneFlag.js";
import { TotpCodeInput } from "./TotpCodeInput.js";
import { QrCanvas } from "./security/QrCanvas.js";

/**
 * Inline error copy for a flow error (RULE 8) — routed through core's
 * `useDescribeFlowError`: bundle template → the backend's own locale-matched
 * message → the raw code, instead of a bare `t(code, params)` that shows an
 * unformatted code whenever a bundle key is missing. Returns the human
 * sentence AND the technical detail that belongs beside it, never inside it
 * (owner report 2026-08-09) — `ErrorAlert` renders the pair.
 */
function useErrorShown(): (e: FlowError | undefined) => FlowErrorDisplay | undefined {
  const describe = useDescribeFlowError();
  return (e) => (e ? describe(e) : undefined);
}

/** `Form.Item` error props for a flow error, spread so no `undefined` is
 * passed under `exactOptionalPropertyTypes`. Empty object when there's no
 * error. */
function useFieldError(): (
  e: FlowError | undefined
) => { validateStatus: "error"; help: string } | Record<string, never> {
  const format = useFormatFlowError();
  return (e) => (e ? { validateStatus: "error", help: format(e) } : {});
}

/**
 * A resend link with its OWN cooldown (RULE 9 / anti-pattern Z-4: the
 * countdown belongs to THIS channel's flow, never shared). The OTP headless
 * bag exposes no `resendIn`, so the skin owns the timer locally — scoped to
 * this panel instance, so it cannot leak into another flow.
 */
function ResendLink(props: {
  onResend: () => void;
  cooldownSeconds?: number;
}): ReactElement {
  const t = useT();
  const cooldown = useResendCooldown(props.cooldownSeconds);
  const resend = (): void => {
    props.onResend();
    cooldown.restart();
  };
  // A cooldown is a REASON, not a mood: the label stays "Resend code" and the
  // gate states the wait beside it (see `useResendCooldown`).
  return (
    <GatedButton
      gate={cooldown.gate}
      type="link"
      onClick={resend}
      testId="otp-resend"
      data-analytics="flow"
    >
      {t(AUTH_I18N_KEYS.otpResend)}
    </GatedButton>
  );
}

/**
 * The OTP code step — auto-submits the moment every cell is filled (owner
 * directive: no "Confirm" button, matching every real-world OTP UX). Guards
 * against a double-submit with `submittedRef` (armed the instant length is
 * reached, only re-armed by a FRESH error — a `verifying`/success re-render
 * can't re-trigger it since the value doesn't change again on its own). On
 * error the cells clear and refocus so the next attempt starts clean.
 */
function OtpCodeStep(props: {
  channel: OtpChannel;
  target: string;
  /** Digits in this code, where the answer that sent it said so. */
  codeLength: number | undefined;
  error: FlowError | undefined;
  submitting: boolean;
  onSubmit: (code: string) => void;
  onResend: () => void;
  /** What the server said to wait. */
  resendAfter: number | undefined;
  /**
   * This channel's delivery is mocked server-side
   * (`capabilities.login.{email,phone}_mock`): the code was issued and is
   * verifiable, but nothing left the building. Without saying so, "Code sent
   * to you@example.com" is a lie the user waits on. The hint says only that —
   * the configured code is a credential and is never shown here.
   */
  mockDelivery?: boolean;
  /** Purely a static marker for `stapel/clickable-needs-event` — the actual
   * submit happens inside, on the last digit of `OtpField` (a flow action; the
   * machine auto-emits `flow.<id>.<step>`), not on a DOM click/submit here. */
  "data-analytics"?: "flow";
}): ReactElement {
  const t = useT();
  const errorShown = useErrorShown();
  const otpRef = useRef<ElementRef<typeof OtpField>>(null);
  const length = useCodeLength(props.channel, props.codeLength);
  const { code, onChange: handleChange } = useOtpCodeEntry({
    length,
    error: props.error,
    submitting: props.submitting,
    onSubmit: props.onSubmit,
    onCleared: () => otpRef.current?.focus(),
  });

  return (
    <Flex vertical gap="middle">
      <Typography.Text type="secondary">
        {t(AUTH_I18N_KEYS.otpSentTo, { target: props.target })}
      </Typography.Text>
      {props.mockDelivery ? (
        <Typography.Text type="warning">
          {t(AUTH_I18N_KEYS.otpMockDelivery)}
        </Typography.Text>
      ) : null}
      <Flex vertical gap="small">
        <Typography.Text>{t(AUTH_I18N_KEYS.otpEnterCode)}</Typography.Text>
        <OtpField
          aria-label={t(AUTH_I18N_KEYS.otpEnterCode)}
          ref={otpRef}
          length={length}
          value={code}
          onChange={handleChange}
          autoFocus
          disabled={props.submitting}
          {...(props.error ? { status: "error" as const } : {})}
        />
        <ErrorAlert error={errorShown(props.error)} />
      </Flex>
      <ResendLink
        onResend={props.onResend}
        {...(props.resendAfter !== undefined
          ? { cooldownSeconds: props.resendAfter }
          : {})}
      />
    </Flex>
  );
}

/** Inline TOTP step-up form (RULE 10), shared by every login panel whose
 * flow can park in `totpRequired`: a 6-digit code or, toggled, a backup code. */
function TotpStepForm(props: {
  error: FlowError | undefined;
  submitting: boolean;
  onSubmit: (proof: TotpProof) => void;
  /** The submit is a step of the auto-instrumented login funnel. */
  "data-analytics": "flow";
}): ReactElement {
  const t = useT();
  const formName = useFormName("auth-totp");
  const fieldError = useFieldError();
  const [useBackup, setUseBackup] = useState(false);
  return (
    <Form
      name={formName}
      layout="vertical"
      data-analytics={props["data-analytics"]}
      onFinish={(v: { proof?: string }) =>
        props.onSubmit(
          useBackup ? { backup_code: v.proof ?? "" } : { code: v.proof ?? "" }
        )
      }
    >
      <Form.Item
        name="proof"
        label={t(
          useBackup ? AUTH_I18N_KEYS.totpUseBackup : AUTH_I18N_KEYS.totpEnterCode
        )}
        {...fieldError(props.error)}
      >
        <TotpCodeInput autoFocus backup={useBackup} />
      </Form.Item>
      <Button type="primary" htmlType="submit" block loading={props.submitting}>
        {t(AUTH_I18N_KEYS.uiSubmit)}
      </Button>
      <Button
        type="link"
        onClick={() => setUseBackup((b) => !b)}
        data-analytics="none"
        data-analytics-reason="local-ui-toggle-backup-code"
      >
        {t(AUTH_I18N_KEYS.totpUseBackup)}
      </Button>
    </Form>
  );
}

/** Email / phone one-time-code panel (RULES 8-9). A verify that answers with
 * the TOTP step-up or a first-login intermediate is routed exactly like the
 * password panel; a TOTP lockout returns to the identifier form with the
 * error, since the challenge is spent and a fresh code is needed. */
export function OtpPanel(props: {
  channel: OtpChannel;
  /**
   * Advertising capture from the host's landing page, forwarded on the verify
   * call — the request that REGISTERS an account on this channel. See
   * `SignupAttribution`; absent, this panel sends exactly what it always did.
   */
  attribution?: SignupAttribution | (() => SignupAttribution | undefined);
  /**
   * Suppress the field's own "Email"/"Phone" label (owner UX audit
   * 2026-07-17): when this panel IS a main tab, the tab strip already says
   * "Email"/"Phone" — repeating it as the field label read as "Email
   * Email" / "Phone Phone". The placeholder still carries the affordance.
   * Only set by `AuthPanel` for `zones.main`; the overflow/bottom dialog
   * (no tab label in view) keeps the label.
   */
  hideChannelLabel?: boolean;
  /** Replace the phone field's flag images, see {@link PhoneFlagOverrides}. */
  phoneFlagOverrides?: PhoneFlagOverrides | undefined;
  /** The person goes on as the account that was signed in already. */
  onContinue?: (() => void) | undefined;
}): ReactElement {
  const t = useT();
  const formName = useFormName("auth-otp");
  const fieldError = useFieldError();
  const { channel } = props;
  const info = useOtpChannel(channel);
  // What the server said with the code comes first.
  const cooldown = useCapabilities().data?.otp?.resend_cooldown_seconds;
  // Mocked delivery is per channel and additive transparency, never a gate.
  const mockDelivery = info.mockDelivery;
  const labelKey = info.labelKey;
  const placeholderKey = info.placeholderKey;
  const phoneItem = usePhoneItem({ required: true });
  // The number on screen is refused locally: that reason replaces the server's
  // about the number submitted before it.
  const [refused, setRefused] = useState(false);

  return (
    <PasswordlessLogin
      {...(props.attribution !== undefined
        ? { attribution: props.attribution }
        : {})}
      onContinue={props.onContinue}
    >
      {(bag) => {
        const stage = otpStage(bag.state);
        if (stage.kind === "authenticated") {
          return <Result status="success" title={t(AUTH_I18N_KEYS.verificationSuccess)} />;
        }
        if (stage.kind === "alreadySignedIn") {
          return (
            <AlreadySignedIn
              channel={channel}
              user={stage.user}
              mismatch={stage.mismatch === true}
              entered={bag.state.step === "alreadySignedIn" ? bag.state.value : ""}
              pending={stage.pending}
              onContinue={bag.continueSignedIn}
              onSignOut={bag.signOut}
              data-analytics="flow"
            />
          );
        }
        if (stage.kind === "passwordChange") {
          return <ForcedPasswordChangeCard challengeToken={stage.challengeToken} />;
        }
        if (stage.kind === "mfaEnroll") {
          return <MfaEnrollPanel challengeToken={stage.challengeToken} />;
        }
        if (stage.kind === "totp") {
          return (
            <TotpStepForm
              error={stage.error}
              submitting={stage.submitting}
              onSubmit={bag.submitTotp}
              data-analytics="flow"
            />
          );
        }
        if (stage.kind === "code") {
          return (
            <OtpCodeStep
              channel={channel}
              target={stage.target}
              codeLength={stage.codeLength}
              error={stage.error}
              submitting={stage.submitting}
              mockDelivery={mockDelivery}
              onSubmit={(code) => bag.submitCode(code)}
              onResend={() => bag.resend()}
              resendAfter={stage.resendAfter ?? cooldown}
              data-analytics="flow"
            />
          );
        }
        return (
          <Form
            name={formName}
            layout="vertical"
            initialValues={{ value: stage.value }}
            onFinish={(v: { value?: string }) =>
              bag.requestCode(channel, v.value ?? "")
            }
            onFieldsChange={(_changed, all) =>
              setRefused(all.some((field) => (field.errors?.length ?? 0) > 0))
            }
          >
            <Form.Item
              name="value"
              {...(props.hideChannelLabel ? {} : { label: t(labelKey) })}
              {...(channel === "phone" ? { rules: phoneItem.rules } : {})}
              {...(refused ? {} : fieldError(stage.error))}
            >
              {channel === "phone" ? (
                <PhoneField
                  note={phoneItem.note}
                  flagOverrides={props.phoneFlagOverrides}
                  autoFocus
                  placeholder={t(placeholderKey)}
                  {...(props.hideChannelLabel ? { "aria-label": t(labelKey) } : {})}
                />
              ) : (
                <Input
                  autoFocus
                  inputMode={info.inputMode}
                  placeholder={t(placeholderKey)}
                />
              )}
            </Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={stage.submitting}
            >
              {t(AUTH_I18N_KEYS.uiSendCode)}
            </Button>
          </Form>
        );
      }}
    </PasswordlessLogin>
  );
}

/** Password panel with the inline TOTP step-up branch (RULE 10) and the
 * first-login intermediates (org-program §C2, stapel-auth ≥0.12.0): an
 * org-provisioned account parking the flow in `passwordChangeRequired` /
 * `mfaEnrollRequired` renders the corresponding first-login skin inline —
 * same pattern as the TOTP branch, the challenge replaces the form. */
export function PasswordPanel(): ReactElement {
  const t = useT();
  const formName = useFormName("auth-password");
  const fieldError = useFieldError();
  return (
    <PasswordLogin>
      {(bag) => {
        const s = bag.state;
        if (s.step === "authenticated") {
          return <Result status="success" title={t(AUTH_I18N_KEYS.verificationSuccess)} />;
        }
        if (s.step === "passwordChangeRequired") {
          return <ForcedPasswordChangeCard challengeToken={s.challengeToken} />;
        }
        if (s.step === "mfaEnrollRequired") {
          return <MfaEnrollPanel challengeToken={s.challengeToken} />;
        }
        if (
          s.step === "totpRequired" ||
          s.step === "verifyingTotp" ||
          s.step === "totpError"
        ) {
          return (
            <TotpStepForm
              error={s.step === "totpError" ? s.error : undefined}
              submitting={s.step === "verifyingTotp"}
              onSubmit={bag.submitTotp}
              data-analytics="flow"
            />
          );
        }
        const err = s.step === "error" ? s.error : undefined;
        return (
          <Form
            name={formName}
            layout="vertical"
            onFinish={(v: { loginId?: string; password?: string }) =>
              bag.login(v.loginId ?? "", v.password ?? "")
            }
          >
            <Form.Item
              name="loginId"
              label={t(AUTH_I18N_KEYS.uiEmailLabel)}
              {...(err ? { validateStatus: "error" as const } : {})}
            >
              <Input autoFocus placeholder={t(AUTH_I18N_KEYS.uiEmailPlaceholder)} />
            </Form.Item>
            <Form.Item
              name="password"
              label={t(AUTH_I18N_KEYS.passwordLabel)}
              {...fieldError(err)}
            >
              <Input.Password placeholder={t(AUTH_I18N_KEYS.uiPasswordPlaceholder)} />
            </Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={s.step === "authenticating"}
            >
              {t(AUTH_I18N_KEYS.uiSubmit)}
            </Button>
          </Form>
        );
      }}
    </PasswordLogin>
  );
}

/**
 * The `password` channel's REGISTRATION-surface panel (`AuthPanel
 * mode="register"` — see `enabledRegistrationChannels`/`AuthPanel.tsx`'s
 * module doc). A SET-password form, deliberately NOT `PasswordPanel` (which
 * is the LOGIN form for an existing account): email is optional here (THE
 * IDENTITY MODEL — omitting it on an anonymous session only makes the guest
 * account portable, it does not register/promote; see
 * `passwordRegisterFlow.ts`'s doc), password + confirm are required.
 */
export function PasswordRegisterPanel(props: {
  /** Called with the answer just before the session takes it. */
  onRegistered?: (result: AuthResponse) => void;
}): ReactElement {
  const t = useT();
  const formName = useFormName("auth-register");
  const errorShown = useErrorShown();
  return (
    <PasswordRegister onRegistered={props.onRegistered}>
      {(bag) => {
        const s = bag.state;
        if (s.step === "registered") {
          return <Result status="success" title={t(AUTH_I18N_KEYS.verificationSuccess)} />;
        }
        const err = s.step === "error" ? s.error : undefined;
        return (
          <Form
            name={formName}
            layout="vertical"
            onFinish={(v: { email?: string; password?: string; confirmPassword?: string }) =>
              bag.register({
                ...(v.email ? { email: v.email } : {}),
                password: v.password ?? "",
              })
            }
          >
            <ErrorAlert error={errorShown(err)} style={{ marginBottom: spacing[4] }} />
            <Form.Item name="email" label={t(AUTH_I18N_KEYS.uiEmailLabel)}>
              <Input autoFocus placeholder={t(AUTH_I18N_KEYS.uiEmailPlaceholder)} autoComplete="email" />
            </Form.Item>
            <Form.Item name="password" label={t(AUTH_I18N_KEYS.passwordLabel)}>
              <Input.Password placeholder={t(AUTH_I18N_KEYS.uiPasswordPlaceholder)} autoComplete="new-password" />
            </Form.Item>
            <Form.Item
              name="confirmPassword"
              label={t(AUTH_I18N_KEYS.uiRegisterConfirmLabel)}
              dependencies={["password"]}
              rules={[
                ({ getFieldValue }) => ({
                  validator(_rule, value: string | undefined) {
                    if (getFieldValue("password") === value) {
                      return Promise.resolve();
                    }
                    return Promise.reject(new Error(t(AUTH_I18N_KEYS.uiRegisterMismatch)));
                  },
                }),
              ]}
            >
              <Input.Password autoComplete="new-password" />
            </Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={s.step === "registering"}
              data-analytics="flow"
            >
              {t(AUTH_I18N_KEYS.uiRegisterSubmit)}
            </Button>
          </Form>
        );
      }}
    </PasswordRegister>
  );
}

/** Map the QR flow step to antd's `<QRCode status>` (RULE 6 — states are
 * expressed by the primitive, not hand-drawn overlays). */
function qrStatus(step: QrLoginState["step"]): "active" | "expired" | "loading" {
  switch (step) {
    case "generating":
      return "loading";
    case "rejected":
    case "error":
      return "expired";
    default:
      return "active";
  }
}

/** QR panel — inline, renders the code immediately (RULE 6). */
export function QrPanel(): ReactElement {
  const t = useT();
  return (
    <QrLogin>
      {(bag) => (
        <QrPanelBody
          state={bag.state}
          onStart={() => bag.start("login_request", "/")}
          hint={t(AUTH_I18N_KEYS.uiQrHint)}
          regeneratingHint={t(AUTH_I18N_KEYS.secQrRegenerating)}
          retryLabel={t(AUTH_I18N_KEYS.secQrRetry)}
        />
      )}
    </QrLogin>
  );
}

function QrPanelBody(props: {
  state: QrLoginState;
  onStart: () => void;
  hint: string;
  regeneratingHint: string;
  retryLabel: string;
}): ReactElement {
  const { state, onStart } = props;
  const formatError = useFormatFlowError();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    onStart();
  }, [onStart]);
  // Same latch as the settings-page QrDeviceLinkPanel (owner UX audit,
  // client-frontend reference semantics): distinguishes the first
  // generate from an auto-regenerate after the backend reports `expired`,
  // so this surface says so instead of silently swapping the old code for a
  // spinner with zero explanation.
  const hadKeyRef = useRef(false);
  if (state.step === "awaitingScan") hadKeyRef.current = true;
  const scanUrl = state.step === "awaitingScan" ? state.scanUrl : "-";
  return (
    <Flex vertical align="center" gap="middle">
      {/* The quiet zone, the contrast exemption and the size all live in
          `QrCanvas` — this block used to be duplicated verbatim here and in
          the settings page's `QrDeviceLinkPanel`, disable comment and all. */}
      <QrCanvas value={scanUrl} status={qrStatus(state.step)} onRefresh={onStart} />
      {/* A failed generate/poll used to land here as `status="expired"` on
          the code above and NOTHING else — visually a slightly greyed square,
          indistinguishable from a code that merely aged out, with no message,
          no code and no console line. The sibling `QrDeviceLinkPanel` has
          always stated its errors; the surface people actually sign in on
          must too. `error.403.qr_device_mismatch` (polling a key this browser
          did not mint) is the case that made this unmissable: nothing about
          it is recoverable by waiting, and waiting was the only thing the
          panel suggested. */}
      {state.step === "error" ? (
        <Flex vertical align="center" gap="small">
          <Alert type="error" showIcon title={formatError(state.error)} />
          <Button onClick={onStart} data-analytics="flow">
            {props.retryLabel}
          </Button>
        </Flex>
      ) : (
        <Typography.Text type="secondary">
          {state.step === "generating" && hadKeyRef.current ? props.regeneratingHint : props.hint}
        </Typography.Text>
      )}
    </Flex>
  );
}

/** Passkey panel — a single primary trigger (RULE 5). */
export function PasskeyPanel(): ReactElement {
  const t = useT();
  const errorShown = useErrorShown();
  return (
    <PasskeyLogin>
      {(bag) => {
        const s = bag.state;
        const err = "error" in s ? (s.error as FlowError) : undefined;
        // `navigator.credentials` missing (old browser, insecure context):
        // the default binding cannot run, the flow parks on
        // `awaitingAssertion` by design — so drop the spinner and say why,
        // instead of a button that loads forever.
        const stalled = s.step === "awaitingAssertion" && !isWebauthnSupported();
        return (
          <Flex vertical gap="middle">
            <Button
              type="primary"
              block
              loading={s.step !== "idle" && !("error" in s) && !stalled}
              onClick={() => bag.begin()}
              data-analytics="flow"
            >
              {t(AUTH_I18N_KEYS.uiPasskeyCta)}
            </Button>
            {stalled && (
              <Alert
                type="warning"
                showIcon
                title={t(AUTH_I18N_KEYS.passkeyUnsupported)}
              />
            )}
            <ErrorAlert error={errorShown(err)} />
          </Flex>
        );
      }}
    </PasskeyLogin>
  );
}

/** Magic-link panel — request form → "check your email" (RULE 11). */
export function MagicLinkPanel(): ReactElement {
  const t = useT();
  const formName = useFormName("auth-magic-link");
  const fieldError = useFieldError();
  return (
    <MagicLink>
      {(bag) => {
        const s = bag.state;
        if (s.step === "sent") {
          return (
            <Result
              status="success"
              title={t(AUTH_I18N_KEYS.uiMagicLinkSentTitle)}
              subTitle={t(AUTH_I18N_KEYS.uiMagicLinkSentBody)}
            />
          );
        }
        const err = s.step === "error" ? s.error : undefined;
        return (
          <Form
            name={formName}
            layout="vertical"
            onFinish={(v: { email?: string }) => bag.request(v.email ?? "")}
          >
            <Form.Item
              name="email"
              label={t(AUTH_I18N_KEYS.uiEmailLabel)}
              {...fieldError(err)}
            >
              <Input autoFocus placeholder={t(AUTH_I18N_KEYS.uiEmailPlaceholder)} />
            </Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={s.step === "requesting"}
            >
              {t(AUTH_I18N_KEYS.uiMagicLinkCta)}
            </Button>
          </Form>
        );
      }}
    </MagicLink>
  );
}

/**
 * Social panel — one button per configured OAuth provider (owner directive
 * point 1/4: OAuth is a GROUP of provider buttons, never a single form or a
 * tab). Each button is a direct, full-page redirect
 * (`authUrls(base).oauthAuthorize`, auth-sa.md §7 option A) — no client state,
 * no dialog needed, which is why `resolveInteraction("oauth", …)` defaults to
 * `"redirect"` in `channels.ts`. Rendered inline in the bottom icon row AND
 * (identically) inside the overflow dialog when a plan places `oauth` there.
 */
export function OAuthPanel(props: {
  providers: readonly OAuthProviderInfo[];
  /** `location.href` by default — where the provider redirects back to. */
  redirectUri?: string;
  /**
   * Advertising capture from the host's landing page, written onto the
   * authorize address as the flat query stapel-auth parks for the callback
   * (see `attributionQuery`). This door REGISTERS as readily as the code
   * channels do — an account created by "continue with Google" is exactly the
   * conversion a campaign paid for — and until this prop existed it was the
   * one door of the panel that could not say so, which is the whole reason a
   * storefront ended up hand-building the URL.
   *
   * A function is read at RENDER, not at the press: this is an `<a href>`, so
   * the address has to be complete before anyone can click it, and a browser
   * that follows a link the panel has not re-rendered would otherwise send a
   * stale one. A capture that is still landing when the screen mounts
   * therefore reaches the door on the next render — for the verify call, where
   * the object rides a request body the flow builds at submit time, the same
   * prop is read later (`OtpFlowDeps.attribution`).
   */
  attribution?: SignupAttribution | (() => SignupAttribution | undefined);
  /** Per-provider icon override (keyed by provider id), e.g. `{ google: <MyGoogleMark/> }`. */
  iconOverrides?: Readonly<Record<string, ReactNode>>;
}): ReactElement {
  const api = useAuthApi();
  const session = useAuthSession();
  const redirectUri =
    props.redirectUri ??
    (typeof window !== "undefined" ? window.location.href : "/");
  const attribution =
    typeof props.attribution === "function"
      ? props.attribution()
      : props.attribution;
  // No attribution and no extra parameters are the SAME address the panel has
  // always built — a host that passes nothing gets a byte-identical door.
  const params =
    attribution === undefined ? undefined : attributionQuery(attribution);
  return (
    <Flex vertical gap="small" style={{ width: "100%" }} data-testid="oauth-panel">
      {props.providers.map((provider) => {
        const href = authUrls(api.client.baseUrl).oauthAuthorize(
          provider.id,
          params === undefined
            ? redirectUri
            : { redirect_uri: redirectUri, params }
        );
        const icon = props.iconOverrides?.[provider.id] ?? (
          <Avatar size="small">{provider.name.slice(0, 1).toUpperCase()}</Avatar>
        );
        return (
          <Button
            key={provider.id}
            block
            href={href}
            onClick={() => void session.signInStarts?.()}
            icon={icon}
            data-analytics="flow"
          >
            {provider.name}
          </Button>
        );
      })}
    </Flex>
  );
}

/** SSO domain-lookup panel (auth-sa.md §18). A real form — domain in, look up,
 * then a full-page redirect to the resolved org's IdP — so it always opens as
 * a DIALOG from the overflow menu (owner directive point 3), never a tab. */
export function SsoPanel(): ReactElement {
  const t = useT();
  const formName = useFormName("auth-sso");
  // A form field's `help` line is copy-only by design: a `HTTP 500` stamped
  // under a domain input would be noise where an inline hint belongs.
  const fieldError = useFieldError();
  return (
    <SsoDiscovery>
      {(bag) => {
        const s: SsoState = bag.state;
        const err = s.step === "error" ? s.error : undefined;
        const resolved = s.step === "resolved" ? s.result : undefined;
        return (
          <Flex vertical gap="middle">
            <Form
              name={formName}
              layout="vertical"
              onFinish={(v: { domain?: string }) => bag.lookup(v.domain ?? "")}
            >
              <Form.Item
                name="domain"
                label={t(AUTH_I18N_KEYS.uiSsoDomainLabel)}
                {...fieldError(err)}
              >
                <Input autoFocus placeholder={t(AUTH_I18N_KEYS.uiSsoDomainPlaceholder)} />
              </Form.Item>
              <Button type="primary" htmlType="submit" block loading={s.step === "looking"}>
                {t(AUTH_I18N_KEYS.uiSubmit)}
              </Button>
            </Form>
            {resolved && resolved.sso_required && resolved.org_slug && (
              <Button
                type="primary"
                block
                onClick={() => bag.beginLogin(resolved.org_slug as string)}
                data-analytics="flow"
              >
                {t(AUTH_I18N_KEYS.uiSsoContinue)}
              </Button>
            )}
          </Flex>
        );
      }}
    </SsoDiscovery>
  );
}
