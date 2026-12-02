/**
 * `<ConversationThreadPanel/>` — the default skin for one thread: the messages,
 * the "show earlier" control, a live/polling indicator, and the composer.
 *
 * The transport indicator is the ONLY place a person is told how freshness
 * arrives, and it is a label, never a behaviour: nothing else on this screen
 * branches on it. That is the seam holding — the same component renders a
 * socket-fed thread and a polled one.
 */
import { fontSize, spacing } from "@stapel/tokens-antd";
import { useMemo } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { Button, Card, Empty, Flex, Input, Space, Spin, Typography } from "antd";
import {
  isLoadReady,
  matchList,
  useActionGate,
  useErrorDisplay,
  useI18n,
  useT,
} from "@stapel/core";
import type { ChatMessage, Conversation } from "../api/types.js";
import { ConversationThread } from "../headless/ConversationThread.js";
import { MessageComposer } from "../headless/MessageComposer.js";
import { useChatNotifications } from "../model/notifications.js";
import { useConversation } from "../model/queries.js";
import { systemLineText } from "../model/systemLines.js";
import { chatMessageNoticeKey } from "../model/messageState.js";
import { conversationWriteNoticeKey } from "../model/rooms.js";
import type { ChatPeopleDirectory } from "../model/slots.js";
import type {
  AttachmentDraftBag,
  AttachmentUpload,
} from "../headless/useAttachmentDraft.js";
import { readAttachments } from "../model/attachments.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { AttachButton, AttachmentChips, VoiceAttachButton } from "./ComposeAttachments.js";
import type { VoiceComposeOptions } from "./ComposeAttachments.js";
import { MessageAttachments } from "./MessageAttachments.js";
import { ErrorAlert } from "./ErrorAlert.js";
import { TransportTag } from "./TransportTag.js";
import { ChatSkinTheme } from "./theme.js";
import { ThreadActionsMenu } from "./ThreadActionsMenu.js";
import { ChatNotificationsPrompt } from "./ChatNotificationsPrompt.js";
import { PresenceLine } from "./PresenceLine.js";
import { SubjectCard } from "./subjectCard.js";
import {
  CounterpartyAvatar,
  PeopleScope,
  counterpartyIds,
  threadPeopleIds,
  useCounterpartyLabel,
} from "./people.js";

