/**
 * `<QuietHoursPane/>` — the one quiet-hours window: on/off, start, end, and
 * the time zone the server will read them in.
 *
 * The window may cross midnight (22:00–07:00 says so under the fields).
 * Pushes that arrive inside it are held and released as one summary when it
 * ends; only critical ones come through — the subtitle says that, because a
 * person who set quiet hours and then got an outage alert at 3 am should
 * have been told it could happen.
 *
 * The zone: unpinned (null) the server follows the zone this person's most
 * recently seen device reported, so the window moves with the phone. "Keep
 * <zone>" pins the zone this browser is in; "Follow this device" unpins it.
 *
 * The draft, its rules and the save are the headless `useQuietHours`; this
 * file only draws them.
 */
import type { ReactElement } from "react";
import { Button, Flex, Input, Switch, Typography } from "antd";
import {
  ErrorAlert,
  GatedButton,
  LoadBoundary,
  SkinTheme,
} from "@stapel/tokens-antd/skin";
import type { SkinSurface } from "@stapel/tokens-antd/skin";
import { useT } from "@stapel/core";
import { spacing } from "@stapel/tokens";
import type { QuietHours } from "../api/types.js";
import { useQuietHours } from "../headless/useQuietHours.js";
import type { QuietHoursBag } from "../headless/useQuietHours.js";
import { NOTIFICATIONS_I18N_KEYS } from "../i18n/keys.js";

export interface QuietHoursPaneProps {
  /** The zone "Keep <zone>" pins. Default this browser's zone. */
  deviceTimezone?: string;
  /** Draw the heading above the form. */
  heading?: boolean;
  surface?: SkinSurface;
  mode?: "light" | "dark";
}

function QuietHoursForm(props: {
  bag: QuietHoursBag;
  window: QuietHours;
  heading: boolean;
}): ReactElement {
  const t = useT();
  const { bag, window } = props;
  const zone = window.timezone ?? null;

  return (
    <Flex vertical gap={spacing[3]}>
      {props.heading && (
        <Flex vertical gap={spacing[1]}>
          <Typography.Title level={4} style={{ margin: 0 }}>
            {t(NOTIFICATIONS_I18N_KEYS.quietTitle)}
          </Typography.Title>
          <Typography.Text type="secondary">{t(NOTIFICATIONS_I18N_KEYS.quietSubtitle)}</Typography.Text>
        </Flex>
      )}
      <Flex align="center" gap={spacing[3]}>
        <Switch
          checked={window.enabled}
          aria-label={t(NOTIFICATIONS_I18N_KEYS.quietToggleLabel)}
          onChange={(enabled) => {
            bag.edit({ enabled });
          }}
          data-testid="quiet-switch"
          data-analytics="none"
          data-analytics-reason="edits a local draft; Save is the action"
        />
        <Typography.Text>{t(NOTIFICATIONS_I18N_KEYS.quietToggleLabel)}</Typography.Text>
      </Flex>
      <Flex gap={spacing[3]} wrap>
        <label style={{ display: "flex", flexDirection: "column", gap: spacing[1] }}>
          <Typography.Text type="secondary">{t(NOTIFICATIONS_I18N_KEYS.quietStart)}</Typography.Text>
          <Input
            type="time"
            value={window.start}
            disabled={!window.enabled}
            onChange={(event) => {
              bag.edit({ start: event.target.value });
            }}
            data-testid="quiet-start"
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: spacing[1] }}>
          <Typography.Text type="secondary">{t(NOTIFICATIONS_I18N_KEYS.quietEnd)}</Typography.Text>
          <Input
            type="time"
            value={window.end}
            disabled={!window.enabled}
            onChange={(event) => {
              bag.edit({ end: event.target.value });
            }}
            data-testid="quiet-end"
          />
        </label>
      </Flex>
      {bag.overnight && (
        <Typography.Text type="secondary" data-testid="quiet-overnight">
          {t(NOTIFICATIONS_I18N_KEYS.quietOvernight, { end: window.end })}
        </Typography.Text>
      )}
      <Flex vertical gap={spacing[1]} data-testid="quiet-zone" data-zone={zone ?? ""}>
        {bag.timezone !== undefined && (
          <Typography.Text>{t(NOTIFICATIONS_I18N_KEYS.quietZone, { zone: bag.timezone })}</Typography.Text>
        )}
        {zone === null && (
          <Typography.Text type="secondary">{t(NOTIFICATIONS_I18N_KEYS.quietZoneFollows)}</Typography.Text>
        )}
        <Flex>
          {zone === null && bag.deviceTimezone !== undefined && (
            <Button
              type="link"
              style={{ paddingInline: 0 }}
              onClick={() => {
                bag.pinTimezone();
              }}
              data-testid="quiet-zone-pin"
              data-analytics="none"
              data-analytics-reason="edits a local draft; Save is the action"
            >
              {t(NOTIFICATIONS_I18N_KEYS.quietZonePin, { zone: bag.deviceTimezone })}
            </Button>
          )}
          {zone !== null && (
            <Button
              type="link"
              style={{ paddingInline: 0 }}
              onClick={() => {
                bag.followTimezone();
              }}
              data-testid="quiet-zone-follow"
              data-analytics="none"
              data-analytics-reason="edits a local draft; Save is the action"
            >
              {t(NOTIFICATIONS_I18N_KEYS.quietZoneFollow)}
            </Button>
          )}
        </Flex>
      </Flex>
      <Flex align="center" gap={spacing[3]}>
        <GatedButton
          gate={bag.saveGate}
          type="primary"
          loading={bag.saving}
          onClick={() => {
            bag.save();
          }}
          testId="quiet-save"
          data-analytics="none"
          data-analytics-reason="business action — host app wraps with its own tracked(); pairs carry no @stapel/analytics runtime dependency by architecture"
        >
          {t(NOTIFICATIONS_I18N_KEYS.quietSave)}
        </GatedButton>
        {bag.saved && (
          <Typography.Text type="secondary" data-testid="quiet-saved">
            {t(NOTIFICATIONS_I18N_KEYS.quietSaved)}
          </Typography.Text>
        )}
      </Flex>
      <ErrorAlert thrown={bag.error} testId="quiet-error" />
    </Flex>
  );
}

export function QuietHoursPane(props: QuietHoursPaneProps = {}): ReactElement {
  const bag = useQuietHours(
    props.deviceTimezone !== undefined ? { deviceTimezone: props.deviceTimezone } : {}
  );
  return (
    <SkinTheme
      {...(props.mode !== undefined ? { mode: props.mode } : {})}
      surface={props.surface ?? "raised"}
      data-testid="quiet-hours-pane"
      style={{ width: "100%", padding: spacing[4] }}
    >
      <LoadBoundary
        state={bag.window}
        onRetry={bag.refetch}
      >
        {(window) => <QuietHoursForm bag={bag} window={window} heading={props.heading ?? true} />}
      </LoadBoundary>
    </SkinTheme>
  );
}
