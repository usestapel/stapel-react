/**
 * Shared harness for the chat-react demos (frontend-guardrails §4.2). Demos are
 * first-class code — compiled, linted with the PRODUCT ruleset, smoke-rendered
 * — so this file obeys the same guardrails as `src/`: colours are tokens, every
 * label is an i18n key.
 *
 * The mock runtime injects a canned `fetch` (no MSW worker needed) and a
 * STANDING-IN realtime client whose stream is already live — see
 * {@link liveRealtimeClient}.
 *
 * ── Why the socket is no longer simply switched off ────────────────────────
 *
 * It used to be (`realtime: { socketUrl: null }`), on the argument that a demo
 * shows the SCREEN and the seam makes the screen the same either way. The
 * screen is not the same, and the shots proved it: with no socket the seam
 * correctly reports `no_socket`, so every single story wore the sentence
 * "Live messages are off here — refreshing every few seconds instead" as a
 * standing banner. A catalogue of a chat product in which every frame carries
 * a degradation notice advertises the broken state as the normal one — and it
 * is the very sentence this pair was reported for.
 *
 * The second reason is worse and less visible: with no live socket the
 * freshness seam POLLS (3 s in a thread, 15 s in the inbox) and a poll
 * refetches the seeded queries with `type: "active"`, which ignores
 * `staleTime` entirely. So a seeded demo left open for three seconds threw its
 * seed away and rendered whatever the canned server happened to answer. A live
 * stream is what stops the timer.
 */
import { useMemo } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, StapelApiError, createI18n, useT } from "@stapel/core";
import { RealtimeProvider } from "@stapel/realtime/react";
import type {
  RealtimeClient,
  RealtimeState,
  RealtimeStreamStatus,
  RealtimeSubscription,
} from "@stapel/realtime";
import { cssVar, radii, spacing, fontSize } from "@stapel/tokens";
import { ChatProvider, createChatRuntime, registerChatI18n } from "../src/index.js";
import type {
  ChatPeopleSlot,
  ChatPerson,
  ChatSlots,
  ChatThreadActionSlotProps,
  SendMessageVariables,
} from "../src/index.js";
import { chatQueryKeys } from "../src/model/queryKeys.js";
import type { ChatThreadWindow } from "../src/model/threadWindow.js";
import type { ChatMessage, Conversation, ConversationPage } from "../src/api/types.js";

/**
 * WHO THE DEMO PEOPLE ARE.
 *
 * `ConversationResponse` names nobody — it carries participant ids — so the
 * skin asks the runtime's people seam, and a catalogue with no seam wired
 * would photograph "Name unavailable" on every inbox row. That sentence is
 * correct and it is exactly what a container that forgot the wiring must see;
 * it is not what the shipped screen looks like, and a catalogue documents the
 * shipped screen. So the demo runtime wires the seam the way a storefront
 * does (`useProfilesBatch` there, a canned table here).
 */
const DEMO_PEOPLE: Readonly<Record<string, string>> = {
  "u-seller": "Marta Kovács",
  "u-anton": "Anton Berg",
  "u-support": "Support team",
};

const demoPeopleSlot: ChatPeopleSlot = (props) =>
  props.children({
    pending: false,
    lookup: (userId): ChatPerson | null => {
      const displayName = DEMO_PEOPLE[userId];
      return displayName === undefined ? null : { userId, displayName };
    },
  });

/** The base every mock handler mounts on (mirrors stapel-chat `/chat/api/v1`). */
export const DEMO_BASE = "https://chat.demo.stapel.dev/chat/api/v1";

/**
 * A handler map: path suffix → response. A plain value is a 200 JSON body; a
 * `[status, body]` tuple sets the HTTP status (so a demo can reach an error
 * state).
 */
export type DemoResponse = unknown | readonly [number, unknown];

