# @stapel/posts-react — MODULE.md

> Agent-facing map: what this pair provides, where to extend it without
> forking, and what not to do.

## What it provides

Headless only — the root entry, no `/default` skin, no component library in
its graph (`pnpm check:headless` lists both entries as headless).

- `api/` — `createPostsApi(client)`: one method per stapel-posts operation
  under `/posts/api/v1/`; `postListQuery` is the one list-query encoder
  (comma lists, `true`/`false` flags, `state__in`). Wire types come from the
  generated `api/generated/schema.ts` (`pnpm gen:api`, pinned in
  `contract-pins.json`).
- `model/` — runtime, `PostsProvider`, `postsQueryKeys`, query and mutation
  hooks, the per-draft `client_key` store, `PostStateConflictError`, and the
  pure helpers in `post.ts`.
- `flows/` — the generated `POSTS_FLOWS` registry (`posts.publish`,
  `posts.track`) and `toFlowError`.
- `i18n/` — `POSTS_I18N_KEYS`, en bundle (generated backend error texts +
  the pair's keys), opt-in `ru` / `es` subpaths.

## Rules this pair keeps

- **Authorization is read, never derived.** Controls come from the post's
  `editable` / `deletable` / `discussable` / `assignable` / `transitions` /
  `statuses` and the kind's `can_*`. No helper looks at a role or a
  capability name.
- **One draft, one `client_key`.** `useCreatePost` mints the key before the
  first request, persists it with a `draftId`, shares an in-flight request,
  and keeps the key for the life of the hook after a success (a resubmit
  replays). `startNewDraft()` or a new `draftId` begins another post.
- **Transitions carry `from_state`** (the cached state) unless the caller
  passes `fromState: null`; a 409 is lifted to `PostStateConflictError`.
- **Lists are invalidated after every write** — a move can take a post out
  of a filter or re-rank it, which only the server decides.

## Extension points

- `createPostsRuntime({ baseUrl, fetch, defaultHeaders, onLogout })` — a
  scope header, a test transport; `onLogout` replaces the default (which
  clears persisted draft keys).
- `useCreatePost({ storage })` — any `{ getItem, setItem, removeItem }`
  store (IndexedDB wrapper, native storage).
- `postsQueryKeys.all` — invalidate on a scope switch.

## What the wire says up front (stapel-posts 0.2.1)

- **Note policy per move.** Each `transitions[]` item carries `note`
  (`optional | required`) for this viewer — `transitionNeedsNote(post, to)`
  asks before the request; `isNoteRequired(error)` still catches a policy
  that changed after the read.
- **Attention.** `post.attention` (`overdue | waiting | open | paused |
  closed`) is the server's bucket; `attentionBucket` returns it and derives
  one (including `paused` from `stops_due`) only for a server that sends none.
- **Status reason.** `postStatusReason(post)` → the i18n key of
  `status_reason` plus `status_note` (author and publishers only).
- **Assignee candidates.** `usePostAssignees(postId, { limit })` reads
  `assignees/`; a deployment that cannot list members answers 503
  (`isAssigneesUnavailable`). Assigning an unpublished post is 409
  `posts_not_assignable`.
- **Create replay.** `useCreatePost` resolves `PostCreateOutcome`
  (`PostCreateResult` + `unconverged`) with `replayed` visible; the detail
  cache stores the plain post. The server answers a replayed `client_key`
  with the FIRST post, so when the submitted `title`, `body`, `important`,
  `expires_at`, `audience`, `images`, `cover` or `category` differ from it the
  hook issues one `PATCH` and resolves with the updated post; a failed
  `PATCH` rejects (the key is kept, a retry replays and patches again).
  Fields not submitted are not compared. `status` and `extra` are create-only
  (a publication move is its own call; `extra` is never stored), so a replay
  cannot apply them: they are listed in `unconverged`. In-flight sharing is
  per kind + `client_key` + `status`, so a draft save and a publish do not
  merge. `images` / `cover` / `category` are compared by `ref` / `name`. A kind's `extra`
  policy (`kindFieldPolicy(kind, "extra")`) says whether create takes the
  opaque `extra` object for the host's hook; `post.extra` is what the host's
  reader attached.

## Anti-patterns

- A hand-built URL or query string — use `PostsApi` / `postListQuery`.
- Reading `post.state` to decide buttons — use `postActions(post)`.
- Minting a new `client_key` per click.
