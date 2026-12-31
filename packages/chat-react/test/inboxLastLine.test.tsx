/**
 * The inbox row's last line says what the last message was: a system line in
 * the thread's own words, an attachment by its kind and number. The wire is
 * stapel-chat's `last_message` with `body` and `attachment_kind`; a server
 * that sends neither keeps the labels the row had.
 */
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n, pluralCategory } from "@stapel/core";
import type { PluralTranslateFn, TranslateFn } from "@stapel/core";
import {
  ConversationListPanel,
  ConversationSplitPanel,
  ConversationThreadPanel,
} from "../src/default/index.js";
import {
  chatInboxStream,
  inboxPreviewLine,
  inboxPreviewMarks,
  previewReason,
  registerChatI18n,
  systemLineWords,
} from "../src/index.js";
import type {
  ChatPeopleSlot,
  ChatSlots,
  ChatSystemLineSlot,
  Conversation,
  LastMessage,
} from "../src/index.js";
import { registerChatI18nRu } from "../src/i18n/ru.js";
import { registerChatI18nEs } from "../src/i18n/es.js";
import {
  ChatServer,
  TestHarness,
  chatMessagePayload,
  installBrowserWebSocket,
  mockServer,
} from "./harness.js";
import type { BrowserWebSocketEnvironment } from "./harness.js";
import {
  BUYER,
  CONVERSATION_ID,
  SELLER,
  conversation,
  conversationPage,
  lastMessage,
  message,
  messagePage,
  wordlessLastMessage,
} from "./fixtures.js";

const NAMES: Readonly<Record<string, string>> = {
  [SELLER]: "Anna",
  [BUYER]: "Boris",
  "u-clara": "Clara",
};

// Names only the ids it was asked about, as a batch read does.
const people: ChatPeopleSlot = ({ userIds, children }) =>
  children({
    pending: false,
    lookup: (userId) => {
      const displayName = userIds.includes(userId) ? NAMES[userId] : undefined;
      return displayName === undefined ? null : { userId, displayName };
    },
  });

/** A deployment's words for the call codes: the person is in the argument. */
const callWords: ChatSystemLineSlot = ({ marker, argument, conversation, nameOf }) => {
  if (marker !== "video.call.missed") return null;
  const name = argument === null ? null : nameOf(argument);
  const who = name === null ? "" : ` from ${name}`;
  return conversation?.kind === "group" ? `Missed group call${who}` : `Missed call${who}`;
};

const systemLast = (body: string, over: Partial<LastMessage> = {}): LastMessage =>
  wordlessLastMessage("system", { body, attachment_kind: "", ...over });

const attached = (kind: string, count: number, type = kind): LastMessage =>
  wordlessLastMessage("attachment", {
    body: "",
    attachment_kind: kind,
    attachment_types: [type],
    attachment_count: count,
  });

function rowWith(last: LastMessage, over: Partial<Conversation> = {}): Conversation {
  return conversation({ last_message: last, ...over });
}

const group: Partial<Conversation> = {
  id: "c-group",
  kind: "group",
  participants: [
    { user_id: BUYER, role: "member", last_read_seq: 0 },
    { user_id: SELLER, role: "member", last_read_seq: 0 },
    { user_id: "u-clara", role: "member", last_read_seq: 0 },
  ],
};

async function drawn(rows: readonly Conversation[], slots: ChatSlots = {}): Promise<string[]> {
  const server = mockServer({ "GET /conversations": { body: conversationPage(rows) } });
  render(
    <TestHarness server={server} slots={{ people, ...slots }}>
      <ConversationListPanel viewerId={BUYER} openHref={(id) => `/chat/${id}`} />
    </TestHarness>
  );
  await waitFor(() =>
    expect(screen.getAllByTestId("chat-row-preview")).toHaveLength(rows.length)
  );
  return screen.getAllByTestId("chat-row-preview").map((node) => node.textContent ?? "");
}

