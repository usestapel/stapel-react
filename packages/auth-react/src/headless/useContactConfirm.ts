import { useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { OtpChannel } from "../api/types.js";
import { createContactConfirmFlow } from "../flows/contactConfirmFlow.js";
import type { ContactConfirmState } from "../flows/contactConfirmFlow.js";
import {
  useAuthAnalytics,
  useAuthApi,
  useAuthSession,
  useAuthSessionState,
} from "../model/context.js";
import { keepsCurrentAccount } from "../model/doors.js";
import { authQueryKeys } from "../model/queryKeys.js";
import { useContactCode } from "./useContactCode.js";
import type { ContactCodeForm } from "./useContactCode.js";

/** What {@link useContactConfirm} hands back. */
export interface ContactConfirm extends ContactCodeForm<ContactConfirmState> {
  /**
   * On `sessionEnded` while the session still looks signed in here: signs out,
   * so that the host shows its sign-in. `undefined` = already signed out.
   */
  readonly signInAgain: (() => void) | undefined;
}

/** Options of {@link useContactConfirm}. */
export interface ContactConfirmOptions {
  /** Send the first code to this value at once, without a form for it. */
  readonly sendTo?: string | undefined;
}

/**
 * Confirm an email or phone for the account that is signed in, for a skin's own
 * form. The account stays the same or the form ends in `sessionEnded`; do not
 * use `<PasswordlessLogin>` for this, it signs in to whichever account the
 * contact belongs to.
 *
 * Unmounting the form, a sign-out and another account give up the call on its
 * way: a late answer never becomes the session.
 */
export function useContactConfirm(
  channel: OtpChannel,
  options: ContactConfirmOptions = {}
): ContactConfirm {
  const api = useAuthApi();
  const analytics = useAuthAnalytics();
  const session = useAuthSession();
  const queryClient = useQueryClient();
  const signedIn = useAuthSessionState().status === "authenticated";
  const flow = useMemo(
    () =>
      createContactConfirmFlow({
        api,
        channel,
        analytics,
        currentUserId: () => session.getState().user?.id ?? null,
        serverKeepsAccount: () =>
          keepsCurrentAccount(queryClient.getQueryData(authQueryKeys.capabilities())),
        refreshAccess: () => session.getSessionManager().refresh(),
        onRefreshUnavailable: (listener) =>
          session.getSessionManager().on("session:refresh-unavailable", ({ status }) => {
            if (status === "authenticated") listener();
          }),
        onConfirmed: (result) => session.adopt(result),
        onOtherAccount: () => void session.logout(),
      }),
    [api, channel, analytics, session, queryClient]
  );
  const form = useContactCode(channel, flow);
  // Once for each flow, whichever value is named later.
  const { sendTo } = options;
  const sentBy = useRef<unknown>(null);
  useEffect(() => {
    if (!sendTo || sentBy.current === flow) return;
    sentBy.current = flow;
    void flow.requestCode(sendTo);
  }, [sendTo, flow]);
  // The answer to a code is for whoever submitted it: not for the next account,
  // nor for a page that has gone on.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    let id = session.getState().user?.id;
    const unsubscribe = session.subscribe(() => {
      const before = id;
      id = session.getState().user?.id;
      if (before !== undefined && id !== before) flow.stop?.(id === undefined ? "signedOut" : "otherAccount");
    });
    // Covers a session whose account is not known.
    const unhook = session.getSessionManager().registerLogoutHook(() => flow.stop?.("signedOut"));
    return () => {
      unsubscribe();
      unhook();
      mounted.current = false;
      // Strict mode mounts again at once.
      queueMicrotask(() => {
        if (!mounted.current) flow.stop?.();
      });
    };
  }, [session, flow]);
  const ended = form.state.step === "sessionEnded";
  // Signed in again beside this form: it starts over.
  useEffect(() => {
    if (signedIn && flow.machine.getState().step === "sessionEnded") flow.restart();
  }, [signedIn, flow]);
  return {
    ...form,
    signInAgain: ended && signedIn ? () => void session.logout() : undefined,
  };
}
