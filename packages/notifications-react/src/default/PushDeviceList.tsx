/**
 * `<PushDeviceList/>` — every device your account sends push to, and the way
 * to stop sending to one.
 *
 * This is the product half of `GET /devices/` (stapel-notifications 0.17.0).
 * The toggle answers "is push on HERE"; this answers the question a person
 * actually opens a security page to ask — *what else is receiving my
 * notifications, and how do I get rid of it?* Before the list endpoint existed
 * there was no answer at all, and an old phone kept getting push forever.
 *
 * ── Three rules the rows follow, each from the backend's own reasoning ────
 *
 * 1. **Inactive rows are shown, marked.** `is_active: false` means the push
 *    provider rejected the token: registered, delivered nothing. Hiding those
 *    rows would render the account as smaller than it is; showing them
 *    unmarked would claim delivery that is not happening.
 * 2. **This device is named** — the row whose fingerprint matches the token
 *    this browser holds, so removing it is not a guess. That requires
 *    `currentToken`; without it no row is marked and none is mismarked.
 * 3. **Removal goes by ID, never by token.** A client cannot produce the token
 *    of any device but its own, so `DELETE /devices/by-id/{id}/` is the only
 *    honest road. A stale id answers `error.404.device_not_found`, and the
 *    invalidated read then corrects the list.
 *
 * `last_seen` is rendered as "Last seen …": the column moves on every device
 * report (`useDeviceReport` reports on start and on every return to the
 * foreground, at most once an hour when nothing changed), never on a delivery.
 * A device that reported `permission: denied` is tagged "Notifications
 * blocked" — registered, and it will show nothing; a tokenless row of that
 * kind is how an installation that refused says it still exists.
 */
import type { ReactElement } from "react";
import { SkinTheme } from "@stapel/tokens-antd/skin";
import type { SkinSurface } from "@stapel/tokens-antd/skin";
import { spacing } from "@stapel/tokens";
import { DeviceRegistration } from "../headless/DeviceRegistration.js";
import type { PushPermission } from "../api/types.js";
import { PushDeviceListBody } from "./pushParts.js";

export interface PushDeviceListProps {
  /** The token this device already holds, so its row can be marked. Must not
   * prompt — see `PushNotificationToggle`. */
  currentToken?: () => Promise<string | null>;
  /** This installation's id (default `pushInstallationId()`): finds this
   * device's row, also a tokenless `denied` one. */
  deviceId?: string;
  /** The app's version, sent as `app_version` when push is turned on. */
  appVersion?: string;
  /** The permission now (default `Notification.permission`). */
  permission?: () => PushPermission;
  /** Draw the heading above the list. */
  heading?: boolean;
  surface?: SkinSurface;
  mode?: "light" | "dark";
}

export function PushDeviceList(props: PushDeviceListProps = {}): ReactElement {
  return (
    <SkinTheme
      {...(props.mode !== undefined ? { mode: props.mode } : {})}
      surface={props.surface ?? "raised"}
      data-testid="push-device-list"
      style={{ width: "100%", padding: spacing[4] }}
    >
      <DeviceRegistration
        {...(props.currentToken !== undefined ? { currentToken: props.currentToken } : {})}
        {...(props.deviceId !== undefined ? { deviceId: props.deviceId } : {})}
        {...(props.appVersion !== undefined ? { appVersion: props.appVersion } : {})}
        {...(props.permission !== undefined ? { permission: props.permission } : {})}
      >
        {(bag) => <PushDeviceListBody bag={bag} heading={props.heading ?? true} />}
      </DeviceRegistration>
    </SkinTheme>
  );
}
