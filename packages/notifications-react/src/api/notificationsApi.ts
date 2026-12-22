import type { StapelClient, StapelRequestOptions } from "@stapel/core";
import type {
  DeviceListItem,
  DeviceReportRequest,
  DeviceTokenRequest,
  DeviceTokenResponse,
  DeviceUnregisterRequest,
  FeedReadResponse,
  FeedReadTarget,
  NotificationFeedPage,
  NotificationFeedParams,
  InboxPage,
  InboxParams,
  InboxReadTarget,
  InboxUnreadCount,
  NotificationPreferences,
  NotificationPreferencesPatch,
  Platform,
} from "./types.js";
import { feedReadBody, inboxReadBody } from "./types.js";

/**
 * CSRF rule for cookie-authenticated browser clients (mirrors auth-react): the
 * simplest SPA rule is to always send `X-Requested-With: XMLHttpRequest` on
 * mutating requests. Header-token clients ignore it; it is harmless there, so
 * every mutation carries it.
 */
const CSRF_HEADERS: Record<string, string> = {
  "X-Requested-With": "XMLHttpRequest",
};

function mutating(
  options?: Omit<StapelRequestOptions, "method" | "body">
): Omit<StapelRequestOptions, "method" | "body"> {
  return {
    ...options,
    headers: { ...CSRF_HEADERS, ...options?.headers },
  };
}

/**
 * The pair's typed operation surface — one method per stapel-notifications
 * endpoint a JS client may call, bound to the injected {@link StapelClient}
 * (the per-module override seam of frontend-standard §7.2). Paths are relative
 * to the runtime's `baseUrl` (e.g. `/notifications/api/v1/`).
 *
 * The staff/service-only `GET /notification-keys/` (translate collector) is
 * intentionally absent — it is not part of any end-user surface.
 *
 * These operations will be GENERATED from schema.json operationIds by gen-api
 * v2 (task `core-typed-ops`); until then they are hand-authored here (the ONE
 * legal home of path strings — `stapel/no-string-paths` §2.3 carve-out).
 */
export interface NotificationsApi {
  readonly client: StapelClient;

  /** Register (or re-bind) a push token for the current user. */
  registerDevice(token: string, platform: Platform): Promise<DeviceTokenResponse>;
  /**
   * Report this device: token (or none, when the permission is denied),
   * permission, zone, locale, app version. Same endpoint as
   * {@link registerDevice}; omitted fields keep what the server stored.
   */
  reportDevice(report: DeviceReportRequest): Promise<DeviceTokenResponse>;
  /**
   * Unregister a push token by value (`DELETE devices/{token}/`, which the
   * server marks deprecated: the token lands in access logs). Resolves on
   * 204; 404 becomes a StapelApiError. Prefer {@link unregisterInstallation}.
   */
  unregisterDevice(token: string): Promise<void>;
  /**
   * Unregister every row this account holds for an installation
   * (`POST devices/unregister/ {device_id}`): the token row, a rotated one,
   * the tokenless `denied` one. Resolves on 204; none answers
   * `error.404.device_not_found`.
   */
  unregisterInstallation(deviceId: string): Promise<void>;
  /**
   * The caller's own push devices, most recently registered first. The read
   * that lets a toggle tell the truth (stapel-notifications 0.17.0): the raw
   * token is never echoed, so a client identifies its own row by hashing the
   * token it holds and matching `token_fingerprint`.
   */
  listDevices(): Promise<readonly DeviceListItem[]>;
  /**
   * Unregister a device by the id `listDevices` handed out — the only way to
   * drop a device whose token this client does not (and cannot) hold. Resolves
   * on 204; someone else's id answers `error.404.device_not_found`.
   */
  unregisterDeviceById(deviceId: number): Promise<void>;
  /** A page of the user's notification feed (newest first, anchor-paginated). */
  feed(params?: NotificationFeedParams): Promise<NotificationFeedPage>;
  /**
   * Mark feed rows read — named ids, or the whole feed
   * (stapel-notifications 0.18.0).
   *
   * Idempotent by construction: the write is `filter(read_at__isnull=True)`,
   * so a repeat marks nothing and answers `marked: 0` with the original
   * timestamps intact. `marked` is what CHANGED, which is the number a client
   * on a flaky connection can retry against.
   *
   * An id belonging to somebody else is indistinguishable from one that never
   * existed: not matched, `200`, `marked: 0`. That is deliberate — a per-id
   * 404 would let a caller enumerate which notification ids exist, and the
   * recovery is the same either way (re-read the feed).
   */
  markFeedRead(target: FeedReadTarget): Promise<FeedReadResponse>;
  /** A page of the inbox (stapel-notifications 0.32.0), newest first. */
  inbox(params?: InboxParams): Promise<InboxPage>;
  /** The inbox badge — total and per category, optionally in one scope. */
  inboxUnreadCount(scopeKey?: string): Promise<InboxUnreadCount>;
  /** Mark inbox rows read; `marked` is what changed, `unread_count` is the
   * whole inbox's afterwards. Emits `inbox.read` when something changed. */
  markInboxRead(target: InboxReadTarget): Promise<FeedReadResponse>;
  /** The caller's switches and quiet hours (general, or in one scope). */
  preferences(scopeKey?: string): Promise<NotificationPreferences>;
  /** Change switches and/or quiet hours; answers the new state. */
  updatePreferences(patch: NotificationPreferencesPatch): Promise<NotificationPreferences>;
}

