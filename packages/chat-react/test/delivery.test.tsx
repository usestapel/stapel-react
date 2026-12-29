/**
 * NO MESSAGE AND NO FILE IS LOST, AND NONE IS SENT TWICE — the retry
 * and its key, the refused file and the attachment without a link, over the wire stapel-chat 0.21.2 speaks.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { CdnProvider, createCdnRuntime } from "@stapel/cdn-react";
import { I18nProvider, createI18n } from "@stapel/core";
import { registerChatI18n } from "../src/index.js";
import type { AttachmentUpload } from "../src/index.js";
import { chatI18nBundleRu } from "../src/i18n/ru.js";
import { chatI18nBundleEs } from "../src/i18n/es.js";
import type { Attachment } from "../src/api/types.js";
import { ConversationThreadPanel, MessageAttachments } from "../src/default/index.js";
import { TestHarness } from "./harness.js";
import { deliveryServer } from "./deliveryServer.js";
import type { DeliveryServer } from "./deliveryServer.js";
import { BUYER, CONVERSATION_ID, SELLER, message } from "./fixtures.js";

const cdnRuntime = createCdnRuntime({
  baseUrl: "https://cdn.example/cdn/api/v1",
  fetch: () => Promise.resolve(new Response("{}", { status: 404 })),
  variants: { attempts: 0 },
});

const upload: AttachmentUpload = ({ file, type }) =>
  Promise.resolve({ key: `${type}/${file.name}` });

function mount(server: DeliveryServer, extra: { locale?: string; upload?: AttachmentUpload } = {}) {
  return render(
    <TestHarness server={server} {...(extra.locale ? { locale: extra.locale } : {})}>
      <CdnProvider runtime={cdnRuntime}>
        <ConversationThreadPanel
          conversationId={CONVERSATION_ID}
          viewerId={BUYER}
          upload={extra.upload ?? upload}
        />
      </CdnProvider>
    </TestHarness>
  );
}

async function type(text: string): Promise<void> {
  const input = await screen.findByTestId("chat-composer-input");
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
}

async function attach(name: string, caption: string): Promise<void> {
  const input = await screen.findByTestId("chat-attach-media-input");
  fireEvent.change(input, { target: { files: [new File(["x"], name, { type: "image/png" })] } });
  fireEvent.change(await screen.findByTestId("chat-preview-caption"), { target: { value: caption } });
  fireEvent.click(screen.getByTestId("chat-preview-send"));
}

const line = (): HTMLElement => screen.getByTestId("chat-outbox");
const opening = (): ReturnType<typeof message> => message(1, { sender_id: SELLER, body: "opening" });

describe("an error does not outlive its message", () => {
  it("goes when the retry is delivered", async () => {
    const server = deliveryServer([opening()]);
    server.next({ status: 403, body: { localizable_error: "error.403.chat_send_refused" } });
    mount(server);
    await screen.findByText("opening");
    await type("again");
    await screen.findByText("This message could not be sent");
    fireEvent.click(screen.getByTestId("chat-outbox-retry"));
    await waitFor(() => expect(server.rows).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId("chat-outbox")).toBeNull());
    expect(screen.queryByText("This message could not be sent")).toBeNull();
  });

  it("goes when the message is discarded", async () => {
    const server = deliveryServer([opening()]);
    server.next({ status: 403, body: { localizable_error: "error.403.chat_send_refused" } });
    mount(server);
    await screen.findByText("opening");
    await type("never mind");
    await screen.findByText("This message could not be sent");
    fireEvent.click(screen.getByTestId("chat-outbox-discard"));
    await waitFor(() => expect(screen.queryByTestId("chat-outbox")).toBeNull());
    expect(screen.queryByText("This message could not be sent")).toBeNull();
  });
});

describe("the idempotency key", () => {
  it("a lost answer and a retry make one message, under one key", async () => {
    const server = deliveryServer([opening()]);
    server.next("lost");
    // The history does not show the stored row, so the line stays to be retried.
    const blind: typeof server.fetch = (input, init) =>
      server.sends.length < 2 && String(input).includes("anchor=")
        ? Promise.reject(new TypeError("Failed to fetch"))
        : server.fetch(input, init);
    mount({ ...server, fetch: blind });
    await screen.findByText("opening");
    await type("once");
    await screen.findByTestId("chat-outbox-failed");
    fireEvent.click(screen.getByTestId("chat-outbox-retry"));
    await waitFor(() => expect(server.sends).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId("chat-outbox")).toBeNull());
    expect(server.sends[0]?.client_msg_id).toBeTruthy();
    expect(server.sends[1]?.client_msg_id).toBe(server.sends[0]?.client_msg_id);
    expect(server.rows.filter((row) => row.body === "once")).toHaveLength(1);
    expect(screen.getAllByText("once")).toHaveLength(1);
  });

  it("two messages with the same words are two messages", async () => {
    const server = deliveryServer([opening()]);
    mount(server);
    await screen.findByText("opening");
    await type("ok");
    await waitFor(() => expect(server.rows).toHaveLength(2));
    await type("ok");
    await waitFor(() => expect(server.rows).toHaveLength(3));
    expect(server.sends[0]?.client_msg_id).not.toBe(server.sends[1]?.client_msg_id);
  });

  it("the history that brings the message settles its failed line", async () => {
    const server = deliveryServer([opening()]);
    server.next("lost");
    mount(server);
    await screen.findByText("opening");
    await type("arrived anyway");
    // The answer is lost; the next poll reads the stored row.
    await waitFor(() => expect(screen.getAllByTestId("chat-message")).toHaveLength(2));
    await waitFor(() => expect(screen.queryByTestId("chat-outbox")).toBeNull());
    expect(screen.getAllByText("arrived anyway")).toHaveLength(1);
  });
});

describe("a file the server says is not the sender's", () => {
  it("leaves its message as a failed line, with the reason over the composer", async () => {
    const server = deliveryServer([opening()]);
    server.notOwned.add("image/theirs.png");
    mount(server);
    await screen.findByText("opening");
    await attach("theirs.png", "the invoice");
    await screen.findByTestId("chat-outbox-failed");
    expect(line().textContent).toContain("the invoice");
    expect(line().querySelector("[data-testid='chat-attachments']")).toBeTruthy();
    expect(screen.queryByTestId("chat-outbox-retry")).not.toBeNull();
    expect(screen.queryByText(/is not yours to share/)).not.toBeNull();
    fireEvent.click(screen.getByTestId("chat-outbox-discard"));
    await waitFor(() => expect(screen.queryByTestId("chat-outbox")).toBeNull());
    expect(server.rows).toHaveLength(1);
  });
});

const MEDIA = [
  { type: "image", preview_kind: "blur" },
  { type: "gif", preview_kind: "blur" },
  { type: "video", preview_kind: "poster" },
  { type: "audio", preview_kind: "waveform" },
  { type: "file", preview_kind: null },
] as const;

/** An attachment served without a link, as `attachments.resolve_messages` builds it. */
function linkless(type: string, preview_kind: string | null, reason: string): Attachment {
  return {
    key: `${type}/${"a".repeat(8)}`,
    type,
    name: null,
    mime: null,
    ext: null,
    bytes: null,
    width: null,
    height: null,
    aspect: null,
    square: null,
    animated: null,
    duration_ms: null,
    preview_b64: null,
    preview_kind,
    poster_url: null,
    variants: [],
    href: null,
    meta_status: "partial",
    meta_reason: reason,
  } as unknown as Attachment;
}

