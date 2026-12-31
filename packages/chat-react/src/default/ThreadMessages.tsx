/**
 * THE MESSAGES, AS A MESSENGER DRAWS THEM.
 *
 * Day chips (with a floating copy while scrolling), runs of one sender with
 * 2 between lines and 6 between runs, bubbles whose corners and tail say where
 * a line sits in its run, the time and the ticks inline at the end of the last
 * text line, and the unconfirmed messages (`useChatOutbox`) drawn as outgoing
 * bubbles after them.
 *
 * Actions: right-click opens a menu at the pointer, a long press opens the
 * same actions as a sheet, a double click / double tap and a swipe toward the
 * start edge reply.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
  ReactNode,
  RefObject,
} from "react";
import { Dropdown, Flex, Spin } from "antd";
import type { MenuProps } from "antd";
import { STAPEL_UI_KEYS, useErrorDisplay, useT, useTPlural } from "@stapel/core";
import { spacing } from "@stapel/tokens-antd";
import { SkinConfirm, SkinDialog } from "@stapel/tokens-antd/skin";
import type { Attachment, ChatMessage, Conversation, ReplyPreview } from "../api/types.js";
import type { MessageJump } from "../headless/useMessageJump.js";
import { readAttachments, attachmentMedium } from "../model/attachments.js";
import { chatMessageNoticeKey } from "../model/messageState.js";
import { useDeleteMessage } from "../model/moderation.js";
import { chatQuote } from "../model/quotes.js";
import type { ChatQuoteWords } from "../model/quotes.js";
import type { ChatOutboxMessage } from "../model/outbox.js";
import type { ChatPeopleDirectory } from "../model/slots.js";
import { useChatRuntime } from "../model/context.js";
import { systemLineShown } from "../model/systemLines.js";
import {
  dayLabelKind,
  messageReceipt,
  threadLayout,
} from "../model/threadLayout.js";
import type {
  BubblePosition,
  MessageReceipt,
  ThreadLayoutMessage,
} from "../model/threadLayout.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { ChatSkinStyle, CHAT_GEOMETRY, chatClass } from "./chatSkin.js";
import {
  ClockIcon,
  CopyIcon,
  DeleteIcon,
  DoubleCheckIcon,
  CheckIcon,
  EditIcon,
  ErrorIcon,
  ReplyIcon,
  CloseIcon,
  RetryIcon,
} from "./icons.js";
import { captureIsMeaningful } from "./AttachMenu.js";
import { isMediaAttachment, MessageAttachments } from "./MessageAttachments.js";
import { QuoteContent } from "./Quote.js";
import { ErrorAlert } from "./ErrorAlert.js";

export { ChatSkinStyle } from "./chatSkin.js";

/** A line's delivery state as the bubble draws it. */
export type BubbleStatus = "persisted" | "pending" | "failed";

/** What the reader can do to a line, decided by the panel. */
export interface MessageActionHandlers {
  /** Absent when this thread cannot be written in (closed room). */
  readonly onReply?: (message: ChatMessage) => void;
  /** Absent when this thread cannot be written in. */
  readonly onEdit?: (message: ChatMessage) => void;
}

function timeOf(iso: string, locale: string): string {
  const time = Date.parse(iso);
  return Number.isNaN(time)
    ? ""
    : new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(time);
}

function dayLabel(date: Date, locale: string, t: (key: string) => string): string {
  switch (dayLabelKind(date, new Date())) {
    case "today":
      return t(CHAT_I18N_KEYS.threadToday);
    case "yesterday":
      return t(CHAT_I18N_KEYS.threadYesterday);
    case "this_year":
      return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(date);
    case "older":
      return new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(date);
  }
}

/** The time, the edited mark and the ticks; one copy draws, one reserves room. */
function MetaContent(props: {
  readonly time: string;
  readonly edited: boolean;
  readonly own: boolean;
  readonly status: BubbleStatus;
  readonly receipt: MessageReceipt | null;
  /** The invisible copy that reserves room at the end of the text: no names, no ids. */
  readonly ghost?: boolean;
}): ReactElement {
  const t = useT();
  const ghost = props.ghost === true;
  const tick = (() => {
    if (!props.own) return null;
    if (ghost) {
      return props.status === "failed" ? null : <TickSvg>{null}</TickSvg>;
    }
    if (props.status === "pending") {
      return (
        <span role="img" aria-label={t(CHAT_I18N_KEYS.messageSending)} data-testid="chat-message-pending">
          <TickSvg>
            <ClockIcon />
          </TickSvg>
        </span>
      );
    }
    if (props.status === "failed") return null;
    const label =
      props.receipt === "read"
        ? CHAT_I18N_KEYS.messageRead
        : props.receipt === "delivered"
          ? CHAT_I18N_KEYS.messageDelivered
          : CHAT_I18N_KEYS.messageSent;
    return (
      <span
        role="img"
        aria-label={t(label)}
        data-testid="chat-message-receipt"
        data-receipt={props.receipt ?? "sent"}
        style={props.receipt === "read" ? { color: "var(--stapel-brand)" } : undefined}
      >
        <TickSvg>{props.receipt === "sent" ? <CheckIcon /> : <DoubleCheckIcon />}</TickSvg>
      </span>
    );
  })();
  return (
    <>
      {props.edited ? <span>{t(CHAT_I18N_KEYS.messageEdited)}</span> : null}
      <time>{props.time}</time>
      {tick}
    </>
  );
}

