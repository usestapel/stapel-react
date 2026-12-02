/**
 * `<InviteAcceptPage/>` — the default `/invite/{token}` route component
 * (org-program §B4): every state of the `InviteAcceptFlow` headless journey
 * rendered with antd, with the two HOST SLOTS the pair cannot own:
 *
 *  - `renderLoginPanel` — the sign-in surface for a registered invitee
 *    without a session (drop auth-react's `<AuthPanel/>` in; call
 *    `onLoggedIn(email)` — or simply let the `sessionEmail` prop update,
 *    the flow re-routes on it automatically). Unfilled, it renders a
 *    `SlotPlaceholder` in dev rather than a hole: an accept page with no way
 *    to sign in looks finished, which is the one defect nobody reports.
 *  - `renderInitialSetup` — the basic-data step for a freshly created
 *    account (drop profiles-react's `InitialSetupPrompt`/`InitialSetupModal`
 *    in; call `onDone()`). Omitted → the step auto-skips, which is a
 *    deliberate journey decision, not an unfilled hole.
 *
 * THE GRANT SEAM (§B4): for a NEW user the flow mints a login grant and this
 * page hands it to YOUR `onLoginGrant(grantToken)` — wire it to auth-react's
 * `api.exchangeLoginGrant(grantToken)` + `session.adopt(...)`. When your
 * callback's promise resolves the page advances the flow automatically
 * (`grantExchanged`); a rejection shows a retry. The pairs stay decoupled:
 * this package never imports auth-react.
 *
 * ## One primary per screen
 *
 * The visual pass photographed five solid blue buttons on this page, with
 * "Decline" — irreversible, and the one the workspace is told about —
 * indistinguishable from "Accept". Every state here now has at most ONE
 * primary: joining. Declining is a quiet danger link behind a confirm that
 * says what it costs. Failures come from the substrate's `ErrorAlert`, so a
 * 429 on the claim reads "you can request another one in 42 seconds" (the
 * backend's keyed `error.429.invitation_grant_pending` with its `retry_after`)
 * instead of a generic shrug.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { Button, Card, Flex, Result, Skeleton, Typography } from "antd";
import {
  SlotPlaceholder,
  actionAvailable,
  actionBlocked,
  useDescribeFlowError,
  useT,
} from "@stapel/core";
import {
  ErrorAlert,
  GatedButton,
  SkinConfirm,
  SkinTheme,
} from "@stapel/tokens-antd/skin";
import { spacing } from "@stapel/tokens";
import { InviteAcceptFlow } from "../headless/InviteAcceptFlow.js";
import type { InviteAcceptFlowBag } from "../headless/InviteAcceptFlow.js";
import type { InvitationPreview, Member } from "../api/types.js";
import { WORKSPACES_I18N_KEYS } from "../i18n/keys.js";
import { useRoleLabel } from "./RoleSelectField.js";
import { invitationAnchor } from "../model/membershipEntry.js";

export interface InviteAcceptPageProps {
  /** The invite token from the route — a bearer secret, never log it. */
  readonly token: string;
  /** The signed-in account's email, or null/undefined when no session
   * (e.g. auth-react's `useAuthSessionState().user?.email ?? null`). */
  readonly sessionEmail?: string | null;
  /**
   * Exchange the login grant at auth (the §B4 seam — see the module doc).
   * Resolve = signed in (the page advances); reject = retry offered.
   */
  readonly onLoginGrant?: (grantToken: string) => void | Promise<void>;
  /** Login slot for `loginRequired` (registered invitee, no session). */
  readonly renderLoginPanel?: (ctx: {
    onLoggedIn: (email: string) => void;
  }) => ReactNode;
  /** Basic-data slot for `basicData` (fresh account). Omitted → auto-skip. */
  readonly renderInitialSetup?: (ctx: { onDone: () => void }) => ReactNode;
  /** Wrong-account CTA (sign out / switch). Omitted → CTA hidden. */
  readonly onSwitchAccount?: () => void;
  /**
   * Leave the invitation page — the door out of a terminal state (expired,
   * revoked, already used), where there is nothing left to do here. The pair
   * owns no router, so omitting it draws no button and the page states the
   * next step in words instead of offering one that goes nowhere.
   */
  readonly onExit?: () => void;
  readonly onAccepted?: (member: Member) => void;
  readonly onDeclined?: () => void;
}