export interface ConversationThreadPanelProps {
  conversationId: string;
  /**
   * The reader, when the host knows them — used to align their own lines, to
   * name the OTHER side in the header, and to tell report/block which person
   * they are about. Absent, every message is rendered the same way rather
   * than guessed at.
   */
  viewerId?: string | null;
  limit?: number;
  maxLength?: number;
  /**
   * Offer browser notifications for messages that arrive while this tab is
   * hidden, and ask for the permission at the first message exchanged.
   * Default `true`; `false` turns the whole offer off for deployments that do
   * not want it, rather than leaving a skin to hide the prompt.
   */
  notifications?: boolean;
  /**
   * Extra controls in the thread header, beside the transport tag and the
   * actions menu — `<StartCallButton>` is what this exists for.
   *
   * A SLOT and not a built-in call button, deliberately: calling lives in
   * `@stapel/video-react` and a deployment without stapel-video must not grow
   * a control that 404s. The slot is given the counterparty's id where there
   * is exactly ONE (a direct thread), and `null` in a group — a call is
   * between two people, and a "call" button on a five-person thread would be
   * a promise this fleet's call surface does not make.
   */
  renderHeaderActions?: (context: ThreadHeaderActionsContext) => ReactNode;
  /**
   * SAY WHAT A SYSTEM LINE MEANS.
   *
   * A system message's body is written by whichever module wrote the line,
   * for a reader that does not exist yet: the call surface posts
   * `video.call.ended:188`, and this panel printed exactly that at a person,
   * under a "system message" label, in every language. The pair cannot do
   * better on its own — the vocabulary belongs to the module that emitted the
   * line (and to the deployment that installed it), and a chat renderer that
   * grew a table of other modules' event names would be a copy going stale
   * from the day it was written.
   *
   * So the host, which knows which modules it installed, is handed the row
   * and draws the sentence: "Call · 3:08". Called only for `kind: "system"`,
   * and in place of the body — a host returning `undefined` or `null` for a
   * line it does not recognise gets the body back, which is what every host
   * gets today.
   */
  renderSystemMessage?: (message: ChatMessage) => ReactNode;
  /**
   * The reader LEFT this conversation (stapel-chat 0.8.5) and the `204` has
   * landed: the row is already out of the inbox cache and this screen is
   * showing a thread that is no longer on their list.
   *
   * A panel cannot unmount itself, and the route is the host's — so this is
   * where a thread SCREEN navigates back to the inbox.
   * `<ConversationSplitPanel/>` needs no wiring: it owns which thread its
   * right pane shows and closes it on its own.
   */
  onLeft?: (conversationId: string) => void;
  /**
   * WHAT THE COMPOSER ALREADY SAYS on the first paint of this thread — the
   * question somebody chose on the way here.
   *
   * `@stapel/listings-react` 0.30.0 put four canned questions above the
   * contact control («Is it still available?»), and the press carried its text
   * in the router's own state because there was nowhere on this side to put
   * it: the thread opened on an empty box and the person retyped the sentence
   * they had just picked. This is the landing place.
   *
   * Seeded ONCE, at mount, and never an interaction — see
   * `<MessageComposer initialValue>`, which states both rules and is what this
   * forwards to. Nothing is sent: the person still reads it, edits it and
   * presses send.
   */
  initialText?: string;
  /**
   * ATTACHMENTS, wired. Absent, this thread is text-only and no attach control
   * is drawn at all — see `MessageComposerBag.attachments` for why the absence
   * is a `null` bag rather than a switched-off paperclip.
   *
   * The ordinary value is `useCdnAttachmentUpload()` from this same subpath,
   * called by the HOST inside a `<CdnProvider>`. It is a prop and not a hook
   * this panel calls itself because a component cannot conditionally read a
   * runtime that may not be mounted: a deployment that does not carry
   * stapel-cdn has to be able to render this panel unchanged.
   */
  upload?: AttachmentUpload;
  /** The deployment's `STAPEL_CHAT["MAX_ATTACHMENTS"]`. Default 10. */
  maxAttachments?: number;
  /**
   * A MICROPHONE beside the pickers. `true` for the defaults (two minutes,
   * press-to-toggle), or the options. Needs {@link upload} — the recording
   * goes through the same seam as a photo, as an `audio` attachment — and
   * draws nothing without it, for the reason the pickers draw nothing: a
   * control over bytes that can never be stored is the "visible but does
   * nothing" shape this pair refuses. Behind a prop rather than implied by
   * `upload` because a microphone in a thread is a product decision, not a
   * consequence of being able to attach a file. Its sentences come from
   * `@stapel/cdn-react`'s bundle, which a host that wired `upload` already
   * registers.
   */
  voice?: boolean | VoiceComposeOptions;
}

/** What the header-actions slot is told. */
export interface ThreadHeaderActionsContext {
  readonly conversationId: string;
  /** The one other person, or `null` for a group or an unknown reader. */
  readonly counterpartyId: string | null;
  readonly viewerId: string | null;
}

/** A stable empty list — a fresh `[]` per render would re-run a host's batch. */
const NO_PEOPLE: readonly string[] = [];

/**
 * WHO this is with, WHAT it is about, and the two verbs a conversation needs.
 *
 * The conversation row is read here (`useConversation`) rather than demanded
 * from the host: it carries the participants, the subject, and the server's
 * own `stream_key`/`socket_path`, and it is the same cache entry the inbox
 * and "message the seller" already seed. A failed read costs the header, not
 * the thread — the messages are the screen, and they have their own arm.
 */
