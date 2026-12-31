/**
 * THE LINE A CALL LEAVES IN A CONVERSATION, in words.
 *
 * stapel-video writes it as a code (`calls/thread.py`): `video.call.missed`,
 * `video.call.declined`, `video.call.ended:<seconds>`. The words are this
 * package's, because the codes are.
 *
 * The argument type is the part of a chat's system line this needs, so the
 * function fits `@stapel/chat-react`'s `slots.systemLine` by structure; neither
 * package imports the other.
 */
import type { TranslateFn } from "@stapel/core";
import { VIDEO_I18N_KEYS } from "../i18n/keys.js";
import { formatCallClock } from "./calls.js";

/** A system line split at its first colon, and the engine to word it with. */
export interface VideoSystemLine {
  /** `video.call.ended` */
  readonly marker: string;
  /** `188`, or `null`. */
  readonly argument: string | null;
  readonly t: TranslateFn;
}

/**
 * The words for one of the call's three codes; `null` for any other, and where
 * the engine has no words for the key (this package's bundles not registered).
 */
export function videoSystemLine(line: VideoSystemLine): string | null {
  const { marker, argument, t } = line;
  // A missing key comes back as itself.
  const said = (key: string): string | null => {
    const words = t(key);
    return words === key ? null : words;
  };
  if (marker === "video.call.missed") return said(VIDEO_I18N_KEYS.callLineMissed);
  if (marker === "video.call.declined") return said(VIDEO_I18N_KEYS.callLineDeclined);
  if (marker !== "video.call.ended") return null;
  const ended = said(VIDEO_I18N_KEYS.callStateEnded);
  // No clock rather than a wrong one where the talk time is not a number.
  return ended !== null && argument !== null && /^\d+$/.test(argument)
    ? `${ended} · ${formatCallClock(Number(argument))}`
    : ended;
}
