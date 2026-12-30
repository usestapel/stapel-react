/**
 * `<TotpManager/>` — default skin for the security-settings two-factor screen
 * (owner directive point 5; auth-sa.md §11). Enable/replace uses the pair's
 * existing `TotpSetup` headless flow (start → QR/secret → confirm → one-time
 * backup codes); disable uses the existing `useDisableTotp` mutation.
 * Status/backup-count read from the existing `useSecurityStatus` query.
 *
 * REPLACE + DELAYED REMOVAL (stapel-auth ≥0.9.0): mirrors
 * `AuthenticatorChangePanel`'s instant/delayed split, scoped to one factor:
 *  - **Replace** (proof of the CURRENT device, applied immediately): the SAME
 *    `TotpSetup` headless flow, now proof-gated — `TotpSetupState`'s
 *    `"proofRequired"` step surfaces the 400 `totp_proof_required` the
 *    backend raises when an active device already exists and no proof was
 *    given.
 *  - **Delayed removal** ("lost device", 14-day wait, no proof required): the
 *    new `useTotpDelayedChangeStatus`/`useInitiateTotpDelayedChange`/
 *    `useCancelTotpDelayedChange` hooks — plain CRUD, not a flow machine,
 *    same as the channel delayed-change hooks. `useTotpDelayedChangeStatus`
 *    is checked FIRST on every render: a pending delayed removal
 *    short-circuits the whole card in favor of a pending-status banner (SPEC
 *    — same "pending banner instead of the change UI" rule as
 *    `AuthenticatorChangePanel`).
 *
 * SMS-based disable (`_TOTPDisableByOTP`) is left for a follow-up — this
 * ships authenticator-code and backup-code disable only.
 */
import { spacing } from "@stapel/tokens";
import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import type { FlowError } from "@stapel/core";
import type { TotpSetupBag } from "../../headless/TotpSetup.js";
import {
  Alert,
  Button,
  Flex,
  Form,
  QRCode,
  Result,
  Spin,
  Tag,
  Typography,
} from "antd";
import { SkinConfirm, SkinDialog } from "@stapel/tokens-antd/skin";
import { useFormat, useFormatFlowError, useT } from "@stapel/core";
import { useQueryClient } from "@tanstack/react-query";
import { AuthDoorGate } from "../../headless/AuthDoorGate.js";
import { TotpSetup } from "../../headless/TotpSetup.js";
import type { DelayedChangeStatus } from "../../api/types.js";
import {
  useCancelTotpDelayedChange,
  useDisableTotp,
  useInitiateTotpDelayedChange,
} from "../../model/mutations.js";
import {
  useSecurityStatus,
  useTotpDelayedChangeStatus,
} from "../../model/queries.js";
import { authQueryKeys } from "../../model/queryKeys.js";
import { useDoorHold } from "../../model/doorHolds.js";
import { useTotpCodeLength } from "../../model/otpSignIn.js";
import { AUTH_I18N_KEYS } from "../../i18n/keys.js";
import { CardWait } from "../FormWait.js";
import { OtpField } from "../OtpField.js";
import { TotpCodeInput } from "../TotpCodeInput.js";
import { SecurityCard } from "./SecurityListRow.js";

const LOW_BACKUP_THRESHOLD = 3;
/** Backend error code for a delayed-removal initiate with no verified email
 * or phone to notify (stapel-auth ≥0.9.0) — a dead end, not a retry loop. */
const NO_VERIFIED_CONTACT_CODE = "error.400.no_verified_contact";

/**
 * Delayed-removal ("lost device") initiate form — no old-proof, no new value
 * either (unlike the channel flow's `DelayedRequestForm`, TOTP delayed change
 * has no new-value axis: the only outcome is a scheduled disable), just an
 * explanation + a confirm action. `no_verified_contact` is a genuine dead end
 * (support case) — rendered as a `Result`, not another retry of the same
 * form.
 */
