/**
 * Everything a person starts in a conversation stays with that conversation,
 * whether the host changes `conversationId` on a mounted component, gives it a
 * `key`, or uses the split arrangement.
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { RenderResult } from "@testing-library/react";
import { QueryClient, onlineManager } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { CdnProvider, createCdnRuntime } from "@stapel/cdn-react";
import {
  ConversationThread,
  MessageComposer,
  StartCall,
  StartDirectChat,
  chatQueryKeys,
  useChatOutbox,
  useMarkRead,
  useMessageJump,
  useSendMessage,
} from "../src/index.js";
import type {
  AttachmentUpload,
  ChatOutboxMessage,
  ConversationThreadBag,
  MessageComposerBag,
} from "../src/index.js";
import {
  ConversationSplitPanel,
  ConversationThreadPanel,
  LeaveConversationDialog,
  RejoinConversationButton,
} from "../src/default/index.js";
import { ChatServer, TestHarness, installBrowserWebSocket } from "./harness.js";
import { BUYER } from "./fixtures.js";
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

let go: (id: string) => void = () => undefined;
function mount(r: Rooms, view: (id: string) => ReactElement, queryClient = client()): RenderResult {
  const App = (): ReactElement => {
    const [id, setId] = useState(A);
    go = setId;
    return view(id);
  };
  return render(
    <TestHarness server={r.server} queryClient={queryClient}>
      <CdnProvider runtime={cdn}>
        <App />
      </CdnProvider>
    </TestHarness>
  );
}
const open = async (id: string): Promise<void> => {
  act(() => go(id));
  await pause();
};

/** An uploader whose answers the test gives. */
function heldUpload(): { upload: AttachmentUpload; finish(): Promise<void>; started(): Promise<void>; signals: AbortSignal[] } {
  const waiting: (() => void)[] = [];
  const signals: AbortSignal[] = [];
  return {
    signals,
    upload: ({ file, type, signal }) => {
      signals.push(signal);
      return new Promise((resolve) => {
        waiting.push(() => resolve({ key: `${type}/${file.name}` }));
      });
    },
    started: () => waitFor(() => expect(waiting.length).toBeGreaterThan(0)),
    finish: async () => {
      await act(async () => {
        for (const done of waiting.splice(0)) done();
      });
      await pause(120);
    },
  };
}
const picture = (): File => new File(["x"], "a.png", { type: "image/png" });
const box = (): HTMLTextAreaElement => screen.getByTestId("chat-composer-input");
const write = async (text: string): Promise<void> => {
  fireEvent.change(await screen.findByTestId("chat-composer-input"), { target: { value: text } });
};
const pickAndSend = async (caption: string): Promise<void> => {
  fireEvent.change(await screen.findByTestId("chat-attach-media-input"), { target: { files: [picture()] } });
  fireEvent.change(await screen.findByTestId("chat-preview-caption"), { target: { value: caption } });
  fireEvent.click(screen.getByTestId("chat-preview-send"));
};

let microphone: Microphone | null = null;
afterEach(() => {
  microphone?.restore();
  microphone = null;
  onlineManager.setOnline(true);
});

type View = (extra: { upload?: AttachmentUpload; voice?: boolean }) => (id: string) => ReactElement;
const FORMS: readonly (readonly [string, View])[] = [
  ["changing conversationId", (extra) => (id) => (
    <ConversationThreadPanel conversationId={id} viewerId={BUYER} {...extra} />
  )],
  ["with a key", (extra) => (id) => (
    <ConversationThreadPanel key={id} conversationId={id} viewerId={BUYER} {...extra} />
  )],
  ["split panel", (extra) => (id) => (
    <ConversationSplitPanel selectedId={id} viewerId={BUYER} {...extra} />
  )],
];

