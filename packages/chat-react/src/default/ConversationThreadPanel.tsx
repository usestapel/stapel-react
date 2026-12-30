/**
 * `<ConversationThreadPanel/>` — the default skin for one thread: the messages,
 * the "show earlier" control, a live/polling indicator, and the composer.
 *
 * The transport indicator is the ONLY place a person is told how freshness
 * arrives, and it is a label, never a behaviour: nothing else on this screen
 * branches on it. That is the seam holding — the same component renders a
 * socket-fed thread and a polled one.
 */
import { spacing } from "@stapel/tokens-antd";
import { useEffect, useMemo, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { Button, Card, Empty, Flex, Space, Spin, Typography } from "antd";
import {
  isLoadReady,
  matchList,
  useErrorDisplay,
  useI18n,
  useT,
} from "@stapel/core";
import type { ChatMessage, Conversation } from "../api/types.js";
import { ConversationThread } from "../headless/ConversationThread.js";
import { MessageComposer } from "../headless/MessageComposer.js";
import { useMessageJump } from "../headless/useMessageJump.js";
import { useChatOutbox } from "../model/outbox.js";
import { ChatPersonContext, useKnownPerson, useSeed } from "../model/sendBook.js";
import { useChatNotifications } from "../model/notifications.js";
import { useConversation } from "../model/queries.js";
import { conversationWriteNoticeKey } from "../model/rooms.js";
import type { ChatPeopleDirectory } from "../model/slots.js";
import type {
  AttachmentUpload,
} from "../headless/useAttachmentDraft.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { DEFAULT_VOICE_MAX_MS } from "./ComposeAttachments.js";
import { defaultImageEditor, ThreadComposer } from "./ThreadComposer.js";
import type { ChatLocationOptions, ImageEditorSlot } from "./ThreadComposer.js";
import { ChatMapProvider } from "./LocationTile.js";
import type { ChatMapOptions } from "../model/maps.js";
import type { VoiceComposeOptions } from "./ComposeAttachments.js";
import { ThreadMessages } from "./ThreadMessages.js";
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
  /**
   * Sharing a location — the deployment's `LOCATION_ATTACHMENTS`
   * (stapel-chat 0.16.0), `true` or the options. The attach menu offers it
   * only while `@stapel/permissions-react`'s host is mounted, so the ask
   * always shows its rationale first.
   */
  location?: boolean | ChatLocationOptions;
  /** The static map behind a shared point (tiles, attribution, zoom, external link). */
  map?: ChatMapOptions;
  /**
   * The image editor in the picture preview: an Edit button opens it in place
   * of the picture and it hands back the edited blob (and its own edit
   * record). Default: `@stapel/image/editor`, loaded when Edit is first
   * pressed. `null`: no Edit button.
   */
  renderImageEditor?: ImageEditorSlot | null;
  /**
   * Open the thread ON this message — the target of a link to it. Once the
   * thread loads, older pages are loaded until the message is there (bounded;
   * a stop is stated, not silent), then it is scrolled to the middle and
   * flashed. The same in every conversation kind, with or without a subject.
   * A new value jumps again.
   */
  focusMessageId?: string | null;
}

/** What the header-actions slot is told. */
export interface ThreadHeaderActionsContext {
  readonly conversationId: string;
  /** The one other person, or `null` for a group or an unknown reader. */
  readonly counterpartyId: string | null;
  readonly viewerId: string | null;
}

/** No map overrides. */
const NO_MAP_OPTIONS: ChatMapOptions = {};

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

function Composer(props: {
  conversationId: string;
  maxLength: number | undefined;
  initialText: string | undefined;
  upload: AttachmentUpload | undefined;
  maxAttachments: number | undefined;
  voice: boolean | VoiceComposeOptions | undefined;
  location: boolean | ChatLocationOptions | undefined;
  renderImageEditor: ImageEditorSlot | null | undefined;
  replyTo: ChatMessage | null;
  replyName: string | null;
  editing: ChatMessage | null;
  onCloseContext: () => void;
}): ReactElement {
  const errorDisplay = useErrorDisplay(CHAT_I18N_KEYS.unknownError);
  return (
    <MessageComposer
      conversationId={props.conversationId}
      clearOnSubmit
      replyTo={props.replyTo?.id ?? null}
      onSubmit={props.onCloseContext}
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
        <ThreadComposer
          bag={bag}
          common={{
            conversationId: props.conversationId,
            replyTo: props.replyTo,
            replyName: props.replyName,
            editing: props.editing,
            onCloseContext: props.onCloseContext,
            errorNode: <ErrorAlert error={errorDisplay(bag.error)} />,
          }}
          conversationId={props.conversationId}
          replyToId={props.replyTo?.id ?? null}
          voiceMaxMs={
            bag.attachments === null || props.voice === undefined || props.voice === false
              ? null
              : ((props.voice === true ? undefined : props.voice.maxMs) ?? DEFAULT_VOICE_MAX_MS)
          }
          location={
            props.location === undefined || props.location === false
              ? null
              : props.location === true
                ? {}
                : props.location
          }
          {...(props.renderImageEditor === null
            ? {}
            : { renderImageEditor: props.renderImageEditor ?? defaultImageEditor })}
        />
      )}
    </MessageComposer>
  );
}