function ThreadHeader(props: {
  readonly conversation: Conversation | undefined;
  readonly viewerId: string | null;
  readonly directory: ChatPeopleDirectory;
  readonly conversationId: string;
  readonly transportTag: ReactNode;
  readonly renderHeaderActions:
    | ((context: ThreadHeaderActionsContext) => ReactNode)
    | undefined;
  readonly onLeft: ((conversationId: string) => void) | undefined;
}): ReactElement {
  const t = useT();
  const { conversation, viewerId } = props;
  // With no row there is nobody to name and nothing to be wrong about: the
  // screen keeps its plain title rather than announcing a failure that is
  // the header's, not the person's.
  const fallback = t(CHAT_I18N_KEYS.listTitle);
  const others = conversation === undefined ? [] : counterpartyIds(conversation, viewerId);
  return (
    <Flex
      justify="space-between"
      align="center"
      wrap="wrap"
      gap={spacing[2]}
      style={{ marginBottom: spacing[3] }}
    >
      <Flex align="center" gap={spacing[3]} style={{ minWidth: 0 }}>
        {conversation !== undefined ? (
          <CounterpartyAvatar
            conversation={conversation}
            viewerId={viewerId}
            directory={props.directory}
            label={fallback}
          />
        ) : null}
        {/* The name, and UNDER it the one sentence that is actually about
            the other person. It is deliberately not a tag beside the title:
            the tag slot on the right belongs to this client's own transport,
            and the two facts sharing one control is the defect. */}
        <Flex vertical gap={0} style={{ minWidth: 0 }}>
          <Typography.Title
            level={4}
            style={{ margin: 0, minWidth: 0 }}
            data-testid="chat-thread-title"
          >
            {conversation === undefined ? (
              fallback
            ) : (
              <ThreadTitle
                conversation={conversation}
                viewerId={viewerId}
                directory={props.directory}
              />
            )}
          </Typography.Title>
          <PresenceLine conversation={conversation} viewerId={viewerId} />
        </Flex>
      </Flex>
      <Flex align="center" gap={spacing[2]}>
        {/* When the socket is not carrying this thread, the label says WHY —
            a degraded transport that renders as a plain "refreshing every few
            seconds" is the thing that made this pair's broken handshake look
            like a design decision for months. */}
        {/* The host's own controls first: a call button belongs beside the
            name, before the overflow menu, because it is the second thing a
            person does in a thread and the menu is the fifth. */}
        {/* `?? null`, and not a `SlotPlaceholder`: an EMPTY header-actions
            slot is the correct, common state, not a hole somebody forgot to
            fill. Calling lives in another package, and a deployment without
            stapel-video installed is supposed to have exactly the header it
            had before — a dashed "renderHeaderActions" region in every such
            app would be this pair advertising a feature the deployment does
            not have. */}
        {props.renderHeaderActions?.({
          conversationId: props.conversationId,
          counterpartyId: others.length === 1 ? (others[0] ?? null) : null,
          viewerId,
        }) ?? null}
        {props.transportTag}
        <ThreadActionsMenu
          conversationId={props.conversationId}
          counterpartyId={others.length === 1 ? (others[0] ?? null) : null}
          viewerId={viewerId}
          {...(props.onLeft !== undefined ? { onLeft: props.onLeft } : {})}
        />
      </Flex>
    </Flex>
  );
}

/** Split out so the label hook is called from a component, not a branch. */
function ThreadTitle(props: {
  readonly conversation: Conversation;
  readonly viewerId: string | null;
  readonly directory: ChatPeopleDirectory;
}): ReactElement {
  const label = useCounterpartyLabel(
    props.conversation,
    props.viewerId,
    props.directory
  );
  return <>{label}</>;
}