/** A response that never arrives — the state a slow page is photographed in. */
export const DEMO_PENDING: { readonly pending: true } = { pending: true };
export type DemoHandlers = Readonly<Record<string, DemoResponse>>;

function statusAndBody(value: DemoResponse): [number, unknown] {
  if (Array.isArray(value) && value.length === 2 && typeof value[0] === "number") {
    return [value[0], value[1]];
  }
  return [200, value];
}

/**
 * Build a canned `fetch` from a suffix→response map.
 *
 * AN UNDECLARED PATH IS A 404, NOT AN EMPTY 200. It used to be `{}` at status
 * 200, and that default is what turned three seeded thread variants into three
 * ERROR cards: the thread demo declared `/read` and nothing else, so
 * `GET …/messages` was answered `{}`, `threadWindowFromPage` read `.items` off
 * `undefined`, and TanStack Query recorded a rejected query function. The
 * seeded window was still in the cache and the panel still rendered the failed
 * arm, because a query that HAS data and an error is an error.
 *
 * A demo mock that answers a request nobody wrote a handler for is a mock that
 * cannot be wrong on screen — it is wrong one layer down, inside the pair's own
 * parser, where the failure arrives wearing the wrong name. So an unmatched
 * path now answers the way the real server answers an unknown route, and a
 * missing handler shows up as the demo's own failure arm with the right
 * sentence in it.
 */
export function mockFetch(handlers: DemoHandlers): typeof globalThis.fetch {
  return ((input: RequestInfo | URL): Promise<Response> => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    let matched: DemoResponse = [404, { localizable_error: "error.404.not_found" }];
    for (const [suffix, value] of Object.entries(handlers)) {
      if (url.includes(suffix)) {
        matched = value;
        break;
      }
    }
    if (matched === DEMO_PENDING) return new Promise<Response>(() => undefined);
    const [status, body] = statusAndBody(matched);
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      })
    );
  }) as typeof globalThis.fetch;
}

/** i18n copy for the demo chrome — a `demo.*` (unmanaged) namespace. */
const demoBundleEn: Record<string, string> = {
  "demo.action.refresh": "Refresh",
  "demo.action.report": "Report this conversation",
  "demo.action.block": "Block this person",
};

/**
 * Prime the query cache before the first paint.
 *
 * A demo whose data arrives over `fetch` renders a SPINNER on its first frame,
 * and a static shot runner never gets a second one — so four variants named for
 * four different states photograph the same spinner, and the catalogue claims
 * coverage it does not have (that is exactly what `assertVariantsRenderDistinctly`
 * exists to catch). Seeding puts the state on screen synchronously, which is
 * also what a person opening the viewer wants to see.
 *
 * SEEDING THE CACHE IS ONLY HALF OF IT. A seed that is immediately refetched
 * over is a seed that survives exactly one frame — a static markup renderer
 * (which runs no effects) sees the state, and the mounted screen a person or a
 * shot runner looks at sees whatever the mock answered instead. That is how
 * three seeded inbox variants all photographed the EMPTY card: the seed was
 * three conversations, the declared handler answered `{items: []}`, and the
 * mount refetch replaced one with the other before anyone looked.
 *
 * So a seeded demo also pins its queries (`staleTime: Infinity`,
 * `refetchOnMount: false` — see {@link ChatDemoHarness}) AND declares handlers
 * that agree with the seed ({@link inboxPage}, {@link messagePage}). Either one
 * alone leaves a hole: the pin does not stop the transport seam's own
 * `refetchQueries`, and matching handlers alone still cost a round trip the
 * first frame is racing.
 */
export type DemoSeed = (queryClient: QueryClient) => void;

/** One page of conversations, in the shape the wire sends it. */
export function inboxPage(
  rows: readonly Conversation[],
  options?: { readonly hasNext?: boolean }
): ConversationPage {
  return {
    items: [...rows],
    next_anchor: options?.hasNext === true ? "2026-08-21T18:00:00Z" : null,
    prev_anchor: null,
    has_next: options?.hasNext === true,
    has_prev: false,
    count: rows.length,
  };
}