/**
 * One conversation on screen. Another `conversationId` is another screen: a
 * draft, an open dialog and a recording belong to the thread they were started
 * in and end with it, whether or not the host gives a `key`. A message that was
 * sent belongs to the outbox and outlives the screen.
 */
export function ConversationThreadPanel(props: ConversationThreadPanelProps): ReactElement {
  const { initialText: _given, ...rest } = props;
  const seed = useSeed(props.conversationId, props.initialText);
  // An empty id names nobody.
  const person = props.viewerId || null;
  useKnownPerson(person);
  return (
    <ChatPersonContext.Provider value={person}>
      <ThreadScreen
        key={props.conversationId}
        {...rest}
        {...(seed !== undefined ? { initialText: seed } : {})}
      />
    </ChatPersonContext.Provider>
  );
}

function ThreadScreen(props: ConversationThreadPanelProps): ReactElement {
  const t = useT();
  const { locale } = useI18n();
  const errorDisplay = useErrorDisplay(CHAT_I18N_KEYS.unknownError);
  // The row behind the header. Its failure is deliberately NOT surfaced: a
  // header that could not be built must not take the messages down with it.
  const conversation = useConversation(props.conversationId).data;
  // A closed room, or one this reader may read but not post in, gets a
  // sentence where the composer would be (stapel-chat 0.15.0).
  const writeNotice = conversationWriteNoticeKey(conversation);
  const outbox = useChatOutbox(props.conversationId);
  const viewerId = props.viewerId ?? null;
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  // One jump for the screen: a quote press and a link land on the same path.
  const jump = useMessageJump(props.conversationId, {
    ...(props.limit !== undefined ? { limit: props.limit } : {}),
  });
  const focusMessageId = props.focusMessageId ?? null;
  const jumpTo = jump.jump;
  useEffect(() => {
    if (focusMessageId !== null && focusMessageId !== "") jumpTo(focusMessageId);
  }, [focusMessageId, props.conversationId, jumpTo]);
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
        <ChatMapProvider options={props.map ?? NO_MAP_OPTIONS}>
          <Card data-testid="chat-thread">
          {/* ONE BATCH FOR THE WHOLE SCREEN. The scope wraps the header AND
              the transcript because both name people: the header names the
              other side, and a system line names whoever left
              (`chat.participant.left:<uuid>`) — which is the READER when they
              open a thread they left by id, so the scope is every participant
              and not only the counterparties. Two scopes would be two batches
              for one screen. */}
          <PeopleScope userIds={peopleIds}>
            {(directory) => {
              const drawn = (messages: readonly ChatMessage[]): ReactElement => (
                <ThreadMessages
                  conversationId={props.conversationId}
                  messages={messages}
                  conversation={conversation}
                  viewerId={viewerId}
                  locale={locale}
                  directory={directory}
                  renderSystemMessage={props.renderSystemMessage}
                  jump={jump}
                  outbox={outbox}
                  {...(writeNotice === null
                    ? {
                        onReply: (message: ChatMessage) => {
                          setEditing(null);
                          setReplyTo(message);
                        },
                        onEdit: (message: ChatMessage) => {
                          setReplyTo(null);
                          setEditing(message);
                        },
                      }
                    : {})}
                />
              );
              // A thread without rows draws the messages that wait to be its first.
              const waiting = outbox.length === 0 ? null : drawn([]);
              return (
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
            loading: () => (
              <>
                <Spin />
                {waiting}
              </>
            ),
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
                {waiting}
              </div>
            ),
            empty: () => waiting ?? (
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
                {drawn(messages)}
              </Space>
            ),
          })}
          <div style={{ marginTop: spacing[2] }}>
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
                    location={props.location}
                    renderImageEditor={props.renderImageEditor}
                    replyTo={replyTo}
                    replyName={
                      replyTo === null
                        ? null
                        : replyTo.sender_id === viewerId && viewerId !== null
                          ? t(CHAT_I18N_KEYS.messageYou)
                          : replyTo.sender_id == null
                            ? null
                            : (directory.lookup(replyTo.sender_id)?.displayName ?? null)
                    }
                    editing={editing}
                    onCloseContext={() => {
                      setReplyTo(null);
                      setEditing(null);
                    }}
                  />
            )}
          </div>
              </>
              );
            }}
          </PeopleScope>

          </Card>
        </ChatMapProvider>
        </ChatSkinTheme>
      )}
    </ConversationThread>
  );
}
