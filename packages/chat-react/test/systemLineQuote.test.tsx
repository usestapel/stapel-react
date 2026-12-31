/**
 * A quote of a system line says what the thread says for that line, never the
 * line's code.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createI18n } from "@stapel/core";
import { chatQuote, chatQuoteLine, registerChatI18n } from "../src/index.js";
import type { ChatMessage, ChatSlots } from "../src/index.js";
import { ConversationThreadPanel } from "../src/default/index.js";
import { mockServer, TestHarness } from "./harness.js";
import { BUYER, CONVERSATION_ID, SELLER, conversation, message, messagePage } from "./fixtures.js";

const slots: ChatSlots = {
  people: ({ children }) =>
    children({
      pending: false,
      lookup: (userId) => (userId === SELLER ? { userId, displayName: "Sam" } : null),
    }),
  systemLine: ({ marker }) => (marker === "video.call.ended" ? "Call ended" : null),
};

const line = (body: string): ChatMessage =>
  message(1, { kind: "system", sender_id: null, body });

/** Draws the line and a reply quoting it; returns both texts. */
async function drawn(original: ChatMessage): Promise<{ thread: string; quote: string }> {
  const reply = message(2, { reply_to: original.id, body: "a reply" });
  const server = mockServer({
    [`/conversations/${CONVERSATION_ID}/messages`]: {
      body: { ...messagePage([2]), items: [reply, original] },
    },
    [`/conversations/${CONVERSATION_ID}`]: { body: conversation() },
  });
  render(
    <TestHarness server={server} slots={slots}>
      <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
    </TestHarness>
  );
  const quote = await screen.findByTestId("chat-quote-line");
  return {
    thread: screen.queryByTestId("chat-system-body")?.textContent ?? "",
    quote: quote.textContent ?? "",
  };
}

describe("a quoted system line", () => {
  it.each([
    ["this module's code", `chat.participant.left:${SELLER}`, "Sam left the conversation"],
    ["the host's code", "video.call.ended:188", "Call ended"],
    ["a code nobody words", "order.status.changed:42", "System message"],
  ])("%s reads as in the thread", async (_case, body, words) => {
    const texts = await drawn(line(body));
    expect(texts.thread).toBe(words);
    expect(texts.quote).toBe(words);
  });

  it("an ordinary original still says its own text", async () => {
    const texts = await drawn(message(1, { body: "order.status.changed:42", sender_id: SELLER }));
    expect(texts.quote).toBe("order.status.changed:42");
  });

  it("is worded for a host drawing the quote itself", () => {
    const engine = createI18n({ locale: "en" });
    registerChatI18n(engine);
    const quote = chatQuote(line("video.call.ended:188"));
    expect(quote.text).toBe("");
    expect(chatQuoteLine(quote, engine.t, engine.tPlural).label).toBe("System message");
    expect(
      chatQuoteLine(quote, engine.t, engine.tPlural, { systemLine: () => "Call ended" }).label
    ).toBe("Call ended");
  });
});
