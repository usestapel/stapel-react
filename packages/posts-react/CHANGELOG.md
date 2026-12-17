# @stapel/posts-react

## 0.3.0

### Minor Changes

- e83b1ff: Follow stapel-posts 0.4.0 (pin moves from 0.2.2).

  - Per-post reach: `Post` carries `reach` (`scope | author`) and `reach_editable`; the kind carries `read`, `reach_default` and `author_changes_reach`. New `useSetPostReach` hook and `api.setReach` for `POST posts/<id>/reach/`; `postActions(post).setReach`, `postReach`, `postReachKey` and the `posts.reach.*` keys (en, ru, es) for UI. `useCreatePost` may send `reach`, and on a replayed create a differing `reach` is listed in `unconverged` (change it with `useSetPostReach`).
  - `finished` state flag and the `finished=` list filter (`usePosts({ finished })`), plus `isFinished(post)`.
  - History accepts the new `reach` axis.
  - New error keys: `error.400.posts_reach_invalid`, `error.400.posts_reach_not_allowed`, `error.409.posts_client_key_reused` (generated en/ru/es texts).

  Behaviour changes consumers now see from the backend: a card read without a viewer hides author-only and addressed posts, and event payloads carry `reach`.

## 0.2.2

### Patch Changes

- 3c31a32: `useCreatePost` no longer hands back a stale post on a replay. When the server answers a repeated `client_key` with the first post (`replayed: true`) and the submitted content differs (`title`, `body`, `important`, `expires_at`, `audience`, `images`, `cover`, `category`), the hook sends one update and resolves with the updated post; a failed update rejects. Identical content makes no extra call. The result gains `unconverged` (the create-only fields `status` / `extra` a replay cannot apply); `replayed` stays visible. In-flight sharing is now per kind + `client_key` + `status`, so saving a draft and publishing the same form while a request is on the wire are two requests.

## 0.2.1

### Patch Changes

- 056edc6: Regenerated against stapel-chat 0.15.1, stapel-posts 0.2.2 and the stapel-core 0.100.0 catalog: the error bundles gain `error.403.delegation_scope` in en/ru/es. chat-react's test suite now proves a mid-socket 4401 renews the token, reconnects and resumes from the last seq seen.

## 0.2.0

### Minor Changes

- 68f7f09: Follow stapel-posts 0.2.1 (contract pin moved, schema/errors/flows regenerated). Transitions carry their note policy (`transitionNeedsNote`), `attentionBucket` returns the server's `attention` (new `paused` bucket, with a derived fallback for an older wire), `postStatusReason` reads `status_reason` / `status_note`, `kindFieldPolicy` reads a kind's `title` / `extra` policy. New `usePostAssignees` and `api.assignees` for `GET posts/<id>/assignees/` (503 → `isAssigneesUnavailable`); `useCreatePost` resolves `PostCreateResult` with `replayed` and accepts `extra`. New backend error keys (`posts_extra_*`, `posts_not_assignable`, `posts_assignees_unavailable`) ship in en/ru/es. `AttentionBucket` gained `paused` and `PostActions.transitions` is `PostTransition[]`.

## 0.1.0

### Minor Changes

- 02f258b: First release: the headless React pair for stapel-posts 0.2.0 — short posts
  and tracked requests. A typed client for every operation under
  `/posts/api/v1/`, TanStack Query hooks for kinds, filtered lists (anchor
  paging for `newest`, position paging for every other ordering, deduped by
  `postsFromPages`), detail, history, assignments and audience preview; and
  mutations for create (one `client_key` per draft, persisted with a
  `draftId`, shared in-flight, so a double submit or an offline replay never
  makes two posts), edit (optimistic, rolled back), delete (optimistic),
  publication moves, lifecycle transitions (`from_state` from the cache, a 409
  lifted to `PostStateConflictError`), assignment and opening the discussion
  room (ids only). Pure helpers read the viewer's rights from the response
  (`postActions`, `availableTransitions`, `attentionBucket`, `postStatusKey`,
  `postStateLabel`). No `/default` skin and no component library.

## 0.0.0

- Scaffolded: the headless pair for stapel-posts (api → model → flows →
  i18n), drift-gated generated surfaces via the shared monorepo `gen:*`
  drivers.
