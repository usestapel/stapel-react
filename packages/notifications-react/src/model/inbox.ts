/**
 * The inbox (stapel-notifications 0.32.0): one row per request of an
 * inbox-enabled type, whatever push did — so the list a person reads does not
 * depend on whether their phone was reachable. Separate from the push feed
 * (`useInfiniteNotificationFeed`), which keeps meaning "what was pushed".
 *
 * Reads, the mark-read write, preferences, and the pure cache transforms the
 * write and the live signals (`inbox.new`, `inbox.read`) share. The transforms
 * live here, not in `/live`, so the headless entry never imports
 * `@stapel/realtime` to get them.
 *
 * Counts. Every page envelope and `GET inbox/unread-count/` carry the WHOLE
 * inbox's unread total (in the scope, when one is given) — never a
 * category's — and the signal's `unread_count` is the unscoped total. So the
 * unscoped badge is written straight from the server's number; a scoped or
 * per-category count is re-read rather than derived.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  InfiniteData,
  QueryClient,
  UseInfiniteQueryResult,
  UseMutationOptions,
  UseMutationResult,
  UseQueryResult,
} from "@tanstack/react-query";
import { useActiveSessionReady } from "@stapel/core";
import type { StapelApiError } from "@stapel/core";
import type {
  FeedReadResponse,
  InboxFilters,
  InboxItem,
  InboxPage,
  InboxReadTarget,
  InboxUnreadCount,
  NotificationPreferences,
  NotificationPreferencesPatch,
} from "../api/types.js";
import { isInboxItemUnread } from "../api/types.js";
import { useNotificationsApi } from "./context.js";
import { notificationsQueryKeys } from "./queryKeys.js";
import { feedPollInterval, useFeedDelivery, usePageVisible } from "./delivery.js";

export type InboxCache = InfiniteData<InboxPage, string | undefined>;

/** What an `inbox.read` frame carries (same shape as `notification.read`). */
export interface InboxReadSignal {
  readonly ids: readonly string[];
  readonly all: boolean;
  readonly unread_count: number;
}

const isUnread = isInboxItemUnread;

/** Whether a list with these filters would show `item`. */
export function inboxAdmits(filters: InboxFilters, item: InboxItem): boolean {
  if (filters.category !== undefined && filters.category !== item.category) return false;
  if (filters.scopeKey !== undefined && filters.scopeKey !== (item.scope_key ?? undefined)) return false;
  if (filters.unread === true && !isUnread(item)) return false;
  return true;
}

/**
 * An arrived item at the head of a list that admits it. A known id changes
 * nothing. The envelope's `unread_count` is the inbox's in the list's scope,
 * not narrowed by category or `unread`, so an unread arrival in the scope
 * bumps it even on a list that does not show the row.
 */
export function mergeArrivedInboxItem(
  cache: InboxCache | undefined,
  filters: InboxFilters,
  item: InboxItem
): InboxCache | undefined {
  if (cache === undefined || cache.pages.length === 0) return cache;
  if (cache.pages.some((page) => page.items.some((row) => row.id === item.id))) return cache;
  const inScope = filters.scopeKey === undefined || filters.scopeKey === (item.scope_key ?? undefined);
  const bump = isUnread(item) && inScope ? 1 : 0;
  const shown = inboxAdmits(filters, item);
  if (!shown && bump === 0) return cache;
  const pages = cache.pages.map((page) => ({ ...page, unread_count: page.unread_count + bump }));
  if (shown) {
    const head = pages[0] as InboxPage;
    pages[0] = { ...head, items: [item, ...head.items], count: head.count + 1 };
  }
  return { ...cache, pages };
}

/** Stamp the rows `matches` selects as read; the envelope count is left to
 * the caller, who knows whose number it is. */
export function stampInboxRead(
  cache: InboxCache | undefined,
  matches: (item: InboxItem) => boolean,
  readAt: string,
  unreadCount?: number
): InboxCache | undefined {
  if (cache === undefined || cache.pages.length === 0) return cache;
  return {
    ...cache,
    pages: cache.pages.map((page) => ({
      ...page,
      ...(unreadCount !== undefined ? { unread_count: unreadCount } : {}),
      items: page.items.map((item) =>
        matches(item) && isUnread(item) ? { ...item, read_at: readAt } : item
      ),
    })),
  };
}

function filtersOfKey(key: readonly unknown[]): InboxFilters {
  const raw = key[2];
  return typeof raw === "object" && raw !== null ? (raw as InboxFilters) : {};
}

/** Every cached inbox list, with the filters its key carries. */
function forEachInboxList(
  queryClient: QueryClient,
  update: (filters: InboxFilters, cache: InboxCache | undefined) => InboxCache | undefined
): void {
  for (const [key] of queryClient.getQueriesData<InboxCache>({
    queryKey: notificationsQueryKeys.inbox(),
  })) {
    const filters = filtersOfKey(key);
    queryClient.setQueryData<InboxCache>(key, (cache) => update(filters, cache));
  }
}

/** The unscoped badge is the server's number; scoped and per-category
 * counts are re-read. */
function settleCounts(queryClient: QueryClient, unscopedUnread: number): void {
  queryClient.setQueryData<InboxUnreadCount>(notificationsQueryKeys.inboxUnread(undefined), (prev) =>
    prev === undefined ? prev : { ...prev, unread_count: Math.max(0, unscopedUnread) }
  );
  void queryClient.invalidateQueries({ queryKey: notificationsQueryKeys.inboxUnreadAll() });
}

