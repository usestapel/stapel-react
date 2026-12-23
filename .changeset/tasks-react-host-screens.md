---
"@stapel/tasks-react": patch
---

Host options for the board screens, all additive.

- "Give the card a title first" and "Write something first" are now validation: they appear under the add-card row, the next-step row and the comment box only after a submit with nothing typed, and leave on typing. The button stays pressable, and the input no longer stretches to the height of the button and hint.
- `<KanbanBoard phoneSheetHeight="full">` (and `<TaskSheet>`) makes the card sheet full-screen on a phone. Default `"content"`, as before.
- The padding of `<KanbanBoard>` and `<BoardsPane>` reads `--stapel-tasks-padding-inline` and `--stapel-tasks-padding-block`; unset, nothing changes.
- `cardsRefetch={{ intervalMs, isPaused? }}` on `<KanbanBoard>` polls the cards (a headless host calls `refresh()` on its own timer, skipping it while `moveState.step` is `dragging` or `dropping`; `refresh()` joins a read in flight). Ticks are skipped while a card is being moved, while `isPaused()` is true, and while the window is unfocused or offline.
- A transient failure (network, 5xx, 429, timeout) re-reading loaded cards or the board keeps them on screen. `BoardBag` gains `stale`, `staleError` and `refresh()`, and the skin shows a notice with a refresh button. A failed first read is unchanged.
- A 403 or 404 on the board or its cards drops everything cached about that board in that workspace (board, columns, card lists, the cards' details, comments and checklists, its row in the boards list), after cancelling those reads in flight. The load is `failed` (drawn by `renderError` when given) and there is no poll until BOTH the board and the cards are read again together (`refresh()`, a remount, an invalidation of both); one of them answering alone is dropped too and the screen stays refused. An open card is closed: `onOpenTaskChange(null)` and `onOpenTaskRefused` are called, and it does not reopen by itself. A 401 is treated like any transient failure.
- `cardsRefetch.intervalMs` outside 1 to 2^31-1 means no poll and a warning in development.
- Type-level: `BoardBag.stale`, `staleError` and `refresh` are required, as the hook always returns them. A host that builds a `BoardBag` by hand (a test double) has to add them.
- `<BoardsPane onBoardCreated={(board) => …}>`, and `<KanbanBoard backSlot={…}>` before the board's name.
- `renderError={({ error, retry, stale }) => …}` on `<KanbanBoard>`, `<BoardsPane>` and `<TaskSheet>` draws a failed read with its `code`, `params` and `status`; return `undefined` to keep the skin's view. `<KanbanBoard onOpenTaskRefused>` reports why a controlled card was closed.
- New keys `tasks.board.stale` and `tasks.board.staleRetry` (en, ru, es).

Known limits: a card save answered after a refusal can leave that card cached if the person has already left the board; a first read of a card's detail in flight during a refusal is not cancelled when the card is in no loaded list; a failed re-read of the open card's own detail replaces the sheet body and loses an unsent comment draft (unchanged from 0.3.0).
