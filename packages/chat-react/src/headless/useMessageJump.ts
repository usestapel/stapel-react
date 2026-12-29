/**
 * THE JUMP TO A MESSAGE — from a quote, or from a link that opens the thread
 * on one message.
 *
 * The original may be older than the loaded window. Then older pages are
 * loaded, the same way "show earlier" loads them, until it is in the window,
 * the history runs out, a page fails, or {@link UseMessageJumpOptions.maxPages}
 * pages have been spent — a jump to the wrong place is worse than a short
 * wait, and an unbounded walk is worse than a stated stop.
 *
 * Since stapel-chat 0.17 the wire can read one message by id
 * (`useChatMessage`) and open the history around its `seq`, but a link or a
 * `reply_to` still carries only an id and this walk loads nothing it does not
 * have to: it pages back until the message is in the window.
 *
 * This hook decides WHERE the jump stands; drawing it (the scroll, the flash,
 * the "finding…" chip) is a skin's.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isLoadReady } from "@stapel/core";
import { useLoadOlderMessages } from "../model/mutations.js";
import { threadLoadState, useThread } from "../model/queries.js";

/** Where a jump stands. */
export type MessageJumpPhase =
  /** No jump in progress. */
  | "idle"
  /** Loading the thread or older pages until the message is present. */
  | "seeking"
  /** The message is in the loaded window: scroll to it and flash it. */
  | "found"
  /** The walk stopped without it; {@link MessageJump.reason} says why. */
  | "missing";

/** Why a jump stopped without its message. */
export type MessageJumpStop =
  /** The history was paged to its start: the message is not in this thread. */
  | "gone"
  /** The page budget ran out first. */
  | "limit"
  /** A page could not be loaded. */
  | "failed";

export interface MessageJump {
  readonly phase: MessageJumpPhase;
  /** The id being sought (or found); `null` while idle. */
  readonly target: string | null;
  /** Increments per {@link MessageJump.jump}, so a second jump to one id flashes again. */
  readonly token: number;
  /** Older pages loaded for this jump. */
  readonly pages: number;
  /** Set when `phase` is `missing`. */
  readonly reason: MessageJumpStop | null;
  /** Ids proven absent from this thread (paged to its start without them). */
  readonly gone: ReadonlySet<string>;
  /** Start a jump to `messageId`. */
  jump(messageId: string): void;
  /** Finish the jump (after the skin has drawn the arrival or the stop). */
  settle(): void;
}

export interface UseMessageJumpOptions {
  /** History page size; the thread's own `limit`. */
  readonly limit?: number;
  /** The most older pages one jump may load. Default 30. */
  readonly maxPages?: number;
}

/** The default page budget of one jump. */
export const MESSAGE_JUMP_MAX_PAGES = 30;

interface JumpState {
  readonly target: string | null;
  readonly token: number;
  readonly pages: number;
  readonly stop: MessageJumpStop | null;
}

const IDLE: JumpState = { target: null, token: 0, pages: 0, stop: null };
const NO_IDS: ReadonlySet<string> = new Set();

/** Jump to a message in `conversationId`, paging history until it is loaded. */
export function useMessageJump(
  conversationId: string,
  options: UseMessageJumpOptions = {}
): MessageJump {
  const query = useThread(conversationId, options.limit);
  const older = useLoadOlderMessages(conversationId, options.limit);
  const maxPages = options.maxPages ?? MESSAGE_JUMP_MAX_PAGES;
  const [state, setState] = useState<JumpState>(IDLE);
  const [gone, setGone] = useState<{ readonly conversationId: string; readonly ids: ReadonlySet<string> }>({
    conversationId,
    ids: NO_IDS,
  });
  const inFlight = useRef(false);

  const window = isLoadReady(threadLoadState(query)) ? query.data : undefined;
  const present =
    state.target !== null && window !== undefined && window.messages.some((row) => row.id === state.target);

  const phase: MessageJumpPhase =
    state.target === null ? "idle" : present ? "found" : state.stop !== null ? "missing" : "seeking";

  const olderMutate = older.mutate;
  // A page being loaded for another conversation is not this jump's.
  useEffect(() => {
    inFlight.current = false;
  }, [conversationId]);
  useEffect(() => {
    if (state.target === null || present || state.stop !== null || inFlight.current) return;
    if (window === undefined) {
      if (query.isError) setState((previous) => ({ ...previous, stop: "failed" }));
      return;
    }
    if (!window.hasOlder || window.olderAnchor === null) {
      const target = state.target;
      setState((previous) => ({ ...previous, stop: "gone" }));
      setGone((previous) => ({
        conversationId,
        ids: new Set([...(previous.conversationId === conversationId ? previous.ids : NO_IDS), target]),
      }));
      return;
    }
    if (state.pages >= maxPages) {
      setState((previous) => ({ ...previous, stop: "limit" }));
      return;
    }
    const token = state.token;
    const before = window.messages.length;
    inFlight.current = true;
    olderMutate(undefined, {
      onSettled: (next, error) => {
        inFlight.current = false;
        setState((previous) => {
          if (previous.token !== token) return previous;
          const grew = next != null && next.messages.length > before;
          return {
            ...previous,
            pages: previous.pages + 1,
            stop: error != null || (next != null && !grew) ? "failed" : previous.stop,
          };
        });
      },
    });
  }, [state, present, window, query.isError, maxPages, olderMutate, conversationId]);

  const [seenConversation, setSeenConversation] = useState(conversationId);
  if (seenConversation !== conversationId) {
    setSeenConversation(conversationId);
    setState(IDLE);
  }

  const jump = useCallback((messageId: string): void => {
    setState((previous) => ({ target: messageId, token: previous.token + 1, pages: 0, stop: null }));
  }, []);
  const settle = useCallback((): void => {
    setState((previous) => ({ ...IDLE, token: previous.token }));
  }, []);

  const goneIds = gone.conversationId === conversationId ? gone.ids : NO_IDS;
  return useMemo(
    () => ({
      phase,
      target: state.target,
      token: state.token,
      pages: state.pages,
      reason: phase === "missing" ? state.stop : null,
      gone: goneIds,
      jump,
      settle,
    }),
    [phase, state.target, state.token, state.pages, state.stop, goneIds, jump, settle]
  );
}