/** Every reason 0.21.2 and its CDN put on an attachment, and one nobody knows. */
const REASONS = [
  "not_authorized",
  "cdn_unavailable",
  "unknown_ref",
  "source_missing",
  "not_generated",
  "not_described",
  "ffmpeg_missing",
  "ffprobe_missing",
  "decoder_missing",
  "preview_over_budget",
  "encode_failed",
  "probe_failed",
  "render_failed",
  "tool_timeout",
  "something_new",
];

function Frame(props: { locale: string; children: ReactNode }): ReactElement {
  const engine = createI18n({ locale: props.locale });
  registerChatI18n(engine);
  engine.registerBundle("ru", chatI18nBundleRu);
  engine.registerBundle("es", chatI18nBundleEs);
  return <I18nProvider i18n={engine}>{props.children}</I18nProvider>;
}

describe("an attachment without a link", () => {
  it("each reason a person can act on has its own sentence in every language", () => {
    const words = (locale: string, reason: string): string => {
      const view = render(
        <Frame locale={locale}>
          <MessageAttachments message={{ attachments: [linkless("image", "blur", reason)] }} />
        </Frame>
      );
      const text = screen.getByTestId("chat-attachment-no-link").textContent ?? "";
      view.unmount();
      return text;
    };
    for (const reason of ["not_authorized", "cdn_unavailable", "unknown_ref", "not_generated"]) {
      const said = ["en", "ru", "es"].map((locale) => words(locale, reason));
      expect(new Set(said).size, reason).toBe(3);
      expect(said.join(" "), reason).not.toMatch(/chat\.|_/);
    }
    expect(words("ru", "not_authorized")).toBe(chatI18nBundleRu["chat.attachment.not_authorized"]);
  });

  it("a file the CDN does not know is not offered as a link that answers 404", () => {
    const gone = { ...linkless("file", null, "unknown_ref"), href: "/chat/api/v1/x/attachments/0" };
    render(
      <Frame locale="en">
        <MessageAttachments message={{ attachments: [gone] }} />
      </Frame>
    );
    expect(screen.queryByTestId("chat-attachment-download")).toBeNull();
    expect(screen.getByTestId("chat-attachment-no-link").textContent).toContain("not found");
  });

  it("a message on its way out does not complain about links it cannot have", () => {
    for (const { type } of MEDIA) {
      const view = render(
        <Frame locale="en">
          <MessageAttachments unsent message={{ attachments: [{ key: `${type}/a`, type } as Attachment] }} />
        </Frame>
      );
      expect(screen.queryByTestId("chat-attachment-no-link"), type).toBeNull();
      view.unmount();
    }
  });

  for (const { type, preview_kind } of MEDIA) {
    it(`${type}: says so in words, never in a code`, () => {
      for (const reason of REASONS) {
        const view = render(
          <Frame locale="en">
            <MessageAttachments message={{ attachments: [linkless(type, preview_kind, reason)] }} />
          </Frame>
        );
        const notes = screen.getAllByTestId("chat-attachment-no-link");
        expect(notes, reason).toHaveLength(1);
        expect(notes[0]?.textContent?.length, reason).toBeGreaterThan(10);
        expect(view.container.textContent, reason).not.toContain(reason);
        expect(view.container.textContent, reason).not.toContain("chat.attachment");
        view.unmount();
      }
    });
  }
});
