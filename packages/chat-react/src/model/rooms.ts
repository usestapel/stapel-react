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
import type { Conversation } from "../api/types.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";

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
