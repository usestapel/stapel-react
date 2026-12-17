import { useCallback, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  InfiniteData,
  QueryClient,
  QueryKey,
  UseMutationResult,
} from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";
import type { PostsApi } from "../api/postsApi.js";
import type {
  Post,
  PostCreateBody,
  PostCreateOutcome,
  PostDiscussion,
  PostPage,
  PostReach,
  PostStatus,
  PostUpdateBody,
} from "../api/types.js";
import type { ClientKeyStorage } from "./clientKey.js";
import {
  defaultClientKeyStorage,
  ensureClientKey,
  forgetClientKey,
  memoryClientKeyStorage,
  newClientKey,
} from "./clientKey.js";
import { usePostsApi } from "./context.js";
import { PostStateConflictError, toPostsError } from "./errors.js";
import { postsQueryKeys } from "./queryKeys.js";
import { replayPatch, unconvergedFields } from "./replay.js";

type ListData = InfiniteData<PostPage, number | undefined>;

function mapPages(data: ListData, fn: (items: PostPage["items"]) => PostPage["items"]): ListData {
  return { ...data, pages: data.pages.map((page) => ({ ...page, items: fn(page.items) })) };
}

/**
 * A write answered with the post: it IS the new detail entry, and it
 * replaces the row in every loaded list. The lists are then invalidated —
 * a move can take the post out of a filter (`terminal=false`, `status=draft`)
 * or re-rank it (`ordering=attention`), which only the server can decide.
 */
function settlePost(queryClient: QueryClient, post: Post): void {
  queryClient.setQueryData(postsQueryKeys.post(post.id), post);
  queryClient.setQueriesData<ListData>({ queryKey: postsQueryKeys.lists }, (data) =>
    data === undefined
      ? data
      : mapPages(data, (items) => items.map((row) => (row.id === post.id ? post : row)))
  );
  void queryClient.invalidateQueries({ queryKey: postsQueryKeys.lists });
}

// ── create ───────────────────────────────────────────────────────────────────

/** In-flight creates per api and slot: a second submit of the same intent
 * while the first is on the wire shares its promise instead of sending again.
 * The slot is kind + client key + publication status, so a draft save and a
 * publish of one form are two requests. */
const inflight = new WeakMap<PostsApi, Map<string, Promise<PostCreateOutcome>>>();

/**
 * Create, and on a replay converge the post to what was submitted: the
 * server answers a replay with the FIRST post, so differing content is sent
 * with one update call. A failed update rejects; the stale post is never
 * returned as if it were the submission.
 */
async function createAndConverge(
  api: PostsApi,
  body: PostCreateBody & { readonly client_key: string }
): Promise<PostCreateOutcome> {
  const created = await api.create(body);
  if (!created.replayed) return { ...created, unconverged: [] };
  const unconverged = unconvergedFields(body, created);
  const patch = replayPatch(body, created);
  if (Object.keys(patch).length === 0) return { ...created, unconverged };
  const updated = await api.update(created.id, patch);
  return { ...updated, replayed: true, unconverged };
}

function createOnce(
  api: PostsApi,
  body: PostCreateBody & { readonly client_key: string }
): Promise<PostCreateOutcome> {
  let byKey = inflight.get(api);
  if (byKey === undefined) {
    byKey = new Map();
    inflight.set(api, byKey);
  }
  const slot = `${body.kind}\u0000${body.client_key}\u0000${body.status ?? "published"}`;
  const pending = byKey.get(slot);
  if (pending !== undefined) return pending;
  const request = createAndConverge(api, body).finally(() => {
    byKey.delete(slot);
  });
  byKey.set(slot, request);
  return request;
}

export interface UseCreatePostOptions {
  /**
   * A stable id of the draft being composed (a route param, a locally
   * generated id kept with the draft). With it, the draft's `client_key` is
   * PERSISTED (default: `localStorage`) and survives a reload, so an offline
   * queue or a retry after the tab died replays instead of duplicating.
   * Without it, the key lives as long as the component that holds the hook.
   */
  readonly draftId?: string;
  /** Where a `draftId`'s key is kept. Default: `localStorage`, else memory. */
  readonly storage?: ClientKeyStorage;
}

export type UseCreatePostResult = UseMutationResult<
  PostCreateOutcome,
  StapelApiError,
  PostCreateBody
> & {
  /** Start composing a NEW post: forget this draft's key and reset the
   * mutation. Until this is called, every submit replays the same post. */
  readonly startNewDraft: () => void;
};