describe.each(FORMS)("the thread on screen: %s", (_name, view) => {
  it("an upload in flight whose message was sent", async () => {
    const r = rooms();
    const { upload, started, finish } = heldUpload();
    mount(r, view({ upload }));
    await pickAndSend("with a picture");
    await started();
    await open(B);
    expect(box().value).toBe("");
    expect(screen.queryByTestId("chat-attachment-chip")).toBeNull();
    await finish();
    expect(r.posts.filter((post) => post.room === "B")).toEqual([]);
  });

  it("a voice message that is uploading", async () => {
    microphone = installMicrophone();
    const r = rooms();
    const { upload, started, finish } = heldUpload();
    mount(r, view({ upload, voice: true }));
    await startTake();
    await sendTake();
    await started();
    await open(B);
    await finish();
    expect(r.posts.filter((post) => post.room === "B")).toEqual([]);
    expect(microphone.tracks.every((track) => track.stopped)).toBe(true);
  });

  it("a recording in progress ends and the microphone is released", async () => {
    microphone = installMicrophone();
    const r = rooms();
    const { upload, signals } = heldUpload();
    mount(r, view({ upload, voice: true }));
    await startTake();
    expect(microphone.tracks).toEqual([expect.objectContaining({ stopped: false })]);
    act(() => go(B));
    expect(microphone.tracks).toEqual([expect.objectContaining({ stopped: true })]);
    await pause();
    expect(screen.queryByTestId("chat-voice-bar")).toBeNull();
    expect(screen.queryByTestId("chat-voice-draft")).toBeNull();
    expect(signals).toEqual([]);
    expect(r.posts).toEqual([]);
  });

  it("a draft, its reply target and an edit in progress", async () => {
    const r = rooms();
    mount(r, view({}));
    fireEvent.doubleClick(await screen.findByTestId("chat-message"));
    await screen.findByTestId("chat-composer-reply");
    await write("a draft");
    await open(B);
    expect(box().value).toBe("");
    expect(screen.queryByTestId("chat-composer-reply")).toBeNull();
    await write("to B");
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(r.posts).toHaveLength(1));
    expect(r.posts[0]).toMatchObject({ room: "B", body: "to B", replyTo: null });

    const row = screen.getAllByTestId("chat-message")[0] as HTMLElement;
    fireEvent.pointerDown(row, { pointerType: "touch", clientX: 10, clientY: 10 });
    fireEvent.click(await screen.findByTestId("chat-message-action-edit"));
    await waitFor(() => expect(box().value).toBe("B line"));
    await write("B line, edited");
    await open(A);
    expect(box().value).not.toContain("B line");
    expect(screen.queryByTestId("chat-composer-edit")).toBeNull();
    expect(r.edits).toEqual([]);
  });

  it("the queue of unsent messages, and sending one again", async () => {
    const r = rooms();
    r.fail = 2;
    mount(r, view({}));
    for (const text of ["one", "two"]) {
      await write(text);
      fireEvent.keyDown(box(), { key: "Enter" });
      await pause();
    }
    await waitFor(() => expect(screen.getAllByTestId("chat-outbox-failed")).toHaveLength(2));
    await open(B);
    expect(screen.queryByTestId("chat-outbox")).toBeNull();
    await open(A);
    expect(screen.getAllByTestId("chat-outbox-failed")).toHaveLength(2);
    r.held.holdSends = true;
    fireEvent.click(screen.getAllByTestId("chat-outbox-retry")[0] as HTMLElement);
    await waitFor(() => expect(r.posts).toHaveLength(3));
    await open(B);
    await act(async () => r.held.release.splice(0).forEach((done) => done()));
    await pause();
    expect(r.posts.map((post) => [post.room, post.body])).toEqual([["A", "one"], ["A", "two"], ["A", "one"]]);
    expect(r.rows.B).toHaveLength(1);
  });
});

