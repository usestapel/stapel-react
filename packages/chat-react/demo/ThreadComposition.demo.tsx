/**
 * THE MESSENGER COMPOSITION — bubbles, every tile kind, the pill composer and
 * the attach menu, on one thread.
 *
 * The mixed conversation carries one of each: a picture pair stacked edge to
 * edge, a captioned photo, a clip (poster, play disc, length), a voice note
 * from each side, a document row, a shared point on its static map, a reply
 * quote, two days with their chips, and runs of grouped bubbles with the tail
 * on the last of each. The composer is wired the way a full deployment wires
 * it: upload (so the attach disc and the mic exist), voice, and location with
 * the permissions host mounted (so the Location item is offered).
 */
import type { ReactElement } from "react";
import { defineDemo } from "@stapel/showcase";
import { CdnProvider, createCdnRuntime } from "@stapel/cdn-react";
import { createPermissions, memoryPromptStore, PermissionsProvider, PermissionStatuses } from "@stapel/permissions-react";
import { PermissionsHost } from "@stapel/permissions-react/default";
import { ConversationThreadPanel } from "../src/default/ConversationThreadPanel.js";
import { AttachMenu } from "../src/default/AttachMenu.js";
import { ChatSkinTheme } from "../src/default/theme.js";
import { ChatMapProvider, LocationTile, StaticMap } from "../src/default/LocationTile.js";
import type { Attachment, ChatMessage } from "../src/api/types.js";
import { useAttachmentDraft } from "../src/index.js";
import type { AttachmentUpload, SendMessageVariables } from "../src/index.js";
import { spacing } from "@stapel/tokens";
import {
  ChatDemoHarness,
  DEMO_BASE,
  DEMO_PHOTO,
  DEMO_THREAD_CONVERSATION,
  DEMO_THREAD_ID,
  messagePage,
  seedAll,
  seedConversation,
  seedFailedSend,
  seedThread,
} from "./_harness.js";
import type { DemoHandlers, DemoSeed } from "./_harness.js";

const VIEWER = "u-buyer";
const SELLER = "u-seller";
const HASH = "b".repeat(64);

/** A wide strip, the shape stapel-cdn's `showwavespic` renders. */
const WAVEFORM: string =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="60"><g fill="#7f9ec4">' +
      [...Array(40).keys()]
        .map((i) => {
          const h = 8 + ((i * 13) % 44);
          return `<rect x="${String(i * 6)}" y="${String(30 - h / 2)}" width="3" height="${String(h)}" rx="1.5"/>`;
        })
        .join("") +
      "</g></svg>"
  );

