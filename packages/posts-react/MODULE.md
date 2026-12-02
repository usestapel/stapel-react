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

## Backend gaps (stapel-posts 0.2.0) — reported, not guessed

1. **Note policy is not on the wire.** A lifecycle rule may declare
   `note: "required"`, but neither `KindResponse.lifecycle` nor
   `PostResponse.transitions` says which moves need one. A UI learns it from
   `400 posts_note_required` (`isNoteRequired`). Needed: e.g.
   `transitions: [{ name, label, terminal, note: "required" | "optional" }]`.
2. **`stops_due` (paused) is not on `State`.** The `attention` ordering's
   "paused" bucket cannot be shown client-side; `attentionBucket` folds it
   into `waiting` / `open`. Order with `ordering: "attention"` for the exact
   ranking.
3. **No assignee candidates.** `assign/` validates against the lifecycle's
   `assignee_capability`, but nothing lists who holds it; the host must ask
   its membership module.
4. **Create replay is indistinguishable in the body.** 201 vs 200 is the only
   signal that a `client_key` replayed; the core client returns the body
   only, so the hook cannot tell the caller "this was already created".

## Anti-patterns

- A hand-built URL or query string — use `PostsApi` / `postListQuery`.
- Reading `post.state` to decide buttons — use `postActions(post)`.
- Minting a new `client_key` per click.
