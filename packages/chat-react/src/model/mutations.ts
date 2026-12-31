import { useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  InfiniteData,
  QueryClient,
  UseMutationOptions,
  UseMutationResult,
} from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";
import type {
  Attachment,
  ChatMessage,
  Conversation,
  ConversationPage,
  SendAttachment,
  SubjectRef,
} from "../api/types.js";
import type { ChatApi } from "../api/chatApi.js";
import { useChatApi } from "./context.js";
import { chatQueryKeys } from "./queryKeys.js";
import { rereadConversationOnRefusal } from "./rooms.js";
import type { AttachmentUpload } from "../headless/useAttachmentDraft.js";
import { describeFiles, holdFiles, markPosted, storeFiles } from "./heldFiles.js";
import type { FileToSend } from "./heldFiles.js";
import {
  ChatPersonContext,
  acceptAnswer,
  boundFailedSends,
  notSent,
  prepareSend,
  samePerson,
  sendSignal,
  usePlace,
} from "./sendBook.js";
import { useBoundToThread } from "./threadMutation.js";
import type { ThreadMutationOptions } from "./threadMutation.js";
import { nextReadMarker } from "./readMarker.js";
import { THREAD_PAGE } from "./queries.js";
import { mergeMessage, mergeOlderPage } from "./threadWindow.js";
import type { ChatThreadWindow } from "./threadWindow.js";

/**
 * Write hooks (frontend-standard §2 — mutations invalidate on success).
 *
 * Sending is REST, always: the socket's `send` frame refuses with a
 * socket-local code that has no i18n key and no remediation, while the HTTP
 * path answers with the persisted row and a real error envelope. See
 * `realtime/frames.ts`.
 */

/** Fold a freshly-known message into the cached window, or re-read on a hole. */
function absorbMessage(
  queryClient: QueryClient,
  conversationId: string,
  message: ChatMessage
): void {
  const key = chatQueryKeys.thread(conversationId);
  const window = queryClient.getQueryData<ChatThreadWindow>(key);
  if (!window) {
    // A first read under way may have begun before this message existed, and
    // it would be joined rather than repeated: end it and ask again.
    void queryClient
      .cancelQueries({ queryKey: key })
      .then(() => queryClient.invalidateQueries({ queryKey: key }));
    return;
  }
  const merged = mergeMessage(window, message);
  if (merged.gap) {
    void queryClient.invalidateQueries({ queryKey: key });
    return;
  }
  queryClient.setQueryData(key, merged.window);
}

/** Variables for {@link useSendMessage}. */
export interface SendMessageVariables {
  readonly body: string;
  /** Quoted message id; must belong to this conversation. */
  readonly replyTo?: string;
  /**
   * Stored attachments, as `{key, type}` (a file also with its `name` and
   * `bytes`) — the key being the OPAQUE CDN ref
   * the bytes already live under. `mutate` uploads nothing: the bytes are
   * stored and all that travels is the reference. A message whose files are
   * not stored yet goes through `sendFiles` of `MessageComposer`. A map
   * point (`locationDescriptor`) travels with no key at all.
   *
   * A message may carry attachments and NO body — that is the
   * attachment-only case the server spells as an empty `body`, and it is why
   * the composer's emptiness gate asks the draft as well as the text box.
   */
  readonly attachments?: readonly Exclude<SendAttachment, string>[];
  /**
   * Users this message mentions (stapel-chat 0.15.0): a deployment that
   * requests `mention` notifications tells them. Sent only when non-empty.
   */
  readonly mentionIds?: readonly string[];
  /**
   * THE MESSAGE'S IDEMPOTENCY KEY, sent as `client_msg_id` (at most 64
   * characters; the server keeps one message per sender and key in a
   * conversation and answers a repeat with the first one). Absent, one is
   * made, and it is in the mutation's `variables` from then on.
   *
   * Pass it to send the SAME message again: from `variables` of a failed send,
   * or the one `ChatSocketWrites.send` returned when the message first went
   * over the socket. A key never carries two messages: content that differs
   * from what the key was sent with takes a new one, and when only the server
   * knows (its answer is another message) the send fails with the text kept,
   * and sending it again takes a new key.
   */
  readonly clientMsgId?: string;
  /**
   * What the attachments looked like when they were sent — the upload's own
   * render snapshot. NEVER sent: it exists so a pending or failed line can be
   * drawn with its pictures while the persisted row has not arrived.
   */
  readonly descriptors?: readonly Partial<Attachment>[];
  /**
   * How many files this client uploads before the message is posted. Set by
   * `MessageComposerBag.sendFiles`; the files themselves are in memory under
   * `clientMsgId`, and a message whose files are gone is not sent without them.
   */
  readonly uploads?: number;
}