/**
 * `POST posts/` with `client_key` idempotency. One draft = one key = one
 * post: the key is minted and persisted before the first request, sent on
 * every submit of the draft, and the server answers a replay with the post
 * it already made (200 instead of 201). A double click shares the in-flight
 * request; a retry after a network fault, a resubmit after a 400, or an
 * offline replay after a reload (with `draftId`) all send the same key.
 *
 * After a success the persisted key is dropped, but this hook instance keeps
 * it, so submitting the same composer again still returns the same post —
 * call `startNewDraft()` (or mount with a new `draftId`) to write another.
 *
 * A replay answers the FIRST post with `replayed: true` (HTTP 200). When the
 * submitted `title`, `body`, `important`, `expires_at`, `audience`, `images`,
 * `cover` or `category` differ from that post, the hook sends one update and
 * resolves with the updated post (still `replayed: true`); if the update
 * fails the mutation rejects. `status` and `extra` are create-only: a replay
 * that cannot apply them lists them in `unconverged`. A kind
 * whose `extra` policy is not `none` takes an opaque `extra` object for the
 * host's create hook; the host's refusal arrives as its own error key.
 */
export function useCreatePost(options: UseCreatePostOptions = {}): UseCreatePostResult {
  const api = usePostsApi();
  const queryClient = useQueryClient();
  const [ownDraftId] = useState(newClientKey);
  const [ownStorage] = useState(memoryClientKeyStorage);
  const draftId = options.draftId ?? ownDraftId;
  const storage =
    options.storage ?? (options.draftId !== undefined ? defaultClientKeyStorage() : ownStorage);
  const held = useRef<{ draftId: string; key: string } | null>(null);

  const keyFor = useCallback((): string => {
    if (held.current !== null && held.current.draftId === draftId) return held.current.key;
    const key = ensureClientKey(storage, draftId);
    held.current = { draftId, key };
    return key;
  }, [draftId, storage]);

  const mutation = useMutation<PostCreateOutcome, StapelApiError, PostCreateBody>({
    mutationFn: (body) => {
      const key = body.client_key !== undefined && body.client_key !== "" ? body.client_key : keyFor();
      return createOnce(api, { ...body, client_key: key });
    },
    onSuccess: (created) => {
      forgetClientKey(storage, draftId);
      const { replayed: _replayed, unconverged: _unconverged, ...post } = created;
      queryClient.setQueryData<Post>(postsQueryKeys.post(post.id), post);
      void queryClient.invalidateQueries({ queryKey: postsQueryKeys.lists });
    },
  });

  const { reset } = mutation;
  const startNewDraft = useCallback(() => {
    forgetClientKey(storage, draftId);
    held.current = null;
    reset();
  }, [draftId, storage, reset]);

  return { ...mutation, startNewDraft };
}

// ── edit / delete ────────────────────────────────────────────────────────────

export interface UpdatePostVariables {
  readonly postId: number;
  readonly patch: PostUpdateBody;
}

/** Fields whose wire shape is the same in the patch and the response, so
 * they can be shown before the server answers. */
const OPTIMISTIC_FIELDS = ["title", "body", "important", "expires_at"] as const;

/**
 * `PATCH posts/{id}/`. `title`, `body`, `important` and `expires_at` show at
 * once (rolled back on a refusal); the rest — category, images, cover,
 * audience — are rendered by the server and appear with its answer.
 */
export function useUpdatePost(): UseMutationResult<
  Post,
  StapelApiError,
  UpdatePostVariables,
  { readonly previous: Post | undefined }
> {
  const api = usePostsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars) => api.update(vars.postId, vars.patch),
    onMutate: async (vars) => {
      const key = postsQueryKeys.post(vars.postId);
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      const previous = queryClient.getQueryData<Post>(key);
      if (previous !== undefined) {
        const next: Record<string, unknown> = { ...previous };
        for (const field of OPTIMISTIC_FIELDS) {
          if (vars.patch[field] !== undefined) next[field] = vars.patch[field];
        }
        queryClient.setQueryData(key, next as Post);
      }
      return { previous };
    },
    onError: (_error, vars, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(postsQueryKeys.post(vars.postId), context.previous);
      }
    },
    onSuccess: (post) => settlePost(queryClient, post),
  });
}

/**
 * `DELETE posts/{id}/`. The row leaves every loaded list at once and comes
 * back if the server refuses.
 */
export function useDeletePost(): UseMutationResult<
  void,
  StapelApiError,
  number,
  { readonly lists: ReadonlyArray<readonly [QueryKey, ListData | undefined]> }
> {
  const api = usePostsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (postId) => api.remove(postId),
    onMutate: async (postId) => {
      await queryClient.cancelQueries({ queryKey: postsQueryKeys.lists });
      const lists = queryClient.getQueriesData<ListData>({ queryKey: postsQueryKeys.lists });
      queryClient.setQueriesData<ListData>({ queryKey: postsQueryKeys.lists }, (data) =>
        data === undefined ? data : mapPages(data, (items) => items.filter((row) => row.id !== postId))
      );
      return { lists };
    },
    onError: (_error, _postId, context) => {
      for (const [key, data] of context?.lists ?? []) queryClient.setQueryData(key, data);
    },
    onSuccess: (_void, postId) => {
      queryClient.removeQueries({ queryKey: postsQueryKeys.post(postId) });
      void queryClient.invalidateQueries({ queryKey: postsQueryKeys.lists });
    },
  });
}

// ── moves ────────────────────────────────────────────────────────────────────

