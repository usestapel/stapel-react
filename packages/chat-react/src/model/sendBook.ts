/**
 * What this client knows about its own sends, beyond the mutation cache: what
 * each message key was sent with. One book per `QueryClient`, in memory only.
 */
import { useState } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { StapelApiError } from "@stapel/core";
import type { ChatMessage } from "../api/types.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { chatClientMessageId } from "../realtime/frames.js";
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
}

type SendBook = Map<string, SentKey>;
const books = new WeakMap<QueryClient, SendBook>();

function sendBook(queryClient: QueryClient): SendBook {
  const known = books.get(queryClient);
  if (known !== undefined) return known;
  const book: SendBook = new Map();
  books.set(queryClient, book);
  return book;
}

const sentId = (conversationId: string, key: string): string => `${conversationId}\n${key}`;

function sends(queryClient: QueryClient, conversationId?: string) {
  return queryClient.getMutationCache().findAll({
    mutationKey:
      conversationId === undefined ? chatQueryKeys.send("").slice(0, 2) : chatQueryKeys.send(conversationId),
  });
}

/** What makes two sends the same message. The server trims the body's edges. */
function contentOf(vars: SendMessageVariables): string {
  return JSON.stringify([
    vars.body.trim(),
    vars.replyTo ?? null,
    vars.attachments ?? [],
    vars.mentionIds ?? [],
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
  vars: SendMessageVariables
): SendMessageVariables {
  const book = sendBook(queryClient);
  const content = contentOf(vars);
  // As the server stores it: stripped, at most 64 characters.
  let key = (vars.clientMsgId ?? "").trim().slice(0, 64);
  if (key !== "") {
    const failed = dropFailedSend(queryClient, conversationId, key);
    const before = book.get(sentId(conversationId, key));
    const known = before !== undefined ? before.content : failed && contentOf(failed);
    if (known !== undefined && known !== content) key = "";
  }
  const own = key === "" || book.get(sentId(conversationId, key))?.own === true;
  if (key === "") key = chatClientMessageId();
  book.set(sentId(conversationId, key), { content, settled: false, own });
  if (book.size > MAX_KEYS) {
    for (const [id, entry] of book) {
      if (book.size <= MAX_KEYS) break;
      if (entry.settled) book.delete(id);
    }
  }
  return { ...vars, clientMsgId: key };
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
