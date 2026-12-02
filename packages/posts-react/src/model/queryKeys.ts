/**
 * Namespaced TanStack Query keys — everything under the `"posts"` root so a
 * host can invalidate the whole module (a scope switch) or one resource.
 * A post's history, assignments and assignee candidates hang under its own key, so invalidating
 * `post(id)` refreshes them too. Explicit tuple return types satisfy
 * `--isolatedDeclarations`.
 */
import type { PostHistoryAxis, PostListParams } from "../api/types.js";

const ROOT = "posts" as const;

/** A list filter with `anchor`/`direction` removed and arrays sorted, so two
 * spellings of the same filter share one cache entry. */
export type PostListFilter = Readonly<Record<string, string | number | boolean | readonly string[]>>;

export function normalizeListFilter(params: PostListParams = {}): PostListFilter {
  const out: Record<string, string | number | boolean | readonly string[]> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === "anchor" || key === "direction" || value === undefined) continue;
    if (Array.isArray(value)) {
      const items = (value as readonly string[]).filter((v) => v !== "");
      if (items.length > 0) out[key] = [...items].sort();
      continue;
    }
    if (typeof value === "string" && value.trim() === "") continue;
    out[key] = value as string | number | boolean;
  }
  return out;
}

export const postsQueryKeys: {
  readonly all: readonly ["posts"];
  readonly kinds: readonly ["posts", "kinds"];
  readonly lists: readonly ["posts", "list"];
  readonly list: (
    filter: PostListFilter
  ) => readonly ["posts", "list", PostListFilter];
  readonly post: (postId: number) => readonly ["posts", "post", number];
  readonly histories: (postId: number) => readonly ["posts", "post", number, "history"];
  readonly history: (
    postId: number,
    axis: PostHistoryAxis | "all"
  ) => readonly ["posts", "post", number, "history", PostHistoryAxis | "all"];
  readonly assignments: (
    postId: number
  ) => readonly ["posts", "post", number, "assignments"];
  readonly assignees: (
    postId: number,
    limit: number | "default"
  ) => readonly ["posts", "post", number, "assignees", number | "default"];
  readonly audience: (
    kind: string,
    keys: readonly string[]
  ) => readonly ["posts", "audience", string, readonly string[]];
} = {
  all: [ROOT],
  kinds: [ROOT, "kinds"],
  lists: [ROOT, "list"],
  list: (filter) => [ROOT, "list", filter],
  post: (postId) => [ROOT, "post", postId],
  histories: (postId) => [ROOT, "post", postId, "history"],
  history: (postId, axis) => [ROOT, "post", postId, "history", axis],
  assignments: (postId) => [ROOT, "post", postId, "assignments"],
  assignees: (postId, limit) => [ROOT, "post", postId, "assignees", limit],
  audience: (kind, keys) => [ROOT, "audience", kind, [...keys].sort()],
};
