# @stapel/tasks-react — module guide

React pair for **stapel-tasks**: boards, columns, cards, comments and checklists,
headless, plus the AntD kanban board a host actually ships. The human companion
to the generated `llms.txt` (agent context) and `manifest.json` (machine catalog).

## Layers

- **api/** — `createTasksApi(client)` with all 22 operations of the contract.
  Types are aliases over the package-LOCAL generated
  `components["schemas"]` (`src/api/generated/schema.ts`, produced by
  `pnpm gen:api` from stapel-tasks's own `docs/schema.json`); nothing here is a
  hand-written body. `api/extensions.ts` holds the one thing codegen cannot
  express — unwrapping the **409 `MoveResponse`**, which is a refusal answered as
  a DTO rather than as the error envelope.
- **model/** — `tasksQueryKeys` (one factory, `["tasks"]` namespace),
  `createTasksRuntime` (plus the `userLabel` / `userPicker` / `priorityScale`
  host seams), `board.ts` (assembly, the BigInt position order, `applyMove`),
  `move.ts` (the move state machine as a pure reducer), `queries.ts` (one hook
  per read and per write), `format.ts` (overdue, opaque-id initials — dates go through core's `useFormat()`).
- **flows/** — `toFlowError` plus `TASKS_FLOWS`, re-exported from the GENERATED
  registry: stapel-tasks 0.3.0 annotates three flows (`tasks.board_setup`,
  `tasks.card_lifecycle`, `tasks.card_move`) and `pnpm gen:flows` emits them from
  the backend's own `docs/flows.json`.
- **headless/** — `useBoards`, `useBoard`, `useTask`, `useCreateTask` and their
  render-prop twins `<BoardView>` / `<TaskView>`; `<TasksProvider>` wires the
  runtime into context. shadcn-copyable (frontend-standard §7).
- **i18n/** — `TASKS_I18N_KEYS` + en/ru/es bundles; the generated backend error
  catalogue (en, ru, es — the backend ships `translations/errors.{ru,es}.json`)
  is merged in so every `error.*` code has a sentence in every locale.
- **default/** — the opt-in AntD skin (`@stapel/tasks-react/default`).
- **analytics/** — six event names emitted through the host's `Analytics` seam.

## The board read

The kanban screen makes ONE card request: `GET boards/{id}/cards`. It answers
board-shaped — columns in `order`, cards grouped by column key and sorted by
`position`, un-paginated, with `truncated` when the server's `BOARD_CARDS_MAX`
cap cut the answer short. The paginated `boards/{id}/tasks` is a `-created_at`
FEED and is kept on the api surface for hosts that want one, but the board does
not read it: draining N pages and re-sorting in the client is exactly what
backend 0.3.0 removed the need for.

## Moving a card

`POST tasks/{id}/move` has four endings and the pair keeps them four:

| ending | HTTP | what the board does |
|---|---|---|
| `applied` | 200 | keep the optimistic placement, refetch for the real `position` |
| `deferred` | 202 | keep it AND badge the card "pending approval" |
| `denied` | 409 | roll back; render `reason_key`'s own sentence |
| failed | — | roll back; render the transport failure |

The optimistic placement is an overlay keyed by the query payload it was computed
from, so a refetch expires it mechanically — there is no effect to run and
nothing to remember to clear. `model/move.ts` is a pure reducer; `test/moveFlow.test.tsx`
drives the whole table with and without React.

## Host seams

| seam | what fills it | unfilled |
|---|---|---|
| `userLabel(userId)` | a host's name for an opaque user id | the id's first two characters |
| `userPicker` | the host's member picker (workspaces, profiles…) | assignees are read-only, with the reason stated |
| `priorityScale` | a pinned ladder | the server's `PRIORITY_SCALE`, else low/normal/high/urgent |
| `renderFeatures` (TaskSheet) | `@stapel/attributes-react` editors | a named `SlotPlaceholder`, only when the board HAS `feature_defs` |
| `renderError` (board, list, sheet) | the host's view of a failed read, with `code`, `params`, `status` | the skin's error view |
| `onBoardCreated` (BoardsPane) | the container's router | the new board only joins the list |
| `backSlot` (KanbanBoard) | the host's way back | nothing before the name |
| `onOpenBoard` (BoardsPane) | the container's router | the Open control states that navigation is not wired |

Runtime options that are facts about the person rather than seams:
`canManageBoards` (default `true`; `false` hides Create board, Archive and
Manage columns in the skin), `scopeKey` (the workspace) and `scopeHeader` (the
header that carries it, default `X-Workspace-Id`; `null` sends none). A
non-null scope is the last element of every query key but `presets`, so
`tasksQueryKeys.task(id)` is still the prefix that invalidates every
workspace's copy. A UUID board id is lower-cased at the read key. A card or
filters chosen on screen are dropped when the scope changes.

Every mutation is sent by the runtime it was made under, however late: queued
behind another write of the card, or paused offline while the host switches
workspace. Its variables are plain data, so core can persist a paused one; one
restored after a reload has no function to run and is not sent. Card-write
queues are per workspace. Core persists the whole `QueryClient`, so clear it
(`purgePersistedCache`) on a user switch if another user's pending writes must
not be carried into the next record.

## Reading again

`<KanbanBoard cardsRefetch={{ intervalMs, isPaused }}>` polls the card read
(`default/useCardsPoll.ts`; the headless bag has `refresh()`). It is the pair's
own timer rather than `refetchInterval`, so a lifted pause is noticed on the
next tick; a tick is also skipped while a card is being moved, and a read in
flight is dropped when a move starts. A transient failure of a re-read keeps
the loaded board and cards and raises `BoardBag.stale`; a 401 is one of these,
since a token refresh that got no answer leaves the session valid (a lost
session is core's teardown).

A 403 or 404 is a refusal. In this order: reads of
that board in that scope are cancelled; then the board, columns, card lists
(mounted or not), each card's task, comments and checklist, and the board's row
in the boards list leave the cache, and so the persisted record. `LoadState` is
`failed` and nothing polls until both the board and the cards are read again
together (`refetch()`/`refresh()`, a remount, an invalidation of both). While
refused, those two re-read every mounted card list of the board, so one view's
retry frees the others. One read answering alone is dropped too. The open card
is closed and reported.
Other boards and other scopes are untouched.

A headless host that polls by calling `refresh()` must skip the call while
`moveState.step` is `dragging` or `dropping`: an answer read before the move
was saved puts the card back where it was. `refresh()` joins a read in flight
rather than cancelling it.

### Known limits

- A card save answered after a refusal can leave that card cached, if the
  person has already left the board.
- A first read of a card's detail that is in flight during a refusal is not
  cancelled when the card is in no loaded list.
- A failed re-read of the open card's own detail replaces the sheet body, and
  an unsent comment draft is lost (unchanged from 0.3.0).

## Card writes

`PATCH tasks/{id}` and `assign` of one card go out one at a time, in the order
they were made (`model/cardWrites.ts`): both answer the whole row, so answers
that overtake each other would leave an older card on screen. Writes of
different cards do not wait for each other.

Each fetch attempt of those two requests has its own time limit
(`writeTimeoutMs` of `createTasksRuntime`, 30 s by default), so one hung request
cannot hold the queue. The time a person takes over a step-up confirmation or a
token refresh is not counted; nor is it bounded, so a `getToken` or
`onAuthRefresh` that never settles still holds the queue. A timed-out write is an ordinary refusal under its
field; the server may still have applied it, so the card is re-read once nothing
is queued. `useTask().savingFields` names what is sent or waiting, and the sheet
says "Saving…" under those fields. Closing the tab drops writes still queued.

## The comment box keymap (package contract)

`TaskSheet`'s comment box follows `@stapel/core/dom`'s composer keymap
(`handleComposerKeyDown`): with a hardware keyboard **Enter sends**;
**Ctrl+Enter, ⌘+Enter and Shift+Enter insert a line break at the caret**
(over the selection, the caret after the break); Alt+Enter is the browser's;
an IME composition is never sent; a whitespace-only comment is never sent. On
a touch-only device with the on-screen keyboard up, Enter is a new line and
the Send button sends. The hint under the box (`tasks.comment.hint`) states
the rule in every locale.

## What the API does not have, and what the skin does about it

- **No column rename, no column delete.** `ColumnManager` reorders and adds, and
  puts one sentence where the two missing controls would have been.
- **No card search.** The text filter runs in the client over titles and is
  labelled "find in titles", not "search".
- **No user directory.** See the seams above.
- **`wip_limit` is stored, not enforced.** The skin renders `N/limit` and marks
  the header when it is exceeded; it never blocks a drop the server would accept.

## Verification

`pnpm turbo run lint test build size --filter=@stapel/tasks-react`. `node scripts/gen-demos.mjs --strict` covers all five skin
components with a phone variant each.
