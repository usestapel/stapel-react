/**
 * `@stapel/notifications-react` — the headless React flow pair for stapel-notifications
 * (frontend-standard §2). Business + state only, zero visual opinion. Built on
 * `@stapel/core`'s StapelClient (verification-403 interception, token refresh,
 * i18n, analytics, query layer).
 *
 * Scaffolded by `stapel-new-react-lib`. Layers: api → model → flows → headless
 * → i18n. Generated surfaces (flows registry, error map, manifest, llms.txt)
 * are produced by the monorepo `gen:*` drivers and stand under drift gates.
 */

// ── api ──────────────────────────────────────────────────────────────────────
export { createNotificationsApi } from "./api/notificationsApi.js";
export type { NotificationsApi } from "./api/notificationsApi.js";
export {
  FEED_LINK_KEYS,
  FEED_READ_MAX_IDS,
  feedItemLink,
  feedReadBody,
  isFeedItemUnread,
  inboxReadBody,
  isInboxItemUnread,
} from "./api/types.js";
export type {
  Schemas,
  DeviceListItem,
  DeviceTokenRequest,
  DeviceTokenResponse,
  DeviceUnregisterRequest,
  FeedItem,
  FeedReadRequest,
  FeedReadResponse,
  FeedReadTarget,
  NotificationFeedPage,
  NotificationFeedParams,
  Platform,
  InboxItem,
  InboxPage,
  InboxReadRequest,
  InboxReadTarget,
  InboxFilters,
  InboxParams,
  InboxUnreadCount,
  NotificationPriority,
  NotificationPreferences,
  NotificationPreferencesPatch,
  CategoryPreference,
  ChannelSwitch,
  QuietHours,
  PreferenceSwitch,
  PushPermission,
  DeviceReportRequest,
} from "./api/types.js";

// ── flows ────────────────────────────────────────────────────────────────────
// The flow-machine primitive lives in `@stapel/core` (one reviewed copy for
// every pair — frontend-core-architecture §4b). Re-exported for ergonomics.
export { createFlowMachine, useFlow, isErrorCode } from "@stapel/core";
export type {
  FlowMachine,
  FlowMachineOptions,
  FlowStateBase,
  FlowError,
} from "@stapel/core";
export { toFlowError } from "./flows/errors.js";
export { NOTIFICATIONS_FLOWS, flowEndpoints } from "./flows/registry.js";
export type {
  NotificationsFlowId,
  NotificationsFlowSpec,
  FlowEndpoint,
} from "./flows/registry.js";

// ── model (runtime wiring, query keys, context) ──────────────────────────────
export { createNotificationsRuntime } from "./model/runtime.js";
export type {
  NotificationsRuntime,
  CreateNotificationsRuntimeOptions,
} from "./model/runtime.js";
export {
  NotificationsRuntimeContext,
  useNotificationsRuntime,
  useNotificationsApi,
  useNotificationsAnalytics,
} from "./model/context.js";
export { notificationsQueryKeys } from "./model/queryKeys.js";
export {
  useNotificationFeed,
  useInfiniteNotificationFeed,
  useUnreadCount,
  useDevices,
} from "./model/queries.js";
export {
  useRegisterDevice,
  useUnregisterDevice,
  useUnregisterDeviceById,
  useMarkFeedRead,
} from "./model/mutations.js";
export type {
  RegisterDeviceVariables,
  MarkFeedReadContext,
} from "./model/mutations.js";

// The feed cache's transforms — one definition shared by the optimistic write,
// the `notification.read` frame and a host doing either by hand. Exported from
// the main entry (not only from `/live`) because marking a row read must not
// cost a polling deployment an import of `@stapel/realtime`.
export {
  mergeArrivedItem,
  markReadLocally,
  applyReadSignal,
  unreadCountOf,
} from "./model/feedCache.js";
export type { FeedCache, FeedReadSignal } from "./model/feedCache.js";

// how this tab learns that something arrived — a socket, or the documented
// poll — and the mode a skin must render. The socket ADAPTER lives in
// `@stapel/notifications-react/live`, so nothing here imports @stapel/realtime.
export {
  FeedDeliveryContext,
  FeedDeliveryProvider,
  useFeedDelivery,
  usePageVisible,
  feedPollInterval,
  FEED_POLL_INTERVAL_MS,
  FEED_POLL_MIN_INTERVAL_MS,
} from "./model/delivery.js";
export type {
  FeedDelivery,
  FeedDeliveryMode,
  FeedRefusalKind,
} from "./model/delivery.js";

