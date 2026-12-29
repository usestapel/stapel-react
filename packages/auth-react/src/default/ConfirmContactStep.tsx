import { useEffect, useId } from "react";
import type { ReactElement } from "react";
import { Button, Flex, Spin, Typography } from "antd";
import { useT } from "@stapel/core";
import type { ContactToConfirm } from "../model/contactToConfirm.js";
import { useContactConfirm } from "../headless/useContactConfirm.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { ConfirmContactForm, ConfirmSessionEnded } from "./ContactCodeForms.js";

/**
 * The step after a sign-up: a code to the contact of the account, which is
 * signed in already. Never mandatory: "Not now" goes on without it.
 */
export function ConfirmContactStep(props: {
  contact: ContactToConfirm;
  headingLevel: 1 | 2 | 3;
  /** The step is over; `confirmed` is `false` after "Not now". */
  onDone: (confirmed: boolean) => void;
  /** "Not now" is a step of the instrumented after-sign-in flow. */
  "data-analytics": "flow";
}): ReactElement {
  const t = useT();
  const titleId = useId();
  const { contact, onDone } = props;
  const { channel, value } = contact;
  const email = channel === "email";
  const confirm = useContactConfirm(channel, { sendTo: value });
  const { state } = confirm;
  const confirmed = state.step === "confirmed";
  useEffect(() => {
    if (confirmed) onDone(true);
  }, [confirmed, onDone]);

  // The code to the contact of the sign-up goes out by itself.
  const sending =
    (state.step === "idle" && state.value === "") ||
    (state.step === "requestingCode" && state.sent === 0 && state.value === value);
  return (
    <Flex component="section" vertical gap="middle" aria-labelledby={titleId} data-testid="auth-confirm-contact">
      <Typography.Title level={props.headingLevel} id={titleId} style={{ margin: 0 }}>
        {t(email ? AUTH_I18N_KEYS.confirmEmailTitle : AUTH_I18N_KEYS.confirmPhoneTitle)}
      </Typography.Title>
      {state.step === "sessionEnded" ? (
        <ConfirmSessionEnded channel={channel} signInAgain={confirm.signInAgain} />
      ) : (
        <>
          {sending || confirmed ? (
            <Flex align="center" gap="small" role="status" aria-busy="true">
              <Spin size="small" />
              <Typography.Text type="secondary" style={{ overflowWrap: "anywhere" }}>
                {t(AUTH_I18N_KEYS.confirmSending, { target: value })}
              </Typography.Text>
            </Flex>
          ) : (
            <ConfirmContactForm
              channel={channel}
              confirm={confirm}
              initial={value}
              changeLabel={t(email ? AUTH_I18N_KEYS.confirmChangeEmail : AUTH_I18N_KEYS.confirmChangePhone)}
            />
          )}
          <Flex vertical gap="small">
            <Typography.Text type="secondary">{t(AUTH_I18N_KEYS.confirmLaterNote)}</Typography.Text>
            <Button block onClick={() => onDone(false)} data-analytics={props["data-analytics"]}>
              {t(AUTH_I18N_KEYS.confirmNotNow)}
            </Button>
          </Flex>
        </>
      )}
    </Flex>
  );
}
