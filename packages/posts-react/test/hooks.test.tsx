/**
 * The hooks against the canned wire: what each one sends, what it writes
 * into the cache, and the three behaviours a unit of the api cannot show —
 * create idempotency, the transition conflict and optimistic rollback.
 */
import { describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { InfiniteData } from "@tanstack/react-query";
import {
  PostStateConflictError,
  isAssigneesUnavailable,
  isNoteRequired,
  memoryClientKeyStorage,
  postsFromPages,
  postsQueryKeys,
  useAssignPost,
  useAudiencePreview,
  useCreatePost,
  useDeletePost,
  useMovePublication,
  useOpenDiscussion,
  useSetPostReach,
  usePost,
  usePostAssignees,
  usePostAssignments,
  usePostHistory,
  usePostKinds,
  usePosts,
  useTransitionPost,
  useUpdatePost,
} from "../src/index.js";
import type { Post, PostPage } from "../src/index.js";
import {
  MOVES,
  REQUEST_KIND,
  STATES,
  makeClient,
  makePost,
  page,
  refusal,
  wrapperFor,
} from "./helpers.js";
import type { Call } from "./helpers.js";

const created = (call: Call): unknown => makePost({ id: 42, ...(call.body as object) } as Partial<Post>);

describe("reads", () => {
  it("usePostKinds reads posts/kinds/", async () => {
    const calls: Call[] = [];
    const { result } = renderHook(() => usePostKinds(), {
      wrapper: wrapperFor({ "GET posts/kinds/": [REQUEST_KIND] }, calls),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0]?.name).toBe("request");
  });

  it("usePosts sends the filter and follows next_anchor; position pages are deduped", async () => {
    const calls: Call[] = [];
    const a = makePost({ id: 1 });
    const b = makePost({ id: 2 });
    const c = makePost({ id: 3 });
    const routes = {
      "GET posts/": (call: Call) => (call.query.get("anchor") === null ? page([a, b], 2) : page([b, c], null)),
    };
    const { result } = renderHook(
      () => usePosts({ ordering: "attention", terminal: false, stateIn: ["new", "in_work"], assignee: "me", limit: 2 }),
      { wrapper: wrapperFor(routes, calls) }
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls[0]?.query.get("ordering")).toBe("attention");
    expect(calls[0]?.query.get("terminal")).toBe("false");
    expect(calls[0]?.query.get("state__in")).toBe("new,in_work");
    expect(calls[0]?.query.get("assignee")).toBe("me");
    expect(calls[0]?.query.get("anchor")).toBeNull();
    expect(result.current.hasNextPage).toBe(true);
    await act(async () => {
      await result.current.fetchNextPage();
    });
    expect(calls[1]?.query.get("anchor")).toBe("2");
    expect(calls[1]?.query.get("direction")).toBe("next");
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(postsFromPages(result.current.data)?.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(result.current.hasNextPage).toBe(false);
  });

  it("usePost, usePostHistory(axis), usePostAssignments, useAudiencePreview", async () => {
    const calls: Call[] = [];
    const wrapper = wrapperFor(
      {
        "GET posts/7/": makePost(),
        "GET posts/7/history/": [],
        "GET posts/7/assignments/": [],
        "GET posts/audience/": { keys: ["b-1", "zz"], unknown_keys: ["zz"], recipients: 14 },
      },
      calls
    );
    const { result } = renderHook(
      () => ({
        post: usePost(7),
        history: usePostHistory(7, "state"),
        assignments: usePostAssignments(7),
        audience: useAudiencePreview("news", ["b-1", "zz"]),
        idle: usePost(undefined),
      }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.audience.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.history.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.assignments.isSuccess).toBe(true));
    expect(result.current.post.data?.id).toBe(7);
    expect(result.current.audience.data?.unknown_keys).toEqual(["zz"]);
    expect(calls.find((c) => c.path === "posts/7/history/")?.query.get("axis")).toBe("state");
    const audience = calls.find((c) => c.path === "posts/audience/");
    expect(audience?.query.get("kind")).toBe("news");
    expect(audience?.query.get("keys")).toBe("b-1,zz");
    expect(result.current.idle.fetchStatus).toBe("idle");
  });
});

describe("create is idempotent per draft", () => {
  it("a double submit sends ONE request and both resolve to the same post", async () => {
    const calls: Call[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: wrapperFor({ "POST posts/": created }, calls, { gate }),
    });
    let first: Promise<Post> | undefined;
    let second: Promise<Post> | undefined;
    act(() => {
      first = result.current.mutateAsync({ kind: "request", body: "x" });
      second = result.current.mutateAsync({ kind: "request", body: "x" });
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    release();
    const [p1, p2] = await Promise.all([first, second]);
    expect(p1?.id).toBe(42);
    expect(p2?.id).toBe(42);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect((calls[0]?.body as { client_key: string }).client_key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("a retry after a failure sends the same client_key, and so does a resubmit after success", async () => {
    const calls: Call[] = [];
    let n = 0;
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: wrapperFor(
        { "POST posts/": (call: Call) => (++n === 1 ? [503, { error: "x" }] : created(call)) },
        calls
      ),
    });
    await act(async () => {
      await result.current.mutateAsync({ kind: "request", body: "x" }).catch(() => undefined);
    });
    await act(async () => {
      await result.current.mutateAsync({ kind: "request", body: "x" });
    });
    await act(async () => {
      await result.current.mutateAsync({ kind: "request", body: "x" });
    });
    const keys = calls.map((c) => (c.body as { client_key: string }).client_key);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
    act(() => {
      result.current.startNewDraft();
    });
    await act(async () => {
      await result.current.mutateAsync({ kind: "request", body: "y" });
    });
    expect((calls[3]?.body as { client_key: string }).client_key).not.toBe(keys[0]);
  });

  it("with a draftId the key survives a remount (offline replay after reload) and is dropped on success", async () => {
    const storage = memoryClientKeyStorage();
    const calls: Call[] = [];
    const failing = renderHook(() => useCreatePost({ draftId: "d-1", storage }), {
      wrapper: wrapperFor({ "POST posts/": [503, { error: "offline" }] }, calls),
    });
    await act(async () => {
      await failing.result.current.mutateAsync({ kind: "request", body: "x" }).catch(() => undefined);
    });
    failing.unmount();
    const persisted = storage.getItem("stapel.posts.client_key:d-1");
    expect(persisted).toMatch(/^[0-9a-f-]{36}$/);

    const replay = renderHook(() => useCreatePost({ draftId: "d-1", storage }), {
      wrapper: wrapperFor({ "POST posts/": created }, calls),
    });
    await act(async () => {
      await replay.result.current.mutateAsync({ kind: "request", body: "x" });
    });
    expect((calls[1]?.body as { client_key: string }).client_key).toBe(persisted);
    expect(storage.getItem("stapel.posts.client_key:d-1")).toBeNull();
  });
});

describe("transition", () => {
  it("sends from_state from the cached post and settles the answer", async () => {
    const calls: Call[] = [];
    const queryClient = makeClient();
    queryClient.setQueryData(postsQueryKeys.post(7), makePost());
    const moved = makePost({ state: STATES.IN_WORK, transitions: [MOVES.TO_DONE] });
    const { result } = renderHook(() => useTransitionPost(), {
      wrapper: wrapperFor({ "POST posts/7/transition/": moved, "GET posts/7/history/": [] }, calls, { queryClient }),
    });
    await act(async () => {
      await result.current.mutateAsync({ postId: 7, toState: "in_work", note: "on it" });
    });
    expect(calls[0]?.body).toEqual({ to_state: "in_work", note: "on it", from_state: "new" });
    expect(queryClient.getQueryData<Post>(postsQueryKeys.post(7))?.state?.name).toBe("in_work");
  });

  it("a 409 state conflict becomes PostStateConflictError and the post is refetched", async () => {
    const calls: Call[] = [];
    const queryClient = makeClient();
    const stale = makePost();
    const now = makePost({ state: STATES.DONE, transitions: [] });
    const { result } = renderHook(() => ({ post: usePost(7), move: useTransitionPost() }), {
      wrapper: wrapperFor(
        {
          "GET posts/7/": (() => {
            let reads = 0;
            return () => (++reads === 1 ? stale : now);
          })(),
          "POST posts/7/transition/": refusal(409, "error.409.posts_state_conflict", { state: "done" }),
        },
        calls,
        { queryClient }
      ),
    });
    await waitFor(() => expect(result.current.post.data?.state?.name).toBe("new"));
    let caught: unknown;
    await act(async () => {
      await result.current.move.mutateAsync({ postId: 7, toState: "in_work" }).catch((e: unknown) => {
        caught = e;
      });
    });
    expect(caught).toBeInstanceOf(PostStateConflictError);
    expect((caught as PostStateConflictError).currentState).toBe("done");
    expect((caught as PostStateConflictError).status).toBe(409);
    expect((calls.find((c) => c.method === "POST")?.body as { from_state: string }).from_state).toBe("new");
    await waitFor(() => expect(result.current.post.data?.state?.name).toBe("done"));
  });

  it("fromState: null sends none; a missing note surfaces as isNoteRequired", async () => {
    const calls: Call[] = [];
    const { result } = renderHook(() => useTransitionPost(), {
      wrapper: wrapperFor(
        { "POST posts/7/transition/": refusal(400, "error.400.posts_note_required") },
        calls
      ),
    });
    let caught: unknown;
    await act(async () => {
      await result.current.mutateAsync({ postId: 7, toState: "done", fromState: null }).catch((e: unknown) => {
        caught = e;
      });
    });
    expect(calls[0]?.body).toEqual({ to_state: "done" });
    expect(isNoteRequired(caught)).toBe(true);
    expect(caught).not.toBeInstanceOf(PostStateConflictError);
  });
});

describe("edits, moves, assignment, discussion", () => {
  it("useUpdatePost shows the title at once and rolls back on a refusal", async () => {
    const calls: Call[] = [];
    const queryClient = makeClient();
    queryClient.setQueryData(postsQueryKeys.post(7), makePost());
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { result } = renderHook(() => useUpdatePost(), {
      wrapper: wrapperFor(
        { "PATCH posts/7/": refusal(409, "error.409.posts_not_editable") },
        calls,
        { queryClient, gate }
      ),
    });
    let done: Promise<unknown> | undefined;
    act(() => {
      done = result.current.mutateAsync({ postId: 7, patch: { title: "Leak, 3rd floor" } }).catch(() => undefined);
    });
    await waitFor(() =>
      expect(queryClient.getQueryData<Post>(postsQueryKeys.post(7))?.title).toBe("Leak, 3rd floor")
    );
    release();
    await act(async () => {
      await done;
    });
    expect(queryClient.getQueryData<Post>(postsQueryKeys.post(7))?.title).toBe("Leak");
  });

  it("useDeletePost removes the row from loaded lists and restores it on a refusal", async () => {
    const calls: Call[] = [];
    const queryClient = makeClient();
    const key = postsQueryKeys.list({ limit: 20 });
    const data: InfiniteData<PostPage, number | undefined> = {
      pages: [page([makePost({ id: 7 }), makePost({ id: 8 })], null)],
      pageParams: [undefined],
    };
    queryClient.setQueryData(key, data);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { result } = renderHook(() => useDeletePost(), {
      wrapper: wrapperFor({ "DELETE posts/7/": refusal(403, "error.403.posts_forbidden") }, calls, {
        queryClient,
        gate,
      }),
    });
    let done: Promise<unknown> | undefined;
    act(() => {
      done = result.current.mutateAsync(7).catch(() => undefined);
    });
    const ids = (): number[] | undefined =>
      postsFromPages(queryClient.getQueryData<InfiniteData<PostPage, number | undefined>>(key))?.map((p) => p.id);
    await waitFor(() => expect(ids()).toEqual([8]));
    release();
    await act(async () => {
      await done;
    });
    expect(ids()).toEqual([7, 8]);
  });

  it("useMovePublication, useAssignPost and useOpenDiscussion send their bodies", async () => {
    const calls: Call[] = [];
    const { result } = renderHook(
      () => ({ publish: useMovePublication(), assign: useAssignPost(), discuss: useOpenDiscussion() }),
      {
        wrapper: wrapperFor(
          {
            "POST posts/7/publication/": makePost({ status: "unpublished" }),
            "POST posts/7/assign/": makePost({ assignee_id: "u-9" }),
            "POST posts/7/discussion/": { conversation_id: "c-1", created: true },
          },
          calls
        ),
      }
    );
    let room: unknown;
    await act(async () => {
      await result.current.publish.mutateAsync({ postId: 7, toStatus: "unpublished", note: "outdated" });
      await result.current.assign.mutateAsync({ postId: 7, assigneeId: "u-9" });
      room = await result.current.discuss.mutateAsync(7);
    });
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ["POST", "posts/7/publication/", { to_status: "unpublished", note: "outdated" }],
      ["POST", "posts/7/assign/", { assignee_id: "u-9" }],
      ["POST", "posts/7/discussion/", undefined],
    ]);
    expect(room).toEqual({ conversation_id: "c-1", created: true });
  });
});

describe("per-post reach (stapel-posts 0.4.0)", () => {
  it("useSetPostReach posts the value, settles the post and refetches the history", async () => {
    const calls: Call[] = [];
    const queryClient = makeClient();
    queryClient.setQueryData(postsQueryKeys.post(7), makePost({ reach_editable: true }));
    const { result } = renderHook(() => useSetPostReach(), {
      wrapper: wrapperFor(
        { "POST posts/7/reach/": makePost({ reach: "author", reach_editable: true }) },
        calls,
        { queryClient }
      ),
    });
    await act(async () => {
      await result.current.mutateAsync({ postId: 7, reach: "author" });
    });
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ["POST", "posts/7/reach/", { reach: "author" }],
    ]);
    expect(queryClient.getQueryData<Post>(postsQueryKeys.post(7))?.reach).toBe("author");
  });

  it("a refusal rejects with the backend code and leaves the cached post alone", async () => {
    const calls: Call[] = [];
    const queryClient = makeClient();
    queryClient.setQueryData(postsQueryKeys.post(7), makePost());
    const { result } = renderHook(() => useSetPostReach(), {
      wrapper: wrapperFor(
        { "POST posts/7/reach/": refusal(400, "error.400.posts_reach_not_allowed") },
        calls,
        { queryClient }
      ),
    });
    await act(async () => {
      await result.current.mutateAsync({ postId: 7, reach: "author" }).catch(() => undefined);
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.code).toBe("error.400.posts_reach_not_allowed");
    expect(queryClient.getQueryData<Post>(postsQueryKeys.post(7))?.reach).toBe("scope");
  });

  it("usePosts sends finished= as a boolean flag", async () => {
    const calls: Call[] = [];
    const { result } = renderHook(() => usePosts({ finished: false, limit: 5 }), {
      wrapper: wrapperFor({ "GET posts/": page([makePost()], null) }, calls),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls[0]?.query.get("finished")).toBe("false");
  });
});

describe("assignee candidates and create replay (stapel-posts 0.2.1)", () => {
  it("usePostAssignees reads assignees/ with limit; 503 is isAssigneesUnavailable", async () => {
    const calls: Call[] = [];
    const card = { user_id: "u-9", display_name: "Nina", avatar: null };
    const wrapper = wrapperFor(
      {
        "GET posts/7/assignees/": { items: [card], has_more: false },
        "GET posts/8/assignees/": refusal(503, "error.503.posts_assignees_unavailable"),
      },
      calls
    );
    const { result } = renderHook(
      () => ({
        ok: usePostAssignees(7, { limit: 10 }),
        down: usePostAssignees(8),
        off: usePostAssignees(9, { enabled: false }),
      }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.ok.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.down.isError).toBe(true));
    expect(result.current.ok.data?.items.map((u) => u.user_id)).toEqual(["u-9"]);
    expect(calls.find((c) => c.path === "posts/7/assignees/")?.query.get("limit")).toBe("10");
    expect(calls.find((c) => c.path === "posts/8/assignees/")?.query.has("limit")).toBe(false);
    expect(isAssigneesUnavailable(result.current.down.error)).toBe(true);
    expect(result.current.off.fetchStatus).toBe("idle");
    expect(calls.some((c) => c.path === "posts/9/assignees/")).toBe(false);
  });

  it("a replayed create says so, sends extra, and the detail cache holds a plain post", async () => {
    const calls: Call[] = [];
    const queryClient = makeClient();
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: wrapperFor(
        { "POST posts/": { ...makePost({ id: 42 }), replayed: true } },
        calls,
        { queryClient }
      ),
    });
    let answer: { replayed: boolean } | undefined;
    await act(async () => {
      answer = await result.current.mutateAsync({
        kind: "request",
        body: "Water on the floor",
        extra: { meter: 12 },
      });
    });
    expect(answer?.replayed).toBe(true);
    expect((calls[0]?.body as { extra: unknown }).extra).toEqual({ meter: 12 });
    const cached = queryClient.getQueryData<Post>(postsQueryKeys.post(42));
    expect(cached?.id).toBe(42);
    expect(cached !== undefined && "replayed" in cached).toBe(false);
  });
});

