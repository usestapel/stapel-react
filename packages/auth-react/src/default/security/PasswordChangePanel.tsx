/**
 * `<PasswordChangePanel/>` — default skin for the security-settings password
 * screen (owner directive point 5; auth-sa.md §4). Tabs come from the
 * existing `usePasswordMethods()` query (`"password"` → old-password form,
 * `"email"`/`"phone"` → OTP-verified change via the existing `PasswordChange`
 * headless flow). A `"totp"` method entry is informational only — the
 * headless flow's OTP channel is email/phone-only, so there is nothing this
 * skin can drive for it yet; left for a follow-up alongside a TOTP-specific
 * verification path.
 */
import { spacing } from "@stapel/tokens";
import { useState } from "react";
import type { ReactElement } from "react";
import { Alert, Button, Flex, Form, Input, Result, Skeleton, Tabs, Typography } from "antd";
import { EmptyState, ErrorAlert } from "@stapel/tokens-antd/skin";
import type { ReactNode } from "react";
import {
  loadStateFromQuery,
  mapLoad,
  matchList,
  useErrorDisplay,
  useFormatFlowError,
  useT,
} from "@stapel/core";
import type { OtpChannel, PasswordMethodEntry } from "../../api/types.js";
import { methodCapabilityLabel } from "../../model/channels.js";
import { AuthDoorGate } from "../../headless/AuthDoorGate.js";
import { PasswordChange } from "../../headless/PasswordChange.js";
import type { PasswordChangeBag } from "../../headless/PasswordChange.js";
import { useAuthSessionState } from "../../model/context.js";
import { useDoorHold } from "../../model/doorHolds.js";
import { useCodeLength } from "../../model/otpSignIn.js";
import { useCapabilities, usePasswordMethods } from "../../model/queries.js";
import { AUTH_I18N_KEYS } from "../../i18n/keys.js";
import type { AuthI18nKey } from "../../i18n/keys.js";
import { CardWait } from "../FormWait.js";
import { OtpField } from "../OtpField.js";
import { SecurityCard } from "./SecurityListRow.js";

const CHANNEL_LABEL: Record<OtpChannel, AuthI18nKey> = {
  email: AUTH_I18N_KEYS.uiChannelEmail,
  phone: AUTH_I18N_KEYS.uiChannelPhone,
};

/** The `"password"` tab: old password → new password + confirmation (owner
 * UX audit 2026-07-17, point 7 — the confirm field, an antd cross-field
 * `dependencies` validator against `newPassword`, catches a typo before the
 * round trip rather than after). */
function OldPasswordTab(props: { bag: PasswordChangeBag }): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const { bag } = props;
  const s = bag.state;
  const [typed, setTyped] = useState(false);
  useDoorHold("passwordManagement", typed || s.step !== "idle");
  if (s.step === "changed") {
    return <Result status="success" title={t(AUTH_I18N_KEYS.secPasswordSuccess)} />;
  }
  const err = s.step === "error" ? s.error : undefined;
  return (
    <Form
      layout="vertical"
      onValuesChange={() => setTyped(true)}
      onFinish={(v: { oldPassword?: string; newPassword?: string }) =>
        bag.changeWithPassword(v.oldPassword ?? "", v.newPassword ?? "")
      }
    >
      {err && <Alert type="error" showIcon style={{ marginBottom: spacing[4] }} title={formatError(err)} />}
      <Form.Item name="oldPassword" label={t(AUTH_I18N_KEYS.secPasswordOldLabel)}>
        <Input.Password autoFocus autoComplete="current-password" />
      </Form.Item>
      <Form.Item name="newPassword" label={t(AUTH_I18N_KEYS.secPasswordNewLabel)}>
        <Input.Password autoComplete="new-password" />
      </Form.Item>
      <Form.Item
        name="confirmPassword"
        label={t(AUTH_I18N_KEYS.secPasswordConfirmLabel)}
        dependencies={["newPassword"]}
        rules={[
          ({ getFieldValue }) => ({
            validator(_rule, value: string | undefined) {
              // No `!value` shortcut — an EMPTY confirm field must also
              // reject when a new password was entered, or a skipped
              // confirmation would silently submit unconfirmed.
              if (getFieldValue("newPassword") === value) {
                return Promise.resolve();
              }
              return Promise.reject(new Error(t(AUTH_I18N_KEYS.secPasswordMismatch)));
            },
          }),
        ]}
      >
        <Input.Password autoComplete="new-password" />
      </Form.Item>
      <Button type="primary" htmlType="submit" block loading={s.step === "changing"} data-analytics="flow">
        {t(AUTH_I18N_KEYS.secPasswordChangeCta)}
      </Button>
    </Form>
  );
}

