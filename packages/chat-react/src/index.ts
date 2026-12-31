/**
 * `@stapel/chat-react` — the headless React pair for stapel-chat
 * (frontend-standard §2). Business + state only, zero visual opinion. Built on
 * `@stapel/core`'s StapelClient (verification-403 interception, token refresh,
 * i18n, analytics, query layer).
 *
 * WHAT IS DIFFERENT ABOUT THIS PAIR. Its backend has two ways to deliver the
 * same journal: the REST history, and two resumable/ephemeral WebSocket
 * streams on `@stapel/realtime`'s wire — `chat:conv:<id>` (`ws/chat/<id>`,
 * resumed by `rev_seq`) and `chat:user:<id>` (`ws/chat/inbox`). Both are
 * wired here, behind ONE seam (`useChatFreshness`), and no component above
 * that seam can tell which is running. Writes go over REST by default; chat
 * is also the substrate's one documented socket-WRITE exception, and that
 * seam is `model/socketWrites.ts`.
 *
 * Layers: api → model → realtime → flows → headless → i18n. Generated
 * surfaces (error map, manifest, llms.txt) are produced by the monorepo
 * `gen:*` drivers and stand under drift gates.
 */

// ── api ──────────────────────────────────────────────────────────────────────
export { createChatApi } from "./api/chatApi.js";
export type { ChatApi } from "./api/chatApi.js";
export type {
  Schemas,
  AnchorDirection,
  Attachment,
  ChatMessage,
  ReplyPreview,
  ChatCapabilities,
  ChatAttachmentTypeInfo,
  ChatActivityStateInfo,
  Conversation,
  ConversationKind,
  ConversationListParams,
  ConversationPage,
  CreateConversationRequest,
  LastMessage,
  LastMessagePreviewReason,
  MarkReadRequest,
  MessageHistoryParams,
  MessageKind,
  MessagePage,
  Participant,
  ParticipantRole,
  SendAttachment,
  SendMessageRequest,
  Subject,
  SubjectRef,
  SupportStatus,
  ConversationAccessMode,
  RoomState,
  UpdateRoomRequest,
  HideMessageRequest,
  MoveMessageRequest,
} from "./api/types.js";

// ── realtime (chat's stream keys and payloads, on @stapel/realtime) ─────────
// The protocol itself is NOT here any more and never will be again: the
// envelope, the resume handshake, the heartbeat answer, the close-code table
// and the 4401 session refresh are `@stapel/realtime`'s, one implementation
// for the fleet. What a pair owns is its stream keys and what its payloads
// mean — which is all this section exports.
export {
  CHAT_ACTIVITY_STATES,
  CHAT_FRAME_ACTIVITY,
  CHAT_FRAME_DELETE,
  CHAT_FRAME_DELIVERED,
  CHAT_FRAME_EDIT,
  CHAT_FRAME_READ,
  CHAT_FRAME_SEND,
  CHAT_SIGNAL_ACTIVITY,
  CHAT_SIGNAL_DELIVERED,
  CHAT_SIGNAL_INBOX,
  CHAT_SIGNAL_PRESENCE,
  CHAT_SIGNAL_READ,
  CHAT_SIGNAL_ROOM_UPDATED,
  CHAT_SIGNAL_INBOX_ROOM_UPDATED,
  CHAT_KICK_REASONS,
  CHAT_WS_ERRORS,
  readChatRoomUpdatedFrame,
  chatClientMessageId,
  isChatMessageFrame,
  readChatActivityFrame,
  readChatInboxFrame,
  readChatMarkerFrame,
  readChatMessageFrame,
  readChatMessagePayload,
  readChatPresenceFrame,
} from "./realtime/frames.js";
export type {
  ChatActivityFramePayload,
  ChatActivityPayload,
  ChatActivityState,
  ChatDeletePayload,
  ChatEditPayload,
  ChatInboxPayload,
  ChatMarkerFramePayload,
  ChatMarkerPayload,
  ChatMessagePayload,
  ChatPresencePayload,
  ChatRoomUpdatedPayload,
  ChatSendPayload,
  ChatWriteRefusal,
} from "./realtime/frames.js";
export {
  CHAT_INBOX_SOCKET_PATH,
  CHAT_STREAM_MODULE,
  chatConversationSocketPath,
  chatConversationStream,
  chatConversationStreamKey,
  chatInboxStream,
  chatSocketUrl,
  chatSocketUrlForStreamKey,
  chatStreamForConversation,
  chatUserStreamKey,
  deriveChatSocketOrigin,
} from "./realtime/streams.js";
export type { ChatStream } from "./realtime/streams.js";
// The named degradations — every reason a socket is not carrying a stream,
// with its i18n key. A degraded transport that cannot say why is
// indistinguishable from a working product, which is how this pair's own
// defect survived for months.
// `withRenewingCredential` is the one that names a QUESTION: a 4401 is inside
// core's single-flight refresh and nobody yet knows which of its three
// landings is coming. Exported with its threshold so a host skin that
// replaces the tag debounces on the same number the pair does.
export {
  RENEWING_CREDENTIAL_DEBOUNCE_MS,
  chatDegradation,
  chatDegraded,
  withRenewingCredential,
} from "./realtime/degradation.js";
export type { ChatDegraded, ChatDegradedReason } from "./realtime/degradation.js";

