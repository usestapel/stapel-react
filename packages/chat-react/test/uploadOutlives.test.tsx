/**
 * A message whose file is uploading belongs to its conversation and to the
 * person who sent it, not to the screen it was sent from.
 */
import { StrictMode, useState } from "react";
import type { ReactElement } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, dehydrate, hydrate, onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionManager } from "@stapel/core";
import { CdnProvider, createCdnRuntime } from "@stapel/cdn-react";
import { chatQueryKeys, useSendMessage } from "../src/index.js";
import type { AttachmentUpload, SendMessageVariables } from "../src/index.js";
import {
  ConversationListPanel,
  ConversationSplitPanel,
  ConversationThreadPanel,
} from "../src/default/index.js";
import { ChatServer, TestHarness, chatMessagePayload, installBrowserWebSocket } from "./harness.js";
import type { MockServer } from "./harness.js";
import { BUYER, SELLER, message } from "./fixtures.js";
import { installMicrophone, sendTake, startTake } from "./recorder.js";
import type { Microphone } from "./recorder.js";
import { A, B, rooms } from "./rooms.js";
import type { Rooms } from "./rooms.js";

const cdn = createCdnRuntime({
  baseUrl: "https://cdn.example/x",
  fetch: () => Promise.resolve(new Response("{}", { status: 404 })),
  variants: { attempts: 0 },
});

const pause = (ms = 60): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

function client(mutations: Record<string, unknown> = { retry: false }): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations } });
}

interface Upload {
  readonly name: string;
  readonly signal: AbortSignal;
  done(): Promise<void>;
  refuse(): Promise<void>;
}

/** An uploader whose answers the test gives, one by one. */
function store(): { upload: AttachmentUpload; uploads: Upload[]; next(count?: number): Promise<Upload> } {
  const uploads: Upload[] = [];
  const settle = async (run: () => void): Promise<void> => {
    await act(async () => run());
    await pause(30);
  };
  return {
    uploads,
    upload: ({ file, type, signal }) =>
      new Promise((resolve, reject) => {
        uploads.push({
          name: file.name,
          signal,
          done: () => settle(() => resolve({ key: `${type}/${file.name}` })),
          refuse: () => settle(() => reject(new Error("the store said no"))),
        });
      }),
    next: async (count = 1) => {
      await waitFor(() => expect(uploads.length).toBeGreaterThanOrEqual(count));
      return uploads[count - 1] as Upload;
    },
  };
}

/** Who is signed in, as the server sees each send. */
function witnessed(r: Rooms): { server: MockServer; who: { now: string }; senders: string[]; lose: { next: number } } {
  const who = { now: BUYER };
  const senders: string[] = [];
  const lose = { next: 0 };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const isSend = init?.method === "POST" && String(input).endsWith("/messages");
    if (isSend) senders.push(who.now);
    const answer = await r.server.fetch(input, init);
    if (isSend && lose.next > 0) {
      lose.next -= 1;
      throw new TypeError("Failed to fetch");
    }
    return answer;
  };
  return { server: { fetch, calls: [] }, who, senders, lose };
}

interface Screen {
  id: string | null;
  viewerId?: string | null;
  /** Another value mounts the panel anew. */
  copy?: number;
}

let show: (next: Partial<Screen>) => Promise<void>;
let drop: () => void;

function mount(
  server: MockServer,
  upload: AttachmentUpload,
  options: { queryClient?: QueryClient; strict?: boolean; first?: Partial<Screen>; realtime?: string; twice?: boolean } = {}
): QueryClient {
  const queryClient = options.queryClient ?? client();
  const App = (): ReactElement => {
    const [at, setAt] = useState<Screen>({ id: A, viewerId: BUYER, copy: 0, ...options.first });
    show = async (next) => {
      act(() => setAt((before) => ({ ...before, ...next })));
      await pause();
    };
    if (at.id === null) return <p data-testid="another-section">elsewhere</p>;
    const panel = (key: string): ReactElement => (
      <ConversationThreadPanel
        key={key}
        conversationId={at.id as string}
        {...(at.viewerId === undefined ? {} : { viewerId: at.viewerId })}
        upload={upload}
        voice
        notifications={false}
      />
    );
    return (
      <>
        {panel(`first-${String(at.copy)}`)}
        {options.twice === true ? panel("second") : null}
      </>
    );
  };
  const tree = (
    <TestHarness
      server={server}
      queryClient={queryClient}
      {...(options.realtime === undefined ? {} : { realtime: { socketUrl: options.realtime } })}
    >
      <CdnProvider runtime={cdn}>
        <App />
      </CdnProvider>
    </TestHarness>
  );
  drop = render(options.strict === true ? <StrictMode>{tree}</StrictMode> : tree).unmount;
  return queryClient;
}

