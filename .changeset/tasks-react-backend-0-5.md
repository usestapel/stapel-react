---
"@stapel/tasks-react": minor
---

Follows stapel-tasks 0.5; backend range `>=0.5 <0.6`.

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
