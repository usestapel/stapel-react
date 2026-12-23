/**
 * One card, headless — what the task sheet is a rendering of.
 *
 * ── Editing is per FIELD, saved on blur ───────────────────────────────────
 *
 * `PATCH tasks/{id}` takes only the fields it is given, so a sheet does not
 * need a form-wide "save": each field saves itself, `savingField` says which
 * one is in flight and `fieldErrors` which ones were refused. A refusal is kept
 * for its card and field until that field is tried again. Writes of one card
 * wait for each other, so `savingFields` can name several.
 *
 * ── An archived card is READ-ONLY, and says so ────────────────────────────
 *
 * The backend keeps archived rows readable (`is_archived`, soft delete) and
 * accepts no writes against them. {@link TaskBag.canEdit} is the one place
 * that decides it, as an `ActionAvailability` carrying the reason, so every
 * control in the sheet is disabled WITH the same sentence beside it rather
 * than nine controls each greying out for reasons of their own.
 */
import { useCallback, useContext, useRef, useState } from "react";
import {
  actionAvailable,
  actionBlocked,
  loadStateFromQuery,
  requireLoaded,
} from "@stapel/core";
import type { ActionAvailability, LoadState } from "@stapel/core";
import { TASKS_EVENTS } from "../analytics/events.js";
import type { ChecklistState } from "../api/enums.js";
import type {
  ChecklistItem,
  Comment,
  Task,
  TaskUpdateBody,
} from "../api/types.js";
import { TASKS_I18N_KEYS } from "../i18n/keys.js";
import { useTasksAnalytics, useTasksRuntime } from "../model/context.js";
import { HoldThreadsContext } from "../model/holdThreads.js";
import { useWrite } from "../model/write.js";
import {
  useAddChecklistItem,
  useAddComment,
  useArchiveTask,
  useAssign,
  useChecklistQuery,
  useCommentsQuery,
  useSetChecklistState,
  useTaskQuery,
  useUpdateTask,
} from "../model/queries.js";

/** The fields the sheet can edit one at a time. */
export type EditableField = keyof TaskUpdateBody;

/** A field of the card; `assignee_ids` is the assign call. */
export type TaskFieldName = EditableField | "assignee_ids";

/** Last refusal per field of this card. */
export type TaskFieldErrors = Readonly<
  Partial<Record<TaskFieldName, unknown>>
>;

export interface TaskBag {
  readonly task: LoadState<Task>;
  /** Blocked while loading, when the load failed, and when the card is
   * archived — each with its own stated reason. */
  readonly canEdit: ActionAvailability;
  readonly update: (body: TaskUpdateBody) => Promise<void>;
  /** Which field is being saved right now, `null` between saves. */
  readonly savingField: EditableField | null;
  /** Fields of this card sent or waiting to be sent. */
  readonly savingFields: readonly TaskFieldName[];
  readonly fieldErrors: TaskFieldErrors;
  /** Any of the `PATCH` entries of {@link TaskBag.fieldErrors}. */
  readonly updateError: unknown;
  readonly archive: () => Promise<void>;
  readonly archiving: boolean;
  readonly archiveError: unknown;
  readonly assign: (ids: readonly string[]) => Promise<void>;
  readonly assigning: boolean;
  readonly assignError: unknown;
  readonly comments: LoadState<readonly Comment[]>;
  readonly addComment: (body: string) => Promise<void>;
  readonly addingComment: boolean;
  readonly commentError: unknown;
  readonly checklist: LoadState<readonly ChecklistItem[]>;
  readonly addItem: (text: string) => Promise<void>;
  readonly addingItem: boolean;
  readonly setItemState: (
    itemId: string,
    state: ChecklistState
  ) => Promise<void>;
  readonly checklistError: unknown;
  readonly refetch: () => void;
}

type Refusals = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

const NONE: Readonly<Record<string, unknown>> = {};

/** Refusals by card and slot; only the newest attempt of a slot may report. */
function useRefusals(taskId: string): {
  readonly refused: Readonly<Record<string, unknown>>;
  readonly attempt: (
    slots: readonly string[],
    run: () => Promise<unknown>
  ) => Promise<void>;
} {
  const [all, setAll] = useState<Refusals>({});
  const newest = useRef(new Map<string, number>());

  const attempt = useCallback(
    async (
      slots: readonly string[],
      run: () => Promise<unknown>
    ): Promise<void> => {
      const mine = slots.map((slot) => {
        const key = `${taskId} ${slot}`;
        const turn = (newest.current.get(key) ?? 0) + 1;
        newest.current.set(key, turn);
        return { slot, key, turn };
      });
      setAll((previous) => ({
        ...previous,
        [taskId]: Object.fromEntries(
          Object.entries(previous[taskId] ?? NONE).filter(
            ([slot]) => !slots.includes(slot)
          )
        ),
      }));
      try {
        await run();
      } catch (thrown) {
        const current = mine.filter(
          (entry) => newest.current.get(entry.key) === entry.turn
        );
        setAll((previous) => ({
          ...previous,
          [taskId]: {
            ...previous[taskId],
            ...Object.fromEntries(current.map((entry) => [entry.slot, thrown])),
          },
        }));
        throw thrown;
      }
    },
    [taskId]
  );

  return { refused: all[taskId] ?? NONE, attempt };
}