const image = (name = "a.png"): File => new File(["x"], name, { type: "image/png" });
const paper = (name = "a.pdf"): File => new File(["%PDF"], name, { type: "application/pdf" });

async function send(files: File | File[], caption?: string): Promise<void> {
  const list = Array.isArray(files) ? files : [files];
  const input = list[0]?.type.startsWith("image/") === true ? "chat-attach-media-input" : "chat-attach-file-input";
  fireEvent.change((await screen.findAllByTestId(input))[0] as HTMLElement, { target: { files: list } });
  const button = await screen.findByTestId("chat-preview-send");
  if (caption !== undefined) {
    fireEvent.change(screen.getByTestId("chat-preview-caption"), { target: { value: caption } });
  }
  await act(async () => fireEvent.click(button));
}
const write = async (text: string): Promise<void> => {
  fireEvent.change(await screen.findByTestId("chat-composer-input"), { target: { value: text } });
  await act(async () => fireEvent.click(screen.getByTestId("chat-composer-send")));
};
const lines = (): HTMLElement[] => screen.queryAllByTestId("chat-outbox");
const failed = (): HTMLElement[] => screen.queryAllByTestId("chat-outbox-failed");
const press = async (testId: string): Promise<void> => {
  await act(async () => fireEvent.click(screen.getByTestId(testId)));
  await pause(30);
};
const sendsIn = (queryClient: QueryClient): number =>
  queryClient.getMutationCache().findAll({ mutationKey: ["chat", "send"] }).length;

const urls = { made: new Set<string>(), count: 0 };
let microphone: Microphone | null = null;
beforeEach(() => {
  urls.made.clear();
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    urls.count += 1;
    const url = `blob:chat.example/${String(urls.count)}`;
    urls.made.add(url);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void urls.made.delete(url));
});
afterEach(() => {
  microphone?.restore();
  microphone = null;
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

const AWAY: readonly (readonly [string, Partial<Screen>])[] = [
  ["another conversation", { id: B }],
  ["another section, the whole chat unmounted", { id: null }],
];

describe.each(AWAY)("leaving for %s during the upload", (_name, away) => {
  it.each([
    ["a picture", () => send(image(), "look"), "look"],
    ["a document", () => send(paper()), ""],
  ])("%s reaches its own conversation, once", async (_kind, start, body) => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await start();
    const upload = await s.next();
    await show(away);
    expect(upload.signal.aborted).toBe(false);
    expect(r.posts).toEqual([]);
    await upload.done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
    expect(r.posts[0]).toMatchObject({ room: "A", body, files: 1 });
    await show({ id: A });
    await waitFor(() => expect(screen.getAllByTestId("chat-message")).toHaveLength(2));
    expect(lines()).toEqual([]);
    expect(r.rows.B).toHaveLength(1);
  });

  it("a voice recording that was sent does too", async () => {
    microphone = installMicrophone();
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await startTake();
    await sendTake();
    const upload = await s.next();
    await show(away);
    await upload.done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
    expect(r.posts[0]).toMatchObject({ room: "A", files: 1 });
    expect(microphone.tracks.every((track) => track.stopped)).toBe(true);
  });

  it("back before the end: the line is there, and becomes the message", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image(), "look");
    const upload = await s.next();
    await show(away);
    expect(lines()).toEqual([]);
    await show({ id: A });
    expect(await screen.findByTestId("chat-outbox-uploading")).toBeTruthy();
    expect(lines()[0]?.textContent).toContain("look");
    await upload.done();
    await waitFor(() => expect(lines()).toEqual([]));
    expect(screen.getAllByTestId("chat-message").at(-1)?.textContent).toContain("look");
    expect(s.uploads).toHaveLength(1);
    expect(r.posts).toHaveLength(1);
  });

  it("a refused upload stands as not sent; sending again uploads and delivers", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image(), "look");
    const upload = await s.next();
    await show(away);
    await upload.refuse();
    expect(r.posts).toEqual([]);
    expect(failed()).toEqual([]);
    await show({ id: A });
    expect(failed()).toHaveLength(1);
    await press("chat-outbox-retry");
    await (await s.next(2)).done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
    await waitFor(() => expect(lines()).toEqual([]));
  });

  it("a refused send, or a lost answer: the retry repeats the key and uploads nothing", async () => {
    const r = rooms();
    const w = witnessed(r);
    r.fail = 1;
    const s = store();
    mount(w.server, s.upload);
    await send(image(), "look");
    const upload = await s.next();
    await show(away);
    await upload.done();
    await show({ id: A });
    expect(failed()).toHaveLength(1);
    w.lose.next = 1;
    await press("chat-outbox-retry");
    // The row is stored and its answer lost; the thread does not know yet.
    await waitFor(() => expect(r.posts).toHaveLength(2));
    if (failed().length > 0) await press("chat-outbox-retry");
    await waitFor(() => expect(lines()).toEqual([]));
    expect(new Set(r.posts.map((post) => post.key)).size).toBe(1);
    expect(r.rows.A).toHaveLength(2);
    expect(s.uploads).toHaveLength(1);
  });

  it("discard forgets it, also after coming back", async () => {
    const r = rooms();
    const s = store();
    const queryClient = mount(r.server, s.upload);
    await send(image(), "look");
    const upload = await s.next();
    await show(away);
    await upload.refuse();
    await show({ id: A });
    await press("chat-outbox-discard");
    expect(lines()).toEqual([]);
    expect(sendsIn(queryClient)).toBe(0);
    expect(urls.made.size).toBe(0);
    expect(r.posts).toEqual([]);
  });

  it("the first message of a thread without rows: waiting, not sent, sent again", async () => {
    const r = rooms();
    r.rows.A.length = 0;
    const s = store();
    mount(r.server, s.upload);
    await screen.findByTestId("chat-thread-empty");
    await send(image(), "first");
    const upload = await s.next();
    expect(screen.getByTestId("chat-outbox-uploading")).toBeTruthy();
    await show(away);
    await upload.refuse();
    await show({ id: A });
    expect(failed()).toHaveLength(1);
    await press("chat-outbox-retry");
    await (await s.next(2)).done();
    await waitFor(() => expect(screen.getAllByTestId("chat-message")).toHaveLength(1));
    expect(lines()).toEqual([]);
  });
});

