/**
 * THE INBOX IS A LIST OF PEOPLE, NOT A LIST OF CATEGORIES.
 *
 * The defect these tests pin: every row's title was the conversation KIND, so
 * a seller with ten buyers read ten rows saying "Direct message" and told
 * them apart by the clock. The fix is a host seam, and the two properties
 * that make it a fix rather than a rearrangement are both asserted here:
 *
 *   1. three conversations with three counterparties render three DIFFERENT
 *      names, and
 *   2. they are resolved in ONE batch — the id set is asked about once for
 *      the whole page, never once per row. The count is asserted against a
 *      real `useQuery` inside the fake seam, so "one batch" is measured the
 *      way a host's `useProfilesBatch` would actually behave: per distinct
 *      query key, per fetch, not per render.
 *
 * And the third, which is the one the house has been bitten by before: with
 * NO seam wired the row must say it could not name the person, not fall back
 * to a label that looks deliberate.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useQuery } from "@tanstack/react-query";
import { ConversationListPanel } from "../src/default/index.js";
import type {
  ChatPeopleSlot,
  ChatPerson,
  Conversation,
  LastMessage,
} from "../src/index.js";
import { TestHarness, mockServer } from "./harness.js";
import {
  BUYER,
  CONVERSATION_ID,
  conversation,
  conversationPage,
  lastMessage,
  wordlessLastMessage,
} from "./fixtures.js";

const NAMES: Readonly<Record<string, string>> = {
  "u-anna": "Anna Petrova",
  "u-boris": "Boris Ivanov",
  "u-clara": "Clara Weiss",
};

/** Three threads, three different people, one reader. */
function threeConversations(): readonly Conversation[] {
  return Object.keys(NAMES).map((sellerId, index) =>
    conversation({
      id: `c-${sellerId}`,
      unread_count: index === 0 ? 2 : 0,
      updated_at: `2026-08-2${index + 1}T10:00:00Z`,
      participants: [
        { user_id: BUYER, role: "member", last_read_seq: 0 },
        { user_id: sellerId, role: "member", last_read_seq: 0 },
      ],
    })
  );
}

/**
 * A people seam shaped like the real one: a batch read behind TanStack, keyed
 * by the id set. `fetches` therefore counts REQUESTS — one per distinct set —
 * which is exactly the number a host wiring `useProfilesBatch` would pay.
 */
function peopleSlot(): { slot: ChatPeopleSlot; fetches: () => number; keys: () => string[] } {
  let fetches = 0;
  const keys: string[] = [];
  // Named as a COMPONENT, because it is one: it calls a hook, exactly as a
  // host's `useProfilesBatch` wiring does.
  function People(props: Parameters<ChatPeopleSlot>[0]) {
    const key = [...props.userIds].sort().join(",");
    const query = useQuery({
      queryKey: ["test-people", key],
      queryFn: () => {
        fetches += 1;
        keys.push(key);
        return Promise.resolve(NAMES);
      },
      enabled: key.length > 0,
    });
    const found = query.data;
    return props.children({
      pending: query.isPending,
      lookup: (userId): ChatPerson | null => {
        const displayName = found?.[userId];
        return displayName === undefined ? null : { userId, displayName };
      },
    });
  }
  return { slot: People, fetches: () => fetches, keys: () => keys };
}

function renderInbox(rows: readonly Conversation[], slot?: ChatPeopleSlot) {
  const server = mockServer({
    "GET /conversations": { body: conversationPage(rows) },
  });
  render(
    <TestHarness
      server={server}
      realtime={{ socketUrl: null }}
      {...(slot !== undefined ? { slots: { people: slot } } : {})}
    >
      <ConversationListPanel viewerId={BUYER} openHref={(id) => `/chat/${id}`} />
    </TestHarness>
  );
  return server;
}

