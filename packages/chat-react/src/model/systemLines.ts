/**
 * THE SYSTEM LINES THIS MODULE ITSELF WRITES — machine vocabulary turned into
 * a sentence.
 *
 * ── What a system line is on the wire ─────────────────────────────────────
 *
 * A `system` message carries no author (`sender_id: null`) and its body is a
 * MARKER, not prose: `chat.participant.left:<user_id>`,
 * `video.call.ended:188`. stapel-chat writes those markers and deliberately
 * owns no words for them — `STAPEL_CHAT["SYSTEM_LINE_LABELS"]` is empty out
 * of the box, and the id after the colon is there precisely so a client can
 * name the person without the backend inventing a sentence in a language it
 * does not own.
 *
 * ── The table this file keeps, and the one it must never grow into ────────
 *
 * {@link CHAT_SYSTEM_LINE_LABELS} holds the markers **stapel-chat writes** and
 * nothing else. `video.call.ended:188` is @stapel/video-react's vocabulary
 * and is worded through the HOST's `slots.systemLine` (that package exports
 * `videoSystemLine` for it): a chat renderer carrying a table of
 * other modules' event names would be a copy going stale from the day it was
 * written, and this pair may not import those modules to keep it fresh. Chat's
 * own markers are the one case where none of that applies — this package and
 * the module that emits them ship as a pair, so the words belong here.
 *
 * ── Splitting on the FIRST colon ──────────────────────────────────────────
 *
 * A marker name never contains a colon; the argument may be anything (a uuid,
 * a number, words). So the first colon separates them, and a body with no
 * colon at all is a marker with no argument rather than a parse failure.
 */
import type { TranslateFn } from "@stapel/core";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import type { ChatSystemLine, ChatSystemLineSlot } from "./slots.js";

/** A person left the thread. The argument is their user id. */
export const CHAT_MARKER_PARTICIPANT_LEFT = "chat.participant.left";

/**
 * The markers this module writes, keyed to the sentence that says them. The
 * whole rule, as a table — the shape `STAPEL_CHAT["SYSTEM_LINE_LABELS"]` has
 * on the server, with i18n keys in place of a deployment's literal strings.
 */
/** A room was closed by `<actor id>` (stapel-chat 0.15.0). */
export const CHAT_MARKER_ROOM_CLOSED = "chat.room.closed";
/** A room was reopened by `<actor id>` (stapel-chat 0.15.0). */
export const CHAT_MARKER_ROOM_REOPENED = "chat.room.reopened";

export const CHAT_SYSTEM_LINE_LABELS: Readonly<Record<string, string>> = {
  [CHAT_MARKER_PARTICIPANT_LEFT]: CHAT_I18N_KEYS.systemParticipantLeft,
  [CHAT_MARKER_ROOM_CLOSED]: CHAT_I18N_KEYS.systemRoomClosed,
  [CHAT_MARKER_ROOM_REOPENED]: CHAT_I18N_KEYS.systemRoomReopened,
};

/** A table's entry for `key`, its own only: `constructor` is nobody's marker. */
export function ownEntry<V>(
  table: Readonly<Record<string, V>>,
  key: string
): V | undefined {
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
}

const reported = new WeakSet<object>();

/** Each slot's first failure is printed; the rest of the list would repeat it. */
function reportSlot(slot: object, error: unknown): void {
  if (reported.has(slot)) return;
  reported.add(slot);
  console.error("@stapel/chat-react: a host's slot gave no words", error);
}

/**
 * A host slot's answer as words, or `null`. A throw, or an answer that is not a
 * string, costs one line its words rather than the reader the whole screen.
 */
export function hostWords<A>(
  slot: ((asked: A) => unknown) | undefined,
  asked: A
): string | null {
  if (slot === undefined) return null;
  let said: unknown;
  try {
    said = slot(asked);
  } catch (error) {
    reportSlot(slot, error);
    return null;
  }
  if (typeof said === "string") return said === "" ? null : said;
  if (said !== null && said !== undefined) {
    reportSlot(slot, new TypeError(`a slot answers with a string, not ${typeof said}`));
  }
  return null;
}