describe("on the screen", () => {
  it("the composer is free at once, and the line says uploading and can be cancelled", async () => {
    const r = rooms();
    const s = store();
    const queryClient = mount(r.server, s.upload);
    await send(image(), "look");
    const upload = await s.next();
    expect((screen.getByTestId("chat-composer-input") as HTMLTextAreaElement).value).toBe("");
    expect(screen.queryByTestId("chat-attach-chip")).toBeNull();
    expect(screen.getByTestId("chat-outbox-uploading").textContent).toContain("Uploading");
    await press("chat-outbox-cancel");
    expect(upload.signal.aborted).toBe(true);
    expect(lines()).toEqual([]);
    await upload.done();
    expect(r.posts).toEqual([]);
    expect(sendsIn(queryClient)).toBe(0);
    expect(urls.made.size).toBe(0);
  });

  it("the line shows the picture itself, uploading and not sent", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image());
    const drawn = (): string | null | undefined =>
      lines()[0]?.querySelector('[data-testid="chat-attachment-image"] img')?.getAttribute("src");
    expect(drawn()).toMatch(/^blob:/);
    await (await s.next()).refuse();
    expect(failed()).toHaveLength(1);
    expect(drawn()).toMatch(/^blob:/);
  });

  it("a voice message on its way says nothing about its length", async () => {
    microphone = installMicrophone();
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await startTake();
    await sendTake();
    await s.next();
    expect(lines()[0]?.querySelector('[data-testid="chat-attachment-duration"]')?.textContent).toBe("");
  });

  it("the reason of a failure is over the composer it was sent from", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image(), "look");
    await (await s.next()).refuse();
    expect(failed()).toHaveLength(1);
    expect(screen.getByTestId("chat-composer").textContent).toContain("did not upload");
    await press("chat-outbox-discard");
    expect(screen.getByTestId("chat-composer").textContent).not.toContain("did not upload");
  });

  it("a text sent meanwhile is delivered first, and the order is the server's", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image(), "picture");
    const upload = await s.next();
    await write("words");
    await waitFor(() => expect(r.posts).toHaveLength(1));
    const drawn = (): string[] =>
      [...document.querySelectorAll("[data-testid=chat-message],[data-testid=chat-outbox]")].map((row) =>
        ["A line", "picture", "words"].find((text) => row.textContent?.includes(text)) ?? "?"
      );
    await waitFor(() => expect(drawn()).toEqual(["A line", "words", "picture"]));
    const seen: string[][] = [];
    const watcher = new MutationObserver(() => seen.push(drawn()));
    watcher.observe(document.body, { subtree: true, childList: true });
    await upload.done();
    await waitFor(() => expect(lines()).toEqual([]));
    watcher.disconnect();
    expect(drawn()).toEqual(["A line", "words", "picture"]);
    for (const order of seen) expect(order).toEqual(["A line", "words", "picture"]);
    expect(r.rows.A.map((row) => row.body)).toEqual(["A line", "words", "picture"]);
  });

  it("several files of one message: only what is missing is uploaded again", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send([image("1.png"), image("2.png")], "two");
    await (await s.next(1)).done();
    await (await s.next(2)).refuse();
    expect(failed()).toHaveLength(1);
    await press("chat-outbox-retry");
    const again = await s.next(3);
    expect(again.name).toBe("2.png");
    await again.done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
    expect(r.rows.A.at(-1)?.attachments).toEqual([
      { key: "image/1.png", type: "image" },
      { key: "image/2.png", type: "image" },
    ]);
  });

  it("two messages in one conversation and one in another: each its own key and place", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image("1.png"), "one");
    await s.next(1);
    await send(image("2.png"), "two");
    await s.next(2);
    await show({ id: B });
    await send(image("3.png"), "three");
    await s.next(3);
    await show({ id: null });
    await s.uploads[2]?.done();
    await s.uploads[1]?.done();
    await s.uploads[0]?.done();
    await waitFor(() => expect(r.posts).toHaveLength(3));
    expect(r.posts.map((post) => `${post.room} ${post.body}`).sort()).toEqual(["A one", "A two", "B three"]);
    expect(new Set(r.posts.map((post) => post.key)).size).toBe(3);
  });

  it("StrictMode, a host that mounts the thread anew, and two copies of it: one message", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload, { strict: true, twice: true });
    await send(image(), "look");
    const upload = await s.next();
    await show({ copy: 1 });
    await show({ copy: 2 });
    expect(lines()).toHaveLength(2);
    await upload.done();
    await waitFor(() => expect(lines()).toEqual([]));
    await show({ copy: 3 });
    expect(s.uploads).toHaveLength(1);
    expect(r.posts).toHaveLength(1);
  });

  it("the split arrangement keeps it too", async () => {
    const r = rooms();
    const s = store();
    let go: (id: string) => void = () => undefined;
    const App = (): ReactElement => {
      const [id, setId] = useState(A);
      go = setId;
      return <ConversationSplitPanel selectedId={id} viewerId={BUYER} upload={s.upload} />;
    };
    render(
      <TestHarness server={r.server} queryClient={client()}>
        <CdnProvider runtime={cdn}>
          <App />
        </CdnProvider>
      </TestHarness>
    );
    await send(image(), "look");
    const upload = await s.next();
    act(() => go(B));
    await pause();
    await upload.done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
    expect(r.posts[0]?.room).toBe("A");
  });

  it("over the socket: the live row and the line are one bubble before the answer", async () => {
    const env = installBrowserWebSocket();
    try {
      const r = rooms();
      const s = store();
      mount(r.server, s.upload, { realtime: "wss://chat.example" });
      await waitFor(() => expect(env.sockets.length).toBe(1));
      const consumer = new ChatServer(env.last(), { stream: `chat:conv:${A}` });
      act(() => consumer.accept());
      await send(image(), "look");
      const upload = await s.next();
      r.held.holdSends = true;
      await upload.done();
      await waitFor(() => expect(r.posts).toHaveLength(1));
      // Stored, and the answer to the POST is still held back.
      r.rows.A.push({ ...message(3, { body: "look", sender_id: BUYER }), conversation_id: A, client_msg_id: r.posts[0]?.key ?? null });
      await act(async () => {
        consumer.publish(
          chatMessagePayload({
            seq: 3,
            conversationId: A,
            senderId: BUYER,
            body: "look",
            clientMsgId: r.posts[0]?.key ?? null,
          })
        );
      });
      await waitFor(() => expect(lines()).toEqual([]));
      expect(screen.getAllByTestId("chat-message")).toHaveLength(2);
      await act(async () => r.held.release.splice(0).forEach((go) => go()));
      await pause();
      expect(screen.getAllByTestId("chat-message")).toHaveLength(2);
    } finally {
      env.restore();
    }
  });
});

