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
 *    `useDelayedChangeStatus`/`useCancelDelayedChange` hooks, plus
 *    `useDelayedContactChangeRequest`: a code goes to the new value, then both
 *    are submitted together.
 *
 * `useDelayedChangeStatus` is checked FIRST on every render: a pending
 * delayed change short-circuits the whole change UI in favor of a
 * pending-status banner with a cancel action (SPEC — "if a pending delayed
 * change already exists on mount, show that banner INSTEAD of the change
 * form").
 *
 * The delayed entry and form are shown only while `useDelayedContactChange`
 * says the surface is available; the pending banner does not depend on it. An
 * open journey stays mounted whatever the status read does next.
 */
import { spacing } from "@stapel/tokens";
import { useContext, useEffect, useId, useRef, useState } from "react";
import type { ElementRef, ReactElement } from "react";
import { Alert, Button, Flex, Form, Input, Result, Spin, Typography } from "antd";
import { ErrorAlert, GatedButton, SkinConfirm } from "@stapel/tokens-antd/skin";
import { useErrorDisplay, useFormat, useFormatFlowError, useT } from "@stapel/core";
import type { AuthenticatorChangeBag } from "../../headless/misc.js";
import { AuthenticatorChange } from "../../headless/misc.js";
import type { DelayedChangeStatus, OtpChannel } from "../../api/types.js";
import { useCancelDelayedChange } from "../../model/mutations.js";
import { AuthDoorGate } from "../../headless/AuthDoorGate.js";
import type { ContactCodeForm } from "../../headless/useContactCode.js";
import { useContactConfirm } from "../../headless/useContactConfirm.js";
import type { ContactConfirm } from "../../headless/useContactConfirm.js";
import { useDelayedContactChangeRequest } from "../../headless/useDelayedContactChangeRequest.js";
import { useDelayedContactChange } from "../../model/delayedContactChange.js";
import type { DelayedContactChange } from "../../model/delayedContactChange.js";
import {
  useContactReleasedNotice,
  useContactsToConfirm,
  useKnownContactsToConfirm,
} from "../../model/contactNotices.js";
import { useAuthSessionState } from "../../model/context.js";
import { useOtpChannel, useOtpCodeEntry } from "../../model/otpSignIn.js";
import { useCapabilities, useMe } from "../../model/queries.js";
import { AUTH_I18N_KEYS } from "../../i18n/keys.js";
import type { AuthI18nKey } from "../../i18n/keys.js";
import { ContactReleasedNotice, ContactReleasedNoticePlaced } from "../ContactReleasedNotice.js";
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
 * the NEW value, then the code sent to it — no old-channel proof, by design
 * (the trade-off is the 14-day wait the pending banner then displays). */
function DelayedRequestForm(props: {
  channel: OtpChannel;
  surface: DelayedContactChange;
  onStarted: () => void;
  /** The surface went away under the form. */
  onWithdrawn: () => void;
}): ReactElement | null {
  const t = useT();
  const formatError = useFormatFlowError();
  const phoneItem = usePhoneItem({ required: true });
  const { surface, onWithdrawn } = props;
  const request = useDelayedContactChangeRequest(props.channel, {
    onRequested: props.onStarted,
    onUnavailable: surface.reportRequestError,
  });
  const channelLabel = t(CHANNEL_INLINE_LABEL[props.channel]);
  // A code already sent outlives a failed capabilities read, not a plain "off".
  const allowed = request.onCodeStep ? surface.canContinue : surface.available;
  useEffect(() => {
    if (!allowed) onWithdrawn();
  });
  if (!allowed) return null;

  // A new code starts with an empty field.
  if (request.onCodeStep && "sent" in request.state) {
    return (
      <ContactCodeStep
        key={request.state.sent}
        request={request}
        value={request.state.value}
        channelLabel={channelLabel}
        data-analytics="flow"
      />
    );
  }

  return (
    <Form
      layout="vertical"
      initialValues={{ value: "value" in request.state ? request.state.value : "" }}
      onFinish={(v: { value?: string }) => request.requestCode(v.value ?? "")}
    >
      <Typography.Text type="secondary">
        {t(AUTH_I18N_KEYS.secChangeDelayedFormHint, { channel: channelLabel })}
      </Typography.Text>
      {request.error && (
        <Alert
          type="error"
          showIcon
          style={{ margin: "12px 0" }}
          title={formatError(request.error)}
        />
      )}
      <Form.Item
        name="value"
        label={t(AUTH_I18N_KEYS.secChangeNewValueLabel, { channel: channelLabel })}
        style={{ marginTop: spacing[3] }}
        rules={
          props.channel === "phone"
            ? phoneItem.rules
            : [
                {
                  required: true,
                  whitespace: true,
                  message: t(AUTH_I18N_KEYS.secChangeValueRequired, { channel: channelLabel }),
                },
              ]
        }
      >
        {props.channel === "email" ? <Input autoFocus type="email" /> : <PhoneField autoFocus note={phoneItem.note} />}
      </Form.Item>
      <GatedButton
        gate={request.sendGate}
        type="primary"
        htmlType="submit"
        block
        loading={request.state.step === "requestingCode"}
        testId="delayed-change-send"
        data-analytics="flow"
      >
        {t(AUTH_I18N_KEYS.secChangeRequestNewCta, { channel: channelLabel })}
      </GatedButton>
    </Form>
  );
}

/** The code sent to the value: submitted as soon as every cell is filled. */
function ContactCodeStep(props: {
  request: ContactCodeForm<{ readonly step: string }>;
  value: string;
  channelLabel: string;
  /** Marker only: the submit happens on the field's auto-fill. */
  "data-analytics": "flow";
}): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const { request } = props;
  const { step } = request.state;
  const busy = step !== "codeSent";
  const field = useRef<ElementRef<typeof OtpField>>(null);
  const hintId = useId();
  const errorId = useId();
  const { code, onChange } = useOtpCodeEntry({
    length: request.codeLength,
    error: request.error,
    submitting: !request.canEnterCode,
    onSubmit: request.submitCode,
    onCleared: () => field.current?.focus(),
  });

  return (
    <Flex vertical gap="middle">
      <Typography.Text type="secondary" id={hintId}>
        {t(AUTH_I18N_KEYS.secChangeNewCodeHint, { target: props.value })}
      </Typography.Text>
      {request.mockDelivery && (
        <Typography.Text type="warning">{t(AUTH_I18N_KEYS.otpMockDelivery)}</Typography.Text>
      )}
      <OtpField
        ref={field}
        length={request.codeLength}
        value={code}
        onChange={onChange}
        autoFocus
        disabled={!request.canEnterCode}
        aria-label={t(AUTH_I18N_KEYS.otpEnterCode)}
        aria-describedby={request.error ? `${hintId} ${errorId}` : hintId}
        {...(request.error ? { status: "error" as const, "aria-invalid": true } : {})}
      />
      {request.error && (
        <div id={errorId}>
          <Alert type="error" showIcon title={formatError(request.error)} />
        </div>
      )}
      <Flex justify="space-between" align="center" wrap="wrap" gap="small">
        <GatedButton
          gate={request.sendGate}
          type="link"
          onClick={request.resend}
          loading={step === "requestingCode"}
          testId="delayed-change-resend"
          data-analytics="flow"
        >
          {t(AUTH_I18N_KEYS.otpResend)}
        </GatedButton>
        <Button
          type="link"
          onClick={request.restart}
          disabled={busy}
          data-analytics="flow"
        >
          {t(AUTH_I18N_KEYS.secChangeOtherValueCta, { channel: props.channelLabel })}
        </Button>
      </Flex>
    </Flex>
  );
}

