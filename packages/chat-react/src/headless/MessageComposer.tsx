import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  actionAvailable,
  actionBlocked,
  firstBlock,
  matchMandate,
  useMandate,
} from "@stapel/core";
import type { ActionAvailability } from "@stapel/core";
import { useQueryClient } from "@tanstack/react-query";
import { useFileSender, useSendMessage } from "../model/mutations.js";
import type { SendMessageVariables } from "../model/mutations.js";
import { useConfirmed, useOutboxLines } from "../model/outbox.js";
import {
  dropFailedSend,
  prepareSend,
  rowIsMessage,
  sameSendContent,
  useSeed,
} from "../model/sendBook.js";
import { CHAT_DEFAULT_MAX_ATTACHMENTS, CHAT_DEFAULT_MAX_BODY_LENGTH } from "../model/limits.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { attachmentTypeForFile, useAttachmentDraft } from "./useAttachmentDraft.js";
import type {
  AttachmentDraftBag,
  AttachmentUpload,
} from "./useAttachmentDraft.js";

/** Render-prop bag for {@link MessageComposer}. */
export interface MessageComposerBag {
  readonly value: string;
  setValue(next: string): void;
  /**
   * Whether the message can be sent, and — when it cannot — why, as an i18n
   * key a skin renders as TEXT beside the control (`useActionGate`). There is
   * no way to spell "disabled, reason unknown".
   *
   * This is the ENFORCEMENT gate: what `send()` obeys and what a send control
   * switches off by. It is not what a skin prints — see
   * {@link MessageComposerBag.visibleAvailability}.
   */
  readonly availability: ActionAvailability;
  /**
   * The refusal a person has earned the right to READ: `actionAvailable()`
   * while the composer is {@link MessageComposerBag.pristine}, and
   * {@link MessageComposerBag.availability} once they have typed in it or
   * pressed send.
   *
   * A box nobody has touched is not a box that has failed anything. Deriving
   * the caption from "the value is empty" put a validation refusal under an
   * untouched field the instant it was drawn — and again after every
   * successful send, which is the same empty box one tick later.
   */
  readonly visibleAvailability: ActionAvailability;
  /** Nothing has been typed and no send has been attempted since the last
   * reset — the state a freshly drawn and a just-sent composer are both in. */
  readonly pristine: boolean;
  /**
   * THE SENTENCE A COMPOSER THAT WORKS STILL OWES A GUEST — an i18n key, or
   * `null` when there is nothing to say.
   *
   * Not an {@link ActionAvailability}, and that is the whole point of it
   * being a separate field: a guest CAN send. `POST
   * /conversations/{id}/messages/` is `IsAuthenticated` and an issued
   * anonymous identity satisfies that, so blocking the control would refuse
   * something the server accepts — and on a host that mints a guest to open
   * the thread in the first place, it would leave the person in a room they
   * were deliberately let into and cannot speak in.
   *
   * What is true instead is that the identity is a browser-local one. The
   * conversation is reachable from this device and no other until they sign
   * in, and nothing on the screen said so: a walk of a listing page found the
   * CALL control beside this composer stating its refusal in a sentence while
   * the composer — live, enabled, one gesture from a first message — carried
   * none.
   *
   * `member` and `unavailable` answer `null`: the first has an account, and
   * the second is core's "we could not ask", which is not a fact about the
   * person and must not be narrated as one.
   */
  readonly signInHint: string | null;
  readonly isSending: boolean;
  /**
   * Why the message is not sent, for the error dialect; `null` once it is
   * delivered, discarded or on its way again, by whatever control. With
   * `clearOnSubmit` it is about the message this composer sent last,
   * otherwise the error of the text in the box.
   */
  readonly error: unknown;
  /**
   * The pending attachments, or `null` when this composer has no upload seam.
   *
   * `null` is what tells a skin to draw NO attach control at all, and it is
   * deliberately not an empty bag: a paperclip that opens a picker whose files
   * can never be stored is the "visible but does nothing" shape this pair
   * refused attachments over in the first place. A host wires the seam by
   * passing `upload`, and only then does the control exist.
   */
  readonly attachments: AttachmentDraftBag | null;
  /**
   * Send the current value; clears it on success and returns the composer to
   * pristine. While blocked it sends nothing — but the press is an
   * interaction, so the reason becomes visible.
   */
  send(): void;
  /**
   * SEND THESE FILES NOW, as one message of their own. It is in the outbox from
   * this call (`useChatOutbox`), uploads there and is posted once every file is
   * stored, also when the composer is gone by then. `false`: nothing was taken,
   * because there is no upload seam or `body` or the person may not be sent.
   */
  sendFiles?(files: readonly File[], options?: SendFilesOptions): boolean;
  /**
   * Back to an untouched composer: no text, no attachments, pristine. What a
   * skin calls after it used the text for something other than a send (an
   * edit saved through `useEditMessage`).
   */
  reset(): void;
  readonly maxLength: number;
  /**
   * The length the SERVER counts. Python's `len()` over a `str` counts code
   * points, and JavaScript's `String.length` counts UTF-16 code units — so a
   * single emoji is 1 there and 2 here. Counting code points is what keeps
   * the mirror from refusing a message the backend would have accepted.
   */
  readonly length: number;
}