// ── flows (the transport seam + the error fold) ──────────────────────────────
export { createFlowMachine, useFlow, isErrorCode } from "@stapel/core";
export type {
  FlowMachine,
  FlowMachineOptions,
  FlowStateBase,
  FlowError,
} from "@stapel/core";
export { toFlowError } from "./flows/errors.js";
export { CHAT_FLOWS, flowEndpoints } from "./flows/registry.js";
export type { ChatFlowId, ChatFlowSpec, FlowEndpoint } from "./flows/registry.js";
export {
  CONVERSATION_LIST_INTERVAL_MS,
  THREAD_INTERVAL_MS,
  useChatFreshness,
} from "./flows/freshness.js";
export type {
  ChatFreshness,
  ChatFreshnessOptions,
  ChatSignal,
  ChatSignalKeyMap,
  ChatTransport,
} from "./flows/freshness.js";

// ── model (runtime wiring, query keys, context, the thread store) ────────────
export { createChatRuntime } from "./model/runtime.js";
export type {
  ChatRealtimeClientOptions,
  ChatRealtimeConfig,
  ChatRealtimeOptions,
  ChatRuntime,
  CreateChatRuntimeOptions,
} from "./model/runtime.js";
// The host-supplied seams: who the people are, how a subject is drawn, what
// report and block do. A chat pair cannot know any of the three, and the pairs
// that DO know are peers it must never import — see `model/slots.ts`.
export { UNRESOLVED_PEOPLE, noPeopleSlot } from "./model/slots.js";
export type {
  ChatPeopleDirectory,
  ChatAttachmentKind,
  ChatAttachmentKindSlot,
  ChatSystemLine,
  ChatSystemLineSlot,
  ChatPeopleSlot,
  ChatPeopleSlotProps,
  ChatPerson,
  ChatSlots,
  ChatSubjectCardSlot,
  ChatSubjectCardSlotProps,
  ChatThreadActionSlot,
  ChatThreadActionSlotProps,
} from "./model/slots.js";
export {
  ChatRuntimeContext,
  useChatRuntime,
  useChatApi,
  useChatAnalytics,
} from "./model/context.js";
export { chatQueryKeys } from "./model/queryKeys.js";
export type { ChatConversationsKeyFilter } from "./model/queryKeys.js";
export {
  THREAD_PAGE,
  useChatCapabilities,
  useChatMessage,
  useConversation,
  useConversations,
  useThread,
} from "./model/queries.js";
// FINDING ONE CONVERSATION. The inbox toolbar's rules, as the QUERY sees them
// — what goes in the key, what goes on the wire, and when a keystroke becomes
// a request. Exported so a host that draws its own thread list narrows it the
// same way the shipped one does instead of writing a second predicate that
// disagrees with the server (`model/inboxQuery.ts` says why there is no
// client-side predicate at all any more).
export {
  INBOX_SEARCH_DEBOUNCE_MS,
  inboxFilterActive,
  normalizeInboxSearch,
  useDebouncedValue,
  useSettledInboxFilter,
  normalizeRoomFilter,
} from "./model/inboxQuery.js";
export type {
  ChatInboxFilter,
  ChatRoomFilter,
  // WHICH OF THE TWO LISTS a pane is showing (stapel-chat 0.8.6). Not a
  // filter: `?left=true` is the exact complement of the inbox, so a thread is
  // on one of them and never on both.
  ChatInboxView,
  InboxRowText,
} from "./model/inboxQuery.js";
// The one line a row draws for its last message (stapel-chat 0.8.3's
// `last_message` projection), localized — including the three cases where the
// projection has no words to give, which 0.8.4 tells apart by name.
export { inboxPreviewLine, previewReason } from "./model/previews.js";
export type { InboxPreviewWords } from "./model/previews.js";
export {
  // LEAVING (stapel-chat 0.8.5). `DELETE /conversations/{id}` is the caller
  // leaving and not a delete: the thread goes off THEIR list and nothing else
  // moves. The hook takes the id as its VARIABLE, so one instance serves a
  // whole inbox, and it does not retry — the only refusal this request has is
  // `chat_not_participant`, which is a settled answer.
  useLeaveConversation,
  useLoadOlderMessages,
  useMarkRead,
  // THE WAY BACK (stapel-chat 0.8.6). `POST /conversations/{id}/rejoin`
  // clears the caller's `left_at` and nothing else — the thread returns with
  // the badge it had and where the departure left it — so the hook takes the
  // row out of the LEFT list and lets the server say where it lands on the
  // inbox. `useRejoinSupported` is the deployment's answer to "is there a way
  // back at all": `false` once a 404 has said this server predates the verb,
  // which is the only signal there is (an unknown `?left=` is ignored, not
  // refused).
  useRejoinConversation,
  useRejoinSupported,
  useSendMessage,
  useStartDirectChat,
} from "./model/mutations.js";
export type {
  SendMessageVariables,
  StartDirectChatVariables,
} from "./model/mutations.js";
// The unconfirmed messages of a thread: draw them, retry, discard.
export { useChatOutbox } from "./model/outbox.js";
export type { ChatOutboxMessage } from "./model/outbox.js";
export { CHAT_DEFAULT_MAX_BODY_LENGTH } from "./model/limits.js";
export { nextReadMarker } from "./model/readMarker.js";
// Presence — read it, never derive it. `participantPresence` is the ONLY
// sanctioned way to answer "is the other person there": a client that builds
// that answer from its own socket state is describing its own network under
// somebody else's name.
export {
  PRESENCE_UNKNOWN,
  applyConversationPresence,
  participantPresence,
  // The local expiry of a server-granted "online". A lease running out is
  // announced by nobody, so a client that cannot evaluate the deadline itself
  // believes `online` forever after a peer's tab is killed.
  presenceAt,
  presenceExpired,
  presenceExpiryDelay,
} from "./model/presence.js";
export type { ChatPresence } from "./model/presence.js";
// WHO IS STILL IN THE ROOM — `participants[].left_at`. Read it; never derive
// it from whether this session happened to see the departure line, which is a
// property of this client's connection and not of the thread.
export {
  // "Have *I* left" — the row's own top-level `left_at` (stapel-chat 0.8.6),
  // which is what a LEFT-list row is drawn from and needs no viewer id.
  conversationLeftAt,
  participantHasLeft,
  participantLeftAt,
} from "./model/membership.js";
// The system lines THIS module writes, and the sentences for them. The table
// holds stapel-chat's OWN markers and nothing else: another module's
// vocabulary stays the host's to draw (`<ConversationThreadPanel
// renderSystemMessage>`), because a chat renderer carrying a table of other
// modules' event names is a copy going stale from the day it is written.
// Rooms and moderation (stapel-chat 0.15.0): update a room's card, hide /
// unhide / move a message, and what a row or a composer IS before anything
// draws it.
export {
  useUpdateConversation,
  useHideMessage,
  useUnhideMessage,
  useMoveMessage,
  useEditMessage,
  useDeleteMessage,
  replaceThreadMessage,
} from "./model/moderation.js";
export type {
  UpdateConversationVariables,
  HideMessageVariables,
  MessageRefVariables,
  MoveMessageVariables,
  EditMessageVariables,
} from "./model/moderation.js";
// The messenger layout: day sections, runs of one sender, and the tick state
// of the reader's own lines.
export {
  threadLayout,
  messageReceipt,
  dayKeyOf,
  dayLabelKind,
  DEFAULT_GROUP_GAP_MS,
} from "./model/threadLayout.js";
export type {
  BubblePosition,
  MessageReceipt,
  ThreadLayoutDay,
  ThreadLayoutItem,
  ThreadLayoutMessage,
  ThreadLayoutOptions,
} from "./model/threadLayout.js";
export { chatMessageState, chatMessageNoticeKey } from "./model/messageState.js";
export type { ChatMessageState } from "./model/messageState.js";
export { conversationWriteState, conversationWriteNoticeKey } from "./model/rooms.js";
export type { ChatWriteState } from "./model/rooms.js";
export {
  CHAT_MARKER_PARTICIPANT_LEFT,
  CHAT_MARKER_ROOM_CLOSED,
  CHAT_MARKER_ROOM_REOPENED,
  CHAT_SYSTEM_LINE_LABELS,
  readSystemMarker,
  systemLineText,
  systemLineWords,
} from "./model/systemLines.js";
export type { ChatSystemMarker } from "./model/systemLines.js";
// Browser notifications for messages that land while the tab is hidden. It
// SPENDS a permission; the asking is the skin's `<ChatNotificationsPrompt/>`,
// at a moment that has earned the question.
export { useChatNotifications } from "./model/notifications.js";
export type {
  ChatNotificationCopy,
  UseChatNotificationsOptions,
} from "./model/notifications.js";
export {
  EMPTY_THREAD_WINDOW,
  applyRevision,
  isErasedMessage,
  revisionNeedsReread,
  mergeMessage,
  mergeNewerPage,
  mergeOlderPage,
  threadFirstSeq,
  threadLastMessage,
  threadLastRevSeq,
  threadLastSeq,
  threadWindowFromPage,
} from "./model/threadWindow.js";
export type {
  ChatMessageRevision,
  ChatThreadWindow,
  ThreadMergeResult,
} from "./model/threadWindow.js";
// Chat is the substrate's ONE documented socket-write exception; this is the
// typed way to emit those six frames, not a replacement for the REST twins.
export { createChatSocketWrites } from "./model/socketWrites.js";
export type {
  ChatFrameSender,
  ChatSendOverSocket,
  ChatSocketWrites,
} from "./model/socketWrites.js";

