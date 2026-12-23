/** Checked by `tsc -p tsconfig.demo.json`, not run. */
import { tasksQueryKeys } from "../src/index.js";

// Without a scope every key keeps the exact tuple a host may have written down.
export const exact: {
  readonly board: readonly ["tasks", "board", string];
  readonly columns: readonly ["tasks", "columns", string];
  readonly cards: readonly ["tasks", "cards", string, string];
  readonly feed: readonly ["tasks", "feed", string, string];
  readonly task: readonly ["tasks", "task", string];
  readonly comments: readonly ["tasks", "comments", string];
  readonly checklist: readonly ["tasks", "checklist", string];
} = {
  board: tasksQueryKeys.board("x"),
  columns: tasksQueryKeys.columns("x"),
  cards: tasksQueryKeys.cards("x", { column: "todo" }),
  feed: tasksQueryKeys.feed("x"),
  task: tasksQueryKeys.task("x"),
  comments: tasksQueryKeys.comments("x"),
  checklist: tasksQueryKeys.checklist("x"),
};

// @ts-expect-error a scoped key is longer than the old tuple
export const scoped: readonly ["tasks", "task", string] = tasksQueryKeys.task("x", "w");