export interface SendFilesOptions {
  /** The text that goes with them, taken over from the box, which is emptied. */
  readonly body?: string;
  /** Force the registry type (a recording is `audio`, whatever its MIME). */
  readonly type?: string;
}

export interface MessageComposerProps {
  conversationId: string;
  maxLength?: number;
  /**
   * WHAT THE BOX ALREADY SAYS when it is first drawn — a question somebody
   * pressed on the way here, not a draft of their own.
   *
   * A listing page's canned questions («Is it still available?») carry their
   * text in router state and had nowhere to put it: the thread opened on an
   * empty composer and the person retyped the sentence they had just chosen.
   * This is where it lands.
   *
   * TWO THINGS IT IS NOT.
   *
   * It is not a controlled value: it seeds the state ONCE, at mount, and a
   * later change to it is ignored. A prop that kept writing into the box
   * would overwrite whatever the person had typed since — at the exact moment
   * a parent re-rendered for an unrelated reason, which is the worst kind of
   * data loss because nothing on screen caused it.
   *
   * And it is not an INTERACTION. `pristine` stays true and `interacted`
   * stays false, so a seeded composer is treated exactly like an empty one
   * that nobody has addressed: no refusal is printed under it, and the first
   * thing the person does with the sentence — editing it or pressing send —
   * is still the first thing they have done. Seeding a box is the product
   * speaking, not the reader.
   */
  initialValue?: string;
  /**
   * HOW BYTES BECOME A KEY — the seam that turns this composer into one that
   * can attach things.
   *
   * Absent, the composer is text-only and `bag.attachments` is `null`. Given,
   * the draft list is live and `send()` posts `payload` beside the body.
   * It is a function rather than an import because uploading needs a CDN
   * runtime and upload rights, which are the HOST's wiring — and because the
   * headless entry of this pair must not pull another pair's client into a
   * bundle that only wanted to read a thread. `/default` supplies
   * `useCdnAttachmentUpload()` for the ordinary case.
   */
  upload?: AttachmentUpload;
  /** The deployment's `STAPEL_CHAT["MAX_ATTACHMENTS"]`. Default 10. */
  maxAttachments?: number;
  /** Called with the persisted message after a successful send. */
  onSent?: (seq: number) => void;
  /** The message this one answers (its id), sent as `reply_to`. */
  replyTo?: string | null;
  /**
   * Empty the box the moment the message is SUBMITTED rather than when the
   * server answers. For a skin that draws the in-flight and failed sends as
   * outgoing lines (`chatQueryKeys.send`): the text lives on in the mutation's
   * variables, so a failure is retried from the line, not lost. Default
   * `false` — the box keeps the text until the row is persisted.
   */
  clearOnSubmit?: boolean;
  /** Called once a message is submitted (before the server answers). */
  onSubmit?: () => void;
  children: (bag: MessageComposerBag) => ReactNode;
}

