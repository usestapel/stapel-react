/**
 * One key, one message. What a send was made with, and how long it is kept.
 */
import { useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, onlineManager } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CdnProvider, createCdnRuntime } from "@stapel/cdn-react";
import {
  ConversationThread,
  MessageComposer,
  chatQueryKeys,
  useChatOutbox,
  useSendMessage,
} from "../src/index.js";
import type { AttachmentUpload, ChatOutboxMessage, MessageComposerBag } from "../src/index.js";
import { ConversationThreadPanel } from "../src/default/index.js";
import { CHAT_MAX_KEPT_SENDS } from "../src/model/sendBook.js";
import { TestHarness } from "./harness.js";
import type { MockServer } from "./harness.js";
import { deliveryServer, outage } from "./deliveryServer.js";
import type { DeliveryServer } from "./deliveryServer.js";
import { BUYER, CONVERSATION_ID, SELLER, conversation, message } from "./fixtures.js";

const cdn = createCdnRuntime({
  baseUrl: "https://cdn.example/x",
  fetch: () => Promise.resolve(new Response("{}", { status: 404 })),
  variants: { attempts: 0 },
});
const client = (mutations: Record<string, unknown> = { retry: false }): QueryClient =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations } });
const pause = (ms = 60): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const opening = (): DeliveryServer => deliveryServer([message(1, { sender_id: SELLER, body: "opening" })]);
const kept = (queryClient: QueryClient): number =>
  queryClient.getMutationCache().findAll({ mutationKey: chatQueryKeys.send(CONVERSATION_ID) }).length;
const file = (name: string): File => new File(["x"], name, { type: "image/png" });
afterEach(() => onlineManager.setOnline(true));

function hooks(s: MockServer, options: { queryClient?: QueryClient } = {}) {
  const queryClient = options.queryClient ?? client();
  return {
    queryClient,
    ...renderHook(
      () => ({
        send: useSendMessage(CONVERSATION_ID),
        box: useChatOutbox(CONVERSATION_ID),
      }),
      {
        wrapper: ({ children }: { children: ReactNode }): ReactElement => (
          <TestHarness server={s} queryClient={queryClient}>{children}</TestHarness>
        ),
      }
    ),
  };
}
const first = (r: { result: { current: { box: readonly ChatOutboxMessage[] } } }): ChatOutboxMessage => {
  const line = r.result.current.box[0];
  if (line === undefined) throw new Error("no line");
  return line;
};

function composer(s: MockServer, extra: ReactNode = null, upload?: AttachmentUpload): () => MessageComposerBag {
  let bag: MessageComposerBag | null = null;
  render(
    <TestHarness server={s}>
      {extra}
      <MessageComposer conversationId={CONVERSATION_ID} {...(upload ? { upload } : {})}>
        {(next) => { bag = next; return null; }}
      </MessageComposer>
    </TestHarness>
  );
  return () => bag as unknown as MessageComposerBag;
}

describe("the box keeps a failed message", () => {
  it("pressing send again repeats it; words written anew are another message", async () => {
    const s = opening();
    s.next("lost");
    const box = composer(s);
    act(() => box().setValue("ok"));
    act(() => box().send());
    await waitFor(() => expect(box().error).not.toBeNull());
    act(() => box().send());
    await waitFor(() => expect(box().value).toBe(""));
    expect(s.rows.filter((row) => row.body === "ok")).toHaveLength(1);

    s.next("lost");
    act(() => box().setValue("ok"));
    act(() => box().send());
    await waitFor(() => expect(box().error).not.toBeNull());
    act(() => box().setValue("something else"));
    act(() => box().setValue("ok"));
    act(() => box().send());
    await waitFor(() => expect(box().value).toBe(""));
    expect(s.rows.filter((row) => row.body === "ok")).toHaveLength(3);
    expect(box().error).toBeNull();
  });

  it("the thread showing the message empties the box, but not what was typed since", async () => {
    for (const typed of [null, "more"]) {
      const s = opening();
      s.next("lost");
      const queryClient = client();
      let bag: MessageComposerBag | null = null;
      const box = (): MessageComposerBag => bag as unknown as MessageComposerBag;
      const view = render(
        <TestHarness server={s} queryClient={queryClient}>
          <ConversationThread conversationId={CONVERSATION_ID} conversation={conversation()}>{() => null}</ConversationThread>
          <MessageComposer conversationId={CONVERSATION_ID}>{(next) => { bag = next; return null; }}</MessageComposer>
        </TestHarness>
      );
      await pause();
      act(() => box().setValue("ok"));
      act(() => box().send());
      await waitFor(() => expect(box().error).not.toBeNull());
      if (typed !== null) act(() => box().setValue(typed));
      await act(async () => { await queryClient.refetchQueries(); });
      await waitFor(() => expect(box().error).toBeNull());
      expect(box().value).toBe(typed ?? "");
      expect(kept(queryClient)).toBe(0);
      act(() => box().setValue("ok"));
      act(() => box().send());
      await waitFor(() => expect(s.rows.filter((row) => row.body === "ok")).toHaveLength(2));
      view.unmount();
    }
  });
});

