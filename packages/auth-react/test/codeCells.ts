/**
 * The cells of the code field on screen, by role and order: the only text boxes
 * inside a group. Their labels are copy, not a hook.
 */
import { screen, waitFor, within } from "@testing-library/react";

export function cellsNow(): HTMLInputElement[] {
  return screen.queryAllByRole("group").flatMap((group) => within(group).queryAllByRole<HTMLInputElement>("textbox"));
}

export function cellNow(index: number): HTMLInputElement {
  const cell = cellsNow()[index];
  if (cell === undefined) throw new Error(`no code cell ${String(index)}`);
  return cell;
}

export async function codeCells(length: number): Promise<HTMLInputElement[]> {
  return waitFor(() => {
    const cells = cellsNow();
    if (cells.length !== length) throw new Error(`have ${String(cells.length)} cells`);
    return cells;
  });
}