describe("a system line on the row", () => {
  it("words a missed call in a private and a group conversation with the host's one registration", async () => {
    const lines = await drawn(
      [
        rowWith(systemLast(`video.call.missed:${SELLER}`)),
        rowWith(systemLast("video.call.missed:u-clara"), group),
      ],
      { systemLine: callWords }
    );
    expect(lines).toEqual(["Missed call from Anna", "Missed group call from Clara"]);
  });

  it("names whom the thread names, the reader included, and keeps this module's words", async () => {
    const lines = await drawn(
      [
        rowWith(systemLast(`chat.participant.left:${SELLER}`)),
        rowWith(systemLast(`chat.participant.left:${BUYER}`), { id: "c-2" }),
        rowWith(systemLast("chat.room.closed:u-clara"), group),
        // Not a participant: the thread cannot name them either.
        rowWith(systemLast("chat.room.reopened:u-clara"), { id: "c-4" }),
      ],
      // A host that knows other codes leaves these to the pair.
      { systemLine: callWords }
    );
    expect(lines).toEqual([
      "Anna left the conversation",
      "Boris left the conversation",
      "Clara closed the room",
      "The other person reopened the room",
    ]);
  });

  it("says System message for a code nobody words, never the code", async () => {
    expect(await drawn([rowWith(systemLast("video.call.ended:188"))])).toEqual([
      "System message",
    ]);
  });

  it("shows prose in a system line as written, on the row as in the thread", async () => {
    const prose = "Moved to Friday. See: the pinned note";
    expect(await drawn([rowWith(systemLast(prose))])).toEqual([prose]);
  });

  it("gives the row the whole width of the list item", async () => {
    await drawn([rowWith(systemLast("video.call.missed"))]);
    expect(screen.getByTestId("chat-conversation-row").style.flex).toBe("1 1 auto");
  });

  it("shows the server's own label where the deployment configured one", async () => {
    const last = systemLast("video.call.missed", {
      body_preview: "Call missed",
      preview_reason: null,
    });
    expect(await drawn([rowWith(last)], { systemLine: callWords })).toEqual(["Call missed"]);
  });

  it("is in the row link's accessible name", async () => {
    await drawn([rowWith(systemLast("video.call.missed"))], { systemLine: callWords });
    expect(screen.getByRole("link", { name: /Missed call/ })).toBeTruthy();
  });

  it("reads the same in the thread, where a host's node still wins", async () => {
    const lines = [
      message(1, { kind: "system", sender_id: null, body: `video.call.missed:${SELLER}` }),
      message(2, { kind: "system", sender_id: null, body: "video.call.ended:188" }),
    ];
    const server = mockServer({
      "GET /messages": { body: { ...messagePage([1]), items: lines } },
      "POST /read": { body: {} },
      "GET /conversations/": { body: conversation() },
    });
    render(
      <TestHarness server={server} slots={{ people, systemLine: callWords }}>
        <ConversationThreadPanel
          conversationId={CONVERSATION_ID}
          viewerId={BUYER}
          renderSystemMessage={(line) =>
            line.body.startsWith("video.call.ended") ? <b>Call 3:08</b> : undefined
          }
        />
      </TestHarness>
    );
    await waitFor(() =>
      expect(
        screen.getAllByTestId("chat-system-body").map((node) => node.textContent)
      ).toEqual(["Missed call from Anna", "Call 3:08"])
    );
  });

  it("says System message in the thread for a code nobody words, and keeps prose", async () => {
    const prose = "Moved to Friday. See: the pinned note";
    const lines = [
      message(1, { kind: "system", sender_id: null, body: "video.call.ended:188" }),
      message(2, { kind: "system", sender_id: null, body: "video.call.declined" }),
      message(3, { kind: "system", sender_id: null, body: prose }),
    ];
    const server = mockServer({
      "GET /messages": { body: { ...messagePage([1]), items: lines } },
      "POST /read": { body: {} },
      "GET /conversations/": { body: conversation() },
    });
    render(
      <TestHarness server={server}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() =>
      expect(
        screen.getAllByTestId("chat-system-body").map((node) => node.textContent)
      ).toEqual(["System message", "System message", prose])
    );
  });

  it("reads the same in the split panel's list", async () => {
    const server = mockServer({
      "GET /conversations": {
        body: conversationPage([rowWith(systemLast("video.call.missed"))]),
      },
    });
    render(
      <TestHarness server={server} slots={{ people, systemLine: callWords }}>
        <ConversationSplitPanel viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() =>
      expect(screen.getByTestId("chat-row-preview").textContent).toBe("Missed call")
    );
  });
});

