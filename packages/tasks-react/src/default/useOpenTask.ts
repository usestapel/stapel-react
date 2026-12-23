import { useCallback, useEffect, useRef, useState } from "react";
import type { FlowError } from "@stapel/core";
import { toFlowError } from "../flows/errors.js";
import { useTasksRuntime } from "../model/context.js";
import { useTaskQuery } from "../model/queries.js";

/**
 * Which card the board has open: the host's `controlled` id when given, else
 * local state. A controlled id comes from outside the board (a URL), so it is
 * checked against the card itself — not against the columns, which a filter or
 * the server's cap can leave it out of. A failure that is not a 403 or 404
 * stays on screen with its retry. A refused board closes whatever is open.
 *
 * The third value is true until a controlled card is known to be on this board.
 * The fourth is the open card's id as the server spells it, which is what the
 * board's cards carry.
 */
export function useOpenTask(
  boardId: string | undefined,
  controlled: string | null | undefined,
  onChange: ((taskId: string | null) => void) | undefined,
  onRefused?: (error: FlowError) => void,
  boardRefusal: unknown = null
): readonly [
  string | null,
  (taskId: string | null) => void,
  boolean,
  string | null,
] {
  const { scopeKey } = useTasksRuntime();
  const [own, setOwn] = useState<{
    readonly scopeKey: string | null;
    readonly id: string | null;
  }>({ scopeKey, id: null });
  // A card opened in one workspace is closed in the next.
  if (own.scopeKey !== scopeKey) setOwn({ scopeKey, id: null });
  const isControlled = controlled !== undefined;
  const requested = isControlled
    ? controlled || null
    : own.scopeKey === scopeKey
      ? own.id
      : null;

  const query = useTaskQuery(
    isControlled && boardId && boardRefusal === null
      ? (requested ?? undefined)
      : undefined
  );
  const key =
    requested === null
      ? null
      : JSON.stringify([scopeKey, boardId, requested]);
  const onBoard = query.data?.board_id?.toLowerCase?.();
  const here = onBoard !== undefined && onBoard === boardId?.toLowerCase();
  const elsewhere = isControlled && query.data !== undefined && !here;
  const status = query.error?.status;
  // An answer being re-asked is not a verdict yet.
  const bad =
    key !== null &&
    (boardRefusal !== null ||
      (isControlled &&
        !query.isFetching &&
        (status === 403 || status === 404 || elsewhere)));

  // Held, so a refetch of a refused card cannot reopen it for a moment.
  const [refused, setRefused] = useState<string | null>(null);
  const refusal = useRef<unknown>(null);
  if (bad) refusal.current = boardRefusal ?? query.error;
  if (bad && refused !== key) setRefused(key);
  else if (refused !== null && refused !== key) setRefused(null);
  const rejected = elsewhere || bad || (key !== null && refused === key);

  // Once per refusal, even when the host keeps passing the same id.
  const report = useRef(onChange);
  report.current = onChange;
  const reportRefused = useRef(onRefused);
  reportRefused.current = onRefused;
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (refused !== null && reported.current !== refused) {
      report.current?.(null);
      // `null`: a card of another board, which no server refused.
      if (refusal.current !== null) {
        reportRefused.current?.(toFlowError(refusal.current));
      }
    }
    reported.current = refused;
  }, [refused]);

  const { refetch } = query;
  const open = useCallback(
    (taskId: string | null) => {
      setOwn({ scopeKey, id: taskId });
      // Asking again for a refused card asks the server again.
      if (isControlled && taskId !== null && taskId === requested) {
        void refetch();
      }
      setRefused(null);
      report.current?.(taskId);
    },
    [isControlled, refetch, requested, scopeKey]
  );

  const shown = rejected ? null : requested;
  const cardId = shown !== null && here ? (query.data?.id ?? shown) : shown;
  return [shown, open, isControlled && !here, cardId];
}
