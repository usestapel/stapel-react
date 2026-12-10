/**
 * REPLIES — the quote for every kind of original, and the jump to it.
 *
 * One thread whose first half is one original of each kind (text, photo, GIF,
 * an album, a clip, a voice note, a document, a shared point, a mixed pair, a
 * deleted and a hidden line) and whose second half answers each of them, plus
 * one reply to a line older than the loaded window. Double-clicking an
 * original opens the reply strip with the same content the quote shows.
 */
import type { ReactElement } from "react";
import { defineDemo } from "@stapel/showcase";
import { ConversationThreadPanel } from "../src/default/ConversationThreadPanel.js";
import type { Attachment, ChatMessage } from "../src/api/types.js";
import {
  ChatDemoHarness,
  DEMO_PENDING,
  DEMO_PHOTO,
  DEMO_THREAD_CONVERSATION,
  DEMO_THREAD_ID,
  messagePage,
  seedAll,
  seedConversation,
  seedThread,
} from "./_harness.js";
import type { DemoHandlers, DemoSeed } from "./_harness.js";

const VIEWER = "u-buyer";
const SELLER = "u-seller";
const HASH = "c".repeat(60);

function descriptor(index: number, overrides: Partial<Attachment>): Attachment {
  return {
    key: `chat/${HASH}${String(1000 + index)}`,
    type: "image",
    mime: "image/jpeg",
    bytes: 1_800_000,
    name: null,
    ext: ".jpg",
    width: 1600,
    height: 1200,
    aspect: 4 / 3,
    square: false,
    animated: false,
    duration_ms: null,
    preview_b64: DEMO_PHOTO,
    preview_kind: "blur",
    poster_url: null,
    meta_status: "ok",
    meta_reason: null,
    href: null,
    variants: [{ tier: "original", branch: null, url: DEMO_PHOTO, width: 1600, height: 1200 }],
    ...overrides,
  } as Attachment;
}

const CLIP = descriptor(10, {
  type: "video",
  mime: "video/mp4",
  ext: ".mp4",
  duration_ms: 42_000,
  width: 1920,
  height: 1080,
  aspect: 16 / 9,
  preview_kind: "poster",
  poster_url: DEMO_PHOTO,
  variants: [],
});
const VOICE = descriptor(11, {
  type: "audio",
  mime: "audio/webm",
  ext: ".webm",
  width: null,
  height: null,
  aspect: null,
  duration_ms: 14_000,
  preview_b64: null,
  preview_kind: "waveform",
  variants: [{ tier: "original", branch: null, url: "data:audio/webm;base64,GkXfo0AgQoaBAUL3gQFC8oEEQvOBCEKCQAR3ZWJt", width: null, height: null }],
});
const DOC = descriptor(12, {
  type: "file",
  mime: "application/pdf",
  ext: ".pdf",
  name: "bicycle-service-history-2019-2026.pdf",
  width: null,
  height: null,
  aspect: null,
  preview_b64: null,
  preview_kind: null,
  variants: [],
});
const POINT = {
  key: null,
  type: "location",
  lat: 52.520008,
  lon: 13.404954,
  accuracy_radius_m: 15,
  title: "Alexanderplatz, by the clock",
  href: null,
} as unknown as Attachment;

function line(
  seq: number,
  sender: string,
  body: string,
  attachments: readonly Attachment[] = [],
  overrides: Partial<ChatMessage> = {}
): ChatMessage {
  const minute = String(seq).padStart(2, "0");
  return {
    id: `m-${String(seq)}`,
    conversation_id: DEMO_THREAD_ID,
    seq,
    rev_seq: seq,
    kind: "text",
    body,
    created_at: `2026-08-21T09:${minute}:00Z`,
    sender_id: sender,
    reply_to: null,
    attachments: [...attachments],
    ...overrides,
  } as ChatMessage;
}

/** The originals, one of each kind, ids m-1 … m-11. */
const ORIGINALS: readonly ChatMessage[] = [
  line(1, SELLER, "It is still for sale — I can also throw in the lights and the lock if you take it this week."),
  line(2, SELLER, "", [descriptor(1, {})]),
  line(3, SELLER, "", [descriptor(2, { type: "gif", animated: true })]),
  line(4, SELLER, "", [descriptor(3, {}), descriptor(4, {}), descriptor(5, {})]),
  line(5, SELLER, "", [CLIP]),
  line(6, SELLER, "", [VOICE]),
  line(7, SELLER, "", [DOC]),
  line(8, SELLER, "", [POINT]),
  line(9, VIEWER, "", [descriptor(6, {}), DOC]),
  line(10, SELLER, "", [], { deleted: true }),
  line(11, SELLER, "", [], { hidden: true }),
];

