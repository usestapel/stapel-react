/**
 * `<AuthenticatorChangePanel/>` — shared, channel-parametrized implementation
 * behind `<EmailChangePanel/>`/`<PhoneChangePanel/>`. Built entirely on
 * EXISTING pair surface, never rebuilt here:
 *
 *  - **Instant** (old-channel proof, applied immediately): the EXISTING
 *    `<AuthenticatorChange>` headless component (`headless/misc.tsx`), itself
 *    driving the EXISTING `authenticatorChangeFlow` state machine —
 *    request-old → verify-old → request-new → verify-new.
 *  - **Delayed** (14-day wait, no old-channel proof required): the EXISTING
 *    `useDelayedChangeStatus`/`useCancelDelayedChange` hooks, plus the new
 *    `useInitiateDelayedChange` mutation (same `changeDelayedInitiate` API
 *    call the flow doc already named — it just had no component wired to it
 *    yet).
 *
 * `useDelayedChangeStatus` is checked FIRST on every render: a pending
 * delayed change short-circuits the whole change UI in favor of a
 * pending-status banner with a cancel action (SPEC — "if a pending delayed
 * change already exists on mount, show that banner INSTEAD of the change
 * form").
 */
import { spacing } from "@stapel/tokens";
import { useState } from "react";
import type { ReactElement } from "react";
import { Alert, Button, Flex, Form, Input, Result, Spin, Typography } from "antd";
import { ErrorAlert, SkinConfirm } from "@stapel/tokens-antd/skin";
import { useErrorDisplay, useFormat, useFormatFlowError, useT } from "@stapel/core";
import type { AuthenticatorChangeBag } from "../../headless/misc.js";
import { AuthenticatorChange } from "../../headless/misc.js";
import type { DelayedChangeStatus, OtpChannel } from "../../api/types.js";
import { useCancelDelayedChange, useInitiateDelayedChange } from "../../model/mutations.js";
import { AuthDoorGate } from "../../headless/AuthDoorGate.js";
import { useCapabilities, useDelayedChangeStatus, useMe } from "../../model/queries.js";
import { AUTH_I18N_KEYS } from "../../i18n/keys.js";
import type { AuthI18nKey } from "../../i18n/keys.js";
import { OtpField } from "../OtpField.js";
import { PhoneField, usePhoneItem } from "../PhoneField.js";
import { SecurityCard } from "./SecurityListRow.js";

const CHANNEL_LABEL: Record<OtpChannel, AuthI18nKey> = {
  email: AUTH_I18N_KEYS.uiChannelEmail,
  phone: AUTH_I18N_KEYS.uiChannelPhone,
};
/**
 * The same channel, spelled for the middle of a sentence. "Your old Phone has
 * been notified" is a label interpolated into prose with its capital intact
 * (visual pass N8); every `{channel}` placeholder takes THIS one, and only a
 * heading or a tab takes {@link CHANNEL_LABEL}.
 */
const CHANNEL_INLINE_LABEL: Record<OtpChannel, AuthI18nKey> = {
  email: AUTH_I18N_KEYS.uiChannelEmailInline,
  phone: AUTH_I18N_KEYS.uiChannelPhoneInline,
};
/** Fallback when the backend omits `otp` metadata (stapel-auth <0.6.0). */
const DEFAULT_OTP_LENGTH = 6;

/** `j•••@x.com` — first local-part character kept, the rest collapsed. */
function maskEmail(value: string): string {
  const at = value.indexOf("@");
  if (at <= 0) return value;
  return `${value.slice(0, 1)}•••${value.slice(at)}`;
}

/** `+7 ••• ••• 12 34` — country digit(s) + last two pairs kept, the middle
 * collapsed. Best-effort formatting; exact grouping isn't a contract, only
 * "clearly masked, ends in something recognizable" is. */
function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 6) return value;
  const cc = digits.slice(0, Math.max(1, digits.length - 10));
  const last2 = digits.slice(-2);
  const prev2 = digits.slice(-4, -2);
  return `+${cc} ••• ••• ${prev2} ${last2}`;
}

function maskValue(channel: OtpChannel, value: string): string {
  return channel === "email" ? maskEmail(value) : maskPhone(value);
}

