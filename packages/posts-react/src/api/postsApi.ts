import type { StapelClient, StapelRequestOptions } from "@stapel/core";
import type {
  AssignBody,
  AssigneeCandidates,
  AudiencePreview,
  Post,
  PostAssignment,
  PostCreateBody,
  PostCreateResult,
  PostDiscussion,
  PostHistoryAxis,
  PostKind,
  PostListParams,
  PostPage,
  ReachBody,
  PostStateChange,
  PostUpdateBody,
  PublicationBody,
  TransitionBody,
} from "./types.js";

/**
 * Cookie-authenticated browser clients send `X-Requested-With` on every
 * mutation (the CSRF rule the sibling pairs follow). Header-token clients
 * ignore it.
 */
const CSRF_HEADERS: Record<string, string> = {
  "X-Requested-With": "XMLHttpRequest",
};

type Signal = { readonly signal?: AbortSignal };
type Query = NonNullable<StapelRequestOptions["query"]>;

function reading(
  options?: Signal
): Omit<StapelRequestOptions, "method" | "body"> {
  return options?.signal !== undefined ? { signal: options.signal } : {};
}

function mutating(): Omit<StapelRequestOptions, "method" | "body"> {
  return { headers: { ...CSRF_HEADERS } };
}

/** A comma list, or nothing for an absent/empty one ("no filter"). */
function csv(values: readonly string[] | undefined): string | undefined {
  if (values === undefined) return undefined;
  const parts = values.map((v) => v.trim()).filter((v) => v.length > 0);
  return parts.length > 0 ? parts.join(",") : undefined;
}

function flag(value: boolean | undefined): string | undefined {
  return value === undefined ? undefined : value ? "true" : "false";
}

/** The `GET posts/` query string, wire names, nothing undefined. */
export function postListQuery(params: PostListParams = {}): Query {
  const raw: Record<string, string | number | undefined> = {
    kind: csv(params.kind),
    status: csv(params.status),
    state: params.state !== undefined && params.state !== "" ? params.state : undefined,
    state__in: csv(params.stateIn),
    terminal: flag(params.terminal),
    finished: flag(params.finished),
    category: csv(params.category),
    mine: params.mine === true ? "true" : undefined,
    overdue: flag(params.overdue),
    assignee: params.assignee !== undefined && params.assignee !== "" ? params.assignee : undefined,
    expired: params.expired,
    q: params.q !== undefined && params.q.trim() !== "" ? params.q.trim() : undefined,
    ordering: params.ordering,
    anchor: params.anchor,
    direction: params.anchor !== undefined ? (params.direction ?? "next") : params.direction,
    limit: params.limit,
  };
  const query: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value !== undefined) query[key] = value;
  }
  return query;
}

/**
 * The pair's typed operation surface — one method per stapel-posts endpoint,
 * bound to the injected {@link StapelClient}. Paths are relative to the
 * runtime's `baseUrl` (`/posts/api/v1/`).
 */
