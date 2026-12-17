/**
 * Wire types for the stapel-posts HTTP contract — derived from the generated
 * OpenAPI surface (`./generated/schema.js`, produced by `pnpm gen:api` from
 * stapel-posts' own `docs/schema.json`), never hand-maintained.
 */
import type { components, operations } from "./generated/schema.js";

/** The generated schema table — the one source of truth for wire shapes. */
export type Schemas = components["schemas"];

export type Post = Schemas["PostResponse"];
export type PostPage = Schemas["PostPage"];
export type PostKind = Schemas["KindResponse"];
export type PostLifecycle = Schemas["Lifecycle"];
/** A lifecycle state as the server renders it: `name`, `label` (from the
 * kind's lifecycle config) and `terminal`. */
export type PostState = Schemas["State"];
export type PostCategory = Schemas["Category"];
export type PostAuthorCard = Schemas["AuthorCard"];
export type PostImage = Schemas["ImageObject"];
/** Publication status: `draft | pending_moderation | published |
 * unpublished | blocked | deleted`. */
export type PostStatus = Schemas["ContentStatusEnum"];
/** Who reads a post: `scope` (every reader the audience admits) or `author`
 * (the author and the processing side). */
export type PostReach = Schemas["ReachEnum"];
/** A kind's read policy: `scope | author | post` (`post` = each post's own reach). */
export type PostReadPolicy = Schemas["ReadPolicyEnum"];
/** `axis=` of the history: `state`, `status` or `reach`. */
export type PostHistoryAxis = Schemas["HistoryAxisEnum"];
/** One append-only history row (`axis` = `state`, `status` or `reach`). */
export type PostStateChange = Schemas["StateChangeResponse"];
export type PostAssignment = Schemas["AssignmentResponse"];
export type AudiencePreview = Schemas["AudiencePreviewResponse"];
/** The chat room reference `discussion/` answers — ids only. */
export type PostDiscussion = Schemas["DiscussionResponse"];
/** A lifecycle move this viewer may take now: the target state plus the
 * `note` policy the move enforces for them (`optional | required`). */
export type PostTransition = Schemas["Transition"];
export type PostNotePolicy = Schemas["NotePolicyEnum"];
/** The server's "needs attention" bucket of a post (`null` without a
 * lifecycle): `overdue | waiting | open | paused | closed`. */
export type PostAttention = Schemas["AttentionBucketEnum"];
/** Why a post is in its publication status (author and publishers only):
 * `declined | returned | taken_down | withdrawn | blocked`. */
export type PostStatusReason = Schemas["StatusReasonEnum"];
/** A kind's policy for an optional create field (`title`, `extra`). */
export type PostPresencePolicy = Schemas["PresencePolicyEnum"];
/** `POST posts/` answer: the post plus `replayed` (true when the
 * `client_key` matched an earlier create and nothing new was made). */
export type PostCreateResult = Schemas["PostCreateResponse"];
/** Create-only fields: no update call carries them, so a replay cannot move
 * the post to a different `status` or `extra`. */
export type PostCreateOnlyField = "status" | "extra" | "reach";
/**
 * What `useCreatePost` resolves. `replayed` is the server's flag (the
 * `client_key` matched an earlier create). On a replay the post is already
 * converged to the submitted content; `unconverged` lists the create-only
 * fields that could not be (empty when nothing was lost).
 */
export type PostCreateOutcome = PostCreateResult & {
  readonly unconverged: readonly PostCreateOnlyField[];
};
/** `GET posts/{id}/assignees/` — who this viewer may assign the post to. */
export type AssigneeCandidates = Schemas["AssigneeCandidatesResponse"];

export type PostCreateRequest = Schemas["PostCreateRequest"];
export type PostUpdateRequest = Schemas["PatchedPostUpdateRequest"];
export type TransitionRequest = Schemas["TransitionRequest"];
export type PublicationRequest = Schemas["PublicationRequest"];
export type AssignRequest = Schemas["AssignRequest"];
export type ReachRequest = Schemas["ReachRequest"];

type ListQuery = NonNullable<operations["posts_list"]["parameters"]["query"]>;

/** `ordering=` of `GET posts/`. `newest` pages by id anchor, every other
 * ordering by position (the anchor is a row count). */
export type PostOrdering = NonNullable<ListQuery["ordering"]>;
/** `expired=`: `false` (default) hides expired posts, `true` is the archive. */
export type PostExpiredFilter = NonNullable<ListQuery["expired"]>;
export type PostPageDirection = NonNullable<ListQuery["direction"]>;

/**
 * What `GET posts/` takes. Lists go on the wire comma-joined (the backend
 * splits on `,`), booleans as `true`/`false`. Every filter is optional; the
 * backend default is the reader's feed (`status=published`, not expired).
 */
export interface PostListParams {
  readonly kind?: readonly string[];
  readonly status?: readonly PostStatus[];
  readonly state?: string;
  /** `state__in` on the wire. */
  readonly stateIn?: readonly string[];
  readonly terminal?: boolean;
  /** The work is over (a finished or terminal state) / not yet. */
  readonly finished?: boolean;
  readonly category?: readonly string[];
  readonly mine?: boolean;
  readonly overdue?: boolean;
  /** A user id, `"me"` or `"none"`. */
  readonly assignee?: string;
  readonly expired?: PostExpiredFilter;
  readonly q?: string;
  readonly ordering?: PostOrdering;
  readonly anchor?: number;
  readonly direction?: PostPageDirection;
  readonly limit?: number;
}

// ── Request-side corrections ────────────────────────────────────────────────
// openapi-typescript marks a property with a `default` as required, which is
// right for a response and wrong for a request body (the server fills it
// BECAUSE the client may omit it). The bodies the pair sends make exactly the
// defaulted properties optional.

type Optional<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

/** `PostCreateRequest` as sent. `client_key` is owned by `useCreatePost`. */
export type PostCreateBody = Optional<
  PostCreateRequest,
  | "title"
  | "body"
  | "cover"
  | "category"
  | "important"
  | "client_key"
  | "status"
  | "extra"
  | "reach"
>;
export type PostUpdateBody = PostUpdateRequest;
export type TransitionBody = Optional<TransitionRequest, "note" | "from_state">;
export type PublicationBody = Optional<PublicationRequest, "note">;
export type AssignBody = Optional<AssignRequest, "note">;
/** `POST posts/{id}/reach/` body; `reach` is `scope | author`. */
export type ReachBody = { readonly reach: PostReach };