describe("a box that keeps its text until delivery, changed since the send", () => {
  const upload: AttachmentUpload = ({ file: picked, type }) => Promise.resolve({ key: `${type}/${picked.name}` });
  type Props = { replyTo?: string };
  function live(s: DeliveryServer, queryClient = client()): {
    box(): MessageComposerBag; names(): string[]; show(props: Props): void; queryClient: QueryClient;
  } {
    let bag: MessageComposerBag | null = null;
    const box = (): MessageComposerBag => bag as unknown as MessageComposerBag;
    const tree = (props: Props): ReactElement => (
      <TestHarness server={s} queryClient={queryClient}>
        <ConversationThread conversationId={CONVERSATION_ID} conversation={conversation()}>{() => null}</ConversationThread>
        <MessageComposer conversationId={CONVERSATION_ID} upload={upload} {...props}>{(next) => { bag = next; return null; }}</MessageComposer>
      </TestHarness>
    );
    const view = render(tree({}));
    return {
      box, queryClient,
      names: () => (box().attachments?.items ?? []).map((item) => item.name),
      show: (props) => view.rerender(tree(props)),
    };
  }

  it.each(["late", "on its way"])("keeps a file added for the next message: %s", async (how) => {
    const s = opening();
    const { box, names, queryClient } = live(s);
    await pause();
    act(() => { box().setValue("first"); box().attachments?.add([file("one.png")]); });
    await pause();
    if (how === "late") s.next("lost");
    act(() => box().send());
    if (how === "late") await waitFor(() => expect(box().error).not.toBeNull());
    act(() => box().attachments?.add([file("two.png")]));
    if (how === "late") {
      act(() => box().setValue("second"));
      await act(async () => { await queryClient.refetchQueries(); });
    }
    await waitFor(() => expect(names()).toEqual(["two.png"]));
    expect(box().value).toBe(how === "late" ? "second" : "");
    await pause();
    act(() => box().send());
    await waitFor(() => expect(s.rows).toHaveLength(3));
    expect(s.sends.at(-1)?.attachments).toEqual([{ key: "image/two.png", type: "image", name: "two.png", bytes: 1 }]);
    expect(s.sends.at(-1)?.client_msg_id).not.toBe(s.sends[0]?.client_msg_id);
  });

  it("gives up what was sent, part by part, and keeps the rest", async () => {
    for (const [change, value] of [
      ["added", ""], ["removed", ""], ["quoted", ""], ["quote closed", ""], ["nothing", ""],
      ["other words", "second"], ["the same words again", ""], ["both", "second"],
    ] as const) {
      const s = opening();
      const { box, names, show } = live(s);
      show(change === "quote closed" ? { replyTo: "m-1" } : {});
      await pause();
      act(() => { box().setValue("first"); box().attachments?.add([file("one.png")]); });
      await pause();
      act(() => box().send());
      if (change === "other words" || change === "both") act(() => box().setValue("second"));
      if (change === "the same words again") {
        act(() => box().setValue("firs"));
        act(() => box().setValue("first "));
      }
      if (change === "added" || change === "both") act(() => box().attachments?.add([file("two.png")]));
      if (change === "removed") act(() => box().attachments?.clear());
      if (change === "quoted") show({ replyTo: "m-1" });
      if (change === "quote closed") show({});
      await waitFor(() => expect(s.rows).toHaveLength(2));
      await pause();
      expect([change, box().value, names()]).toEqual([change, value, change === "added" || change === "both" ? ["two.png"] : []]);
      cleanup();
    }
  });
});