function MessageRow(props: {
  message: ChatMessage;
  viewerId: string | null | undefined;
  locale: string;
  directory: ChatPeopleDirectory;
  renderSystemMessage:
    | ((message: ChatMessage) => ReactNode)
    | undefined;
}): ReactElement {
  const t = useT();
  const { message, viewerId, locale, directory } = props;
  const isSystem = message.kind === "system";
  // WHO SAYS WHAT A SYSTEM LINE MEANS — three answers, in this order.
  //
  // The HOST first: it knows which modules it installed, so its sentence wins
  // over anything guessed here. `undefined` and `null` both mean "not mine".
  //
  // Then THIS PAIR's own table, for the markers stapel-chat itself writes
  // (`chat.participant.left:<uuid>` — `model/systemLines.ts`). Those are the
  // one vocabulary this package is entitled to translate: the module that
  // emits them ships as its pair, and it deliberately owns no words for them.
  //
  // Then the body, the machine string this panel has always printed, which is
  // still the honest answer for a marker nobody here can read.
  const said =
    (isSystem ? props.renderSystemMessage?.(message) : undefined) ??
    (isSystem
      ? systemLineText(message.body, t, (userId) =>
          directory.lookup(userId)?.displayName ?? null
        )
      : undefined);
  const isOwn =
    !isSystem && viewerId != null && message.sender_id === viewerId;
  const attachments = readAttachments(message);
  // A deleted, hidden or moved row says so instead of drawing an empty
  // bubble; a moderator still reading a hidden original sees it under the note.
  const notice = isSystem ? null : chatMessageNoticeKey(message);
  const bubble: CSSProperties = {
    alignSelf: isOwn ? "flex-end" : "flex-start",
    maxWidth: "42rem",
  };
  const stamp = Number.isNaN(Date.parse(message.created_at))
    ? ""
    : new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(
        Date.parse(message.created_at)
      );
  return (
    <div style={bubble} data-testid="chat-message" data-seq={message.seq}>
      {isSystem ? (
        <Typography.Text type="secondary">
          {t(CHAT_I18N_KEYS.threadSystem)}
        </Typography.Text>
      ) : null}
      {/* NO empty paragraph for an attachment-only message. The server's shape
          for "a photo, with nothing said" is an empty `body` beside a
          non-empty `attachments`, and a bubble that printed a blank line above
          the picture would be drawing the absence of words as if it were
          words. A TOMBSTONE keeps its paragraph: its emptiness is the point. */}
      {notice !== null ? (
        <Typography.Text type="secondary" italic data-testid="chat-message-notice">
          {t(notice)}
        </Typography.Text>
      ) : null}
      {notice !== null && message.body === "" ? null : said === undefined &&
        message.body === "" &&
        attachments.length > 0 ? null : (
        <Typography.Paragraph
          style={{ marginBottom: 0 }}
          {...(isSystem ? { "data-testid": "chat-system-body" } : {})}
        >
          {said ?? message.body}
        </Typography.Paragraph>
      )}
      {attachments.length === 0 ? null : (
        <div style={{ marginTop: spacing[2] }}>
          <MessageAttachments message={message} />
        </div>
      )}
      <Typography.Text type="secondary" style={{ fontSize: fontSize.xs.fontSize }}>
        {stamp}
      </Typography.Text>
    </div>
  );
}

function Composer(props: {
  conversationId: string;
  maxLength: number | undefined;
  initialText: string | undefined;
  upload: AttachmentUpload | undefined;
  maxAttachments: number | undefined;
  voice: boolean | VoiceComposeOptions | undefined;
}): ReactElement {
  const t = useT();
  const errorDisplay = useErrorDisplay(CHAT_I18N_KEYS.unknownError);
  return (
    <MessageComposer
      conversationId={props.conversationId}
      {...(props.maxLength !== undefined ? { maxLength: props.maxLength } : {})}
      {...(props.upload !== undefined ? { upload: props.upload } : {})}
      {...(props.maxAttachments !== undefined
        ? { maxAttachments: props.maxAttachments }
        : {})}
      {...(props.initialText !== undefined
        ? { initialValue: props.initialText }
        : {})}
    >
      {(bag) => (
        <ComposerBody
          value={bag.value}
          setValue={bag.setValue}
          isSending={bag.isSending}
          send={bag.send}
          maxLength={bag.maxLength}
          length={bag.length}
          availability={bag.availability}
          visibleAvailability={bag.visibleAvailability}
          pristine={bag.pristine}
          signInHint={bag.signInHint}
          attachments={bag.attachments}
          voice={props.voice}
          errorNode={<ErrorAlert error={errorDisplay(bag.error)} />}
          t={t}
        />
      )}
    </MessageComposer>
  );
}