describe("what was attached", () => {
  const KINDS = ["photo", "audio", "video", "file", "location", "gif"] as const;

  it("words one and several of each kind, and a mix, with no +N beside the number", async () => {
    const rows = [
      ...KINDS.map((kind) => rowWith(attached(kind, 1), { id: `one-${kind}` })),
      ...KINDS.map((kind) => rowWith(attached(kind, 3), { id: `many-${kind}` })),
      rowWith(attached("mixed", 4, "image"), { id: "mix" }),
    ];
    const lines = await drawn(rows);
    expect(lines.map((line) => line.replace(/^\S+ /, ""))).toEqual([
      "Photo",
      "Voice message",
      "Video",
      "File",
      "Location",
      "GIF",
      "3 photos",
      "3 voice messages",
      "3 videos",
      "3 files",
      "3 locations",
      "3 GIFs",
      "4 attachments",
    ]);
    expect(lines.join("")).not.toContain("+");
  });

  it("asks the host about its own kind, with the count, and only about that", async () => {
    const attachmentKind = vi.fn<NonNullable<ChatSlots["attachmentKind"]>>(
      ({ kind, count }) => (kind === "sticker" ? `${count} stickers` : null)
    );
    const lines = await drawn(
      [
        rowWith(attached("sticker", 2)),
        rowWith(attached("poll", 2), { id: "c-poll" }),
        rowWith(attached("photo", 1, "image"), { id: "c-photo" }),
      ],
      { attachmentKind }
    );
    expect(lines).toEqual([
      "\u{1F4CE} 2 stickers",
      // Nobody has a word for it: the generic one, and the number stays a mark.
      "\u{1F4CE}+1 Attachment",
      "\u{1F5BC}\u{FE0F} Photo",
    ]);
    expect(new Set(attachmentKind.mock.calls.map(([asked]) => asked.kind))).toEqual(
      new Set(["sticker", "poll"])
    );
  });

  it("names the mark of a captioned photo by its kind", async () => {
    await drawn([
      rowWith(
        lastMessage({
          body_preview: "Look at this one",
          attachment_kind: "photo",
          attachment_types: ["image"],
          attachment_count: 1,
        })
      ),
    ]);
    expect(screen.getByRole("img", { name: "Photo" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Photo Look at this one/ })).toBeTruthy();
  });

  // Each row: kind, count, the line. 1, 21, 2 and 5 take ru's plural forms.
  it.each([
    ["ru", registerChatI18nRu, [
      ["photo", 1, "Фото"], ["photo", 2, "2 фото"], ["video", 5, "5 видео"], ["gif", 2, "2 GIF"],
      ["audio", 1, "Голосовое сообщение"], ["audio", 21, "21 голосовое сообщение"],
      ["audio", 2, "2 голосовых сообщения"], ["audio", 5, "5 голосовых сообщений"],
      ["location", 1, "Геопозиция"], ["location", 21, "21 геопозиция"],
      ["location", 2, "2 геопозиции"], ["location", 5, "5 геопозиций"],
      ["file", 1, "Файл"], ["file", 2, "2 файла"], ["file", 5, "5 файлов"],
      ["mixed", 2, "2 вложения"], ["mixed", 5, "5 вложений"], ["sticker", 2, "Вложение"],
    ]],
    ["es", registerChatI18nEs, [
      ["photo", 1, "Foto"], ["photo", 2, "2 fotos"], ["video", 2, "2 vídeos"],
      ["audio", 1, "Mensaje de voz"], ["audio", 2, "2 mensajes de voz"],
      ["location", 1, "Ubicación"], ["location", 2, "2 ubicaciones"],
      ["gif", 1, "GIF"], ["gif", 2, "2 GIF"], ["file", 2, "2 archivos"],
      ["mixed", 2, "2 adjuntos"], ["sticker", 1, "Archivo adjunto"],
    ]],
  ] as const)("words the kinds in %s", (locale, register, cases) => {
    const engine = createI18n({ locale });
    registerChatI18n(engine);
    register(engine);
    const t: TranslateFn = (key, params) => engine.t(key, params);
    const tPlural: PluralTranslateFn = (key, params) =>
      engine.t(`${key}.${pluralCategory(locale, params.count)}`, params);
    expect(
      cases.map(([kind, count]) =>
        inboxPreviewLine(attached(kind, count), null, t, { tPlural })
      )
    ).toEqual(cases.map(([, , line]) => line));
  });
});

