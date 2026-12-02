/**
 * Rooms and moderation (stapel-chat 0.15.0), through the model and through
 * the real socket path: a hide erases a row everywhere, an unhide comes back
 * under a fresh `rev_seq`, a move leaves a tombstone, a room's card changes
 * live, and an access-revoked kick is named.
 */
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSessionManager, matchList } from "@stapel/core";
import { useEffect } from "react";
import {
  CHAT_I18N_KEYS,
  ConversationThread,
  applyRevision,
  chatConversationStream,
  chatMessageNoticeKey,
  chatMessageState,
  conversationWriteNoticeKey,
  conversationWriteState,
  inboxPreviewLine,
  inboxPreviewMarks,
  readChatRoomUpdatedFrame,
  revisionNeedsReread,
  threadWindowFromPage,
  useConversation,
  useHideMessage,
  useMoveMessage,
  useUpdateConversation,
} from "../src/index.js";
import type { ChatMessage, ChatRealtimeOptions, ChatThreadWindow } from "../src/index.js";
import { decodeFrame } from "@stapel/realtime";
import { ConversationThreadPanel } from "../src/default/index.js";
import {
  ChatServer,
  TestHarness,
  chatMessagePayload,
  installBrowserWebSocket,
  mockServer,
} from "./harness.js";
import type { BrowserWebSocketEnvironment, MockServer } from "./harness.js";
import { CONVERSATION_ID, conversation, messagePage } from "./fixtures.js";

const STREAM = chatConversationStream(CONVERSATION_ID).key;
const SOCKET_ORIGIN = "wss://chat.test";

function windowOf(page = messagePage([3, 2, 1])): ChatThreadWindow {
  return threadWindowFromPage(page);
}

function rowOf(window: ChatThreadWindow, seq: number): ChatMessage {
  const row = window.messages.find((m) => m.seq === seq);
  if (row === undefined) throw new Error(`no row ${seq}`);
  return row;
}

const revision = (seq: number, rev: number, extra: Record<string, unknown> = {}) => ({
  message_id: `m-${seq}`,
  rev_seq: rev,
  body: "",
  edited: false,
  edited_at: null,
  deleted: false,
  deleted_at: null,
  ...extra,
});

describe("the thread window under moderation", () => {
  it("a hide erases body and attachments; a stale re-delivery is ignored; an unhide under a fresh rev restores", () => {
    const start = windowOf();
    const hidden = applyRevision(start, revision(2, 10, { hidden: true, hidden_at: "2026-12-02T10:00:00Z" }));
    expect(rowOf(hidden, 2)).toMatchObject({ body: "", hidden: true, attachments: [] });
    expect(chatMessageState(rowOf(hidden, 2))).toBe("hidden");
    expect(chatMessageNoticeKey(rowOf(hidden, 2))).toBe(CHAT_I18N_KEYS.messageHidden);

    // The replay/live overlap delivers the same hide again, or an older body.
    expect(applyRevision(hidden, revision(2, 10, { hidden: true }))).toBe(hidden);
    expect(applyRevision(hidden, revision(2, 9, { body: "message 2" }))).toBe(hidden);

    // Unhide: the same id, whole again, under a fresh rev.
    const back = applyRevision(hidden, revision(2, 11, { body: "message 2", hidden: false, hidden_at: null }));
    expect(rowOf(back, 2)).toMatchObject({ body: "message 2", hidden: false, rev_seq: 11 });
    expect(chatMessageState(rowOf(back, 2))).toBe("visible");
    expect(back.messages.map((m) => m.seq)).toEqual([1, 2, 3]);
  });

  it("an unhide that brings attachments back needs a REST read; one without does not", () => {
    const hidden = applyRevision(windowOf(), revision(2, 10, { hidden: true }));
    expect(
      revisionNeedsReread(hidden, { ...revision(2, 11, { body: "x" }), attachments: [{ key: "k", type: "image" }] })
    ).toBe(true);
    expect(revisionNeedsReread(hidden, { ...revision(2, 11, { body: "x" }), attachments: [] })).toBe(false);
    expect(
      revisionNeedsReread(hidden, { ...revision(2, 11, { hidden: true }), attachments: [{ key: "k", type: "image" }] })
    ).toBe(false);
  });

  it("a moved message leaves a tombstone pointing at its copy", () => {
    const moved = applyRevision(windowOf(), revision(3, 12, { moved_to: "m-copy" }));
    expect(rowOf(moved, 3)).toMatchObject({ body: "", moved_to: "m-copy", attachments: [] });
    expect(chatMessageState(rowOf(moved, 3))).toBe("moved");
    expect(chatMessageNoticeKey(rowOf(moved, 3))).toBe(CHAT_I18N_KEYS.messageMoved);
  });
});