/** Split out so `useActionGate` is called from a component, not a callback. */
function ComposerBody(props: {
  value: string;
  setValue: (next: string) => void;
  isSending: boolean;
  send: () => void;
  maxLength: number;
  length: number;
  availability: Parameters<typeof useActionGate>[0];
  visibleAvailability: Parameters<typeof useActionGate>[0];
  pristine: boolean;
  signInHint: string | null;
  attachments: AttachmentDraftBag | null;
  voice: boolean | VoiceComposeOptions | undefined;
  errorNode: ReactElement | null;
  t: (key: string, params?: Readonly<Record<string, unknown>>) => string;
}): ReactElement {
  // Two readings of the same verdict: `gate` switches the control off,
  // `earned` decides whether the reason is on screen. An untouched box has
  // failed nothing, so it stays neutral — a disabled send button is not an
  // error state, and after a successful send the composer is untouched again.
  const gate = useActionGate(props.availability);
  const earned = useActionGate(props.visibleAvailability);
  const { t } = props;
  return (
    <Space orientation="vertical" style={{ width: "100%" }}>
      {props.errorNode}
      {/* ABOVE the field, not below it. A chip that appeared under the send
          row would push the button somebody is reaching for down the screen
          on every pick — the layout jump this whole wave is about, on the
          compose side. */}
      {props.attachments === null ? null : (
        <AttachmentChips draft={props.attachments} />
      )}
      <Input.TextArea
        value={props.value}
        onChange={(event) => props.setValue(event.target.value)}
        /* Enter SENDS (D35). On a hardware keyboard Enter in a message box is
           "send" in every messenger a person has met; without this the walker
           typed, hit Enter, and watched the draft sit in the field with a
           newline in it. Shift+Enter keeps the newline — the same split every
           desktop messenger draws — and a phone's soft keyboard is untouched:
           its return key inserts the newline without a keydown this handler
           acts on being distinguishable, and the send button sits beside the
           field either way. `isComposing` guards an IME mid-composition,
           where Enter commits the candidate and must never post it. `send()`
           enforces the same gate the button obeys, so Enter can never post
           what the button refuses — and pressing it over an empty box asks
           the question, which is what puts the reason on screen. */
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey) return;
          if (event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (props.isSending) return;
          props.send();
        }}
        placeholder={t(CHAT_I18N_KEYS.composerPlaceholder)}
        autoSize={{ minRows: 2, maxRows: 6 }}
        data-testid="chat-composer-input"
        /* Measurable neutrality: an untouched box carries no validation
           state, so a suite asserts the absence rather than a colour. */
        data-pristine={String(props.pristine)}
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked()"
      />
      <Flex align="center" gap={spacing[3]} wrap="wrap">
        {props.attachments === null ? null : (
          <>
            <AttachButton draft={props.attachments} kind="media" />
            <AttachButton draft={props.attachments} kind="file" />
            {props.voice === undefined || props.voice === false ? null : (
              <VoiceAttachButton
                draft={props.attachments}
                {...(props.voice === true ? {} : { options: props.voice })}
              />
            )}
          </>
        )}
        <Button
          type="primary"
          disabled={gate.disabled}
          loading={props.isSending}
          onClick={props.send}
          data-testid="chat-composer-send"
          data-analytics="none"
          data-analytics-reason="business action — host app wraps with its own tracked()"
        >
          {props.isSending
            ? t(CHAT_I18N_KEYS.composerSending)
            : t(CHAT_I18N_KEYS.composerSend)}
        </Button>
        {/* A switched-off control states its reason as TEXT: a disabled
            button takes no pointer events, so a tooltip would be a reason
            nobody can read. From the EARNED gate, so a composer nobody has
            written in yet says nothing at all. */}
        {earned.reason ? (
          <Typography.Text type="secondary" data-testid="chat-composer-blocked">
            {earned.reason}
          </Typography.Text>
        ) : null}
        {/* A control that WORKS and carries a consequence states it too, in
            the same place and the same voice as a refusal — see
            `MessageComposerBag.signInHint`. Unconditional on interaction: a
            warning that waits for the gesture it is warning about arrives
            after the fact. It is never both this and a reason above, because
            the one mandate arm that blocks is the one arm that has no hint. */}
        {props.signInHint === null ? null : (
          <Typography.Text type="secondary" data-testid="chat-composer-sign-in">
            {t(props.signInHint)}
          </Typography.Text>
        )}
        <Typography.Text type="secondary" style={{ marginLeft: "auto" }}>
          {`${props.length}/${props.maxLength}`}
        </Typography.Text>
      </Flex>
    </Space>
  );
}