/**
 * One page of messages, NEWEST-first — the order `direction=next` returns and
 * the one `threadWindowFromPage` is written against. A demo that hands back
 * ascending rows here documents an order no server produces.
 */
export function messagePage(messages: readonly ChatMessage[]): {
  items: ChatMessage[];
  next_anchor: null;
  prev_anchor: null;
  has_next: false;
  has_prev: boolean;
  count: number;
} {
  return {
    items: [...messages].sort((a, b) => b.seq - a.seq),
    next_anchor: null,
    prev_anchor: null,
    has_next: false,
    has_prev: false,
    count: messages.length,
  };
}

/** Seed the inbox with one page of conversations. */
export function seedInbox(
  rows: readonly Conversation[],
  options?: { readonly hasNext?: boolean }
): DemoSeed {
  const page = inboxPage(rows, options);
  return (queryClient) => {
    // The UNFILTERED entry. Since stapel-chat 0.8.2 the list is filtered
    // server-side, so a narrowing is a different cache entry — a demo that
    // seeded the bare `conversations()` prefix would seed a key nothing
    // reads and photograph a spinner.
    queryClient.setQueryData(
      chatQueryKeys.conversationList({ search: "", unreadOnly: false, left: false }),
      { pages: [page], pageParams: [undefined] }
    );
  };
}

/**
 * Seed the OTHER list — the threads the reader has left (stapel-chat 0.8.6).
 *
 * A separate seed and not an option on {@link seedInbox} because it is a
 * separate cache entry, and that is the point being documented: the two lists
 * are ordered by different columns, so they hold different pages under
 * different anchors and a demo that seeded one key for both would photograph
 * the inbox under the «Left» tab.
 */
export function seedLeftList(
  rows: readonly Conversation[],
  options?: { readonly hasNext?: boolean }
): DemoSeed {
  const page = inboxPage(rows, options);
  return (queryClient) => {
    queryClient.setQueryData(
      chatQueryKeys.conversationList({ search: "", unreadOnly: false, left: true }),
      { pages: [page], pageParams: [undefined] }
    );
  };
}

/**
 * Seed the row BEHIND a thread's header.
 *
 * `ConversationThreadPanel` reads it with `useConversation` to learn who the
 * thread is with, what it is about, and whether the overflow menu has a single
 * target. Without it the header falls back to the plain list title and the
 * subject card is not drawn at all — a thread demo that seeds only messages
 * photographs a screen the shipped inbox never produces.
 */
export function seedConversation(row: Conversation): DemoSeed {
  return (queryClient) => {
    queryClient.setQueryData(chatQueryKeys.conversation(row.id), row);
  };
}

/** Seed one thread's window (ascending by `seq`, as the store holds it). */
export function seedThread(
  conversationId: string,
  messages: readonly ChatMessage[],
  options?: { readonly hasOlder?: boolean }
): DemoSeed {
  const window: ChatThreadWindow = {
    messages: [...messages].sort((a, b) => a.seq - b.seq),
    hasOlder: options?.hasOlder ?? false,
    olderAnchor: options?.hasOlder === true ? "1" : null,
  };
  return (queryClient) => {
    queryClient.setQueryData(chatQueryKeys.thread(conversationId), window);
  };
}

/** Seed a send the server answered with `error`: the line a refusal leaves. */
export function seedFailedSend(
  conversationId: string,
  variables: SendMessageVariables,
  error: { readonly status: number; readonly code: string; readonly params?: Record<string, unknown> }
): DemoSeed {
  return (queryClient) => {
    queryClient.getMutationCache().build(
      queryClient,
      { mutationKey: chatQueryKeys.send(conversationId), gcTime: Number.POSITIVE_INFINITY },
      {
        context: undefined,
        data: undefined,
        error: new StapelApiError({
          status: error.status,
          code: error.code,
          params: error.params ?? {},
          message: error.code,
        }),
        failureCount: 1,
        failureReason: null,
        isPaused: false,
        status: "error",
        variables,
        submittedAt: Date.parse("2026-08-21T18:20:00Z"),
      }
    );
  };
}

