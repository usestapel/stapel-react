/**
 * Two things the server tells an account about its email and phone:
 *
 *  - the contact just proven was listed in ANOTHER account, unconfirmed, and
 *    was removed from it: said once, by the response that proved it (or by the
 *    OAuth redirect). The session keeps it until it is dismissed;
 *  - a contact was removed from THIS account and has to be confirmed again:
 *    part of the user, gone once the account has a contact of that kind.
 *
 * Both are absent on an older backend, which reads as "nothing to say".
 */
import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { OtpChannel, StapelUser } from "../api/types.js";
import { useAuthSession, useAuthSessionState } from "./context.js";
import { useMe } from "./queries.js";
import { authQueryKeys } from "./queryKeys.js";

const KINDS: readonly OtpChannel[] = ["email", "phone"];

/** The contacts `user` has to confirm again; empty when the server does not say. */
export function contactsToConfirm(user: StapelUser | null | undefined): readonly OtpChannel[] {
  const listed: unknown = user?.contacts_to_confirm;
  return Array.isArray(listed) ? KINDS.filter((kind) => listed.includes(kind)) : [];
}

/**
 * {@link contactsToConfirm} of the current user: `me/`, or the session's user
 * until it is read. `me/` is read again when the session takes a new user
 * (a confirmation answers with one), so the notice leaves with its reason.
 * Pass `enabled: false` while nobody is signed in.
 */
export function useContactsToConfirm(enabled = true): readonly OtpChannel[] {
  const me = useMe(enabled);
  const { user } = useAuthSessionState();
  const queryClient = useQueryClient();
  const known = useRef(user);
  useEffect(() => {
    if (known.current === user) return;
    known.current = user;
    const queryKey = authQueryKeys.me();
    if (user === null || queryClient.getQueryData(queryKey) === undefined) return;
    void queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false });
  }, [user, queryClient]);
  return enabled ? contactsToConfirm(me.data ?? user) : [];
}

/** What is already known of {@link useContactsToConfirm}: asks nothing. */
export function useKnownContactsToConfirm(): readonly OtpChannel[] {
  const me = useMe(false);
  const { user } = useAuthSessionState();
  return contactsToConfirm(me.data ?? user);
}

/** What {@link useContactReleasedNotice} hands back. */
export interface ContactReleasedNotice {
  /** The contact just proven was removed from another account: say so. */
  readonly visible: boolean;
  /** Said and read; not shown again. */
  dismiss(): void;
}

/** The one-time notice, for any place the person lands on after the step. */
export function useContactReleasedNotice(): ContactReleasedNotice {
  const session = useAuthSession();
  const visible = useAuthSessionState().contactReleased === true;
  const dismiss = useCallback(() => session.dismissContactReleased(), [session]);
  return { visible, dismiss };
}