export function createNotificationsApi(client: StapelClient): NotificationsApi {
  return {
    client,

    registerDevice: (token, platform) =>
      client.post(
        "/devices/",
        { token, platform } satisfies DeviceTokenRequest,
        mutating()
      ),

    reportDevice: (report) => client.post("/devices/", report, mutating()),

    unregisterDevice: (token) =>
      client.delete(`/devices/${encodeURIComponent(token)}/`, mutating()),

    unregisterInstallation: (deviceId) =>
      client.post(
        "/devices/unregister/",
        { device_id: deviceId } satisfies DeviceUnregisterRequest,
        mutating()
      ),

    listDevices: () => client.get("/devices/"),

    unregisterDeviceById: (deviceId) =>
      client.delete(`/devices/by-id/${String(deviceId)}/`, mutating()),

    feed: (params) => {
      const query: Record<string, string | number> = {};
      if (params?.anchor !== undefined) query.anchor = params.anchor;
      if (params?.direction !== undefined) query.direction = params.direction;
      if (params?.limit !== undefined) query.limit = params.limit;
      return client.get("/feed/", { query });
    },

    markFeedRead: (target) =>
      client.post("/feed/read/", feedReadBody(target), mutating()),

    inbox: (params) => {
      const query: Record<string, string | number> = {};
      if (params?.anchor !== undefined) query.anchor = params.anchor;
      if (params?.direction !== undefined) query.direction = params.direction;
      if (params?.limit !== undefined) query.limit = params.limit;
      if (params?.category !== undefined) query.category = params.category;
      if (params?.scopeKey !== undefined) query.scope_key = params.scopeKey;
      if (params?.unread === true) query.unread = "true";
      return client.get("/inbox/", { query });
    },

    inboxUnreadCount: (scopeKey) =>
      client.get("/inbox/unread-count/", {
        query: scopeKey !== undefined ? { scope_key: scopeKey } : {},
      }),

    markInboxRead: (target) =>
      client.post("/inbox/read/", inboxReadBody(target), mutating()),

    preferences: (scopeKey) =>
      client.get("/preferences/", {
        query: scopeKey !== undefined ? { scope_key: scopeKey } : {},
      }),

    updatePreferences: (patch) => client.patch("/preferences/", patch, mutating()),
  };
}