/** Run several seeds as one. */
export function seedAll(...seeds: readonly DemoSeed[]): DemoSeed {
  return (queryClient) => {
    for (const seed of seeds) seed(queryClient);
  };
}

// ── the standing-in realtime client ──────────────────────────────────────────

/**
 * The socket origin the demo runtime derives its stream URLs from. Nothing is
 * ever opened to it — {@link liveRealtimeClient} answers instead — but it has
 * to be non-null, because `socketUrl: null` is itself a NAMED degradation
 * (`no_socket`) and saying so out loud is the seam working correctly.
 */
const DEMO_SOCKET_ORIGIN = "wss://chat.demo.stapel.dev";

function liveStatus(stream: string): RealtimeStreamStatus {
  return {
    stream,
    state: "live",
    refusal: undefined,
    reason: undefined,
    attempt: 0,
    cursor: 0,
    gap: undefined,
    serverSeq: undefined,
  };
}

const LIVE_STATE: RealtimeState = {
  state: "open",
  connected: true,
  reconnecting: false,
  refused: false,
  refusal: undefined,
  reason: undefined,
  attempt: 0,
  cursors: {},
  everConnected: true,
  firstAttemptAt: 0,
  lastOpenAt: 0,
  degradation: null,
  refreshing: null,
};

/**
 * A `RealtimeClient` that is ALREADY LIVE on its first synchronous read, and
 * that opens nothing.
 *
 * ── Why the demos needed one ───────────────────────────────────────────────
 *
 * With the socket switched off the seam reports `no_socket`, which is correct
 * and which put "Live messages are off here — refreshing every few seconds
 * instead" on EVERY story of this pair. A catalogue in which every frame of a
 * chat product carries a degradation notice documents the broken deployment as
 * the normal one, and it does it with the exact sentence this pair was
 * reported for. A banner that is always on is not a banner.
 *
 * It also stops the freshness timer. Polling runs whenever the socket is not
 * carrying the stream, and a poll calls `refetchQueries({ type: "active" })` —
 * which ignores `staleTime`, so it walks straight through the pinned query
 * defaults below and replaces a seeded variant with whatever the canned server
 * answers, three seconds after anyone opened it. Pinning the cache fixes the
 * mount; only a live stream fixes the tick.
 *
 * `useStream` seeds its state from `client.streamStatus(stream)` DURING the
 * first render rather than from an effect, which is the only reason a static
 * shot can show a live chat at all: a real handshake is at best a microtask
 * away, so every story would otherwise be photographed mid-connect.
 *
 * It carries no frames, and it is not pretending to test the transport — that
 * is `test/transport.test.tsx`, against the real v1 envelope over a fake
 * `WebSocket`. What this fixes is the CATALOGUE.
 */
function liveRealtimeClient(): RealtimeClient {
  const subscription = (stream: string): RealtimeSubscription => ({
    stream,
    status: () => liveStatus(stream),
    cursor: () => 0,
    send: () => true,
    close: () => undefined,
  });
  return {
    subscribe: (stream) => subscription(stream),
    getState: () => LIVE_STATE,
    streamStatus: (stream) => liveStatus(stream),
    cursors: () => ({}),
    onState: () => () => undefined,
    reconnect: () => undefined,
    close: () => undefined,
  };
}