/**
 * Headless composer over `POST /chat/api/v1/conversations/{id}/messages`.
 * REST, always — the socket's `send` frame refuses with codes that carry no
 * i18n key (`realtime/frames.ts`).
 *
 * ── Two gates, one verdict ────────────────────────────────────────────────
 *
 * `availability` says whether the message can go. `visibleAvailability` says
 * whether a person has done anything that entitles them to be told why it
 * cannot. They carry the SAME block — the visible one simply waits for an
 * interaction — so a skin can never print a reason the send control is not
 * actually obeying.
 *
 * ── One conversation, one box ─────────────────────────────────────────────
 *
 * What is written belongs to the conversation it was written in. Given another
 * `conversationId`, the composer and its children start anew, with or without a `key`: nothing written for one conversation is ever
 * in the box of another.
 */
export function MessageComposer(props: MessageComposerProps): ReactNode {
  const { initialValue: _given, ...rest } = props;
  const seed = useSeed(props.conversationId, props.initialValue);
  return (
    <ConversationBox
      key={props.conversationId}
      {...rest}
      {...(seed !== undefined ? { initialValue: seed } : {})}
    />
  );
}

/** What the box last sent, while it holds the only copy (`clearOnSubmit` off). */
interface BoxSend {
  readonly vars: SendMessageVariables;
  /** The chips it was sent with. */
  readonly items: readonly string[];
  /** The box has been touched since: its next send is another message. */
  edited: boolean;
}

const sameItems = (a: readonly string[], b: readonly string[]): boolean => a.join(" ") === b.join(" ");

