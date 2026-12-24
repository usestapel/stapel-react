import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef } from "react";
import type { Context, ReactElement } from "react";
import { Button, Flex, Typography } from "antd";
import { useT } from "@stapel/core";
import type { OtpChannel, StapelUser } from "../api/types.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { sameContact } from "../flows/otpFlow.js";
import { accountIdentity } from "./AccountMenu.js";

const STEP = "stapel-auth-signed-in";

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
  /** The account is not shown to have the contact that was entered. */
  mismatch: boolean;
  /** That contact. Compared, never drawn. */
  entered: string;
  pending: "continue" | "signOut" | undefined;
  onContinue: () => void;
  onSignOut: () => void;
  /** Both buttons are steps of the auto-instrumented sign-in funnel. */
  "data-analytics": "flow";
}): ReactElement {
  const t = useT();
  const said = useId();
  const warned = useId();
  const { channel, user, mismatch, pending } = props;
  const name = user && accountIdentity(user);
  // Not to be called another contact: nothing named, or the same one, which the
  // account has not verified or has for a username.
  const maybe = !name || [name, user[channel]].some((own) => sameContact(channel, own, props.entered));
  const report = useContext(SignedInStepShown);
  // Before the paint, so that the other ways are never drawn beside this.
  useLayoutEffect(() => {
    report?.(channel);
    return () => report?.(null);
  }, [report, channel]);
  // On a mismatch the focus is on the step as a whole, which reads out both
  // sentences: a key press meant for the form must not go on as this account.
  const step = useRef<HTMLDivElement>(null);
  const goOn = useRef<HTMLButtonElement>(null);
  const placed = useRef(false);
  const account = user?.id;
  useEffect(() => {
    const at = document.activeElement;
    if (mismatch && (!placed.current || at === goOn.current)) step.current?.focus();
    else if (!mismatch && placed.current && at === step.current) goOn.current?.focus();
    placed.current = true;
  }, [mismatch, account]);
  return (
    <Flex
      vertical
      gap="middle"
      ref={step}
      role="group"
      tabIndex={-1}
      aria-labelledby={said}
      aria-describedby={mismatch ? warned : undefined}
      className={STEP}
      data-testid="auth-already-signed-in"
    >
      <Typography.Text id={said} aria-live="polite" style={{ overflowWrap: "anywhere" }}>
        {name ? t(AUTH_I18N_KEYS.signedInAs, { name }) : t(AUTH_I18N_KEYS.signedIn)}
      </Typography.Text>
      {mismatch && (
        <Typography.Text id={warned} strong aria-live="polite" data-testid="auth-signed-in-mismatch">
          {t(AUTH_I18N_KEYS[maybe ? "maybeOther" : channel === "email" ? "notThisEmail" : "notThisPhone"])}
        </Typography.Text>
      )}
      <Button
        ref={goOn}
        type="primary"
        block
        autoFocus={!mismatch}
        aria-describedby={mismatch ? `${said} ${warned}` : said}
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
      <style href={STEP} precedence="default">
        {`.${STEP}:focus-visible{outline:2px solid var(--stapel-focus-ring,currentColor);outline-offset:4px}`}
      </style>
    </Flex>
  );
}