/** Provider frame every chat demo variant renders inside. */
export function ChatDemoHarness(props: {
  handlers?: DemoHandlers;
  /** Cache primed before the first render — see {@link DemoSeed}. */
  seed?: DemoSeed;
  /**
   * `"live"` (default) mounts {@link liveRealtimeClient}, so the screen is the
   * one a working deployment renders. `"off"` is a deployment with no sockets
   * at all — a real, supported configuration, and the ONE place the named
   * degradation belongs. Never make it the default again.
   */
  socket?: "live" | "off";
  /**
   * Extra host seams, merged over the demo people table. `report`/`block` are
   * absent by default because a deployment that wired neither draws no
   * overflow control at all — the shipped default — so a demo that wants the
   * menu has to ask for it, exactly as a container does.
   */
  slots?: ChatSlots;
  children: ReactNode;
}): ReactElement {
  const { handlers, seed, slots } = props;
  const live = (props.socket ?? "live") === "live";
  const { runtime, queryClient, i18n, realtime } = useMemo(() => {
    const rt = createChatRuntime({
      baseUrl: DEMO_BASE,
      fetch: mockFetch(handlers ?? {}),
      realtime: { socketUrl: live ? DEMO_SOCKET_ORIGIN : null },
      slots: { people: demoPeopleSlot, ...slots },
    });
    const engine = createI18n({ locale: "en" });
    registerChatI18n(engine);
    engine.registerBundle("en", demoBundleEn);
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          // A SEEDED DEMO IS NOT A STALE ONE. TanStack's default `staleTime: 0`
          // makes every seeded query stale the instant it is read, so the mount
          // refetch fires and the answer — an empty page, a 404 for a path the
          // demo never declared — lands on top of the state the variant is
          // NAMED for. Three inbox variants photographed the empty card that
          // way, and three thread variants the error card.
          staleTime: Number.POSITIVE_INFINITY,
          refetchOnMount: false,
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
        },
      },
    });
    // Before the provider mounts, so the first render is already the state.
    seed?.(client);
    return {
      runtime: rt,
      queryClient: client,
      i18n: engine,
      realtime: live ? liveRealtimeClient() : null,
    };
  }, [handlers, seed, live, slots]);
  const inner = (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <ChatProvider runtime={runtime}>{props.children}</ChatProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  // `<ChatProvider>` adopts a client that is already in context instead of
  // building a second socket stack, so this is the shipped host path and not a
  // demo-only door.
  return realtime === null ? (
    inner
  ) : (
    <RealtimeProvider url={DEMO_SOCKET_ORIGIN} client={realtime} session={null}>
      {inner}
    </RealtimeProvider>
  );
}

// ── shared demo UI (token-driven; no raw colours, no literal prose) ───────────

const cardStyle: CSSProperties = {
  background: cssVar("surface-raised"),
  color: cssVar("text"),
  border: `1px solid ${cssVar("border-subtle")}`,
  borderRadius: radii.lg,
  padding: spacing["5"],
  display: "flex",
  flexDirection: "column",
  gap: spacing["3"],
  maxWidth: "32rem",
  fontSize: fontSize.md.fontSize,
};

/** A titled card wrapper for a demo body. `heading` (not `title`) keeps the
 * no-hardcoded-text rule from treating a technical component name as prose. */
export function DemoCard(props: {
  heading: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div style={cardStyle} data-theme-surface>
      <strong style={{ fontSize: fontSize.lg.fontSize }}>{props.heading}</strong>
      {props.children}
    </div>
  );
}

const buttonStyle: CSSProperties = {
  background: cssVar("brand"),
  color: cssVar("text-on-accent"),
  border: "none",
  borderRadius: radii.md,
  padding: `${spacing["2"]}px ${spacing["4"]}px`,
  cursor: "pointer",
  fontSize: fontSize.sm.fontSize,
};

/**
 * A demo action button. The interactive prop is `run` (not `onClick`) so the
 * call site is not an untracked clickable; the real `<button>` here carries
 * `data-analytics="none"` with a reason — chat-react is a flow-less pair and a
 * headless pair emits no analytics of its own.
 */
