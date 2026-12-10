# @stapel/posts-react

Headless React pair for [stapel-posts](https://github.com/usestapel/stapel-posts):
short posts (announcements, notes) and tracked requests (a lifecycle with
states, assignment and history). A typed client, TanStack Query hooks and
pure model helpers — no components and no component library. Draw the UI
with whatever your project uses.

```sh
pnpm add @stapel/posts-react @stapel/core @tanstack/react-query react
```

## Wire it

```tsx
import { PostsProvider, createPostsRuntime, registerPostsI18n } from "@stapel/posts-react";

const runtime = createPostsRuntime({ baseUrl: "/posts/api/v1/" });
registerPostsI18n(i18n); // en fallbacks for every backend error code + the pair's keys

<QueryClientProvider client={queryClient}>
  <PostsProvider runtime={runtime}>{app}</PostsProvider>
</QueryClientProvider>;
```

Russian and Spanish are opt-in subpaths: `@stapel/posts-react/i18n/ru`
(`registerPostsI18nRu`) and `@stapel/posts-react/i18n/es` (`registerPostsI18nEs`).

## Read

| Hook | Endpoint |
|---|---|
| `usePostKinds()` | `GET posts/kinds/` — kinds, categories, lifecycle states, the viewer's `can_write` / `can_publish` / `can_assign` |
| `usePosts(filter)` | `GET posts/` — `kind`, `status`, `state`, `stateIn`, `terminal`, `category`, `mine`, `overdue`, `assignee` (`me` / `none` / id), `expired`, `q`, `ordering`; load more with `fetchNextPage`, flatten with `postsFromPages` |
| `usePost(id)` | `GET posts/{id}/` |
| `usePostHistory(id, axis?)` | `GET posts/{id}/history/` |
| `usePostAssignments(id)` | `GET posts/{id}/assignments/` |
| `useAudiencePreview(kind, keys)` | `GET posts/audience/` — recipient count and unknown keys |

`ordering: "newest"` (the default) pages by id; every other ordering
(`published`, `updated`, `important`, `attention`) pages by position, so a
row can repeat across pages when the ranking moves — `postsFromPages` keeps
the first copy.

## Write

| Hook | Endpoint | Notes |
|---|---|---|
| `useCreatePost({ draftId? })` | `POST posts/` | One draft = one `client_key`: a double submit shares the request, a retry or an offline replay sends the same key, the server answers the same post. A replay (`replayed: true`) whose submitted content differs from that post is converged with one update call before the hook resolves (a failed update rejects); `unconverged` lists create-only fields (`status`, `extra`) a replay cannot apply. A draft save and a publish of one form are separate requests. With `draftId` the key is persisted (default `localStorage`). `startNewDraft()` begins another post. |
| `useUpdatePost()` | `PATCH posts/{id}/` | `title`, `body`, `important`, `expires_at` show at once, rolled back on a refusal |
| `useDeletePost()` | `DELETE posts/{id}/` | the row leaves loaded lists at once, restored on a refusal |
| `useMovePublication()` | `POST posts/{id}/publication/` | `toStatus` is one of the post's `statuses` |
| `useTransitionPost()` | `POST posts/{id}/transition/` | sends the cached state as `from_state`; a 409 rejects with `PostStateConflictError` (`currentState`) after refetching the post |
| `useAssignPost()` | `POST posts/{id}/assign/` | `assigneeId: ""` unassigns |
| `useOpenDiscussion()` | `POST posts/{id}/discussion/` | answers `{ conversation_id, created }` — open it with your chat surface |

## Decide what to show

The server renders, per viewer, what they may do: `editable`, `deletable`,
`discussable`, `assignable`, `transitions` (states they may move the post to)
and `statuses` (publication moves). `postActions(post)` gathers them; nothing
here re-derives permissions from roles.

- `availableTransitions`, `availablePublicationMoves`, `canTransition`, `isTerminal`
- `attentionBucket(post, kind)` → `overdue | waiting | open | closed` (see MODULE.md for the one bucket the wire cannot show)
- `postStatusKey(status)` → i18n key; `postStateLabel(state)` → the label configured on the kind
- `isNoteRequired(error)` — the move needs a note; `isStateConflict(error)`

See `llms.txt` and `manifest.json` for the full generated surface.