describe("the hooks and headless parts, conversationId changed", () => {
  type Send = ReturnType<typeof useSendMessage>;
  const out: { send?: Send; lines?: readonly ChatOutboxMessage[] } = {};
  function Thread(props: { id: string }): null {
    out.send = useSendMessage(props.id);
    out.lines = useChatOutbox(props.id);
    return null;
  }

  it("a send taken before the change and called after it", async () => {
    const r = rooms();
    mount(r, (id) => <Thread id={id} />);
    const { mutate, mutateAsync } = out.send as Send;
    await open(B);
    const seen: string[] = [];
    act(() => mutate({ body: "one" }, { onSuccess: (row) => seen.push(row.body), onSettled: () => seen.push("settled") }));
    await act(async () => { seen.push((await mutateAsync({ body: "two" })).body); });
    r.fail = 1;
    await act(async () => { await mutateAsync({ body: "three" }, { onError: () => seen.push("failed") }).catch(() => undefined); });
    await pause();
    expect(r.posts.map((post) => post.room)).toEqual(["A", "A", "A"]);
    expect([...seen].sort()).toEqual(["failed", "one", "settled", "two"]);
    act(() => out.send?.mutate({ body: "four" }));
    await waitFor(() => expect(r.posts.at(-1)).toMatchObject({ room: "B", body: "four" }));
  });

  it("a send repeated by the query library, and one resumed after offline", async () => {
    const r = rooms();
    r.fail = 1;
    mount(r, (id) => <Thread id={id} />, client({ retry: 1, retryDelay: 400 }));
    act(() => out.send?.mutate({ body: "again" }));
    await waitFor(() => expect(r.posts).toHaveLength(1));
    await open(B);
    await waitFor(() => expect(r.posts).toHaveLength(2));
    act(() => go(A));
    act(() => onlineManager.setOnline(false));
    act(() => out.send?.mutate({ body: "later" }));
    await open(B);
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(r.posts).toHaveLength(3));
    expect(r.posts.map((post) => post.room)).toEqual(["A", "A", "A"]);
    expect(r.posts[0]?.key).toBe(r.posts[1]?.key);
  });

  it("the composer: text and a file, without a send", async () => {
    const r = rooms();
    const { upload, started, finish } = heldUpload();
    let bag: MessageComposerBag | null = null;
    const now = (): MessageComposerBag => bag as unknown as MessageComposerBag;
    mount(r, (id) => (
      <MessageComposer conversationId={id} upload={upload} initialValue="a question">
        {(next) => { bag = next; return null; }}
      </MessageComposer>
    ));
    expect(now().value).toBe("a question");
    act(() => { now().setValue("words"); now().attachments?.add([picture()]); });
    await started();
    await open(B);
    // Neither the draft nor the seed chosen for the first conversation.
    expect(now().value).toBe("");
    expect(now().attachments?.items).toEqual([]);
    await finish();
    act(() => now().send());
    await pause();
    expect(r.posts).toEqual([]);
  });

  it("older history and a waiting read marker", async () => {
    const r = rooms();
    let bag: { loadOlder(): void; state: unknown; isLoadingOlder: boolean } | null = null;
    let mark: ReturnType<typeof useMarkRead> | null = null;
    const Mark = ({ id }: { id: string }): null => { mark = useMarkRead(id); return null; };
    mount(r, (id) => (
      <>
        <Mark id={id} />
        <ConversationThread conversationId={id} autoMarkRead={false}>{(next) => { bag = next; return null; }}</ConversationThread>
      </>
    ));
    const text = (): string => JSON.stringify(bag?.state);
    await waitFor(() => expect(text()).toContain("A line"));
    act(() => bag?.loadOlder());
    await waitFor(() => expect(r.held.release).toHaveLength(1));
    act(() => onlineManager.setOnline(false));
    act(() => mark?.mutate(7));
    act(() => onlineManager.setOnline(true));
    act(() => go(B));
    await waitFor(() => expect(text()).toContain("B line"));
    expect((bag as unknown as { isLoadingOlder: boolean }).isLoadingOlder).toBe(false);
    await act(async () => r.held.release.splice(0).forEach((done) => done()));
    await pause();
    expect(text()).not.toContain("A older");
    expect(r.reads).toEqual([{ room: "A", seq: 7 }]);
    await open(A);
    expect(text()).toContain("A older");
  });

  it("an older page asked for before the window moved is dropped", async () => {
    const r = rooms();
    const queryClient = client();
    let bag: ConversationThreadBag | null = null;
    mount(r, (id) => <ConversationThread conversationId={id}>{(next) => { bag = next; return null; }}</ConversationThread>, queryClient);
    const text = (): string => JSON.stringify(bag?.state);
    await waitFor(() => expect(text()).toContain("A line"));
    act(() => bag?.loadOlder());
    await waitFor(() => expect(r.held.release).toHaveLength(1));
    act(() => {
      queryClient.setQueryData<object>(chatQueryKeys.thread(A), (window) => ({ ...window, olderAnchor: "elsewhere" }));
    });
    await act(async () => r.held.release.splice(0).forEach((done) => done()));
    await pause();
    expect(text()).not.toContain("A older");
  });

  it("a send called after the component is gone answers its caller", async () => {
    const r = rooms();
    const view = mount(r, (id) => <Thread id={id} />);
    const { mutate } = out.send as Send;
    view.unmount();
    const seen: string[] = [];
    act(() => mutate({ body: "late" }, { onSuccess: (row) => seen.push(row.body) }));
    await pause();
    expect(seen).toEqual(["late"]);
  });

  it("a jump that was loading history does not hold the next one", async () => {
    const r = rooms();
    let jump: ReturnType<typeof useMessageJump> | null = null;
    const Jump = ({ id }: { id: string }): null => { jump = useMessageJump(id); return null; };
    const now = (): ReturnType<typeof useMessageJump> => jump as unknown as ReturnType<typeof useMessageJump>;
    mount(r, (id) => <Jump id={id} />);
    await pause();
    act(() => now().jump("A-1"));
    await waitFor(() => expect(r.held.release).toHaveLength(1));
    await open(B);
    act(() => now().jump("B-1"));
    await waitFor(() => expect(r.held.release).toHaveLength(2));
    await act(async () => r.held.release.splice(0).forEach((done) => done()));
    await waitFor(() => expect(now().phase).toBe("found"));
    expect(now().target).toBe("B-1");
  });
});