/** The delayed-strategy request form ("no access to your old {channel}?"):
 * collects the NEW value only — no old-channel proof, by design (the
 * trade-off is the 14-day wait the pending banner then displays). */
function DelayedRequestForm(props: { channel: OtpChannel; onStarted: () => void }): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const initiate = useInitiateDelayedChange(props.channel);
  const phoneItem = usePhoneItem({ required: true });
  const channelLabel = t(CHANNEL_INLINE_LABEL[props.channel]);

  return (
    <Form
      layout="vertical"
      onFinish={(v: { value?: string }) =>
        initiate.mutate(v.value ?? "", { onSuccess: props.onStarted })
      }
    >
      <Typography.Text type="secondary">
        {t(AUTH_I18N_KEYS.secChangeDelayedFormHint, { channel: channelLabel })}
      </Typography.Text>
      {initiate.isError && (
        <Alert
          type="error"
          showIcon
          style={{ margin: "12px 0" }}
          title={formatError({
            code: initiate.error.code,
            params: initiate.error.params,
            status: initiate.error.status,
            message: initiate.error.message,
            language: initiate.error.language,
          })}
        />
      )}
      <Form.Item
        name="value"
        label={t(AUTH_I18N_KEYS.secChangeNewValueLabel, { channel: channelLabel })}
        style={{ marginTop: spacing[3] }}
        {...(props.channel === "phone" ? { rules: phoneItem.rules } : {})}
      >
        {props.channel === "email" ? <Input autoFocus type="email" /> : <PhoneField autoFocus note={phoneItem.note} />}
      </Form.Item>
      <Button type="primary" htmlType="submit" block loading={initiate.isPending} data-analytics="flow">
        {t(AUTH_I18N_KEYS.secChangeDelayedSubmitCta)}
      </Button>
    </Form>
  );
}

/** Pending-delayed-change banner — replaces the entire change UI while a
 * delayed request is in flight. */
function PendingBanner(props: { channel: OtpChannel; status: DelayedChangeStatus }): ReactElement {
  const t = useT();
  const fmt = useFormat();
  const formatError = useFormatFlowError();
  const cancel = useCancelDelayedChange(props.channel);
  const [confirming, setConfirming] = useState(false);
  const s = props.status;
  const channelLabel = t(CHANNEL_INLINE_LABEL[props.channel]);

  return (
    <Flex vertical gap="middle">
      <Alert
        type="info"
        showIcon
        title={t(AUTH_I18N_KEYS.secChangePendingMessage, {
          value: s.new_value_masked ?? "",
          date: fmt.date(s.scheduled_at) ?? "",
          days: s.days_remaining ?? 0,
        })}
        description={t(AUTH_I18N_KEYS.secChangePendingNote, { channel: channelLabel })}
      />
      {cancel.isError && (
        <Alert
          type="error"
          showIcon
          title={formatError({
            code: cancel.error.code,
            params: cancel.error.params,
            status: cancel.error.status,
            message: cancel.error.message,
            language: cancel.error.language,
          })}
        />
      )}
      <Flex>
        {/* `SkinConfirm`, not `Popconfirm`: a popover anchored to a button is
            a desktop shape — on a phone it renders wherever it fits and its
            OK/Cancel land under the touch minimum. This OK abandons a change
            request that is days into its cooldown. */}
        <Button
          danger
          onClick={() => setConfirming(true)}
          data-analytics="none"
          data-analytics-reason="local-ui-open-cancel-change-confirm"
        >
          {t(AUTH_I18N_KEYS.secChangePendingCancel)}
        </Button>
        <SkinConfirm
          open={confirming}
          danger
          title={t(AUTH_I18N_KEYS.secChangeCancelConfirmTitle)}
          confirmLabel={t(AUTH_I18N_KEYS.secChangePendingCancel)}
          confirming={cancel.isPending}
          data-testid="change-cancel-confirm"
          onConfirm={() => {
            if (s.change_request_id) {
              cancel.mutate(s.change_request_id, {
                onSettled: () => setConfirming(false),
              });
              return;
            }
            setConfirming(false);
          }}
          onCancel={() => setConfirming(false)}
        />
      </Flex>
    </Flex>
  );
}