function TickSvg(props: { readonly children: ReactNode }): ReactElement {
  return (
    <span
      style={{
        display: "inline-flex",
        width: CHAT_GEOMETRY.ticks,
        height: CHAT_GEOMETRY.ticks,
      }}
    >
      {props.children}
    </span>
  );
}

/**
 * The bubble shrinks to its widest line once its text wraps, so a two-line
 * message does not carry a strip of empty bubble at the end of its short
 * line. The ROW is observed and the bubble is written, so the measurement
 * never decides the size of the thing it measures.
 */
function useShrinkWrap(
  bubble: RefObject<HTMLDivElement | null>,
  text: RefObject<HTMLElement | null>,
  content: string,
  enabled: boolean
): void {
  useLayoutEffect(() => {
    const box = bubble.current;
    const paragraph = text.current;
    if (box === null || paragraph === null) return;
    if (!enabled) {
      // A media bubble's width is its media's: the caption wraps to it.
      box.style.width = "";
      return;
    }
    const fit = (): void => {
      box.style.width = "";
      if (typeof document.createRange !== "function") return;
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      if (typeof range.getClientRects !== "function") return;
      const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0);
      const lines = new Set(rects.map((rect) => Math.round(rect.top)));
      if (lines.size < 2) return;
      const left = Math.min(...rects.map((rect) => rect.left));
      const right = Math.max(...rects.map((rect) => rect.right));
      const chrome =
        box.getBoundingClientRect().width - paragraph.getBoundingClientRect().width;
      box.style.width = `${String(Math.ceil(Math.max(right - left + chrome, quoteNeed(box))))}px`;
    };
    fit();
    const row = box.parentElement;
    if (row === null || typeof ResizeObserver === "undefined") return;
    let width = row.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const next = row.getBoundingClientRect().width;
      if (next === width) return;
      width = next;
      fit();
    });
    observer.observe(row);
    return () => {
      observer.disconnect();
    };
  }, [bubble, text, content, enabled]);
}

/**
 * The width a quote at the top of `box` needs to show its author and line in
 * full (the bubble's max-width still caps it), so shrinking a wrapped reply
 * never cuts its quote short. 0 when there is no quote.
 */
function quoteNeed(box: HTMLElement): number {
  const quote = box.querySelector<HTMLElement>(`.${chatClass.quote}`);
  const body = quote?.querySelector<HTMLElement>(`.${chatClass.quoteBody}`);
  if (quote == null || body == null) return 0;
  const px = (value: string): number => Number.parseFloat(value) || 0;
  const text = Math.max(0, ...Array.from(body.children).map((line) => line.scrollWidth));
  const thumb = quote.querySelector<HTMLElement>(`.${chatClass.quoteThumb}`);
  const quoteStyle = getComputedStyle(quote);
  const boxStyle = getComputedStyle(box);
  return (
    text +
    1 +
    (thumb === null ? 0 : thumb.getBoundingClientRect().width + px(quoteStyle.columnGap)) +
    px(quoteStyle.paddingLeft) +
    px(quoteStyle.paddingRight) +
    px(quoteStyle.borderLeftWidth) +
    px(quoteStyle.borderRightWidth) +
    px(boxStyle.paddingLeft) +
    px(boxStyle.paddingRight)
  );
}

/** Whether every attachment is a picture, a clip or a map — a bubble drawn edge to edge. */
function isMediaOnly(attachments: readonly Attachment[]): boolean {
  return attachments.length > 0 && attachments.every(isMediaAttachment);
}

/** A single file: the bubble's time sits on the size line, at its end. */
function isDocumentOnly(attachments: readonly Attachment[]): boolean {
  return attachments.length === 1 && attachments.every((item) => attachmentMedium(item) === "file");
}

/** A voice note alone: the bubble's time sits on the length's line. */
function isVoiceOnly(attachments: readonly Attachment[]): boolean {
  return attachments.length > 0 && attachments.every((item) => attachmentMedium(item) === "audio");
}