function DelayedInitiateForm(props: { onStarted: () => void }): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const initiate = useInitiateTotpDelayedChange();

  if (initiate.isError && initiate.error.code === NO_VERIFIED_CONTACT_CODE) {
    return (
      <Result
        status="warning"
        title={t(AUTH_I18N_KEYS.secTotpNoContactTitle)}
        subTitle={t(AUTH_I18N_KEYS.secTotpNoContactHint)}
      />
    );
  }

  return (
    <Flex vertical gap="middle">
      <Typography.Text type="secondary">{t(AUTH_I18N_KEYS.secTotpDelayedHint)}</Typography.Text>
      {initiate.isError && (
        <Alert
          type="error"
          showIcon
          title={formatError({
            code: initiate.error.code,
            params: initiate.error.params,
            status: initiate.error.status,
            message: initiate.error.message,
            language: initiate.error.language,
          })}
        />
      )}
      <Button
        danger
        block
        loading={initiate.isPending}
        onClick={() => initiate.mutate(undefined, { onSuccess: props.onStarted })}
        data-analytics="flow"
      >
        {t(AUTH_I18N_KEYS.secTotpDelayedCta)}
      </Button>
    </Flex>
  );
}

/** Pending-delayed-removal banner — replaces the entire card body while a
 * delayed removal is in flight. */
function PendingBanner(props: { status: DelayedChangeStatus }): ReactElement {
  const t = useT();
  const fmt = useFormat();
  const formatError = useFormatFlowError();
  const cancel = useCancelTotpDelayedChange();
  const [confirming, setConfirming] = useState(false);
  const s = props.status;

  return (
    <Flex vertical gap="middle">
      <Alert
        type="info"
        showIcon
        title={t(AUTH_I18N_KEYS.secTotpPendingMessage, {
          date: fmt.date(s.scheduled_at) ?? "",
          days: s.days_remaining ?? 0,
        })}
        description={t(AUTH_I18N_KEYS.secTotpPendingNote)}
      />
      {cancel.isError && (
        <Alert
          type="error"
          showIcon
          title={formatError({
            code: cancel.error.code,
            params: cancel.error.params,
            status: cancel.error.status,
            message: cancel.error.message,
            language: cancel.error.language,
          })}
        />
      )}
      <Flex>
        {/* `SkinConfirm`, not `Popconfirm`: a popover anchored to a button is
            a desktop shape — on a phone it renders wherever it fits and its
            OK/Cancel land under the touch minimum. This OK abandons a change
            request that is days into its cooldown. */}
        <Button
          danger
          onClick={() => setConfirming(true)}
          data-analytics="none"
          data-analytics-reason="local-ui-open-cancel-change-confirm"
        >
          {t(AUTH_I18N_KEYS.secChangePendingCancel)}
        </Button>
        <SkinConfirm
          open={confirming}
          danger
          title={t(AUTH_I18N_KEYS.secChangeCancelConfirmTitle)}
          confirmLabel={t(AUTH_I18N_KEYS.secChangePendingCancel)}
          confirming={cancel.isPending}
          data-testid="change-cancel-confirm"
          onConfirm={() => {
            if (s.change_request_id) {
              cancel.mutate(s.change_request_id, {
                onSettled: () => setConfirming(false),
              });
              return;
            }
            setConfirming(false);
          }}
          onCancel={() => setConfirming(false)}
        />
      </Flex>
    </Flex>
  );
}

/** The replace-proof form ("confirm your current device before replacing
 * it") — shown BEFORE `bag.start()` is even called when the caller already
 * knows a device is active (`isReplace`), and again reactively whenever the
 * backend answers with `"proofRequired"` (stale caller knowledge, or a wrong
 * proof on retry — `error` is set in that second case only). Also hosts the
 * "lost your authenticator?" escape hatch into the delayed flow, same
 * placement as `AuthenticatorChangePanel`'s "no access to old {channel}?". */