/** The instant-strategy journey — a genuine component (not hooks inlined in
 * the render-prop lambda), same rule every other security dialog in this
 * pair follows, plus the local "no access to old {channel}?" branch into the
 * delayed form. */
function ChangeJourney(props: {
  channel: OtpChannel;
  bag: AuthenticatorChangeBag;
  onDone: () => void;
  onDelayedStarted: () => void;
}): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const caps = useCapabilities();
  const [showDelayed, setShowDelayed] = useState(false);
  const phoneItem = usePhoneItem({ required: true });
  const { bag, channel } = props;
  const s = bag.state;
  const channelLabel = t(CHANNEL_INLINE_LABEL[channel]);
  const otpLength =
    (channel === "email" ? caps.data?.otp?.email_code_length : caps.data?.otp?.phone_code_length) ??
    DEFAULT_OTP_LENGTH;

  if (showDelayed && s.step === "idle") {
    return <DelayedRequestForm channel={channel} onStarted={props.onDelayedStarted} />;
  }

  if (s.step === "changed") {
    return (
      <Result
        status="success"
        title={t(AUTH_I18N_KEYS.secChangeSuccess, { channel: channelLabel })}
        extra={
          <Button type="primary" onClick={props.onDone} data-analytics="flow">
            {t(AUTH_I18N_KEYS.uiSubmit)}
          </Button>
        }
      />
    );
  }

  if (s.step === "error") {
    return (
      <Flex vertical gap="middle" align="center">
        <Alert type="error" showIcon title={formatError(s.error)} />
        <Button onClick={bag.reset} data-analytics="flow">
          {t(AUTH_I18N_KEYS.secChangeRetry)}
        </Button>
      </Flex>
    );
  }

  if (s.step === "idle") {
    return (
      <Flex vertical gap="middle">
        <Typography.Text type="secondary">
          {t(AUTH_I18N_KEYS.secChangeInstantHint, { channel: channelLabel })}
        </Typography.Text>
        <Button type="primary" block onClick={() => bag.startInstant(channel)} data-analytics="flow">
          {t(AUTH_I18N_KEYS.uiSendCode)}
        </Button>
        <Button type="link" onClick={() => setShowDelayed(true)} data-analytics="flow">
          {t(AUTH_I18N_KEYS.secChangeNoAccessCta, { channel: channelLabel })}
        </Button>
      </Flex>
    );
  }

  if (s.step === "requestingOld") {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }

  if (s.step === "oldCodeSent" || s.step === "verifyingOld") {
    return (
      <Form layout="vertical" onFinish={(v: { code?: string }) => bag.submitOldCode(v.code ?? "")}>
        <Typography.Text type="secondary">
          {t(AUTH_I18N_KEYS.secChangeOldCodeHint, {
            target: s.step === "oldCodeSent" ? s.target : "",
          })}
        </Typography.Text>
        <Form.Item name="code" label={t(AUTH_I18N_KEYS.otpEnterCode)} style={{ marginTop: spacing[3] }}>
          <OtpField aria-label={t(AUTH_I18N_KEYS.otpEnterCode)} length={otpLength} autoFocus />
        </Form.Item>
        <Button
          type="primary"
          htmlType="submit"
          block
          loading={s.step === "verifyingOld"}
          data-analytics="flow"
        >
          {t(AUTH_I18N_KEYS.secChangeConfirmCta)}
        </Button>
      </Form>
    );
  }

  if (s.step === "oldVerified" || s.step === "requestingNew") {
    return (
      <Form layout="vertical" onFinish={(v: { value?: string }) => bag.requestNew(v.value ?? "")}>
        <Form.Item
          name="value"
          label={t(AUTH_I18N_KEYS.secChangeNewValueLabel, { channel: channelLabel })}
          {...(channel === "phone" ? { rules: phoneItem.rules } : {})}
        >
          {channel === "email" ? <Input autoFocus type="email" /> : <PhoneField autoFocus note={phoneItem.note} />}
        </Form.Item>
        <Button
          type="primary"
          htmlType="submit"
          block
          loading={s.step === "requestingNew"}
          data-analytics="flow"
        >
          {t(AUTH_I18N_KEYS.secChangeRequestNewCta, { channel: channelLabel })}
        </Button>
      </Form>
    );
  }

  // newCodeSent / verifyingNew — the only remaining steps.
  return (
    <Form layout="vertical" onFinish={(v: { code?: string }) => bag.submitNewCode(v.code ?? "")}>
      <Typography.Text type="secondary">
        {t(AUTH_I18N_KEYS.secChangeNewCodeHint, {
          target: s.step === "newCodeSent" ? s.target : "",
        })}
      </Typography.Text>
      <Form.Item name="code" label={t(AUTH_I18N_KEYS.otpEnterCode)} style={{ marginTop: spacing[3] }}>
        <OtpField aria-label={t(AUTH_I18N_KEYS.otpEnterCode)} length={otpLength} autoFocus />
      </Form.Item>
      <Button
        type="primary"
        htmlType="submit"
        block
        loading={s.step === "verifyingNew"}
        data-analytics="flow"
      >
        {t(AUTH_I18N_KEYS.secChangeConfirmCta)}
      </Button>
    </Form>
  );
}