describe("one key, one message", () => {
  /** A server that writes texts down its own way. */
  const spelling = (s: DeliveryServer, write: (body: string) => string): DeliveryServer => ({
    ...s,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== "POST" || !String(input).endsWith("/messages")) return s.fetch(input, init);
      const body = JSON.parse(String(init.body)) as { body: string };
      return s.fetch(input, { ...init, body: JSON.stringify({ ...body, body: write(body.body) }) });
    }) as typeof fetch,
  });
  const strip = (body: string): string => body.replace(/^[\s\p{Cc}]+|[\s\p{Cc}]+$/gu, "");

  it.each([
    ["trimmed as Python does", "\u001fhello\u0085", strip],
    ["composed", "e\u0301", (body: string) => body.normalize("NFC")],
    ["with other line ends", "a\r\nb", (body: string) => body.replace(/\r\n/g, "\n")],
    ["filtered beyond recognition", "some words", () => "***"],
  ])("a text the server writes down %s is one message", async (_name, body, write) => {
    const s = spelling(deliveryServer(), write);
    const r = hooks(s);
    act(() => r.result.current.send.mutate({ body }));
    await waitFor(() => expect(r.result.current.send.isSuccess).toBe(true));
    expect(r.result.current.box).toEqual([]);
    expect(s.rows).toHaveLength(1);
  });

  it("the same under a key from a socket frame; other words go once more, and only once", async () => {
    for (const [sent, copies] of [["\u001fhello\u0085", 1], ["other words", 2]] as const) {
      const s = spelling(deliveryServer(), (body) => (body === "other words" ? "***" : strip(body)));
      s.store({ body: "hello", client_msg_id: "sock-1" });
      const r = hooks(s);
      act(() => r.result.current.send.mutate({ body: sent, clientMsgId: "sock-1" }));
      await pause();
      expect(r.result.current.box).toHaveLength(copies - 1);
      act(() => r.result.current.box[0]?.retry());
      await pause();
      expect(r.result.current.box).toEqual([]);
      expect(s.rows).toHaveLength(copies);
      r.unmount();
    }
  });

  it("a quoted message is part of it, unless it is gone by now", async () => {
    for (const [stored, status] of [["m-1", "success"], [null, "success"], ["m-2", "error"]] as const) {
      const s = deliveryServer();
      s.store({ body: "yes", client_msg_id: "sock-1", ...(stored === null ? {} : { reply_to: stored }) });
      const r = hooks(s);
      act(() => r.result.current.send.mutate({ body: "yes", replyTo: "m-1", clientMsgId: "sock-1" }));
      await waitFor(() => expect(r.result.current.send.status).toBe(status));
      r.unmount();
    }
  });

  it("other words under a key the server holds are not sent, and go under a new key when sent again", async () => {
    const s = deliveryServer();
    s.store({ body: "over the wire", client_msg_id: "sock-1" });
    const r = hooks(s);
    act(() => r.result.current.send.mutate({ body: "edited words", clientMsgId: "sock-1" }));
    await waitFor(() => expect(r.result.current.send.isError).toBe(true));
    expect(first(r)).toMatchObject({ status: "failed", variables: { body: "edited words" } });
    act(() => first(r).retry());
    await waitFor(() => expect(r.result.current.box).toEqual([]));
    expect(s.rows.map((row) => row.body)).toEqual(["over the wire", "edited words"]);
  });

  it("the same with the first message on screen: the other words stay a line", async () => {
    const s = deliveryServer();
    s.store({ body: "over the wire", client_msg_id: "sock-1" });
    const queryClient = client();
    render(
      <TestHarness server={s} queryClient={queryClient}>
        <ConversationThread conversationId={CONVERSATION_ID}>{() => null}</ConversationThread>
      </TestHarness>
    );
    await pause();
    const r = hooks(s, { queryClient });
    act(() => r.result.current.send.mutate({ body: "edited words", clientMsgId: "sock-1" }));
    await pause();
    expect(first(r).variables.body).toBe("edited words");
  });

  it.each([
    ["other words", { body: "second" }],
    ["another quoted message", { body: "first", replyTo: "m-9" }],
    ["another file", { body: "first", attachments: [{ key: "image/z", type: "image" }] }],
  ])("%s under a key that is on its way, or delivered, take a new one", async (_name, other) => {
    const s = deliveryServer();
    const r = hooks(s);
    act(() => {
      r.result.current.send.mutate({ body: "first", clientMsgId: "k" });
      r.result.current.send.mutate({ ...other, clientMsgId: "k" });
    });
    await waitFor(() => expect(s.rows).toHaveLength(2));
    act(() => r.result.current.send.mutate({ ...other, clientMsgId: "k" }));
    await waitFor(() => expect(s.rows).toHaveLength(3));
    act(() => r.result.current.send.mutate({ body: "first", clientMsgId: "  k " }));
    await waitFor(() => expect(s.sends).toHaveLength(4));
    await pause();
    expect(s.rows).toHaveLength(3);
    expect(r.queryClient.getMutationCache().findAll({ status: "error" })).toEqual([]);
  });

  it("a row edited since is the message all the same", async () => {
    const s = deliveryServer();
    s.next("lost");
    const r = hooks(s);
    act(() => r.result.current.send.mutate({ body: "first" }));
    await waitFor(() => expect(first(r).status).toBe("failed"));
    Object.assign(s.rows[0] as object, { body: "first, edited", rev_seq: 9 });
    act(() => first(r).retry());
    await waitFor(() => expect(r.result.current.box).toEqual([]));
  });
});