/** An `"email"`/`"phone"` tab: request a code, then verify + set the new password. */
function OtpTab(props: { bag: PasswordChangeBag; channel: OtpChannel; target: string | null | undefined }): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const { bag, channel } = props;
  const s = bag.state;
  useDoorHold("passwordManagement", s.step !== "idle");

  const forThisChannel =
    (s.step === "otpSent" || s.step === "verifyingOtp" || s.step === "otpError") &&
    s.method === channel;
  const otpLength = useCodeLength(
    channel,
    forThisChannel ? s.codeLength : undefined,
    forThisChannel ? "sent" : null
  );

  if (s.step === "changed") {
    return <Result status="success" title={t(AUTH_I18N_KEYS.secPasswordSuccess)} />;
  }

  if (forThisChannel && (s.step === "otpSent" || s.step === "verifyingOtp" || s.step === "otpError")) {
    const err = s.step === "otpError" ? s.error : undefined;
    return (
      <Form
        layout="vertical"
        onFinish={(v: { code?: string; newPassword?: string }) =>
          bag.submitOtp(v.code ?? "", v.newPassword ?? "")
        }
      >
        {err && <Alert type="error" showIcon style={{ marginBottom: spacing[4] }} title={formatError(err)} />}
        <Typography.Text type="secondary">
          {t(AUTH_I18N_KEYS.secPasswordViaOtpHint, { target: s.target })}
        </Typography.Text>
        <Form.Item name="code" label={t(AUTH_I18N_KEYS.otpEnterCode)}>
          <OtpField aria-label={t(AUTH_I18N_KEYS.otpEnterCode)} length={otpLength} autoFocus />
        </Form.Item>
        <Form.Item name="newPassword" label={t(AUTH_I18N_KEYS.secPasswordNewLabel)}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Form.Item
          name="confirmPassword"
          label={t(AUTH_I18N_KEYS.secPasswordConfirmLabel)}
          dependencies={["newPassword"]}
          rules={[
            ({ getFieldValue }) => ({
              validator(_rule, value: string | undefined) {
                // No `!value` shortcut — see the "password" tab's twin rule.
                if (getFieldValue("newPassword") === value) {
                  return Promise.resolve();
                }
                return Promise.reject(new Error(t(AUTH_I18N_KEYS.secPasswordMismatch)));
              },
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Button
          type="primary"
          htmlType="submit"
          block
          loading={s.step === "verifyingOtp"}
          data-analytics="flow"
        >
          {t(AUTH_I18N_KEYS.secPasswordChangeCta)}
        </Button>
      </Form>
    );
  }

  const requesting = s.step === "requestingOtp" && s.method === channel;
  return (
    <Flex vertical gap="middle">
      {props.target && (
        <Typography.Text type="secondary">
          {t(AUTH_I18N_KEYS.secPasswordViaOtpHint, { target: props.target })}
        </Typography.Text>
      )}
      <Button
        type="primary"
        block
        loading={requesting}
        onClick={() => bag.requestOtp(channel)}
        data-analytics="flow"
      >
        {t(AUTH_I18N_KEYS.uiSendCode)}
      </Button>
    </Flex>
  );
}

/** The panel's Card, worn by EVERY state — loading, failed, empty and loaded
 * alike — so a read that failed is a stated failure inside the password panel
 * rather than a titled blank rectangle. */
function PanelCard(props: { children?: ReactNode }): ReactElement {
  const t = useT();
  return (
    <SecurityCard
      title={t(AUTH_I18N_KEYS.secPasswordTitle)}
      data-testid="password-change-panel"
    >
      {props.children}
    </SecurityCard>
  );
}

/** Full password-change screen: tabs from the backend's `usePasswordMethods()`.
 *  Renders nothing where capabilities report `password.management: false`:
 *  the server does not mount those routes there (`../../model/doors.ts`). */
export function PasswordChangePanel(): ReactElement {
  return (
    <AuthDoorGate door="passwordManagement" pending={<CardWait />}>
      <PasswordChangeBody />
    </AuthDoorGate>
  );
}

function PasswordChangeBody(): ReactElement {
  const t = useT();
  const errorDisplay = useErrorDisplay(AUTH_I18N_KEYS.unknownError);
  const methods = usePasswordMethods();
  // `?? []` is not defensive noise: a deployment answering this read with a
  // body that has no `methods` array (an older backend, a proxy that rewrote
  // the envelope) used to reach `matchList`'s ready arm with `undefined` and
  // throw INSIDE render — React then unmounted the whole tree, which is how
  // the composed security page became a silent white rectangle with no
  // console error (visual pass N1). Absent data is the empty state, which is
  // designed, and the page around it survives.
  const entries = mapLoad(loadStateFromQuery(methods), (m) => m.methods ?? []);

  return matchList(entries, {
    loading: () => (
      <PanelCard>
        <div role="status" aria-busy="true" data-testid="password-methods-loading">
            <Skeleton active />
          </div>
      </PanelCard>
    ),
    failed: (error) => (
      <PanelCard>
        <ErrorAlert error={errorDisplay(error)} onRetry={() => void methods.refetch()} />
      </PanelCard>
    ),
    empty: () => (
      <PanelCard>
        <EmptyState
          title={t(AUTH_I18N_KEYS.secPasswordNoMethods)}
          hint={t(AUTH_I18N_KEYS.secPasswordNoMethodsHint)}
        />
      </PanelCard>
    ),
    ready: (rows) => <LoadedPanel entries={rows} />,
  });
}

/** The loaded panel: one tab per method this skin can actually drive. */
function LoadedPanel(props: { entries: readonly PasswordMethodEntry[] }): ReactElement {
  const t = useT();
  const caps = useCapabilities();
  const session = useAuthSessionState();
  const [active, setActive] = useState<string | null>(null);
  const capLabelKey = methodCapabilityLabel(
    "password",
    caps.data?.methods,
    session.user?.is_anonymous ?? false
  );

  const { entries } = props;
  const tabIds = entries
    .map((m) => m.method)
    .filter((m): m is "password" | "email" | "phone" => m === "password" || m === "email" || m === "phone");
  const activeTab = active && tabIds.includes(active as (typeof tabIds)[number]) ? active : tabIds[0];

  // The read succeeded and returned methods, but none of them is one this
  // skin can drive (e.g. `totp` only) — genuinely nothing to offer.
  if (tabIds.length === 0) {
    return (
      <PanelCard>
        <EmptyState
          title={t(AUTH_I18N_KEYS.secPasswordNoMethods)}
          hint={t(AUTH_I18N_KEYS.secPasswordNoMethodsHint)}
        />
      </PanelCard>
    );
  }

  return (
    <PasswordChange>
      {(bag) => (
        <PanelCard>
          {capLabelKey && (
            <Typography.Text
              type="secondary"
              data-testid="password-capability-label"
              style={{ display: "block", marginBottom: spacing[4] }}
            >
              {t(capLabelKey)}
            </Typography.Text>
          )}
          {tabIds.length === 1 ? (
            tabIds[0] === "password" ? (
              <OldPasswordTab bag={bag} />
            ) : (
              <OtpTab
                bag={bag}
                channel={tabIds[0] as OtpChannel}
                target={entries.find((m) => m.method === tabIds[0])?.target}
              />
            )
          ) : (
            <Tabs
              {...(activeTab ? { activeKey: activeTab } : {})}
              onChange={setActive}
              items={tabIds.map((id) => ({
                key: id,
                label: id === "password" ? t(AUTH_I18N_KEYS.secPasswordTitle) : t(CHANNEL_LABEL[id]),
                children:
                  id === "password" ? (
                    <OldPasswordTab bag={bag} />
                  ) : (
                    <OtpTab
                      bag={bag}
                      channel={id}
                      target={entries.find((m) => m.method === id)?.target}
                    />
                  ),
              }))}
            />
          )}
        </PanelCard>
      )}
    </PasswordChange>
  );
}
