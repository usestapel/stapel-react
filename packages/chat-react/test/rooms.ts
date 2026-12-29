/** Two conversations of one account, recording what reaches each. */
import { message, conversation, messagePage, BUYER, CONVERSATION_ID } from "./fixtures.js";
import type { ChatMessage } from "../src/api/types.js";
import type { MockServer } from "./harness.js";

export const A = CONVERSATION_ID;
export const B = "99999999-9999-4999-8999-999999999999";
type Room = "A" | "B";
export interface Post {
  readonly room: Room;
  readonly body: string;
  readonly files: number;
  readonly replyTo: string | null;
  readonly key: string;
}

export interface Rooms {
  readonly server: MockServer;
  readonly posts: Post[];
  readonly reads: { readonly room: Room; readonly seq: number }[];
  readonly edits: { readonly room: Room; readonly body: string }[];
  /** Answers held back: `older` pages always, sends while `holdSends`. */
  readonly held: { holdSends: boolean; readonly release: (() => void)[] };
  /** How many of the next sends are refused. */
  fail: number;
  readonly rows: Record<Room, ChatMessage[]>;
}

export function rooms(): Rooms {
  const id = { A, B } as const;
  const row = (room: Room, seq: number, body: string): ChatMessage => ({
    ...message(seq, { body, sender_id: BUYER }),
    id: `${room}-${String(seq)}`,
    conversation_id: id[room],
  });
  const rows = { A: [row("A", 2, "A line")], B: [row("B", 2, "B line")] };
  const result: Omit<Rooms, "server"> = {
    posts: [], reads: [], edits: [], rows, fail: 0, held: { holdSends: false, release: [] },
  };
  const hold = (): Promise<void> =>
    new Promise((resolve) => {
      result.held.release.push(resolve);
    });
  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const room: Room = url.includes(B) ? "B" : "A";
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    if (method === "POST" && url.endsWith("/messages")) {
      const files = (body["attachments"] as ChatMessage["attachments"] | undefined) ?? [];
      const key = String(body["client_msg_id"]);
      const replyTo = (body["reply_to"] as string | undefined) ?? null;
      result.posts.push({ room, body: String(body["body"]), files: files.length, replyTo, key });
      if (result.held.holdSends) await hold();
      if (result.fail > 0) {
        result.fail -= 1;
        return json(503, { localizable_error: "error.503.chat_access_unavailable" });
      }
      const twin = rows[room].find((stored) => stored.client_msg_id === key);
      if (twin !== undefined) return json(201, twin);
      const stored = {
        ...row(room, (rows[room].at(-1)?.seq ?? 0) + 1, String(body["body"])),
        client_msg_id: key, reply_to: replyTo, attachments: files,
      };
      rows[room].push(stored);
      return json(201, stored);
    }
    if (method === "PATCH") {
      result.edits.push({ room, body: String(body["body"]) });
      return json(200, { ...rows[room][0], body: body["body"], rev_seq: 50 });
    }
    if (method === "POST" && url.endsWith("/read")) {
      result.reads.push({ room, seq: Number(body["upto_seq"]) });
      return json(200, {});
    }
    if (url.includes("/messages")) {
      if (url.includes("direction=next") && url.includes("anchor=")) {
        await hold();
        return json(200, { ...messagePage([]), items: [row(room, 1, `${room} older`)], count: 1 });
      }
      const after = url.includes("direction=prev") ? Number(new URL(url).searchParams.get("anchor") ?? 0) : null;
      const items = after === null ? [...rows[room]].reverse() : rows[room].filter((stored) => stored.seq > after);
      return json(200, { ...messagePage([]), items, count: items.length, has_next: after === null, next_anchor: after === null ? "2" : null });
    }
    if (/\/conversations\/?(\?|$)/.test(url)) {
      return json(200, { items: [conversation({ id: A }), conversation({ id: B })], count: 2, has_next: false, next_anchor: null });
    }
    return json(200, { ...conversation(), id: id[room] });
  }) as typeof globalThis.fetch;
  return Object.assign(result, { server: { fetch, calls: [] } });
}
