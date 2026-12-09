/**
 * A bounded undo / redo history of immutable values. `push` records a new
 * present and clears the redo side; past `limit` entries the oldest is
 * forgotten. Values are whole snapshots: an edit is small (numbers, never pixels).
 */

/** The history's state; treat as immutable. */
export interface EditHistory<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
  readonly limit: number;
}

/** Undo steps kept by default. */
export const DEFAULT_HISTORY_LIMIT = 50;

/** A history starting at `initial`. */
export function createHistory<T>(initial: T, limit: number = DEFAULT_HISTORY_LIMIT): EditHistory<T> {
  return { past: [], present: initial, future: [], limit: Math.max(1, Math.floor(limit)) };
}

/** `value` as the new present; `same` values record nothing. Clears the redo side. */
export function pushHistory<T>(
  h: EditHistory<T>,
  value: T,
  same: (a: T, b: T) => boolean = Object.is
): EditHistory<T> {
  if (same(value, h.present)) return h;
  const past = [...h.past, h.present];
  while (past.length > h.limit) past.shift();
  return { past, present: value, future: [], limit: h.limit };
}

/** One step back (unchanged when there is nothing to undo). */
export function undoHistory<T>(h: EditHistory<T>): EditHistory<T> {
  const previous = h.past[h.past.length - 1];
  if (h.past.length === 0) return h;
  return {
    past: h.past.slice(0, -1),
    present: previous as T,
    future: [...h.future, h.present],
    limit: h.limit,
  };
}

/** One step forward again (unchanged when there is nothing to redo). */
export function redoHistory<T>(h: EditHistory<T>): EditHistory<T> {
  if (h.future.length === 0) return h;
  const next = h.future[h.future.length - 1] as T;
  return {
    past: [...h.past, h.present],
    present: next,
    future: h.future.slice(0, -1),
    limit: h.limit,
  };
}

/** Whether there is a step to undo. */
export function canUndo(h: EditHistory<unknown>): boolean {
  return h.past.length > 0;
}

/** Whether there is a step to redo. */
export function canRedo(h: EditHistory<unknown>): boolean {
  return h.future.length > 0;
}
