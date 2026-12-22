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
 * Reads and writes go through the headless hooks
 * (`useNotificationPreferences`, `useUpdateNotificationPreferences`); the
 * draft is local until Save, and the PATCH answer replaces the cache, so what
 * the pane shows after a save is the server's word, not the draft's. A
 * refetch (another tab saved) reseeds an untouched draft; an edited one is
 * kept, and Save then writes what the person sees.
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { Button, Flex, Input, Switch, Typography } from "antd";
import {
  ErrorAlert,
  GatedButton,
  LoadBoundary,
  SkinTheme,
} from "@stapel/tokens-antd/skin";
import type { SkinSurface } from "@stapel/tokens-antd/skin";
import { actionAvailable, actionBlocked, loadStateFromQuery, useT } from "@stapel/core";
import { spacing } from "@stapel/tokens";
import type { QuietHours } from "../api/types.js";
import { useNotificationPreferences, useUpdateNotificationPreferences } from "../model/inbox.js";
import { browserTimezone } from "../model/deviceReport.js";
import { crossesMidnight, quietHoursPatch, quietHoursValid, sameQuietHours } from "../model/quietHours.js";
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
  saved: QuietHours;
  deviceTimezone: string | undefined;
  heading: boolean;
}): ReactElement {
  const t = useT();
  const update = useUpdateNotificationPreferences();
  const [draft, setDraft] = useState<QuietHours>(props.saved);
  const [seed, setSeed] = useState<QuietHours>(props.saved);
  const [savedOnce, setSavedOnce] = useState(false);
  if (!sameQuietHours(seed, props.saved)) {
    setSeed(props.saved);
    if (sameQuietHours(draft, seed)) setDraft(props.saved);
  }
  const valid = quietHoursValid(draft);
  const changed = !sameQuietHours(draft, props.saved);
  const zone = draft.timezone ?? null;
  const shownZone = zone ?? props.deviceTimezone;

  const edit = (next: Partial<QuietHours>): void => {
    setSavedOnce(false);
    setDraft((current) => ({ ...current, ...next }));
  };

  const gate = !valid
    ? actionBlocked(NOTIFICATIONS_I18N_KEYS.quietInvalid)
    : !changed
      ? actionBlocked(NOTIFICATIONS_I18N_KEYS.quietUnchanged)
      : actionAvailable();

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
          checked={draft.enabled}
          aria-label={t(NOTIFICATIONS_I18N_KEYS.quietToggleLabel)}
          onChange={(enabled) => {
            edit({ enabled });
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
            value={draft.start}
            disabled={!draft.enabled}
            onChange={(event) => {
              edit({ start: event.target.value });
            }}
            data-testid="quiet-start"
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: spacing[1] }}>
          <Typography.Text type="secondary">{t(NOTIFICATIONS_I18N_KEYS.quietEnd)}</Typography.Text>
          <Input
            type="time"
            value={draft.end}
            disabled={!draft.enabled}
            onChange={(event) => {
              edit({ end: event.target.value });
            }}
            data-testid="quiet-end"
          />
        </label>
      </Flex>
      {crossesMidnight(draft) && (
        <Typography.Text type="secondary" data-testid="quiet-overnight">
          {t(NOTIFICATIONS_I18N_KEYS.quietOvernight, { end: draft.end })}
        </Typography.Text>
      )}
      <Flex vertical gap={spacing[1]} data-testid="quiet-zone" data-zone={zone ?? ""}>
        {shownZone !== undefined && (
          <Typography.Text>{t(NOTIFICATIONS_I18N_KEYS.quietZone, { zone: shownZone })}</Typography.Text>
        )}
        {zone === null && (
          <Typography.Text type="secondary">{t(NOTIFICATIONS_I18N_KEYS.quietZoneFollows)}</Typography.Text>
        )}
        <Flex>
          {zone === null && props.deviceTimezone !== undefined && (
            <Button
              type="link"
              style={{ paddingInline: 0 }}
              onClick={() => {
                edit({ timezone: props.deviceTimezone ?? null });
              }}
              data-testid="quiet-zone-pin"
              data-analytics="none"
              data-analytics-reason="edits a local draft; Save is the action"
            >
              {t(NOTIFICATIONS_I18N_KEYS.quietZonePin, { zone: props.deviceTimezone })}
            </Button>
          )}
          {zone !== null && (
            <Button
              type="link"
              style={{ paddingInline: 0 }}
              onClick={() => {
                edit({ timezone: null });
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
          gate={gate}
          type="primary"
          loading={update.isPending}
          onClick={() => {
            update.mutate(quietHoursPatch(draft), {
              onSuccess: (next) => {
                setDraft(next.quiet_hours);
                setSavedOnce(true);
              },
            });
          }}
          testId="quiet-save"
          data-analytics="none"
          data-analytics-reason="business action — host app wraps with its own tracked(); pairs carry no @stapel/analytics runtime dependency by architecture"
        >
          {t(NOTIFICATIONS_I18N_KEYS.quietSave)}
        </GatedButton>
        {savedOnce && !changed && (
          <Typography.Text type="secondary" data-testid="quiet-saved">
            {t(NOTIFICATIONS_I18N_KEYS.quietSaved)}
          </Typography.Text>
        )}
      </Flex>
      <ErrorAlert thrown={update.error} testId="quiet-error" />
    </Flex>
  );
}

export function QuietHoursPane(props: QuietHoursPaneProps = {}): ReactElement {
  const query = useNotificationPreferences();
  const state = loadStateFromQuery(query);
  const deviceTimezone = props.deviceTimezone ?? browserTimezone();
  return (
    <SkinTheme
      {...(props.mode !== undefined ? { mode: props.mode } : {})}
      surface={props.surface ?? "raised"}
      data-testid="quiet-hours-pane"
      style={{ width: "100%", padding: spacing[4] }}
    >
      <LoadBoundary
        state={state}
        onRetry={() => {
          void query.refetch();
        }}
      >
        {(preferences) => (
          <QuietHoursForm
            saved={preferences.quiet_hours}
            deviceTimezone={deviceTimezone}
            heading={props.heading ?? true}
          />
        )}
      </LoadBoundary>
    </SkinTheme>
  );
}