export function InviteAcceptPage(props: InviteAcceptPageProps): ReactElement {
  return (
    <SkinTheme surface="base" data-testid="invite-accept-root">
      <InviteAcceptFlow
        token={props.token}
        sessionEmail={props.sessionEmail ?? null}
        {...(props.onAccepted !== undefined ? { onAccepted: props.onAccepted } : {})}
        {...(props.onDeclined !== undefined ? { onDeclined: props.onDeclined } : {})}
      >
        {(bag) => (
          <PageBody
            bag={bag}
            sessionEmail={props.sessionEmail ?? null}
            {...(props.onLoginGrant !== undefined
              ? { onLoginGrant: props.onLoginGrant }
              : {})}
            {...(props.renderLoginPanel !== undefined
              ? { renderLoginPanel: props.renderLoginPanel }
              : {})}
            {...(props.renderInitialSetup !== undefined
              ? { renderInitialSetup: props.renderInitialSetup }
              : {})}
            {...(props.onSwitchAccount !== undefined
              ? { onSwitchAccount: props.onSwitchAccount }
              : {})}
            {...(props.onExit !== undefined ? { onExit: props.onExit } : {})}
          />
        )}
      </InviteAcceptFlow>
    </SkinTheme>
  );
}

const UNAVAILABLE_KEY: Record<string, string> = {
  expired: WORKSPACES_I18N_KEYS.inviteUnavailableExpired,
  revoked: WORKSPACES_I18N_KEYS.inviteUnavailableRevoked,
  accepted: WORKSPACES_I18N_KEYS.inviteUnavailableAccepted,
  declined: WORKSPACES_I18N_KEYS.inviteUnavailableDeclined,
};

function InviteHeader(props: { preview: InvitationPreview }): ReactElement {
  const t = useT();
  const labelFor = useRoleLabel();
  return (
    <Flex vertical gap={spacing["1"]}>
      <Typography.Title level={3} style={{ margin: 0 }}>
        {t(WORKSPACES_I18N_KEYS.inviteAcceptTitle, {
          workspace: props.preview.workspace_name,
        })}
      </Typography.Title>
      {/* The registry's word for the role, never the wire's key: `secretary`
          lowercase beside title-cased builtins is the same defect the roster
          fixed, and this is the screen a person meets FIRST. */}
      <Typography.Text type="secondary">
        {t(WORKSPACES_I18N_KEYS.inviteRoleLine, {
          role: labelFor(props.preview.role),
        })}
      </Typography.Text>
      <Typography.Text type="secondary">
        {t(WORKSPACES_I18N_KEYS.inviteEmailLine, {
          email:
            invitationAnchor(props.preview) === "phone"
              ? (props.preview.phone_masked ?? "")
              : props.preview.email_masked,
        })}
      </Typography.Text>
    </Flex>
  );
}

/** A real component (not hooks in the render-prop lambda) — owns the
 * grant-exchange effect below. */