describe("what was handed out for one conversation", () => {
  it("the socket writes to its own thread, and nothing after it", async () => {
    const env = installBrowserWebSocket();
    try {
      const r = rooms();
      let bag: ConversationThreadBag | null = null;
      const socket = (): ConversationThreadBag["socket"] => (bag as unknown as ConversationThreadBag).socket;
      const App = (): ReactElement => {
        const [id, setId] = useState(A);
        go = setId;
        return <ConversationThread conversationId={id}>{(next) => { bag = next; return null; }}</ConversationThread>;
      };
      render(
        <TestHarness server={r.server} queryClient={client()} realtime={{ socketUrl: "wss://chat.example" }}><App /></TestHarness>
      );
      await waitFor(() => expect(env.sockets).toHaveLength(1));
      act(() => new ChatServer(env.last(), { stream: `chat:conv:${A}` }).accept());
      await waitFor(() => expect(socket().available).toBe(true));
      const before = socket();
      expect(before.send("first").sent).toBe(true);
      const count = (): number => env.sockets.reduce((sum, each) => sum + each.sent.length, 0);
      act(() => go(B));
      const refuses = (): void => {
        const written = count();
        expect(before.send("second", { attachments: [{ key: "image/a", type: "image" }] })).toEqual({ sent: false, clientMsgId: null });
        expect([
          before.edit("A-2", "x"), before.remove("A-2"), before.markRead(2),
          before.markDelivered(2), before.announceActivity("typing"),
        ]).toEqual([false, false, false, false, false]);
        expect(count()).toBe(written);
      };
      refuses();
      await waitFor(() => expect(env.sockets).toHaveLength(2));
      act(() => new ChatServer(env.last(), { stream: `chat:conv:${B}` }).accept());
      await waitFor(() => expect(socket().available).toBe(true));
      refuses();
      expect(socket().send("third").sent).toBe(true);
    } finally {
      env.restore();
    }
  });

});

describe("controls about a person, when the person changes", () => {
  it("leaving and rejoining: the answer about one conversation is not told of another", async () => {
    const r = rooms();
    const told: string[] = [];
    const answers: (() => void)[] = [];
    const plain = r.server.fetch;
    Object.assign(r.server, {
      fetch: ((input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === "DELETE" || String(input).endsWith("/rejoin")
          ? new Promise<Response>((resolve) => { answers.push(() => resolve(new Response(null, { status: 204 }))); })
          : plain(input, init)) as typeof fetch,
    });
    mount(r, (id) => (
      <>
        <LeaveConversationDialog conversationId={id} open onClose={() => told.push(`close ${id}`)} onLeft={(left) => told.push(left)} />
        <RejoinConversationButton conversationId={id} onRejoined={(back) => told.push(back)} />
      </>
    ));
    fireEvent.click(await screen.findByTestId("chat-leave-submit"));
    fireEvent.click(screen.getByTestId("chat-rejoin"));
    await waitFor(() => expect(answers).toHaveLength(2));
    await open(B);
    expect(document.querySelector(".ant-btn-loading")).toBeNull();
    await act(async () => answers.forEach((answer) => answer()));
    await pause();
    expect(told).toEqual([]);
  });

  it("a call and a new conversation stay about the person they were pressed for", async () => {
    const r = rooms();
    const calls: unknown[] = [];
    const opened: string[] = [];
    let made: ((id: string) => void) | null = null;
    let call: { call(): void; isStarting: boolean } | null = null;
    let start: { start(): void; isStarting: boolean } | null = null;
    mount(r, (id) => (
      <>
        <StartCall peerId={id} conversationId={null} ensureConversation={() => new Promise((resolve) => { made = resolve; })} onCall={(args) => calls.push(args)}>
          {(bag) => { call = bag; return null; }}
        </StartCall>
        <StartDirectChat sellerId={id} onOpened={(row) => opened.push(row.id)}>
          {(bag) => { start = bag; return null; }}
        </StartDirectChat>
      </>
    ));
    act(() => { call?.call(); start?.start(); });
    act(() => go(B));
    expect((call as unknown as { isStarting: boolean }).isStarting).toBe(false);
    expect((start as unknown as { isStarting: boolean }).isStarting).toBe(false);
    await act(async () => made?.("made-for-a"));
    await pause();
    expect(calls).toEqual([]);
    expect(opened).toEqual([]);
  });
});