export function DemoButton(props: {
  run: () => void;
  labelKey: string;
}): ReactElement {
  const t = useT();
  return (
    <button
      style={buttonStyle}
      data-analytics="none"
      data-analytics-reason="headless demo action; the host instruments this"
      onClick={props.run}
    >
      {t(props.labelKey)}
    </button>
  );
}

/** A row of demo action buttons. */
export function DemoActions(props: { children: ReactNode }): ReactElement {
  return (
    <div style={{ display: "flex", gap: spacing["2"], flexWrap: "wrap" }}>
      {props.children}
    </div>
  );
}

// ── the host's own thread verbs (report / block) ─────────────────────────────
//
// A storefront fills these with `@stapel/moderation-react`'s `ReportButton`
// and a `@stapel/profiles-react` block control — peers this pair may never
// import, which is why they are seams. The demo stands in for both with its
// own buttons, because what the catalogue documents is the SHIPPED overflow
// sheet, not either peer's control. Both dismiss the menu, the way a real
// control does when it takes the screen over.

function DemoReportAction(props: ChatThreadActionSlotProps): ReactElement {
  return <DemoButton run={props.close} labelKey="demo.action.report" />;
}

function DemoBlockAction(props: ChatThreadActionSlotProps): ReactElement {
  return <DemoButton run={props.close} labelKey="demo.action.block" />;
}

/** A deployment that wired both verbs — the one where the menu exists. */
export const DEMO_THREAD_ACTIONS: ChatSlots = {
  report: DemoReportAction,
  block: DemoBlockAction,
};

// ── canned wire bodies (the REAL shapes stapel-chat sends) ───────────────────

export const DEMO_CONVERSATION = {
  id: "8f14e45f-ceea-467a-9b58-2f0b0b1a6b21",
  kind: "direct",
  scope_key: "global",
  support_status: "",
  last_seq: 3,
  unread_count: 2,
  created_at: "2026-08-20T09:00:00Z",
  updated_at: "2026-08-21T18:12:00Z",
  participants: [
    { user_id: "u-buyer", role: "member", last_read_seq: 1 },
    { user_id: "u-seller", role: "member", last_read_seq: 3 },
  ],
};

export const DEMO_CONVERSATION_PAGE = {
  items: [DEMO_CONVERSATION],
  next_anchor: null,
  prev_anchor: null,
  has_next: false,
  has_prev: false,
  count: 1,
};

// ── typed fixtures for the seeded (default-skin) demos ───────────────────────
//
// These are `Conversation` / `ChatMessage` proper — the generated wire types —
// so a field the 0.6 contract added or renamed breaks the demo at compile time
// rather than rendering a screen that no server produces.

function conversation(
  id: string,
  overrides: Partial<Conversation> = {}
): Conversation {
  return {
    id,
    kind: "direct",
    scope_key: "global",
    support_status: "",
    last_seq: 3,
    unread_count: 0,
    created_at: "2026-08-20T09:00:00Z",
    updated_at: "2026-08-21T18:12:00Z",
    participants: [
      { user_id: "u-buyer", role: "member", last_read_seq: 3 },
      { user_id: "u-seller", role: "member", last_read_seq: 3 },
    ],
    ...overrides,
  };
}

/** The buyer every demo reads as. */
export const DEMO_VIEWER = "u-buyer";

/**
 * A stand-in photograph. It is demo CONTENT — the thing the catalogue is a
 * picture OF — so it carries its own colours; `no-raw-colors` guards `src/`,
 * which owns not one hex.
 */
export const DEMO_PHOTO: string =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">' +
      '<rect width="240" height="240" fill="#c7d2e4"/>' +
      '<circle cx="120" cy="96" r="44" fill="#8fa6c4"/>' +
      '<path d="M32 240a88 88 0 0 1 176 0z" fill="#8fa6c4"/>' +
      "</svg>"
  );

