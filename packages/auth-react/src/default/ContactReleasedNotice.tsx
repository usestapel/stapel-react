import { createContext } from "react";
import type { Context, ReactElement } from "react";
import { Alert, Button, Flex } from "antd";
import { SkinTheme } from "@stapel/tokens-antd/skin";
import { useT } from "@stapel/core";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { useContactReleasedNotice, useCredentialsRemoved } from "../model/contactNotices.js";
import type {
  ContactReleasedNotice as ReleasedNotice,
  CredentialsRemoved,
} from "../model/contactNotices.js";

/** A page that shows the notices itself, so its panels do not repeat them. */
export const ContactReleasedNoticePlaced: Context<boolean> = createContext(false);

interface SignInNotices {
  readonly contact: ReleasedNotice;
  readonly removed: CredentialsRemoved;
  /** The password is among what was removed. */
  readonly password: boolean;
  readonly visible: boolean;
}

/** The one-time notices of a sign-in this skin has a text for. */
export function useSignInNotices(): SignInNotices {
  const contact = useContactReleasedNotice();
  const removed = useCredentialsRemoved();
  const password = removed.credentials.includes("password");
  return { contact, removed, password, visible: contact.visible || password };
}

/**
 * What a sign-in reported, each shown once, until dismissed: "this email or phone
 * was listed in another account" (also after a contact change) and "the password
 * of this account has been reset". Renders nothing otherwise, so a host can place
 * it wherever its people land after signing in.
 */
export function ContactReleasedNotice(props: {
  /** The page goes on once this is dismissed: one full-width button says so. */
  readonly continues?: boolean;
  /**
   * Opens the place where a password is set. Without it the password notice has
   * no such button. Called once the notice is dismissed.
   */
  readonly onSetPassword?: () => void;
}): ReactElement | null {
  const t = useT();
  const { contact, removed, password, visible } = useSignInNotices();
  const { continues, onSetPassword } = props;
  if (!visible) return null;
  const dismissAll = (): void => {
    contact.dismiss();
    if (password) removed.dismiss();
  };
  const setPassword = password && onSetPassword !== undefined && (
    <Button
      {...(continues ? { block: true } : { size: "small" })}
      onClick={() => {
        if (continues) dismissAll();
        else removed.dismiss();
        onSetPassword();
      }}
      data-analytics="none"
      data-analytics-reason="local-ui-open-set-password"
    >
      {t(AUTH_I18N_KEYS.setPassword)}
    </Button>
  );
  const notice = (testId: string, text: string, dismiss: () => void, more?: ReactElement | false): ReactElement => {
    const said = { type: "info", showIcon: true, "data-testid": testId } as const;
    if (continues) return <Alert {...said} title={text} />;
    const gotIt = (
      <Button
        size="small"
        onClick={dismiss}
        data-analytics="none"
        data-analytics-reason="local-ui-dismiss-notice"
      >
        {t(AUTH_I18N_KEYS.contactReleasedDismiss)}
      </Button>
    );
    if (!more) return <Alert {...said} title={text} action={gotIt} />;
    // Two buttons beside the text leave it no room on a phone.
    return (
      <Alert
        {...said}
        title={
          <Flex vertical gap="small">
            {text}
            <Flex wrap gap="small">
              {more}
              {gotIt}
            </Flex>
          </Flex>
        }
      />
    );
  };
  return (
    <SkinTheme surface="bare">
      <Flex vertical gap="middle">
        {contact.visible &&
          notice("contact-released-notice", t(AUTH_I18N_KEYS.contactReleased), contact.dismiss)}
        {password &&
          notice("password-reset-notice", t(AUTH_I18N_KEYS.passwordReset), removed.dismiss, setPassword)}
        {continues && (
          <Button
            type="primary"
            block
            autoFocus
            onClick={dismissAll}
            data-analytics="none"
            data-analytics-reason="local-ui-dismiss-notice"
          >
            {t(AUTH_I18N_KEYS.uiContinue)}
          </Button>
        )}
        {continues && setPassword}
      </Flex>
    </SkinTheme>
  );
}