type PostMessage = ChatApi["sendMessage"];

/** A send with its key, its person and the options every way of sending shares. */
function useSending(
  conversationId: string,
  post: PostMessage
): {
  readonly options: ThreadMutationOptions<ChatMessage, SendMessageVariables>;
  readonly prepare: (vars: SendMessageVariables) => SendMessageVariables;
} {
  const queryClient = useQueryClient();
  const person = useContext(ChatPersonContext);
  usePlace(person);
  const options = useMemo((): ThreadMutationOptions<ChatMessage, SendMessageVariables> => {
    return {
      mutationKey: chatQueryKeys.send(conversationId),
      mutationFn: async (vars) => {
        const signal = sendSignal(vars);
        const goOn = (): void => {
          if (signal?.aborted) throw notSent("message ended");
        };
        try {
          goOn();
          const attachments = [...(vars.attachments ?? [])];
          if (vars.uploads !== undefined) {
            const stored =
              signal === undefined ? null : await storeFiles(queryClient, vars.clientMsgId ?? "", signal);
            goOn();
            if (stored === null) throw notSent("the files of this message are gone");
            attachments.push(...stored);
          }
          // Whatever it waited for, it goes out as the person who sent it.
          await samePerson(queryClient, conversationId, vars);
          goOn();
          markPosted(queryClient, vars.clientMsgId ?? "");
          const message = await post(
            conversationId,
            {
              body: vars.body,
              ...(vars.clientMsgId !== undefined ? { client_msg_id: vars.clientMsgId } : {}),
              ...(vars.replyTo !== undefined ? { reply_to: vars.replyTo } : {}),
              // Sent only when there are any. An empty array is a DIFFERENT request
              // from no field at all on a deployment with `ATTACHMENTS: False` —
              // the gate reads "a non-empty attachments list", and spending a key on
              // an empty one would be this pair asking a question it has no answer
              // to use.
              ...(attachments.length > 0 ? { attachments } : {}),
              ...(vars.mentionIds !== undefined && vars.mentionIds.length > 0
                ? { mention_ids: [...vars.mentionIds] }
                : {}),
            },
            ...(signal === undefined ? [] : [{ signal }])
          );
          return acceptAnswer(queryClient, conversationId, vars, message);
        } catch (error) {
          // Taken out by its person, or over with their session: the host's own
          // error handler is not told. Who waits is, by `mutateAsync`.
          if (signal?.aborted) await new Promise<never>(() => undefined);
          throw error;
        }
      },
      onError: (error) => {
        boundFailedSends(queryClient);
        rereadConversationOnRefusal(queryClient, conversationId, error);
      },
      onSuccess: (message, vars) => {
        absorbMessage(queryClient, conversationId, message);
        // Delivered: nothing is left to keep.
        const cache = queryClient.getMutationCache();
        for (const mutation of cache.findAll({ mutationKey: chatQueryKeys.send(conversationId) })) {
          if (mutation.state.variables === vars) cache.remove(mutation);
        }
        // The list orders by `updated_at` and carries the unread badge; both
        // just moved.
        void queryClient.invalidateQueries({
          queryKey: chatQueryKeys.conversations(),
        });
      },
    };
  }, [queryClient, post, conversationId]);
  const prepare = useCallback(
    (vars: SendMessageVariables) => prepareSend(queryClient, conversationId, vars, person),
    [queryClient, conversationId, person]
  );
  return { options, prepare };
}

export interface FileSender {
  /** Send files as one message; answers its key. */
  readonly sendFiles: (
    vars: Pick<SendMessageVariables, "body" | "replyTo">,
    files: readonly FileToSend[],
    upload: AttachmentUpload,
    onSent?: (message: ChatMessage) => void
  ) => string;
  /** Send such a message again: the variables of a failed one. */
  readonly resend: (vars: SendMessageVariables) => void;
}

/**
 * Messages that take their files along. The mutation is the message from the
 * press: it uploads, then posts, and hangs on no component. While it is not
 * delivered it is kept as long as the page lives.
 */
