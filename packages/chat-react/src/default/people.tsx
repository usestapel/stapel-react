/**
 * WHO A THREAD IS WITH — the skin half of the people seam (`model/slots.ts`).
 *
 * A `ConversationResponse` has no title and names nobody: it carries a kind,
 * a clock and a list of participant IDS. The row used to render the kind,
 * which is how a seller came to see ten rows all headed "Direct message".
 * Names live in `@stapel/profiles-react`, a PEER of this pair that must never
 * be imported here, so the container hands them in through the runtime and
 * this file renders whatever came back — including "we could not name them",
 * out loud, when nothing did.
 *
 * ONE BATCH FOR THE WHOLE LIST. `<PeopleScope>` is mounted ONCE around the
 * rows with every id the page is about to draw, never once per row, so a host
 * wiring `useProfilesBatch` pays one request for an inbox.
 */
import type { ReactElement, ReactNode } from "react";
import { Avatar, theme as antdTheme } from "antd";
import { useIdentityTint } from "@stapel/tokens-antd/skin";
import { useT } from "@stapel/core";
import type { TranslateFn } from "@stapel/core";
import { spacing } from "@stapel/tokens-antd";
import type { Conversation } from "../api/types.js";
import { useChatRuntime } from "../model/context.js";
import { noPeopleSlot } from "../model/slots.js";
import type { ChatPeopleDirectory } from "../model/slots.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { readSystemMarker } from "../model/systemLines.js";

/**
 * The OTHER people in a conversation, in wire order.
 *
 * With no viewer id nothing can be subtracted — a list that was never told
 * who is reading it names everybody rather than guessing which one to hide.
 */
export function counterpartyIds(
  conversation: Conversation,
  viewerId: string | null
): readonly string[] {
  const participants = conversation.participants ?? [];
  const others =
    viewerId === null
      ? participants
      : participants.filter((participant) => participant.user_id !== viewerId);
  return others.map((participant) => participant.user_id);
}

/**
 * EVERYBODY in a thread, the reader included — the id set a THREAD needs.
 *
 * The header names the other side and so asks for {@link counterpartyIds};
 * the transcript is about all of them. A system line records a departure as
 * `chat.participant.left:<user_id>`, and the leaver is the reader themselves
 * whenever they open a thread they left by id — a scope that had subtracted
 * the viewer would answer "the other person" about the person reading it.
 */
export function threadPeopleIds(
  conversation: Conversation | undefined
): readonly string[] {
  return (conversation?.participants ?? []).map((participant) => participant.user_id);
}

/**
 * {@link conversationPeopleIds} plus whoever a row's system line is about — a
 * participant its code names, the reader included, as in the thread.
 */
export function inboxPeopleIds(
  conversations: readonly Conversation[],
  viewerId: string | null
): readonly string[] {
  const seen = new Set(conversationPeopleIds(conversations, viewerId));
  for (const conversation of conversations) {
    const argument = readSystemMarker(conversation.last_message?.body ?? "")?.argument;
    if (argument != null && threadPeopleIds(conversation).includes(argument)) {
      seen.add(argument);
    }
  }
  return [...seen];
}

/** Every id a page of rows will need, de-duplicated, in first-seen order. */
export function conversationPeopleIds(
  conversations: readonly Conversation[],
  viewerId: string | null
): readonly string[] {
  const seen = new Set<string>();
  for (const conversation of conversations) {
    for (const id of counterpartyIds(conversation, viewerId)) seen.add(id);
  }
  return [...seen];
}

/**
 * Resolve a page of ids through the host's seam — or, with no seam, through
 * the directory that answers "nobody, and I am not pretending otherwise".
 */
export function PeopleScope(props: {
  readonly userIds: readonly string[];
  readonly children: (directory: ChatPeopleDirectory) => ReactNode;
}): ReactElement {
  const runtime = useChatRuntime();
  const People = runtime.slots.people ?? noPeopleSlot;
  return <People userIds={props.userIds}>{props.children}</People>;
}

/**
 * What to CALL this thread's other side.
 *
 * A support case is named by its kind, because there is no person on the far
 * end to name — an operator queue is the product, not a correspondent. Every
 * other kind is named by the people in it, and when the directory has no
 * answer the sentence says exactly that instead of falling back to a label
 * that looks deliberate.
 */
export function useCounterpartyLabel(
  conversation: Conversation,
  viewerId: string | null,
  directory: ChatPeopleDirectory
): string {
  const t = useT();
  return counterpartyLabel(conversation, viewerId, directory, t);
}