export interface MovePublicationVariables {
  readonly postId: number;
  /** One of the post's `statuses`. */
  readonly toStatus: PostStatus;
  readonly note?: string;
}

/** `POST posts/{id}/publication/` — submit, approve, return, publish, unpublish. */
export function useMovePublication(): UseMutationResult<
  Post,
  StapelApiError,
  MovePublicationVariables
> {
  const api = usePostsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars) =>
      api.movePublication(vars.postId, {
        to_status: vars.toStatus,
        ...(vars.note !== undefined && vars.note !== "" ? { note: vars.note } : {}),
      }),
    onSuccess: (post) => {
      settlePost(queryClient, post);
      void queryClient.invalidateQueries({ queryKey: postsQueryKeys.histories(post.id) });
    },
  });
}

export interface TransitionPostVariables {
  readonly postId: number;
  /** One of the post's `transitions`. */
  readonly toState: string;
  readonly note?: string;
  /**
   * The state the caller saw. Default: the cached post's state, so a screen
   * that went stale gets a {@link PostStateConflictError} instead of
   * overwriting someone else's move. `null` sends none (last write wins).
   */
  readonly fromState?: string | null;
}

/**
 * `POST posts/{id}/transition/` — a lifecycle move. A 409
 * `posts_state_conflict` rejects with {@link PostStateConflictError}
 * (`currentState` lifted out of the envelope) after the post and the lists
 * are refetched, so the screen already shows what the post is now. A move
 * that needs a note and got none rejects with `posts_note_required`
 * (`isNoteRequired(error)`).
 */
export function useTransitionPost(): UseMutationResult<
  Post,
  StapelApiError,
  TransitionPostVariables
> {
  const api = usePostsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars) => {
      const seen =
        vars.fromState === undefined
          ? queryClient.getQueryData<Post>(postsQueryKeys.post(vars.postId))?.state?.name
          : vars.fromState;
      try {
        return await api.transition(vars.postId, {
          to_state: vars.toState,
          ...(vars.note !== undefined && vars.note !== "" ? { note: vars.note } : {}),
          ...(seen !== null && seen !== undefined && seen !== "" ? { from_state: seen } : {}),
        });
      } catch (error) {
        throw toPostsError(error);
      }
    },
    onError: (error, vars) => {
      if (error instanceof PostStateConflictError) {
        void queryClient.invalidateQueries({ queryKey: postsQueryKeys.post(vars.postId) });
        void queryClient.invalidateQueries({ queryKey: postsQueryKeys.lists });
      }
    },
    onSuccess: (post) => {
      settlePost(queryClient, post);
      void queryClient.invalidateQueries({ queryKey: postsQueryKeys.histories(post.id) });
    },
  });
}

export interface AssignPostVariables {
  readonly postId: number;
  /** A user id; `""` unassigns. */
  readonly assigneeId: string;
  readonly note?: string;
}

/** `POST posts/{id}/assign/` — needs the post's `assignable`; a post that is
 * not published answers 409 `posts_not_assignable`. Candidates come from
 * `usePostAssignees`. */
export function useAssignPost(): UseMutationResult<Post, StapelApiError, AssignPostVariables> {
  const api = usePostsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars) =>
      api.assign(vars.postId, {
        assignee_id: vars.assigneeId,
        ...(vars.note !== undefined && vars.note !== "" ? { note: vars.note } : {}),
      }),
    onSuccess: (post) => {
      settlePost(queryClient, post);
      void queryClient.invalidateQueries({ queryKey: postsQueryKeys.assignments(post.id) });
    },
  });
}

export interface SetPostReachVariables {
  readonly postId: number;
  /** `scope` or `author`. */
  readonly reach: PostReach;
}

/**
 * `POST posts/{id}/reach/` — change who reads the post (a kind with read
 * policy `post`; offer it only while `post.reach_editable`). The current
 * value is a no-op. A value outside `scope | author` answers 400
 * `posts_reach_invalid`, a kind without per-post reach 400
 * `posts_reach_not_allowed`. The answer replaces the post everywhere it is
 * cached and the post's history (`axis=reach`) is refetched; a card the
 * viewer can no longer read leaves the lists on the refetch.
 */
export function useSetPostReach(): UseMutationResult<Post, StapelApiError, SetPostReachVariables> {
  const api = usePostsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars) => api.setReach(vars.postId, { reach: vars.reach }),
    onSuccess: (post) => {
      settlePost(queryClient, post);
      void queryClient.invalidateQueries({ queryKey: postsQueryKeys.histories(post.id) });
    },
  });
}

/**
 * `POST posts/{id}/discussion/` — open (or find) the post's chat room. Answers
 * the room reference (`conversation_id`, `created`); render it with whatever
 * chat surface the host has. Nothing is cached: the backend stores no room
 * id on the post and asks the room Function every time.
 */
export function useOpenDiscussion(): UseMutationResult<PostDiscussion, StapelApiError, number> {
  const api = usePostsApi();
  return useMutation({
    mutationFn: (postId) => api.openDiscussion(postId),
  });
}
