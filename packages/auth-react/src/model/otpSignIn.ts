/**
 * The one-time-code sign-in, as state a page in ANY skin drives.
 *
 * `<PasswordlessLogin>` owns the flow machine; this module is what a sign-in
 * PAGE needs around it and used to exist only inside the antd skin:
 *
 *  - {@link otpStage} — collapse the machine's steps into the
 *    screens a page actually draws (identifier, code, TOTP step-up, a
 *    first-login intermediate, already signed in, done), with the error and busy flag each one
 *    shows;
 *  - {@link useOtpChannel} — what the backend says about a channel: the code
 *    length, whether delivery is mocked, the field's copy keys and input mode;
 *  - {@link useResendCooldown} — the resend wait, seeded from the SERVER's
 *    `resend_cooldown_seconds` (the number the API enforces), stated as a
 *    reason rather than a greyed-out button;
 *  - {@link useOtpCodeEntry} — the code field: auto-submit the moment every
 *    cell is filled, never twice, cleared on a fresh error.
 *
 * No markup, no component library. The antd skin's `OtpPanel` is built on
 * these, so a Tailwind page and the default skin behave identically.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { actionAvailable, actionBlocked } from "@stapel/core";
import type { ActionAvailability } from "@stapel/core";
import type { Capabilities, OtpChannel, StapelUser } from "../api/types.js";
import type { FlowError } from "../flows/errors.js";
import { asCodeLength, sameCode } from "../flows/codeLength.js";
import type { SentCode } from "../flows/codeLength.js";
import type { OtpState } from "../flows/otpFlow.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import type { AuthI18nKey } from "../i18n/keys.js";
import { useCapabilities } from "./queries.js";

/**
 * Code length of a server whose answer has none (`otp` left out): what
 * stapel-auth issues by default. Never a stand-in for an answer that is not
 * there yet.
 */
export const DEFAULT_OTP_LENGTH: number = 6;

/**
 * Resend wait for a backend too old to send `resend_cooldown_seconds`. The
 * server's value wins whenever it is there: the countdown a person obeys must
 * be the number the API enforces.
 */
export const RESEND_COOLDOWN_FALLBACK_S: number = 30;

/** The screen a one-time-code sign-in is on. */
export type OtpStage =
  | {
      readonly kind: "identifier";
      /** The request was refused (bad identifier, rate limit, lockout). */
      readonly error: FlowError | undefined;
      /** A code request is in flight. */
      readonly submitting: boolean;
      /** What was entered so far: a field mounted on this screen starts from it. */
      readonly value: string | undefined;
    }
  | (SentCode & {
      readonly kind: "code";
      /** Where the code went, as the server masked it. */
      readonly target: string;
      readonly error: FlowError | undefined;
      /** The code is being verified. */
      readonly submitting: boolean;
      /** Seconds the server says to wait before a resend, when it said. */
      readonly resendAfter: number | undefined;
    })
  | {
      readonly kind: "totp";
      readonly error: FlowError | undefined;
      readonly submitting: boolean;
    }
  | {
      /** First login: the account must set a new password. */
      readonly kind: "passwordChange";
      /** The first-login challenge the intermediate screen answers. */
      readonly challengeToken: string;
    }
  | {
      /** First login: the account must enrol a second factor. */
      readonly kind: "mfaEnroll";
      readonly challengeToken: string;
    }
  | {
      /** The browser is signed in already: go on as that account, or sign out. */
      readonly kind: "alreadySignedIn";
      /** The account; `null` when it is not known, or not yet. */
      readonly user: StapelUser | null;
      /** The account is not shown to have the contact that was entered. */
      readonly mismatch?: boolean | undefined;
      /** The action in flight. */
      readonly pending: "continue" | "signOut" | undefined;
    }
  | { readonly kind: "authenticated" };

/**
 * Collapse the OTP flow's state into the screen to draw. A TOTP lockout goes
 * back to the identifier screen with its error: the challenge is spent and a
 * fresh code is needed.
 */
