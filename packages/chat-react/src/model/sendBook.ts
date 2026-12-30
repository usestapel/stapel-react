/**
 * What this client knows about its own sends, beyond the mutation cache: what
 * each message key was sent with, who sent it, and how to end it. One book per
 * `QueryClient`, in memory only.
 */
import { createContext, useLayoutEffect, useState } from "react";
import type { Context } from "react";
import type { Mutation, QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { StapelApiError, getActiveSessionManager } from "@stapel/core";
import type { SessionLogoutReason, SessionManager } from "@stapel/core";
import type { ChatMessage } from "../api/types.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { chatClientMessageId } from "../realtime/frames.js";
import { releaseFiles } from "./heldFiles.js";
import type { SendMessageVariables } from "./mutations.js";
import { chatQueryKeys } from "./queryKeys.js";

/** Failed sends kept per client; past it the oldest goes. */
export const CHAT_MAX_KEPT_SENDS = 100;
/** Settled keys remembered per client; past it the oldest is forgotten. */
const MAX_KEYS = 500;

interface SentKey {
  /** `null`: the server holds another message under this key. */
  content: string | null;
  settled: boolean;
  /** Made here, for one content: whatever row carries it is that message. */
  readonly own: boolean;
  /** Who sent it; `null` while nobody has said who the viewer is. */
  person: string | null;
  /** Aborted: no attempt under this entry goes out any more. */
  readonly controller: AbortController;
  /** Pressed in this very turn: whoever pressed is there. */
  fresh: boolean;
  /** The session it was sent in, which tells of its own end. */
  readonly manager: SessionManager | null;
  /** Sent where nobody was named: the stay of the chat on screen it belongs to. */
  readonly stay: number | null;
}

type SendBook = Map<string, SentKey>;
type Send = Mutation<unknown, unknown, SendMessageVariables>;
const books = new WeakMap<QueryClient, SendBook>();

function sendBook(queryClient: QueryClient): SendBook {
  const known = books.get(queryClient);
  if (known !== undefined) return known;
  const book: SendBook = new Map();
  books.set(queryClient, book);
  queryClient.getMutationCache().subscribe((event) => {
    if (event.type === "removed") leftOutbox(queryClient, event.mutation as Send);
  });
  return book;
}

const sentId = (conversationId: string, key: string): string => `${conversationId}\n${key}`;

const ALL_SENDS = chatQueryKeys.send("").slice(0, 2);

function sends(queryClient: QueryClient, conversationId?: string): readonly Send[] {
  return queryClient.getMutationCache().findAll({
    mutationKey: conversationId === undefined ? ALL_SENDS : chatQueryKeys.send(conversationId),
  }) as readonly Send[];
}

/** The book's id of a send, or `null` for a mutation that is not one. */
function idOf({ options, state }: Send): string | null {
  const [root, kind, conversationId] = options.mutationKey ?? [];
  const clientMsgId = state.variables?.clientMsgId;
  if (clientMsgId === undefined || root !== ALL_SENDS[0] || kind !== ALL_SENDS[1]) return null;
  return sentId(String(conversationId), clientMsgId);
}

/** Why a message taken out of the outbox is over: nobody waits for its answer. */
const ENDED: unknown = /* @__PURE__ */ new DOMException("message ended", "AbortError");

/** Was this message taken out of the outbox, by hand or with its person? */
export const isEnded = (signal: AbortSignal | undefined): boolean =>
  signal?.reason === ENDED;

/**
 * A send has left the mutation cache. One on its way is ended at once (a
 * delivered one is settled by then); a failed one may have been taken out to be
 * sent again under the same key, and then its files stay.
 */
function leftOutbox(queryClient: QueryClient, mutation: Send): void {
  const id = idOf(mutation);
  if (id === null) return;
  const entry = sendBook(queryClient).get(id);
  const end = (): void => {
    if (sends(queryClient).some((other) => other !== mutation && idOf(other) === id)) return;
    if (entry?.settled !== true) entry?.controller.abort(ENDED);
    releaseFiles(queryClient, mutation.state.variables?.clientMsgId ?? "");
  };
  if (mutation.state.status === "pending") end();
  queueMicrotask(end);
}

/** Who writes in the part of the screen below, when the host names them. */
export const ChatPersonContext: Context<string | null> = createContext<string | null>(null);

/** In the query cache, so that `clear()` forgets the person with the rest. */
const PERSON = ["chat", "person"] as const;

/** The viewer named last on this client. */
export function lastPerson(queryClient: QueryClient): string | null {
  return queryClient.getQueryData<string>(PERSON) ?? null;
}

/** Whether `person` may see a send: it is theirs, or nobody's in particular. */
export function isSendOf(
  queryClient: QueryClient,
  conversationId: string,
  vars: SendMessageVariables,
  person: string | null
): boolean {
  const owner = sendBook(queryClient).get(sentId(conversationId, vars.clientMsgId ?? ""))?.person ?? null;
  if (owner === null) return true;
  const seen = person ?? lastPerson(queryClient);
  // After a lost session a place that stays on screen still names its person.
  return seen === null ? [...presenceOf(queryClient).places.values()].includes(owner) : owner === seen;
}

/** Where the chat is on screen, and whom each place names. */
interface Presence {
  readonly places: Map<object, string | null>;
  /** Counts the times the chat has left the screen altogether. */
  stay: number;
  readonly listeners: Set<() => void>;
}
const presences = new WeakMap<QueryClient, Presence>();

function presenceOf(queryClient: QueryClient): Presence {
  let presence = presences.get(queryClient);
  if (presence === undefined) {
    presence = { places: new Map(), stay: 0, listeners: new Set() };
    presences.set(queryClient, presence);
  }
  return presence;
}

/** This component is a part of the chat on screen, for `person` when known. */
export function usePlace(person: string | null): void {
  const queryClient = useQueryClient();
  useLayoutEffect(() => {
    const presence = presenceOf(queryClient);
    const place = {};
    // Settled after the commit: another conversation takes the place of one.
    const settle = (): void =>
      queueMicrotask(() => {
        for (const listener of [...presence.listeners]) listener();
      });
    presence.places.set(place, person);
    settle();
    return () => {
      presence.places.delete(place);
      queueMicrotask(() => {
        if (presence.places.size === 0) presence.stay += 1;
      });
    };
  }, [queryClient, person]);
}

/**
 * Is the person who is there the one who sent it? `wait`: nobody can say
 * yet. `refuse`: nobody ever will, because the message has no name.
 */
function judge(queryClient: QueryClient, entry: SentKey): "same" | "wait" | "refuse" {
  if (entry.fresh) return "same";
  if (entry.manager !== null && entry.manager === getActiveSessionManager()) return "same";
  const { places, stay } = presenceOf(queryClient);
  if (entry.person !== null && [...places.values()].includes(entry.person)) return "same";
  if (entry.stay === null || places.size === 0) return "wait";
  return entry.stay === stay ? "same" : "refuse";
}

/** Resolves when the message may be posted, or has ended; throws when it never may. */
export async function samePerson(
  queryClient: QueryClient,
  conversationId: string,
  vars: SendMessageVariables
): Promise<void> {
  const entry = sendBook(queryClient).get(sentId(conversationId, vars.clientMsgId ?? ""));
  if (entry === undefined) return;
  const { signal } = entry.controller;
  const { listeners } = presenceOf(queryClient);
  while (!signal.aborted) {
    const verdict = judge(queryClient, entry);
    if (verdict === "same") return;
    if (verdict === "refuse") throw notSent("nobody can say who sent this message");
    await new Promise<void>((resolve) => {
      const go = (): void => {
        listeners.delete(go);
        signal.removeEventListener("abort", go);
        resolve();
      };
      listeners.add(go);
      signal.addEventListener("abort", go);
    });
  }
}

/** Another KNOWN viewer ends what the one before had not got through. */
function knowPerson(queryClient: QueryClient, person: string): void {
  if (lastPerson(queryClient) === person) return;
  queryClient.setQueryDefaults(PERSON, { gcTime: Infinity });
  queryClient.setQueryData(PERSON, person);
  const book = sendBook(queryClient);
  for (const mutation of sends(queryClient)) {
    const entry = book.get(idOf(mutation) ?? "");
    if (entry === undefined) continue;
    // One without a name is theirs while the chat has not been away since.
    if (entry.person === null && judge(queryClient, entry) === "same") entry.person = person;
    if (entry.person !== null && entry.person !== person) queryClient.getMutationCache().remove(mutation);
  }
}

/**
 * Tells the client who is looking. An unknown viewer says nothing: a host may
 * not know for a moment who has been there all along.
 */
export function useKnownPerson(viewerId: string | null): void {
  const queryClient = useQueryClient();
  usePlace(viewerId);
  useLayoutEffect(() => {
    if (viewerId !== null) knowPerson(queryClient, viewerId);
  }, [queryClient, viewerId]);
}

/**
 * The session has ended. After a sign-out nothing is kept. One that was lost, or
 * a guest's who signs in, may go on with the same person: nothing goes out by
 * itself any more, and each message stands as not sent for the one who is known
 * to have sent it.
 */
function endSession(queryClient: QueryClient, reason: SessionLogoutReason): void {
  const cache = queryClient.getMutationCache();
  for (const mutation of sends(queryClient)) {
    const { options, state } = mutation;
    const entry = sendBook(queryClient).get(idOf(mutation) ?? "");
    if (reason === "lost" && entry != null && entry.person !== null) {
      if (state.status !== "pending") continue;
      entry.controller.abort();
      // The attempt may be waiting for the network: a failed one takes its place.
      cache.build(queryClient, options, {
        ...state,
        status: "error",
        error: notSent("the session ended"),
        isPaused: false,
      });
    }
    cache.remove(mutation);
  }
  queryClient.removeQueries({ queryKey: PERSON });
}

const watched = new WeakMap<QueryClient, SessionManager>();

function watchSession(queryClient: QueryClient): void {
  const manager = getActiveSessionManager();
  if (manager === null || watched.get(queryClient) === manager) return;
  watched.set(queryClient, manager);
  manager.registerLogoutHook((reason) => {
    endSession(queryClient, reason);
  });
  // A guest who signs in may be anybody, the same person included.
  let before = manager.getStatus();
  manager.subscribe((status) => {
    if (before === "anonymous" && status === "authenticated") endSession(queryClient, "lost");
    before = status;
  });
}

const signals = new WeakMap<SendMessageVariables, AbortSignal>();

/**
 * Ends with this press of the message, whatever is sent under its key later; a
 * send this client did not prepare has none.
 */
export const sendSignal = (vars: SendMessageVariables | undefined): AbortSignal | undefined =>
  vars && signals.get(vars);

/** What makes two sends the same message. The server trims the body's edges. */
function contentOf(vars: SendMessageVariables): string {
  return JSON.stringify([
    vars.body.trim(),
    vars.replyTo ?? null,
    vars.attachments ?? [],
    vars.mentionIds ?? [],
    vars.uploads ?? 0,
  ]);
}

/** Do two sends carry the same message, whatever their keys? */
export function sameSendContent(a: SendMessageVariables, b: SendMessageVariables): boolean {
  return contentOf(a) === contentOf(b);
}

/** Forget the failed send that carries `clientMsgId`; returns what it sent. */
export function dropFailedSend(
  queryClient: QueryClient,
  conversationId: string,
  clientMsgId: string
): SendMessageVariables | undefined {
  let dropped: SendMessageVariables | undefined;
  for (const mutation of sends(queryClient, conversationId)) {
    const variables = mutation.state.variables as SendMessageVariables | undefined;
    if (mutation.state.status !== "error" || variables?.clientMsgId !== clientMsgId) continue;
    dropped = variables;
    queryClient.getMutationCache().remove(mutation);
  }
  return dropped;
}

/**
 * The variables one send travels with. Its key is settled BEFORE the mutation
 * exists, so every attempt the query library makes repeats it. A key that went
 * out with other content, whatever became of it, is replaced by a new one.
 */
export function prepareSend(
  queryClient: QueryClient,
  conversationId: string,
  vars: SendMessageVariables,
  person: string | null = null
): SendMessageVariables {
  watchSession(queryClient);
  const book = sendBook(queryClient);
  const content = contentOf(vars);
  // As the server stores it: stripped, at most 64 characters.
  let key = (vars.clientMsgId ?? "").trim().slice(0, 64);
  if (key !== "") {
    const failed = dropFailedSend(queryClient, conversationId, key);
    const sent = book.get(sentId(conversationId, key));
    const known = sent !== undefined ? sent.content : failed && contentOf(failed);
    if (known !== undefined && known !== content) key = "";
  }
  const before = book.get(sentId(conversationId, key));
  const own = key === "" || before?.own === true;
  if (key === "") key = chatClientMessageId();
  const entry: SentKey = {
    content,
    settled: false,
    own,
    person: before?.person ?? person ?? lastPerson(queryClient),
    controller: before?.controller.signal.aborted === false ? before.controller : new AbortController(),
    fresh: true,
    manager: getActiveSessionManager(),
    stay: person === null ? presenceOf(queryClient).stay : null,
  };
  book.set(sentId(conversationId, key), entry);
  setTimeout(() => {
    entry.fresh = false;
  }, 0);
  if (book.size > MAX_KEYS) {
    for (const [id, entry] of book) {
      if (book.size <= MAX_KEYS) break;
      if (entry.settled) book.delete(id);
    }
  }
  const ready = { ...vars, clientMsgId: key };
  signals.set(ready, entry.controller.signal);
  return ready;
}

/** The refusal this client gives itself; its sentence is "Not sent". */
export function notSent(why: string): StapelApiError {
  return new StapelApiError({ code: CHAT_I18N_KEYS.messageFailed, message: why, status: 409 });
}

/**
 * What two spellings of one text share. The server trims other characters than
 * `trim()` does and may normalise more, so white space and control characters
 * do not tell messages apart.
 */
const spelled = (text: string): string => text.normalize("NFKC").replace(/[\s\p{C}]+/gu, "");

/**
 * Is `row` the message `vars` describes? A key made here carries one message
 * only, so the row under it is that message, however the server spells it. A
 * key the caller brought may have carried another: then the row is compared,
 * as long as nobody has changed it (`rev_seq` is its `seq`), and in doubt it is
 * the message, because "not sent" makes a second copy. Attachments go by key
 * (the server rewrites the rest), and a quoted message may be gone by now.
 */
export function rowIsMessage(
  queryClient: QueryClient,
  conversationId: string,
  row: ChatMessage,
  vars: SendMessageVariables
): boolean {
  if (row.client_msg_id !== vars.clientMsgId || row.rev_seq !== row.seq) return true;
  if (sendBook(queryClient).get(sentId(conversationId, vars.clientMsgId ?? ""))?.own === true) {
    return true;
  }
  const keys = (items: readonly unknown[] | null | undefined): string =>
    JSON.stringify((items ?? []).map((item) => (item as { key?: unknown }).key || null));
  return (
    spelled(row.body ?? "") === spelled(vars.body) &&
    (row.reply_to == null || row.reply_to === vars.replyTo) &&
    keys(row.attachments) === keys(vars.attachments)
  );
}

/** The answer to a send: throws when the server kept another message under its key. */
export function acceptAnswer(
  queryClient: QueryClient,
  conversationId: string,
  vars: SendMessageVariables,
  row: ChatMessage
): ChatMessage {
  const entry = sendBook(queryClient).get(sentId(conversationId, vars.clientMsgId ?? ""));
  if (!rowIsMessage(queryClient, conversationId, row, vars)) {
    if (entry !== undefined) entry.content = null;
    throw notSent("the server holds another message under this key");
  }
  if (entry !== undefined) entry.settled = true;
  return row;
}

/** Keep the newest {@link CHAT_MAX_KEPT_SENDS} failed sends. */
export function boundFailedSends(queryClient: QueryClient): void {
  const failed = sends(queryClient).filter((mutation) => mutation.state.status === "error");
  for (const mutation of failed.slice(0, Math.max(0, failed.length + 1 - CHAT_MAX_KEPT_SENDS))) {
    queryClient.getMutationCache().remove(mutation);
  }
}

/**
 * A text that seeds the first conversation it is given for, and a later one
 * only when it changed with it.
 */
export function useSeed(conversationId: string, text: string | undefined): string | undefined {
  const [seed, setSeed] = useState({ conversationId, text, given: text });
  if (seed.conversationId === conversationId) return seed.text;
  const next = { conversationId, text: text === seed.given ? undefined : text, given: text };
  setSeed(next);
  return next.text;
}