function ProofForm(props: {
  bag: TotpSetupBag;
  error?: FlowError;
  onLostDevice: () => void;
}): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const [useBackup, setUseBackup] = useState(false);
  const { bag } = props;

  return (
    <Form
      layout="vertical"
      onFinish={(v: { proof?: string }) => {
        const proof = useBackup
          ? ({ backup_code: v.proof ?? "" } as const)
          : ({ code: v.proof ?? "" } as const);
        bag.start(proof);
      }}
    >
      <Typography.Text type="secondary">{t(AUTH_I18N_KEYS.secTotpReplaceHint)}</Typography.Text>
      {props.error && (
        <Alert
          type="error"
          showIcon
          style={{ margin: "12px 0" }}
          title={formatError(props.error)}
        />
      )}
      <Form.Item
        name="proof"
        label={t(
          useBackup ? AUTH_I18N_KEYS.secTotpDisableBackupLabel : AUTH_I18N_KEYS.secTotpDisableCodeLabel
        )}
        style={{ marginTop: spacing[3] }}
      >
        <TotpCodeInput autoFocus backup={useBackup} />
      </Form.Item>
      <Button
        type="primary"
        htmlType="submit"
        block
        loading={bag.state.step === "starting"}
        data-analytics="flow"
      >
        {t(AUTH_I18N_KEYS.secTotpReplaceContinueCta)}
      </Button>
      <Button
        type="link"
        onClick={() => setUseBackup((b) => !b)}
        data-analytics="none"
        data-analytics-reason="local-ui-toggle-backup-code"
      >
        {t(AUTH_I18N_KEYS.secTotpUseBackupToggle)}
      </Button>
      <Button type="link" onClick={props.onLostDevice} data-analytics="flow">
        {t(AUTH_I18N_KEYS.secTotpLostCta)}
      </Button>
    </Form>
  );
}

/** The enable/replace dialog's body, given the `TotpSetup` bag — a genuine
 * component (not hooks inlined in a render-prop lambda, same rule the
 * sign-in QR panel follows) so its `useRef`/`useEffect` are unambiguously ITS
 * OWN hooks. Auto-starts on mount for FIRST-TIME enrollment only — no
 * redundant "Set up" click inside a dialog the user opened by clicking "Set
 * up". A REPLACE (`isReplace`) instead opens straight on the proof form
 * (SPEC point 1 — "collects proof, THEN enrolls"), never firing the
 * proof-less request the backend would just 400 on. */
function SetupJourney(props: {
  bag: TotpSetupBag;
  isReplace: boolean;
  onDone: () => void;
  onDelayedStarted: () => void;
}): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const [code, setCode] = useState("");
  const [showDelayed, setShowDelayed] = useState(false);
  const totpLength = useTotpCodeLength();
  const { bag, isReplace } = props;
  const s = bag.state;
  const started = useRef(false);
  useEffect(() => {
    if (started.current || isReplace) return;
    started.current = true;
    bag.start();
  }, [bag, isReplace]);

  if (showDelayed) {
    return <DelayedInitiateForm onStarted={props.onDelayedStarted} />;
  }
  if (s.step === "proofRequired") {
    return (
      <ProofForm
        bag={bag}
        {...(s.error ? { error: s.error } : {})}
        onLostDevice={() => setShowDelayed(true)}
      />
    );
  }
  if (s.step === "idle" && isReplace) {
    return <ProofForm bag={bag} onLostDevice={() => setShowDelayed(true)} />;
  }

  if (s.step === "idle" || s.step === "starting") {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }
  if (s.step === "startError") {
    return (
      <Flex vertical gap="middle" align="center">
        <Alert type="error" showIcon title={formatError(s.error)} />
        <Button type="primary" onClick={() => bag.start()} data-analytics="flow">
          {t(AUTH_I18N_KEYS.secTotpSetUp)}
        </Button>
      </Flex>
    );
  }
  if (s.step === "done") {
    return (
      <Flex vertical gap="middle">
        <Typography.Title level={5} style={{ margin: 0 }}>
          {t(AUTH_I18N_KEYS.secTotpBackupCodesTitle)}
        </Typography.Title>
        <Typography.Text type="secondary">
          {t(AUTH_I18N_KEYS.secTotpBackupCodesHint)}
        </Typography.Text>
        <Flex vertical gap={spacing[1]}>
          {s.backupCodes.map((c) => (
            <Typography.Text code key={c}>
              {c}
            </Typography.Text>
          ))}
        </Flex>
        <Button type="primary" onClick={props.onDone} data-analytics="flow">
          {t(AUTH_I18N_KEYS.secTotpBackupCodesAck)}
        </Button>
      </Flex>
    );
  }
  // enrolling / confirming / confirmError — the QR + manual code + confirm form.
  const err = s.step === "confirmError" ? s.error : undefined;
  return (
    <Flex vertical gap="middle" align="center">
      <Typography.Text>{t(AUTH_I18N_KEYS.secTotpScanHint)}</Typography.Text>
      <QRCode value={s.qrUri} />
      <Typography.Text type="secondary">
        {t(AUTH_I18N_KEYS.secTotpSecretLabel)}: <Typography.Text code>{s.secret}</Typography.Text>
      </Typography.Text>
      <Form
        layout="vertical"
        style={{ width: "100%" }}
        onFinish={(v: { code?: string }) => bag.confirm(v.code ?? code)}
      >
        <Form.Item
          name="code"
          label={t(AUTH_I18N_KEYS.secTotpConfirmLabel)}
          {...(err ? { validateStatus: "error" as const, help: formatError(err) } : {})}
        >
          <OtpField aria-label={t(AUTH_I18N_KEYS.secTotpConfirmLabel)} length={totpLength} autoFocus onChange={setCode} antdSize {...(err ? { status: "error" as const } : {})} />
        </Form.Item>
        <Button
          type="primary"
          htmlType="submit"
          block
          loading={s.step === "confirming"}
          data-analytics="flow"
        >
          {t(AUTH_I18N_KEYS.secTotpConfirmCta)}
        </Button>
      </Form>
    </Flex>
  );
}

