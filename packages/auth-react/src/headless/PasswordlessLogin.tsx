import { useContext, useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import type { OtpChannel, SignupAttribution } from "../api/types.js";
import { createOtpFlow } from "../flows/otpFlow.js";
import type { OtpState } from "../flows/otpFlow.js";
import type { TotpProof } from "../flows/passwordLoginFlow.js";
import { useFlow } from "@stapel/core";
import { useAuthAnalytics, useAuthApi, useAuthSession } from "../model/context.js";
import { authQueryKeys } from "../model/queryKeys.js";
import { signedInUser } from "../model/session.js";
import { sessionAccount } from "../model/sessionMembers.js";
import { pairBelongsTo } from "../model/tokenOwner.js";

/** Render-prop bag for {@link PasswordlessLogin}. */
export interface PasswordlessLoginBag {
  readonly state: OtpState;
  requestCode(channel: OtpChannel, value: string, captchaToken?: string): void;
  resend(captchaToken?: string): void;
  submitCode(code: string): void;
  /** Answer the TOTP step-up when `state.step === "totpRequired"`. */
  submitTotp(proof: TotpProof): void;
  /**
   * `alreadySignedIn`: go on as the account that is signed in. When that is not
   * the one in `state.user`, or `state.user` is `null`, the step stays with the
   * account in it, and the next call goes on.
   */
  continueSignedIn(): void;
  /** `alreadySignedIn`: sign out, then back to the form with its value. */
  signOut(): void;
  reset(): void;
}

/**
 * Headless Email/Phone OTP login (auth-sa.md §1–2). Owns an `otpFlow` machine
 * and hands its state + actions to a render prop — you supply the markup.
 *
 * ```tsx
 * <PasswordlessLogin>
 *   {({ state, requestCode, submitCode }) =>
 *     state.step === "codeSent"
 *       ? <CodeForm onSubmit={submitCode} />
 *       : <EmailForm onSubmit={(e) => requestCode("email", e)} />}
 * </PasswordlessLogin>
 * ```
 *
 * Draw `alreadySignedIn` too: the browser is signed in, no code was sent, and
 * `continueSignedIn` or `signOut` is what comes next.
 */
export function PasswordlessLogin(props: {
  children: (bag: PasswordlessLoginBag) => ReactNode;
  /** Advertising capture from the host's landing page, carried on the verify
   * call — see `OtpFlowDeps.attribution`. Absent, the body is byte-identical
   * to what this flow has always sent. */
  attribution?: SignupAttribution | (() => SignupAttribution | undefined);
  /**
   * The person goes on as the account that was signed in already. The session
   * may be unchanged, so a host that leaves the page when it changes leaves here.
   */
  onContinue?: (() => void) | undefined;
}): ReactNode {
  const api = useAuthApi();
  const analytics = useAuthAnalytics();
  const session = useAuthSession();
  // Optional: this component needs no query client of its own.
  const queryClient = useContext(QueryClientContext);
  const onContinue = useRef(props.onContinue);
  useEffect(() => {
    onContinue.current = props.onContinue;
  });
  const flow = useMemo(() => {
    // The reads of the account that left. The capabilities are the server's,
    // and this screen is drawn from them.
    const forget = (): void =>
      queryClient?.removeQueries({
        queryKey: authQueryKeys.all,
        predicate: ({ queryKey }) => queryKey[1] !== authQueryKeys.capabilities()[1],
      });
    return createOtpFlow({
      api,
      analytics,
      onAuthenticated: (r) => session.adopt(r),
      account: () => sessionAccount(session),
      session: {
        user: () => signedInUser(session.getState()),
        goOn: (user) => {
          const state = session.getState();
          if (signedInUser(state)?.id !== user.id) {
            // `me/` may have answered for the cookies: a pair not shown to be
            // this account's is dropped, and the cookies carry the session.
            const held = state.tokens;
            const tokens = held && pairBelongsTo(held, user.id) ? held : { access: "", refresh: "" };
            session.adopt({ status: "LOGGED_IN", user, tokens });
            if (state.user) forget();
          }
          onContinue.current?.();
        },
        signOut: async () => {
          await session.logout();
          forget();
        },
      },
      ...(props.attribution !== undefined
        ? { attribution: props.attribution }
        : {}),
    });
  }, [api, analytics, session, queryClient, props.attribution]);
  const state = useFlow(flow.machine);
  return props.children({
    state,
    requestCode: (channel, value, captchaToken) => {
      void flow.requestCode(channel, value, captchaToken);
    },
    resend: (captchaToken) => {
      void flow.resend(captchaToken);
    },
    submitCode: (code) => {
      void flow.submitCode(code);
    },
    submitTotp: (proof) => {
      void flow.submitTotp(proof);
    },
    continueSignedIn: () => {
      void flow.continueSignedIn();
    },
    signOut: () => {
      void flow.signOut();
    },
    reset: flow.reset,
  });
}
