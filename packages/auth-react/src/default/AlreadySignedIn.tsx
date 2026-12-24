import { useId } from "react";
import type { ReactElement } from "react";
import { Button, Flex, Typography } from "antd";
import { useT } from "@stapel/core";
import type { StapelUser } from "../api/types.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { accountIdentity } from "./AccountMenu.js";

/**
 * The sign-in screen of a browser that is signed in already: who that is, and
 * the two ways on. It never names the contact that was entered.
 */
export function AlreadySignedIn(props: {
  /** `null`: this page does not know the account, so it is not named. */
  user: StapelUser | null;
  pending: "continue" | "signOut" | undefined;
  onContinue: () => void;
  onSignOut: () => void;
  /** Both buttons are steps of the auto-instrumented sign-in funnel. */
  "data-analytics": "flow";
}): ReactElement {
  const t = useT();
  const said = useId();
  const { user, pending } = props;
  return (
    <Flex vertical gap="middle" data-testid="auth-already-signed-in">
      <Typography.Text id={said} style={{ overflowWrap: "anywhere" }}>
        {user === null
          ? t(AUTH_I18N_KEYS.signedIn)
          : t(AUTH_I18N_KEYS.signedInAs, { name: accountIdentity(user) })}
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