function PageBody(props: {
  bag: InviteAcceptFlowBag;
  sessionEmail: string | null;
  onLoginGrant?: (grantToken: string) => void | Promise<void>;
  renderLoginPanel?: (ctx: { onLoggedIn: (email: string) => void }) => ReactNode;
  renderInitialSetup?: (ctx: { onDone: () => void }) => ReactNode;
  onSwitchAccount?: () => void;
  onExit?: () => void;
}): ReactElement {
  const t = useT();
  const describeError = useDescribeFlowError();
  const { bag } = props;
  const s = bag.state;
  const [confirmingDecline, setConfirmingDecline] = useState(false);

  // ── the grant seam: run the host's exchange when the grant is issued ──────
  const { onLoginGrant, renderInitialSetup } = props;
  const grantToken = s.step === "grantIssued" ? s.grantToken : null;
  const [exchangeFailed, setExchangeFailed] = useState(false);
  const exchangedRef = useRef<string | null>(null);
  useEffect(() => {
    if (grantToken === null || onLoginGrant === undefined) return;
    if (exchangedRef.current === grantToken) return; // once per grant
    exchangedRef.current = grantToken;
    setExchangeFailed(false);
    void (async () => {
      try {
        await onLoginGrant(grantToken);
        bag.grantExchanged();
      } catch {
        // The grant is single-use server-side but un-consumed on a network
        // fault; retry re-runs the host callback with the SAME token.
        exchangedRef.current = null;
        setExchangeFailed(true);
      }
    })();
  }, [grantToken, onLoginGrant, bag]);

  // ── basic-data auto-skip when the host provides no slot ───────────────────
  useEffect(() => {
    if (s.step === "basicData" && renderInitialSetup === undefined) {
      bag.completeBasicData();
    }
  }, [s.step, renderInitialSetup, bag]);

  switch (s.step) {
    case "idle":
    case "loadingPreview":
      return (
        <Card data-testid="invite-accept-page">
          <Flex vertical gap={spacing["3"]} role="status" aria-busy="true">
            <Typography.Text type="secondary">
              {t(WORKSPACES_I18N_KEYS.inviteLoading)}
            </Typography.Text>
            <Skeleton active paragraph={{ rows: 2 }} />
          </Flex>
        </Card>
      );

    case "previewError":
      return (
        <Card data-testid="invite-accept-page">
          <ErrorAlert error={describeError(s.error)} testId="invite-preview-error" />
        </Card>
      );

    // A dead end, and drawn as one. It used to be antd's INFO result — a
    // blue 88px "!" disc, the same pictogram a tip uses — with nothing to do
    // next. The link cannot be revived from here, so the screen says what
    // became of it, in the warning tone that means "this did not work", and
    // names the one thing that does help: asking for another one.
    case "unavailable":
      return (
        <Card data-testid="invite-accept-page">
          <Result
            status="warning"
            title={s.preview.workspace_name}
            subTitle={t(
              UNAVAILABLE_KEY[s.status] ??
                WORKSPACES_I18N_KEYS.inviteUnavailableRevoked
            )}
            extra={
              <Flex vertical gap={spacing["3"]} align="center">
                <Typography.Text type="secondary">
                  {t(WORKSPACES_I18N_KEYS.inviteUnavailableNextStep, {
                    workspace: s.preview.workspace_name,
                  })}
                </Typography.Text>
                {props.onExit !== undefined && (
                  <Button
                    type="primary"
                    onClick={props.onExit}
                    data-analytics="none"
                    data-analytics-reason="navigation — the host owns the router"
                    data-testid="invite-exit"
                  >
                    {t(WORKSPACES_I18N_KEYS.inviteExitCta)}
                  </Button>
                )}
              </Flex>
            }
          />
        </Card>
      );

    case "wrongAccount":
      return (
        <Card data-testid="invite-accept-page">
          <Flex vertical gap={spacing["4"]}>
            <InviteHeader preview={s.preview} />
            <ErrorAlert
              message={t(WORKSPACES_I18N_KEYS.inviteWrongAccount)}
              detail={t(WORKSPACES_I18N_KEYS.inviteWrongAccountHint, {
                email: props.sessionEmail ?? "",
                invited: s.preview.email_masked,
              })}
              testId="invite-wrong-account"
              {...(props.onSwitchAccount !== undefined
                ? {
                    action: (
                      <Button
                        onClick={props.onSwitchAccount}
                        data-analytics="flow"
                        data-testid="invite-switch-account"
                      >
                        {t(WORKSPACES_I18N_KEYS.inviteSwitchAccountCta)}
                      </Button>
                    ),
                  }
                : {})}
            />
          </Flex>
        </Card>
      );

    case "loginRequired":
      return (
        <Card data-testid="invite-accept-page">
          <Flex vertical gap={spacing["4"]}>
            <InviteHeader preview={s.preview} />
            <Typography.Text strong>
              {invitationAnchor(s.preview) === "phone"
                ? t(WORKSPACES_I18N_KEYS.inviteLoginPhoneTitle, {
                    phone: s.preview.phone_masked ?? "",
                  })
                : t(WORKSPACES_I18N_KEYS.inviteLoginTitle)}
            </Typography.Text>
            {props.renderLoginPanel !== undefined ? (
              props.renderLoginPanel({
                onLoggedIn: (email) => bag.sessionEstablished(email),
              })
            ) : (
              <SlotPlaceholder name="renderLoginPanel" data-testid="invite-login-slot" />
            )}
          </Flex>
        </Card>
      );

    case "newUser":
    case "claiming":
    case "claimError":
      return (
        <Card data-testid="invite-accept-page">
          <Flex vertical gap={spacing["4"]}>
            <InviteHeader preview={s.preview} />
            <Typography.Text type="secondary">
              {t(WORKSPACES_I18N_KEYS.inviteNewUserHint, {
                email: s.preview.email_masked,
              })}
            </Typography.Text>
            {s.step === "claimError" && (
              <ErrorAlert error={describeError(s.error)} testId="invite-claim-error" />
            )}
            <Button
              type="primary"
              loading={s.step === "claiming"}
              onClick={() => bag.claim()}
              data-analytics="flow"
              data-testid="invite-create-account"
            >
              {t(
                s.step === "claiming"
                  ? WORKSPACES_I18N_KEYS.inviteClaiming
                  : WORKSPACES_I18N_KEYS.inviteCreateAccountCta
              )}
            </Button>
          </Flex>
        </Card>
      );

    case "grantIssued":
      return (
        <Card data-testid="invite-accept-page">
          <Flex vertical gap={spacing["3"]}>
            {exchangeFailed ? (
              <ErrorAlert
                message={t(WORKSPACES_I18N_KEYS.inviteExchangeFailed)}
                retryLabel={t(WORKSPACES_I18N_KEYS.inviteRetryCta)}
                testId="invite-exchange-error"
                onRetry={() => {
                  // Re-arm the effect for the same grant token.
                  exchangedRef.current = null;
                  setExchangeFailed(false);
                }}
              />
            ) : (
              <Flex vertical gap={spacing["3"]} role="status" aria-busy="true">
                <Typography.Text type="secondary">
                  {t(WORKSPACES_I18N_KEYS.inviteExchanging)}
                </Typography.Text>
                <Skeleton active paragraph={{ rows: 1 }} />
              </Flex>
            )}
          </Flex>
        </Card>
      );

    case "basicData":
      return (
        <Card data-testid="invite-accept-page">
          <Flex vertical gap={spacing["4"]}>
            <Typography.Title level={4} style={{ margin: 0 }}>
              {t(WORKSPACES_I18N_KEYS.inviteBasicDataTitle)}
            </Typography.Title>
            {renderInitialSetup !== undefined ? (
              renderInitialSetup({ onDone: () => bag.completeBasicData() })
            ) : (
              <Skeleton active paragraph={{ rows: 1 }} />
            )}
          </Flex>
        </Card>
      );

    case "acceptPrompt":
    case "accepting":
    case "declining":
    case "acceptError": {
      const busy = s.step === "accepting" || s.step === "declining";
      const busyGate = busy
        ? actionBlocked(WORKSPACES_I18N_KEYS.inviteBlockedBusy)
        : actionAvailable();
      return (
        <Card data-testid="invite-accept-page">
          <Flex vertical gap={spacing["4"]}>
            <InviteHeader preview={s.preview} />
            {s.step === "acceptError" && (
              <ErrorAlert error={describeError(s.error)} testId="invite-accept-error" />
            )}
            {/* One primary — joining. Declining is the quiet, irreversible
                path and sits under it behind a confirm. */}
            <Flex vertical gap={spacing["2"]} align="flex-start">
              <Button
                type="primary"
                block
                loading={s.step === "accepting"}
                onClick={() => bag.accept()}
                data-analytics="flow"
                data-testid="invite-join"
              >
                {t(WORKSPACES_I18N_KEYS.inviteJoinCta)}
              </Button>
              <GatedButton
                gate={busyGate}
                danger
                type="link"
                loading={s.step === "declining"}
                onClick={() => setConfirmingDecline(true)}
                testId="invite-decline"
                data-analytics="none"
                data-analytics-reason="opens the decline confirm"
              >
                {t(WORKSPACES_I18N_KEYS.inviteDeclineCta)}
              </GatedButton>
            </Flex>
            <SkinConfirm
              open={confirmingDecline}
              danger
              title={t(WORKSPACES_I18N_KEYS.inviteDeclineConfirm)}
              body={t(WORKSPACES_I18N_KEYS.inviteDeclineConfirmBody)}
              confirmLabel={t(WORKSPACES_I18N_KEYS.inviteDeclineCta)}
              cancelLabel={t(WORKSPACES_I18N_KEYS.cancel)}
              confirming={s.step === "declining"}
              onConfirm={() => {
                bag.decline();
                setConfirmingDecline(false);
              }}
              onCancel={() => setConfirmingDecline(false)}
              data-testid="invite-decline-confirm"
            />
          </Flex>
        </Card>
      );
    }

    case "accepted":
      return (
        <Card data-testid="invite-accept-page">
          <Result
            status="success"
            title={t(WORKSPACES_I18N_KEYS.inviteAccepted, {
              workspace: s.preview.workspace_name,
            })}
          />
        </Card>
      );

    case "declined":
      return (
        <Card data-testid="invite-accept-page">
          <Result
            status="info"
            title={s.preview.workspace_name}
            subTitle={t(WORKSPACES_I18N_KEYS.inviteDeclined)}
          />
        </Card>
      );
  }
}