describe("the message belongs to the person who sent it", () => {
  const session = () =>
    createSessionManager({ initialStatus: "authenticated", doRefresh: () => Promise.resolve(null), refreshHandoffStorage: null });

  /** Every way a sign-out or a change of person reaches this package. */
  const CHANGES: readonly (readonly [string, (q: QueryClient, m: ReturnType<typeof session>) => Promise<void>])[] = [
    ["another known viewer in place", async () => show({ viewerId: SELLER })],
    ["unknown in between", async () => { await show({ viewerId: null }); await show({ viewerId: SELLER }); }],
    ["queryClient.clear()", async (q) => { act(() => q.clear()); await show({ viewerId: SELLER }); }],
    ["the session's sign-out, chat unmounted", async (_q, m) => {
      await show({ id: null });
      await act(async () => m.logout());
    }],
    ["a lost session, then another person", async (_q, m) => {
      await show({ id: null });
      await act(async () => m.sessionLost("expired"));
    }],
  ];
  const next = async (w: ReturnType<typeof witnessed>): Promise<void> => {
    w.who.now = SELLER;
    await show({ id: A, viewerId: SELLER });
  };

  describe.each(CHANGES)("%s", (_name, change) => {
    it("during the upload: it ends, nothing goes out, nothing is drawn", async () => {
      const m = session();
      const r = rooms();
      const w = witnessed(r);
      const s = store();
      const q = mount(w.server, s.upload);
      await send(image(), "mine");
      const upload = await s.next();
      await change(q, m);
      expect(upload.signal.aborted).toBe(true);
      await next(w);
      await upload.done();
      await pause();
      expect(w.senders).toEqual([]);
      expect(lines()).toEqual([]);
      expect(document.body.textContent).not.toContain("mine");
      expect(urls.made.size).toBe(0);
      expect(sendsIn(q)).toBe(0);
    });

    it("after a failure: not drawn, not sent again", async () => {
      const m = session();
      const r = rooms();
      const w = witnessed(r);
      const s = store();
      const q = mount(w.server, s.upload);
      await send(image(), "mine");
      await (await s.next()).refuse();
      expect(failed()).toHaveLength(1);
      await change(q, m);
      await next(w);
      expect(lines()).toEqual([]);
      expect(document.body.textContent).not.toContain("mine");
      expect(w.senders).toEqual([]);
      expect(urls.made.size).toBe(0);
    });

    it("between the attempts of the query library: no further one", async () => {
      const m = session();
      const r = rooms();
      const w = witnessed(r);
      r.fail = 10;
      const s = store();
      const q = mount(w.server, s.upload, { queryClient: client({ retry: 5, retryDelay: 200 }) });
      await send(image(), "mine");
      await (await s.next()).done();
      await waitFor(() => expect(w.senders).toHaveLength(1));
      await change(q, m);
      w.who.now = SELLER;
      const before = w.senders.length;
      await pause(500);
      expect(w.senders).toHaveLength(before);
      expect(w.senders).not.toContain(SELLER);
    });
  });

  it("a viewer unknown for a moment is the same person", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image(), "mine");
    const upload = await s.next();
    await show({ viewerId: null });
    expect(lines()).toHaveLength(1);
    await show({ viewerId: BUYER });
    expect(upload.signal.aborted).toBe(false);
    await upload.done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
  });

  it("a viewer who becomes known only after the press keeps the message", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload, { first: { viewerId: null } });
    await send(image(), "mine");
    const upload = await s.next();
    await show({ viewerId: BUYER });
    expect(upload.signal.aborted).toBe(false);
    await show({ viewerId: SELLER });
    expect(upload.signal.aborted).toBe(true);
    expect(lines()).toEqual([]);
  });

  it("a host that names no viewer: the sign-out still ends it", async () => {
    const m = session();
    const r = rooms();
    const s = store();
    mount(r.server, s.upload, { first: { viewerId: null } });
    await send(image(), "mine");
    const upload = await s.next();
    await act(async () => m.sessionLost("expired"));
    await pause();
    expect(upload.signal.aborted).toBe(true);
    expect(lines()).toEqual([]);
    await upload.done();
    expect(r.posts).toEqual([]);
  });

  it("a lost session keeps it, as not sent, for the same person", async () => {
    const m = session();
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image(), "mine");
    await s.next();
    await show({ id: null });
    await act(async () => m.sessionLost("expired"));
    await show({ id: A, viewerId: null });
    expect(lines()).toEqual([]);
    await show({ viewerId: BUYER });
    expect(failed()).toHaveLength(1);
    await press("chat-outbox-retry");
    await (await s.next(2)).done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
  });

  it("the inbox alone tells of another person", async () => {
    const r = rooms();
    const w = witnessed(r);
    const s = store();
    const q = mount(w.server, s.upload);
    await send(image(), "mine");
    const upload = await s.next();
    await show({ id: null });
    render(
      <TestHarness server={w.server} queryClient={q}>
        <ConversationListPanel viewerId={SELLER} />
      </TestHarness>
    );
    expect(upload.signal.aborted).toBe(true);
    await upload.done();
    expect(w.senders).toEqual([]);
  });

  it("a text waiting for the network does not go out as the next person", async () => {
    const r = rooms();
    const w = witnessed(r);
    mount(w.server, store().upload);
    await screen.findByTestId("chat-message");
    act(() => onlineManager.setOnline(false));
    await write("mine");
    await show({ viewerId: SELLER });
    act(() => onlineManager.setOnline(true));
    await pause();
    expect(w.senders).toEqual([]);
    expect(document.body.textContent).not.toContain("mine");
  });
});

