/**
 * THE COMPOSER — attach disc · pill with the send disc inside · mic outside.
 *
 * The mic shows while the field is empty, nothing is staged and nothing is
 * being edited; the send disc takes its place inside the pill as soon as there
 * is something to send. Above the row, in this order: the reply / edit strip,
 * the staged attachments, the voice hint. Keys follow `@stapel/core/dom`'s
 * composer keymap: on a hardware keyboard Enter sends and Ctrl/⌘/Shift+Enter
 * break the line at the caret; a touch-only device with its on-screen keyboard
 * up keeps Enter as a new line; an IME mid-composition is never sent.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { Input, Typography } from "antd";
import { useActionGate, useErrorDisplay, useT } from "@stapel/core";
import { handleComposerKeyDown } from "@stapel/core/dom";
import type { ChatMessage } from "../api/types.js";
import type { MessageComposerBag } from "../headless/MessageComposer.js";
import { useEditMessage } from "../model/moderation.js";
import { chatQuote } from "../model/quotes.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { CHAT_GEOMETRY, chatClass } from "./chatSkin.js";
import { AttachmentChips } from "./ComposeAttachments.js";
import { QuoteContent } from "./Quote.js";
import { ErrorAlert } from "./ErrorAlert.js";
import { ChatSkinStyle } from "./chatSkin.js";
import { CloseIcon, EditIcon, ReplyIcon, SendIcon } from "./icons.js";

/**
 * The strip above the row. Replying, it shows the quote exactly as the sent
 * reply will (thumbnail, author, one line); editing, it says so over the text.
 */
function ContextStrip(props: {
  readonly mode: "reply" | "edit";
  readonly message: ChatMessage;
  readonly name: string | null;
  readonly onClose: () => void;
}): ReactElement {
  const t = useT();
  const { message } = props;
  const author = props.name ?? t(CHAT_I18N_KEYS.personSomeone);
  return (
    <div
      className={chatClass.strip}
      role="group"
      aria-label={
        props.mode === "edit"
          ? t(CHAT_I18N_KEYS.composerEditing)
          : t(CHAT_I18N_KEYS.composerReplyTo, { name: author })
      }
      data-testid={`chat-composer-${props.mode}`}
    >
      <span style={{ display: "inline-flex", width: CHAT_GEOMETRY.discIcon, height: CHAT_GEOMETRY.discIcon, color: "var(--stapel-brand)" }}>
        {props.mode === "edit" ? <EditIcon /> : <ReplyIcon />}
      </span>
      <span className={chatClass.stripBar} aria-hidden="true" />
      {props.mode === "edit" ? (
        <span className={chatClass.quoteBody}>
          <span className={chatClass.quoteAuthor}>{t(CHAT_I18N_KEYS.composerEditing)}</span>
          <span className={chatClass.quoteLine}>{message.body}</span>
        </span>
      ) : (
        <QuoteContent quote={chatQuote(message)} author={author} />
      )}
      <button
        type="button"
        className={`${chatClass.menuItem} ${chatClass.focusable}`}
        style={{ width: CHAT_GEOMETRY.stripClose, minHeight: CHAT_GEOMETRY.stripClose, height: CHAT_GEOMETRY.stripClose, padding: 0, justifyContent: "center", borderRadius: "50%", flex: "none" }}
        aria-label={t(props.mode === "edit" ? CHAT_I18N_KEYS.composerCancelEdit : CHAT_I18N_KEYS.composerCancelReply)}
        onClick={props.onClose}
        data-testid={`chat-composer-${props.mode}-close`}
        data-analytics="none"
        data-analytics-reason="dismisses the reply or edit context; no business action"
      >
        <CloseIcon />
      </button>
    </div>
  );
}

export interface PillComposerProps {
  readonly bag: MessageComposerBag;
  readonly conversationId: string;
  readonly replyTo: ChatMessage | null;
  readonly replyName: string | null;
  readonly editing: ChatMessage | null;
  readonly onCloseContext: () => void;
  readonly errorNode: ReactNode;
  /** The attach disc (and its menu), or null when this thread cannot attach. */
  readonly attach: ReactNode;
  /**
   * The mic, or null when voice is off. Called with whether it may show now;
   * the slot collapses with a fade when it may not.
   */
  readonly mic: ((visible: boolean) => ReactNode) | null;
  /** Replaces the pill while a recording is on screen. */
  readonly recording: ReactNode;
  /** A one-line hint above the row (the voice gesture hint). */
  readonly hint: ReactNode;
}

