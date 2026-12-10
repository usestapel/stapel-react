/**
 * REPLIES — what a quote says about its original, the strip above the
 * composer, and the jump to the original (from a quote and from a link).
 *
 * The rules are tested as data first (`chatQuote` / `chatQuoteLine`), then the
 * default skin is driven over the real transport: history pages are served the
 * way core's `AnchorPagination` serves them (newest first, `next_anchor` on the
 * oldest seq), so the paging the jump does is the paging production does.
 */
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "@stapel/core";
import { ConversationThreadPanel } from "../src/default/index.js";
import {
  MESSAGE_JUMP_MAX_PAGES,
  chatQuote,
  chatQuoteLine,
  registerChatI18n,
  useMessageJump,
} from "../src/index.js";
import { registerChatI18nRu } from "../src/i18n/ru.js";
import type { ChatSlots } from "../src/index.js";
import type { Attachment, ChatMessage, MessagePage } from "../src/api/types.js";
import { mockServer, TestHarness } from "./harness.js";
import type { RecordedCall } from "./harness.js";
import { BUYER, CONVERSATION_ID, SELLER, conversation, message } from "./fixtures.js";

function picture(overrides: Partial<Attachment> = {}): Attachment {
  return {
    key: `image/${"a".repeat(64)}`,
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
    preview_b64: "data:image/webp;base64,UklGRg==",
    preview_kind: "blur",
    poster_url: null,
    meta_status: "ok",
    meta_reason: null,
    variants: [
      { tier: 160, branch: "w", url: "https://cdn.test/i/160.webp", width: 160, height: 120 },
      { tier: "original", branch: null, url: "https://cdn.test/i/orig.jpg", width: 1600, height: 1200 },
    ],
    ...overrides,
  } as Attachment;
}

/**
 * A history server over `all` (ascending), paging the way stapel-chat does:
 * an unanchored read is the newest `limit`, `direction=next&anchor=<seq>` is
 * the `limit` below that seq, newest first, and `next_anchor` is the oldest
 * seq on the page while older rows remain.
 */
function historyServer(
  all: readonly ChatMessage[],
  options: { readonly subject?: boolean; readonly failOlder?: boolean } = {}
): ReturnType<typeof mockServer> {
  const page = (call: RecordedCall): { status?: number; body: MessagePage | unknown } => {
    const url = new URL(call.url);
    const limit = Number(url.searchParams.get("limit") ?? "50");
    const anchor = url.searchParams.get("anchor");
    if (anchor !== null && options.failOlder === true) {
      return { status: 503, body: { localizable_error: "service_unavailable" } };
    }
    const below = anchor === null ? [...all] : all.filter((row) => row.seq < Number(anchor));
    const slice = below.slice(Math.max(0, below.length - limit));
    const older = below.length > slice.length;
    return {
      body: {
        items: [...slice].reverse(),
        next_anchor: older ? String(slice[0]?.seq ?? "") : null,
        prev_anchor: null,
        has_next: older,
        has_prev: false,
        count: slice.length,
      },
    };
  };
  return mockServer({
    "GET /messages": page,
    "POST /read": { body: {} },
    "GET /conversations/": {
      body: conversation(
        options.subject === true
          ? {
              subject: {
                type: "listing",
                id: "l-1",
                title: "Bicycle",
                state: "active",
                url: null,
                image: null,
              } as unknown as NonNullable<ReturnType<typeof conversation>["subject"]>,
            }
          : { subject: null }
      ),
    },
  });
}

function thread(count: number, extra: Record<number, Partial<ChatMessage>> = {}): ChatMessage[] {
  return Array.from({ length: count }, (_, index) => {
    const seq = index + 1;
    return message(seq, {
      sender_id: seq % 2 === 0 ? BUYER : SELLER,
      created_at: new Date(Date.UTC(2026, 7, 21, 10, 0, seq)).toISOString(),
      ...extra[seq],
    });
  });
}

function rowOf(id: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(`[data-testid="chat-message"][data-message-id="${id}"]`);
  if (row === null) throw new Error(`no row ${id}`);
  return row;
}

describe("reported: a reply to a single-attachment message", () => {
  it("quotes the photo by kind with a thumbnail, never the author alone", async () => {
    const server = historyServer(
      thread(2, {
        1: { id: "m-photo", body: "", attachments: [picture()] },
        2: { body: "nice one", reply_to: "m-photo" },
      })
    );
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    const quote = await screen.findByTestId("chat-bubble-quote");
    expect(within(quote).getByTestId("chat-quote-line").textContent).toBe("Photo");
    expect(within(quote).getByTestId("chat-quote-thumb")).toBeTruthy();
  });
});