describe("the inbox names the person, not the kind", () => {
  it("renders three different counterparties, resolved in ONE batch", async () => {
    const people = peopleSlot();
    renderInbox(threeConversations(), people.slot);

    await waitFor(() =>
      expect(screen.getAllByTestId("chat-conversation-row")).toHaveLength(3)
    );
    for (const displayName of Object.values(NAMES)) {
      await waitFor(() => expect(screen.getByText(displayName)).toBeTruthy());
    }

    // The kind is no longer a title anywhere on this screen.
    expect(screen.queryByText("Direct message")).toBeNull();

    // ONE request for the whole page — the claim, measured. A per-row seam
    // would have produced three distinct keys and three fetches.
    expect(people.fetches()).toBe(1);
    expect(people.keys()).toEqual(["u-anna,u-boris,u-clara"]);
  });

  it("without a seam it says the name is unavailable — never the kind", async () => {
    renderInbox(threeConversations());
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-conversation-row")).toHaveLength(3)
    );
    // The honest sentence, three times — a row that cannot name its person
    // must look unfinished, because it is.
    expect(screen.getAllByText("Name unavailable")).toHaveLength(3);
    expect(screen.queryByText("Direct message")).toBeNull();
  });

  it("a support case is named by its kind — there is no person to name", async () => {
    const people = peopleSlot();
    renderInbox(
      [
        conversation({
          id: "c-support",
          kind: "support",
          support_status: "open",
          participants: [{ user_id: BUYER, role: "member", last_read_seq: 0 }],
        }),
      ],
      people.slot
    );
    await waitFor(() => expect(screen.getByText("Support")).toBeTruthy());
  });

  it("keeps the server's unread badge and its accessible sentence", async () => {
    const people = peopleSlot();
    renderInbox(threeConversations(), people.slot);
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-conversation-row")).toHaveLength(3)
    );
    expect(screen.getByLabelText("2 unread")).toBeTruthy();
  });

  it("draws the line the ROW carries, on first paint, and asks nobody for it", async () => {
    // The projection (stapel-chat 0.8.3) arrives with the page, so a preview
    // is there before any thread has been opened — and the list still does
    // not spend a `GET /messages?limit=1` per row to invent one, which is the
    // fifty-request alternative the projection exists to end.
    const people = peopleSlot();
    const rows = threeConversations().map((row, index) =>
      index === 0
        ? { ...row, last_message: lastMessage({ body_preview: "Still available?" }) }
        : row
    );
    const server = mockServer({
      "GET /conversations": { body: conversationPage(rows) },
    });
    render(
      <TestHarness
        server={server}
        realtime={{ socketUrl: null }}
        slots={{ people: people.slot }}
      >
        <ConversationListPanel viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-conversation-row")).toHaveLength(3)
    );
    expect(screen.getByTestId("chat-row-preview").textContent).toBe(
      "Still available?"
    );
    expect(server.calls.filter((call) => call.url.includes("/messages"))).toEqual([]);
  });

  it("a thread nobody has written in draws no line at all", async () => {
    // `last_message: null` is the empty thread, and an empty grey strip under
    // the name would say something was said and could not be shown.
    const people = peopleSlot();
    renderInbox(threeConversations(), people.slot);
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-conversation-row")).toHaveLength(3)
    );
    expect(screen.queryAllByTestId("chat-row-preview")).toHaveLength(0);
  });

  it("marks the reader's OWN last line, comparing the id as a string", async () => {
    // A host may hold the viewer id as a number; the wire always sends text.
    const people = peopleSlot();
    const rows = [
      {
        ...(threeConversations()[0] as Conversation),
        last_message: lastMessage({ sender_id: BUYER, body_preview: "On my way" }),
      },
    ];
    const server = mockServer({
      "GET /conversations": { body: conversationPage(rows) },
    });
    render(
      <TestHarness
        server={server}
        realtime={{ socketUrl: null }}
        slots={{ people: people.slot }}
      >
        <ConversationListPanel viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() =>
      expect(screen.getByTestId("chat-row-preview").textContent).toBe(
        "You: On my way"
      )
    );
  });

  it("says what a preview with no words IS, because the SERVER says which", async () => {
    // `body_preview: null` means "this line has no drawable words", and until
    // stapel-chat 0.8.4 nothing on the wire said which of the three cases it
    // was: a tombstone and an attachment-only message arrived as one null with
    // `kind: "text"`, so the row drew "Attachment" over a deleted message.
    // `preview_reason` is that discriminator, and `kind` decides nothing here
    // any more — the system row below carries `kind: "system"` because the
    // server sends one, and the DELETED row is `kind: "text"`, which under the
    // old rule was the arm that guessed.
    const people = peopleSlot();
    const [first, second, third] = threeConversations();
    const rows = [
      {
        ...(first as Conversation),
        last_message: wordlessLastMessage("deleted"),
      },
      {
        ...(second as Conversation),
        last_message: wordlessLastMessage("attachment"),
      },
      {
        ...(third as Conversation),
        last_message: wordlessLastMessage("system"),
      },
    ];
    const server = mockServer({
      "GET /conversations": { body: conversationPage(rows) },
    });
    render(
      <TestHarness
        server={server}
        realtime={{ socketUrl: null }}
        slots={{ people: people.slot }}
      >
        <ConversationListPanel viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-row-preview")).toHaveLength(3)
    );
    const drawn = screen
      .getAllByTestId("chat-row-preview")
      .map((node) => node.textContent);
    // The first is the sentence this pair has carried the copy for since it
    // had an inbox and could not reach until now.
    //
    // THE MARK IS IN FRONT OF TWO OF THE THREE, and the sentence is still
    // there behind it: the glyph is read at a glance in every language, the
    // words are what a reader who gets no pixels is told, and neither
    // replaces the other. The system line gets none — a marker this
    // deployment gave no label to is not a KIND of thing, it is an absence.
    expect(drawn).toEqual([
      "\u{1F6AB} Message deleted",
      "\u{1F4CE} Attachment",
      "System message",
    ]);
    // Hidden from the accessibility tree: "paperclip Attachment" says it twice.
    for (const glyph of screen.getAllByTestId("chat-row-preview-glyph")) {
      expect(glyph.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("draws the WORDS when there is no reason to give — the fourth case", async () => {
    // `preview_reason: null` is what the server sends whenever the line has
    // words, so the reason must not shadow them.
    const people = peopleSlot();
    const rows = [
      {
        ...(threeConversations()[0] as Conversation),
        last_message: lastMessage({
          body_preview: "Still available?",
          preview_reason: null,
        }),
      },
    ];
    const server = mockServer({
      "GET /conversations": { body: conversationPage(rows) },
    });
    render(
      <TestHarness
        server={server}
        realtime={{ socketUrl: null }}
        slots={{ people: people.slot }}
      >
        <ConversationListPanel viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() =>
      expect(screen.getByTestId("chat-row-preview").textContent).toBe(
        "Still available?"
      )
    );
  });

  it("falls back to the pre-0.8.4 reading when a server sends no reason", async () => {
    // The manifest announces `>=0.8 <0.9`, so a deployment on 0.8.3 is inside
    // the range this pair claims and sends a body with no `preview_reason` at
    // all. A blank line there would say "nothing has been said here", which is
    // a DIFFERENT row's sentence — so the old reading stands, on that server
    // only, and `previews.ts` says so where the arm is.
    const people = peopleSlot();
    const [first, second] = threeConversations();
    const legacy = (over: Partial<LastMessage>): LastMessage => {
      const { preview_reason: _dropped, ...rest } = lastMessage(over);
      return rest as LastMessage;
    };
    const rows = [
      {
        ...(first as Conversation),
        last_message: legacy({ kind: "system", sender_id: null, body_preview: null }),
      },
      {
        ...(second as Conversation),
        last_message: legacy({ body_preview: null }),
      },
    ];
    const server = mockServer({
      "GET /conversations": { body: conversationPage(rows) },
    });
    render(
      <TestHarness
        server={server}
        realtime={{ socketUrl: null }}
        slots={{ people: people.slot }}
      >
        <ConversationListPanel viewerId={BUYER} />
      </TestHarness>
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-row-preview")).toHaveLength(2)
    );
    expect(
      screen.getAllByTestId("chat-row-preview").map((node) => node.textContent)
    ).toEqual(["System message", "Attachment"]);
  });
});

/**
 * THE ROW NAMES THE LISTING, NOT JUST ITS TITLE.
 *
 * A row for a conversation with a subject (stapel-chat 0.6.0) used to draw
 * only `subjectRowLabel()`'s title text — the same card already carries a
 * price and a thumbnail (`readSubjectCard`), and a buyer scanning ten threads
 * about ten different listings could not tell them apart by price at a
 * glance, nor recognize one by its photo. The row now draws thumbnail, title
 * and price on one line, and a conversation with no subject — or a subject
 * whose card is missing entirely — renders exactly as it always did.
 */
function listingCard(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    listing_id: "42",
    title: "Bicycle, almost new",
    price: 45000,
    currency: "RUB",
    state: "available",
    url: "/listings/42",
    image: {
      ref: "image/abc",
      preview_b64: "data:image/webp;base64,AAAA",
      variants: [
        { tier: "64", branch: null, url: "/media/cdn/image/abc/64.webp", width: 64 },
        { tier: "240", branch: "w", url: "/media/cdn/image/abc/240w.webp", width: 240 },
      ],
    },
    meta_status: "ok",
    ...overrides,
  };
}

function withListingSubject(card: Record<string, unknown> | null): Conversation {
  return conversation({
    subject: {
      type: "listing",
      key: "42",
      card,
      meta_status: card === null ? "partial" : "ok",
    },
  });
}

describe("the inbox row shows what the conversation is about", () => {
  it("renders the subject's thumbnail and price beside its title", async () => {
    const people = peopleSlot();
    renderInbox([withListingSubject(listingCard())], people.slot);
    await waitFor(() =>
      expect(screen.getByTestId("chat-conversation-row")).toBeTruthy()
    );
    expect(screen.getByTestId("chat-row-subject-title").textContent).toBe(
      "Bicycle, almost new"
    );
    // The price is DATA — `Intl` renders it for the reader's locale, same as
    // the pinned thread card.
    expect(screen.getByTestId("chat-row-subject-price").textContent).toContain(
      "45,000"
    );
    // The smallest variant wide enough for a thumbnail, not a 720px one.
    const thumb = screen.getByTestId("chat-row-subject-thumb");
    expect(thumb.tagName).toBe("IMG");
    expect(thumb.getAttribute("src")).toBe("/media/cdn/image/abc/240w.webp");
    expect(thumb.getAttribute("alt")).toBe("Bicycle, almost new");
  });

  it("a conversation without a subject renders as it always did", async () => {
    const people = peopleSlot();
    renderInbox(threeConversations(), people.slot);
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-conversation-row")).toHaveLength(3)
    );
    expect(screen.queryByTestId("chat-row-subject")).toBeNull();
    expect(screen.queryByTestId("chat-row-subject-thumb")).toBeNull();
  });

  it("a subject with no photo draws the themed placeholder, never a broken image", async () => {
    const people = peopleSlot();
    renderInbox([withListingSubject(listingCard({ image: null }))], people.slot);
    await waitFor(() =>
      expect(screen.getByTestId("chat-row-subject-thumb")).toBeTruthy()
    );
    const thumb = screen.getByTestId("chat-row-subject-thumb");
    expect(thumb.tagName).toBe("DIV");
    expect(thumb.getAttribute("data-photo")).toBe("none");
    // Still the title and price — only the photo is missing.
    expect(screen.getByTestId("chat-row-subject-title").textContent).toBe(
      "Bicycle, almost new"
    );
  });

  it("a subject whose card could not be built draws no subject line at all", async () => {
    const people = peopleSlot();
    renderInbox([withListingSubject(null)], people.slot);
    await waitFor(() =>
      expect(screen.getByTestId("chat-conversation-row")).toBeTruthy()
    );
    expect(screen.queryByTestId("chat-row-subject")).toBeNull();
  });
});

