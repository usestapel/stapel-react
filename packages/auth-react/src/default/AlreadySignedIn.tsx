import { createContext, useContext, useId, useLayoutEffect } from "react";
import type { Context, ReactElement } from "react";
import { Button, Flex, Typography } from "antd";
import { useT } from "@stapel/core";
import type { OtpChannel, StapelUser } from "../api/types.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { accountIdentity } from "./AccountMenu.js";

/**
 * Told which channel's panel is on this step, `null` once none is: a panel that
 * draws other ways to sign in around it leaves them out meanwhile.
 */
export const SignedInStepShown: Context<((channel: OtpChannel | null) => void) | undefined> =
  createContext<((channel: OtpChannel | null) => void) | undefined>(undefined);

/**
 * The sign-in screen of a browser that is signed in already: who that is, and
 * the two ways on. It never names the contact that was entered.
 */
export function AlreadySignedIn(props: {
  channel: OtpChannel;
  /** `null`: the account is not known, or not yet, so it is not named. */
  user: StapelUser | null;
  pending: "continue" | "signOut" | undefined;
  onContinue: () => void;
  onSignOut: () => void;
  /** Both buttons are steps of the auto-instrumented sign-in funnel. */
  "data-analytics": "flow";
}): ReactElement {
  const t = useT();
  const said = useId();
  const { channel, user, pending } = props;
  const name = user && accountIdentity(user);
  const report = useContext(SignedInStepShown);
  // Before the paint, so that the other ways are never drawn beside this.
  useLayoutEffect(() => {
    report?.(channel);
    return () => report?.(null);
  }, [report, channel]);
  return (
    <Flex vertical gap="middle" data-testid="auth-already-signed-in">
      <Typography.Text id={said} aria-live="polite" style={{ overflowWrap: "anywhere" }}>
        {name ? t(AUTH_I18N_KEYS.signedInAs, { name }) : t(AUTH_I18N_KEYS.signedIn)}
      </Typography.Text>
      <Button
        type="primary"
        block
        autoFocus
        aria-describedby={said}
        loading={pending === "continue"}
        disabled={pending === "signOut"}
        onClick={props.onContinue}
        data-analytics={props["data-analytics"]}
      >
        {t(AUTH_I18N_KEYS.uiContinue)}
      </Button>
      <Button
        block
        loading={pending === "signOut"}
        disabled={pending === "continue"}
        onClick={props.onSignOut}
        data-analytics={props["data-analytics"]}
      >
        {t(AUTH_I18N_KEYS.accountMenuSignOut)}
      </Button>
    </Flex>
  );
}
