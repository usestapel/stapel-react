import type { Capabilities, OtpChannel, StapelUser } from "../api/types.js";
import { authDoorVerdict, keepsCurrentAccount } from "./doors.js";

const KINDS: readonly OtpChannel[] = ["email", "phone"];

/** A contact an account has and has not confirmed. */
export interface ContactToConfirm {
  readonly channel: OtpChannel;
  readonly value: string;
}

/** Does the account have this contact without having confirmed it? Not when the server does not say. */
export function isUnconfirmed(user: StapelUser | null | undefined, channel: OtpChannel): boolean {
  return !!user?.[channel] && !user.is_anonymous && user[`is_${channel}_verified`] === false;
}

/**
 * An unconfirmed contact the server says it can confirm for the signed-in
 * account: it sends codes to that kind and keeps them to the account
 * (`contact_proof.current_account`, stapel-auth 0.58).
 */
export function isConfirmable(
  user: StapelUser | null | undefined,
  channel: OtpChannel,
  capabilities: Capabilities | null | undefined
): boolean {
  return (
    isUnconfirmed(user, channel) &&
    keepsCurrentAccount(capabilities) &&
    authDoorVerdict(capabilities, channel) === true
  );
}

/**
 * The contact to ask a code for after a sign-up, the email first; `null` when
 * there is none or the server does not say that it can confirm it.
 */
export function contactToConfirm(
  user: StapelUser | null | undefined,
  capabilities: Capabilities | null | undefined
): ContactToConfirm | null {
  const channel = KINDS.find((kind) => isConfirmable(user, kind, capabilities));
  const value = channel && user?.[channel];
  return channel && value ? { channel, value } : null;
}
