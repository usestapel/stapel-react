/**
 * The forms that send a code to a contact and take it: used by the security
 * cards and by the step after a sign-up.
 */
import { useId, useRef, useState } from "react";
import type { ElementRef, ReactElement } from "react";
import { Alert, Button, Flex, Form, Input, Typography } from "antd";
import { GatedButton } from "@stapel/tokens-antd/skin";
import { useFormatFlowError, useT } from "@stapel/core";
import { spacing } from "@stapel/tokens";
import type { OtpChannel } from "../api/types.js";
import type { ContactCodeForm } from "../headless/useContactCode.js";
import type { ContactConfirm } from "../headless/useContactConfirm.js";
import { useOtpChannel, useOtpCodeEntry } from "../model/otpSignIn.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import type { AuthI18nKey } from "../i18n/keys.js";
import { OtpField } from "./OtpField.js";
import { PhoneField, usePhoneItem } from "./PhoneField.js";

/**
 * The same channel, spelled for the middle of a sentence. "Your old Phone has
 * been notified" is a label interpolated into prose with its capital intact
 * (visual pass N8); every `{channel}` placeholder takes THIS one, and only a
 * heading or a tab takes the capitalised one.
 */
export const CHANNEL_INLINE_LABEL: Record<OtpChannel, AuthI18nKey> = {
  email: AUTH_I18N_KEYS.uiChannelEmailInline,
  phone: AUTH_I18N_KEYS.uiChannelPhoneInline,
};

/** The code sent to the value: submitted as soon as every cell is filled. */
export function ContactCodeStep(props: {
  request: ContactCodeForm<{ readonly step: string }>;
  value: string;
  /** Offers another value to send the code to. */
  otherValueLabel: string;
  /** That offer stands beside the value instead of beside the resend. */
  otherValueBeside?: boolean | undefined;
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

  const hint = (
    <Typography.Text type="secondary" id={hintId} style={{ overflowWrap: "anywhere" }}>
      {t(AUTH_I18N_KEYS.secChangeNewCodeHint, { target: props.value })}
    </Typography.Text>
  );
  const otherValue = (
    <Button
      type="link"
      onClick={request.restart}
      disabled={busy}
      {...(props.otherValueBeside ? { style: { paddingInline: 0 } } : {})}
      data-analytics="flow"
    >
      {props.otherValueLabel}
    </Button>
  );
  return (
    <Flex vertical gap="middle">
      {props.otherValueBeside ? (
        <Flex align="center" wrap="wrap" style={{ columnGap: spacing[2] }}>
          {hint}
          {otherValue}
        </Flex>
      ) : (
        hint
      )}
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
        {!props.otherValueBeside && otherValue}
      </Flex>
    </Flex>
  );
}

/** Adds the contact to the current account, a first one or one it had: its
 * value, then the code. */
export function ConfirmContactForm(props: {
  channel: OtpChannel;
  confirm: ContactConfirm;
  /** The value to start from. */
  initial?: string | undefined;
  /** Offered beside the value on the code step, instead of "Use a different {channel}". */
  changeLabel?: string;
}): ReactElement {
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
        otherValueLabel={
          props.changeLabel ??
          t(AUTH_I18N_KEYS.secChangeOtherValueCta, { channel: t(CHANNEL_INLINE_LABEL[props.channel]) })
        }
        otherValueBeside={props.changeLabel !== undefined}
        data-analytics="flow"
      />
    );
  }
  return (
    <Form
      layout="vertical"
      initialValues={{ value: ("value" in state && state.value) || (props.initial ?? "") }}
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
export function ConfirmSessionEnded(props: {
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