export function otpStage(state: OtpState): OtpStage {
  switch (state.step) {
    case "alreadySignedIn":
      return { kind: "alreadySignedIn", user: state.user, mismatch: state.mismatch, pending: state.pending };
    case "authenticated":
    case "continued":
      return { kind: "authenticated" };
    case "passwordChangeRequired":
      return { kind: "passwordChange", challengeToken: state.challengeToken };
    case "mfaEnrollRequired":
      return { kind: "mfaEnroll", challengeToken: state.challengeToken };
    case "totpRequired":
      return { kind: "totp", error: undefined, submitting: false };
    case "verifyingTotp":
      return { kind: "totp", error: undefined, submitting: true };
    case "totpError":
      return { kind: "totp", error: state.error, submitting: false };
    case "codeSent":
      return {
        kind: "code",
        target: state.target,
        ...sameCode(state),
        error: undefined,
        submitting: false,
        resendAfter: state.resendAfter,
      };
    case "verifying":
      return { kind: "code", target: state.target, ...sameCode(state), error: undefined, submitting: true, resendAfter: undefined };
    case "codeError":
      return { kind: "code", target: state.target, ...sameCode(state), error: state.error, submitting: false, resendAfter: undefined };
    case "requestError":
    case "locked":
      return { kind: "identifier", error: state.error, submitting: false, value: state.value };
    case "totpLocked":
      return { kind: "identifier", error: state.error, submitting: false, value: undefined };
    case "requesting":
      return { kind: "identifier", error: undefined, submitting: true, value: state.value };
    case "idle":
      return { kind: "identifier", error: undefined, submitting: false, value: state.value };
  }
}

/** What the backend says about one OTP channel. */
export interface OtpChannelInfo {
  /**
   * Digits in a code of this channel (the server's `otp.<channel>_code_length`);
   * `undefined` until the server has answered. Draw no field then. For the code
   * on the screen use {@link useCodeLength}.
   */
  readonly codeLength: number | undefined;
  /**
   * Delivery is mocked server-side: the code was issued and is verifiable,
   * but nothing was sent. A page says so — "code sent" would be a lie the
   * person waits on. The configured code itself is never shown. `false` until
   * the server has answered.
   */
  readonly mockDelivery: boolean;
  /** i18n key of the identifier field's label ("Email" / "Phone"). */
  readonly labelKey: AuthI18nKey;
  /** i18n key of the identifier field's placeholder. */
  readonly placeholderKey: AuthI18nKey;
  /** The `inputMode` the identifier field takes. */
  readonly inputMode: "email" | "tel";
  /** The capabilities are being read and there is no answer yet. */
  readonly loading: boolean;
}

/** One length of the document; the default only where the document came without it. */
function lengthOf(
  document: Capabilities | undefined,
  key: "email_code_length" | "phone_code_length" | "totp_code_length"
): number | undefined {
  // Servers and mocks may send less than the type says.
  const otp: Partial<Capabilities["otp"]> | undefined = document?.otp;
  return document && (asCodeLength(otp?.[key]) ?? DEFAULT_OTP_LENGTH);
}

/** Digits in an authenticator code; `undefined` until the server has answered. */
export function useTotpCodeLength(): number | undefined {
  return useHeldLength(lengthOf(useCapabilities().data, "totp_code_length"), "");
}

/** The first length known for each `code`. Without a code on the screen it follows. */
function useHeldLength(length: number | undefined, code: string | number | null): number | undefined {
  const [held, setHeld] = useState({ code, length });
  let shown = held;
  if (
    held.code !== code ||
    (held.length !== length && (code === null || held.length === undefined))
  ) {
    shown = { code, length };
    setHeld(shown);
  }
  return shown.length;
}

/**
 * How many cells to draw for a code that was sent: what the answer that sent it
 * said (`codeLength` of the stage or of the flow state), else what the
 * capabilities say of the channel; `undefined` until one of them is known.
 *
 * It stays as it is for one code, whatever a later read says. Call it in the
 * component that is mounted for one code, or pass as `code` a value that is
 * another one for each code sent and `null` while there is none.
 */
export function useCodeLength(
  channel: OtpChannel,
  sent: number | undefined,
  code: string | number | null = ""
): number | undefined {
  const { codeLength } = useOtpChannel(channel);
  return useHeldLength(sent ?? codeLength, code);
}