describe("the inbox line and the composer read the server's words", () => {
  const t = (key: string): string => key;

  it("a hidden last line says hidden, never 'Attachment', and draws no attachment mark", () => {
    const last = { id: "m-9", seq: 9, kind: "text", sender_id: "u-1", body_preview: null, preview_reason: "hidden" };
    expect(inboxPreviewLine(last as never, null, t)).toBe(CHAT_I18N_KEYS.listPreviewHidden);
    expect(inboxPreviewMarks(last as never)).toEqual({ glyphs: [], overflow: 0 });
  });

  it("closed and read-only rooms replace the composer with a sentence", () => {
    expect(conversationWriteState({ state: "closed", can_post: true })).toBe("closed");
    expect(conversationWriteState({ state: "open", can_post: false })).toBe("read_only");
    expect(conversationWriteState({})).toBe("open");
    expect(conversationWriteNoticeKey({ state: "closed" })).toBe(CHAT_I18N_KEYS.composerRoomClosed);
    expect(conversationWriteNoticeKey({ can_post: false })).toBe(CHAT_I18N_KEYS.composerReadOnly);
    expect(conversationWriteNoticeKey(undefined)).toBeNull();
  });

  it("reads both room-updated signals and refuses a malformed one", () => {
    const payload = {
      conversation_id: CONVERSATION_ID,
      title: "Board",
      description: "",
      state: "closed",
      hidden: false,
      pinned: true,
      changed: ["state", "pinned"],
    };
    for (const type of ["chat.room.updated", "chat.inbox.room_updated"]) {
      const frame = decodeFrame(JSON.stringify({ v: 1, type, stream: STREAM, payload }));
      expect(frame && readChatRoomUpdatedFrame(frame)).toMatchObject({ state: "closed", pinned: true, changed: ["state", "pinned"] });
    }
    const bad = decodeFrame(JSON.stringify({ v: 1, type: "chat.room.updated", stream: STREAM, payload: { ...payload, state: "archived" } }));
    expect(bad && readChatRoomUpdatedFrame(bad)).toBeNull();
  });
});

// ── through the socket ───────────────────────────────────────────────────────

let env: BrowserWebSocketEnvironment;

beforeEach(() => {
  env = installBrowserWebSocket();
});

afterEach(() => {
  env.restore();
});

function RoomState(): React.ReactElement {
  const room = useConversation(CONVERSATION_ID).data;
  return <span data-testid="room">{room === undefined ? "" : `${room.state ?? ""}|${room.title ?? ""}|${String(room.pinned)}`}</span>;
}

function Thread(): React.ReactElement {
  return (
    <ConversationThread conversationId={CONVERSATION_ID} refreshIntervalMs={0} autoMarkRead={false}>
      {({ state, degraded }) => (
        <div>
          <span data-testid="degraded-key">{degraded?.messageKey ?? ""}</span>
          <span data-testid="kick">{degraded?.kickReason ?? ""}</span>
          {matchList(state, {
            loading: () => <span>loading</span>,
            failed: () => <span>failed</span>,
            empty: () => <span>empty</span>,
            ready: (messages) => (
              <ul>
                {messages.map((m) => (
                  <li key={m.id} data-testid="row" data-body={m.body} data-state={chatMessageState(m)}>
                    {m.seq}
                  </li>
                ))}
              </ul>
            ),
          })}
        </div>
      )}
    </ConversationThread>
  );
}