interface BubbleProps {
  readonly message: ChatMessage;
  readonly own: boolean;
  readonly position: BubblePosition;
  readonly status: BubbleStatus;
  readonly receipt: MessageReceipt | null;
  readonly locale: string;
  readonly quoted: ChatMessage | null | undefined;
  readonly quotedName: string | null;
  /** What the reply quotes as the server computed it (`reply_preview`). */
  readonly quotePreview?: ReplyPreview | null;
  /** The original was paged for to the start of the history and is not there. */
  readonly quoteGone?: boolean;
  /** A jump to the original is in progress. */
  readonly quoteBusy?: boolean;
  /** What a quoted system line is worded with. */
  readonly quoteWords?: Pick<ChatQuoteWords, "conversation" | "nameOf">;
  readonly onQuote?: (messageId: string) => void;
  /** Attachments to draw when the row has none of its own yet (a pending send). */
  readonly pendingAttachments?: readonly Partial<Attachment>[];
}

/** One bubble — surface, corners, tail, content and inline meta. */
export function MessageBubble(props: BubbleProps): ReactElement {
  const t = useT();
  const { message, own, position } = props;
  const bubble = useRef<HTMLDivElement | null>(null);
  const text = useRef<HTMLParagraphElement | null>(null);
  const notice = chatMessageNoticeKey(message);
  const attachments = readAttachments(message);
  const drawn =
    attachments.length > 0
      ? attachments
      : readAttachments({ attachments: [...(props.pendingAttachments ?? [])] as Attachment[] });
  const media = notice === null && isMediaOnly(drawn);
  const body = notice !== null ? t(notice) : message.body;
  const hasText = body !== "";
  useShrinkWrap(bubble, text, body, !media);
  const metaOnTile = notice === null && !hasText && isDocumentOnly(drawn);
  const tail = position === "last" || position === "single";
  const time = timeOf(message.created_at, props.locale);
  const metaProps = {
    time,
    edited: message.edited === true && notice === null,
    own,
    status: props.status,
    receipt: props.receipt,
  };
  const meta = <MetaContent {...metaProps} />;
  const classes = [
    chatClass.bubble,
    own ? chatClass.own : chatClass.theirs,
    chatClass.pos(position),
    tail ? chatClass.tail : "",
    media ? chatClass.media : "",
  ]
    .filter((name) => name !== "")
    .join(" ");
  return (
    <div
      ref={bubble}
      className={classes}
      data-testid="chat-bubble"
      data-position={position}
      data-own={String(own)}
      data-status={props.status}
    >
      {message.reply_to != null && message.reply_to !== "" ? (
        <BubbleQuote
          replyTo={message.reply_to}
          quoted={props.quoted}
          name={props.quotedName}
          gone={props.quoteGone === true}
          preview={props.quotePreview ?? null}
          busy={props.quoteBusy === true}
          {...(props.quoteWords !== undefined ? { words: props.quoteWords } : {})}
          {...(props.onQuote !== undefined ? { onQuote: props.onQuote } : {})}
        />
      ) : null}
      {drawn.length > 0 && notice === null ? (
        <MessageAttachments
          message={{ attachments: [...drawn] }}
          unsent={attachments.length === 0}
          {...(media
            ? { maxWidth: CHAT_GEOMETRY.pictureMaxWidth, inBubble: true, captioned: hasText }
            : {})}
          {...(metaOnTile
            ? {
                meta: (
                  <span className={chatClass.metaInline} data-testid="chat-message-meta">
                    {meta}
                  </span>
                ),
              }
            : {})}
        />
      ) : null}
      {hasText ? (
        <p
          ref={text}
          className={chatClass.text}
          style={notice !== null ? { fontStyle: "italic", opacity: 0.8 } : undefined}
        >
          <span data-testid={notice !== null ? "chat-message-notice" : "chat-message-body"}>
            {body}
          </span>
          <span className={chatClass.metaSpacer} aria-hidden="true">
            <MetaContent {...metaProps} ghost />
          </span>
        </p>
      ) : null}
      {metaOnTile ? null : (
      <span
        className={media && !hasText ? `${chatClass.meta} ${chatClass.metaOnMedia}` : chatClass.meta}
        data-testid="chat-message-meta"
        style={
          !hasText && !media && !isVoiceOnly(drawn)
            ? { position: "static", justifyContent: "flex-end" }
            : undefined
        }
      >
        {meta}
      </span>
      )}
    </div>
  );
}

/**
 * The quote at the top of a reply: a control that jumps to the original,
 * unless the original is proven gone — then there is nowhere to go.
 */