// ── headless (renderless components) ─────────────────────────────────────────
export { ChatProvider } from "./headless/ChatProvider.js";
export { ConversationList } from "./headless/ConversationList.js";
export type { ConversationListBag } from "./headless/ConversationList.js";
export { ConversationThread } from "./headless/ConversationThread.js";
export type { ConversationThreadBag } from "./headless/ConversationThread.js";
export { MessageComposer } from "./headless/MessageComposer.js";
export type { MessageComposerBag, SendFilesOptions } from "./headless/MessageComposer.js";
export {
  StartDirectChat,
  CHAT_ELEVATION_ACTIONS,
} from "./headless/StartDirectChat.js";
export type { StartDirectChatBag } from "./headless/StartDirectChat.js";
export { StartCall } from "./headless/StartCall.js";
export type { StartCallBag } from "./headless/StartCall.js";
// The jump to a message (from a quote or a link): pages history until the
// message is loaded, bounded, with a named stop.
export { MESSAGE_JUMP_MAX_PAGES, useMessageJump } from "./headless/useMessageJump.js";
export type {
  MessageJump,
  MessageJumpPhase,
  MessageJumpStop,
  UseMessageJumpOptions,
} from "./headless/useMessageJump.js";
// The composer keymap (Enter sends; Ctrl/⌘/Shift+Enter break the line at the
// caret; touch-only with the on-screen keyboard up keeps Enter native). It
// lives in `@stapel/core/dom` so composers outside chat share it; re-exported
// here for a custom chat composer.
export {
  SOFT_KEYBOARD_THRESHOLD_PX,
  breakLine,
  composerKeyAction,
  enterSends,
  handleComposerKeyDown,
  isImeKey,
} from "@stapel/core/dom";
export type {
  BrokenLine,
  ComposerField,
  ComposerKey,
  ComposerKeyAction,
  ComposerKeyDownEvent,
  ComposerKeyOptions,
  ComposerView,
} from "@stapel/core/dom";