/** The composition. The headless bag decides; this draws. */
export function PillComposer(props: PillComposerProps): ReactElement {
  const t = useT();
  const { bag, editing } = props;
  const gate = useActionGate(bag.availability);
  const earned = useActionGate(bag.visibleAvailability);
  const edit = useEditMessage();
  const errorDisplay = useErrorDisplay(CHAT_I18N_KEYS.unknownError);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const [seeded, setSeeded] = useState<string | null>(null);

  // Entering edit mode puts the message's text in the box once.
  const { setValue, reset } = bag;
  useEffect(() => {
    if (editing === null) {
      setSeeded(null);
      return;
    }
    if (seeded === editing.id) return;
    setSeeded(editing.id);
    setValue(editing.body);
    field.current?.focus();
  }, [editing, seeded, setValue]);

  useEffect(() => {
    if (props.replyTo !== null) field.current?.focus();
  }, [props.replyTo]);

  const hasContent = bag.value.trim() !== "" || (bag.attachments?.hasAttachments ?? false);
  const showMic = props.mic !== null && !hasContent && editing === null;

  const submit = (): void => {
    if (editing !== null) {
      const body = bag.value.trim();
      if (!bag.availability.available || body === "") {
        bag.send();
        return;
      }
      if (body === editing.body) {
        reset();
        props.onCloseContext();
        return;
      }
      edit.mutate(
        { conversationId: props.conversationId, messageId: editing.id, body },
        {
          onSuccess: () => {
            reset();
            props.onCloseContext();
          },
        }
      );
      return;
    }
    bag.send();
  };

  const near = bag.length > bag.maxLength * 0.8;
  const sendLabel =
    editing !== null
      ? t(CHAT_I18N_KEYS.composerSave)
      : bag.isSending
        ? t(CHAT_I18N_KEYS.composerSending)
        : t(CHAT_I18N_KEYS.composerSend);

  return (
    <div className={chatClass.composer} data-testid="chat-composer">
      <ChatSkinStyle />
      {props.errorNode}
      {editing !== null && edit.variables?.messageId === editing.id ? (
        <ErrorAlert error={errorDisplay(edit.error)} />
      ) : null}
      {editing !== null ? (
        <ContextStrip mode="edit" message={editing} name={null} onClose={() => {
          reset();
          props.onCloseContext();
        }} />
      ) : props.replyTo !== null ? (
        <ContextStrip
          mode="reply"
          message={props.replyTo}
          name={props.replyName}
          onClose={props.onCloseContext}
        />
      ) : null}
      {bag.attachments === null ? null : <AttachmentChips draft={bag.attachments} />}
      {props.hint}
      <div className={chatClass.composerRow}>
        {/* A recording owns the row: the bar runs from the start edge to the mic. */}
        {props.recording == null ? props.attach : null}
        {props.recording ?? (
          <div className={chatClass.pill} data-testid="chat-composer-pill">
            <Input.TextArea
              ref={(instance) => {
                field.current = instance?.resizableTextArea?.textArea ?? null;
              }}
              className={chatClass.pillInput}
              value={bag.value}
              onChange={(event) => {
                bag.setValue(event.target.value);
              }}
              onKeyDown={(event) => {
                handleComposerKeyDown(event, { onSend: submit, onChange: setValue });
              }}
              placeholder={t(CHAT_I18N_KEYS.composerPlaceholder)}
              aria-label={t(CHAT_I18N_KEYS.composerPlaceholder)}
              autoSize={{ minRows: 1, maxRows: 5 }}
              data-testid="chat-composer-input"
              data-pristine={String(bag.pristine)}
              data-analytics="none"
              data-analytics-reason="business action — host app wraps with its own tracked()"
            />
            {hasContent || editing !== null ? (
              <button
                type="button"
                className={`${chatClass.send} ${chatClass.focusable}`}
                disabled={gate.disabled || edit.isPending}
                aria-label={sendLabel}
                aria-describedby={earned.reason ? "chat-composer-blocked" : undefined}
                onClick={submit}
                data-testid="chat-composer-send"
                data-analytics="none"
                data-analytics-reason="business action — host app wraps with its own tracked()"
              >
                <SendIcon />
              </button>
            ) : null}
          </div>
        )}
        {props.mic === null ? null : (
          <div
            className={`${chatClass.micSlot}${showMic || props.recording !== null ? "" : ` ${chatClass.micSlotHidden}`}`}
            aria-hidden={showMic || props.recording !== null ? undefined : true}
          >
            {props.mic(showMic || props.recording !== null)}
          </div>
        )}
      </div>
      {earned.reason ? (
        <Typography.Text type="secondary" id="chat-composer-blocked" data-testid="chat-composer-blocked">
          {earned.reason}
        </Typography.Text>
      ) : null}
      {bag.signInHint === null ? null : (
        <Typography.Text type="secondary" data-testid="chat-composer-sign-in">
          {t(bag.signInHint)}
        </Typography.Text>
      )}
      {near ? (
        <Typography.Text
          type={bag.length > bag.maxLength ? "danger" : "secondary"}
          style={{ alignSelf: "flex-end" }}
          data-testid="chat-composer-count"
        >
          {`${String(bag.length)}/${String(bag.maxLength)}`}
        </Typography.Text>
      ) : null}
    </div>
  );
}