/** {@link OtpChannelInfo} for `channel`, from the backend's capabilities. */
export function useOtpChannel(channel: OtpChannel): OtpChannelInfo {
  const caps = useCapabilities();
  const email = channel === "email";
  return {
    codeLength: lengthOf(caps.data, email ? "email_code_length" : "phone_code_length"),
    mockDelivery: (email ? caps.data?.login?.email_mock : caps.data?.login?.phone_mock) ?? false,
    labelKey: email ? AUTH_I18N_KEYS.uiEmailLabel : AUTH_I18N_KEYS.uiPhoneLabel,
    placeholderKey: email ? AUTH_I18N_KEYS.uiEmailPlaceholder : AUTH_I18N_KEYS.uiPhonePlaceholder,
    inputMode: email ? "email" : "tel",
    loading: caps.isPending,
  };
}

/** What {@link useResendCooldown} hands back. */
export interface ResendCooldown {
  /** Seconds until a resend is allowed; `0` when it is. */
  readonly secondsLeft: number;
  readonly canResend: boolean;
  /**
   * The resend control's availability: blocked with `auth.ui.resend_in`
   * (`{ s }`) while the wait runs. A cooldown is a REASON: keep the control's
   * label stable and state the wait beside it.
   */
  readonly gate: ActionAvailability;
  /** Start the wait again — call it right after resending. */
  restart(): void;
}

/**
 * The resend wait for one code step, counting down once a second. Scoped to
 * the calling component, so one channel's wait never leaks into another.
 * `seconds` is the server's `resendAfter`; absent, the fallback applies.
 */
export function useResendCooldown(seconds?: number): ResendCooldown {
  const cooldown = seconds ?? RESEND_COOLDOWN_FALLBACK_S;
  const [left, setLeft] = useState(cooldown);
  useEffect(() => {
    if (left <= 0) return;
    const id = setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [left]);
  const restart = useCallback(() => setLeft(cooldown), [cooldown]);
  return {
    secondsLeft: left,
    canResend: left <= 0,
    gate: left > 0 ? actionBlocked(AUTH_I18N_KEYS.uiResendIn, { s: left }) : actionAvailable(),
    restart,
  };
}

/** Inputs of {@link useOtpCodeEntry}. */
export interface OtpCodeEntryOptions {
  /** Cells on the screen; another number clears them. `undefined`: none yet. */
  readonly length: number | undefined;
  /** The last verify error; a NEW error clears the field. */
  readonly error: FlowError | undefined;
  readonly submitting: boolean;
  readonly onSubmit: (code: string) => void;
  /** Called after an error cleared the field — put focus back on it. */
  readonly onCleared?: () => void;
}

/** What {@link useOtpCodeEntry} hands back. */
export interface OtpCodeEntry {
  readonly code: string;
  /** Feed every change of the code field here. */
  onChange(value: string): void;
}

/**
 * The code field's behaviour: auto-submit the moment `length` characters are
 * in (no "Confirm" button), guarded against a double submit — armed on the
 * submit, re-armed only by a fresh error, which also clears the field.
 */
export function useOtpCodeEntry(options: OtpCodeEntryOptions): OtpCodeEntry {
  const { length, error, submitting, onSubmit, onCleared } = options;
  const [code, setCode] = useState("");
  const submittedRef = useRef(false);
  const onClearedRef = useRef(onCleared);
  useEffect(() => {
    onClearedRef.current = onCleared;
  });

  useEffect(() => {
    if (!error) return;
    setCode("");
    submittedRef.current = false;
    onClearedRef.current?.();
  }, [error]);

  // Digits of a code of another length are of no use.
  const [cells, setCells] = useState(length);
  if (cells !== length) {
    setCells(length);
    setCode("");
  }
  useEffect(() => {
    submittedRef.current = false;
  }, [length]);

  const onChange = useCallback(
    (value: string): void => {
      setCode(value);
      if (value.length === length && !submittedRef.current && !submitting) {
        submittedRef.current = true;
        onSubmit(value);
      }
    },
    [length, submitting, onSubmit]
  );
  return { code, onChange };
}