function ConversationBox(props: MessageComposerProps): ReactNode {
  // ONCE. `useState`'s initial argument is read on the first render and never
  // again, which is the whole of the rule stated in `initialValue` above.
  const [value, setValue] = useState(props.initialValue ?? "");
  // Typed in, or pressed send — either is a person addressing this field.
  const [interacted, setInteracted] = useState(false);
  const send = useSendMessage(props.conversationId);
  const maxLength = props.maxLength ?? CHAT_DEFAULT_MAX_BODY_LENGTH;
  /**
   * Called UNCONDITIONALLY — a hook behind an `if (props.upload)` is the rule
   * of hooks broken by a prop a parent may change. What the absent seam
   * changes is what is HANDED OUT (`attachments: null` below), not whether the
   * hook runs; the refusal below is never reached, because nothing can feed a
   * draft whose bag was never published.
   */
  const draft = useAttachmentDraft({
    upload:
      props.upload ??
      (() => Promise.reject(new Error("no upload seam is wired on this composer"))),
    ...(props.maxAttachments !== undefined ? { max: props.maxAttachments } : {}),
  });
  const attachments = props.upload === undefined ? null : draft;
  const length = [...value].length;
  const trimmed = value.trim();

  /**
   * WHO IS WRITING — the same axis `<StartDirectChat>` and `<StartCall>` read,
   * split here into the two different things it decides.
   *
   * `anonymous` is a BLOCK, for the reason `<StartDirectChat>` states about
   * the same endpoint family: the POST is `IsAuthenticated`, so a visitor
   * with no identity buys a 401 delivered after the press, which is the one
   * moment a refusal is useless. `guest` is NOT a block — see
   * {@link MessageComposerBag.signInHint} — and neither is `asking`, which is
   * a transient answer about a person who is already standing inside a thread
   * they reached: switching their composer off mid-question would be this
   * component narrating its own network. `unavailable` stays available
   * exactly as it does on every other control here — "we could not ask" is
   * not "you may not", and the server refuses if the guess is wrong.
   */
  const mandate = useMandate();
  const mandateGate = matchMandate<ActionAvailability>(mandate, {
    member: () => actionAvailable(),
    guest: () => actionAvailable(),
    anonymous: () => actionBlocked(CHAT_I18N_KEYS.composerBlockedSignIn),
    asking: () => actionAvailable(),
    unavailable: () => actionAvailable(),
  });
  const signInHint = matchMandate<string | null>(mandate, {
    member: () => null,
    guest: () => CHAT_I18N_KEYS.composerSignIn,
    // Already said, and said as a refusal — a control that is switched off
    // with a reason does not also need a warning about the same fact.
    anonymous: () => null,
    asking: () => null,
    unavailable: () => null,
  });

  const availability: ActionAvailability = firstBlock(
    mandateGate,
    // AN ATTACHMENT IS A MESSAGE. The server's own shape for one is an empty
    // `body` with a non-empty `attachments` — so "there is nothing to send" is
    // false the moment a picture is attached, and a gate that only looked at
    // the text box would refuse the commonest photo message there is.
    trimmed.length === 0 && !(attachments?.hasAttachments ?? false)
      ? actionBlocked(CHAT_I18N_KEYS.composerBlockedEmpty)
      : actionAvailable(),
    length > maxLength
      ? actionBlocked(CHAT_I18N_KEYS.composerBlockedTooLong, { max: maxLength })
      : actionAvailable(),
    // The draft's own two waits — "the bytes are still going" and "one of them
    // failed" — reach the SAME control the text gates do, so there is exactly
    // one verdict about whether this message may go.
    attachments?.settled ?? actionAvailable()
  );

  const box = useRef<BoxSend | null>(null);
  const edit = useCallback((next: string): void => {
    if (box.current !== null) box.current.edited = true;
    setInteracted(true);
    setValue(next);
  }, []);

  const { mutate, isPending } = send;
  const queryClient = useQueryClient();
  const { conversationId } = props;
  /** The message with files this composer sent last, until it sends a text. */
  const [filesKey, setFilesKey] = useState<string | null>(null);
  const latest = props.clearOnSubmit === true ? send.variables : box.current?.vars;
  const latestKey = filesKey ?? latest?.clientMsgId;
  const error: unknown =
    useOutboxLines(conversationId).find(
      (line) => line.status === "failed" && line.variables.clientMsgId === latestKey
    )?.error ?? null;
  const items = useMemo(() => draft.items.map((item) => item.id), [draft.items]);
  const { remove: removeItem } = draft;
  // The text when an answer comes, whichever render it was sent from.
  const written = useRef(value);
  useEffect(() => {
    written.current = value;
  });
  /**
   * The box's message is on the server, and every part of it leaves the box:
   * the files it went with, and the text while it is the text that was sent.
   * What was added or changed since stays, and is the next message. The quote
   * is the host's (`replyTo`), closed in `onSubmit`.
   */
  const delivered = useCallback(
    (clientMsgId: string | undefined): void => {
      const sent = box.current;
      if (sent === null || sent.vars.clientMsgId !== clientMsgId) return;
      box.current = null;
      sent.items.forEach(removeItem);
      const isSent = (text: string): boolean => text.trim() === sent.vars.body;
      setValue((text) => (isSent(text) ? "" : text));
      if (isSent(written.current)) setInteracted(false);
    },
    [removeItem]
  );
  // The thread can show the message when its answer was lost.
  const confirmed = useConfirmed(conversationId);
  useEffect(() => {
    const vars = box.current?.vars;
    const row = vars?.clientMsgId === undefined ? undefined : confirmed.get(vars.clientMsgId);
    if (vars !== undefined && row !== undefined && rowIsMessage(queryClient, conversationId, row, vars)) {
      delivered(vars.clientMsgId);
    }
  }, [queryClient, conversationId, confirmed, delivered]);
  const onSent = props.onSent;
  const onSubmit = props.onSubmit;
  const doSend = useCallback((): void => {
    if (!availability.available) {
      // Pressing send with nothing in the box IS the person asking. The
      // refusal was always there; this is what earns it a place on screen.
      setInteracted(true);
      return;
    }
    if (isPending && props.clearOnSubmit !== true) return;
    setFilesKey(null);
    const keys = attachments?.payload ?? [];
    const descriptors =
      attachments?.items.map(
        (item) => ({
          name: item.name,
          bytes: item.bytes,
          ...(item.descriptor ?? {}),
          key: item.key ?? item.id,
          type: item.type,
        })
      ) ?? [];
    const clearOnSubmit = props.clearOnSubmit === true;
    const replyTo = props.replyTo ?? null;
    const next: SendMessageVariables = {
      body: trimmed,
      ...(keys.length > 0 ? { attachments: keys, descriptors } : {}),
      ...(replyTo !== null ? { replyTo } : {}),
    };
    if (clearOnSubmit) {
      mutate(next, { onSuccess: (message) => onSent?.(message.seq) });
      setValue("");
      // The keys are on a message now; keeping the chips would offer to send
      // the same three photos again.
      attachments?.clear();
      // Back to pristine, not to "empty and therefore invalid": the message
      // went, nothing failed, and the next one has not been written yet.
      setInteracted(false);
    } else {
      // The box keeps what failed, so pressing send again is the retry: the
      // untouched content under the same key. An edited box is another
      // message, and the failed one is replaced by it.
      const last = box.current;
      const again =
        last !== null && !last.edited && sameItems(last.items, items) && sameSendContent(last.vars, next);
      if (last?.vars.clientMsgId !== undefined && !again) {
        dropFailedSend(queryClient, conversationId, last.vars.clientMsgId);
      }
      const key = again ? last.vars.clientMsgId : undefined;
      const vars = prepareSend(queryClient, conversationId, {
        ...next,
        ...(key !== undefined ? { clientMsgId: key } : {}),
      });
      box.current = { vars, items, edited: false };
      mutate(vars, {
        onSuccess: (message) => {
          delivered(vars.clientMsgId);
          onSent?.(message.seq);
        },
      });
    }
    onSubmit?.();
  }, [
    availability.available,
    isPending,
    mutate,
    queryClient,
    conversationId,
    items,
    delivered,
    trimmed,
    onSent,
    onSubmit,
    attachments,
    props.clearOnSubmit,
    props.replyTo,
  ]);

  const { sendFiles: start } = useFileSender(conversationId);
  const { upload, maxAttachments = CHAT_DEFAULT_MAX_ATTACHMENTS } = props;
  const replyTo = props.replyTo ?? null;
  const sendFiles = (files: readonly File[], options: SendFilesOptions = {}): boolean => {
    const body = options.body ?? "";
    if (upload === undefined || files.length === 0) return false;
    if (!mandateGate.available || [...body].length > maxLength) return false;
    setFilesKey(
      start(
        { body: body.trim(), ...(replyTo !== null ? { replyTo } : {}) },
        files
          .slice(0, maxAttachments)
          .map((file) => ({
            file,
            type: options.type ?? attachmentTypeForFile(file),
            recording: options.type === "audio",
          })),
        upload,
        (message) => onSent?.(message.seq)
      )
    );
    if (options.body !== undefined) {
      if (box.current !== null) box.current.edited = true;
      setValue("");
      setInteracted(false);
    }
    onSubmit?.();
    return true;
  };

  const reset = useCallback((): void => {
    if (box.current !== null) box.current.edited = true;
    setValue("");
    attachments?.clear();
    setInteracted(false);
  }, [attachments]);

  return props.children({
    value,
    setValue: edit,
    availability,
    visibleAvailability: interacted ? availability : actionAvailable(),
    pristine: !interacted,
    // NOT gated on `interacted`, unlike the refusal above. A reason for a
    // switched-off control is earned by trying it; a warning about what
    // happens if you DO use a control that works has to arrive before the
    // gesture, or it is an explanation of something already done.
    signInHint,
    isSending: isPending,
    error,
    attachments,
    send: doSend,
    sendFiles,
    reset,
    maxLength,
    length,
  });
}