function BubbleQuote(props: {
  readonly replyTo: string;
  readonly quoted: ChatMessage | null | undefined;
  readonly name: string | null;
  readonly gone: boolean;
  readonly busy: boolean;
  readonly preview?: ReplyPreview | null;
  readonly words?: Pick<ChatQuoteWords, "conversation" | "nameOf">;
  readonly onQuote?: (messageId: string) => void;
}): ReactElement {
  const quote = chatQuote(props.quoted, { gone: props.gone, preview: props.preview ?? null });
  const author = quote.state === "unloaded" || quote.state === "gone" ? null : props.name;
  const content = (
    <QuoteContent
      quote={quote}
      author={author}
      {...(props.words !== undefined ? { words: props.words } : {})}
    />
  );
  if (quote.state === "gone" || props.onQuote === undefined) {
    return (
      <div className={chatClass.quote} data-clickable="false" data-testid="chat-bubble-quote">
        {content}
      </div>
    );
  }
  const onQuote = props.onQuote;
  return (
    <button
      type="button"
      className={`${chatClass.quote} ${chatClass.focusable}`}
      onClick={(event) => {
        event.stopPropagation();
        onQuote(props.replyTo);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
      }}
      aria-busy={props.busy}
      data-testid="chat-bubble-quote"
      data-analytics="none"
      data-analytics-reason="navigation inside the thread to the quoted line; no business action"
    >
      {content}
    </button>
  );
}

function outboxMessage(
  line: ChatOutboxMessage,
  conversationId: string,
  viewerId: string | null
): ChatMessage {
  return {
    id: `outbox-${line.id}`,
    conversation_id: conversationId,
    seq: Number.MAX_SAFE_INTEGER,
    rev_seq: 0,
    kind: "text",
    body: line.variables.body,
    created_at: new Date(line.submittedAt === 0 ? Date.now() : line.submittedAt).toISOString(),
    sender_id: viewerId,
    reply_to: line.variables.replyTo ?? null,
    attachments: [],
  };
}

/**
 * Takes the line out and keeps the focus in the chat: in the field, or on a
 * touch screen, where that opens the keyboard, on the messages.
 */
function discardAndStay(line: ChatOutboxMessage) {
  return (event: ReactMouseEvent<HTMLElement>): void => {
    const thread = event.currentTarget.closest<HTMLElement>('[data-testid="chat-thread"]');
    line.discard();
    // The list leaves the screen with its last line.
    setTimeout(() => {
      const field = captureIsMeaningful() ? "chat-messages" : "chat-composer-input";
      const target = thread?.querySelector<HTMLElement>(`[data-testid="${field}"]`) ?? thread;
      if (target?.matches("textarea") === false) target.tabIndex = -1;
      target?.focus({ preventScroll: true });
    }, 0);
  };
}

/**
 * Says once for each failure that a message was not sent. Where the composer
 * has already said why, nothing: that is an alert of its own.
 */
function useFailureNote(
  list: { readonly current: HTMLElement | null },
  outbox: readonly ChatOutboxMessage[]
): boolean {
  const [said, setSaid] = useState(false);
  const known = useRef(new Set<string>());
  const failures = outbox
    .filter((line) => line.status === "failed")
    .map((line) => `${line.id} ${String(line.submittedAt)}`)
    .join("\n");
  useEffect(() => {
    if (failures === "") setSaid(false);
    const fresh = failures.split("\n").filter((id) => id !== "" && !known.current.has(id));
    if (fresh.length === 0) return;
    // A region is read out when it changes, not when it appears.
    setSaid(false);
    const timer = setTimeout(() => {
      for (const id of fresh) known.current.add(id);
      const thread = list.current?.closest('[data-testid="chat-thread"]');
      setSaid(thread?.querySelector('[role="alert"]') == null);
    }, 100);
    return () => {
      clearTimeout(timer);
    };
  }, [list, failures]);
  return said;
}

/** For a screen reader only: a point that is in the page and not seen. */
const UNSEEN_PX = 1;
const HIDDEN = { position: "absolute", width: UNSEEN_PX, height: UNSEEN_PX, overflow: "hidden", clipPath: "inset(50%)" } as const;

/** Under a failed line: send again, and discard. */
function FailedLine(props: { readonly line: ChatOutboxMessage }): ReactElement {
  const t = useT();
  const { line } = props;
  return (
    <span className={chatClass.failed} data-testid="chat-outbox-failed">
      <span
        role="img"
        aria-label={t(CHAT_I18N_KEYS.messageFailed)}
        style={{ display: "inline-flex", flex: "none", width: CHAT_GEOMETRY.errorIcon, height: CHAT_GEOMETRY.errorIcon }}
      >
        <ErrorIcon />
      </span>
      <button
        type="button"
        className={`${chatClass.menuItem} ${chatClass.focusable}`}
        style={{ width: "auto", minHeight: 0, padding: "2px 6px", color: "var(--stapel-error)" }}
        onClick={line.retry}
        data-testid="chat-outbox-retry"
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked()"
      >
        <RetryIcon />
        {t(CHAT_I18N_KEYS.messageRetry)}
      </button>
      <button
        type="button"
        className={`${chatClass.menuItem} ${chatClass.focusable}`}
        style={{ width: "auto", minHeight: 0, padding: "2px 6px" }}
        onClick={discardAndStay(line)}
        data-testid="chat-outbox-discard"
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked()"
      >
        {t(CHAT_I18N_KEYS.messageDiscard)}
      </button>
    </span>
  );
}

