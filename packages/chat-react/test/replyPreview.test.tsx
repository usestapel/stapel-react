/**
 * stapel-chat 0.17/0.18: `reply_preview` draws a quote of an original this
 * client has not loaded; capabilities and the single-message read are typed
 * hooks over the real transport.
 */
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { createI18n } from "@stapel/core";
import {
  chatQuote,
  chatQuoteLine,
  registerChatI18n,
  useChatCapabilities,
  useChatMessage,
} from "../src/index.js";
import { registerChatI18nRu } from "../src/i18n/ru.js";
import type { ReplyPreview } from "../src/index.js";
import { ConversationThreadPanel } from "../src/default/index.js";
import { mockServer, TestHarness } from "./harness.js";
import { BUYER, CONVERSATION_ID, SELLER, conversation, message, messagePage } from "./fixtures.js";

function preview(overrides: Partial<ReplyPreview> = {}): ReplyPreview {
  return { id: "m-1", seq: 1, kind: "text", state: "live", text: "see you at six", sender_id: SELLER, ...overrides };
}

function lineOf(p: ReplyPreview, locale = "en"): string {
  const engine = createI18n({ locale });
  registerChatI18n(engine);
  if (locale === "ru") registerChatI18nRu(engine);
  const line = chatQuoteLine(chatQuote(null, { preview: p }), engine.t, engine.tPlural);
  return line.detail === null ? line.label : `${line.label} | ${line.detail}`;
}

describe("a quote drawn from reply_preview", () => {
  it("says the text and keeps the author", () => {
    const quote = chatQuote(null, { preview: preview() });
    expect(quote.state).toBe("visible");
    expect(quote.senderId).toBe(SELLER);
    expect(lineOf(preview())).toBe("see you at six");
  });

  it.each([
    ["deleted", "deleted"],
    ["hidden", "hidden"],
    ["moved", "moved"],
  ] as const)("a %s original says so and draws nothing of what it had", (state, expected) => {
    const quote = chatQuote(null, { preview: preview({ state, text: "" }) });
    expect(quote.state).toBe(expected);
    expect(quote.text).toBe("");
  });

  it("a wordless original reads as its kind, several as a count family", () => {
    const photo = chatQuote(null, { preview: preview({ text: "", attachment_types: ["image"], attachment_count: 1 }) });
    expect(photo.kind).toBe("photo");
    const three = chatQuote(null, { preview: preview({ text: "", attachment_types: ["image"], attachment_count: 3 }) });
    expect(three.kind).toBe("photos");
    const mixed = chatQuote(null, { preview: preview({ text: "", attachment_types: ["image", "file"], attachment_count: 2 }) });
    expect(mixed.kind).toBe("attachments");
    expect(chatQuote(null, { preview: preview({ text: "", attachment_types: ["audio"], attachment_count: 1 }) }).kind).toBe("voice");
  });

  it("a loaded original wins over the preview; without either it is unloaded", () => {
    const loaded = chatQuote(message(1, { body: "fresh" }), { preview: preview() });
    expect(loaded.text).toBe("fresh");
    expect(chatQuote(null).state).toBe("unloaded");
  });

  it("the thread draws the quote of an original that was never loaded", async () => {
    const reply = message(5, { reply_to: "m-1", reply_preview: preview({ text: "see you at six" }) });
    const server = mockServer({
      [`/conversations/${CONVERSATION_ID}/messages`]: {
        body: { ...messagePage([5]), items: [reply] },
      },
      [`/conversations/${CONVERSATION_ID}`]: { body: conversation() },
    });
    render(
      <TestHarness server={server}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </TestHarness>
    );
    const quote = await screen.findByTestId("chat-bubble-quote");
    expect(quote.textContent).toContain("see you at six");
  });
});

describe("capabilities and the single-message read", () => {
  const wrap = (server: ReturnType<typeof mockServer>) =>
    ({ children }: { children: ReactNode }): ReactElement => (
      <TestHarness server={server}>{children}</TestHarness>
    );

  it("useChatCapabilities reads the deployment's axes", async () => {
    const server = mockServer({
      "GET /capabilities": {
        body: {
          attachment_types: [{ name: "image", media: true }],
          activity_states: [{ name: "typing", ttl_s: 5 }],
          chat_kinds: ["direct"],
          attachments: true,
          location_attachments: false,
          attachment_metadata: "cdn",
          max_attachments: 10,
          max_preview_b64_bytes: 4096,
          max_body_length: 4000,
          edit_window_s: 0,
          subject_types: [],
          moderation_target_type: "",
        },
      },
    });
    const { result } = renderHook(() => useChatCapabilities(), { wrapper: wrap(server) });
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.max_body_length).toBe(4000);
  });

  it("useChatMessage reads one message by id", async () => {
    const server = mockServer({
      [`/conversations/${CONVERSATION_ID}/messages/m-9`]: { body: message(9) },
    });
    const { result } = renderHook(() => useChatMessage(CONVERSATION_ID, "m-9"), {
      wrapper: wrap(server),
    });
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.seq).toBe(9);
    expect(server.calls[0]?.method).toBe("GET");
  });
});