/** Only a scheduled change is promised for its date. */
const PENDING_MESSAGE: Record<DelayedContactChange["schedule"], AuthI18nKey> = {
  scheduled: AUTH_I18N_KEYS.secChangePendingMessage,
  onHold: AUTH_I18N_KEYS.secChangePendingOnHold,
  unknown: AUTH_I18N_KEYS.secChangePendingUnknown,
};

/** Pending-delayed-change banner — replaces the entire change UI while a
 * delayed request is in flight. */
function PendingBanner(props: {
  channel: OtpChannel;
  status: DelayedChangeStatus;
  schedule: DelayedContactChange["schedule"];
}): ReactElement {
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
        title={t(PENDING_MESSAGE[props.schedule], {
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
  delayed: DelayedContactChange;
  /** Leave the journey for the pending banner or the refusal. */
  onClose: () => void;
}): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const caps = useCapabilities();
  const [showDelayed, setShowDelayed] = useState(false);
  const phoneItem = usePhoneItem({ required: true });
  const { bag, channel, delayed, onClose } = props;
  const s = bag.state;
  const channelLabel = t(CHANNEL_INLINE_LABEL[channel]);
  const otpLength =
    (channel === "email" ? caps.data?.otp?.email_code_length : caps.data?.otp?.phone_code_length) ??
    DEFAULT_OTP_LENGTH;

  // Nothing to change while a request is pending, unless a change is under way.
  const superseded = delayed.pending !== null && s.step === "idle";
  useEffect(() => {
    if (superseded) onClose();
  });

  if (showDelayed && s.step === "idle") {
    return (
      <DelayedRequestForm
        channel={channel}
        surface={delayed}
        onStarted={onClose}
        onWithdrawn={() => {
          setShowDelayed(false);
          if (delayed.refused) onClose();
        }}
      />
    );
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
        {delayed.available && (
          <Button type="link" onClick={() => setShowDelayed(true)} data-analytics="flow">
            {t(AUTH_I18N_KEYS.secChangeNoAccessCta, { channel: channelLabel })}
          </Button>
        )}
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

/** Full email/phone change screen. An account without a value is offered to add
 * one: the change routes prove the current value first, so they answer
 * `error.400.no_current_value` there. Otherwise the masked current value + a "Change"
 * trigger that opens the instant flow (default) or, via a secondary link,
 * the delayed one — OR, if a delayed change is already pending, the pending
 * banner in place of all of the above. Renders nothing where the channel's
 * door is closed: the server mounts `<channel>/change/*` only while that
 * channel signs in or registers (`../../model/doors.ts`). Only a contact the
 * server removed is still named there. */
export function AuthenticatorChangePanel(props: { readonly channel: OtpChannel }): ReactElement {
  return (
    <AuthDoorGate door={props.channel} closed={<ClosedContact channel={props.channel} />}>
      <AuthenticatorChangeBody channel={props.channel} />
    </AuthDoorGate>
  );
}

/** The contact was removed from the account: adding it again with a code puts it
 * back. */
function RemovedContact(props: {
  channel: OtpChannel;
  /** Nothing can be added here: only say what happened. */
  closed?: boolean;
  onConfirm?: () => void;
}): ReactElement {
  const t = useT();
  const channelLabel = t(CHANNEL_INLINE_LABEL[props.channel]);
  return (
    <Alert
      type="info"
      showIcon
      data-testid={`contact-removed-${props.channel}`}
      title={t(
        props.closed ? AUTH_I18N_KEYS.contactRemovedClosed : AUTH_I18N_KEYS.contactRemoved,
        { channel: channelLabel }
      )}
      action={
        props.onConfirm && (
          <Button
            size="small"
            onClick={props.onConfirm}
            data-analytics="none"
            data-analytics-reason="local-ui-open-confirm-contact"
          >
            {t(AUTH_I18N_KEYS.contactRemovedCta, { channel: channelLabel })}
          </Button>
        )
      }
    />
  );
}

/** A closed channel offers nothing, but still says that its contact is gone. */
function ClosedContact(props: { channel: OtpChannel }): ReactElement | null {
  const t = useT();
  if (!useKnownContactsToConfirm().includes(props.channel)) return null;
  return (
    <SecurityCard title={t(CHANNEL_LABEL[props.channel])}>
      <RemovedContact channel={props.channel} closed />
    </SecurityCard>
  );
}

/** Adds the contact to the current account, a first one or one it had: its
 * value, then the code. */
function ConfirmContactForm(props: { channel: OtpChannel; confirm: ContactConfirm }): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const { confirm } = props;
  const { state } = confirm;
  const info = useOtpChannel(props.channel);
  const phoneItem = usePhoneItem({ required: true });
  // A refusal of the number on screen replaces the server's about the last one sent.
  const [refused, setRefused] = useState(false);
  if (confirm.onCodeStep && "sent" in state) {
    return (
      <ContactCodeStep
        key={state.sent}
        request={confirm}
        value={state.value}
        channelLabel={t(CHANNEL_INLINE_LABEL[props.channel])}
        data-analytics="flow"
      />
    );
  }
  return (
    <Form
      layout="vertical"
      initialValues={{ value: "value" in state ? state.value : "" }}
      onFinish={(v: { value?: string }) => confirm.requestCode(v.value ?? "")}
      onFieldsChange={(_changed, all) =>
        setRefused(all.some((field) => (field.errors?.length ?? 0) > 0))
      }
      data-analytics="flow"
    >
      <Form.Item
        name="value"
        label={t(info.labelKey)}
        {...(props.channel === "phone" ? { rules: phoneItem.rules } : {})}
        {...(confirm.error && !refused
          ? { validateStatus: "error" as const, help: formatError(confirm.error) }
          : {})}
      >
        {props.channel === "phone" ? (
          <PhoneField autoFocus note={phoneItem.note} placeholder={t(info.placeholderKey)} />
        ) : (
          <Input autoFocus inputMode={info.inputMode} placeholder={t(info.placeholderKey)} />
        )}
      </Form.Item>
      <GatedButton
        gate={confirm.sendGate}
        type="primary"
        htmlType="submit"
        block
        loading={state.step === "requestingCode"}
        testId="contact-confirm-send"
        data-analytics="flow"
      >
        {t(AUTH_I18N_KEYS.uiSendCode)}
      </GatedButton>
    </Form>
  );
}

/** The confirmation stopped: nothing more can be done here without a sign-in. */
function ConfirmSessionEnded(props: {
  channel: OtpChannel;
  signInAgain: (() => void) | undefined;
}): ReactElement {
  const t = useT();
  const channelLabel = t(CHANNEL_INLINE_LABEL[props.channel]);
  return (
    <Alert
      type="warning"
      showIcon
      title={t(AUTH_I18N_KEYS.contactSessionEnded, { channel: channelLabel })}
      action={
        props.signInAgain && (
          <Button size="small" onClick={props.signInAgain} data-analytics="flow">
            {t(AUTH_I18N_KEYS.uiSubmit)}
          </Button>
        )
      }
    />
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
  const delayed = useDelayedContactChange(channel);
  const [open, setOpen] = useState(false);
  const removed = useContactsToConfirm().includes(channel);
  const [confirming, setConfirming] = useState(false);
  const confirm = useContactConfirm(channel);
  const confirmStep = confirm.state.step;
  const sessionEnded = confirming && confirmStep === "sessionEnded";
  // A call on its way decides first how the form ends.
  const settling = confirmStep === "requestingCode" || confirmStep === "verifying";
  // `me/`, or the session's user while that has no answer.
  const { user: sessionUser } = useAuthSessionState();
  const user = me.data ?? sessionUser;
  const currentValue = user?.[channel];
  // A guest has no account to add to: the server asks it to sign in.
  const addable = user !== null && !currentValue && !user.is_anonymous;
  if (confirming && !removed && !addable && !settling && !sessionEnded) setConfirming(false);
  // Said here only by the panel that proved the contact, and once per page.
  const placed = useContext(ContactReleasedNoticePlaced);
  const released = useContactReleasedNotice().visible;
  const [releasedBefore, setReleasedBefore] = useState(released);
  const [provedHere, setProvedHere] = useState(false);
  if (released !== releasedBefore) {
    setReleasedBefore(released);
    setProvedHere(released && (open || confirming));
  }
  const channelLabel = t(CHANNEL_INLINE_LABEL[channel]);
  const testId = channel === "email" ? "email-change-panel" : "phone-change-panel";
  const startConfirm = (): void => {
    confirm.restart();
    setConfirming(true);
  };

  if (sessionEnded) {
    return (
      <SecurityCard title={t(CHANNEL_LABEL[channel])} data-testid={testId}>
        <ConfirmSessionEnded channel={channel} signInAgain={confirm.signInAgain} />
      </SecurityCard>
    );
  }

  return (
    <SecurityCard title={t(CHANNEL_LABEL[channel])} data-testid={testId}>
      <Flex vertical gap="middle" style={{ width: "100%" }}>
        {provedHere && !placed && <ContactReleasedNotice />}
        {removed && (
          <RemovedContact
            channel={channel}
            {...(confirming
              ? {}
              : { onConfirm: startConfirm })}
          />
        )}
        {confirming && confirmStep !== "confirmed" && (
          <ConfirmContactForm channel={channel} confirm={confirm} />
        )}
        {delayed.refused && (
          <Alert type="info" showIcon title={t(AUTH_I18N_KEYS.secChangeDelayedUnavailable)} />
        )}
        {me.error && <ErrorAlert variant="inline" error={errorDisplay(me.error)} />}
        {delayed.error && <ErrorAlert variant="inline" error={errorDisplay(delayed.error)} />}
        {delayed.pending && (
          <PendingBanner channel={channel} status={delayed.pending} schedule={delayed.schedule} />
        )}
        {delayed.pending && !open ? null : (me.isLoading || delayed.loading) && !open ? (
          <Spin size="small" />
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
                delayed={delayed}
                onClose={() => {
                  setOpen(false);
                  bag.reset();
                }}
              />
            )}
          </AuthenticatorChange>
        ) : removed || confirming ? null : (
          <Flex justify="space-between" align="center" wrap="wrap" gap="small">
            <Typography.Text>
              {t(AUTH_I18N_KEYS.secChangeCurrentValue, {
                channel: channelLabel,
                value: currentValue ? maskValue(channel, currentValue) : "—",
              })}
            </Typography.Text>
            {(currentValue || addable) && (
              <Button
                onClick={currentValue ? () => setOpen(true) : startConfirm}
                data-analytics="none"
                data-analytics-reason="local-ui-open-contact-form"
              >
                {t(currentValue ? AUTH_I18N_KEYS.secChangeCta : AUTH_I18N_KEYS.secChangeAddCta, {
                  channel: channelLabel,
                })}
              </Button>
            )}
          </Flex>
        )}
      </Flex>
    </SecurityCard>
  );
}