/** Apply an `inbox.new` frame. */
export function applyInboxArrival(queryClient: QueryClient, item: InboxItem): void {
  forEachInboxList(queryClient, (filters, cache) => mergeArrivedInboxItem(cache, filters, item));
  if (isUnread(item)) {
    queryClient.setQueryData<InboxUnreadCount>(notificationsQueryKeys.inboxUnread(undefined), (prev) =>
      prev === undefined
        ? prev
        : {
            ...prev,
            unread_count: prev.unread_count + 1,
            ...(prev.categories !== undefined
              ? { categories: { ...prev.categories, [item.category]: (prev.categories[item.category] ?? 0) + 1 } }
              : {}),
          }
    );
  }
}

/**
 * Apply an `inbox.read` frame. Named ids are stamped where they are cached.
 * `all` cannot be stamped: the write it reports may have been narrowed by a
 * category or scope the frame does not carry, so the lists are re-read.
 */
export function applyInboxReadSignal(queryClient: QueryClient, signal: InboxReadSignal, readAt: string): void {
  if (signal.all) {
    void queryClient.invalidateQueries({ queryKey: notificationsQueryKeys.inbox() });
  } else {
    const ids = new Set(signal.ids);
    forEachInboxList(queryClient, (filters, cache) =>
      stampInboxRead(cache, (item) => ids.has(item.id), readAt, filters.scopeKey === undefined ? signal.unread_count : undefined)
    );
  }
  settleCounts(queryClient, signal.unread_count);
}

// ── reads ────────────────────────────────────────────────────────────────────

/** The inbox as an infinite (load-more) list, newest first. `filters` are
 * part of the key; polled like the feed when no socket is live. */
export function useInfiniteInbox(
  filters: InboxFilters = {},
  limit?: number
): UseInfiniteQueryResult<InboxCache, StapelApiError> {
  const api = useNotificationsApi();
  const sessionReady = useActiveSessionReady();
  const { mode } = useFeedDelivery();
  const visible = usePageVisible();
  return useInfiniteQuery({
    queryKey: notificationsQueryKeys.inboxList(filters),
    queryFn: ({ pageParam }) =>
      api.inbox({
        ...filters,
        direction: "next",
        ...(limit !== undefined ? { limit } : {}),
        ...(pageParam !== undefined ? { anchor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.has_next && last.next_anchor !== null && last.next_anchor !== undefined
        ? last.next_anchor
        : undefined,
    enabled: sessionReady,
    refetchInterval: feedPollInterval(mode, visible),
    refetchOnWindowFocus: true,
  });
}

/** The badge: `GET inbox/unread-count/` (whole inbox, or one scope) with the
 * per-category breakdown. */
export function useInboxUnreadCount(
  scopeKey?: string
): UseQueryResult<InboxUnreadCount, StapelApiError> {
  const api = useNotificationsApi();
  const sessionReady = useActiveSessionReady();
  const { mode } = useFeedDelivery();
  const visible = usePageVisible();
  return useQuery({
    queryKey: notificationsQueryKeys.inboxUnread(scopeKey),
    queryFn: () => api.inboxUnreadCount(scopeKey),
    enabled: sessionReady,
    refetchInterval: feedPollInterval(mode, visible),
    refetchOnWindowFocus: true,
  });
}

/** Category × channel switches and quiet hours (`GET preferences/`). */
export function useNotificationPreferences(
  scopeKey?: string
): UseQueryResult<NotificationPreferences, StapelApiError> {
  const api = useNotificationsApi();
  const sessionReady = useActiveSessionReady();
  return useQuery({
    queryKey: notificationsQueryKeys.preferences(scopeKey),
    queryFn: () => api.preferences(scopeKey),
    enabled: sessionReady,
  });
}

// ── writes ───────────────────────────────────────────────────────────────────

/**
 * Mark inbox rows read — named ids, or everything (optionally narrowed by
 * category / scope). Server truth: the rows are stamped from the answer, and
 * the unscoped badge takes the answer's `unread_count`.
 */
export function useMarkInboxRead(): UseMutationResult<FeedReadResponse, StapelApiError, InboxReadTarget> {
  const api = useNotificationsApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<FeedReadResponse, StapelApiError, InboxReadTarget> = {
    mutationFn: (target) => api.markInboxRead(target),
    onSuccess: (result, target) => {
      const readAt = new Date().toISOString();
      const ids = new Set(target.ids ?? []);
      const matches =
        target.all === true
          ? (item: InboxItem) =>
              (target.category === undefined || item.category === target.category) &&
              (target.scopeKey === undefined || item.scope_key === target.scopeKey)
          : (item: InboxItem) => ids.has(item.id);
      forEachInboxList(queryClient, (filters, cache) =>
        stampInboxRead(cache, matches, readAt, filters.scopeKey === undefined ? result.unread_count : undefined)
      );
      settleCounts(queryClient, result.unread_count);
    },
  };
  return useMutation(options);
}

/**
 * Change switches or quiet hours (`PATCH preferences/`). The answer is the
 * whole new state and replaces the cache. A mandatory category refuses with
 * `error.400.notification_category_mandatory`.
 */
export function useUpdateNotificationPreferences(): UseMutationResult<
  NotificationPreferences,
  StapelApiError,
  NotificationPreferencesPatch
> {
  const api = useNotificationsApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<NotificationPreferences, StapelApiError, NotificationPreferencesPatch> = {
    mutationFn: (patch) => api.updatePreferences(patch),
    onSuccess: (next, patch) => {
      queryClient.setQueryData(notificationsQueryKeys.preferences(patch.scope_key ?? undefined), next);
      // The window is per user, not per scope: every cached scope shows it.
      if (patch.quiet_hours !== undefined) {
        queryClient.setQueriesData<NotificationPreferences>(
          { queryKey: notificationsQueryKeys.preferencesAll() },
          (cached) => (cached === undefined ? cached : { ...cached, quiet_hours: next.quiet_hours })
        );
      }
    },
  };
  return useMutation(options);
}