describe("a message that failed", () => {
  const Panel = (props: { s: MockServer; queryClient: QueryClient }): ReactElement => (
    <TestHarness server={props.s} queryClient={props.queryClient}>
      <CdnProvider runtime={cdn}>
        <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
      </CdnProvider>
    </TestHarness>
  );
  const fail = async (s: DeliveryServer, text: string): Promise<void> => {
    s.next(outage);
    await screen.findByText("opening");
    fireEvent.change(screen.getByTestId("chat-composer-input"), { target: { value: text } });
    fireEvent.keyDown(screen.getByTestId("chat-composer-input"), { key: "Enter" });
    await screen.findByTestId("chat-outbox-failed");
    fireEvent.change(screen.getByTestId("chat-composer-input"), { target: { value: "a draft" } });
  };

  it("is kept across a remount, and gone with `queryClient.clear()`", async () => {
    const s = opening();
    const queryClient = client();
    const one = render(<Panel s={s} queryClient={queryClient} />);
    await fail(s, "words");
    one.unmount();
    render(<Panel s={s} queryClient={queryClient} />);
    await pause();
    expect(screen.queryByText("words")).not.toBeNull();
    act(() => queryClient.clear());
    await pause();
    expect(screen.queryByText("words")).toBeNull();
  });

  it("is kept five minutes after its screen has gone", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const s = deliveryServer();
      s.next(outage);
      const minutes = (n: number): Promise<unknown> => act(() => vi.advanceTimersByTimeAsync(n * 60_000));
      const queryClient = client();
      const r = hooks(s, { queryClient });
      act(() => r.result.current.send.mutate({ body: "x" }));
      await waitFor(() => expect(first(r).status).toBe("failed"));
      r.unmount();
      await minutes(4.9);
      const back = hooks(s, { queryClient });
      expect(first(back).variables.body).toBe("x");
      back.unmount();
      await minutes(0.2);
      expect(kept(queryClient)).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a query built during a render updates nobody else in it", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = opening();
    const queryClient = client();
    const one = render(<Panel s={s} queryClient={queryClient} />);
    await fail(s, "words");
    one.unmount();
    render(<Panel s={s} queryClient={queryClient} />);
    await pause();
    act(() => queryClient.clear());
    await pause();
    const said = errors.mock.calls.map((call) => call.join(" "));
    errors.mockRestore();
    expect(said.filter((text) => text.includes("while rendering"))).toEqual([]);
  });
});

