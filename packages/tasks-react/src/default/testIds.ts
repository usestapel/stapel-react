/**
 * Test tags of the card sheet. A control the sheet draws inside an antd widget
 * takes its tag, its accessible name and its analytics outcome from one entry.
 */
import { TASKS_I18N_KEYS } from "../i18n/keys.js";

interface ClearControl {
  readonly testId: string;
  readonly labelKey: string;
  readonly reason: string;
}

export const TASK_SHEET_CLEAR: Readonly<
  Record<"due" | "priority", ClearControl>
> = {
  due: {
    testId: "tasks-task-due-clear",
    labelKey: TASKS_I18N_KEYS.taskDueClear,
    reason: "a field edit; the pair's events cover no card fields",
  },
  priority: {
    testId: "tasks-task-priority-clear",
    labelKey: TASKS_I18N_KEYS.taskPriorityClear,
    reason: "a field edit; the pair's events cover no card fields",
  },
};

/** The select's own way to clear the priority from the keyboard. */
export const TASK_SHEET_NO_PRIORITY: ClearControl = {
  testId: "tasks-task-priority-none",
  labelKey: TASKS_I18N_KEYS.taskPriorityNone,
  reason: "a field edit; the pair's events cover no card fields",
};

/** Shown while a field's write is sent or waiting. */
export function savingTestId(field: string): string {
  return `tasks-task-saving-${field}`;
}

/** The refusal shown under one field. */
export function fieldErrorTestId(field: string): string {
  return `tasks-task-error-${field}`;
}
