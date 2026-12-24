/**
 * Room state as the server renders it (stapel-chat 0.15.0): whether THIS
 * reader may post, read from the conversation's own flags, never derived from
 * a role.
 *
 * - `closed` — the room is read-only for everyone (`state: "closed"`);
 * - `read_only` — the room's access policy lets this reader read but not post
 *   (`can_post: false`);
 * - `open` — post away. A server older than 0.15.0 sends neither field, which
 *   reads as `open` (it had no such rule to enforce).
 */
import type { QueryClient } from "@tanstack/react-query";
import type { Conversation } from "../api/types.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { chatQueryKeys } from "./queryKeys.js";

/** Refusals after which the server's `can_post` for this reader may differ
 * from the cached one (stapel-chat 0.20.0). */
const WRITE_REFUSALS: ReadonlySet<unknown> = new Set([
  "error.403.chat_workspace_boundary",
  "error.403.chat_kind_disabled",
]);

/**
 * Re-read the conversation after a write refused for the conversation's own
 * sake, so the composer follows the server's `can_post`. The pair never decides
 * read-only from the error itself: a direct thread across a workspace boundary
 * still answers `can_post: true`, and there the refusal is all there is.
 */
export function rereadConversationOnRefusal(
  queryClient: QueryClient,
  conversationId: string,
  error: unknown
): void {
  if (!WRITE_REFUSALS.has((error as { code?: unknown } | null)?.code)) return;
  void queryClient.invalidateQueries({
    queryKey: chatQueryKeys.conversation(conversationId),
  });
}

export type ChatWriteState = "open" | "closed" | "read_only";

export function conversationWriteState(
  conversation: Pick<Conversation, "state" | "can_post"> | null | undefined
): ChatWriteState {
  if (conversation === null || conversation === undefined) return "open";
  if (conversation.state === "closed") return "closed";
  if (conversation.can_post === false) return "read_only";
  return "open";
}

/** The sentence a composer shows instead of an input; `null` when open. */
export function conversationWriteNoticeKey(
  conversation: Pick<Conversation, "state" | "can_post"> | null | undefined
): string | null {
  switch (conversationWriteState(conversation)) {
    case "closed":
      return CHAT_I18N_KEYS.composerRoomClosed;
    case "read_only":
      return CHAT_I18N_KEYS.composerReadOnly;
    default:
      return null;
  }
}