/** The enable/replace dialog's body wrapper: mounts the `TotpSetup` headless
 * flow fresh on every open (the `Modal`'s `destroyOnHidden` unmounts this
 * between opens, so a new flow instance — and a clean `"idle"` state — is
 * exactly what the next open gets; no manual `bag.reset()` needed). */
function SetupDialogBody(props: {
  isReplace: boolean;
  onDone: () => void;
  onDelayedStarted: () => void;
}): ReactElement {
  return (
    <TotpSetup>
      {(bag) => (
        <SetupJourney
          bag={bag}
          isReplace={props.isReplace}
          onDone={props.onDone}
          onDelayedStarted={props.onDelayedStarted}
        />
      )}
    </TotpSetup>
  );
}

/** The disable dialog's body: TOTP code or a backup code. */
function DisableDialogBody(props: { onDisabled: () => void }): ReactElement {
  const t = useT();
  const formatError = useFormatFlowError();
  const [useBackup, setUseBackup] = useState(false);
  const disable = useDisableTotp();
  return (
    <Form
      layout="vertical"
      onFinish={(v: { proof?: string }) => {
        const request = useBackup
          ? ({ method: "_TOTPDisableByBackup", backup_code: v.proof ?? "" } as const)
          : ({ method: "_TOTPDisableByTOTP", code: v.proof ?? "" } as const);
        disable.mutate(request, { onSuccess: props.onDisabled });
      }}
    >
      <Form.Item
        name="proof"
        label={t(
          useBackup ? AUTH_I18N_KEYS.secTotpDisableBackupLabel : AUTH_I18N_KEYS.secTotpDisableCodeLabel
        )}
      >
        <TotpCodeInput autoFocus backup={useBackup} />
      </Form.Item>
      {disable.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: spacing[4] }}
          title={formatError({
            code: disable.error.code,
            params: disable.error.params,
            status: disable.error.status,
            message: disable.error.message,
            language: disable.error.language,
          })}
        />
      )}
      <Button type="primary" danger htmlType="submit" block loading={disable.isPending} data-analytics="flow">
        {t(AUTH_I18N_KEYS.secTotpDisable)}
      </Button>
      <Button
        type="link"
        onClick={() => setUseBackup((b) => !b)}
        data-analytics="none"
        data-analytics-reason="local-ui-toggle-backup-code"
      >
        {t(AUTH_I18N_KEYS.secTotpUseBackupToggle)}
      </Button>
    </Form>
  );
}

/**
 * Full two-factor security screen: status + enable/replace/disable dialogs,
 * with a pending delayed-removal banner short-circuiting everything else
 * while one is in flight (same rule as `AuthenticatorChangePanel`). Renders
 * nothing where capabilities say TOTP is off: the server does not mount
 * `totp/*` there (`../../model/doors.ts`).
 */