/** A short listing card, in the shape `classified.subject_cards` serves. */
function listingSubject(
  title: string,
  price: number,
  options: { readonly state?: string; readonly photo?: boolean } = {}
): NonNullable<Conversation["subject"]> {
  return {
    type: "listing",
    key: "42",
    card: {
      listing_id: "42",
      title,
      price,
      currency: "EUR",
      state: options.state ?? "available",
      url: "/listings/42",
      image:
        options.photo === true
          ? { variants: [{ url: DEMO_PHOTO, width: 240, height: 240 }] }
          : null,
      meta_status: "ok",
    },
    meta_status: "ok",
  };
}

/**
 * What the demo thread is ABOUT — a listing that is still on sale, with a
 * photo, and the same listing after the seller removed it. The second is not
 * an edge case: a conversation outliving the thing it was about is the state
 * `SubjectCard` was written to render out loud rather than as an empty box.
 */
export const DEMO_SUBJECT: NonNullable<Conversation["subject"]> = listingSubject(
  "Racing bicycle, almost new",
  240,
  { photo: true }
);

export const DEMO_SUBJECT_GONE: NonNullable<Conversation["subject"]> =
  listingSubject("Racing bicycle, almost new", 240, { state: "gone" });

/**
 * A busy inbox: two people and a support case — with DIFFERENT
 * counterparties, because "three rows, three names" is the whole point of the
 * row, and three rows with one name would document the defect instead.
 */
export const DEMO_THREAD_CONVERSATION: Conversation = conversation(
  "8f14e45f-ceea-467a-9b58-2f0b0b1a6b21",
  {
    unread_count: 2,
    subject: DEMO_SUBJECT,
    // The line the row DRAWS (stapel-chat 0.8.3). Every row carries one, so
    // the catalogue shows the inbox a person actually lands on — before this
    // projection existed a first visit had no previews at all, and the shots
    // documented three rows of name-and-clock.
    last_message: {
      seq: 3,
      kind: "text",
      sender_id: "u-seller",
      created_at: "2026-08-21T18:12:00Z",
      body_preview: "It is still available — when would you like to pick it up?",
    },
  }
);

export const DEMO_INBOX: readonly Conversation[] = [
  DEMO_THREAD_CONVERSATION,
  conversation("1c3d5e7f-2b4a-4c6d-8e0f-1a2b3c4d5e6f", {
    updated_at: "2026-08-21T11:40:00Z",
    participants: [
      { user_id: DEMO_VIEWER, role: "member", last_read_seq: 3 },
      { user_id: "u-anton", role: "member", last_read_seq: 3 },
    ],
    // The reader's own last line — the row prefixes it, which is how a person
    // tells "they answered" from "I did" without opening anything.
    last_message: {
      seq: 7,
      kind: "text",
      sender_id: DEMO_VIEWER,
      created_at: "2026-08-21T11:40:00Z",
      body_preview: "Thanks! I will take it.",
    },
  }),
  conversation("aa11bb22-cc33-4d44-9e55-ff6677889900", {
    kind: "support",
    support_status: "open",
    updated_at: "2026-08-20T16:05:00Z",
    // An attachment-only last line: `body_preview` is null and `kind` says it
    // was not a system marker, so the row says a file arrived rather than
    // drawing an empty strip.
    last_message: {
      seq: 2,
      kind: "text",
      sender_id: "u-support",
      created_at: "2026-08-20T16:05:00Z",
      body_preview: null,
    },
  }),
];

/** The thread the panel demos open, ascending by `seq`. */
export const DEMO_THREAD_ID: string = DEMO_THREAD_CONVERSATION.id;

/**
 * THE OTHER LIST (stapel-chat 0.8.6) — two threads this reader walked out of.
 *
 * Every row carries the TOP-LEVEL `left_at` the server puts on it, because
 * that is what the row is drawn from and what the list is ordered by; a
 * fixture without it would photograph a left row with no departure on it,
 * which is the 0.8.5 body and not this list's. `unread_count` is zero on both:
 * leaving takes a thread out of the counts, so a left row with a badge is a
 * body the server cannot produce.
 */
