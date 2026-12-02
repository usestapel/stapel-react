/**
 * The inbox (stapel-notifications 0.32.0) through the headless entry: the
 * wire bodies, the list/badge hooks against msw, the mark-read write, the
 * preferences round trip, the `inbox.new` / `inbox.read` cache transforms
 * `/live` applies, and the typed push `data`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import {
  NOTIFICATION_DIGEST_TYPE,
  NotificationsProvider,
  applyInboxArrival,
  applyInboxReadSignal,
  createNotificationsRuntime,
  inboxReadBody,
  mergeArrivedInboxItem,
  notificationsQueryKeys,
  readPushData,
  useInboxUnreadCount,
  useInfiniteInbox,
  useMarkInboxRead,
  useNotificationPreferences,
  useUpdateNotificationPreferences,
} from "../src/index.js";
import type { InboxCache, InboxItem, InboxPage, InboxUnreadCount, NotificationPreferences } from "../src/index.js";

const BASE = "https://notifications.stapel.test/notifications/api/v1";
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function item(id: string, extra: Partial<InboxItem> = {}): InboxItem {
  return {
    id,
    notification_type: "news.important",
    category: "announcements",
    priority: "important",
    title: `title ${id}`,
    body: "body",
    created_at: "2026-12-02T10:00:00Z",
    url: null,
    scope_key: null,
    object_type: null,
    object_id: null,
    data: {},
    read_at: null,
    ...extra,
  };
}

function page(items: InboxItem[], unread: number, next: string | null = null): InboxPage {
  return {
    items,
    next_anchor: next,
    prev_anchor: null,
    has_next: next !== null,
    has_prev: false,
    count: items.length,
    unread_count: unread,
  };
}

function cacheOf(...pages: InboxPage[]): InboxCache {
  return { pages, pageParams: pages.map((_, i) => (i === 0 ? undefined : `a${i}`)) };
}

const PREFS: NotificationPreferences = {
  categories: [
    {
      category: "announcements",
      title_key: "settings.notifications.announcements",
      mandatory: false,
      channels: [{ channel: "push", enabled: true, default: true }],
      description_key: null,
    },
  ],
  quiet_hours: { enabled: false, start: "22:00", end: "08:00", timezone: null },
  scope_key: null,
};

function harness(): { queryClient: QueryClient; wrapper: (p: { children: ReactNode }) => ReactElement } {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const runtime = createNotificationsRuntime({ baseUrl: BASE });
  return {
    queryClient,
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <NotificationsProvider runtime={runtime}>{children}</NotificationsProvider>
      </QueryClientProvider>
    ),
  };
}

describe("wire bodies", () => {
  it("sends exactly one target, with the narrowing only on `all`", () => {
    expect(inboxReadBody({ ids: ["a", "b"] })).toEqual({ ids: ["a", "b"] });
    expect(inboxReadBody({ all: true })).toEqual({ all: true });
    expect(inboxReadBody({ all: true, category: "appeals", scopeKey: "ws:1" })).toEqual({
      all: true,
      category: "appeals",
      scope_key: "ws:1",
    });
  });
});

describe("reads", () => {
  it("useInfiniteInbox sends the filters and pages on next_anchor", async () => {
    const seen: string[] = [];
    server.use(
      http.get(`${BASE}/inbox/`, ({ request }) => {
        const q = new URL(request.url).searchParams;
        seen.push(q.toString());
        return HttpResponse.json(
          q.get("anchor") === "n1" ? page([item("b")], 2) : page([item("a")], 2, "n1")
        );
      })
    );
    const { wrapper } = harness();
    const { result } = renderHook(
      () => {
        const inbox = useInfiniteInbox({ category: "announcements", scopeKey: "ws:1", unread: true });
        // Read during render: a tracked-props observer re-renders only for
        // fields the component touched.
        return { ...inbox, ids: inbox.data?.pages.flatMap((p) => p.items.map((i) => i.id)) };
      },
      { wrapper }
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await act(async () => {
      await result.current.fetchNextPage();
    });
    await waitFor(() =>
      expect(result.current.ids).toEqual(["a", "b"])
    );
    expect(seen[0]).toContain("category=announcements");
    expect(seen[0]).toContain("scope_key=ws%3A1");
    expect(seen[0]).toContain("unread=true");
    expect(seen[1]).toContain("anchor=n1");
  });

  it("useInboxUnreadCount reads the badge with its per-category breakdown", async () => {
    server.use(
      http.get(`${BASE}/inbox/unread-count/`, () =>
        HttpResponse.json({ unread_count: 3, categories: { announcements: 2, "": 1 } })
      )
    );
    const { wrapper } = harness();
    const { result } = renderHook(() => useInboxUnreadCount(), { wrapper });
    await waitFor(() => expect(result.current.data?.unread_count).toBe(3));
    expect(result.current.data?.categories?.["announcements"]).toBe(2);
  });
});

describe("writes", () => {
  it("useMarkInboxRead stamps the rows and writes the server's badge", async () => {
    let body: unknown;
    server.use(
      http.get(`${BASE}/inbox/`, () => HttpResponse.json(page([item("a"), item("b")], 2))),
      http.get(`${BASE}/inbox/unread-count/`, () => HttpResponse.json({ unread_count: 1 })),
      http.post(`${BASE}/inbox/read/`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ marked: 1, unread_count: 1 });
      })
    );
    const { wrapper, queryClient } = harness();
    const { result } = renderHook(
      () => ({ list: useInfiniteInbox(), mark: useMarkInboxRead() }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    await act(async () => {
      await result.current.mark.mutateAsync({ ids: ["a"] });
    });
    expect(body).toEqual({ ids: ["a"] });
    const cache = queryClient.getQueryData<InboxCache>(notificationsQueryKeys.inboxList({}));
    expect(cache?.pages[0]?.items.map((i) => i.read_at !== null)).toEqual([true, false]);
    expect(cache?.pages[0]?.unread_count).toBe(1);
  });

  it("useUpdateNotificationPreferences PATCHes and replaces the cached state", async () => {
    let patch: unknown;
    const next: NotificationPreferences = { ...PREFS, quiet_hours: { ...PREFS.quiet_hours, enabled: true } };
    server.use(
      http.get(`${BASE}/preferences/`, () => HttpResponse.json(PREFS)),
      http.patch(`${BASE}/preferences/`, async ({ request }) => {
        patch = await request.json();
        return HttpResponse.json(next);
      })
    );
    const { wrapper } = harness();
    const { result } = renderHook(
      () => ({ prefs: useNotificationPreferences(), update: useUpdateNotificationPreferences() }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.prefs.isSuccess).toBe(true));
    await act(async () => {
      await result.current.update.mutateAsync({ quiet_hours: next.quiet_hours });
    });
    expect(patch).toEqual({ quiet_hours: next.quiet_hours });
    await waitFor(() => expect(result.current.prefs.data?.quiet_hours.enabled).toBe(true));
  });

  it("surfaces a mandatory category's refusal by its code", async () => {
    server.use(
      http.patch(`${BASE}/preferences/`, () =>
        HttpResponse.json(
          { localizable_error: "error.400.notification_category_mandatory", message: "mandatory" },
          { status: 400 }
        )
      )
    );
    const { wrapper } = harness();
    const { result } = renderHook(() => useUpdateNotificationPreferences(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ switches: [{ category: "security", channel: "push", enabled: false }] })
        .catch(() => undefined);
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.code).toBe("error.400.notification_category_mandatory");
  });
});

describe("inbox.new — the arrival transform", () => {
  it("prepends where admitted, and bumps every in-scope count even where the row is filtered out", () => {
    const unfiltered = mergeArrivedInboxItem(cacheOf(page([item("a")], 1)), {}, item("n"));
    expect(unfiltered?.pages[0]?.items.map((i) => i.id)).toEqual(["n", "a"]);
    expect(unfiltered?.pages[0]?.unread_count).toBe(2);

    const otherCategory = mergeArrivedInboxItem(cacheOf(page([item("a")], 1)), { category: "appeals" }, item("n"));
    expect(otherCategory?.pages[0]?.items.map((i) => i.id)).toEqual(["a"]);
    expect(otherCategory?.pages[0]?.unread_count).toBe(2);

    const otherScope = cacheOf(page([item("a")], 1));
    expect(mergeArrivedInboxItem(otherScope, { scopeKey: "ws:2" }, item("n", { scope_key: "ws:1" }))).toBe(otherScope);
  });

  it("a redelivery of a known id changes nothing", () => {
    const cache = cacheOf(page([item("a")], 1));
    expect(mergeArrivedInboxItem(cache, {}, item("a"))).toBe(cache);
  });

  it("applyInboxArrival raises the unscoped badge and its category", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(notificationsQueryKeys.inboxList({}), cacheOf(page([], 0)));
    queryClient.setQueryData<InboxUnreadCount>(notificationsQueryKeys.inboxUnread(undefined), {
      unread_count: 0,
      categories: {},
    });
    applyInboxArrival(queryClient, item("n"));
    expect(queryClient.getQueryData<InboxUnreadCount>(notificationsQueryKeys.inboxUnread(undefined))).toEqual({
      unread_count: 1,
      categories: { announcements: 1 },
    });
    expect(queryClient.getQueryData<InboxCache>(notificationsQueryKeys.inboxList({}))?.pages[0]?.items).toHaveLength(1);
  });
});

describe("inbox.read — the read transform", () => {
  it("named ids are stamped and the unscoped count is the frame's", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(notificationsQueryKeys.inboxList({}), cacheOf(page([item("a"), item("b")], 2)));
    applyInboxReadSignal(queryClient, { ids: ["b"], all: false, unread_count: 1 }, "2026-12-02T11:00:00Z");
    const cache = queryClient.getQueryData<InboxCache>(notificationsQueryKeys.inboxList({}));
    expect(cache?.pages[0]?.items.map((i) => i.read_at)).toEqual([null, "2026-12-02T11:00:00Z"]);
    expect(cache?.pages[0]?.unread_count).toBe(1);
  });

  it("`all` is not guessed: the lists are re-read", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(notificationsQueryKeys.inboxList({}), cacheOf(page([item("a")], 1)));
    applyInboxReadSignal(queryClient, { ids: [], all: true, unread_count: 0 }, "2026-12-02T11:00:00Z");
    expect(queryClient.getQueryState(notificationsQueryKeys.inboxList({}))?.isInvalidated).toBe(true);
    expect(
      queryClient.getQueryData<InboxCache>(notificationsQueryKeys.inboxList({}))?.pages[0]?.items[0]?.read_at
    ).toBeNull();
  });
});

describe("readPushData — docs/push.json v1", () => {
  const base = { v: "1", notification_id: "f-1", notification_type: "news.important", group: "system", badge: "4" };

  it("types an inbox push", () => {
    expect(
      readPushData({ ...base, inbox_id: "i-1", category: "announcements", priority: "critical", url: "/news/1" })
    ).toEqual({
      notificationId: "f-1",
      notificationType: "news.important",
      group: "system",
      badge: 4,
      digest: false,
      url: "/news/1",
      inboxId: "i-1",
      category: "announcements",
      priority: "critical",
    });
  });

  it("names the quiet-hours digest and falls back to a legacy link", () => {
    const data = readPushData({ ...base, notification_type: NOTIFICATION_DIGEST_TYPE, chat_url: "/chat/1" });
    expect(data?.digest).toBe(true);
    expect(data?.url).toBe("/chat/1");
  });

  it("refuses another contract version or a non-decimal badge, and drops an unknown priority", () => {
    expect(readPushData({ ...base, v: "2" })).toBeUndefined();
    expect(readPushData({ ...base, badge: "-1" })).toBeUndefined();
    expect(readPushData({ ...base, priority: "urgent" })?.priority).toBeUndefined();
  });
});
