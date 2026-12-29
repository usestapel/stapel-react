/**
 * `POST …/messages` as stapel-chat 0.21.2 answers it (`services.post_message`,
 * `views.MessageListView.post`), over a store the history reads back:
 *
 *  - `client_msg_id` is stripped, cut at 64 and unique per (conversation,
 *    sender); a repeat answers 201 with the FIRST row untouched, whatever body
 *    the repeat carries, and is not asked about its attachments again;
 *  - `403 error.403.chat_attachment_not_owned {index}` stores nothing;
 *  - a refusal or an outage scripted with `next()` happens before the store, a
 *    lost answer (`"lost"`) after it.
 */
import type { ChatMessage } from "../src/api/types.js";
import type { MockServer, RecordedCall } from "./harness.js";
import { mockServer } from "./harness.js";
import { BUYER, CONVERSATION_ID, conversation, message, messagePage } from "./fixtures.js";

export interface SendBody {
  readonly body?: string;
  readonly client_msg_id?: string;
  readonly reply_to?: string;
  readonly attachments?: readonly { readonly key: string; readonly type: string }[];
}

export type SendFate = "lost" | { readonly status: number; readonly body: unknown };

export interface DeliveryServer extends MockServer {
  readonly rows: ChatMessage[];
  /** Every send body, in order of arrival. */
  readonly sends: SendBody[];
  /** What happens to the next sends, first in first out. */
  next(...fates: SendFate[]): void;
  /** Keys of files that are not the sender's. */
  readonly notOwned: Set<string>;
  /** The socket's `send` frame: one service layer behind both transports. */
  store(payload: SendBody): ChatMessage;
}

export function deliveryServer(
  initial: readonly ChatMessage[] = [],
  options: { readonly historyFails?: boolean } = {}
): DeliveryServer {
  const rows: ChatMessage[] = [...initial];
  const sends: SendBody[] = [];
  const fates: SendFate[] = [];
  const notOwned = new Set<string>();

  const store = (payload: SendBody): ChatMessage => {
    const key = (payload.client_msg_id ?? "").trim().slice(0, 64);
    const twin = key === "" ? undefined : rows.find((row) => row.client_msg_id === key);
    if (twin !== undefined) return twin;
    const seq = rows.reduce((top, row) => Math.max(top, row.seq), 0) + 1;
    const row = message(seq, {
      body: payload.body ?? "",
      sender_id: BUYER,
      reply_to: payload.reply_to ?? null,
      client_msg_id: key === "" ? null : key,
      attachments: (payload.attachments ?? []) as ChatMessage["attachments"],
    });
    rows.push(row);
    return row;
  };

  const history = (call: RecordedCall): { body: unknown; status?: number } => {
    if (options.historyFails === true) {
      return { status: 500, body: { localizable_error: "error.500.internal" } };
    }
    const query = new URL(call.url).searchParams;
    const anchor = Number(query.get("anchor") ?? "0");
    const newer = query.get("direction") === "prev";
    const items = newer ? rows.filter((row) => row.seq > anchor) : [...rows].reverse();
    return { body: { ...messagePage([]), items, count: rows.length } };
  };

  const base = mockServer({
    [`POST /conversations/${CONVERSATION_ID}/messages`]: (call) => {
      const body = call.body as SendBody;
      sends.push(body);
      const fate = fates.shift();
      if (fate !== undefined && fate !== "lost") return fate;
      const known = rows.some((row) => row.client_msg_id === body.client_msg_id);
      const index = (body.attachments ?? []).findIndex((item) => notOwned.has(item.key));
      if (index !== -1 && !(known && body.client_msg_id !== undefined)) {
        return {
          status: 403,
          body: {
            localizable_error: "error.403.chat_attachment_not_owned",
            error: `Attachment ${String(index)} of this message is not yours to share`,
            params: { index },
          },
        };
      }
      const row = store(body);
      // The row is stored and the connection dies before the answer.
      if (fate === "lost") throw new TypeError("Failed to fetch");
      return { status: 201, body: row };
    },
    "GET /messages": history,
    "POST /read": { body: {} },
    "GET /conversations": { body: conversation({ last_seq: rows.length }) },
  });

  return { ...base, rows, sends, notOwned, store, next: (...more) => void fates.push(...more) };
}

export const outage: SendFate = {
  status: 503,
  body: { localizable_error: "error.503.chat_access_unavailable" },
};
