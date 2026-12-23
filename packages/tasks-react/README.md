# @stapel/tasks-react

React pair for **stapel-tasks**: boards, columns, cards, comments and checklists.
Headless business + state (frontend-standard §2), plus an opt-in AntD kanban
board behind the `/default` subpath — because a pair ships a FEATURE, not only a
bag of hooks (§54).

Built on `@stapel/core` (typed client + `StapelApiError` envelope, token refresh,
verification-403 interception, i18n engine, analytics seam, TanStack Query) and,
for the skin only, `@stapel/tokens-antd/skin` and `@dnd-kit`.

## Install

```
pnpm add @stapel/tasks-react @stapel/core @tanstack/react-query react
# for the shipped board:
pnpm add antd @stapel/tokens @stapel/tokens-antd
```

## Wire the app once

One `<StapelProvider>` for the whole app (core's config + query + i18n in a
single component — slim wave §21/S4), one `<TasksProvider>` for this pair:

```tsx
import { createI18n, StapelProvider } from "@stapel/core";
import {
  createTasksRuntime,
  TasksProvider,
  registerTasksI18n,
} from "@stapel/tasks-react";

const runtime = createTasksRuntime({
  baseUrl: "/tasks/api/v1/",
  // optional host seams — see "Seams" below
  userLabel: (id) => members.get(id)?.name ?? id.slice(0, 8),
});
const i18n = createI18n({ locale: "en" });
registerTasksI18n(i18n); // the pair's key bundle → core's engine

export function Root({ children }: { children: React.ReactNode }) {
  return (
    <StapelProvider client={runtime.client} i18n={i18n} cacheVersion="0.1.0">
      <TasksProvider runtime={runtime}>{children}</TasksProvider>
    </StapelProvider>
  );
}
```

Already wired a `<StapelProvider>` for another pair? Keep the ONE provider and
pass this runtime's client as a per-module override —
`clients={{ tasks: runtime.client }}` — then nest `<TasksProvider>` beside your
other pair providers.

Russian and Spanish are opt-in subpaths, so a host that ships one language never
carries the others:

```ts
import { registerTasksI18nRu } from "@stapel/tasks-react/i18n/ru";
registerTasksI18nRu(i18n);
```

## The shipped board

```tsx
import { BoardsPane, KanbanBoard } from "@stapel/tasks-react/default";

// /tasks
<BoardsPane onOpenBoard={(id) => navigate(`/tasks/${id}`)} />

// /tasks/:boardId — the route element passes the matched param
<KanbanBoard boardId={params.boardId} />
```

`BoardsPane` lists boards with a create sheet (presets discovered from
`GET boards/presets`) and an archive confirm that is a bottom sheet on a phone.
`KanbanBoard` draws the columns, drags with dnd-kit (pointer, **touch** and
**keyboard** sensors), moves optimistically and rolls back on a refusal, opens
`TaskSheet` for a card, and hosts `ColumnManager` for reordering. Below the
tablet breakpoint it renders ONE column with a switcher strip whose chips are
also drop targets — not five desktop columns squeezed into 390px.

Both surfaces are also nav entries (`tasks.boards`, `tasks.board`), so a
scaffolded container mounts them without wiring.

### Who manages boards, which workspace, which card

```tsx
const runtime = createTasksRuntime({
  baseUrl: "/tasks/api/v1/",
  scopeKey: workspaceId,            // one runtime per workspace (memoize it)
  canManageBoards: isWorkspaceAdmin // false hides create / archive / columns
});

// the open card lives in the URL
<KanbanBoard
  boardId={boardId}
  openTaskId={searchParams.get("task")}
  onOpenTaskChange={(taskId) => setTaskParam(taskId)}
/>
```

`scopeKey` is sent as `X-Workspace-Id`, the header stapel-workspaces reads the
active workspace from. It goes on every request, because a workspace-aware
provider filters each board and card read by it, and it ends every query key
but the vocabulary's, so one workspace's cache is never painted under another.
A cross-origin host has to allow the header in CORS. A write made offline is
sent to the workspace it was made in; one that only survived a reload is not
sent.

**Do not render the pane until the workspace id is known.** Only `undefined`
means "no scope"; a blank string (`workspace?.id ?? ""`), `null`, or anything
with control or non-ASCII characters makes `createTasksRuntime` throw rather
than list or create in a fallback workspace.

A provider that reads something else gets `scopeHeader: "X-Your-Header"`, or
`scopeHeader: null` (cache partition only) with the header set through core's
`defaultHeaders`. A `defaultHeaders` entry with the same name as `scopeHeader`,
in any letter case, is replaced. A `scopeHeader` that is not an HTTP header
name throws too.

`canManageBoards` only hides controls; the backend is what refuses. Both
default to what the pair did without them.

With `openTaskId` the board is controlled: it reports every open and close and
changes nothing until the prop does. A card that is not on this board, does not
exist or may not be read is closed and reported as `null`.

Switching `openTaskId` from one card to another discards a title or description
typed and not yet blurred: those two are saved on blur only.

### What a host can adjust

```tsx
const list = <BoardsPane onOpenBoard={open} onBoardCreated={(board) => open(board.id)} />;

const screen = (
<KanbanBoard
  boardId={boardId}
  backSlot={<a href="/tasks">Boards</a>}
  phoneSheetHeight="full"                          // default "content"
  cardsRefetch={{ intervalMs: 15_000, isPaused }}  // default: no poll
  renderError={({ error, retry }) =>
    error.status === 403 ? <NoAccess code={error.code} onRetry={retry} /> : undefined
  }
/>
);
```

Gutters: set `--stapel-tasks-padding-inline` / `--stapel-tasks-padding-block`
on any ancestor of either screen.

A transient failure of a re-read keeps the loaded cards on screen
(`BoardBag.stale`, `staleError`, `refresh()`). A failed first read, or a 403 or
404 on the board or its cards, replaces the board.

## Headless

```tsx
import { useBoard, BoardView } from "@stapel/tasks-react";

const bag = useBoard(boardId);          // board, columns, cards, filters, move…
<BoardView boardId={boardId}>{(bag) => /* your design system */}</BoardView>
```

`useBoards`, `useBoard`, `useTask`, `useCreateTask` and the render-prop twins
`<BoardView>` / `<TaskView>` render nothing at all. Loads arrive as `LoadState`
(loading / failed / ready are never collapsed) and blocked actions as
`ActionAvailability` (there is no way to spell "disabled, reason unknown").

## Seams

| seam | fills | unfilled |
|---|---|---|
| `userLabel(id)` | a name for an opaque user id | the id's first characters |
| `userPicker` | the host's member picker | assignees read-only, reason stated |
| `priorityScale` | a pinned ladder | the deployment's, else low→urgent |
| `renderFeatures` | `@stapel/attributes-react` editors | a named `SlotPlaceholder` |
| `onOpenBoard` | the container's router | the control states what is missing |

## Layers

```
src/
  api/        typed client over this pair's own generated `components`
  model/      query keys, runtime + seams, board assembly, the move machine
  flows/      toFlowError + the generated TASKS_FLOWS registry
  headless/   hooks + render-prop twins; <TasksProvider>
  i18n/       keys + en/ru/es bundles (backend error catalogue generated)
  default/    the AntD skin (opt-in subpath)
  nav/        the two nav entries
```

See `MODULE.md` for the move table, the seams in full, and what the backend does
not have yet.