export const DEMO_LEFT_LIST: readonly Conversation[] = [
  conversation("6b7a1f0e-9c3d-4a52-8f11-2d4e6f8a0b13", {
    unread_count: 0,
    updated_at: "2026-08-18T09:15:00Z",
    left_at: "2026-08-20T15:45:00Z",
    subject: DEMO_SUBJECT_GONE,
    participants: [
      { user_id: DEMO_VIEWER, role: "member", last_read_seq: 4 },
      { user_id: "u-seller", role: "member", last_read_seq: 4 },
    ],
    // The last line of a left thread is the departure marker, and a marker
    // this deployment gave no words to draws nothing — which is also why the
    // search field on this tab promises the name and the listing and not the
    // message.
    last_message: {
      seq: 5,
      kind: "system",
      sender_id: null,
      created_at: "2026-08-20T15:45:00Z",
      body_preview: null,
      preview_reason: "system",
    },
  }),
  conversation("0d2c4e6a-8b1f-4357-9ac2-5e7f9b0d1c34", {
    unread_count: 0,
    updated_at: "2026-08-11T20:02:00Z",
    left_at: "2026-08-12T08:30:00Z",
    participants: [
      { user_id: DEMO_VIEWER, role: "member", last_read_seq: 9 },
      { user_id: "u-anton", role: "member", last_read_seq: 9 },
    ],
    last_message: {
      seq: 9,
      kind: "system",
      sender_id: null,
      created_at: "2026-08-12T08:30:00Z",
      body_preview: null,
      preview_reason: "system",
    },
  }),
];

function message(
  seq: number,
  body: string,
  overrides: Partial<ChatMessage> = {}
): ChatMessage {
  return {
    id: `m-${String(seq)}`,
    conversation_id: DEMO_THREAD_ID,
    seq,
    // The journal cursor the socket resumes on. It equals `seq` until
    // something is edited or deleted — that divergence is the whole reason
    // the two numbers have different names.
    rev_seq: seq,
    kind: "text",
    body,
    created_at: "2026-08-21T18:10:00Z",
    sender_id: "u-buyer",
    reply_to: null,
    attachments: [],
    ...overrides,
  };
}

export const DEMO_THREAD_MESSAGES: readonly ChatMessage[] = [
  message(1, "Conversation started.", {
    kind: "system",
    sender_id: null,
    created_at: "2026-08-20T09:00:00Z",
  }),
  message(2, "Hello! Is the bicycle still available?"),
  message(3, "It is still available — when would you like to pick it up?", {
    sender_id: "u-seller",
    created_at: "2026-08-21T18:12:00Z",
  }),
];

/** History pages arrive NEWEST-first for `direction=next` (the default). */
export const DEMO_MESSAGE_PAGE = {
  items: [
    {
      id: "m-3",
      conversation_id: DEMO_CONVERSATION.id,
      seq: 3,
      kind: "text",
      body: "It is still available — when would you like to pick it up?",
      created_at: "2026-08-21T18:12:00Z",
      sender_id: "u-seller",
      reply_to: null,
      attachments: [],
    },
    {
      id: "m-2",
      conversation_id: DEMO_CONVERSATION.id,
      seq: 2,
      kind: "text",
      body: "Hello! Is the bicycle still available?",
      created_at: "2026-08-21T18:10:00Z",
      sender_id: "u-buyer",
      reply_to: null,
      attachments: [],
    },
    {
      id: "m-1",
      conversation_id: DEMO_CONVERSATION.id,
      seq: 1,
      kind: "system",
      body: "Conversation started.",
      created_at: "2026-08-20T09:00:00Z",
      sender_id: null,
      reply_to: null,
      attachments: [],
    },
  ],
  next_anchor: null,
  prev_anchor: null,
  has_next: false,
  has_prev: false,
  count: 3,
};