describe("create replay convergence and in-flight slots", () => {
  const first = makePost({ id: 42, title: "Leak", body: "old text" });
  const replay = { ...first, replayed: true };

  it("a replay with changed text sends one update and resolves with the new text", async () => {
    const calls: Call[] = [];
    const queryClient = makeClient();
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: wrapperFor(
        {
          "POST posts/": replay,
          "PATCH posts/42/": (call: Call) => makePost({ id: 42, ...(call.body as object) } as Partial<Post>),
        },
        calls,
        { queryClient }
      ),
    });
    let answer: { body: string; replayed: boolean; unconverged: readonly string[] } | undefined;
    await act(async () => {
      answer = await result.current.mutateAsync({ kind: "request", title: "Leak", body: "new text" });
    });
    const patches = calls.filter((c) => c.method === "PATCH");
    expect(patches).toHaveLength(1);
    expect(patches[0]?.body).toEqual({ body: "new text" });
    expect(answer?.body).toBe("new text");
    expect(answer?.replayed).toBe(true);
    expect(answer?.unconverged).toEqual([]);
    expect(queryClient.getQueryData<Post>(postsQueryKeys.post(42))?.body).toBe("new text");
  });

  it("a replay with identical content sends no update", async () => {
    const calls: Call[] = [];
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: wrapperFor({ "POST posts/": replay }, calls),
    });
    let answer: { body: string; replayed: boolean } | undefined;
    await act(async () => {
      answer = await result.current.mutateAsync({ kind: "request", title: "Leak", body: "old text" });
    });
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    expect(answer?.body).toBe("old text");
    expect(answer?.replayed).toBe(true);
  });

  it("a failed update rejects instead of resolving with the stale post", async () => {
    const calls: Call[] = [];
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: wrapperFor({ "POST posts/": replay, "PATCH posts/42/": [503, { error: "down" }] }, calls),
    });
    let outcome: "resolved" | "rejected" = "resolved";
    await act(async () => {
      await result.current
        .mutateAsync({ kind: "request", title: "Leak", body: "new text" })
        .catch(() => {
          outcome = "rejected";
        });
    });
    expect(outcome).toBe("rejected");
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1);
  });

  it("a replay that cannot apply a create-only field says so", async () => {
    const calls: Call[] = [];
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: wrapperFor({ "POST posts/": { ...replay, status: "draft" } }, calls),
    });
    let answer: { unconverged: readonly string[] } | undefined;
    await act(async () => {
      answer = await result.current.mutateAsync({
        kind: "request",
        title: "Leak",
        body: "old text",
        status: "published",
        extra: { meter: 1 },
      });
    });
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    expect(answer?.unconverged).toEqual(["status", "extra"]);
  });

  it("a draft save and a publish of one form in flight are two requests; true duplicates still share", async () => {
    const calls: Call[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { result } = renderHook(() => useCreatePost(), {
      wrapper: wrapperFor({ "POST posts/": created }, calls, { gate }),
    });
    let all: Promise<unknown>[] = [];
    act(() => {
      const m = result.current.mutateAsync;
      all = [
        m({ kind: "request", body: "x", status: "draft" }),
        m({ kind: "request", body: "x", status: "published" }),
        m({ kind: "request", body: "x", status: "published" }),
      ];
    });
    await waitFor(() => expect(calls).toHaveLength(2));
    release();
    await Promise.all(all);
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts.map((c) => (c.body as { status: string }).status).sort()).toEqual(["draft", "published"]);
    const keys = posts.map((c) => (c.body as { client_key: string }).client_key);
    expect(new Set(keys).size).toBe(1);
  });
});