export function useFileSender(conversationId: string): FileSender {
  const api = useChatApi();
  const queryClient = useQueryClient();
  const post = useCallback<PostMessage>((...message) => api.sendMessage(...message), [api]);
  const { options, prepare } = useSending(conversationId, post);
  return useMemo(() => {
    const start = (ready: SendMessageVariables): Promise<ChatMessage> =>
      queryClient
        .getMutationCache()
        .build(queryClient, { ...options, gcTime: Infinity })
        .execute(ready);
    return {
      sendFiles: (vars, files, upload, onSent) => {
        const { descriptors, previews } = describeFiles(files);
        const ready = prepare({ ...vars, uploads: files.length, descriptors });
        const key = ready.clientMsgId as string;
        holdFiles(queryClient, key, files, previews, upload);
        // A failure is the line's to show (`useChatOutbox`); one of `onSent` is
        // no failure of the message.
        start(ready)
          .then(onSent)
          .catch(() => undefined);
        return key;
      },
      resend: (vars) => {
        start(prepare(vars)).catch(() => undefined);
      },
    };
  }, [queryClient, options, prepare]);
}

/**
 * Append a message to a thread. On success the persisted row (with its `seq`)
 * is folded straight into the window, so the sender sees their own line
 * without waiting for a poll — and the socket's fan-out copy of the same row
 * is then a duplicate that `mergeMessage` drops.
 *
 * Attachments travel as references (`{key, type}`, a file with its `name` and
 * `bytes`): the content is already
 * in the CDN under an opaque reference by the time this runs, and stapel-chat
 * resolves every key's render metadata itself through `cdn.describe_many`, so
 * the row that comes back carries the geometry the bubble paints with. That is
 * why the optimistic fold below is the whole optimism this hook needs — the
 * persisted row is authoritative about the attachments as well as the `seq`.
 *
 * Every send carries a `client_msg_id` ({@link SendMessageVariables.clientMsgId}),
 * so a lost answer followed by a retry is one message. A failed send stays in
 * the mutation cache until it is sent again, discarded or confirmed: it holds
 * the only copy of the text (`useChatOutbox`), for as long as that cache keeps
 * a finished mutation (`gcTime`, five minutes unless the host sets it).
 *
 * `mutate` sends to the conversation of the render it was taken from, also
 * when the hook is given another one, or is gone, before it is called or ends.
 *
 * `mutateAsync` of a message that is taken back, or removed with its person,
 * rejects with a `DOMException` named `AbortError`; of one whose session was
 * lost, with `chat.message.failed`. No `onError` is called for either, and
 * `mutate` says nothing.
 */
export function useSendMessage(
  conversationId: string
): UseMutationResult<ChatMessage, StapelApiError, SendMessageVariables> {
  const api = useChatApi();
  const post = useCallback<PostMessage>((...message) => api.sendMessage(...message), [api]);
  const { options, prepare } = useSending(conversationId, post);
  const observed = useMutation(options);
  const { variables, isPending, reset } = observed;
  // A message that was ended gets no answer: the hook is free for the next.
  useEffect(() => {
    if (!isPending) return;
    const signal = sendSignal(variables);
    if (signal?.aborted) reset();
    signal?.addEventListener("abort", reset);
    return () => signal?.removeEventListener("abort", reset);
  }, [variables, isPending, reset]);
  return useBoundToThread(options, observed, prepare, sendSignal);
}

/**
 * Advance the caller's read marker to `upto_seq`.
 *
 * Monotonic on the client as well as on the server: a candidate at or below
 * what this client already reported resolves without a request
 * (`nextReadMarker`). The reported value is remembered in the query cache —
 * see `readMarker.ts` for why it cannot be read back off the wire.
 */
export function useMarkRead(
  conversationId: string
): UseMutationResult<number | null, StapelApiError, number> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  const options = useMemo((): ThreadMutationOptions<number | null, number> => {
    const markerKey = chatQueryKeys.readMarker(conversationId);
    return {
      mutationKey: ["chat", "mark-read", conversationId],
      mutationFn: async (candidate) => {
        const known = queryClient.getQueryData<number>(markerKey);
        const seq = nextReadMarker(known, candidate);
        if (seq === null) return null;
        await api.markRead(conversationId, seq);
        return seq;
      },
      onSuccess: (seq) => {
        if (seq === null) return;
        queryClient.setQueryData(markerKey, seq);
        // The badge is server-computed; re-read it rather than guessing.
        void queryClient.invalidateQueries({
          queryKey: chatQueryKeys.conversations(),
        });
      },
    };
  }, [api, queryClient, conversationId]);
  return useBoundToThread(options, useMutation(options));
}

