/**
 * THE OUTBOX: the sends of one thread that are not on the server yet, and what
 * can be done about each.
 *
 * It is a view of the send mutations (`chatQueryKeys.send`), so a line lives
 * exactly as long as its mutation and survives the thread being closed and
 * opened again. It lives in memory: a page reload forgets it, and a failed one
 * is kept for five minutes.
 *
 * A line leaves when its message is confirmed, by the answer to the send or by
 * the thread itself: a loaded row that carries the line's `client_msg_id` IS
 * the message, whichever transport brought it.
 *
 * A failed line is not tied to a person: `queryClient.clear()` on sign-out.
 */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import type { ChatMessage } from "../api/types.js";
import { useSendMessage } from "./mutations.js";
import type { SendMessageVariables } from "./mutations.js";
import { chatQueryKeys } from "./queryKeys.js";
import { dropFailedSend, rowIsMessage } from "./sendBook.js";
import type { ChatThreadWindow } from "./threadWindow.js";

/** A send as the mutation cache holds it. */
export interface OutboxLine {
  readonly mutationId: number;
  readonly status: "pending" | "failed";
  readonly variables: SendMessageVariables;
  readonly submittedAt: number;
  readonly error: unknown;
}

/** One unconfirmed message. */
export interface ChatOutboxMessage {
  /** Stable while the message is retried. */
  readonly id: string;
  /** `pending` includes a send waiting for the network. */
  readonly status: "pending" | "failed";
  /** What was sent: the text, the attachments and their `descriptors`, `clientMsgId`. */
  readonly variables: SendMessageVariables;
  /** Epoch ms of the latest attempt. */
  readonly submittedAt: number;
  /** Why it failed; `null` while pending. */
  readonly error: unknown;
  /** Send the same message again, under the same key. */
  retry(): void;
  /** Forget it. */
  discard(): void;
}

/** The messages this client holds in the thread, by their key. */
export function useConfirmed(conversationId: string): ReadonlyMap<string, ChatMessage> {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) =>
      // Batched, as the library does it: a query may be built during a render.
      queryClient.getQueryCache().subscribe(notifyManager.batchCalls(onChange)),
    [queryClient]
  );
  const read = useCallback(
    () => queryClient.getQueryData<ChatThreadWindow>(chatQueryKeys.thread(conversationId)),
    [queryClient, conversationId]
  );
  const window = useSyncExternalStore(subscribe, read, () => undefined);
  return useMemo(() => {
    const rows = new Map<string, ChatMessage>();
    for (const message of window?.messages ?? []) {
      if (message.client_msg_id != null) rows.set(message.client_msg_id, message);
    }
    return rows;
  }, [window]);
}

/**
 * The sends of THIS conversation, read in the render that asks. (The library's
 * `useMutationState` answers for its earlier filter until the cache moves.)
 */
function useSends(conversationId: string): readonly OutboxLine[] {
  const cache = useQueryClient().getMutationCache();
  const subscribe = useCallback((onChange: () => void) => cache.subscribe(notifyManager.batchCalls(onChange)), [cache]);
  const read = (): OutboxLine[] =>
    cache.findAll({ mutationKey: chatQueryKeys.send(conversationId) }).flatMap(({ mutationId, state }) =>
      (state.status !== "pending" && state.status !== "error") || state.variables === undefined
        ? []
        : [
            {
              mutationId,
              status: state.status === "pending" ? "pending" : "failed",
              variables: state.variables as SendMessageVariables,
              submittedAt: state.submittedAt,
              error: state.status === "pending" ? null : state.error,
            },
          ]
    );
  const stamp = (): string =>
    read().map((line) => `${String(line.mutationId)}${line.status}${String(line.submittedAt)}`).join();
  const now = useSyncExternalStore(subscribe, stamp, stamp);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` stands for what `read` finds
  return useMemo(read, [cache, conversationId, now]);
}

/** The unconfirmed sends, oldest first; failed ones the thread confirms are dropped. */
export function useOutboxLines(conversationId: string): readonly OutboxLine[] {
  const queryClient = useQueryClient();
  const confirmed = useConfirmed(conversationId);
  const sends = useSends(conversationId);
  // A row under this key is this message only if it says the same.
  const isConfirmed = (vars: SendMessageVariables): boolean => {
    const row = vars.clientMsgId === undefined ? undefined : confirmed.get(vars.clientMsgId);
    return row !== undefined && rowIsMessage(queryClient, conversationId, row, vars);
  };
  useEffect(() => {
    for (const line of sends) {
      const key = line.variables.clientMsgId;
      // Dropped, not only hidden: the window may move past the row.
      if (line.status === "failed" && key !== undefined && isConfirmed(line.variables)) {
        dropFailedSend(queryClient, conversationId, key);
      }
    }
  });
  return sends.filter(
    (line, at) =>
      !isConfirmed(line.variables) &&
      // One message, one line, however often its key is on the way.
      !sends.some(
        (other, later) =>
          later > at &&
          other.variables.clientMsgId !== undefined &&
          other.variables.clientMsgId === line.variables.clientMsgId
      )
  );
}

/** The unconfirmed messages of a thread, oldest first. */
export function useChatOutbox(conversationId: string): readonly ChatOutboxMessage[] {
  const queryClient = useQueryClient();
  const lines = useOutboxLines(conversationId);
  // Sends to this conversation, also once the screen is gone.
  const { mutate: send } = useSendMessage(conversationId);

  return lines.map(({ mutationId, status, variables, submittedAt, error }) => {
    const forget = (): boolean => {
      const cache = queryClient.getMutationCache();
      const mutation = cache
        .findAll({ mutationKey: chatQueryKeys.send(conversationId), status: "error" })
        .find((failed) => failed.mutationId === mutationId);
      if (mutation === undefined) return false;
      cache.remove(mutation);
      return true;
    };
    return {
      id: variables.clientMsgId ?? `send-${String(mutationId)}`,
      status,
      variables,
      submittedAt,
      error,
      retry: () => {
        // A second press finds the line gone and sends nothing.
        if (forget()) send(variables);
      },
      discard: () => {
        forget();
      },
    };
  });
}