describe("a server that sends neither body nor attachment_kind", () => {
  it("keeps the labels the row had, host words registered or not", async () => {
    const lines = await drawn(
      [
        rowWith(wordlessLastMessage("system")),
        rowWith(wordlessLastMessage("attachment", { attachment_types: ["audio"] }), {
          id: "c-2",
        }),
        rowWith(wordlessLastMessage("attachment", { attachment_count: 3 }), { id: "c-3" }),
        rowWith(wordlessLastMessage("deleted"), { id: "c-4" }),
        rowWith(wordlessLastMessage("hidden"), { id: "c-5" }),
      ],
      { systemLine: () => "never", attachmentKind: () => "never" }
    );
    expect(lines).toEqual([
      // A host asked about no code at all is not asked.
      "System message",
      "\u{1F3A4} Attachment",
      "\u{1F4CE}+2 Attachment",
      "\u{1F6AB} Message deleted",
      "Message hidden",
    ]);
  });
});

describe("code or prose, decided on the whole body", () => {
  const engine = createI18n({ locale: "en" });
  registerChatI18n(engine);
  const t: TranslateFn = (key, params) => engine.t(key, params);
  const line = (body: unknown, words = {}): string =>
    inboxPreviewLine(systemLast(body as string), null, t, words);

  it.each([
    "12.30: Anna moved the meeting",
    "31.12.2026",
    "example.com: down again",
    "Dr.Smith: joined",
    "README.md: updated",
    "Done",
    "constructor",
  ])("shows %j as written", (body) => {
    expect(line(body)).toBe(body);
  });

  it.each([
    "order_paid",
    "ORDER_PAID:12",
    "call-missed:4",
    "video.call.ended:188",
    "app.orderPaid:3",
    "app.x:",
    "app.order.paid:Order 12 is ready",
    "  app.order.paid:two\nlines  ",
  ])("reads %j as a code", (body) => {
    expect(line(body)).toBe("System message");
  });

  it("cuts prose to one line of 140 characters", () => {
    expect(line("Moved.\n\n  To   Friday.")).toBe("Moved. To Friday.");
    expect(line("a".repeat(140))).toBe("a".repeat(140));
    expect(line("\u{1F600}".repeat(141))).toBe(`${"\u{1F600}".repeat(139)}\u2026`);
  });

  it("leaves a host's words uncut", () => {
    const words = "w".repeat(200);
    expect(line("app.order.paid", { systemLine: () => words })).toBe(words);
  });

  it("takes an empty answer from either slot as none", () => {
    expect(line("app.order.paid", { systemLine: () => "" })).toBe("System message");
    expect(
      inboxPreviewLine(attached("sticker", 2), null, t, { attachmentKind: () => "" })
    ).toBe("Attachment");
  });

  it("prints no number for a mix of fewer than two", () => {
    const tPlural: PluralTranslateFn = (key, params) => `${key} ${params.count}`;
    for (const count of [0, 1]) {
      expect(inboxPreviewLine(attached("mixed", count), null, t, { tPlural })).toBe(
        "Attachment"
      );
    }
  });

  it("counts one where the server names a kind and sends no count", () => {
    const attachmentKind = vi.fn(({ count }: { count: number }) => `${count} sticker`);
    const last = wordlessLastMessage("attachment", { attachment_kind: "sticker" });
    delete (last as { attachment_count?: unknown }).attachment_count;
    expect(inboxPreviewLine(last, null, t, { attachmentKind })).toBe("1 sticker");
  });

  it("takes a body or a kind that is no string as absent", () => {
    const systemLine = vi.fn(() => "never");
    expect(line(5, { systemLine })).toBe("System message");
    expect(systemLine).not.toHaveBeenCalled();
    const attachmentKind = vi.fn(() => "never");
    const last = attached(7 as unknown as string, 2, "image");
    expect(inboxPreviewLine(last, null, t, { attachmentKind })).toBe("Attachment");
    expect(attachmentKind).not.toHaveBeenCalled();
  });

  it("looks nothing up past a table's own keys", () => {
    const context = {
      t,
      tPlural: (key: string) => key,
      conversation: undefined,
      nameOf: () => null,
    };
    expect(systemLineWords("constructor", context, undefined)).toBeNull();
    expect(
      previewReason(lastMessage({ preview_reason: "constructor" as never }))
    ).toBeUndefined();
    expect(inboxPreviewMarks(attached("file", 1, "constructor")).glyphs).toEqual([
      "\u{1F4CE}",
    ]);
  });

  it("shows the label of a server that sends no preview_reason", () => {
    const last = systemLast("video.call.missed", { body_preview: "Call missed" });
    delete (last as { preview_reason?: unknown }).preview_reason;
    expect(inboxPreviewLine(last, null, t)).toBe("Call missed");
  });
});

