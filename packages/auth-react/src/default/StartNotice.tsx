/** What the sign-in screen says when the page could not find out who is signed in. */
import { useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { Alert, Button, Flex, Space } from "antd";
import { ErrorAlert } from "@stapel/tokens-antd/skin";
import { useFormatFlowError, useT } from "@stapel/core";
import { toFlowError } from "../flows/errors.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { useAuthSession, useAuthSessionState } from "../model/context.js";
import type { SignOutState } from "../model/session.js";
import { useFocusHandedOver } from "./FormWait.js";

/** Nobody knows yet: in place of the form, which would say that nobody is signed in. */
export function StartUnanswered(props: {
  /** Opens the form all the same: offered once a repeat has not helped either. */
  readonly onSignIn: () => void;
}): ReactElement {
  const t = useT();
  const session = useAuthSession();
  const box = useRef<HTMLDivElement>(null);
  useFocusHandedOver(box);
  const [asking, setAsking] = useState(false);
  const [again, setAgain] = useState(false);
  const ask = async (): Promise<void> => {
    if (asking) return;
    setAsking(true);
    // A storage that cannot be read, say: no answer either.
    await session.restore().catch(() => undefined);
    setAsking(false);
    setAgain(true);
  };
  return (
    <div ref={box} data-testid="auth-start-unanswered">
      <ErrorAlert
        variant="inline"
        message={t(AUTH_I18N_KEYS.noAnswer)}
        action={
          <Flex vertical gap="small">
            <Button
              size="small"
              loading={asking}
              aria-busy={asking}
              onClick={() => void ask()}
              data-analytics="none"
              data-analytics-reason="retry of the search for a session; it reports its own outcome"
            >
              {t(AUTH_I18N_KEYS.uiRetry)}
            </Button>
            {again && (
              <Button
                size="small"
                type="text"
                onClick={props.onSignIn}
                data-analytics="none"
                data-analytics-reason="opens the sign-in form, which reports itself"
              >
                {t(AUTH_I18N_KEYS.uiSubmit)}
              </Button>
            )}
          </Flex>
        }
      />
    </div>
  );
}

/** The server knows the account and does not let it in: its own words, above the form. */
export function StartRefused(): ReactElement | null {
  const formatError = useFormatFlowError();
  const { startProblem } = useAuthSessionState();
  if (startProblem?.reason !== "refused") return null;
  return (
    <Alert
      type="error"
      showIcon
      title={formatError(toFlowError(startProblem.error))}
      data-testid="auth-start-refused"
    />
  );
}

/** Its focus goes to the form below it, once there is nothing more to say. */
function HandsFocusOver(props: { readonly children: ReactNode }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useFocusHandedOver(box);
  return <div ref={box}>{props.children}</div>;
}

/**
 * A sign-out the server has not confirmed: with a way to ask again, or, where nothing
 * can be repeated, to be read and closed. Where it cannot be told whose session is
 * there, the person decides. The form below stays usable.
 */
export function SignOutNotice(props: { readonly sessionsScreen?: boolean | undefined }): ReactElement | null {
  const { signOut } = useAuthSessionState();
  // A repeat the page starts with is mostly answered at once: nothing to read yet.
  const [failed, setFailed] = useState(false);
  const hasFailed = signOut !== undefined && (failed || !signOut.retrying);
  if (failed !== hasFailed) setFailed(hasFailed);
  if (!hasFailed) return null;
  return (
    <HandsFocusOver>
      <SignOutAlert signOut={signOut} sessionsScreen={props.sessionsScreen} />
    </HandsFocusOver>
  );
}

function SignOutAlert(props: {
  readonly signOut: SignOutState;
  readonly sessionsScreen: boolean | undefined;
}): ReactElement {
  const t = useT();
  const session = useAuthSession();
  const { signOut } = props;
  if (signOut.reason === "no_answer") {
    return (
      <Alert
        type="warning"
        showIcon
        title={t(AUTH_I18N_KEYS.signOutUnconfirmed)}
        data-testid="auth-sign-out-unconfirmed"
        action={
          <Button
            size="small"
            loading={signOut.retrying === true}
            onClick={() => void session.retrySignOut?.()}
            data-analytics="none"
            data-analytics-reason="retry of a sign-out; the notice reports its outcome"
          >
            {t(AUTH_I18N_KEYS.uiRetry)}
          </Button>
        }
      />
    );
  }
  if (signOut.reason === "unknown") {
    const busy = signOut.retrying === true;
    return (
      <Alert
        type="warning"
        showIcon
        title={t(AUTH_I18N_KEYS.signOutUnknown)}
        data-testid="auth-sign-out-unknown"
        description={
          <Space wrap>
            <Button
              size="small"
              type="primary"
              loading={busy}
              onClick={() => void session.finishSignOut?.()}
              data-analytics="none"
              data-analytics-reason="end of a sign-out; the notice reports its outcome"
            >
              {t(AUTH_I18N_KEYS.signOutFinish)}
            </Button>
            <Button
              size="small"
              disabled={busy}
              onClick={() => void session.staySignedIn?.()}
              data-analytics="none"
              data-analytics-reason="the person keeps the session; the screen shows it"
            >
              {t(AUTH_I18N_KEYS.signOutStay)}
            </Button>
          </Space>
        }
      />
    );
  }
  const refused = signOut.reason === "refused";
  return (
    <Alert
      type="warning"
      showIcon
      title={t(refused ? AUTH_I18N_KEYS.signOutRefused : AUTH_I18N_KEYS.signOutIncomplete)}
      description={props.sessionsScreen ? t(AUTH_I18N_KEYS.signOutIncompleteCheck) : undefined}
      data-testid={refused ? "auth-sign-out-refused" : "auth-sign-out-incomplete"}
      action={
        <Button
          size="small"
          onClick={() => session.dismissSignOut?.()}
          data-analytics="none"
          data-analytics-reason="local-ui-dismiss-notice"
        >
          {t(AUTH_I18N_KEYS.contactReleasedDismiss)}
        </Button>
      }
    />
  );
}