/** Variables for {@link useStartDirectChat}. */
export interface StartDirectChatVariables {
  /** The other person — the seller, on a listing page. */
  readonly userId: string;
  /**
   * What the thread is ABOUT, by registered type (`listing`, …). Optional,
   * and both halves travel together or neither does — see {@link SubjectRef}.
   */
  readonly subject?: SubjectRef;
}

/**
 * Open the direct thread with someone, creating it only if it does not exist.
 *
 * The idempotency is the module's, not ours: a direct thread is keyed by an
 * order-independent `direct_key` over the participant pair (namespaced by
 * scope) under a unique constraint, and the create race is resolved by the
 * constraint — the loser gets the winner's row (`MODULE.md`, "Direct
 * idempotency"). So "message the seller" is safe to press twice, from two
 * tabs, on two listings.
 *
 * TWO PEOPLE, ONE THREAD — UNLESS THE THREAD HAS A SUBJECT. Without one the
 * key is the participant pair, so a buyer who writes to the same seller about
 * a second item lands in the same conversation, and neither party can tell
 * which item "still available?" was about. Pass `subject` and the key widens
 * to `(scope, {both user ids}, subject_type, subject_key)` — one thread per
 * listing, each able to show its own card.
 *
 * KNOWN CONSEQUENCE, ACCEPTED. The first contact WITH a subject opens a new
 * thread beside any subjectless one the two already have, which looks like a
 * duplicate to both of them. There is no migration that could avoid it: the
 * old threads were never told what they were about, so nothing can key them
 * retroactively. The skin's answer is not to hide it but to label it — a
 * thread with a subject carries the subject card at the top, and the one
 * without carries nothing, which is exactly the difference between them.
 */
export function useStartDirectChat(): UseMutationResult<
  Conversation,
  StapelApiError,
  StartDirectChatVariables
> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<
    Conversation,
    StapelApiError,
    StartDirectChatVariables
  > = {
    mutationFn: (vars) =>
      api.createConversation("direct", [vars.userId], vars.subject),
    onSuccess: (conversation) => {
      queryClient.setQueryData(
        chatQueryKeys.conversation(conversation.id),
        conversation
      );
      void queryClient.invalidateQueries({
        queryKey: chatQueryKeys.conversations(),
      });
    },
  };
  return useMutation(options);
}

/**
 * Backfill one page of older history onto the front of the window
 * (`direction=next` from the window's oldest seq — "next" is OLDER here,
 * because the history is ordered `-seq`).
 *
 * A mutation rather than a second query: it is an action a person takes
 * ("show me more"), it must not re-run on focus, and its result belongs in
 * the ONE thread cache entry rather than in a second one that would then have
 * to be reconciled with it.
 */
export function useLoadOlderMessages(
  conversationId: string,
  limit: number = THREAD_PAGE
): UseMutationResult<ChatThreadWindow | null, StapelApiError, void> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  const options = useMemo((): ThreadMutationOptions<ChatThreadWindow | null, void> => {
    const key = chatQueryKeys.thread(conversationId);
    return {
      mutationKey: ["chat", "older", conversationId, limit],
      mutationFn: async () => {
        const window = queryClient.getQueryData<ChatThreadWindow>(key);
        if (!window || !window.hasOlder || window.olderAnchor === null) return null;
        const page = await api.messages(conversationId, {
          direction: "next",
          anchor: window.olderAnchor,
          limit,
        });
        // Onto the window as it is by the time the page arrives; a window that
        // was read anew in between has another edge, and the page is not its.
        const present = queryClient.getQueryData<ChatThreadWindow>(key);
        if (present === undefined || present.olderAnchor !== window.olderAnchor) return null;
        return mergeOlderPage(present, page);
      },
      onSuccess: (window) => {
        if (window === null) return;
        queryClient.setQueryData(key, window);
      },
    };
  }, [api, queryClient, conversationId, limit]);
  return useBoundToThread(options, useMutation(options));
}