function mountThread(routes: Record<string, unknown> = {}): MockServer {
  const server = mockServer({
    "GET /messages": { body: messagePage([3, 2, 1]) },
    [`GET /conversations/${CONVERSATION_ID}`]: {
      body: conversation({ kind: "group", title: "Board", state: "open", pinned: false }),
    },
    ...(routes as Record<string, never>),
  });
  const realtime: ChatRealtimeOptions = { socketUrl: SOCKET_ORIGIN, schedule: () => () => undefined, random: () => 0.5 };
  render(
    <TestHarness server={server} realtime={realtime}>
      <RoomState />
      <Thread />
    </TestHarness>
  );
  return server;
}

async function connected(): Promise<ChatServer> {
  await waitFor(() => expect(env.sockets.length).toBeGreaterThan(0));
  const consumer = new ChatServer(env.last(), { stream: STREAM });
  act(() => {
    consumer.accept();
  });
  return consumer;
}

function states(): (string | null)[] {
  return screen.queryAllByTestId("row").map((n) => n.getAttribute("data-state"));
}

describe("moderation over the socket", () => {
  it("a hide frame erases the row in place; the unhide re-delivery under a fresh rev restores it", async () => {
    mountThread();
    await waitFor(() => expect(screen.queryAllByTestId("row")).toHaveLength(3));
    const consumer = await connected();

    act(() => {
      consumer.publish({ ...chatMessagePayload({ seq: 2, revSeq: 4, conversationId: CONVERSATION_ID, body: "" }), hidden: true, hidden_at: "2026-12-02T10:00:00Z" });
    });
    await waitFor(() => expect(states()).toEqual(["visible", "hidden", "visible"]));
    expect(screen.queryAllByTestId("row")[1]?.getAttribute("data-body")).toBe("");

    act(() => {
      consumer.publish({ ...chatMessagePayload({ seq: 2, revSeq: 5, conversationId: CONVERSATION_ID, body: "message 2" }), hidden: false });
    });
    await waitFor(() => expect(states()).toEqual(["visible", "visible", "visible"]));
    expect(screen.queryAllByTestId("row")[1]?.getAttribute("data-body")).toBe("message 2");
  });

  it("a replay after a resume carries the hide too, and a move leaves a tombstone", async () => {
    mountThread();
    await waitFor(() => expect(screen.queryAllByTestId("row")).toHaveLength(3));
    await waitFor(() => expect(env.sockets.length).toBeGreaterThan(0));
    const consumer = new ChatServer(env.last(), { stream: STREAM });
    // Committed while the client was away; the hello's cursor (3) replays it.
    consumer.journal.push({
      seq: 4,
      payload: { ...chatMessagePayload({ seq: 1, revSeq: 4, conversationId: CONVERSATION_ID, body: "" }), hidden: true },
    });
    consumer.journal.push({
      seq: 5,
      payload: { ...chatMessagePayload({ seq: 3, revSeq: 5, conversationId: CONVERSATION_ID, body: "" }), moved_to: "m-copy" },
    });
    act(() => {
      consumer.accept();
    });
    expect(consumer.lastHelloCursor).toBe(3);
    await waitFor(() => expect(states()).toEqual(["hidden", "visible", "moved"]));
  });

  it("a 4401 mid-socket renews the token, reconnects, and resumes from the last seq seen", async () => {
    let refreshes = 0;
    const manager = createSessionManager({
      doRefresh: async () => {
        refreshes += 1;
        return "authenticated";
      },
    });
    manager.markAuthenticated();
    mountThread();
    await waitFor(() => expect(screen.queryAllByTestId("row")).toHaveLength(3));
    const first = await connected();
    expect(first.lastHelloCursor).toBe(3);
    act(() => {
      first.publish({ ...chatMessagePayload({ seq: 2, revSeq: 4, conversationId: CONVERSATION_ID, body: "" }), hidden: true });
    });
    await waitFor(() => expect(states()).toEqual(["visible", "hidden", "visible"]));

    act(() => {
      env.last().serverClose(4401);
    });
    await waitFor(() => expect(env.sockets).toHaveLength(2));
    expect(refreshes).toBe(1);
    const second = new ChatServer(env.last(), { stream: STREAM });
    act(() => {
      second.accept();
    });
    expect(second.lastHelloCursor).toBe(4);
    expect(screen.getByTestId("degraded-key").textContent).toBe("");
  });

  it("chat.room.updated rewrites the cached room without a read", async () => {
    const server = mountThread();
    await waitFor(() => expect(screen.getByTestId("room").textContent).toBe("open|Board|false"));
    const consumer = await connected();
    const reads = server.calls.filter((c) => c.url.endsWith(`/conversations/${CONVERSATION_ID}`)).length;
    act(() => {
      consumer.signal("chat.room.updated", {
        conversation_id: CONVERSATION_ID,
        title: "Board (archive)",
        description: "",
        state: "closed",
        hidden: false,
        pinned: true,
        changed: ["title", "state", "pinned"],
      });
    });
    await waitFor(() => expect(screen.getByTestId("room").textContent).toBe("closed|Board (archive)|true"));
    expect(server.calls.filter((c) => c.url.endsWith(`/conversations/${CONVERSATION_ID}`)).length).toBe(reads);
  });

  it("a kick with access_revoked is named apart from leaving", async () => {
    mountThread();
    await waitFor(() => expect(screen.queryAllByTestId("row")).toHaveLength(3));
    const consumer = await connected();
    act(() => {
      consumer.revoke("access_revoked");
    });
    await waitFor(() => expect(screen.getByTestId("kick").textContent).toBe("access_revoked"));
    expect(screen.getByTestId("degraded-key").textContent).toBe(CHAT_I18N_KEYS.transportAccessRevoked);
  });
});