/** Under a line whose files are on their way: what it waits for, and the way out. */
function UploadingLine(props: { readonly line: ChatOutboxMessage }): ReactElement {
  const t = useT();
  return (
    <span className={chatClass.failed} style={{ color: "var(--stapel-text-muted)" }}>
      <span role="status" data-testid="chat-outbox-uploading">
        {t(CHAT_I18N_KEYS.attachUploading)}
      </span>
      <button
        type="button"
        className={`${chatClass.menuItem} ${chatClass.focusable}`}
        style={{ width: "auto", minHeight: 0, padding: "2px 6px", color: "var(--stapel-link)" }}
        onClick={discardAndStay(props.line)}
        data-testid="chat-outbox-cancel"
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked()"
      >
        <CloseIcon />
        {t(CHAT_I18N_KEYS.messageCancel)}
      </button>
    </span>
  );
}

interface RowGestures {
  readonly onReply: (() => void) | null;
  readonly onMenu: (() => void) | null;
}

/**
 * Touch gestures on a row: long press opens the actions, a swipe toward the
 * start edge past 56 replies, a double tap replies. The row follows the finger
 * and springs back.
 */
function useRowGestures(gestures: RowGestures): {
  readonly offset: number;
  readonly onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onPointerCancel: () => void;
} {
  const [offset, setOffset] = useState(0);
  const start = useRef<{ x: number; y: number; at: number; axis: "x" | "y" | null } | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTap = useRef(0);
  const clearPress = (): void => {
    if (press.current !== null) clearTimeout(press.current);
    press.current = null;
  };
  useEffect(() => clearPress, []);
  return {
    offset,
    onPointerDown: (event) => {
      if (event.pointerType === "mouse") return;
      start.current = { x: event.clientX, y: event.clientY, at: Date.now(), axis: null };
      clearPress();
      if (gestures.onMenu !== null) {
        const open = gestures.onMenu;
        press.current = setTimeout(() => {
          press.current = null;
          start.current = null;
          setOffset(0);
          open();
        }, 500);
      }
    },
    onPointerMove: (event) => {
      const origin = start.current;
      if (origin === null) return;
      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clearPress();
      if (origin.axis === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        origin.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      }
      if (origin.axis === "x" && gestures.onReply !== null) {
        setOffset(Math.max(-CHAT_GEOMETRY.swipeReply * 1.3, Math.min(0, dx)));
      }
    },
    onPointerUp: (event) => {
      const origin = start.current;
      clearPress();
      start.current = null;
      if (origin === null) return;
      const dx = event.clientX - origin.x;
      if (origin.axis === "x" && dx <= -CHAT_GEOMETRY.swipeReply) gestures.onReply?.();
      setOffset(0);
      if (origin.axis === null && Date.now() - origin.at < 250) {
        const now = Date.now();
        if (now - lastTap.current < 300) {
          lastTap.current = 0;
          gestures.onReply?.();
        } else {
          lastTap.current = now;
        }
      }
    },
    onPointerCancel: () => {
      clearPress();
      start.current = null;
      setOffset(0);
    },
  };
}

interface MessageAction {
  readonly key: string;
  readonly label: string;
  readonly icon: ReactElement;
  readonly danger?: boolean;
  readonly run: () => void;
}

