import { useMemo, useState } from "react";
import { actionBlocked, useFlow } from "@stapel/core";
import type { ActionAvailability } from "@stapel/core";
import type { OtpChannel } from "../api/types.js";
import type { ContactCodeFlow, ContactCodeState } from "../flows/contactCodeFlow.js";
import type { FlowError } from "../flows/errors.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { useCodeLength, useOtpChannel, useResendCooldown } from "../model/otpSignIn.js";
import { useCapabilities } from "../model/queries.js";

const INVALID_CODE = "error.400.invalid_code";
const INVALID_CODE_ATTEMPTS = "error.400.invalid_code_attempts";

/** A form that sends a code to a contact and submits both. */
export interface ContactCodeForm<S> {
  readonly state: S;
  /** Draw the code step (`true`) or the value step. */
  readonly onCodeStep: boolean;
  /** The error to show, worded with the attempts left when the server says. */
  readonly error: FlowError | undefined;
  /**
   * Digits in the code on the screen, the same for as long as it is there;
   * `undefined` until the server has said. Draw no field then.
   */
  readonly codeLength: number | undefined;
  /** Delivery is mocked by the server: nothing really arrives. */
  readonly mockDelivery: boolean;
  /** May a code be sent, first or again; blocked with the seconds left. */
  readonly sendGate: ActionAvailability;
  /** May a code be entered: `false` while busy, waiting or needing a new one. */
  readonly canEnterCode: boolean;
  /** Send a code to `value`; an empty value is not sent. */
  requestCode(value: string): void;
  resend(): void;
  submitCode(code: string): void;
  restart(): void;
}

function worded(error: FlowError | undefined): FlowError | undefined {
  return error?.code === INVALID_CODE && typeof error.params["attempts_remaining"] === "number"
    ? { ...error, code: INVALID_CODE_ATTEMPTS }
    : error;
}

/** Drives a {@link ContactCodeFlow}: its waits, its error wording, its actions. */
export function useContactCode<S extends { readonly step: string }>(
  channel: OtpChannel,
  flow: ContactCodeFlow<S>
): ContactCodeForm<S> {
  const own = useFlow(flow.machine);
  const state = own as ContactCodeState | { readonly step: "" };
  const { mockDelivery } = useOtpChannel(channel);
  const resendPause = useCapabilities().data?.otp?.resend_cooldown_seconds;

  const wait = "wait" in state ? state.wait : undefined;
  const cooldown = useResendCooldown(wait === undefined ? 0 : (wait.seconds ?? resendPause));
  const [counted, setCounted] = useState(wait);
  if (counted !== wait) {
    setCounted(wait);
    cooldown.restart();
  }

  // One object per refusal: `useOtpCodeEntry` clears the field on a new one.
  const refusal = "error" in state ? state.error : undefined;
  const error = useMemo(() => worded(refusal), [refusal]);
  const onCodeStep =
    state.step === "codeSent" ||
    state.step === "verifying" ||
    (state.step === "requestingCode" && state.sent > 0);
  const codeLength = useCodeLength(
    channel,
    onCodeStep ? state.codeLength : undefined,
    onCodeStep ? state.sent : null
  );
  return {
    state: own,
    onCodeStep,
    error,
    codeLength,
    mockDelivery,
    sendGate:
      onCodeStep || cooldown.canResend
        ? cooldown.gate
        : actionBlocked(AUTH_I18N_KEYS.uiSendCodeIn, { s: cooldown.secondsLeft }),
    canEnterCode:
      state.step === "codeSent" &&
      state.codeUsable &&
      (!state.submitWaits || cooldown.canResend),
    requestCode: (value) => {
      if (cooldown.canResend && value.trim() !== "") void flow.requestCode(value);
    },
    resend: () => {
      if (cooldown.canResend) void flow.resend();
    },
    submitCode: (code) => {
      void flow.submitCode(code);
    },
    restart: flow.restart,
  };
}
