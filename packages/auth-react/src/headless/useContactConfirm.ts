import { useEffect, useMemo } from "react";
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

/**
 * Confirm an email or phone for the account that is signed in, for a skin's own
 * form. The account stays the same or the form ends in `sessionEnded`; do not
 * use `<PasswordlessLogin>` for this, it signs in to whichever account the
 * contact belongs to.
 */
export function useContactConfirm(channel: OtpChannel): ContactConfirm {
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