// the inbox (0.32.0): reads, mark-read, preferences, and the cache transforms
// `/live` applies for `inbox.new` / `inbox.read`
export {
  useInfiniteInbox,
  useInboxUnreadCount,
  useNotificationPreferences,
  useMarkInboxRead,
  useUpdateNotificationPreferences,
  inboxAdmits,
  mergeArrivedInboxItem,
  stampInboxRead,
  applyInboxArrival,
  applyInboxReadSignal,
} from "./model/inbox.js";
export type { InboxCache, InboxReadSignal } from "./model/inbox.js";
// the push payload's `data` map, typed (docs/push.json contract v "1")
export { readPushData, NOTIFICATION_DIGEST_TYPE } from "./model/push.js";
export type { PushData } from "./model/push.js";

// this device's identity in a registry that never echoes tokens
export { canFingerprint, tokenFingerprint } from "./model/fingerprint.js";
// the device report: token, permission, zone, locale, app version — sent on
// every trigger, retried until acknowledged, skipped while fresh
export {
  createDeviceReporter,
  deviceReportBody,
  browserTimezone,
  usableTimezone,
  browserLocale,
  browserNotificationPermission,
  pushInstallationId,
  pushOptedOut,
  setPushOptedOut,
  DEVICE_REPORT_FRESH_MS,
  DEVICE_REPORT_RETRY_DELAYS_MS,
  DEVICE_REFUSED_FIELD_MS,
} from "./model/deviceReport.js";
export type {
  DeviceSnapshot,
  DeviceReportTrigger,
  DeviceReportOutcome,
  DeviceReporter,
  DeviceReporterOptions,
  ReportStorage,
} from "./model/deviceReport.js";
export { useDeviceReport, PUSH_SUBSCRIBED_EVENT } from "./model/useDeviceReport.js";
export type {
  UseDeviceReportOptions,
  DeviceReportHandle,
  DeviceUnregisterOutcome,
} from "./model/useDeviceReport.js";
// the quiet-hours window as a draft
export {
  isClockTime,
  crossesMidnight,
  quietHoursValid,
  sameQuietHours,
  quietHoursPatch,
} from "./model/quietHours.js";
// formatters the pair owns until core grows them (see REQUESTS)
export { formatFeedTime, formatDateTime } from "./model/format.js";

// ── headless (renderless components) ─────────────────────────────────────────
export { NotificationsProvider } from "./headless/NotificationsProvider.js";
export { NotificationFeed } from "./headless/NotificationFeed.js";
export type { NotificationFeedBag } from "./headless/NotificationFeed.js";
export { DeviceRegistration, useDeviceRegistration } from "./headless/DeviceRegistration.js";
export type {
  UseDeviceRegistrationOptions,
  DeviceRegistrationBag,
  DeviceRegistrationProps,
  PushState,
  PushBlockedReason,
} from "./headless/DeviceRegistration.js";
export { usePushPermission } from "./headless/usePushPermission.js";
export type {
  PushPermissionBag,
  PushPermissionStatus,
  UsePushPermissionOptions,
} from "./headless/usePushPermission.js";
export { useQuietHours } from "./headless/useQuietHours.js";
export type { QuietHoursBag, UseQuietHoursOptions } from "./headless/useQuietHours.js";

// ── i18n ─────────────────────────────────────────────────────────────────────
export {
  NOTIFICATIONS_I18N_KEYS,
  notificationsI18nBundleEn,
  registerNotificationsI18n,
} from "./i18n/keys.js";
export type { NotificationsI18nKey } from "./i18n/keys.js";

// ── errors map (code → status/params/remediation/en; generated) ──────────────
export {
  NOTIFICATIONS_ERRORS,
  NOTIFICATIONS_ERROR_CODES,
  notificationsErrorBundleEn,
  explainNotificationsError,
} from "./i18n/errorsMap.js";
export type {
  NotificationsErrorCode,
  NotificationsErrorSpec,
  Remediation,
} from "./i18n/errorsMap.js";
