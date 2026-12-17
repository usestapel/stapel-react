import type {
  Post,
  PostCreateBody,
  PostCreateOnlyField,
  PostCreateResult,
  PostUpdateBody,
} from "../api/types.js";

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const left = [...a].sort();
  const right = [...b].sort();
  return left.length === right.length && left.every((value, i) => value === right[i]);
}

function sameInstant(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  const left = Date.parse(a);
  const right = Date.parse(b);
  return Number.isNaN(left) || Number.isNaN(right) ? a === b : left === right;
}

/**
 * The fields create and update share on the wire (`PostCreateRequest` and
 * `PatchedPostUpdateRequest`), taken from what was submitted and compared
 * with the post the server answered. A field that was not submitted is not
 * compared. `images`, `cover` and `category` are sent as ids and answered as
 * objects, so they are compared by `ref` / `name`; an id the server renders
 * differently shows up as a difference and costs one idempotent update.
 */
export function replayPatch(body: PostCreateBody, post: Post): PostUpdateBody {
  const patch: { -readonly [K in keyof PostUpdateBody]: PostUpdateBody[K] } = {};
  if (body.title !== undefined && body.title !== post.title) patch.title = body.title;
  if (body.body !== undefined && body.body !== post.body) patch.body = body.body;
  if (body.important !== undefined && body.important !== post.important) {
    patch.important = body.important;
  }
  if (body.expires_at !== undefined && !sameInstant(body.expires_at, post.expires_at)) {
    patch.expires_at = body.expires_at;
  }
  if (body.audience !== undefined && !sameSet(body.audience, post.audience)) {
    patch.audience = [...body.audience];
  }
  if (
    body.images !== undefined &&
    body.images.join("\u0000") !== post.images.map((image) => image.ref).join("\u0000")
  ) {
    patch.images = [...body.images];
  }
  if (body.cover !== undefined && body.cover !== (post.cover?.ref ?? "")) {
    patch.cover = body.cover;
  }
  if (body.category !== undefined && body.category !== (post.category?.name ?? "")) {
    patch.category = body.category;
  }
  return patch;
}

/**
 * Create-only fields a replay cannot change: `status` (a publication move
 * has its own call) or `reach` (likewise) when it differs from the returned
 * post's, and `extra`
 * (opaque, never stored by posts, so never comparable) whenever one was sent.
 */
export function unconvergedFields(
  body: PostCreateBody,
  replay: PostCreateResult
): readonly PostCreateOnlyField[] {
  const fields: PostCreateOnlyField[] = [];
  if (body.status !== undefined && body.status !== replay.status) fields.push("status");
  if (body.extra !== undefined && body.extra !== null) fields.push("extra");
  // reach moves through its own call (POST reach/), never through update.
  if (body.reach !== undefined && body.reach !== "" && body.reach !== replay.reach) {
    fields.push("reach");
  }
  return fields;
}
