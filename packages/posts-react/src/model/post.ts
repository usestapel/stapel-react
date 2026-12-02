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
 * Two things the wire does NOT carry (see MODULE.md "Backend gaps"): whether
 * a given transition requires a note, and whether a state is `stops_due`
 * (paused). Helpers that would need them say so instead of guessing.
 */
import type {
  Post,
  PostKind,
  PostOrdering,
  PostState,
  PostStatus,
} from "../api/types.js";
import { POSTS_I18N_KEYS } from "../i18n/keys.js";

/** The controls a viewer may use on a post, as the server granted them. */
export interface PostActions {
  readonly edit: boolean;
  readonly delete: boolean;
  readonly discuss: boolean;
  readonly assign: boolean;
  /** Lifecycle states this viewer may move the post to (server order). */
  readonly transitions: readonly PostState[];
  /** Publication statuses this viewer may move the post to, current excluded. */
  readonly publication: readonly PostStatus[];
}

export function postActions(post: Post): PostActions {
  return {
    edit: post.editable,
    delete: post.deletable,
    discuss: post.discussable,
    assign: post.assignable,
    transitions: availableTransitions(post),
    publication: availablePublicationMoves(post),
  };
}

/** The lifecycle states this viewer may move the post to; `[]` for a post
 * without a lifecycle or a viewer without a move. */
export function availableTransitions(post: Post): readonly PostState[] {
  const current = post.state?.name;
  return post.transitions.filter((s) => s.name !== current);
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

/**
 * "Needs attention" bucket of a post, mirroring the server's `attention`
 * ordering as far as the wire allows:
 *
 * - `closed`   — a terminal state;
 * - `overdue`  — the server's own `overdue` flag (it already excludes paused
 *                and terminal states);
 * - `waiting`  — in the lifecycle's initial state, or nobody assigned;
 * - `open`     — any other open post.
 *
 * `null` for a post whose kind has no lifecycle. The server's fourth bucket,
 * "paused" (a `stops_due` state), is NOT derivable: `State` does not carry
 * `stops_due`, so a paused post lands in `waiting` or `open` here. Order a
 * list with `ordering: "attention"` to get the server's exact ranking.
 */
export type AttentionBucket = "overdue" | "waiting" | "open" | "closed";

export function attentionBucket(
  post: Post,
  kind: PostKind | undefined
): AttentionBucket | null {
  if (post.state === null || post.state === undefined) return null;
  if (post.state.terminal) return "closed";
  if (post.overdue) return "overdue";
  const initial = kind?.lifecycle?.initial;
  if (post.assignee_id === "" || (initial !== undefined && post.state.name === initial)) {
    return "waiting";
  }
  return "open";
}

const ATTENTION_KEYS: Readonly<Record<AttentionBucket, string>> = {
  overdue: POSTS_I18N_KEYS.attentionOverdue,
  waiting: POSTS_I18N_KEYS.attentionWaiting,
  open: POSTS_I18N_KEYS.attentionOpen,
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

