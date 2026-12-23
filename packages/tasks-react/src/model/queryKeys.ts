/**
 * Namespaced TanStack Query keys (frontend-standard §2 — "keys are namespaced").
 * Everything under the `"tasks"` root so a host can invalidate the whole
 * module or match a single resource. Explicit tuple return types satisfy
 * `--isolatedDeclarations`.
 *
 * A non-null scope is the LAST element of every key but `presets`, so the
 * id-only key is a prefix of every scoped one and invalidating it reaches them
 * all. `boardsIn(scopeKey)` is the boards list that is read.
 *
 * `cards(boardId, filtersKey)` carries the SERVER-side filters only. The text
 * filter is applied in the client (the backend has no card search), so putting
 * it in the key would refetch the whole board on every keystroke and answer
 * with the same bytes.
 */
import type { BoardCardsFilters } from "../api/tasksApi.js";

const ROOT = "tasks" as const;

/** A stable, order-independent string for the server-side board filters. */
export function filtersKey(filters?: BoardCardsFilters): string {
  if (filters === undefined) return "";
  const parts: string[] = [];
  if (filters.column !== undefined) parts.push(`column=${filters.column}`);
  if (filters.category !== undefined) parts.push(`category=${filters.category}`);
  if (filters.assigneeId !== undefined)
    parts.push(`assignee=${filters.assigneeId}`);
  if (filters.includeArchived === true) parts.push("archived=1");
  return parts.sort().join("&");
}

// Typed as empty so a call without a scope keeps its exact tuple type; the
// overloads below say "open-ended" for a call with one.
function tail(scopeKey: string | null | undefined): [] {
  return (
    scopeKey === null || scopeKey === undefined ? [] : [scopeKey]
  ) as [];
}

type Scope = string | null | undefined;

interface IdKeyFactory<Name extends string> {
  (id: string): readonly ["tasks", Name, string];
  (id: string, scopeKey: Scope): readonly ["tasks", Name, string, ...string[]];
}

interface FilteredKeyFactory<Name extends string> {
  (
    boardId: string,
    filters?: BoardCardsFilters
  ): readonly ["tasks", Name, string, string];
  (
    boardId: string,
    filters: BoardCardsFilters | undefined,
    scopeKey: Scope
  ): readonly ["tasks", Name, string, string, ...string[]];
}

export const tasksQueryKeys: {
  readonly all: readonly ["tasks"];
  readonly boards: readonly ["tasks", "boards"];
  boardsIn: (scopeKey: string | null) => readonly string[];
  readonly presets: readonly ["tasks", "presets"];
  board: IdKeyFactory<"board">;
  columns: IdKeyFactory<"columns">;
  cards: FilteredKeyFactory<"cards">;
  /** Every filter combination of one board's card read — the prefix a card
   * write invalidates, because a new card belongs to filtered views too. */
  cardsPrefix: (boardId: string) => readonly ["tasks", "cards", string];
  feed: FilteredKeyFactory<"feed">;
  task: IdKeyFactory<"task">;
  comments: IdKeyFactory<"comments">;
  checklist: IdKeyFactory<"checklist">;
} = {
  all: [ROOT],
  boards: [ROOT, "boards"],
  boardsIn: (scopeKey) => [ROOT, "boards", ...tail(scopeKey)],
  presets: [ROOT, "presets"],
  board: (boardId: string, scopeKey?: Scope) => [ROOT, "board", boardId, ...tail(scopeKey)],
  columns: (boardId: string, scopeKey?: Scope) => [ROOT, "columns", boardId, ...tail(scopeKey)],
  cards: (boardId: string, filters?: BoardCardsFilters, scopeKey?: Scope) => [ROOT, "cards", boardId, filtersKey(filters), ...tail(scopeKey)],
  cardsPrefix: (boardId) => [ROOT, "cards", boardId],
  feed: (boardId: string, filters?: BoardCardsFilters, scopeKey?: Scope) => [ROOT, "feed", boardId, filtersKey(filters), ...tail(scopeKey)],
  task: (taskId: string, scopeKey?: Scope) => [ROOT, "task", taskId, ...tail(scopeKey)],
  comments: (taskId: string, scopeKey?: Scope) => [ROOT, "comments", taskId, ...tail(scopeKey)],
  checklist: (taskId: string, scopeKey?: Scope) => [ROOT, "checklist", taskId, ...tail(scopeKey)],
};