// ── nav ──────────────────────────────────────────────────────────────────────
export { navEntries } from "./nav/manifest.js";

// ── i18n ─────────────────────────────────────────────────────────────────────
export { CHAT_I18N_KEYS, chatI18nBundleEn, registerChatI18n } from "./i18n/keys.js";
export type { ChatI18nKey } from "./i18n/keys.js";

// ── errors map (code → status/params/remediation/en; generated) ──────────────
export {
  CHAT_ERRORS,
  CHAT_ERROR_CODES,
  chatErrorBundleEn,
  explainChatError,
  chatSocketRefusalKey,
} from "./i18n/errorsMap.js";
export type {
  ChatErrorCode,
  ChatErrorSpec,
  Remediation,
} from "./i18n/errorsMap.js";

// ── attachments ──────────────────────────────────────────────────────────────
export {
  attachmentClock,
  attachmentExtension,
  attachmentMedium,
  attachmentNoticeKey,
  attachmentSource,
  attachmentToImage,
  attachmentUrl,
  isAnimated,
  resolveAttachmentHref,
  attachmentIdentity,
  isAttachmentOnly,
  readAttachments,
  reservedAspect,
} from "./model/attachments.js";
export type { AttachmentMedium } from "./model/attachments.js";
// What a reply's quote says about its original: the text, or the kind with
// its detail, a thumbnail for a picture or a clip, and the original's state.
export { chatQuote, chatQuoteLine } from "./model/quotes.js";
export type {
  ChatQuote,
  ChatQuoteKind,
  ChatQuoteLine,
  ChatQuoteState,
  ChatQuoteWords,
} from "./model/quotes.js";
// A shared map point (stapel-chat 0.16.0, `LOCATION_ATTACHMENTS`) and the
// static map behind it.
export {
  LOCATION_ATTACHMENT_TYPE,
  LOCATION_TITLE_MAX,
  locationDescriptor,
  pointFromPosition,
  readLocation,
} from "./model/location.js";
export type { LocationDescriptor, LocationPoint } from "./model/location.js";
export {
  DEFAULT_MAP_TILE_URL,
  DEFAULT_MAP_ZOOM,
  MAP_TILE_SIZE,
  defaultMapLink,
  geoUri,
  geoUriHandled,
  mapLinkFor,
  tilesAround,
  worldPixel,
} from "./model/maps.js";
export type { ChatMapOptions, MapLinkBuilder, PlacedTile } from "./model/maps.js";
export { CHAT_DEFAULT_MAX_ATTACHMENTS } from "./model/limits.js";
// The marks in front of a row's last line. ONE PER TYPE since stapel-chat
// 0.10.0 ships `attachment_types` / `attachment_count` on the projection — a
// photo row draws a picture, a voice note a microphone, and `+N` stands for
// whatever the marks do not. `inboxPreviewGlyph` is the first of them, kept
// for hosts drawing their own row.
export { inboxPreviewGlyph, inboxPreviewMarks } from "./model/previews.js";
export type { InboxPreviewMarks } from "./model/previews.js";
export {
  attachmentTypeForFile,
  useAttachmentDraft,
} from "./headless/useAttachmentDraft.js";
export type {
  AttachmentAddOptions,
  AttachmentDraftBag,
  AttachmentDraftItem,
  AttachmentDraftPhase,
  AttachmentUpload,
  AttachmentUploadRequest,
  AttachmentUploadResult,
  UseAttachmentDraftOptions,
} from "./headless/useAttachmentDraft.js";
