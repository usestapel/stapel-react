import { useEffect, useMemo } from "react";
import type { ReactNode } from "react";
import type { OtpChannel } from "../api/types.js";
import { createPasswordChangeFlow } from "../flows/passwordChangeFlow.js";
import type { PasswordChangeState } from "../flows/passwordChangeFlow.js";
import { useFlow } from "@stapel/core";
import { useAuthAnalytics, useAuthApi, useAuthSession } from "../model/context.js";
import { dismissNotice } from "../model/sessionMembers.js";

export interface PasswordChangeBag {
  readonly state: PasswordChangeState;
  changeWithPassword(oldPassword: string, newPassword: string): void;
  requestOtp(method: OtpChannel): void;
  submitOtp(code: string, newPassword: string): void;
  reset(): void;
}

/**
 * Headless authenticated password change (auth-sa.md §4). Pair with
 * `usePasswordMethods()` to decide which tabs to render; call
 * `changeWithPassword` for the old-password tab or `requestOtp`/`submitOtp`
 * for the email/SMS tabs.
 */
export function PasswordChange(props: {
  children: (bag: PasswordChangeBag) => ReactNode;
}): ReactNode {
  const api = useAuthApi();
  const analytics = useAuthAnalytics();
  const session = useAuthSession();
  const flow = useMemo(
    () =>
      createPasswordChangeFlow({
        api,
        analytics,
        onAuthenticated: (r) => session.adopt(r),
      }),
    [api, analytics, session]
  );
  const state = useFlow(flow.machine);
  const changed = state.step === "changed";
  useEffect(() => {
    // The password is set: nothing is left to ask for.
    if (changed && session.getState().credentialsRemoved) dismissNotice(session, "dismissCredentialsRemoved");
  }, [changed, session]);
  return props.children({
    state,
    changeWithPassword: (oldPassword, newPassword) => {
      void flow.changeWithPassword(oldPassword, newPassword);
    },
    requestOtp: (method) => {
      void flow.requestOtp(method);
    },
    submitOtp: (code, newPassword) => {
      void flow.submitOtp(code, newPassword);
    },
    reset: flow.reset,
  });
}
