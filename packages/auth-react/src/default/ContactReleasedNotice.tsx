import { createContext } from "react";
import type { Context, ReactElement } from "react";
import { Alert, Button, Flex } from "antd";
import { useT } from "@stapel/core";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { useContactReleasedNotice } from "../model/contactNotices.js";

/** A page that shows the notice itself, so its panels do not repeat it. */
export const ContactReleasedNoticePlaced: Context<boolean> = createContext(false);

/**
 * "This email or phone was listed in another account": shown once, after the
 * step that proved the contact, until dismissed. Renders nothing otherwise, so
 * a host can place it wherever its people land after signing in.
 */
export function ContactReleasedNotice(props: {
  /** The page goes on once this is dismissed: one full-width button says so. */
  readonly continues?: boolean;
}): ReactElement | null {
  const t = useT();
  const notice = useContactReleasedNotice();
  if (!notice.visible) return null;
  const said = {
    type: "info",
    showIcon: true,
    "data-testid": "contact-released-notice",
    title: t(AUTH_I18N_KEYS.contactReleased),
  } as const;
  if (props.continues) {
    return (
      <Flex vertical gap="middle">
        <Alert {...said} />
        <Button
          type="primary"
          block
          autoFocus
          onClick={notice.dismiss}
          data-analytics="none"
          data-analytics-reason="local-ui-dismiss-notice"
        >
          {t(AUTH_I18N_KEYS.uiContinue)}
        </Button>
      </Flex>
    );
  }
  return (
    <Alert
      {...said}
      action={
        <Button
          size="small"
          onClick={notice.dismiss}
          data-analytics="none"
          data-analytics-reason="local-ui-dismiss-notice"
        >
          {t(AUTH_I18N_KEYS.contactReleasedDismiss)}
        </Button>
      }
    />
  );
}