function descriptor(index: number, overrides: Partial<Attachment>): Attachment {
  return {
    key: `chat/${HASH.slice(0, 60)}${String(1000 + index)}`,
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

function line(
  seq: number,
  sender: string,
  at: string,
  body: string,
  attachments: readonly Attachment[] = [],
  overrides: Partial<ChatMessage> = {}
): ChatMessage {
  return {
    id: `m-${String(seq)}`,
    conversation_id: DEMO_THREAD_ID,
    seq,
    rev_seq: seq,
    kind: "text",
    body,
    created_at: at,
    sender_id: sender,
    reply_to: null,
    attachments: [...attachments],
    ...overrides,
  } as ChatMessage;
}

const AUDIO_URL = "data:audio/webm;base64,GkXfo0AgQoaBAUL3gQFC8oEEQvOBCEKCQAR3ZWJtQoeBAkKFgQIYU4BnQI0VSalmQCgq17FAAw9CQE2AQAZ3aGFtbXlXQUAGd2hhbW15RIlACECPQAAAAAAAFlSua0AxrkAu14EBY8WBAZyBACK1nEADdW5khkAFVl9WUDglhohAA1ZQOIOBAeBABrCBCLqBCB9DtnVAIueBAKNAHIEAAIAwAQCdASoIAAgAAUAmJaQAA3AA/vz0AAA=";

const MIXED: readonly ChatMessage[] = [
  line(1, VIEWER, "2026-08-20T09:58:00Z", "Hello! Is the bicycle still available?"),
  line(2, SELLER, "2026-08-20T10:02:00Z", "It is. Here is how it looks today, the frame and the wheels:", [
    descriptor(1, {}),
    descriptor(2, { width: 1200, height: 1600, aspect: 0.75 }),
  ]),
  line(3, SELLER, "2026-08-20T10:02:30Z", "Serviced in the spring."),
  line(4, SELLER, "2026-08-20T10:03:00Z", "The frame, close up", [
    descriptor(3, { width: 2000, height: 1000, aspect: 2 }),
  ]),
  line(5, VIEWER, "2026-08-21T08:40:00Z", "", [
    descriptor(4, {
      type: "audio",
      mime: "audio/webm",
      ext: ".webm",
      width: null,
      height: null,
      aspect: null,
      duration_ms: 14_000,
      preview_b64: WAVEFORM,
      preview_kind: "waveform",
      variants: [{ tier: "original", branch: null, url: AUDIO_URL, width: null, height: null }],
    }),
  ]),
  line(6, SELLER, "2026-08-21T08:44:00Z", "", [
    descriptor(5, {
      type: "video",
      mime: "video/mp4",
      ext: ".mp4",
      duration_ms: 42_000,
      width: 1920,
      height: 1080,
      aspect: 16 / 9,
      preview_kind: "poster",
      poster_url: DEMO_PHOTO,
      variants: [{ tier: "original", branch: null, url: "https://cdn.invalid/clip.mp4", width: 1920, height: 1080 }],
    }),
  ]),
  line(7, SELLER, "2026-08-21T08:45:00Z", "", [
    descriptor(6, {
      type: "file",
      mime: "application/pdf",
      ext: ".pdf",
      name: "bicycle-service-history-2019-2026.pdf",
      bytes: 2_400_000,
      width: null,
      height: null,
      aspect: null,
      preview_b64: null,
      preview_kind: null,
      href: "/chat/api/v1/conversations/c/messages/m-7/attachments/0",
      variants: [],
    }),
  ]),
  line(8, SELLER, "2026-08-21T08:45:30Z", "", [
    descriptor(7, {
      type: "audio",
      mime: "audio/webm",
      ext: ".webm",
      width: null,
      height: null,
      aspect: null,
      duration_ms: 6_000,
      preview_b64: WAVEFORM,
      preview_kind: "waveform",
      variants: [{ tier: "original", branch: null, url: AUDIO_URL, width: null, height: null }],
    }),
  ]),
  line(9, VIEWER, "2026-08-21T08:50:00Z", "Great — can I come by after six?", [], { reply_to: "m-7" }),
  line(10, SELLER, "2026-08-21T08:52:00Z", "", [
    {
      key: null,
      type: "location",
      lat: 52.520008,
      lon: 13.404954,
      accuracy_radius_m: 15,
      title: "Alexanderplatz, by the clock",
      href: null,
    } as unknown as Attachment,
  ]),
  line(11, VIEWER, "2026-08-21T08:53:00Z", "Perfect, see you there"),
];

const BERLIN = { lat: 52.520008, lon: 13.404954, accuracyM: 15, title: null };

/** Every send is accepted and stored at once. */
const upload: AttachmentUpload = () => Promise.resolve({ key: `chat/${HASH}` });

const cdnRuntime = createCdnRuntime({
  baseUrl: `${DEMO_BASE}/cdn`,
  fetch: () => Promise.resolve(new Response("{}", { status: 404 })),
  variants: { attempts: 0 },
});

function threadDemo(messages: readonly ChatMessage[]): { seed: DemoSeed; handlers: DemoHandlers } {
  return {
    seed: seedAll(seedConversation(DEMO_THREAD_CONVERSATION), seedThread(DEMO_THREAD_ID, messages)),
    handlers: {
      "/read": { ok: true },
      "/messages": messagePage(messages),
      "/conversations/": DEMO_THREAD_CONVERSATION,
    },
  };
}

const MIXED_DEMO = threadDemo(MIXED);
const EMPTY_DEMO = threadDemo([]);
const ONE_LINE_DEMO = threadDemo(MIXED.slice(0, 1));

/** A message answered with an error, after one the thread has. */
function refusedDemo(
  variables: SendMessageVariables,
  error: Parameters<typeof seedFailedSend>[2]
): { seed: DemoSeed; handlers: DemoHandlers } {
  return {
    ...ONE_LINE_DEMO,
    seed: seedAll(ONE_LINE_DEMO.seed, seedFailedSend(DEMO_THREAD_ID, variables, error)),
  };
}

const SEND_REFUSED_DEMO = refusedDemo(
  { body: "Is the armchair still available?", clientMsgId: "demo-1" },
  { status: 503, code: "error.503.chat_access_unavailable" }
);

function permissions(): ReturnType<typeof createPermissions> {
  return createPermissions({
    platform: {
      status: () => Promise.resolve(PermissionStatuses.canAsk),
      request: () => Promise.resolve({ status: PermissionStatuses.granted(), prompted: true }),
      openSettings: () => Promise.resolve(false),
    },
    store: memoryPromptStore(),
  });
}

function Thread(props: {
  demo: { seed: DemoSeed; handlers: DemoHandlers };
  initialText?: string;
}): ReactElement {
  return (
    <ChatDemoHarness seed={props.demo.seed} handlers={props.demo.handlers}>
      <CdnProvider runtime={cdnRuntime}>
        <PermissionsProvider permissions={permissions()}>
          <ConversationThreadPanel
            conversationId={DEMO_THREAD_ID}
            viewerId={VIEWER}
            upload={upload}
            voice
            location={{
              getPosition: () =>
                Promise.resolve({ lat: 52.520008, lon: 13.404954, accuracyM: 20, title: null }),
            }}
            {...(props.initialText === undefined ? {} : { initialText: props.initialText })}
          />
          <PermissionsHost surface="sheet" />
        </PermissionsProvider>
      </CdnProvider>
    </ChatDemoHarness>
  );
}

function MenuDemo(): ReactElement {
  const draft = useAttachmentDraft({ upload });
  return (
    <div style={{ paddingTop: spacing["8"] * 4 }}>
      <AttachMenu draft={draft} camera={false} surface="menu" onLocation={() => undefined} />
    </div>
  );
}

export default defineDemo({
  id: "chat.thread-composition",
  title: "Thread composition (messenger)",
  description:
    "The default thread as a messenger draws it: grouped bubbles with the tail on the last of a run, day chips, inline time and ticks, every attachment tile kind, and the composer row — attach disc, the pill with its send disc inside, the mic outside.",
  component: ConversationThreadPanel,
  covers: ["AttachMenu", "LocationTile", "StaticMap", "ChatMapProvider"],
  tokens: ["brand", "brand-subtle", "surface-raised", "surface-sunken", "text", "text-muted", "text-on-accent"],
  variants: {
    mixed: {
      description:
        "Both sides talking over two days: a picture pair, a captioned photo, voice notes, a clip, a document row, a reply quote and a shared point.",
      viewport: "phone",
      step: "mixed",
      render: () => <Thread demo={MIXED_DEMO} />,
    },
    empty: {
      description: "A thread with nothing in it yet: the composer row is the screen.",
      viewport: "phone",
      step: "empty",
      render: () => <Thread demo={EMPTY_DEMO} />,
    },
    "send-refused": {
      description:
        "A message was not accepted: its text stays as a failed line with Retry and Discard.",
      viewport: "phone",
      step: "send-refused",
      render: () => <Thread demo={SEND_REFUSED_DEMO} />,
    },
    typing: {
      description: "Text in the pill: the mic gives way to the send disc inside it.",
      viewport: "phone",
      step: "typing",
      render: () => <Thread demo={EMPTY_DEMO} initialText="Can you hold it until Friday?" />,
    },
    "map-tile": {
      description:
        "A shared point on its own, under a host's map overrides: the static picture composed from raster tiles with its pin and credit, and the bubble tile that links out.",
      viewport: "phone",
      step: "map-tile",
      render: () => (
        <ChatDemoHarness>
          <ChatSkinTheme surface="raised">
            <ChatMapProvider options={{ zoom: 15 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: spacing["3"] }}>
                <StaticMap point={BERLIN} />
                <LocationTile point={{ ...BERLIN, title: "Alexanderplatz, by the clock" }} />
              </div>
            </ChatMapProvider>
          </ChatSkinTheme>
        </ChatDemoHarness>
      ),
    },
    "attach-menu": {
      description: "The attach disc opened on a pointer device: a menu anchored to it.",
      viewport: "desktop",
      step: "attach-menu",
      render: () => (
        <ChatDemoHarness>
          <CdnProvider runtime={cdnRuntime}>
            <MenuDemo />
          </CdnProvider>
        </ChatDemoHarness>
      ),
      play: async ({ click, find }) => {
        await click('[data-testid="chat-attach"]');
        await find('[data-testid="chat-attach-item-location"]', { portal: true });
      },
    },
  },
});
