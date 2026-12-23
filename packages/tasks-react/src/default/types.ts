import type { FlowError } from "@stapel/core";
import type { ReactNode } from "react";

/**
 * The props every skin component in this package shares.
 *
 * `mode` is OPTIONAL and has no default here on purpose: the shared
 * `SkinTheme` (`@stapel/tokens-antd/skin`) follows the host's theme when
 * nobody overrides it, and a `mode = "light"` default in a pair is how a dark
 * host ends up with one white rectangle in the middle of its app.
 */
export interface ThemeModeProp {
  readonly mode?: "light" | "dark";
}

/**
 * Element-width geometry, in `rem`/`ch` rather than pixels.
 *
 * A kanban column is sized by what it has to hold — a title of a few words and
 * a date — not by a number somebody typed once at 1280px. These are the only
 * widths in the skin, they are named for what they measure, and they are
 * relative units so a host that scales its type scales the board with it.
 */
export const COLUMN_WIDTH = "18rem";
export const BOARD_MIN_HEIGHT = "20rem";
export const SHEET_WIDTH = 720;
export const CREATE_SHEET_WIDTH = 560;

/**
 * The side and top/bottom padding of `<KanbanBoard>` and `<BoardsPane>`. A
 * host sets either property on any ancestor; unset, each screen keeps its own
 * spacing step.
 */
export const PADDING_INLINE_VAR = "--stapel-tasks-padding-inline";
export const PADDING_BLOCK_VAR = "--stapel-tasks-padding-block";

/** A screen's `padding`, read through the two properties above. */
export function screenPadding(fallback: number): string {
  const px = `${String(fallback)}px`;
  return `var(${PADDING_BLOCK_VAR}, ${px}) var(${PADDING_INLINE_VAR}, ${px})`;
}

/** How tall the card's bottom sheet is on a phone. */
export type PhoneSheetHeight = "content" | "full";

/** A read that failed, as a host's own error view receives it. */
export interface TasksFailure {
  /** The backend's `code` and `params`, plus the HTTP `status`. */
  readonly error: FlowError;
  readonly retry: () => void;
  /** `true`: earlier data is still on screen; this is shown beside it. */
  readonly stale: boolean;
}

/** Return `undefined` to keep the skin's own view for that failure. */
export type TasksErrorRenderer = (failure: TasksFailure) => ReactNode;