export function useTask(taskId: string | undefined): TaskBag {
  const id = taskId ?? "";
  const [saving, setSaving] = useState<
    readonly { readonly card: string; readonly field: TaskFieldName }[]
  >([]);
  const analytics = useTasksAnalytics();
  const runtime = useTasksRuntime();
  const write = useWrite();
  // This card in this workspace: what refusals and saves are filed under.
  const card = JSON.stringify([runtime.scopeKey, id]);
  const { refused, attempt } = useRefusals(card);
  const hold = useContext(HoldThreadsContext);

  const taskQuery = useTaskQuery(taskId);
  const commentsQuery = useCommentsQuery(hold ? undefined : taskId);
  const checklistQuery = useChecklistQuery(hold ? undefined : taskId);
  const boardId = taskQuery.data?.board_id;

  const updateMutation = useUpdateTask();
  const archiveMutation = useArchiveTask();
  const assignMutation = useAssign();
  const commentMutation = useAddComment();
  const addItemMutation = useAddChecklistItem();
  const itemStateMutation = useSetChecklistState();

  const task = loadStateFromQuery(taskQuery);

  const canEdit = requireLoaded(task, (row) =>
    row.is_archived === true
      ? actionBlocked(TASKS_I18N_KEYS.gateArchived)
      : actionAvailable()
  );

  const tracked = useCallback(
    async (
      fields: readonly TaskFieldName[],
      run: () => Promise<void>
    ): Promise<void> => {
      const mine = fields.map((field) => ({ card, field }));
      setSaving((now) => [...now, ...mine]);
      try {
        await run();
      } finally {
        setSaving((now) => now.filter((entry) => !mine.includes(entry)));
      }
    },
    [card]
  );

  const update = useCallback(
    async (body: TaskUpdateBody): Promise<void> => {
      const fields = Object.keys(body) as EditableField[];
      await tracked(fields, () =>
        attempt(fields, () =>
          updateMutation.mutateAsync(write({ taskId: id, boardId, body }))
        )
      );
    },
    [attempt, boardId, id, tracked, updateMutation, write]
  );

  const archive = useCallback(
    (): Promise<void> =>
      attempt(["archive"], () =>
        archiveMutation.mutateAsync(write({ taskId: id, boardId }))
      ),
    [archiveMutation, attempt, boardId, id, write]
  );

  const assign = useCallback(
    async (ids: readonly string[]): Promise<void> => {
      await tracked(["assignee_ids"], () =>
        attempt(["assignee_ids"], () =>
          assignMutation.mutateAsync(write({ taskId: id, boardId, ids }))
        )
      );
      analytics?.track(TASKS_EVENTS.taskAssigned, { count: ids.length });
    },
    [analytics, assignMutation, attempt, boardId, id, tracked, write]
  );

  const addComment = useCallback(
    async (body: string): Promise<void> => {
      await attempt(["comment"], () =>
        commentMutation.mutateAsync(write({ taskId: id, body }))
      );
      analytics?.track(TASKS_EVENTS.commentAdded);
    },
    [analytics, attempt, commentMutation, id, write]
  );

  const addItem = useCallback(
    (text: string): Promise<void> =>
      attempt(["step"], () =>
        addItemMutation.mutateAsync(write({ taskId: id, text }))
      ),
    [addItemMutation, attempt, id, write]
  );

  const setItemState = useCallback(
    async (itemId: string, state: ChecklistState): Promise<void> => {
      await attempt([`step:${itemId}`], () =>
        itemStateMutation.mutateAsync(write({ taskId: id, itemId, state }))
      );
      analytics?.track(TASKS_EVENTS.checklistStateChanged, { state });
    },
    [analytics, attempt, id, itemStateMutation, write]
  );

  const refetch = useCallback(() => {
    void taskQuery.refetch();
    if (hold) return;
    void commentsQuery.refetch();
    void checklistQuery.refetch();
  }, [checklistQuery, commentsQuery, hold, taskQuery]);

  const fieldErrors = Object.fromEntries(
    Object.entries(refused).filter(
      ([slot]) =>
        !["archive", "comment", "step"].includes(slot) &&
        !slot.startsWith("step:")
    )
  ) as TaskFieldErrors;

  const savingFields = saving
    .filter((entry) => entry.card === card)
    .map((entry) => entry.field);

  return {
    task,
    canEdit,
    update,
    savingField:
      savingFields.filter((field) => field !== "assignee_ids").at(-1) ?? null,
    savingFields,
    fieldErrors,
    updateError:
      Object.entries(fieldErrors).find(([slot]) => slot !== "assignee_ids")?.[1] ??
      null,
    archive,
    archiving: archiveMutation.isPending,
    archiveError: refused["archive"] ?? null,
    assign,
    assigning: assignMutation.isPending,
    assignError: fieldErrors.assignee_ids ?? null,
    comments: loadStateFromQuery(commentsQuery),
    addComment,
    addingComment: commentMutation.isPending,
    commentError: refused["comment"] ?? null,
    checklist: loadStateFromQuery(checklistQuery),
    addItem,
    addingItem: addItemMutation.isPending,
    setItemState,
    checklistError:
      Object.entries(refused).find(
        ([slot]) => slot === "step" || slot.startsWith("step:")
      )?.[1] ?? null,
    refetch,
  };
}