export function TotpManager(): ReactElement {
  return (
    <AuthDoorGate door="totp" pending={<CardWait />}>
      <TotpManagerBody />
    </AuthDoorGate>
  );
}

function TotpManagerBody(): ReactElement {
  const t = useT();
  const status = useSecurityStatus();
  const delayedStatus = useTotpDelayedChangeStatus();
  const queryClient = useQueryClient();
  const [setupOpen, setSetupOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  useDoorHold("totp", setupOpen || disableOpen);

  const enabled = status.data?.totp.is_enabled ?? false;
  const backupRemaining = status.data?.totp.backup_codes_remaining ?? 0;
  const lowBackup = enabled && backupRemaining < LOW_BACKUP_THRESHOLD;
  const loading = status.isLoading || delayedStatus.isLoading;
  const hasPendingDelayed = delayedStatus.data?.has_pending_change ?? false;

  function closeSetup(): void {
    setSetupOpen(false);
    void queryClient.invalidateQueries({ queryKey: authQueryKeys.securityStatus() });
  }

  return (
    <SecurityCard
      title={t(AUTH_I18N_KEYS.secTotpTitle)}
      data-testid="totp-manager"
      actions={
        !loading &&
        !hasPendingDelayed &&
        (enabled ? (
          <Flex gap="small">
            <Button onClick={() => setSetupOpen(true)} data-analytics="none" data-analytics-reason="local-ui-open-replace-dialog">
              {t(AUTH_I18N_KEYS.secTotpReplace)}
            </Button>
            <Button danger onClick={() => setDisableOpen(true)} data-analytics="none" data-analytics-reason="local-ui-open-disable-dialog">
              {t(AUTH_I18N_KEYS.secTotpDisable)}
            </Button>
          </Flex>
        ) : (
          <Button type="primary" onClick={() => setSetupOpen(true)} data-analytics="none" data-analytics-reason="local-ui-open-setup-dialog">
            {t(AUTH_I18N_KEYS.secTotpSetUp)}
          </Button>
        ))
      }
    >
      {loading ? (
        <Spin size="small" />
      ) : hasPendingDelayed && delayedStatus.data ? (
        <PendingBanner status={delayedStatus.data} />
      ) : (
        <Flex gap="small" align="center">
          <Typography.Text>
            {t(enabled ? AUTH_I18N_KEYS.secTotpEnabled : AUTH_I18N_KEYS.secTotpDisabled)}
          </Typography.Text>
          {/* A chip, on the palette. antd's `<Badge color="blue">` paints
              its own `#1677ff` no matter what the theme's brand colour is —
              which is how a second blue turned up beside the project's indigo
              in the same security page (visual pass C11). */}
          {enabled && (
            <Tag
              color={lowBackup ? "warning" : "default"}
              data-testid="totp-backup-remaining"
            >
              {t(AUTH_I18N_KEYS.secTotpBackupRemaining, { n: backupRemaining })}
            </Tag>
          )}
        </Flex>
      )}

      {/* A QR code and a six-digit field are the WORST content for a centred
          desktop modal on a phone, and that is exactly what these two were.
          Which surface they take is now the fleet's rule, not this file's. */}
      <SkinDialog
        title={t(enabled ? AUTH_I18N_KEYS.secTotpReplaceTitle : AUTH_I18N_KEYS.secTotpSetupTitle)}
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        dismissLabel={t(AUTH_I18N_KEYS.uiClose)}
        data-testid="totp-setup-dialog"
      >
        <SetupDialogBody isReplace={enabled} onDone={closeSetup} onDelayedStarted={closeSetup} />
      </SkinDialog>

      <SkinDialog
        title={t(AUTH_I18N_KEYS.secTotpDisableTitle)}
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        dismissLabel={t(AUTH_I18N_KEYS.uiClose)}
        data-testid="totp-disable-dialog"
      >
        <DisableDialogBody onDisabled={() => setDisableOpen(false)} />
      </SkinDialog>
    </SecurityCard>
  );
}
