import { StapelApiError } from "@stapel/core";

/** The backend codes the model layer branches on. */
export const POSTS_ERROR = {
  stateConflict: "error.409.posts_state_conflict",
  noteRequired: "error.400.posts_note_required",
  transitionNotAllowed: "error.409.posts_transition_not_allowed",
  statusMoveNotAllowed: "error.409.posts_status_move_not_allowed",
  notEditable: "error.409.posts_not_editable",
  notFound: "error.404.posts_post_not_found",
  notAssignable: "error.409.posts_not_assignable",
  assigneesUnavailable: "error.503.posts_assignees_unavailable",
  extraNotAllowed: "error.400.posts_extra_not_allowed",
  extraRequired: "error.400.posts_extra_required",
  extraTooLarge: "error.400.posts_extra_too_large",
} as const;

/**
 * A lifecycle move refused because the post's state changed since the
 * caller read it (409 `posts_state_conflict`, sent when the request carried
 * `from_state`). It IS a `StapelApiError` — `code`, `params` and `status` are
 * the server's — with the state the post is in now lifted out of `params`.
 * `useTransitionPost` has already refetched the post when this reaches you.
 */
export class PostStateConflictError extends StapelApiError {
  /** The state name the post is in now. */
  readonly currentState: string;

  constructor(source: StapelApiError) {
    super({
      code: source.code,
      message: source.message,
      params: { ...source.params },
      status: source.status,
      body: source.body,
      ...(source.language !== undefined ? { language: source.language } : {}),
    });
    this.name = "PostStateConflictError";
    const state = source.params["state"];
    this.currentState = typeof state === "string" ? state : "";
  }
}

export function isStateConflict(error: unknown): error is PostStateConflictError {
  return error instanceof PostStateConflictError;
}

/** Did the server refuse because this move needs a note? Each offered
 * transition carries its `note` policy (`transitionNeedsNote`), so a UI asks
 * up front; this catches a policy that changed after the post was read. */
export function isNoteRequired(error: unknown): boolean {
  return error instanceof StapelApiError && error.code === POSTS_ERROR.noteRequired;
}

/** Lift a 409 `posts_state_conflict` into {@link PostStateConflictError};
 * anything else passes through unchanged. */
export function toPostsError(error: unknown): unknown {
  if (
    error instanceof StapelApiError &&
    !(error instanceof PostStateConflictError) &&
    error.code === POSTS_ERROR.stateConflict
  ) {
    return new PostStateConflictError(error);
  }
  return error;
}

/** 503 `posts_assignees_unavailable`: this deployment cannot list assignee
 * candidates; assignment itself still works with a known user id. */
export function isAssigneesUnavailable(error: unknown): boolean {
  return error instanceof StapelApiError && error.code === POSTS_ERROR.assigneesUnavailable;
}