describe("reported: a link to a message in a thread with no subject", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("pages history until the message is loaded, scrolls to it and flashes it", async () => {
    const server = historyServer(thread(120), { subject: false });
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <ConversationThreadPanel
          conversationId={CONVERSATION_ID}
          viewerId={BUYER}
          limit={50}
          focusMessageId="m-3"
        />
      </TestHarness>
    );
    await waitFor(() => expect(rowOf("m-3").getAttribute("data-flash")).toBe("true"));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });
});

// ── the rules, as data ──────────────────────────────────────────────────────

function lineOf(original: ChatMessage | null, locale = "en", gone = false): string {
  const engine = createI18n({ locale });
  registerChatI18n(engine);
  if (locale === "ru") registerChatI18nRu(engine);
  const line = chatQuoteLine(chatQuote(original, { gone }), engine.t, engine.tPlural);
  return line.detail === null ? line.label : `${line.label} | ${line.detail}`;
}

const clip = (overrides: Partial<Attachment> = {}): Attachment =>
  picture({
    key: `video/${"b".repeat(64)}`,
    type: "video",
    mime: "video/mp4",
    duration_ms: 14_200,
    preview_kind: "poster",
    poster_url: "https://cdn.test/v/poster.jpg",
    ...overrides,
  });
const voice = (overrides: Partial<Attachment> = {}): Attachment =>
  picture({
    key: `audio/${"c".repeat(64)}`,
    type: "audio",
    mime: "audio/ogg",
    width: null,
    height: null,
    aspect: null,
    duration_ms: 14_000,
    preview_kind: "waveform",
    variants: [],
    ...overrides,
  });
const doc = (overrides: Partial<Attachment> = {}): Attachment =>
  picture({
    key: `file/${"d".repeat(64)}`,
    type: "file",
    mime: "application/pdf",
    name: "contract-final.pdf",
    ext: ".pdf",
    width: null,
    height: null,
    aspect: null,
    preview_b64: null,
    preview_kind: null,
    variants: [],
    ...overrides,
  });
const point = (title?: string): Attachment =>
  ({
    key: null,
    type: "location",
    lat: 41.39,
    lon: 2.17,
    ...(title === undefined ? {} : { title }),
  }) as unknown as Attachment;

function only(...attachments: Attachment[]): ChatMessage {
  return message(1, { body: "", attachments });
}

describe("chatQuote / chatQuoteLine — what a quote says", () => {
  it("1. text: the original's words on one line", () => {
    expect(lineOf(message(1, { body: "first line\n  second   line" }))).toBe("first line second line");
  });

  it("2. a single attachment: its kind, with the detail the kind has", () => {
    expect(lineOf(only(picture()))).toBe("Photo");
    expect(lineOf(only(picture({ type: "gif", animated: true })))).toBe("GIF");
    expect(lineOf(only(clip()))).toBe("Video | 0:14");
    expect(lineOf(only(voice()))).toBe("Voice message | 0:14");
    expect(lineOf(only(doc()))).toBe("contract-final.pdf");
    expect(lineOf(only(point("Sagrada Família")))).toBe("Sagrada Família");
  });

  it("2a. no name, no title, no measured length: the kind alone, never an invented detail", () => {
    expect(lineOf(only(doc({ name: null })))).toBe("File");
    expect(lineOf(only(point()))).toBe("Location");
    expect(lineOf(only(voice({ duration_ms: null })))).toBe("Voice message");
  });

  it("3. a picture or a clip lends the thumbnail; a voice note, a file and a point do not", () => {
    expect(chatQuote(only(picture())).thumbnail?.type).toBe("image");
    expect(chatQuote(only(clip())).thumbnail?.type).toBe("video");
    expect(chatQuote(only(voice())).thumbnail).toBeNull();
    expect(chatQuote(only(doc())).thumbnail).toBeNull();
    expect(chatQuote(only(point())).thumbnail).toBeNull();
    expect(chatQuote(only(doc(), picture())).thumbnail?.type).toBe("image");
  });

  it("4. a captioned picture quotes the caption, with the picture's thumbnail", () => {
    const captioned = message(1, { body: "the bike", attachments: [picture()] });
    expect(lineOf(captioned)).toBe("the bike");
    expect(chatQuote(captioned).thumbnail).not.toBeNull();
  });

  it("5. several attachments: a counted family, in every shipped locale", () => {
    expect(lineOf(only(picture(), picture(), picture()))).toBe("3 photos");
    expect(lineOf(only(clip(), clip()))).toBe("2 videos");
    expect(lineOf(only(doc(), doc()))).toBe("2 files");
    expect(lineOf(only(picture(), doc()))).toBe("2 attachments");
    expect(lineOf(only(doc(), doc(), doc(), doc(), doc()), "ru")).toBe("5 файлов");
    expect(lineOf(only(picture(), voice()), "ru")).toBe("2 вложения");
  });

  it("6. a deleted, hidden or moved original says so and shows nothing it had", () => {
    const tomb = message(1, { body: "", attachments: [], deleted: true });
    expect(lineOf(tomb)).toBe("Message deleted");
    expect(chatQuote(tomb).thumbnail).toBeNull();
    expect(lineOf(message(1, { body: "", hidden: true }))).toBe("Message hidden");
    // A moderator reads a hidden original's text; a quote is a shared surface.
    expect(lineOf(message(1, { body: "rude words", hidden: true, attachments: [picture()] }))).toBe(
      "Message hidden"
    );
    expect(lineOf(message(1, { body: "", moved_to: "m-9" }))).toBe("Message moved to another room");
  });

  it("7. an original not loaded is an earlier message; one proven absent is unavailable", () => {
    expect(lineOf(null)).toBe("Earlier message");
    expect(lineOf(null, "en", true)).toBe("Message unavailable");
    expect(lineOf(null, "ru", true)).toBe("Сообщение недоступно");
  });
});