/** The replies, each quoting one original, ids m-21 … m-32. */
const REPLIES: readonly ChatMessage[] = [
  line(21, VIEWER, "Great, the lock too then", [], { reply_to: "m-1" }),
  line(22, VIEWER, "Looks clean", [], { reply_to: "m-2" }),
  line(23, VIEWER, "Ha", [], { reply_to: "m-3" }),
  line(24, VIEWER, "All three angles, thanks", [], { reply_to: "m-4" }),
  line(25, VIEWER, "The gears sound fine", [], { reply_to: "m-5" }),
  line(26, VIEWER, "OK, after six", [], { reply_to: "m-6" }),
  line(27, VIEWER, "Read it", [], { reply_to: "m-7" }),
  line(28, VIEWER, "I know the place", [], { reply_to: "m-8" }),
  line(29, SELLER, "Got both", [], { reply_to: "m-9" }),
  line(30, VIEWER, "What did you remove?", [], { reply_to: "m-10" }),
  line(31, VIEWER, "Hm", [], { reply_to: "m-11" }),
  line(32, SELLER, "As I said at the start", [], { reply_to: "m-earlier" }),
];

const ALL: readonly ChatMessage[] = [...ORIGINALS, ...REPLIES];

function threadDemo(
  messages: readonly ChatMessage[],
  options: { readonly hasOlder?: boolean; readonly olderPage?: unknown } = {}
): { seed: DemoSeed; handlers: DemoHandlers } {
  return {
    seed: seedAll(
      seedConversation({ ...DEMO_THREAD_CONVERSATION, subject: null }),
      seedThread(DEMO_THREAD_ID, messages, { hasOlder: options.hasOlder ?? false })
    ),
    handlers: {
      ...(options.olderPage !== undefined ? { "anchor=": options.olderPage } : {}),
      "/read": { ok: true },
      "/messages": messagePage(messages),
      "/conversations/": { ...DEMO_THREAD_CONVERSATION, subject: null },
    },
  };
}

const QUOTES_DEMO = threadDemo(ALL);
const SEEKING_DEMO = threadDemo(ALL, { hasOlder: true, olderPage: DEMO_PENDING });
const LINK_DEMO = threadDemo(ORIGINALS);

function Thread(props: {
  demo: { seed: DemoSeed; handlers: DemoHandlers };
  focusMessageId?: string;
}): ReactElement {
  return (
    <ChatDemoHarness seed={props.demo.seed} handlers={props.demo.handlers}>
      <ConversationThreadPanel
        conversationId={DEMO_THREAD_ID}
        viewerId={VIEWER}
        {...(props.focusMessageId === undefined ? {} : { focusMessageId: props.focusMessageId })}
      />
    </ChatDemoHarness>
  );
}

export default defineDemo({
  id: "chat.replies",
  title: "Replies",
  description:
    "What a reply's quote says about its original — the text, or the kind with its detail and a thumbnail for a picture or a clip, or the original's state — and the jump to the original with its flash.",
  component: ConversationThreadPanel,
  tokens: ["brand", "surface-raised", "surface-sunken", "text", "text-muted"],
  variants: {
    quotes: {
      description:
        "One original of each kind and a reply to each: text, photo, GIF, an album, a clip, a voice note, a document, a point, a mixed pair, a deleted and a hidden line, and a reply to a line older than the loaded window.",
      viewport: "phone",
      step: "quotes",
      render: () => <Thread demo={QUOTES_DEMO} />,
    },
    link: {
      description: "Opened by a link to one message, in a thread with no subject: scrolled to it and flashed.",
      viewport: "phone",
      step: "link",
      render: () => <Thread demo={LINK_DEMO} focusMessageId="m-5" />,
    },
    seeking: {
      description: "A quote pressed whose original is older than the window: the history is paged and the thread says so.",
      viewport: "phone",
      step: "seeking",
      render: () => <Thread demo={SEEKING_DEMO} />,
      play: async ({ click }) => {
        await click('[data-message-id="m-32"] [data-testid="chat-bubble-quote"]');
      },
    },
  },
});
