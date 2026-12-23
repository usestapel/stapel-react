/**
 * `<KanbanBoard cardsRefetch>`: re-read this view's cards on a timer.
 *
 * Not `refetchInterval`: its callback is asked only when the query or the
 * component changes, so a lifted pause would never restart the timer.
 */
import { useEffect, useRef } from "react";
import {
  focusManager,
  onlineManager,
  useQueryClient,
} from "@tanstack/react-query";
import { isDevBuild } from "@stapel/core";
import { serverFiltersOf } from "../headless/useBoard.js";
import type { BoardBag } from "../headless/useBoard.js";
import { useTasksRuntime } from "../model/context.js";
import { canonicalId } from "../model/format.js";
import { isAccessRefusal } from "../model/queries.js";
import { tasksQueryKeys } from "../model/queryKeys.js";

/** A host's poll of the card read. */
export interface BoardCardsRefetch {
  /** Re-read the cards this often. Not a number from 1 to 2^31-1: no poll,
   * with a warning in development. */
  readonly intervalMs: number;
  /** Asked before every tick; `true` skips that one. */
  readonly isPaused?: () => boolean;
}

/** The longest delay a timer takes; past it, it fires at once. */
const MAX_DELAY_MS = 2 ** 31 - 1;

export function useCardsPoll(
  boardId: string | undefined,
  bag: BoardBag,
  poll: BoardCardsRefetch | undefined
): void {
  const client = useQueryClient();
  const { scopeKey } = useTasksRuntime();
  const asked = poll?.intervalMs;
  const intervalMs =
    asked !== undefined && asked > 0 && asked <= MAX_DELAY_MS ? asked : 0;
  const { step } = bag.moveState;
  const moving = step === "dragging" || step === "dropping";

  // Read by the timer, so it survives re-renders.
  const now = useRef({ key: [] as readonly unknown[], skip: (): boolean => false });
  now.current = {
    key: tasksQueryKeys.cards(
      canonicalId(boardId ?? ""),
      serverFiltersOf(bag.filters),
      scopeKey
    ),
    skip: () =>
      moving ||
      (bag.cards.status === "failed" && isAccessRefusal(bag.cards.error)) ||
      poll?.isPaused?.() === true,
  };

  useEffect(() => {
    if (asked !== undefined && intervalMs === 0 && isDevBuild()) {
      console.warn(`tasks: cardsRefetch.intervalMs ${String(asked)}, no poll`);
    }
  }, [asked, intervalMs]);

  // A read in flight when a move starts answers with the board before it. Only
  // this view's own re-read: a first load is left alone.
  useEffect(() => {
    if (intervalMs === 0 || (step !== "dragging" && step !== "dropping")) return;
    void client.cancelQueries({
      queryKey: now.current.key,
      exact: true,
      predicate: (query) => query.state.data !== undefined,
    });
  }, [client, intervalMs, step]);

  useEffect(() => {
    if (intervalMs === 0) return undefined;
    const timer = setInterval(() => {
      if (!focusManager.isFocused() || !onlineManager.isOnline()) return;
      if (now.current.skip()) return;
      void client.refetchQueries(
        { queryKey: now.current.key, exact: true, type: "active" },
        { cancelRefetch: false }
      );
    }, intervalMs);
    return () => {
      clearInterval(timer);
    };
  }, [client, intervalMs]);
}
