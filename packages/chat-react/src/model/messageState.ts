/**
 * What a row in the thread IS, before anything draws it.
 *
 * A deleted, hidden or moved message reaches every shared surface without
 * body or attachments (stapel-chat 0.15.0 for hide and move). Drawing that as
 * an ordinary bubble prints an empty box; drawing it as the inbox did before
 * printed "Attachment". This helper names the state and its sentence, so a
 * skin renders a notice instead of an absence.
 *
 * Moderators and the author read a hidden message's original over REST:
 * `hidden: true` with a non-empty `body`. Then the notice is `hidden` and the
 * body is still there to show beneath it.
 */
import { CHAT_I18N_KEYS } from "../i18n/keys.js";

export type ChatMessageState = "visible" | "deleted" | "hidden" | "moved";

interface MessageLike {
  readonly deleted?: boolean;
  readonly hidden?: boolean;
  readonly moved_to?: string | null;
}

/** The message's moderation/lifecycle state; `deleted` wins over the rest. */
export function chatMessageState(message: MessageLike): ChatMessageState {
  if (message.deleted === true) return "deleted";
  if (message.moved_to !== null && message.moved_to !== undefined && message.moved_to !== "") {
    return "moved";
  }
  if (message.hidden === true) return "hidden";
  return "visible";
}

const NOTICE_KEYS: Readonly<Record<Exclude<ChatMessageState, "visible">, string>> = {
  deleted: CHAT_I18N_KEYS.messageDeleted,
  hidden: CHAT_I18N_KEYS.messageHidden,
  moved: CHAT_I18N_KEYS.messageMoved,
};

/** The i18n key of the notice a row draws in place of (or above) its body;
 * `null` for an ordinary message. */
export function chatMessageNoticeKey(message: MessageLike): string | null {
  const state = chatMessageState(message);
  return state === "visible" ? null : NOTICE_KEYS[state];
}
