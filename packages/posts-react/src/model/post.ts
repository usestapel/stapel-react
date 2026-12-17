/**
 * Pure model helpers — what a UI needs to decide which controls to show,
 * read ONLY from what the server already said.
 *
 * Authorization is never re-derived here: stapel-posts renders, per viewer,
 * `editable`, `deletable`, `discussable`, `assignable`, `transitions` (the
 * lifecycle states THIS viewer may move the post to) and `statuses` (the
 * publication statuses they may move it to), and the kind carries the
 * viewer's `can_write` / `can_publish` / `can_assign`. A helper that looked
 * at role names or capability strings would be a second, drifting copy of
 * the backend's rules.
 *
 * Each offered transition carries the note policy it enforces for this
 * viewer, the post carries its `attention` bucket and, for its author and
 * publishers, `status_reason` / `status_note`.
 */
import type {
  Post,
  PostAttention,
  PostKind,
  PostOrdering,
  PostPresencePolicy,
  PostReach,
  PostState,
  PostStatus,
  PostStatusReason,
  PostTransition,
} from "../api/types.js";
import { POSTS_I18N_KEYS } from "../i18n/keys.js";

/** The controls a viewer may use on a post, as the server granted them. */
export interface PostActions {
  readonly edit: boolean;
  readonly delete: boolean;
  readonly discuss: boolean;
  readonly assign: boolean;
  /** May this viewer change who reads the post (`POST reach/`). */
  readonly setReach: boolean;
  /** Lifecycle moves this viewer may take (server order), each with its
   * `note` policy. */
  readonly transitions: readonly PostTransition[];
  /** Publication statuses this viewer may move the post to, current excluded. */
  readonly publication: readonly PostStatus[];
}

export function postActions(post: Post): PostActions {
  return {
    edit: post.editable,
    delete: post.deletable,
    discuss: post.discussable,
    assign: post.assignable,
    setReach: post.reach_editable === true,
    transitions: availableTransitions(post),
    publication: availablePublicationMoves(post),
  };
}

/** The lifecycle states this viewer may move the post to; `[]` for a post
 * without a lifecycle or a viewer without a move. */
export function availableTransitions(post: Post): readonly PostTransition[] {
  const current = post.state?.name;
  return post.transitions.filter((s) => s.name !== current);
}

/** Does moving the post to `toState` need a note from this viewer? `false`
 * for a move the viewer may not take at all (check `canTransition`). */
export function transitionNeedsNote(post: Post, toState: string): boolean {
  return availableTransitions(post).some((s) => s.name === toState && s.note === "required");
}

/** The publication statuses this viewer may move the post to. */
export function availablePublicationMoves(post: Post): readonly PostStatus[] {
  return post.statuses.filter((s) => s !== post.status);
}

/** May this viewer move the post to `toState`? */
export function canTransition(post: Post, toState: string): boolean {
  return availableTransitions(post).some((s) => s.name === toState);
}

export function isTerminal(post: Post): boolean {
  return post.state?.terminal === true;
}

/** The work is over: a terminal state, or a finished one that may still be
 * left (a reopen). Mirrors the list filter `finished=`. A server older than
 * stapel-posts 0.4.0 sends no `finished`; then only `terminal` counts. */
export function isFinished(post: Post): boolean {
  const state = post.state;
  if (state === null || state === undefined) return false;
  return state.finished ?? state.terminal;
}

/** Who reads the post as the server rendered it (`scope | author`). A server
 * older than 0.4.0 sends no `reach`; read as `scope`. */
export function postReach(post: Post): PostReach {
  return post.reach ?? "scope";
}

const REACH_KEYS: Readonly<Record<PostReach, string>> = {
  scope: POSTS_I18N_KEYS.reachScope,
  author: POSTS_I18N_KEYS.reachAuthor,
};

/** The i18n key of a reach value; an unknown one falls back to the scope label's sibling `reachUnknown`. */
export function postReachKey(reach: string): string {
  return (REACH_KEYS as Record<string, string>)[reach] ?? POSTS_I18N_KEYS.reachUnknown;
}

/**
 * "Needs attention" bucket of a post: `overdue | waiting | open | paused |
 * closed`, the same names and rank as the server's `ordering=attention`.
 */
export type AttentionBucket = PostAttention;

/**
 * The post's attention bucket as the server rendered it (`post.attention`);
 * `null` for a post whose kind has no lifecycle.
 *
 * A server older than stapel-posts 0.2.1 sends no `attention`; then the
 * bucket is derived from what that wire carries — terminal → `closed`,
 * the `overdue` flag, a `stops_due` state → `paused`, initial state or no
 * assignee → `waiting`, else `open`.
 */