export function ConversationThreadPanel(
  props: ConversationThreadPanelProps
): ReactElement {
  const t = useT();
  const { locale } = useI18n();
  const errorDisplay = useErrorDisplay(CHAT_I18N_KEYS.unknownError);
  // The row behind the header. Its failure is deliberately NOT surfaced: a
  // header that could not be built must not take the messages down with it.
  const conversation = useConversation(props.conversationId).data;
  // A closed room, or one this reader may read but not post in, gets a
  // sentence where the composer would be (stapel-chat 0.15.0).
  const writeNotice = conversationWriteNoticeKey(conversation);
  const viewerId = props.viewerId ?? null;
  const subject = conversation?.subject ?? null;
  const notifications = props.notifications ?? true;
  // A stable list — a fresh `[]` (or a fresh `map`) per render would re-run a
  // host's `useProfilesBatch` on every keystroke in the composer.
  const peopleIds = useMemo(
    () => (conversation === undefined ? NO_PEOPLE : threadPeopleIds(conversation)),
    [conversation]
  );

  // A notification for a message that arrived while this tab was behind
  // something else. It spends a permission somebody granted and asks for
  // nothing itself — the asking is `<ChatNotificationsPrompt/>` below, at a
  // moment that has earned the question.
  const onSignal = useChatNotifications({
    viewerId,
    enabled: notifications,
    copy: (signal) => {
      const body = signal.message.body.trim();
      if (body === "") return null; // an attachment-only line names nothing yet
      return { title: t(CHAT_I18N_KEYS.notifyFrom), body };
    },
  });

  return (
    <ConversationThread
      conversationId={props.conversationId}
      {...(conversation !== undefined ? { conversation } : {})}
      {...(props.limit !== undefined ? { limit: props.limit } : {})}
      {...(notifications ? { onSignal } : {})}
    >
      {({
        state,
        hasOlder,
        isLoadingOlder,
        loadOlder,
        refetch,
        transport,
        degraded,
        status,
        lastSeq,
      }) => (
        <ChatSkinTheme>
          <Card data-testid="chat-thread">
          {/* ONE BATCH FOR THE WHOLE SCREEN. The scope wraps the header AND
              the transcript because both name people: the header names the
              other side, and a system line names whoever left
              (`chat.participant.left:<uuid>`) — which is the READER when they
              open a thread they left by id, so the scope is every participant
              and not only the counterparties. Two scopes would be two batches
              for one screen. */}
          <PeopleScope userIds={peopleIds}>
            {(directory) => (
              <>
          {/* The header WRAPS, and the tag's own text wraps inside it. The
              degradation copy is a full sentence ("Live messages stopped —
              sign in again to get them back"), and in a nowrap row at 390px it
              had nowhere to go: the flex line could not shrink below its
              content, so the header pushed the card sideways and the one thing
              on this screen a person can ACT on was the part that went off the
              edge. Mobile first is not a width the desktop layout survives —
              it is the width the layout is decided at. */}
              <ThreadHeader
                conversation={conversation}
                viewerId={viewerId}
                directory={directory}
                conversationId={props.conversationId}
                renderHeaderActions={props.renderHeaderActions}
                onLeft={props.onLeft}
                transportTag={
                  <TransportTag
                    transport={transport}
                    degraded={degraded}
                    status={status}
                  />
                }
              />

          {/* WHAT THIS IS ABOUT, pinned. A thread with a subject shows the
              subject owner's own card; a thread without one shows nothing,
              which is exactly the difference between the two threads a
              subject-widened `direct_key` can produce for the same pair. */}
          {subject !== null ? (
            <SubjectCard subject={subject} conversationId={props.conversationId} />
          ) : null}

          {/* The ask, at the first message exchanged — never on arrival.
              `denied` is terminal, so a prompt on page load spends the only
              chance this product gets. */}
          {notifications ? (
            <ChatNotificationsPrompt lastSeq={lastSeq} ready={isLoadReady(state)} />
          ) : null}

          {matchList(state, {
            loading: () => <Spin />,
            failed: (error) => (
              <div data-testid="chat-thread-error">
                <ErrorAlert error={errorDisplay(error)} />
                <Button
                  style={{ marginTop: spacing[3] }}
                  onClick={refetch}
                  data-analytics="none"
                  data-analytics-reason="recovery affordance for a failed read — host app wraps with its own tracked()"
                >
                  {t(CHAT_I18N_KEYS.threadRetry)}
                </Button>
              </div>
            ),
            empty: () => (
              <Empty
                data-testid="chat-thread-empty"
                description={t(
                  subject === null
                    ? CHAT_I18N_KEYS.threadEmpty
                    : CHAT_I18N_KEYS.threadEmptySubject
                )}
              />
            ),
            ready: (messages) => (
              <Space orientation="vertical" style={{ width: "100%" }}>
                {hasOlder ? (
                  <Button
                    loading={isLoadingOlder}
                    onClick={loadOlder}
                    data-testid="chat-thread-older"
                    data-analytics="none"
                    data-analytics-reason="business action — host app wraps with its own tracked()"
                  >
                    {t(CHAT_I18N_KEYS.threadLoadOlder)}
                  </Button>
                ) : (
                  <Typography.Text type="secondary">
                    {t(CHAT_I18N_KEYS.threadBeginning)}
                  </Typography.Text>
                )}
                <Flex vertical gap={spacing[2]} style={{ width: "100%" }}>
                  {messages.map((message) => (
                    <MessageRow
                      key={message.id}
                      message={message}
                      viewerId={props.viewerId}
                      locale={locale}
                      directory={directory}
                      renderSystemMessage={props.renderSystemMessage}
                    />
                  ))}
                </Flex>
              </Space>
            ),
          })}
              </>
            )}
          </PeopleScope>

          <div style={{ marginTop: spacing[4] }}>
            {writeNotice !== null ? (
              <Typography.Text type="secondary" data-testid="chat-composer-closed">
                {t(writeNotice)}
              </Typography.Text>
            ) : (
              <Composer
                conversationId={props.conversationId}
                maxLength={props.maxLength}
                initialText={props.initialText}
                upload={props.upload}
                maxAttachments={props.maxAttachments}
                voice={props.voice}
              />
            )}
          </div>
          </Card>
        </ChatSkinTheme>
      )}
    </ConversationThread>
  );
}