/**
 * The pure half of {@link useCounterpartyLabel}, with `t` handed in.
 *
 * It exists because the inbox's search filter has to compare against the SAME
 * words the row draws, and a hook cannot be called once per row inside a
 * filter — a second copy of these rules, kept in step by hand, is how a
 * search stops finding the name that is visibly on the screen.
 */
export function counterpartyLabel(
  conversation: Conversation,
  viewerId: string | null,
  directory: ChatPeopleDirectory,
  t: TranslateFn
): string {
  if (conversation.kind === "support") return t(CHAT_I18N_KEYS.kindSupport);
  const ids = counterpartyIds(conversation, viewerId);
  if (ids.length === 0) return t(CHAT_I18N_KEYS.personUnnamed);
  const names = ids.map((id) => directory.lookup(id)?.displayName ?? null);
  const known = names.filter((name): name is string => name !== null);
  if (known.length === names.length) return known.join(", ");
  if (directory.pending) return t(CHAT_I18N_KEYS.personLoading);
  // Some are known and some are not: name the ones we have and say the rest
  // are missing, rather than silently shortening the room.
  return [...known, t(CHAT_I18N_KEYS.personUnnamed)].join(", ");
}

/** A head-and-shoulders outline in `currentColor` — the house icon convention. */
function PersonGlyph(): ReactElement {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.8 19.5a7.2 7.2 0 0 1 14.4 0" />
    </svg>
  );
}

/**
 * The counterparty's avatar: their picture when the host resolved one, their
 * initial when it resolved a name only, and a neutral glyph when it resolved
 * nothing — never an initial invented from an id.
 */
export function CounterpartyAvatar(props: {
  readonly conversation: Conversation;
  readonly viewerId: string | null;
  readonly directory: ChatPeopleDirectory;
  readonly label: string;
  readonly size?: number;
}): ReactElement {
  const { token } = antdTheme.useToken();
  const ids = counterpartyIds(props.conversation, props.viewerId);
  const person = ids.length === 1 ? props.directory.lookup(ids[0] ?? "") : null;
  const url = person?.avatarUrl ?? null;
  const initial = person === null ? "" : [...person.displayName][0] ?? "";
  const size = props.size ?? spacing[7];
  /* THE SAME DISC THE REST OF THE FLEET DRAWS.
     Three other surfaces draw a person — a result card's seller line, the
     seller page and the listing page's seller block — and all three go
     through `@stapel/profiles-react`'s `<PersonAvatar>`, which this package
     may not import. So the decision lives in the bridge both depend on
     (`identityTint`), and the inbox reads it rather than inventing a second
     answer: one person wearing two colours on one screen is worse than the
     flat grey both had.

     Keyed on the counterparty's ID and not on their name, so a rename does
     not repaint them — and only when there IS exactly one of them, which is
     the same condition the initial is drawn under. */
  const tint = useIdentityTint(ids.length === 1 ? (ids[0] ?? "") : "");
  const named = initial !== "";
  return (
    <Avatar
      size={size}
      shape="circle"
      // The name is already beside it in text; a second announcement of the
      // same word is noise to a screen reader.
      aria-hidden="true"
      data-testid="chat-row-avatar"
      data-avatar={url !== null ? "photo" : named ? "initial" : "unknown"}
      {...(named && url === null ? { "data-tint": tint.family } : {})}
      style={{
        /* Both colours on the node and out of ONE call, because antd's
           `<Avatar>` paints its own background and its own text colour: a
           disc that stated only one of the two would be a chosen colour
           against a derived one, which is the shape of a contrast claim that
           passes a gate and fails on the glass.

           The UNKNOWN arm keeps the neutral fill it had. It is deliberately
           not tinted: a colour is an identity, and there is nobody to
           identify — the glyph says "this deployment could not name them".
           Its fill is translucent, so it has no fixed ratio to claim, and
           nothing here claims one. */
        ...(named && url === null
          ? {
              background: tint.background,
              color: tint.color,
              // The edge, so a pale disc on a pale row is a disc. antd
              // reserves this 1px as transparent already, so nothing moves.
              border: `1px solid ${tint.border}`,
            }
          : { background: token.colorFillQuaternary, color: token.colorTextSecondary }),
        flex: "0 0 auto",
      }}
      {...(url !== null ? { src: url } : {})}
    >
      {url === null ? (named ? initial.toUpperCase() : <PersonGlyph />) : null}
    </Avatar>
  );
}