describe("a host's slot that fails", () => {
  it.each([
    [
      "throws",
      (): never => {
        throw new Error("boom");
      },
    ],
    ["answers with no string", () => ({ text: "Call" }) as unknown as string],
  ])("costs one row its words and is reported once: it %s", async (_, fail) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const systemLine: ChatSystemLineSlot = (asked) =>
      asked.marker === "app.order.paid" ? fail() : "Missed call";
    const attachmentKind = () => fail();
    const lines = await drawn(
      [
        rowWith(systemLast("app.order.paid")),
        rowWith(systemLast("app.order.paid"), { id: "c-2" }),
        rowWith(systemLast("video.call.missed"), { id: "c-3" }),
        rowWith(attached("sticker", 1), { id: "c-4" }),
      ],
      { systemLine, attachmentKind }
    );
    expect(lines).toEqual([
      "System message",
      "System message",
      "Missed call",
      "\u{1F4CE} Attachment",
    ]);
    const said = error.mock.calls.filter(([first]) =>
      String(first).startsWith("@stapel/chat-react")
    );
    // Once for each of the two slots, however many rows asked and redrew.
    expect(said).toHaveLength(2);
    error.mockRestore();
  });
});

describe("a chat.inbox signal", () => {
  let env: BrowserWebSocketEnvironment;
  beforeEach(() => {
    env = installBrowserWebSocket();
  });
  afterEach(() => {
    env.restore();
  });

  it("leaves the row reading as it does after a reload", async () => {
    let last: LastMessage = lastMessage();
    const server = mockServer({
      "GET /conversations": () => ({ body: conversationPage([rowWith(last)]) }),
    });
    render(
      <TestHarness
        server={server}
        realtime={{ socketUrl: "wss://chat.test" }}
        slots={{ people, systemLine: callWords }}
      >
        <ConversationListPanel viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() => expect(env.sockets.length).toBe(1));
    const consumer = new ChatServer(env.last(), {
      stream: chatInboxStream(BUYER).key,
      ephemeral: true,
    });
    act(() => {
      consumer.accept();
    });
    await waitFor(() => expect(screen.getByTestId("chat-row-preview")).toBeTruthy());

    last = systemLast(`video.call.missed:${SELLER}`, { seq: 9 });
    act(() => {
      consumer.signal("chat.inbox", {
        conversation_id: CONVERSATION_ID,
        conversation_kind: "direct",
        last_seq: 9,
        message: chatMessagePayload({ seq: 9, conversationId: CONVERSATION_ID }),
      });
    });
    await waitFor(() =>
      expect(screen.getByTestId("chat-row-preview").textContent).toBe(
        "Missed call from Anna"
      )
    );
  });
});