/** Full email/phone change screen: masked current value + a "Change"
 * trigger that opens the instant flow (default) or, via a secondary link,
 * the delayed one — OR, if a delayed change is already pending, the pending
 * banner in place of all of the above. Renders nothing where the channel's
 * door is closed: the server mounts `<channel>/change/*` only while that
 * channel signs in or registers (`../../model/doors.ts`). */
export function AuthenticatorChangePanel(props: { readonly channel: OtpChannel }): ReactElement {
  return (
    <AuthDoorGate door={props.channel}>
      <AuthenticatorChangeBody channel={props.channel} />
    </AuthDoorGate>
  );
}

function AuthenticatorChangeBody(props: { readonly channel: OtpChannel }): ReactElement {
  const t = useT();
  // Never the raw `.message` — for a response with no error envelope that
  // is the transport's own "Request failed with status 500" (owner report
  // 2026-08-09). `useErrorText` folds any thrown value into the one dialect.
  const errorDisplay = useErrorDisplay(AUTH_I18N_KEYS.unknownError);
  const { channel } = props;
  const me = useMe();
  const delayedStatus = useDelayedChangeStatus(channel);
  const [open, setOpen] = useState(false);
  const channelLabel = t(CHANNEL_INLINE_LABEL[channel]);
  const currentValue = channel === "email" ? me.data?.email : me.data?.phone;
  const testId = channel === "email" ? "email-change-panel" : "phone-change-panel";

  return (
    <SecurityCard title={t(CHANNEL_LABEL[channel])} data-testid={testId}>
      <Flex vertical gap="middle" style={{ width: "100%" }}>
        {me.isLoading || delayedStatus.isLoading ? (
          <Spin size="small" />
        ) : delayedStatus.isError ? (
          <ErrorAlert error={errorDisplay(delayedStatus.error)} />
        ) : delayedStatus.data?.has_pending_change ? (
          <PendingBanner channel={channel} status={delayedStatus.data} />
        ) : open ? (
          <AuthenticatorChange>
            {(bag) => (
              <ChangeJourney
                channel={channel}
                bag={bag}
                onDone={() => {
                  setOpen(false);
                  bag.reset();
                }}
                onDelayedStarted={() => {
                  setOpen(false);
                  bag.reset();
                }}
              />
            )}
          </AuthenticatorChange>
        ) : (
          <Flex justify="space-between" align="center" wrap="wrap" gap="small">
            <Typography.Text>
              {t(AUTH_I18N_KEYS.secChangeCurrentValue, {
                channel: channelLabel,
                value: currentValue ? maskValue(channel, currentValue) : "—",
              })}
            </Typography.Text>
            <Button
              onClick={() => setOpen(true)}
              data-analytics="none"
              data-analytics-reason="local-ui-open-change-flow"
            >
              {t(AUTH_I18N_KEYS.secChangeCta, { channel: channelLabel })}
            </Button>
          </Flex>
        )}
      </Flex>
    </SecurityCard>
  );
}