/**
 * D420 — THE INBOX HAD NO WAY TO THE LISTING.
 *
 * `chat-conversation-row` carried the thumbnail and the price the subject
 * card already knew, and not one `a[href^="/l/"]`: a seller reading "Still
 * available?" could see WHICH thing was being asked about and had to go find
 * it again by hand. And the photo behind that thumbnail is 120×160 — the
 * frame it was drawn into was 24×24, so a quarter of every listing photo in
 * the inbox was cropped away by a shape that had nothing to do with it.
 *
 * The two properties are asserted apart, because they fail apart: a link that
 * swallowed the row would "fix" the first and break the thread, and a frame
 * that merely grew would fix nothing at all without `object-fit: cover`.
 */
describe("the inbox row leads to the listing, without taking the thread with it", () => {
  it("makes the subject title a link to the subject's own page", async () => {
    const people = peopleSlot();
    renderInbox([withListingSubject(listingCard({ url: "/l/42" }))], people.slot);
    await waitFor(() =>
      expect(screen.getByTestId("chat-row-subject-link")).toBeTruthy()
    );
    const link = screen.getByTestId("chat-row-subject-link");
    expect(link.tagName).toBe("A");
    // The card's OWN url — the field the subject provider already serves, so
    // a deployment that resolves subjects gets the link without wiring one.
    expect(link.getAttribute("href")).toBe("/l/42");
    expect(link.textContent).toContain("Bicycle, almost new");
  });

  it("shows the title as text when the card's address has another scheme", async () => {
    const people = peopleSlot();
    renderInbox([withListingSubject(listingCard({ url: "data:text/html,x" }))], people.slot);
    const title = await screen.findByTestId("chat-row-subject-title");
    expect(title.textContent).toBe("Bicycle, almost new");
    expect(screen.queryByTestId("chat-row-subject-link")).toBeNull();
  });

  it("keeps the row's own control — the thread still opens", async () => {
    // The whole risk of adding a second destination to a row that IS one
    // control: the two hit areas are separate, and the row's own is untouched.
    const opened = vi.fn();
    const people = peopleSlot();
    const server = mockServer({
      "GET /conversations": {
        body: conversationPage([withListingSubject(listingCard({ url: "/l/42" }))]),
      },
    });
    render(
      <TestHarness
        server={server}
        realtime={{ socketUrl: null }}
        slots={{ people: people.slot }}
      >
        <ConversationListPanel viewerId={BUYER} onOpen={opened} />
      </TestHarness>
    );
    const row = await screen.findByTestId("chat-conversation-row");
    // The subject link is NOT inside the row's open control, because neither
    // an anchor nor a `role="button"` may contain a link.
    const control = row.querySelector("[data-chat-row-open]");
    expect(control).not.toBeNull();
    expect(control?.querySelector("[data-testid='chat-row-subject-link']")).toBeNull();
    fireEvent.click(row.querySelector("[data-chat-row-clock]") as Element);
    await waitFor(() => expect(opened).toHaveBeenCalledWith(CONVERSATION_ID));
  });

  it("a host resolver outranks the card, and its silence means plain text", async () => {
    const people = peopleSlot();
    const server = mockServer({
      "GET /conversations": {
        body: conversationPage([withListingSubject(listingCard({ url: "/l/42" }))]),
      },
    });
    render(
      <TestHarness
        server={server}
        realtime={{ socketUrl: null }}
        slots={{ people: people.slot }}
      >
        <ConversationListPanel viewerId={BUYER} subjectHref={() => undefined} />
      </TestHarness>
    );
    await waitFor(() =>
      expect(screen.getByTestId("chat-row-subject-title")).toBeTruthy()
    );
    // A host that says "this subject has nowhere to go" is obeyed — the card's
    // own url is not quietly used instead.
    expect(screen.queryByTestId("chat-row-subject-link")).toBeNull();
  });

  it("draws the thumbnail in a portrait frame, cropped rather than squeezed", async () => {
    const people = peopleSlot();
    renderInbox([withListingSubject(listingCard())], people.slot);
    await waitFor(() =>
      expect(screen.getByTestId("chat-row-subject-thumb")).toBeTruthy()
    );
    const thumb = screen.getByTestId("chat-row-subject-thumb") as HTMLElement;
    // 24 × 32 — two steps of the token scale, a 3:4 frame for a 120×160 photo,
    // and `cover` so the photo keeps its own aspect inside it.
    expect(thumb.style.width).toBe("24px");
    expect(thumb.style.height).toBe("32px");
    expect(thumb.style.objectFit).toBe("cover");
  });
});