/** Is this cache entry the LEFT list rather than the inbox? */
function keyIsLeftList(queryKey: readonly unknown[]): boolean {
  const filter = queryKey[2];
  return (
    typeof filter === "object" &&
    filter !== null &&
    (filter as { left?: unknown }).left === true
  );
}

/**
 * Take one row out of every cached narrowing of ONE of the two lists.
 *
 * The list is keyed by its filter since stapel-chat 0.8.2 (`queryKeys.ts`), so
 * "the conversation list" is a family of cache entries — the unfiltered one,
 * the unread chip's, and one per search a person has typed. A row removed from
 * the entry that happens to be on screen would still be sitting in the other
 * three, waiting to be drawn again by a chip press. So this writes through the
 * two-element PREFIX, which is what that prefix is for.
 *
 * WHICH OF THE TWO LISTS IS AN ARGUMENT, and it has to be (stapel-chat 0.8.6).
 * The inbox and the left list are exact complements under one prefix, so every
 * act that takes a row off one PUTS IT ON the other: leaving removes it from
 * the inbox and the left list is where it now belongs; returning removes it
 * from the left list and the inbox is where it now belongs. A helper that
 * swept the whole prefix would delete the row from the list it had just moved
 * to, and the person would watch it vanish out of both.
 *
 * `count` follows the row it lost: a paginator's total that disagrees with the
 * items beside it is the kind of number that later gets rendered.
 */
function forgetConversationRow(
  queryClient: QueryClient,
  conversationId: string,
  from: "inbox" | "left"
): void {
  queryClient.setQueriesData<InfiniteData<ConversationPage, string | undefined>>(
    {
      queryKey: chatQueryKeys.conversations(),
      predicate: (query) => keyIsLeftList(query.queryKey) === (from === "left"),
    },
    (data) => {
      if (data === undefined) return data;
      let removed = false;
      const pages = data.pages.map((page) => {
        const items = page.items.filter((row) => row.id !== conversationId);
        if (items.length === page.items.length) return page;
        removed = true;
        return {
          ...page,
          items,
          count: Math.max(0, page.count - (page.items.length - items.length)),
        };
      });
      return removed ? { ...data, pages } : data;
    }
  );
}

/**
 * LEAVE a conversation (stapel-chat 0.8.5) — the caller's own membership, and
 * nothing else.
 *
 * The variable is the conversation id rather than a hook argument, because
 * this is pressed from an inbox ROW as well as from inside a thread: one hook
 * serves a whole list instead of one per row.
 *
 * ── What moves in the cache, and what deliberately does not ───────────────
 *
 * The row is taken out of every cached list narrowing here, so the inbox
 * answers the press instead of blinking through a refetch — and then the list
 * is invalidated, because the server is the authority on what is on it.
 *
 * The THREAD's own cache entries are left alone. Leaving hides a thread; it
 * erases nothing, and the leaver still reaches their history by id — so a
 * client that dropped the window on the way out would be enforcing a rule the
 * contract does not have.
 *
 * ── No "I left" is remembered ─────────────────────────────────────────────
 *
 * There is no local set of left ids, on purpose (`model/membership.ts` states
 * it once). An AUTHORED message from the other side clears the marker for
 * everyone, so the row comes back on the next list read all by itself: it has
 * to simply APPEAR. A client suppressing it would need to be told to forget,
 * by an event nobody sends.
 *
 * ── And the row is not moved to the other list by hand ────────────────────
 *
 * The row is dropped from the INBOX narrowings only; nothing writes it into
 * the LEFT list's pages (stapel-chat 0.8.6). It belongs there now, but where
 * exactly is the server's answer: that list is ordered by `left_at`, an
 * instant this client does not have and must not invent, and the invalidation
 * below is what fetches it. Placing the row optimistically would put it at
 * whatever position the client guessed, and the guess would be corrected
 * under the person's eyes a moment later.
 *
 * ── The one refusal, and why it is not retried ────────────────────────────
 *
 * `DELETE` is idempotent — a second call is another `204` — so the only
 * failure that is really this request's is `error.403.chat_not_participant`,
 * which means the answer will be the same every time. `retry: false` says so
 * rather than spending three round trips on a settled question, and the row
 * is removed on the `204` and not on the press, so a refusal leaves the inbox
 * exactly as the person left it.
 */
export function useLeaveConversation(): UseMutationResult<
  void,
  StapelApiError,
  string
> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<void, StapelApiError, string> = {
    mutationFn: (conversationId) => api.leaveConversation(conversationId),
    retry: false,
    onSuccess: (_answer, conversationId) => {
      forgetConversationRow(queryClient, conversationId, "inbox");
      // The server's own answer to "what is on this list" — and the path a
      // re-surfaced thread arrives back down. The prefix reaches BOTH lists,
      // which is the point: the thread has just moved from one to the other.
      void queryClient.invalidateQueries({
        queryKey: chatQueryKeys.conversations(),
      });
    },
  };
  return useMutation(options);
}

/**
 * RETURN to a conversation this person left (stapel-chat 0.8.6) — the undo of
 * {@link useLeaveConversation}, and the reason the left list exists at all.
 *
 * The variable is the conversation id for the same reason leaving's is: this
 * is pressed from a ROW, and one hook serves the whole list rather than one
 * per row.
 *
 * ── What moves in the cache ───────────────────────────────────────────────
 *
 * The row is taken out of every cached narrowing of the LEFT list on the
 * `204`, so the view answers the press, and then the whole two-element prefix
 * is invalidated so the inbox re-reads. Nothing is written into the inbox
 * pages by hand: the thread comes back with the badge it had and at the
 * position its `updated_at` gives it — `services.rejoin_conversation` touches
 * neither — and a client that spliced the row in would be choosing that
 * position itself and re-sorting the person's list under their eyes when the
 * server disagreed a moment later.
 *
 * The THREAD's own cache entries are untouched, exactly as on the way out:
 * the leaver never lost their history and is not being given it back.
 *
 * ── The two refusals, and why one of them is a fact about the server ──────
 *
 * `403 error.403.chat_not_participant` is this request's own: an undo is not
 * a door into a conversation nobody put you in. It is settled — the same
 * answer every time — so `retry: false`, and the surface that made the press
 * renders it.
 *
 * `404` is not about this thread at all. `POST …/rejoin` does not exist on a
 * 0.8.5 server, and that is the ONLY way this pair can learn it: `?left=true`
 * is an unknown query parameter there, silently ignored rather than refused,
 * so the listing comes back looking like a perfectly good answer. The `404`
 * is therefore recorded against the DEPLOYMENT rather than the row
 * (`chatQueryKeys.rejoinSupported`), and every rejoin control on the screen
 * stops being offered at once — a control that cannot work must not be drawn
 * a second time for a person to press again.
 */
export function useRejoinConversation(): UseMutationResult<
  void,
  StapelApiError,
  string
> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<void, StapelApiError, string> = {
    mutationFn: (conversationId) => api.rejoinConversation(conversationId),
    retry: false,
    onError: (error) => {
      // A missing ENDPOINT, not a missing thread: this URL carries no
      // resource of its own to be absent, so the only thing a 404 on it can
      // mean is that the deployment predates the verb.
      if (error.status === 404) {
        queryClient.setQueryData(chatQueryKeys.rejoinSupported(), false);
      }
    },
    onSuccess: (_answer, conversationId) => {
      forgetConversationRow(queryClient, conversationId, "left");
      void queryClient.invalidateQueries({
        queryKey: chatQueryKeys.conversations(),
      });
    },
  };
  return useMutation(options);
}

/**
 * Does this deployment have the way back at all?
 *
 * `true` until a `404` says otherwise — the honest default, because the pair
 * announces `>=0.8 <0.9` and every release in that range from 0.8.6 has it,
 * and because a control hidden on suspicion is a feature withheld from every
 * up-to-date deployment to spare one old one a refusal.
 *
 * Subscribed to the query cache rather than read out of it: the flag is set by
 * whichever row was pressed, and every OTHER row's control has to go at the
 * same moment. Reading `getQueryData` at render time would leave the rest of
 * the list offering a control that is known not to work until something else
 * happened to repaint it.
 */
export function useRejoinSupported(): boolean {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) => queryClient.getQueryCache().subscribe(onChange),
    [queryClient]
  );
  const read = useCallback(
    () => queryClient.getQueryData<boolean>(chatQueryKeys.rejoinSupported()) ?? true,
    [queryClient]
  );
  // The server snapshot is the same default: nothing has been refused during
  // a render on the server, and an SSR pass that drew no control where the
  // client draws one would hydrate into a mismatch.
  return useSyncExternalStore(subscribe, read, () => true);
}