describe("the outbox", () => {
  it("a delivered send leaves the cache; a confirmed failed one is dropped, not only hidden", async () => {
    const s = opening();
    const r = hooks(s);
    act(() => r.result.current.send.mutate({ body: "delivered" }));
    await waitFor(() => expect(s.rows).toHaveLength(2));
    await waitFor(() => expect(kept(r.queryClient)).toBe(0));
    s.next("lost");
    act(() => r.result.current.send.mutate({ body: "answer lost" }));
    await waitFor(() => expect(first(r).status).toBe("failed"));
    render(
      <TestHarness server={s} queryClient={r.queryClient}>
        <ConversationThread conversationId={CONVERSATION_ID}>{() => null}</ConversationThread>
      </TestHarness>
    );
    await waitFor(() => expect(r.result.current.box).toEqual([]));
    expect(kept(r.queryClient)).toBe(0);
  });

  it("keeps the newest failed messages, and one line per key", async () => {
    const s = deliveryServer();
    const r = hooks(s);
    const extra = 3;
    s.next(...Array.from({ length: CHAT_MAX_KEPT_SENDS + extra }, () => outage));
    await act(async () => {
      for (let at = 0; at < CHAT_MAX_KEPT_SENDS + extra; at += 1) {
        await r.result.current.send.mutateAsync({ body: String(at) }).catch(() => undefined);
      }
    });
    await waitFor(() => expect(r.result.current.box).toHaveLength(CHAT_MAX_KEPT_SENDS));
    expect(first(r).variables.body).toBe(String(extra));
    const one = hooks(deliveryServer());
    act(() => onlineManager.setOnline(false));
    act(() => {
      one.result.current.send.mutate({ body: "x", clientMsgId: "k" });
      one.result.current.send.mutate({ body: "x", clientMsgId: "k" });
    });
    await waitFor(() => expect(one.result.current.box).toHaveLength(1));
  });
});

describe("the thread on screen", () => {
  const show = (s: MockServer, upload?: AttachmentUpload): void => {
    render(
      <TestHarness server={s}>
        <CdnProvider runtime={cdn}>
          <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} upload={upload} />
        </CdnProvider>
      </TestHarness>
    );
  };
  const send = async (text: string): Promise<void> => {
    const input = await screen.findByTestId("chat-composer-input");
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: "Enter" });
  };

  it("a message delivered while the thread loads is on screen once it has loaded", async () => {
    const s = deliveryServer();
    let release: (() => void) | null = null;
    let reads = 0;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const answer = await s.fetch(input, init);
      if ((init?.method ?? "GET") === "GET" && String(input).includes("/messages")) {
        reads += 1;
        if (reads === 1) await new Promise<void>((resolve) => { release = resolve; });
      }
      return answer;
    };
    show({ ...s, fetch });
    await waitFor(() => expect(release).not.toBeNull());
    await send("early");
    await waitFor(() => expect(s.rows).toHaveLength(1));
    await act(async () => release?.());
    await pause(150);
    expect(screen.queryByText("early")).not.toBeNull();
    expect(screen.queryByTestId("chat-outbox")).toBeNull();
  });

  it("the composer states the newest failure", async () => {
    const s = opening();
    s.next(outage, { status: 429, body: { localizable_error: "error.429.throttled", error: "Too many" } });
    const seen: unknown[] = [];
    function View(): ReactElement {
      const [text, setText] = useState(0);
      return (
        <MessageComposer conversationId={CONVERSATION_ID} clearOnSubmit>
          {(bag) => {
            seen.push((bag.error as { status?: number } | null)?.status);
            return <button data-testid="go" onClick={() => { if (bag.value === "") { bag.setValue(`t${String(text)}`); setText(text + 1); } else bag.send(); }} />;
          }}
        </MessageComposer>
      );
    }
    render(<TestHarness server={s}><View /></TestHarness>);
    for (const status of [503, 429]) {
      fireEvent.click(screen.getByTestId("go"));
      fireEvent.click(screen.getByTestId("go"));
      await waitFor(() => expect(seen.at(-1)).toBe(status));
    }
  });
});
