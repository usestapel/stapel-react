# @stapel/tasks-react

## 0.4.0

### Minor Changes

- a5e3ed1: Host options for the board screens. `BoardBag` gains three required fields (see **Upgrade**).

  - "Give the card a title first" and "Write something first" are now validation: they appear under the add-card row, the next-step row and the comment box only after a submit with nothing typed, and leave on typing. The button stays pressable, and the input no longer stretches to the height of the button and hint.
  - `<KanbanBoard phoneSheetHeight="full">` (and `<TaskSheet>`) makes the card sheet full-screen on a phone. Default `"content"`, as before.
  - The padding of `<KanbanBoard>` and `<BoardsPane>` reads `--stapel-tasks-padding-inline` and `--stapel-tasks-padding-block`; unset, nothing changes.
  - `cardsRefetch={{ intervalMs, isPaused? }}` on `<KanbanBoard>` polls the cards (a headless host calls `refresh()` on its own timer, skipping it while `moveState.step` is `dragging` or `dropping`; `refresh()` joins a read in flight). Ticks are skipped while a card is being moved, while `isPaused()` is true, and while the window is unfocused or offline.
  - A transient failure (network, 5xx, 429, timeout) re-reading loaded cards or the board keeps them on screen. `BoardBag` gains `stale`, `staleError` and `refresh()`, and the skin shows a notice with a refresh button. A failed first read is unchanged.
  - A 403 or 404 on the board or its cards drops everything cached about that board in that workspace (board, columns, card lists, the cards' details, comments and checklists, its row in the boards list), after cancelling those reads in flight. The load is `failed` (drawn by `renderError` when given) and there is no poll until BOTH the board and the cards are read again together (`refresh()`, a remount, an invalidation of both); one of them answering alone is dropped too and the screen stays refused. An open card is closed: `onOpenTaskChange(null)` and `onOpenTaskRefused` are called, and it does not reopen by itself. A 401 is treated like any transient failure.
  - `cardsRefetch.intervalMs` outside 1 to 2^31-1 means no poll and a warning in development.
  - `<BoardsPane onBoardCreated={(board) => …}>`, and `<KanbanBoard backSlot={…}>` before the board's name.
  - `renderError={({ error, retry, stale }) => …}` on `<KanbanBoard>`, `<BoardsPane>` and `<TaskSheet>` draws a failed read with its `code`, `params` and `status`; return `undefined` to keep the skin's view. `<KanbanBoard onOpenTaskRefused>` reports why a controlled card was closed.
  - New keys `tasks.board.stale` and `tasks.board.staleRetry` (en, ru, es).

  Known limits: a card save answered after a refusal can leave that card cached if the person has already left the board; a first read of a card's detail in flight during a refusal is not cancelled when the card is in no loaded list; a failed re-read of the open card's own detail replaces the sheet body and loses an unsent comment draft (unchanged from 0.3.0).

  Size budgets raised: main entry 12 → 12.5 kB, default skin 20 → 20.5 kB.

  **Upgrade:** the `BoardBag` type has three new required fields, so this is a breaking type change for code that builds or implements a bag itself. `stale: boolean` says the last re-read failed and what is on screen is the earlier answer. `staleError: unknown` is why, while `stale`, and `null` otherwise. `refresh: () => void` re-reads the board and its cards, keeping what is on screen meanwhile and joining a read already in flight. A host or skin that builds or implements `BoardBag` by hand (a test double, say) supplies `stale: false`, `staleError: null` and a `refresh` that re-reads the board and its cards. Hosts that only consume the bag need no change.

## 0.3.0

### Minor Changes

- 56f616e: Follows stapel-tasks 0.5; backend range `>=0.5 <0.6`.

  Changes a host can see:

  - **Test tags.** `tasks-task-update-error` and `tasks-task-assign-error` are gone. A refusal is under its field as `tasks-task-error-<field>`, an assignment's as `tasks-task-error-assignee_ids`; host UI tests that look for the old tags will fail.
  - **`updateError` lasts longer.** It used to reset on any new save; a refusal now stays until the same field is tried again. `useTask` also returns `fieldErrors`, and errors no longer carry over from one card to the next. `savingField` now speaks of the open card only.
  - **Card writes are queued.** `PATCH` and assign requests of one card are sent one at a time, in the order they were made, and are not retried. Each fetch attempt is limited to `writeTimeoutMs` (new runtime option, default 30 s; a slow step-up confirmation or token refresh is not counted), after which the write is refused like any other; the server may still have applied it. `useTask().savingFields` names what is sent or waiting, and the sheet shows "Saving…" under those fields. `api.updateTask` and `api.assign` accept a `signal`.
  - **Drafts and Escape.** The due date is saved on blur or Enter, not while it is typed, and a half-typed date does not clear it. A date still unsaved when the sheet closes (Escape included) is saved. Title and description drafts are saved on blur only, so Escape while typing in them discards the draft. Comment and checklist drafts no longer carry over to another card.
  - **Priority.** The select has a "No priority" option, so it can be cleared from the keyboard; the empty select now reads "No priority" instead of "None". Both the priority and the due date have a named, translated clear control.

  New, all optional:

  - `createTasksRuntime({ canManageBoards: false })` hides Create board, Archive board and Manage columns. Default `true`.
  - `createTasksRuntime({ scopeKey, scopeHeader })` sends `scopeKey` as `X-Workspace-Id` (read by stapel-workspaces; `scopeHeader` renames it, `null` sends nothing) on every request and appends it to every query key but the vocabulary's. Only `undefined` means no scope; a blank or non-printable string throws. Without it, keys and requests are unchanged.
  - A write is sent with the client it was made under, even if it waits offline while the workspace changes. Mutation variables stay plain data, so paused writes can be persisted.
  - `<KanbanBoard openTaskId onOpenTaskChange>` controls which card is open. A card that is not on the board, is missing or may not be read is closed and reported as `null`.

  Also:

  - `priority` and `due_at` are written to the card cache before the server answers. An explicit `null` clears them (stapel-tasks 0.4 ignored it). A refused write rolls back only what it put there, to the last value the server confirmed. A write in flight stays with its own card when the sheet closes or shows another one.
  - A refused archive keeps the sheet open and says why. Refused archive, checklist and assign actions in the sheet no longer leave unhandled promise rejections.
  - `error.400.tasks_invalid_assignees` is translated (en, ru, es).
  - Flow metadata names the backend's `issue.*` events (renamed from `task.*`). A host that subscribes to them on the backend has to rename its subscriptions.

## 0.2.0

### Minor Changes

- 3710fa8: A task's comment box follows the composer keymap from `@stapel/core/dom`: Enter sends; Ctrl+Enter, ⌘+Enter and Shift+Enter insert a line break at the caret (Ctrl/⌘+Enter used to send); an IME composition never sends; on a touch-only device with the on-screen keyboard up, Enter is a new line and the Send button sends. The hint under the box says so in every locale ("Enter — send, Ctrl/⌘/Shift+Enter — new line"). The `@stapel/core` peer floor rises to `>=0.37.0`.

## 0.1.3

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.1.2

### Patch Changes

- f79bdc3: tokens-antd: a gated control is semantically off and interactively ALIVE — it can be tapped, focused, and can say why it will not do the thing

  `GatedControl` handed callers `bind.disabled` and its own JSDoc told them to spread it straight onto the control. That produced an html-`disabled` element, which fires no events in any browser: it cannot be clicked, cannot take focus, cannot be described to a screen reader that never reaches it, and cannot carry the one gesture that mattered — the tap that should open the sign-in door standing behind the gate. Every gated control across the ~20 pairs using it was inert, and the wrong instruction was half the defect: the docs taught the shape that broke it.

  Measured on a live deployment: an anonymous visitor taps the favourite heart and nothing happens at all — no sentence, no tooltip, no door (walker defects D45/D72).

  **The corrected contract.** While the gate is shut a control is now `aria-disabled="true"` and NOT html-disabled, so it stays focusable and keeps receiving events. The ACTION is suppressed by `GatedControl` itself, in a capture-phase wrapper (`display: contents`, so no pair's layout moves by a pixel): the caller's `onClick`, keyboard activation, typing, IME input, paste and drop are swallowed before the control sees them. Callers write their handlers exactly as if the gate did not exist. The activation comes back as the new `onBlockedActivate`, which is where a pair opens its door. The reason stays where it was — visible text wired by `aria-describedby` — and where a `PaneGate` pools it into one footnote, the gesture now brings a `role="status"` copy of the sentence back to the control it belongs to. A blocked `GatedButton` keeps antd's exact disabled paint (its own `-disabled` class, which sets no `pointer-events`), so nothing about any screen looks different.

  `GatedControlProps.whenBlocked` holds the two deliberate opt-outs, neither of them the default:

  - `"inert"` — html `disabled`, for the rare control that must be switched off at the browser level. `attributes-react`'s catalogue lock is the one place in the fleet that asks for it, and now says so.
  - `"annotate"` — the control stays fully usable and only gains the sentence, for a gate that judges the VALUE rather than refusing the person: `calendar-react`'s slot-length field must stay editable, because editing it is how the reason goes away, and `search-react`'s sort must still pick the options that are not the blocked one.

  `useBlockedButtonClassName()` is exported for render-prop call sites that paint their own button and want the same unavailable look rather than a second grey.

  **⚠️ The readiness-signal hazard, and its cure.** `element.disabled` is now permanently `false` on every gated control in the fleet. Any test using it as a readiness signal — `await waitFor(() => expect(save.disabled).toBe(false))`, meaning "wait until this is allowed" — returns instantly and mis-times SILENTLY: every assertion after it reads an unseeded component, and the failure looks like broken product logic rather than a gate that had not opened. One pair's suite went green → 21 failures across unrelated files on exactly this. Wait on the stamp instead, which is what such a wait was always asking:

  ```ts
  await waitFor(() =>
    expect(
      screen.getByTestId("save-gate").getAttribute("data-stapel-gated")
    ).toBe("available")
  );
  ```

  `data-stapel-gated="available" | "blocked"` is on the wrapper of every gated control in all three modes (`GatedButton` names it `<testId>-gate`). For a point assertion on one element, read `aria-disabled`. Never `disabled`.

  **ChoiceChips** carried the same defect on its own chips and is fixed the same way: a chip at the cap is `aria-disabled` and focusable, and the tap is refused in the handler, so the row's sentence reaches a keyboard.

  **The consumers.** Every `GatedButton` call site (64 imports across 20 pairs) is fixed with no code change — the correction is in the substrate. The render-prop call sites that consumed the binding field-by-field now spread it whole: `billing-react`'s auto-recharge switch, `calendar-react`'s RSVP buttons, `moderation-react`'s sanction checkbox, `notifications-react`'s push switch, `attributes-react`'s at-max add button. `tasks-react`'s assignee picker is a host slot rendering its own control out of reach of the suppression, so it is handed a plain verdict on purpose. `workspaces-react` had two hand-rolled gates that never went through `GatedControl` at all — a row-action column and the create button on a failed roster read — and both now use the same anatomy.

## 0.1.1

### Patch Changes

- f952306: Visual pass VISUAL3: the three pieces of developer copy are gone, the boards
  list fits a phone, and the sheet is named after the card it is showing.

  **M-7 — copy written for the integrator, shown to the customer.** Three strings
  told a person about this pair's API surface: "This app has not wired board
  navigation, so this button has nowhere to go", "Renaming and deleting a column
  are not part of this API yet, so this screen does not offer them", and "This app
  has not wired a people picker." All three are now refusals in the product's own
  voice ("Opening a board is not available here."), in `en`, `ru` and `es`.

  **M-4 — 625 CSS pixels of horizontal overflow on the boards list.** The gated
  "Open board" control lived in antd's `List.Item` `actions` slot, which renders a
  content-sized `<ul>` that neither wraps nor shrinks — so the sentence beside a
  blocked button set the width of the page. Each row is now an element-width
  stack: meta on top, a wrapping control row under it, both bounded by the column.
  Archiving is reversible and is no longer a red button of equal weight beside the
  primary one.

  **M-2 — machine values as user copy.** The `Shape` select offered an option
  labelled `simple`: presets are an open merge registry on the backend and carry
  nothing but a machine key, so the label is now built from the preset's own
  columns, each through its translatable `name_key` — "To do, In progress, Done",
  in the reader's language and correct for a host-registered preset the pair has
  never heard of. The showcase's assignee chips read `11` and `66` because the
  demo left `createTasksRuntime({ userLabel })` — the seam that exists for exactly
  this — unfilled; it is wired now, so the catalogue photographs the product
  rather than the id fallback.

  **The sheet's header said `Title`** — the label of the field below it — over
  every card in the fleet. It is the card's own name, falling back to "Card" while
  the read is in flight. The board's custom fields moved above the workflow
  controls: they are part of the card's content, and at the bottom of a scrolling
  sheet nobody ever saw them.

  **M-6 / N-4 — five variants and two stories that photographed nothing new.**
  `kanban-board`, `boards`, `column-manager`, `board-create-sheet` and `task-sheet`
  each declared a `phone` variant that rendered the identical tree as `default`
  (the responsive switch is width-driven, and the shot runner already shoots every
  story at 390 and 1280). They are dropped and the surviving variant carries
  `viewport: "phone"`. `task-sheet`'s `features` variant passed `featureDefs` with
  no renderer, which draws `SlotPlaceholder` — a DEV-only component that renders
  nothing in the built showcase, so the variant documenting custom fields
  photographed a card without any; it now fills the `renderFeatures` seam the way
  a host does. `tasks.headless`, a `state.step` chip dump with raw column keys, is
  deleted; `kanban-board` and `task-sheet` carry its coverage.

  `test/demos.test.tsx` now runs `assertVariantsRenderDistinctly` against a jsdom
  renderer (half this package's surfaces are portal-rendered dialogs, which
  React's server renderer refuses), so a variant that stops being seeded turns red
  where it is introduced.

  **CI flake, not a defect:** this was the one package without the fleet's
  `testTimeout: 30_000`, and testing-library's own 1s `waitFor` budget — which
  `testTimeout` does not raise — expired inside the board's first antd render on a
  loaded runner. Both are set now.

- 0e33d0b: The suite stops depending on how loaded the machine is. Three defects, none of
  them in the assertions:

  **`prodBundlePurity` ran `npm pack` inside the parallel turbo graph.** The
  tarball check shells out to `npm pack --dry-run` — 7.6s of real I/O on an idle
  machine, 49s when the fleet's suites run four wide, against a 30s budget. Every
  other pair moved this out of `test` and into a serialized `test:pack` script
  (CI runs it with `--workspace-concurrency=1`); this one was missed. It now
  follows the same split, and tolerates npm >= 11's object-shaped `--json` report
  the way the rest of the fleet already does.

  **`test/vitest.setup.ts` never unmounted anything.** vitest runs without
  injected globals, so testing-library's automatic cleanup never registers. Files
  that declared their own `afterEach` were covered; `demos.test.tsx` was not, so
  every demo it mounted stayed mounted for the rest of the run and React kept
  scheduling work into the environment teardown — `ReferenceError: window is not
defined`, reported as an unhandled error after a suite whose tests all passed.
  Unmounting in the shared setup covers every file and keeps each render's cost
  flat instead of growing with the trees before it. `demos` 1859ms → 560ms,
  `defaultSkin` 4051ms → 1288ms, `taskSheet` 5355ms → 2061ms.

  **"follows the document's theme rather than a light literal" counted
  microtasks.** The flip travels `MutationObserver` → `useSyncExternalStore` →
  render; the test awaited exactly one resolved promise inside `act` and then
  asserted, which bets on how many ticks that path takes. It waits for the
  outcome instead. `data-theme` is now cleared in `afterEach`, so a failure there
  can no longer leave every later case rendering dark.

  Also shims the pseudo-element form of `getComputedStyle`, which jsdom refuses
  and antd 6's scroll locker calls on every dialog mount — each refusal was
  emitted as a `jsdomError` carrying a full React stack, burying the sheet
  suite's real output.

## 0.1.0

### Minor Changes

- 308e3d6: First real release: the kanban board, headless and skinned.

  **api** — all 22 operations of stapel-tasks 0.3.1, typed off the module's own
  generated `docs/schema.json` (0.3.0 is the release that first emitted one; until
  then a pair had to hand-write its DTOs from `dto.py`). No trailing slashes,
  pinned path-for-path against the generated manifest. The **409 `MoveResponse`**
  is unwrapped back into a value in `api/extensions.ts`: a denied move is the
  board's workflow answering, not a fault, and core's envelope parser would have
  turned the server's `reason_key` into a generic `stapel.http.409`.

  **The board reads `GET boards/{id}/cards`**, not a drained feed — columns in
  order, cards grouped by column and position-sorted, with `truncated` when the
  server's cap cut the answer short. One request, one sort authority.

  **model** — `board.ts` compares fractional `position` as a scaled **BigInt**, so
  two midpoints that differ past IEEE-754's precision keep their order instead of
  swapping on every refetch; `move.ts` is a pure four-ending reducer
  (applied / deferred / denied / failed) and `useBoard` keeps or rolls back the
  optimistic placement per ending, through an overlay keyed to the query payload it
  was computed from.

  **default skin** (`@stapel/tasks-react/default`) — `BoardsPane`,
  `BoardCreateSheet` (presets discovered from `GET boards/presets`), `KanbanBoard`
  (dnd-kit with pointer/**touch**/**keyboard** sensors, one column plus a
  drop-target switcher strip below the tablet breakpoint, WIP counters, a
  truncation banner, a status region for every move outcome), `TaskSheet`
  (save-on-blur per field, three-state checklist, comments where Enter sends), and
  `ColumnManager` — which reorders and adds, renders the duplicate key as the named
  `409 error.409.tasks_column_exists` refusal, and explains that rename and delete
  are not in this API rather than drawing two controls that cannot work.

  **nav** — `tasks.boards` (`/tasks`) and `tasks.board` (`/tasks/:boardId`).
  **i18n** — 119 pair keys in en/ru/es, plus the backend catalogue in all three.
  **Breaking (pre-1.0 = minor):** the scaffold's `TasksPanel` export is gone,
  replaced by the five skin surfaces above.

## 0.0.0

- Scaffolded by `stapel-new-react-lib` from the auth-react etalon
  (frontend-standard §9, frontend-core-architecture §4 checklist). Layers
  api → model → flows → headless → i18n; drift-gated generated surfaces
  (flows registry, backend error map, manifest + llms.txt) via the shared
  monorepo `gen:*` drivers.