function MessageRowView(props: {
  readonly item: ThreadLayoutMessage;
  readonly groupStart: boolean;
  readonly bubble: ReactElement;
  readonly actions: readonly MessageAction[];
  readonly onReply: (() => void) | null;
  readonly testId: string;
  /** Lit as the target of a jump. */
  readonly flash: boolean;
}): ReactElement {
  const t = useT();
  const [sheet, setSheet] = useState(false);
  const gestures = useRowGestures({
    onReply: props.onReply,
    onMenu: props.actions.length > 0 ? () => setSheet(true) : null,
  });
  const items: MenuProps["items"] = props.actions.map((action) => ({
    key: action.key,
    label: action.label,
    icon: <span style={{ display: "inline-flex", width: spacing[4], height: spacing[4] }}>{action.icon}</span>,
    danger: action.danger === true,
  }));
  const run = (key: string): void => {
    props.actions.find((action) => action.key === key)?.run();
  };
  const row = (
    <div
      className={[
        chatClass.row,
        props.item.own ? chatClass.rowOwn : "",
        props.groupStart ? chatClass.rowGroupStart : "",
        props.flash ? chatClass.flash : "",
      ]
        .filter((name) => name !== "")
        .join(" ")}
      style={gestures.offset === 0 ? undefined : { transform: `translateX(${String(gestures.offset)}px)`, transition: "none" }}
      data-testid={props.testId}
      data-message-id={props.item.message.id}
      data-seq={props.item.message.seq}
      data-flash={props.flash ? "true" : undefined}
      onPointerDown={gestures.onPointerDown}
      onPointerMove={gestures.onPointerMove}
      onPointerUp={gestures.onPointerUp}
      onPointerCancel={gestures.onPointerCancel}
      onDoubleClick={(event: ReactMouseEvent) => {
        if (props.onReply === null) return;
        event.preventDefault();
        window.getSelection()?.removeAllRanges();
        props.onReply();
      }}
      data-analytics="none"
      data-analytics-reason="message gestures open the reply or the actions menu; the actions themselves are business actions the host wraps"
    >
      {props.bubble}
    </div>
  );
  if (props.actions.length === 0) return row;
  return (
    <>
      <Dropdown
        trigger={["contextMenu"]}
        menu={{
          items,
          onClick: (info) => {
            run(info.key);
          },
        }}
        data-analytics="none"
        data-analytics-reason="the message actions are business actions the host wraps"
      >
        {row}
      </Dropdown>
      <SkinDialog
        open={sheet}
        onClose={() => {
          setSheet(false);
        }}
        surface="sheet"
        title={t(CHAT_I18N_KEYS.messageMenu)}
        dismissLabel={t(STAPEL_UI_KEYS.dismiss)}
        data-testid="chat-message-sheet"
      >
        <Flex vertical gap={spacing[1]}>
          {props.actions.map((action) => (
            <button
              key={action.key}
              type="button"
              className={`${chatClass.menuItem} ${chatClass.focusable}`}
              style={action.danger === true ? { color: "var(--stapel-error)" } : undefined}
              onClick={() => {
                setSheet(false);
                action.run();
              }}
              data-testid={`chat-message-action-${action.key}`}
              data-analytics="none"
              data-analytics-reason="the message actions are business actions the host wraps"
            >
              {action.icon}
              {action.label}
            </button>
          ))}
        </Flex>
      </SkinDialog>
    </>
  );
}

export interface ThreadMessagesProps extends MessageActionHandlers {
  readonly conversationId: string;
  readonly messages: readonly ChatMessage[];
  readonly conversation: Conversation | undefined;
  readonly viewerId: string | null;
  readonly locale: string;
  readonly directory: ChatPeopleDirectory;
  readonly renderSystemMessage: ((message: ChatMessage) => ReactNode) | undefined;
  /** The jump to a message (from a quote or a link), owned by the panel. */
  readonly jump: MessageJump;
  /** The unconfirmed messages (`useChatOutbox`), drawn after the thread's own. */
  readonly outbox: readonly ChatOutboxMessage[];
}