// ── the default skin ────────────────────────────────────────────────────────

const NAMES: Readonly<Record<string, string>> = { [SELLER]: "Marta" };
const people: ChatSlots = {
  people: ({ children }) =>
    children({
      pending: false,
      lookup: (userId) => {
        const displayName = NAMES[userId];
        return displayName === undefined ? null : { userId, displayName };
      },
    }),
};

function renderThread(
  server: ReturnType<typeof mockServer>,
  extra: { readonly focusMessageId?: string; readonly limit?: number } = {}
): void {
  render(
    <TestHarness server={server} realtime={{ socketUrl: null }} slots={people}>
      <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} {...extra} />
    </TestHarness>
  );
}

function quoteIn(id: string): HTMLElement {
  return within(rowOf(id)).getByTestId("chat-bubble-quote");
}

describe("the quote in a bubble", () => {
  it("8. names the author — the reader's own line as You — over the content line", async () => {
    renderThread(
      historyServer(
        thread(4, {
          1: { id: "m-theirs", sender_id: SELLER, body: "how much?" },
          2: { id: "m-mine", sender_id: BUYER, body: "", attachments: [voice()] },
          3: { id: "m-r1", sender_id: BUYER, body: "200", reply_to: "m-theirs" },
          4: { id: "m-r2", sender_id: SELLER, body: "ok", reply_to: "m-mine" },
        })
      )
    );
    await waitFor(() => expect(screen.getAllByTestId("chat-bubble-quote")).toHaveLength(2));
    expect(within(quoteIn("m-r1")).getByTestId("chat-quote-author").textContent).toBe("Marta");
    expect(within(quoteIn("m-r1")).getByTestId("chat-quote-line").textContent).toBe("how much?");
    expect(within(quoteIn("m-r2")).getByTestId("chat-quote-author").textContent).toBe("You");
    expect(within(quoteIn("m-r2")).getByTestId("chat-quote-detail").textContent).toBe("0:14");
  });

  it("9. a deleted original keeps its author and says it was deleted, with no thumbnail", async () => {
    renderThread(
      historyServer(
        thread(2, {
          1: { id: "m-gone", sender_id: SELLER, body: "", attachments: [], deleted: true },
          2: { id: "m-r", body: "what was it?", reply_to: "m-gone" },
        })
      )
    );
    const quote = await waitFor(() => quoteIn("m-r"));
    expect(within(quote).getByTestId("chat-quote-author").textContent).toBe("Marta");
    expect(within(quote).getByTestId("chat-quote-line").textContent).toBe("Message deleted");
    expect(within(quote).queryByTestId("chat-quote-thumb")).toBeNull();
  });

  it("10. the reply strip shows the same content as the quote, and closing or sending clears it", async () => {
    const all = thread(1, { 1: { id: "m-photo", sender_id: SELLER, body: "", attachments: [picture()] } });
    const server = mockServer({
      "POST /messages": { body: message(2, { body: "nice", reply_to: "m-photo" }) },
      "GET /messages": {
        body: { items: all, next_anchor: null, prev_anchor: null, has_next: false, has_prev: false, count: 1 },
      },
      "POST /read": { body: {} },
      "GET /conversations/": { body: conversation({ subject: null }) },
    });
    renderThread(server);
    fireEvent.doubleClick(await waitFor(() => rowOf("m-photo")));
    const strip = await screen.findByTestId("chat-composer-reply");
    expect(within(strip).getByTestId("chat-quote-author").textContent).toBe("Marta");
    expect(within(strip).getByTestId("chat-quote-line").textContent).toBe("Photo");
    expect(within(strip).getByTestId("chat-quote-thumb")).toBeTruthy();
    expect(strip.getAttribute("aria-label")).toBe("Reply to Marta");
    fireEvent.click(screen.getByTestId("chat-composer-reply-close"));
    expect(screen.queryByTestId("chat-composer-reply")).toBeNull();

    fireEvent.doubleClick(rowOf("m-photo"));
    await screen.findByTestId("chat-composer-reply");
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "nice" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(screen.queryByTestId("chat-composer-reply")).toBeNull());
    const sent = server.calls.find((call) => call.method === "POST" && call.url.includes("/messages"));
    expect((sent?.body as { reply_to?: string }).reply_to).toBe("m-photo");
  });
});