describe("what is kept", () => {
  it("a delivered message leaves nothing behind", async () => {
    const r = rooms();
    const s = store();
    const queryClient = mount(r.server, s.upload);
    await send(image(), "look");
    expect(urls.made.size).toBeGreaterThan(0);
    await (await s.next()).done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
    await pause();
    expect(urls.made.size).toBe(0);
    expect(sendsIn(queryClient)).toBe(0);
  });

  it("a failed one waits as long as the page lives, not five minutes", async () => {
    const r = rooms();
    const s = store();
    const queryClient = mount(r.server, s.upload);
    await send(image(), "look");
    const upload = await s.next();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      act(() => drop());
      const mutation = queryClient.getMutationCache().findAll({ mutationKey: chatQueryKeys.send(A) })[0];
      expect(mutation?.state.status).toBe("pending");
      void upload.refuse();
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(mutation?.state.status).toBe("error");
      expect(sendsIn(queryClient)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("offline at the press: it uploads and goes when the network returns", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await screen.findByTestId("chat-message");
    act(() => onlineManager.setOnline(false));
    await send(image(), "tunnel");
    await waitFor(() => expect(lines()).toHaveLength(1));
    await show({ id: null });
    act(() => onlineManager.setOnline(true));
    await (await s.next()).done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
  });

  it("restored from a persisted cache without its file, it is never sent without it", async () => {
    const r = rooms();
    const s = store();
    const before = mount(r.server, s.upload);
    await screen.findByTestId("chat-message");
    act(() => onlineManager.setOnline(false));
    await send(image(), "with a picture");
    const stored = JSON.parse(JSON.stringify(dehydrate(before))) as unknown;
    act(() => drop());
    before.clear();
    act(() => onlineManager.setOnline(true));
    const after = client();
    hydrate(after, stored);
    mount(r.server, s.upload, { queryClient: after });
    await act(async () => {
      await after.resumePausedMutations();
    });
    await pause();
    if (failed().length > 0) await press("chat-outbox-retry");
    expect(r.posts).toEqual([]);
  });

  it("a host that repeats the variables of a failed one sends the same message", async () => {
    const r = rooms();
    r.fail = 1;
    const s = store();
    let again: (vars: SendMessageVariables) => void = () => undefined;
    const queryClient = client();
    const Host = (): null => {
      again = useSendMessage(A).mutate;
      return null;
    };
    render(
      <TestHarness server={r.server} queryClient={queryClient}>
        <Host />
      </TestHarness>
    );
    mount(r.server, s.upload, { queryClient });
    await send(image(), "look");
    await (await s.next()).done();
    await waitFor(() => expect(failed()).toHaveLength(1));
    const variables = queryClient.getMutationCache().findAll({ mutationKey: chatQueryKeys.send(A) })[0]?.state
      .variables as SendMessageVariables;
    act(() => again(variables));
    await waitFor(() => expect(r.posts).toHaveLength(2));
    await waitFor(() => expect(lines()).toEqual([]));
    expect(new Set(r.posts.map((post) => post.key)).size).toBe(1);
    expect(r.posts[1]?.files).toBe(1);
    expect(s.uploads).toHaveLength(1);
  });
});
