/**
 * The push payload's `data` (stapel-notifications `docs/push.json`, contract
 * `v: "1"`): every value is a string on the wire. A host's service worker or
 * native bridge hands the raw map here and gets the typed half back.
 *
 * `inbox_id` names the inbox row (mark it read with `useMarkInboxRead`
 * `{ ids: [inboxId] }`); `notification_id` names the push-feed row. `badge`
 * is the inbox's unread count when `inbox_id` is present or the message is
 * the quiet-hours digest (`notifications.digest`), else the feed's.
 */
import { safeHref } from "@stapel/core/url";
import type { NotificationPriority } from "../api/types.js";

export interface PushData {
  readonly notificationId: string;
  readonly notificationType: string;
  readonly group: string;
  readonly badge: number;
  readonly url?: string;
  readonly inboxId?: string;
  readonly category?: string;
  readonly priority?: NotificationPriority;
  /** True for the quiet-hours summary that stands for several held pushes. */
  readonly digest: boolean;
}

/** The digest type the quiet-hours release sends instead of several pushes. */
export const NOTIFICATION_DIGEST_TYPE = "notifications.digest";

const PRIORITIES: readonly NotificationPriority[] = ["normal", "important", "critical"];

function str(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

/** The typed push data, or `undefined` for a payload that is not contract
 * `v: "1"` or lacks a required key. Legacy link keys (`chat_url`,
 * `listing_url`, `notifications_chat_url`) are read only when `url` is
 * absent. `url` is the value `safeHref` returned; a value it does not accept
 * is left out. */
export function readPushData(data: Readonly<Record<string, unknown>>): PushData | undefined {
  if (data["v"] !== "1") return undefined;
  const notificationId = str(data["notification_id"]);
  const notificationType = str(data["notification_type"]);
  const group = str(data["group"]);
  const badgeText = str(data["badge"]);
  if (notificationId === undefined || notificationType === undefined || group === undefined) return undefined;
  if (badgeText === undefined || !/^[0-9]+$/.test(badgeText)) return undefined;
  const url = safeHref(
    str(data["url"]) ??
      str(data["chat_url"]) ??
      str(data["listing_url"]) ??
      str(data["notifications_chat_url"])
  );
  const inboxId = str(data["inbox_id"]);
  const category = str(data["category"]);
  const priority = str(data["priority"]);
  return {
    notificationId,
    notificationType,
    group,
    badge: Number(badgeText),
    digest: notificationType === NOTIFICATION_DIGEST_TYPE,
    ...(url !== null ? { url } : {}),
    ...(inboxId !== undefined ? { inboxId } : {}),
    ...(category !== undefined ? { category } : {}),
    ...((PRIORITIES as readonly string[]).includes(priority ?? "")
      ? { priority: priority as NotificationPriority }
      : {}),
  };
}