/** The thread's lines as a messenger draws them. */
export function ThreadMessages(props: ThreadMessagesProps): ReactElement {
  const t = useT();
  const tPlural = useTPlural();
  const { slots } = useChatRuntime();
  const { conversationId, viewerId, locale, directory } = props;
  const list = useRef<HTMLDivElement | null>(null);
  const { outbox } = props;
  const deletion = useDeleteMessage();
  const errorDisplay = useErrorDisplay(CHAT_I18N_KEYS.unknownError);
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  const floating = useFloatingDay(list);
  const failure = useFailureNote(list, outbox);

  const byId = new Map(props.messages.map((message) => [message.id, message]));
  const nameOf = (
    message: ChatMessage | null | undefined,
    preview?: ReplyPreview | null
  ): string | null => {
    const senderId = message != null ? message.sender_id : (preview?.sender_id ?? null);
    if (message == null && preview == null) return null;
    if (viewerId !== null && senderId === viewerId) {
      return t(CHAT_I18N_KEYS.messageYou);
    }
    if (senderId == null) return null;
    return directory.lookup(senderId)?.displayName ?? t(CHAT_I18N_KEYS.personSomeone);
  };
  const personName = (userId: string): string | null =>
    directory.lookup(userId)?.displayName ?? null;
  const quoteWords = { conversation: props.conversation, nameOf: personName };
  const { jump } = props;
  const flash = useJumpArrival(list, jump, props.messages);
  const jumpTo = jump.jump;

  const actionsFor = (message: ChatMessage, own: boolean): MessageAction[] => {
    const actions: MessageAction[] = [];
    const live = chatMessageNoticeKey(message) === null;
    if (!live) return actions;
    if (props.onReply !== undefined) {
      const reply = props.onReply;
      actions.push({
        key: "reply",
        label: t(CHAT_I18N_KEYS.messageReply),
        icon: <ReplyIcon />,
        run: () => {
          reply(message);
        },
      });
    }
    if (message.body !== "" && typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
      actions.push({
        key: "copy",
        label: t(CHAT_I18N_KEYS.messageCopy),
        icon: <CopyIcon />,
        run: () => {
          void navigator.clipboard.writeText(message.body).catch(() => undefined);
        },
      });
    }
    if (own && props.onEdit !== undefined && message.body !== "") {
      const edit = props.onEdit;
      actions.push({
        key: "edit",
        label: t(CHAT_I18N_KEYS.messageEdit),
        icon: <EditIcon />,
        run: () => {
          edit(message);
        },
      });
    }
    if (own) {
      actions.push({
        key: "delete",
        label: t(CHAT_I18N_KEYS.messageDelete),
        icon: <DeleteIcon />,
        danger: true,
        run: () => {
          setDeleting(message);
        },
      });
    }
    return actions;
  };

  const layout = threadLayout(props.messages, viewerId);
  const rendered: ReactElement[] = [];
  let previousOwn: boolean | null = null;
  for (const item of layout) {
    if (item.kind === "day") {
      rendered.push(
        <span
          key={`day-${item.dayKey}`}
          className={chatClass.day}
          data-testid="chat-day"
          data-day={item.dayKey}
        >
          {dayLabel(item.date, locale, t)}
        </span>
      );
      previousOwn = null;
      continue;
    }
    const { message } = item;
    if (item.system) {
      const said =
        props.renderSystemMessage?.(message) ??
        systemLineShown(
          message.body,
          {
            t,
            tPlural,
            conversation: props.conversation,
            nameOf: personName,
          },
          slots.systemLine
        );
      rendered.push(
        <div
          key={message.id}
          className={flash === message.id ? `${chatClass.system} ${chatClass.flash}` : chatClass.system}
          data-testid="chat-message"
          data-message-id={message.id}
          data-seq={message.seq}
          data-flash={flash === message.id ? "true" : undefined}
        >
          <span data-testid="chat-system-body">{said}</span>
        </div>
      );
      previousOwn = null;
      continue;
    }
    const groupStart = item.position === "first" || item.position === "single";
    const quoted = message.reply_to != null ? byId.get(message.reply_to) : undefined;
    const reply = props.onReply;
    rendered.push(
      <MessageRowView
        key={message.id}
        item={item}
        groupStart={groupStart && previousOwn !== null}
        testId="chat-message"
        flash={flash === message.id}
        actions={actionsFor(message, item.own)}
        onReply={
          reply !== undefined && chatMessageNoticeKey(message) === null
            ? () => {
                reply(message);
              }
            : null
        }
        bubble={
          <MessageBubble
            message={message}
            own={item.own}
            position={item.position}
            status="persisted"
            receipt={item.own ? messageReceipt(message, props.conversation, viewerId) : null}
            locale={locale}
            quoted={quoted}
            quotedName={nameOf(quoted, message.reply_preview)}
            quotePreview={message.reply_preview ?? null}
            quoteGone={message.reply_to != null && jump.gone.has(message.reply_to)}
            quoteBusy={jump.phase === "seeking" && jump.target === message.reply_to}
            quoteWords={quoteWords}
            onQuote={jumpTo}
          />
        }
      />
    );
    previousOwn = item.own;
  }

  outbox.forEach((line, index) => {
    const message = outboxMessage(line, conversationId, viewerId);
    const { status } = line;
    const quoted = message.reply_to != null ? byId.get(message.reply_to) : undefined;
    rendered.push(
      <Flex
        key={message.id}
        vertical
        align="flex-end"
        data-testid="chat-outbox"
        data-status={status}
        style={{ marginTop: index === 0 ? CHAT_GEOMETRY.gapBetweenGroups : CHAT_GEOMETRY.gapInGroup }}
      >
        <MessageBubble
          message={message}
          own
          position="single"
          status={status}
          receipt={null}
          locale={locale}
          quoted={quoted}
          quotedName={nameOf(quoted, message.reply_preview)}
          quotePreview={message.reply_preview ?? null}
          quoteGone={message.reply_to != null && jump.gone.has(message.reply_to)}
          quoteBusy={jump.phase === "seeking" && jump.target === message.reply_to}
          quoteWords={quoteWords}
          onQuote={jumpTo}
          pendingAttachments={
            line.variables.descriptors ?? ((line.variables.attachments ?? []) as readonly Partial<Attachment>[])
          }
        />
        {status === "failed" ? <FailedLine line={line} /> : null}
        {line.uploading === true ? <UploadingLine line={line} /> : null}
        {/* No composer to say why (read-only thread): say it on the line. */}
        {status === "failed" && props.onReply === undefined ? (
          <ErrorAlert error={errorDisplay(line.error)} testId="chat-outbox-error" />
        ) : null}
      </Flex>
    );
  });

  return (
    <div ref={list} className={chatClass.list} data-testid="chat-messages">
      <ChatSkinStyle />
      <div
        className={`${chatClass.dayFloat}${floating.visible ? ` ${chatClass.dayFloatOn}` : ""}`}
        aria-hidden="true"
        data-testid="chat-day-float"
      >
        {floating.label === null ? null : <span className={chatClass.day}>{floating.label}</span>}
      </div>
      <JumpNote jump={jump} />
      {rendered}
      <span role="status" style={HIDDEN} data-testid="chat-outbox-announcement">
        {failure ? t(CHAT_I18N_KEYS.messageFailed) : ""}
      </span>
      {deletion.variables?.conversationId === conversationId ? (
        <ErrorAlert error={errorDisplay(deletion.error)} testId="chat-delete-error" />
      ) : null}
      <SkinConfirm
        open={deleting !== null}
        danger
        title={t(CHAT_I18N_KEYS.messageDeleteConfirm)}
        confirmLabel={t(CHAT_I18N_KEYS.messageDelete)}
        confirming={deletion.isPending}
        onCancel={() => {
          setDeleting(null);
        }}
        onConfirm={() => {
          const target = deleting;
          if (target === null) return;
          deletion.mutate(
            { conversationId, messageId: target.id },
            {
              onSettled: () => {
                setDeleting(null);
              },
            }
          );
        }}
        data-testid="chat-message-delete"
      />
    </div>
  );
}

