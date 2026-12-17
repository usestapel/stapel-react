/**
 * `@stapel/posts-react` — the headless React pair for stapel-posts. Business
 * and state only: no components, no component library, no visual opinion.
 * Built on `@stapel/core`'s StapelClient (token refresh, verification-403,
 * i18n, query layer).
 *
 * Short posts and tracked requests: kinds discovery, filtered lists with
 * anchor or position paging, idempotent create, edit and delete, publication
 * moves, lifecycle transitions with `from_state` conflict detection and
 * per-move note policy, assignment with assignee candidates, the server's
 * attention bucket and status reason, history, audience preview and the
 * discussion room reference.
 * Layers: api → model → flows → i18n. Generated surfaces (schema types, flow
 * registry, error map, manifest, llms.txt) come from the monorepo `gen:*`
 * drivers and stand under drift gates.
 */

// ── api ──────────────────────────────────────────────────────────────────────
export { createPostsApi, postListQuery } from "./api/postsApi.js";
export type { PostsApi } from "./api/postsApi.js";
export type {
  Schemas,
  Post,
  PostPage,
  PostKind,
  PostLifecycle,
  PostState,
  PostCategory,
  PostAuthorCard,
  PostImage,
  PostStatus,
  PostHistoryAxis,
  PostReach,
  PostReadPolicy,
  PostStateChange,
  PostAssignment,
  AudiencePreview,
  PostDiscussion,
  PostTransition,
  PostNotePolicy,
  PostAttention,
  PostStatusReason,
  PostPresencePolicy,
  PostCreateResult,
  PostCreateOutcome,
  PostCreateOnlyField,
  AssigneeCandidates,
  PostCreateRequest,
  PostUpdateRequest,
  TransitionRequest,
  PublicationRequest,
  AssignRequest,
  ReachRequest,
  PostOrdering,
  PostExpiredFilter,
  PostPageDirection,
  PostListParams,
  PostCreateBody,
  PostUpdateBody,
  TransitionBody,
  PublicationBody,
  AssignBody,
  ReachBody,
} from "./api/types.js";

// ── flows ────────────────────────────────────────────────────────────────────
export { createFlowMachine, useFlow, isErrorCode } from "@stapel/core";
export type {
  FlowMachine,
  FlowMachineOptions,
  FlowStateBase,
  FlowError,
} from "@stapel/core";
export { toFlowError } from "./flows/errors.js";
export { POSTS_FLOWS, flowEndpoints } from "./flows/registry.js";
export type {
  PostsFlowId,
  PostsFlowSpec,
  FlowEndpoint,
} from "./flows/registry.js";

// ── model (runtime wiring, provider, query keys, hooks, helpers) ─────────────
export { createPostsRuntime } from "./model/runtime.js";
export type {
  PostsRuntime,
  CreatePostsRuntimeOptions,
} from "./model/runtime.js";
export {
  PostsProvider,
  PostsRuntimeContext,
  usePostsRuntime,
  usePostsApi,
  usePostsAnalytics,
} from "./model/context.js";
export { postsQueryKeys, normalizeListFilter } from "./model/queryKeys.js";
export type { PostListFilter } from "./model/queryKeys.js";
export {
  usePostKinds,
  usePosts,
  usePost,
  usePostHistory,
  usePostAssignments,
  usePostAssignees,
  useAudiencePreview,
  postsFromPages,
  POSTS_PAGE,
} from "./model/queries.js";
export type { UsePostsOptions, PostsQueryResult } from "./model/queries.js";
export {
  useCreatePost,
  useUpdatePost,
  useDeletePost,
  useMovePublication,
  useTransitionPost,
  useAssignPost,
  useSetPostReach,
  useOpenDiscussion,
} from "./model/mutations.js";
export type {
  UseCreatePostOptions,
  UseCreatePostResult,
  UpdatePostVariables,
  MovePublicationVariables,
  TransitionPostVariables,
  AssignPostVariables,
  SetPostReachVariables,
} from "./model/mutations.js";
export {
  newClientKey,
  ensureClientKey,
  forgetClientKey,
  clearClientKeys,
  memoryClientKeyStorage,
  defaultClientKeyStorage,
  CLIENT_KEY_PREFIX,
} from "./model/clientKey.js";
export type { ClientKeyStorage } from "./model/clientKey.js";
export {
  PostStateConflictError,
  isStateConflict,
  isNoteRequired,
  isAssigneesUnavailable,
  toPostsError,
  POSTS_ERROR,
} from "./model/errors.js";
export {
  postActions,
  availableTransitions,
  availablePublicationMoves,
  canTransition,
  transitionNeedsNote,
  isTerminal,
  isFinished,
  postReach,
  postReachKey,
  attentionBucket,
  attentionKey,
  postStatusKey,
  postStatusReason,
  kindFieldPolicy,
  postStateLabel,
  findKind,
  writableKinds,
  lifecycleState,
  listPaging,
} from "./model/post.js";
export type { PostActions, AttentionBucket } from "./model/post.js";

// ── i18n ─────────────────────────────────────────────────────────────────────
export {
  POSTS_I18N_KEYS,
  postsI18nBundleEn,
  registerPostsI18n,
} from "./i18n/keys.js";
export type { PostsI18nKey } from "./i18n/keys.js";

// ── errors map (code → status/params/remediation/en; generated) ──────────────
export {
  POSTS_ERRORS,
  POSTS_ERROR_CODES,
  postsErrorBundleEn,
  explainPostsError,
} from "./i18n/errorsMap.js";
export type {
  PostsErrorCode,
  PostsErrorSpec,
  Remediation,
} from "./i18n/errorsMap.js";
