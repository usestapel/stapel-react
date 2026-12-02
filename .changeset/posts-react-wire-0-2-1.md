---
"@stapel/posts-react": minor
---

Follow stapel-posts 0.2.1 (contract pin moved, schema/errors/flows regenerated). Transitions carry their note policy (`transitionNeedsNote`), `attentionBucket` returns the server's `attention` (new `paused` bucket, with a derived fallback for an older wire), `postStatusReason` reads `status_reason` / `status_note`, `kindFieldPolicy` reads a kind's `title` / `extra` policy. New `usePostAssignees` and `api.assignees` for `GET posts/<id>/assignees/` (503 → `isAssigneesUnavailable`); `useCreatePost` resolves `PostCreateResult` with `replayed` and accepts `extra`. New backend error keys (`posts_extra_*`, `posts_not_assignable`, `posts_assignees_unavailable`) ship in en/ru/es. `AttentionBucket` gained `paused` and `PostActions.transitions` is `PostTransition[]`.