export function attentionBucket(
  post: Post,
  kind?: PostKind | undefined
): AttentionBucket | null {
  if (post.attention !== undefined) return post.attention;
  const state = post.state;
  if (state === null || state === undefined) return null;
  if (state.terminal) return "closed";
  if (post.overdue) return "overdue";
  if (state.stops_due === true) return "paused";
  const initial = kind?.lifecycle?.initial;
  if (post.assignee_id === "" || (initial !== undefined && state.name === initial)) {
    return "waiting";
  }
  return "open";
}

const ATTENTION_KEYS: Readonly<Record<AttentionBucket, string>> = {
  overdue: POSTS_I18N_KEYS.attentionOverdue,
  waiting: POSTS_I18N_KEYS.attentionWaiting,
  open: POSTS_I18N_KEYS.attentionOpen,
  paused: POSTS_I18N_KEYS.attentionPaused,
  closed: POSTS_I18N_KEYS.attentionClosed,
};

export function attentionKey(bucket: AttentionBucket): string {
  return ATTENTION_KEYS[bucket];
}

const STATUS_KEYS: Readonly<Record<PostStatus, string>> = {
  draft: POSTS_I18N_KEYS.statusDraft,
  pending_moderation: POSTS_I18N_KEYS.statusPendingModeration,
  published: POSTS_I18N_KEYS.statusPublished,
  unpublished: POSTS_I18N_KEYS.statusUnpublished,
  blocked: POSTS_I18N_KEYS.statusBlocked,
  deleted: POSTS_I18N_KEYS.statusDeleted,
};

/** The i18n key for a publication status; an unknown one gets its own key
 * rather than the label of a status it resembles. */
export function postStatusKey(status: string): string {
  return (STATUS_KEYS as Record<string, string>)[status] ?? POSTS_I18N_KEYS.statusUnknown;
}

const STATUS_REASON_KEYS: Readonly<Record<PostStatusReason, string>> = {
  declined: POSTS_I18N_KEYS.reasonDeclined,
  returned: POSTS_I18N_KEYS.reasonReturned,
  taken_down: POSTS_I18N_KEYS.reasonTakenDown,
  withdrawn: POSTS_I18N_KEYS.reasonWithdrawn,
  blocked: POSTS_I18N_KEYS.reasonBlocked,
};

/**
 * Why the post is in its publication status, for its author and publishers:
 * the i18n key of `status_reason` and the mover's `status_note` (may be
 * blank). `null` when the server gave no reason (other viewers, or a status
 * nobody moved the post into).
 */
export function postStatusReason(
  post: Post
): { readonly reason: PostStatusReason; readonly key: string; readonly note: string } | null {
  const reason = post.status_reason;
  if (reason === null || reason === undefined) return null;
  return {
    reason,
    key: (STATUS_REASON_KEYS as Record<string, string>)[reason] ?? POSTS_I18N_KEYS.reasonUnknown,
    note: post.status_note ?? "",
  };
}

/**
 * A kind's policy for an optional create field: `title` (may the post have
 * one) or `extra` (the opaque object the host's create hook reads). A kind
 * from a server older than 0.2.1 has no `extra` policy, read as `none`.
 */
export function kindFieldPolicy(
  kind: PostKind | undefined,
  field: "title" | "extra"
): PostPresencePolicy {
  const value = kind?.[field] as string | undefined;
  return value === "required" || value === "optional" ? value : "none";
}

/**
 * The display label of a lifecycle state. Labels are configuration of the
 * kind's lifecycle and arrive rendered (`state.label`); the bare `name` is
 * the fallback for a lifecycle that configured none.
 */
export function postStateLabel(state: PostState | null | undefined): string | null {
  if (state === null || state === undefined) return null;
  return state.label !== "" ? state.label : state.name;
}

/** `kinds` by name. */
export function findKind(
  kinds: readonly PostKind[] | undefined,
  name: string
): PostKind | undefined {
  return kinds?.find((k) => k.name === name);
}

/** The kinds this viewer may write (the composer's kind picker). */
export function writableKinds(kinds: readonly PostKind[]): readonly PostKind[] {
  return kinds.filter((k) => k.can_write);
}

/** The lifecycle state `name` as the kind declares it (label, terminal). */
export function lifecycleState(
  kind: PostKind | undefined,
  name: string
): PostState | undefined {
  return kind?.lifecycle?.states.find((s) => s.name === name);
}

/**
 * How a list of this ordering pages. `newest` continues after an id; every
 * other ordering continues after a POSITION (a row count), so rows inserted
 * or re-ranked between two page loads can repeat or be skipped — flatten
 * with `postsFromPages`, which keeps the first copy of an id.
 */
export function listPaging(ordering: PostOrdering | undefined): "anchor" | "position" {
  return ordering === undefined || ordering === "newest" ? "anchor" : "position";
}