/**
 * The arrival of a jump: once the target row is on screen, scroll it to the
 * middle and light it for {@link CHAT_GEOMETRY.flashMs}. A stop is shown by
 * {@link JumpNote} and cleared after {@link CHAT_GEOMETRY.jumpNoteMs}.
 * Returns the id currently lit.
 */
function useJumpArrival(
  list: RefObject<HTMLDivElement | null>,
  jump: MessageJump,
  messages: readonly ChatMessage[]
): string | null {
  const [lit, setLit] = useState<{ readonly id: string; readonly token: number } | null>(null);
  const { phase, target, token, settle } = jump;
  useEffect(() => {
    if (phase !== "found" || target === null) return;
    const row = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-message-id]") ?? []).find(
      (node) => node.getAttribute("data-message-id") === target
    );
    if (row === undefined) return;
    if (typeof row.scrollIntoView === "function") {
      const still =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    }
    setLit({ id: target, token });
    settle();
  }, [list, phase, target, token, settle, messages]);
  useEffect(() => {
    if (lit === null) return;
    const timer = setTimeout(() => {
      setLit(null);
    }, CHAT_GEOMETRY.flashMs);
    return () => {
      clearTimeout(timer);
    };
  }, [lit]);
  useEffect(() => {
    if (phase !== "missing") return;
    const timer = setTimeout(settle, CHAT_GEOMETRY.jumpNoteMs);
    return () => {
      clearTimeout(timer);
    };
  }, [phase, token, settle]);
  return lit?.id ?? null;
}

/** "Finding the message…" while history is paged, or why the jump stopped. */
function JumpNote(props: { readonly jump: MessageJump }): ReactElement | null {
  const t = useT();
  const { phase, reason } = props.jump;
  if (phase !== "seeking" && phase !== "missing") return null;
  return (
    <div className={chatClass.jump} role="status" aria-live="polite" data-testid="chat-jump" data-phase={phase}>
      <span className={chatClass.day}>
        {phase === "seeking" ? (
          <>
            <Spin size="small" />
            {t(CHAT_I18N_KEYS.jumpSeeking)}
          </>
        ) : (
          t(reason === "gone" ? CHAT_I18N_KEYS.jumpGone : CHAT_I18N_KEYS.jumpFailed)
        )}
      </span>
    </div>
  );
}

/**
 * The floating day chip: while the list scrolls, the day of the topmost
 * visible line is shown pinned at the top, and it fades about a second after
 * scrolling stops. Hidden while that day's own chip is still in view.
 */
function useFloatingDay(list: RefObject<HTMLDivElement | null>): {
  readonly visible: boolean;
  readonly label: string | null;
} {
  const [state, setState] = useState<{ visible: boolean; label: string | null }>({
    visible: false,
    label: null,
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = (): void => {
      const root = list.current;
      if (root === null) return;
      const top = root.getBoundingClientRect().top;
      const scroller = scrollParentTop(root);
      const edge = Math.max(top, scroller);
      const chips = Array.from(root.querySelectorAll<HTMLElement>("[data-testid='chat-day']"));
      let current: HTMLElement | null = null;
      for (const chip of chips) {
        if (chip.getBoundingClientRect().top <= edge + 4) current = chip;
      }
      if (current === null) return;
      setState({ visible: true, label: current.textContent });
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        setState((previous) => ({ ...previous, visible: false }));
      }, 1000);
    };
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll, { capture: true });
      if (timer !== null) clearTimeout(timer);
    };
  }, [list]);
  return state;
}

/** The top edge of the nearest scrolling ancestor, or the viewport's. */
function scrollParentTop(element: HTMLElement): number {
  let node = element.parentElement;
  while (node !== null) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) {
      return node.getBoundingClientRect().top;
    }
    node = node.parentElement;
  }
  return 0;
}