describe("the jump to the original", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("11. a quote whose original is loaded scrolls to it and flashes it for about 1.5 s", async () => {
    renderThread(historyServer(thread(3, { 3: { body: "re", reply_to: "m-1" } })));
    fireEvent.click(await waitFor(() => quoteIn("m-3")));
    await waitFor(() => expect(rowOf("m-1").getAttribute("data-flash")).toBe("true"));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: "center" }));
    await waitFor(() => expect(rowOf("m-1").getAttribute("data-flash")).toBeNull());
  });

  it("12. an original older than the window: pages are loaded until it is, with a visible state", async () => {
    const server = historyServer(thread(130, { 130: { body: "re", reply_to: "m-2" } }));
    renderThread(server, { limit: 50 });
    const quote = await waitFor(() => quoteIn("m-130"));
    expect(within(quote).getByTestId("chat-quote-line").textContent).toBe("Earlier message");
    expect(within(quote).queryByTestId("chat-quote-author")).toBeNull();
    fireEvent.click(quote);
    expect((await screen.findByTestId("chat-jump")).getAttribute("data-phase")).toBe("seeking");
    await waitFor(() => expect(rowOf("m-2").getAttribute("data-flash")).toBe("true"));
    // Older pages only: the thread's own refetch asks for the tail
    // (`direction=prev`) and may land at any moment the seam polls.
    const pages = server.calls.filter(
      (call) => call.url.includes("/messages") && call.url.includes("direction=next")
    );
    expect(pages).toHaveLength(2);
    // Loaded now, the quote says what the original is.
    expect(within(quoteIn("m-130")).getByTestId("chat-quote-line").textContent).toBe("message 2");
    expect(screen.queryByTestId("chat-jump")).toBeNull();
  });

  it("13. an original absent from the whole history: a stated stop, and the quote stops being a control", async () => {
    renderThread(historyServer(thread(60, { 60: { body: "re", reply_to: "m-nowhere" } })), { limit: 50 });
    fireEvent.click(await waitFor(() => quoteIn("m-60")));
    const note = await screen.findByText("This message is no longer in the conversation");
    expect(note.closest("[data-testid='chat-jump']")?.getAttribute("data-phase")).toBe("missing");
    const quote = quoteIn("m-60");
    expect(quote.tagName).toBe("DIV");
    expect(within(quote).getByTestId("chat-quote-line").textContent).toBe("Message unavailable");
    await waitFor(() => expect(screen.queryByTestId("chat-jump")).toBeNull());
  });

  it("14. a page that fails stops the walk and says so", async () => {
    renderThread(historyServer(thread(60, { 60: { body: "re", reply_to: "m-1" } }), { failOlder: true }), {
      limit: 50,
    });
    fireEvent.click(await waitFor(() => quoteIn("m-60")));
    await screen.findByText("Couldn't reach that message");
    // Not proven absent: the quote stays a control.
    expect(quoteIn("m-60").tagName).toBe("BUTTON");
  });

  it("15. the walk is bounded: the page budget runs out before an unbounded history does", async () => {
    const server = historyServer(thread(400), { subject: false });
    const { result } = renderHook(() => useMessageJump(CONVERSATION_ID, { limit: 20, maxPages: 3 }), {
      wrapper: ({ children }) => (
        <TestHarness server={server} realtime={{ socketUrl: null }}>
          {children}
        </TestHarness>
      ),
    });
    result.current.jump("m-1");
    await waitFor(() => expect(result.current.phase).toBe("missing"));
    expect(result.current.reason).toBe("limit");
    expect(result.current.pages).toBe(3);
    expect(result.current.gone.has("m-1")).toBe(false);
    expect(MESSAGE_JUMP_MAX_PAGES).toBe(30);
  });

  it("16. a link to a message works the same in a thread WITH a subject", async () => {
    renderThread(historyServer(thread(80), { subject: true }), { focusMessageId: "m-5", limit: 50 });
    await waitFor(() => expect(rowOf("m-5").getAttribute("data-flash")).toBe("true"));
  });
});