/** A system body split into its marker and its argument. */
export interface ChatSystemMarker {
  /** The dotted name — `chat.participant.left`. */
  readonly marker: string;
  /** Whatever followed the first colon, or `null` when nothing did. */
  readonly argument: string | null;
}

/**
 * Read a system message's body as a marker.
 *
 * `null` for a body that is not one — an empty line, or a deployment that put
 * real prose in a system message. Nothing is inferred from the shape beyond
 * the colon: a marker this build has never heard of still parses, and it is
 * {@link systemLineText} that declines to invent a sentence for it.
 */
export function readSystemMarker(body: string): ChatSystemMarker | null {
  const trimmed = typeof body === "string" ? body.trim() : "";
  if (trimmed === "") return null;
  const colon = trimmed.indexOf(":");
  if (colon < 0) return { marker: trimmed, argument: null };
  return {
    marker: trimmed.slice(0, colon),
    argument: trimmed.slice(colon + 1) || null,
  };
}

/**
 * The sentence for one of THIS module's system lines, already localized — or
 * `null` when the line is not one of them.
 *
 * `null` is the answer that matters: it is what keeps a marker belonging to
 * another module (or to a future stapel-chat) free for the host's own words,
 * and no sentence of this module's is said over somebody else's vocabulary.
 *
 * `nameOf` resolves the argument to a display name through whatever the host
 * wired (`model/slots.ts`); `null` from it means this deployment cannot name
 * that person, and the sentence says "the other person" rather than printing
 * a uuid at a reader.
 */
export function systemLineText(
  body: string,
  t: TranslateFn,
  nameOf: (userId: string) => string | null
): string | null {
  const parsed = readSystemMarker(body);
  if (parsed === null) return null;
  const key = ownEntry(CHAT_SYSTEM_LINE_LABELS, parsed.marker);
  if (key === undefined) return null;
  const name =
    (parsed.argument === null ? null : nameOf(parsed.argument)) ??
    t(CHAT_I18N_KEYS.personSomeone);
  return t(key, { name });
}

/**
 * The words of a system line, for the thread and the inbox row alike: the
 * host's own ({@link ChatSystemLineSlot}), then this module's, then `null`.
 */
export function systemLineWords(
  body: string,
  context: Pick<ChatSystemLine, "t" | "tPlural" | "conversation" | "nameOf">,
  host: ChatSystemLineSlot | undefined
): string | null {
  const parsed = readSystemMarker(body);
  if (parsed === null) return null;
  const own = hostWords(host, { ...context, ...parsed, body });
  if (own !== null) return own;
  return systemLineText(body, context.t, (userId) => context.nameOf(userId));
}

/**
 * A code, read off the whole trimmed body: a name of two or more parts
 * (`video.call.ended`, `order_paid`, `ORDER_PAID`), then optionally a colon and
 * an argument that does not begin with a space. Anything else is prose.
 */
const CODE_SHAPE =
  /^[a-z][a-zA-Z0-9]*(?:[._-][a-zA-Z0-9]+)+(?::(?:\S.*)?)?$|^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+(?::(?:\S.*)?)?$/s;

/**
 * What a person reads for a system line: {@link systemLineWords}, and where
 * nobody words it, "System message" for a code (and for an empty body) or the
 * body for prose — as written, or as `prose` draws it.
 */
export function systemLineShown(
  body: string,
  context: Parameters<typeof systemLineWords>[1],
  host: ChatSystemLineSlot | undefined,
  prose: (body: string) => string = (written) => written
): string {
  const said = systemLineWords(body, context, host);
  if (said !== null) return said;
  const trimmed = body.trim();
  return trimmed === "" || CODE_SHAPE.test(trimmed)
    ? context.t(CHAT_I18N_KEYS.listPreviewSystem)
    : prose(body);
}