// ── the default skin draws the state, not an empty bubble ────────────────────

describe("the default thread panel", () => {
  it("a hidden message shows its notice, and a closed room shows no composer", async () => {
    const page = messagePage([1, 2]);
    const items = page.items.map((m) => (m.seq === 2 ? { ...m, body: "", hidden: true } : m));
    const server = mockServer({
      "GET /messages": { body: { ...page, items } },
      "POST /read": { body: {} },
      "GET /conversations/": { body: conversation({ kind: "group", state: "closed" }) },
    });
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId="u-buyer" />
      </TestHarness>
    );
    const notice = await screen.findByTestId("chat-message-notice");
    expect(notice.textContent).toBe("Hidden by a moderator");
    await screen.findByTestId("chat-composer-closed");
    expect(screen.queryByTestId("chat-composer-input")).toBeNull();
  });
});

// ── the hooks against the canned wire ────────────────────────────────────────

describe("room and moderation hooks", () => {
  it("PATCH the room, hide with a reason, move to another room", async () => {
    const server = mockServer({
      [`PATCH /conversations/${CONVERSATION_ID}`]: { body: conversation({ kind: "group", state: "closed" }) },
      "POST /messages/m-2/hide": { body: { ...messagePage([2]).items[0], hidden: true } },
      "POST /messages/m-3/move": { status: 201, body: { ...messagePage([1]).items[0], id: "m-copy", moved_from: "m-3" } },
    });
    const done: string[] = [];
    function Driver(): null {
      const update = useUpdateConversation();
      const hide = useHideMessage();
      const move = useMoveMessage();
      useEffect(() => {
        void (async () => {
          await update.mutateAsync({ conversationId: CONVERSATION_ID, patch: { state: "closed", pinned: true } });
          await hide.mutateAsync({ conversationId: CONVERSATION_ID, messageId: "m-2", reason: "spam" });
          await move.mutateAsync({ conversationId: CONVERSATION_ID, messageId: "m-3", targetConversationId: "c-target" });
          done.push("ok");
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- one run
      }, []);
      return null;
    }
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <Driver />
      </TestHarness>
    );
    await waitFor(() => expect(done).toEqual(["ok"]));
    const writes = server.calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.url.replace(/^.*\/chat\/api\/v1/, ""), c.body]);
    expect(writes).toEqual([
      ["PATCH", `/conversations/${CONVERSATION_ID}`, { state: "closed", pinned: true }],
      ["POST", `/conversations/${CONVERSATION_ID}/messages/m-2/hide`, { reason: "spam" }],
      ["POST", `/conversations/${CONVERSATION_ID}/messages/m-3/move`, { conversation_id: "c-target" }],
    ]);
  });
});