export interface PostsApi {
  readonly client: StapelClient;
  /** `GET posts/kinds/` — the kinds the caller may read, each with its
   * categories, lifecycle states and the caller's `can_*` flags. */
  kinds(options?: Signal): Promise<readonly PostKind[]>;
  /** `GET posts/` — one page; see {@link PostListParams}. */
  list(params?: PostListParams, options?: Signal): Promise<PostPage>;
  /** `GET posts/{id}/` — a post the caller may not see 404s like an absent one. */
  post(postId: number, options?: Signal): Promise<Post>;
  /** `POST posts/` — 201 a new post, 200 the SAME post on a replayed
   * `client_key`; `replayed` in the body says which. */
  create(body: PostCreateBody): Promise<PostCreateResult>;
  /** `PATCH posts/{id}/`. */
  update(postId: number, body: PostUpdateBody): Promise<Post>;
  /** `DELETE posts/{id}/` — soft delete, 204. */
  remove(postId: number): Promise<void>;
  /** `POST posts/{id}/publication/` — a publication move (`statuses` lists the allowed ones). */
  movePublication(postId: number, body: PublicationBody): Promise<Post>;
  /** `POST posts/{id}/transition/` — a lifecycle move; `from_state` makes a
   * stale screen a 409 `posts_state_conflict` instead of a silent overwrite. */
  transition(postId: number, body: TransitionBody): Promise<Post>;
  /** `POST posts/{id}/assign/` — `assignee_id: ""` unassigns. */
  assign(postId: number, body: AssignBody): Promise<Post>;
  /** `POST posts/{id}/reach/` — change who reads a post of a read `post`
   * kind (needs the post's `reach_editable`); answers the post. */
  setReach(postId: number, body: ReachBody): Promise<Post>;
  /** `GET posts/{id}/assignees/` — who this viewer may assign the post to
   * (needs the post's `assignable`); `limit` default 50, max 200. */
  assignees(
    postId: number,
    params?: { readonly limit?: number },
    options?: Signal
  ): Promise<AssigneeCandidates>;
  /** `GET posts/{id}/assignments/` — append-only, oldest first. */
  assignments(postId: number, options?: Signal): Promise<readonly PostAssignment[]>;
  /** `GET posts/{id}/history/` — all axes (state, status, reach) unless `axis` names one. */
  history(
    postId: number,
    axis?: PostHistoryAxis,
    options?: Signal
  ): Promise<readonly PostStateChange[]>;
  /** `GET posts/audience/` — recipient count and unknown keys for a draft's audience. */
  audience(
    kind: string,
    keys: readonly string[],
    options?: Signal
  ): Promise<AudiencePreview>;
  /** `POST posts/{id}/discussion/` — the chat room for this post (ids only). */
  openDiscussion(postId: number): Promise<PostDiscussion>;
}

export function createPostsApi(client: StapelClient): PostsApi {
  return {
    client,
    kinds: (options) =>
      client.get<readonly PostKind[]>("posts/kinds/", reading(options)),
    list: (params, options) =>
      client.get<PostPage>("posts/", {
        ...reading(options),
        query: postListQuery(params),
      }),
    post: (postId, options) =>
      client.get<Post>(`posts/${postId}/`, reading(options)),
    create: (body) => client.post<PostCreateResult>("posts/", body, mutating()),
    update: (postId, body) =>
      client.patch<Post>(`posts/${postId}/`, body, mutating()),
    remove: async (postId) => {
      await client.delete<unknown>(`posts/${postId}/`, mutating());
    },
    movePublication: (postId, body) =>
      client.post<Post>(`posts/${postId}/publication/`, body, mutating()),
    transition: (postId, body) =>
      client.post<Post>(`posts/${postId}/transition/`, body, mutating()),
    assign: (postId, body) =>
      client.post<Post>(`posts/${postId}/assign/`, body, mutating()),
    setReach: (postId, body) =>
      client.post<Post>(`posts/${postId}/reach/`, body, mutating()),
    assignees: (postId, params, options) =>
      client.get<AssigneeCandidates>(`posts/${postId}/assignees/`, {
        ...reading(options),
        query: params?.limit !== undefined ? { limit: params.limit } : {},
      }),
    assignments: (postId, options) =>
      client.get<readonly PostAssignment[]>(
        `posts/${postId}/assignments/`,
        reading(options)
      ),
    history: (postId, axis, options) =>
      client.get<readonly PostStateChange[]>(`posts/${postId}/history/`, {
        ...reading(options),
        query: axis !== undefined ? { axis } : {},
      }),
    audience: (kind, keys, options) =>
      client.get<AudiencePreview>("posts/audience/", {
        ...reading(options),
        query: { kind, ...(csv(keys) !== undefined ? { keys: csv(keys) } : {}) },
      }),
    openDiscussion: (postId) =>
      client.post<PostDiscussion>(
        `posts/${postId}/discussion/`,
        undefined,
        mutating()
      ),
  };
}
