/**
 * THE MESSENGER COMPOSITION — the layout rules as data, then the skin that
 * draws them over the real transport: day chips, runs and their corners, the
 * reader's ticks, and the sends still in flight or failed as outgoing lines.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ConversationThreadPanel } from "../src/default/index.js";
import {
  dayLabelKind,
  messageReceipt,
  threadLayout,
} from "../src/index.js";
import type { Attachment, ChatMessage } from "../src/api/types.js";
import { mockServer, TestHarness } from "./harness.js";
import {
  BUYER,
  CONVERSATION_ID,
  SELLER,
  conversation,
  message,
  messagePage,
} from "./fixtures.js";

function at(seq: number, sender: string, iso: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return message(seq, { sender_id: sender, created_at: iso, ...extra });
}

describe("threadLayout — runs, corners and day sections", () => {
  const lines = [
    at(1, SELLER, "2026-08-20T10:00:00"),
    at(2, SELLER, "2026-08-20T10:01:00"),
    at(3, SELLER, "2026-08-20T10:02:00"),
    at(4, BUYER, "2026-08-20T10:03:00"),
    at(5, BUYER, "2026-08-20T10:30:00"),
    at(6, BUYER, "2026-08-21T09:00:00"),
    at(7, SELLER, "2026-08-21T09:01:00", { kind: "system", sender_id: null }),
  ];

  it("places each line in its run and opens a day section per calendar day", () => {
    const items = threadLayout(lines, BUYER);
    const shape = items.map((item) =>
      item.kind === "day" ? `day:${item.dayKey}` : `${String(item.message.seq)}:${item.position}:${String(item.own)}`
    );
    expect(shape).toEqual([
      "day:2026-08-20",
      "1:first:false",
      "2:middle:false",
      "3:last:false",
      // Four and five are one sender, but 27 minutes apart: two turns.
      "4:single:true",
      "5:single:true",
      "day:2026-08-21",
      // A new day starts a new run even for the same sender.
      "6:single:true",
      // A system line never joins a run and is never the reader's own.
      "7:single:false",
    ]);
  });

  it("an unknown reader owns nothing", () => {
    expect(threadLayout(lines, null).some((item) => item.kind === "message" && item.own)).toBe(false);
  });

  it("names today and yesterday against the clock it is given", () => {
    const now = new Date(2026, 7, 21, 12, 0);
    expect(dayLabelKind(new Date(2026, 7, 21), now)).toBe("today");
    expect(dayLabelKind(new Date(2026, 7, 20), now)).toBe("yesterday");
    expect(dayLabelKind(new Date(2026, 0, 3), now)).toBe("this_year");
    expect(dayLabelKind(new Date(2025, 11, 31), now)).toBe("older");
  });

  it("ticks: read past the other side's read marker, delivered past its delivery marker", () => {
    const room = conversation({
      participants: [
        { user_id: BUYER, role: "member", last_read_seq: 9 },
        { user_id: SELLER, role: "member", last_read_seq: 3, last_delivered_seq: 5 },
      ],
    });
    expect(messageReceipt({ seq: 3 }, room, BUYER)).toBe("read");
    expect(messageReceipt({ seq: 5 }, room, BUYER)).toBe("delivered");
    expect(messageReceipt({ seq: 6 }, room, BUYER)).toBe("sent");
  });
});

function threadServer(
  items: readonly ChatMessage[],
  send?: Parameters<typeof mockServer>[0][string]
): ReturnType<typeof mockServer> {
  const page = messagePage([]);
  return mockServer({
    ...(send !== undefined ? { [`POST /conversations/${CONVERSATION_ID}/messages`]: send } : {}),
    "GET /messages": { body: { ...page, items: [...items].reverse(), count: items.length } },
    "POST /read": { body: {} },
    "GET /conversations/": { body: conversation() },
  });
}

describe("the default thread draws bubbles", () => {
  it("a run's bubbles carry their corner position, and only the last one has a tail", async () => {
    const server = threadServer([
      at(1, SELLER, "2026-08-20T10:00:00Z"),
      at(2, SELLER, "2026-08-20T10:01:00Z"),
      at(3, BUYER, "2026-08-20T10:02:00Z"),
    ]);
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() => expect(screen.getAllByTestId("chat-bubble")).toHaveLength(3));
    const bubbles = screen.getAllByTestId("chat-bubble");
    expect(bubbles.map((node) => node.getAttribute("data-position"))).toEqual(["first", "last", "single"]);
    expect(bubbles.map((node) => node.className.includes("stapel-chat-tail"))).toEqual([false, true, true]);
    expect(bubbles.map((node) => node.getAttribute("data-own"))).toEqual(["false", "false", "true"]);
    expect(screen.getAllByTestId("chat-day")).toHaveLength(1);
    // The reader's line carries ticks; the conversation says the seller read up to 3.
    const own = bubbles[2] as HTMLElement;
    expect(within(own).getByTestId("chat-message-receipt").getAttribute("data-receipt")).toBe("read");
  });

  it("a send in flight is an outgoing line with a clock, and the box is already empty", async () => {
    let release: (() => void) | null = null;
    const server = threadServer([at(1, SELLER, "2026-08-20T10:00:00Z")], () => ({
      body: message(2, { body: "hello there", sender_id: BUYER }),
    }));
    const slow: typeof server.fetch = (input, init) =>
      init?.method === "POST" && String(input).endsWith("/messages")
        ? new Promise((resolve) => {
            release = () => {
              resolve(server.fetch(input, init));
            };
          })
        : server.fetch(input, init);
    render(
      <TestHarness server={{ ...server, fetch: slow }} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    const input = await screen.findByTestId("chat-composer-input");
    fireEvent.change(input, { target: { value: "hello there" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const pending = await screen.findByTestId("chat-outbox");
    expect(pending.getAttribute("data-status")).toBe("pending");
    expect(within(pending).getByTestId("chat-message-pending")).toBeTruthy();
    expect((input as HTMLTextAreaElement).value).toBe("");
    await act(async () => {
      release?.();
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.queryByTestId("chat-outbox")).toBeNull());
  });

  it("a refused send stays as a failed line that sends again from the line", async () => {
    let attempts = 0;
    const server = threadServer([at(1, SELLER, "2026-08-20T10:00:00Z")], () => {
      attempts += 1;
      return attempts === 1
        ? { status: 503, body: { localizable_error: "error.503.service_unavailable" } }
        : { body: message(2, { body: "try me", sender_id: BUYER }) };
    });
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    const input = await screen.findByTestId("chat-composer-input");
    fireEvent.change(input, { target: { value: "try me" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const failed = await screen.findByTestId("chat-outbox-failed");
    expect(failed).toBeTruthy();
    fireEvent.click(screen.getByTestId("chat-outbox-retry"));
    await waitFor(() => expect(attempts).toBe(2));
    await waitFor(() => expect(screen.queryByTestId("chat-outbox")).toBeNull());
    const sends = server.calls.filter((call) => call.method === "POST" && call.url.endsWith("/messages"));
    expect(sends.map((call) => (call.body as { body: string }).body)).toEqual(["try me", "try me"]);
  });

  it("double-clicking a line replies to it — the send carries reply_to", async () => {
    const server = threadServer([at(1, SELLER, "2026-08-20T10:00:00Z", { id: "m-quoted" })], () => ({
      body: message(2, { body: "yes", sender_id: BUYER, reply_to: "m-quoted" }),
    }));
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    const row = await screen.findByTestId("chat-message");
    fireEvent.doubleClick(row);
    const input = await screen.findByTestId("chat-composer-input");
    fireEvent.change(input, { target: { value: "yes" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(server.calls.some((call) => call.method === "POST" && call.url.endsWith("/messages"))).toBe(true)
    );
    const sent = server.calls.find((call) => call.method === "POST" && call.url.endsWith("/messages"));
    expect((sent?.body as { reply_to?: string }).reply_to).toBe("m-quoted");
  });
});

function descriptor(overrides: Partial<Attachment>): Attachment {
  return {
    key: `product/${"b".repeat(64)}`,
    type: "image",
    mime: "image/jpeg",
    bytes: 240_000,
    name: null,
    ext: ".jpg",
    width: 1600,
    height: 1200,
    aspect: 1.333333,
    square: false,
    animated: false,
    duration_ms: null,
    preview_b64: null,
    preview_kind: null,
    poster_url: null,
    meta_status: "ok",
    meta_reason: null,
    href: "/chat/api/v1/attachments/0",
    variants: [{ tier: "original", branch: null, url: "https://cdn.test/i/orig.jpg", width: 1600, height: 1200 }],
    ...overrides,
  } as Attachment;
}

describe("one message, one bubble", () => {
  it("text with pictures is a single media bubble: the stack first, the text as its caption", async () => {
    const server = threadServer([
      at(1, SELLER, "2026-08-20T10:00:00Z", {
        body: "Here is how it looks today",
        attachments: [descriptor({}), descriptor({ key: `product/${"c".repeat(64)}` })],
      }),
    ]);
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() => expect(screen.getAllByTestId("chat-bubble")).toHaveLength(1));
    const bubble = screen.getByTestId("chat-bubble");
    expect(bubble.className).toContain("stapel-chat-media");
    const stack = within(bubble).getByTestId("chat-attachments");
    expect(stack.getAttribute("data-captioned")).toBe("true");
    const body = within(bubble).getByTestId("chat-message-body");
    // The stack comes before the caption in the one bubble.
    expect(stack.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No shrink-wrap width is written over a media bubble: its media sets it.
    expect(bubble.style.width).toBe("");
  });

  it("a lone file carries the time at the end of its size line", async () => {
    const server = threadServer([
      at(1, SELLER, "2026-08-20T10:00:00Z", {
        body: "",
        attachments: [
          descriptor({ type: "file", mime: "application/pdf", ext: ".pdf", name: "report.pdf", variants: [] }),
        ],
      }),
    ]);
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() => expect(screen.getAllByTestId("chat-bubble")).toHaveLength(1));
    const size = screen.getByTestId("chat-attachment-size");
    const meta = screen.getByTestId("chat-message-meta");
    expect(within(screen.getByTestId("chat-attachment-file")).getByTestId("chat-message-meta")).toBe(meta);
    expect(size.parentElement).toBe(meta.parentElement);
    expect(size.compareDocumentPosition(meta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("the pill composer", () => {
  it("no send disc while empty; it appears inside the pill once there is text", async () => {
    const server = threadServer([at(1, SELLER, "2026-08-20T10:00:00Z")]);
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    const input = await screen.findByTestId("chat-composer-input");
    expect(screen.queryByTestId("chat-composer-send")).toBeNull();
    fireEvent.change(input, { target: { value: "hi" } });
    const pill = screen.getByTestId("chat-composer-pill");
    expect(within(pill).getByTestId("chat-composer-send")).toBeTruthy();
  });

  it("Shift+Enter keeps the line break and sends nothing; Enter sends", async () => {
    const server = threadServer([at(1, SELLER, "2026-08-20T10:00:00Z")], () => ({
      body: message(2, { body: "a", sender_id: BUYER }),
    }));
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    const input = await screen.findByTestId("chat-composer-input");
    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const posts = (): number =>
      server.calls.filter((call) => call.method === "POST" && call.url.endsWith("/messages")).length;
    expect(posts()).toBe(0);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(posts()).toBe(1));
  });

  it("the reply strip names the line being answered and closes", async () => {
    const server = threadServer([at(1, SELLER, "2026-08-20T10:00:00Z", { body: "the question" })]);
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    fireEvent.doubleClick(await screen.findByTestId("chat-message"));
    const strip = await screen.findByTestId("chat-composer-reply");
    expect(strip.textContent).toContain("the question");
    fireEvent.click(screen.getByTestId("chat-composer-reply-close"));
    expect(screen.queryByTestId("chat-composer-reply")).toBeNull();
  });

  it("editing puts the text in the box and Save sends a PATCH, not a new message", async () => {
    const original = at(1, BUYER, "2026-08-20T10:00:00Z", { id: "m-own", body: "helo" });
    const server = mockServer({
      "PATCH /messages/m-own": { body: { ...original, body: "hello", edited: true, rev_seq: 2 } },
      "GET /messages": { body: { ...messagePage([]), items: [original], count: 1 } },
      "POST /read": { body: {} },
      "GET /conversations/": { body: conversation() },
    });
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    const row = await screen.findByTestId("chat-message");
    // The touch long-press opens the actions as a sheet.
    fireEvent.pointerDown(row, { pointerType: "touch", clientX: 10, clientY: 10 });
    await new Promise((resolve) => setTimeout(resolve, 600));
    fireEvent.click(await screen.findByTestId("chat-message-action-edit"));
    const input = (await screen.findByTestId("chat-composer-input")) as HTMLTextAreaElement;
    await waitFor(() => expect(input.value).toBe("helo"));
    expect(screen.getByTestId("chat-composer-edit")).toBeTruthy();
    fireEvent.change(input, { target: { value: "hello" } });
    fireEvent.click(screen.getByTestId("chat-composer-send"));
    await waitFor(() =>
      expect(server.calls.some((call) => call.method === "PATCH")).toBe(true)
    );
    const patch = server.calls.find((call) => call.method === "PATCH");
    expect(patch?.body).toEqual({ body: "hello" });
    expect(server.calls.some((call) => call.method === "POST" && call.url.endsWith("/messages"))).toBe(false);
    await waitFor(() => expect(screen.queryByTestId("chat-composer-edit")).toBeNull());
  });
});
