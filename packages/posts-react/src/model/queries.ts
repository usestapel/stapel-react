import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type {
  InfiniteData,
  UseInfiniteQueryResult,
  UseQueryResult,
} from "@tanstack/react-query";
import { useActiveSessionReady } from "@stapel/core";
import type { StapelApiError } from "@stapel/core";
import type {
  AssigneeCandidates,
  AudiencePreview,
  Post,
  PostAssignment,
  PostHistoryAxis,
  PostKind,
  PostListParams,
  PostPage,
  PostStateChange,
} from "../api/types.js";
import { usePostsApi } from "./context.js";
import { normalizeListFilter, postsQueryKeys } from "./queryKeys.js";

/** One screenful of posts. */
export const POSTS_PAGE = 20;

function validId(postId: number | undefined): postId is number {
  return postId !== undefined && Number.isInteger(postId) && postId > 0;
}

/** `GET posts/kinds/` — the kinds the viewer may read, with their
 * categories, lifecycle and the viewer's `can_*` flags. Rarely changes. */
export function usePostKinds(
  options: { readonly enabled?: boolean } = {}
): UseQueryResult<readonly PostKind[], StapelApiError> {
  const api = usePostsApi();
  const ready = useActiveSessionReady();
  return useQuery({
    queryKey: postsQueryKeys.kinds,
    queryFn: ({ signal }) => api.kinds({ signal }),
    enabled: ready && options.enabled !== false,
    staleTime: 5 * 60_000,
  });
}

export interface UsePostsOptions extends Omit<PostListParams, "anchor" | "direction"> {
  readonly enabled?: boolean;
}

export type PostsQueryResult = UseInfiniteQueryResult<
  InfiniteData<PostPage, number | undefined>,
  StapelApiError
>;

/**
 * A filtered list as a load-more window. The server picks the paging mode by
 * ordering (`newest`: the anchor is an id; anything else: a position), and
 * both answer with `next_anchor` — so the hook follows `next_anchor` while
 * `has_next` says there is more, whatever the mode. Flatten with
 * {@link postsFromPages}.
 */
export function usePosts(options: UsePostsOptions = {}): PostsQueryResult {
  const api = usePostsApi();
  const ready = useActiveSessionReady();
  const { enabled, ...params } = options;
  const limit = params.limit ?? POSTS_PAGE;
  const filter = normalizeListFilter({ ...params, limit });
  return useInfiniteQuery({
    queryKey: postsQueryKeys.list(filter),
    queryFn: ({ pageParam, signal }) =>
      api.list(
        {
          ...params,
          limit,
          ...(pageParam !== undefined ? { anchor: pageParam, direction: "next" as const } : {}),
        },
        { signal }
      ),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last: PostPage) =>
      last.has_next && last.next_anchor !== null && last.next_anchor !== undefined
        ? Number(last.next_anchor)
        : undefined,
    enabled: ready && enabled !== false,
  });
}

/**
 * Flatten loaded pages, keeping the FIRST copy of each id: position paging
 * (every ordering but `newest`) can hand the same row twice when the ranking
 * moved between two loads. `undefined` means "not loaded", never `[]`.
 */
export function postsFromPages(
  data: InfiniteData<PostPage, number | undefined> | undefined
): readonly Post[] | undefined {
  if (data === undefined) return undefined;
  const seen = new Set<number>();
  const out: Post[] = [];
  for (const page of data.pages) {
    for (const post of page.items) {
      if (seen.has(post.id)) continue;
      seen.add(post.id);
      out.push(post);
    }
  }
  return out;
}

/** `GET posts/{id}/` — one post. A post the viewer may not see 404s like an absent one. */
export function usePost(
  postId: number | undefined
): UseQueryResult<Post, StapelApiError> {
  const api = usePostsApi();
  const ready = useActiveSessionReady();
  const valid = validId(postId);
  return useQuery({
    queryKey: postsQueryKeys.post(valid ? postId : 0),
    queryFn: ({ signal }) => api.post(postId as number, { signal }),
    enabled: ready && valid,
  });
}

/** `GET posts/{id}/history/` — both axes unless `axis` names one. Publication
 * moves reach only the author, publishers and moderators; others get `state` rows. */
export function usePostHistory(
  postId: number | undefined,
  axis?: PostHistoryAxis
): UseQueryResult<readonly PostStateChange[], StapelApiError> {
  const api = usePostsApi();
  const ready = useActiveSessionReady();
  const valid = validId(postId);
  return useQuery({
    queryKey: postsQueryKeys.history(valid ? postId : 0, axis ?? "all"),
    queryFn: ({ signal }) => api.history(postId as number, axis, { signal }),
    enabled: ready && valid,
  });
}

/** `GET posts/{id}/assignments/` — who handled the post, oldest first. */
export function usePostAssignments(
  postId: number | undefined
): UseQueryResult<readonly PostAssignment[], StapelApiError> {
  const api = usePostsApi();
  const ready = useActiveSessionReady();
  const valid = validId(postId);
  return useQuery({
    queryKey: postsQueryKeys.assignments(valid ? postId : 0),
    queryFn: ({ signal }) => api.assignments(postId as number, { signal }),
    enabled: ready && valid,
  });
}

/**
 * `GET posts/{id}/assignees/` — the people this viewer may assign the post
 * to (`items`, `has_more`). Enable it only for a post whose `assignable` is
 * true: anyone else is refused, and a deployment whose scope provider cannot
 * list members answers 503 `posts_assignees_unavailable` (see
 * `isAssigneesUnavailable`) — then fall back to a free-form picker.
 */
export function usePostAssignees(
  postId: number | undefined,
  options: { readonly limit?: number; readonly enabled?: boolean } = {}
): UseQueryResult<AssigneeCandidates, StapelApiError> {
  const api = usePostsApi();
  const ready = useActiveSessionReady();
  const valid = validId(postId);
  const limit = options.limit;
  return useQuery({
    queryKey: postsQueryKeys.assignees(valid ? postId : 0, limit ?? "default"),
    queryFn: ({ signal }) =>
      api.assignees(postId as number, limit !== undefined ? { limit } : undefined, { signal }),
    enabled: ready && valid && options.enabled !== false,
    staleTime: 60_000,
  });
}

/**
 * `GET posts/audience/` — how many people a draft of `kind` addressed to
 * `keys` reaches, and which keys the host does not know. Empty `keys` is the
 * whole scope. Disabled until `kind` is set.
 */
export function useAudiencePreview(
  kind: string | undefined,
  keys: readonly string[],
  options: { readonly enabled?: boolean } = {}
): UseQueryResult<AudiencePreview, StapelApiError> {
  const api = usePostsApi();
  const ready = useActiveSessionReady();
  const hasKind = kind !== undefined && kind !== "";
  return useQuery({
    queryKey: postsQueryKeys.audience(hasKind ? kind : "", keys),
    queryFn: ({ signal }) => api.audience(kind as string, keys, { signal }),
    enabled: ready && hasKind && options.enabled !== false,
  });
}
