/**
 * How a window of messages is laid out as a messenger draws it: day sections,
 * runs of one sender ("groups"), and where each bubble sits in its run.
 *
 * Pure — no DOM, no React — so the rules a skin draws corners and tails from
 * are tested as data rather than as pixels.
 */
import type { ChatMessage, Conversation } from "../api/types.js";

/** Where a bubble sits in its run of one sender's consecutive messages. */
export type BubblePosition = "single" | "first" | "middle" | "last";

/** A day separator. `dayKey` is the local calendar day, `YYYY-MM-DD`. */
export interface ThreadLayoutDay {
  readonly kind: "day";
  readonly dayKey: string;
  /** Local midnight of that day. */
  readonly date: Date;
}

/** One message, placed. */
export interface ThreadLayoutMessage {
  readonly kind: "message";
  readonly message: ChatMessage;
  /** Written by the reader (never true for a system line or an unknown reader). */
  readonly own: boolean;
  /** A system line is drawn centred and never joins a group. */
  readonly system: boolean;
  readonly position: BubblePosition;
  readonly dayKey: string;
}

export type ThreadLayoutItem = ThreadLayoutDay | ThreadLayoutMessage;

export interface ThreadLayoutOptions {
  /** Two lines further apart than this start a new group. Default 5 minutes. */
  readonly groupGapMs?: number;
}

/** Five minutes: the gap after which a run of one sender reads as a new turn. */
export const DEFAULT_GROUP_GAP_MS: number = 5 * 60 * 1000;

function pad(value: number): string {
  return value < 10 ? `0${String(value)}` : String(value);
}

/** The local calendar day of an instant, as `YYYY-MM-DD`; `""` when unparseable. */
export function dayKeyOf(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const date = new Date(time);
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function midnightOf(iso: string): Date {
  const date = new Date(Date.parse(iso));
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Whether two adjacent lines belong to one run. */
function joins(
  previous: ChatMessage,
  next: ChatMessage,
  gapMs: number
): boolean {
  if (previous.kind === "system" || next.kind === "system") return false;
  if ((previous.sender_id ?? null) !== (next.sender_id ?? null)) return false;
  if (dayKeyOf(previous.created_at) !== dayKeyOf(next.created_at)) return false;
  const gap = Date.parse(next.created_at) - Date.parse(previous.created_at);
  return Number.isFinite(gap) && gap >= 0 && gap <= gapMs;
}

/**
 * The window as day chips and placed messages, oldest first.
 *
 * A message is `first`/`middle`/`last` inside a run of one sender with no
 * longer pause than `groupGapMs` between neighbours and no day boundary; a
 * run of one is `single`. The tail is drawn on `last` and `single`.
 */
export function threadLayout(
  messages: readonly ChatMessage[],
  viewerId: string | null | undefined,
  options?: ThreadLayoutOptions
): ThreadLayoutItem[] {
  const gapMs = options?.groupGapMs ?? DEFAULT_GROUP_GAP_MS;
  const items: ThreadLayoutItem[] = [];
  let lastDay: string | null = null;
  messages.forEach((message, index) => {
    const dayKey = dayKeyOf(message.created_at);
    if (dayKey !== "" && dayKey !== lastDay) {
      items.push({ kind: "day", dayKey, date: midnightOf(message.created_at) });
      lastDay = dayKey;
    }
    const previous = index > 0 ? messages[index - 1] : undefined;
    const next = index < messages.length - 1 ? messages[index + 1] : undefined;
    const joinsPrevious = previous !== undefined && joins(previous, message, gapMs);
    const joinsNext = next !== undefined && joins(message, next, gapMs);
    const position: BubblePosition = joinsPrevious
      ? joinsNext
        ? "middle"
        : "last"
      : joinsNext
        ? "first"
        : "single";
    const system = message.kind === "system";
    items.push({
      kind: "message",
      message,
      own: !system && viewerId != null && message.sender_id === viewerId,
      system,
      position,
      dayKey,
    });
  });
  return items;
}

/** What the reader's own line has reached on the other side. */
export type MessageReceipt = "sent" | "delivered" | "read";

/**
 * The tick state of one of the reader's own messages.
 *
 * `read` once any other participant's read marker has passed it, `delivered`
 * once any other participant's client acknowledged it, `sent` otherwise. A
 * participant who left is still counted: their marker is a fact about what
 * they saw before leaving.
 */
export function messageReceipt(
  message: Pick<ChatMessage, "seq">,
  conversation: Pick<Conversation, "participants"> | undefined,
  viewerId: string | null | undefined
): MessageReceipt {
  const others = (conversation?.participants ?? []).filter(
    (participant) => participant.user_id !== viewerId
  );
  if (others.some((participant) => participant.last_read_seq >= message.seq)) {
    return "read";
  }
  if (
    others.some(
      (participant) => (participant.last_delivered_seq ?? 0) >= message.seq
    )
  ) {
    return "delivered";
  }
  return "sent";
}

/**
 * Which word a day chip says: `today`, `yesterday`, or a date to format.
 * `now` is injected so the rule is tested against a fixed clock.
 */
export function dayLabelKind(
  date: Date,
  now: Date
): "today" | "yesterday" | "this_year" | "older" {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today.getTime() - date.getTime()) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return date.getFullYear() === now.getFullYear() ? "this_year" : "older";
}
