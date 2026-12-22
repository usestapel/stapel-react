import type { InboxFilters, NotificationFeedParams } from "../api/types.js";

/**
 * Namespaced TanStack Query keys (frontend-standard §2 — namespaced keys).
 * Everything under the `"notifications"` root so a host can invalidate the whole
 * module or match a single resource. Persist scope is per-user via core's query
 * runtime (`setPersistUser`). Explicit tuple return types satisfy
 * `--isolatedDeclarations`. One entry per read-operation.
 */
const ROOT = "notifications" as const;

export const notificationsQueryKeys: {
  readonly all: readonly ["notifications"];
  feed(): readonly ["notifications", "feed"];
  feedPage(
    params: NotificationFeedParams
  ): readonly ["notifications", "feed", NotificationFeedParams];
  devices(): readonly ["notifications", "devices"];
  inbox(): readonly ["notifications", "inbox"];
  inboxList(filters: InboxFilters): readonly ["notifications", "inbox", InboxFilters];
  inboxUnreadAll(): readonly ["notifications", "inbox-unread"];
  inboxUnread(
    scopeKey: string | undefined
  ): readonly ["notifications", "inbox-unread", string | null];
  preferencesAll(): readonly ["notifications", "preferences"];
  preferences(
    scopeKey: string | undefined
  ): readonly ["notifications", "preferences", string | null];
} = {
  all: [ROOT],
  // The infinite-scroll feed shares one root key across pages (its pages live
  // under a single cache entry); a single page is keyed by its params.
  feed: () => [ROOT, "feed"],
  feedPage: (params) => [ROOT, "feed", params],
  // GET /devices/ — the registry read the push toggle derives its state from.
  // Both device mutations invalidate exactly this key, so the switch and the
  // server can never disagree about what is registered.
  devices: () => [ROOT, "devices"],
  // The inbox: every filtered list under one prefix, so a signal or a write
  // can walk them all. The badge lives under its own prefix — it is not a
  // list, and `inbox()` matching it would feed it to the list transforms.
  inbox: () => [ROOT, "inbox"],
  inboxList: (filters) => [ROOT, "inbox", filters],
  inboxUnreadAll: () => [ROOT, "inbox-unread"],
  inboxUnread: (scopeKey) => [ROOT, "inbox-unread", scopeKey ?? null],
  // Every scope's preferences, for a write that moves all of them (the
  // quiet-hours window is per user, not per scope).
  preferencesAll: () => [ROOT, "preferences"],
  preferences: (scopeKey) => [ROOT, "preferences", scopeKey ?? null],
};
