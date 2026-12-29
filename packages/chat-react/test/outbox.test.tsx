/**
 * THE OUTBOX WITHOUT A SKIN — one key per message across every way a send can
 * be repeated, and one bubble however the message comes back. A host with its
 * own skin gets all of this from the hooks.
 */
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, dehydrate, hydrate, onlineManager } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  CHAT_I18N_KEYS,
  ConversationThread,
  MessageComposer,
  chatSocketRefusalKey,
  useChatOutbox,
  useSendMessage,
} from "../src/index.js";
import type {
  ChatOutboxMessage,
  ChatRealtimeOptions,
  ConversationThreadBag,
  MessageComposerBag,
} from "../src/index.js";
import { ConversationThreadPanel } from "../src/default/index.js";
import { ChatServer, TestHarness, chatMessagePayload, installBrowserWebSocket } from "./harness.js";
import { deliveryServer, outage } from "./deliveryServer.js";
import type { DeliveryServer } from "./deliveryServer.js";
import { BUYER, CONVERSATION_ID, conversation, message } from "./fixtures.js";

afterEach(() => {
  onlineManager.setOnline(true);
});

function client(mutations: Record<string, unknown> = { retry: false }): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations } });
}

function wrap(server: DeliveryServer, queryClient: QueryClient = client()) {
  return ({ children }: { children: ReactNode }): ReactElement => (
    <TestHarness server={server} queryClient={queryClient}>
      {children}
    </TestHarness>
  );
}

function mountOutbox(server: DeliveryServer, queryClient?: QueryClient) {
  return renderHook(
    () => ({
      send: useSendMessage(CONVERSATION_ID),
      outbox: useChatOutbox(CONVERSATION_ID),
    }),
    { wrapper: wrap(server, queryClient) }
  ).result;
}

const keys = (server: DeliveryServer): (string | undefined)[] =>
  server.sends.map((send) => send.client_msg_id);

describe("one key per message", () => {
  it("the query library's own retries repeat it", async () => {
    const server = deliveryServer();
    server.next("lost", outage);
    const result = mountOutbox(server, client({ retry: 2, retryDelay: 1 }));
    act(() => result.current.send.mutate({ body: "hi" }));
    await waitFor(() => expect(result.current.send.isSuccess).toBe(true));
    expect(server.sends).toHaveLength(3);
    expect(new Set(keys(server)).size).toBe(1);
    expect(keys(server)[0]).toBeTruthy();
    expect(server.rows).toHaveLength(1);
  });

  it("a send made offline goes out once, with its key, when the network returns", async () => {
    const server = deliveryServer();
    const result = mountOutbox(server);
    act(() => onlineManager.setOnline(false));
    act(() => result.current.send.mutate({ body: "from the tunnel" }));
    await waitFor(() => expect(result.current.outbox).toHaveLength(1));
    expect(result.current.outbox[0]?.status).toBe("pending");
    const key = result.current.outbox[0]?.variables.clientMsgId;
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(server.rows).toHaveLength(1));
    expect(keys(server)).toEqual([key]);
    await waitFor(() => expect(result.current.outbox).toHaveLength(0));
  });

  it("mutateAsync carries one too", async () => {
    const server = deliveryServer();
    const result = mountOutbox(server);
    await act(async () => {
      await result.current.send.mutateAsync({ body: "hi" });
    });
    expect(keys(server)[0]).toBeTruthy();
  });

  it("a host that repeats the failed variables leaves one line and one message", async () => {
    const server = deliveryServer();
    server.next("lost");
    const result = mountOutbox(server);
    act(() => result.current.send.mutate({ body: "hi" }));
    await waitFor(() => expect(result.current.outbox[0]?.status).toBe("failed"));
    const variables = result.current.outbox[0]?.variables;
    act(() => result.current.send.mutate(variables ?? { body: "" }));
    await waitFor(() => expect(server.sends).toHaveLength(2));
    await waitFor(() => expect(result.current.outbox).toHaveLength(0));
    expect(new Set(keys(server)).size).toBe(1);
    expect(server.rows).toHaveLength(1);
  });

  it("edited words under the old key take a new one, so they are not swallowed", async () => {
    const server = deliveryServer();
    server.next("lost");
    const result = mountOutbox(server);
    act(() => result.current.send.mutate({ body: "tomorow" }));
    await waitFor(() => expect(result.current.outbox[0]?.status).toBe("failed"));
    const variables = result.current.outbox[0]?.variables;
    act(() => result.current.send.mutate({ ...variables, body: "tomorrow" }));
    await waitFor(() => expect(server.rows).toHaveLength(2));
    expect(new Set(keys(server)).size).toBe(2);
    expect(server.rows.map((row) => row.body)).toEqual(["tomorow", "tomorrow"]);
    await waitFor(() => expect(result.current.outbox).toHaveLength(0));
  });

  it("a second press of retry sends nothing", async () => {
    const server = deliveryServer();
    server.next(outage);
    const result = mountOutbox(server);
    act(() => result.current.send.mutate({ body: "hi" }));
    await waitFor(() => expect(result.current.outbox[0]?.status).toBe("failed"));
    const line = result.current.outbox[0];
    act(() => {
      line?.retry();
      line?.retry();
    });
    await waitFor(() => expect(result.current.outbox).toHaveLength(0));
    expect(server.sends).toHaveLength(2);
  });

  it("a paused send restored from a persisted cache is retried under its own key", async () => {
    const server = deliveryServer();
    const before = client();
    const first = mountOutbox(server, before);
    act(() => onlineManager.setOnline(false));
    act(() => first.current.send.mutate({ body: "kept" }));
    await waitFor(() => expect(first.current.outbox).toHaveLength(1));
    const key = first.current.outbox[0]?.variables.clientMsgId;
    const stored = JSON.parse(JSON.stringify(dehydrate(before))) as unknown;
    before.clear();
    act(() => onlineManager.setOnline(true));
    expect(server.sends).toHaveLength(0);

    const after = client();
    hydrate(after, stored);
    const second = mountOutbox(server, after);
    expect(second.current.outbox[0]?.variables).toMatchObject({ body: "kept", clientMsgId: key });
    // What the query client does on focus and on reconnect.
    await act(async () => {
      await after.resumePausedMutations();
    });
    await waitFor(() => expect(second.current.outbox[0]?.status).toBe("failed"));
    act(() => second.current.outbox[0]?.retry());
    await waitFor(() => expect(server.rows).toHaveLength(1));
    expect(keys(server)).toEqual([key]);
  });
});

describe("the composer that keeps its text until the answer", () => {
  function mountBox(server: DeliveryServer): {
    bag: () => MessageComposerBag;
    lines: () => readonly ChatOutboxMessage[];
  } {
    let bag: MessageComposerBag | null = null;
    let lines: readonly ChatOutboxMessage[] = [];
    const Lines = (): null => {
      lines = useChatOutbox(CONVERSATION_ID);
      return null;
    };
    const Wrapper = wrap(server);
    render(
      <Wrapper>
        <MessageComposer conversationId={CONVERSATION_ID}>
          {(next) => {
            bag = next;
            return null;
          }}
        </MessageComposer>
        <Lines />
      </Wrapper>
    );
    return { bag: () => bag as unknown as MessageComposerBag, lines: () => lines };
  }

  it("pressing send again is the retry: the same key, and the error goes", async () => {
    const server = deliveryServer();
    server.next("lost");
    const { bag } = mountBox(server);
    act(() => bag().setValue("hello"));
    act(() => bag().send());
    await waitFor(() => expect(bag().error).not.toBeNull());
    expect(bag().value).toBe("hello");
    act(() => bag().send());
    await waitFor(() => expect(bag().value).toBe(""));
    expect(bag().error).toBeNull();
    expect(new Set(keys(server)).size).toBe(1);
    expect(server.rows).toHaveLength(1);
  });

  it("edited text is another message, and replaces the failed one", async () => {
    const server = deliveryServer();
    server.next(outage, outage);
    const { bag, lines } = mountBox(server);
    act(() => bag().setValue("helo"));
    act(() => bag().send());
    await waitFor(() => expect(bag().error).not.toBeNull());
    act(() => bag().setValue("hello"));
    act(() => bag().send());
    await waitFor(() => expect(server.sends).toHaveLength(2));
    await waitFor(() => expect(bag().error).not.toBeNull());
    await waitFor(() => expect(lines().map((line) => line.variables.body)).toEqual(["hello"]));
    act(() => bag().send());
    await waitFor(() => expect(server.rows).toHaveLength(1));
    expect(keys(server)[0]).not.toBe(keys(server)[1]);
    expect(keys(server)[1]).toBe(keys(server)[2]);
    await waitFor(() => expect(bag().error).toBeNull());
  });
});

describe("over the socket and between the transports", () => {
  const realtime: ChatRealtimeOptions = { socketUrl: "wss://chat.example" };

  function payload(row: ReturnType<typeof message>): Record<string, unknown> {
    return chatMessagePayload({
      seq: row.seq,
      conversationId: CONVERSATION_ID,
      senderId: BUYER,
      body: row.body,
      clientMsgId: row.client_msg_id ?? null,
    });
  }

  it("the live row and the pending line are one bubble, before the answer comes", async () => {
    const env = installBrowserWebSocket();
    try {
      const server = deliveryServer([message(1, { body: "opening" })]);
      let release: (() => void) | null = null;
      // The row is stored; its answer is held back.
      const held: typeof server.fetch = async (input, init) => {
        const answer = await server.fetch(input, init);
        if (init?.method === "POST" && String(input).endsWith("/messages")) {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
        return answer;
      };
      render(
        <TestHarness server={{ ...server, fetch: held }} realtime={realtime}>
          <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
          <Sender />
        </TestHarness>
      );
      await screen.findByText("opening");
      await waitFor(() => expect(env.sockets.length).toBe(1));
      const consumer = new ChatServer(env.last(), { stream: `chat:conv:${CONVERSATION_ID}` });
      act(() => consumer.accept());
      act(() => screen.getByTestId("send").click());
      await screen.findByTestId("chat-outbox");
      await waitFor(() => expect(release).not.toBeNull());
      act(() => consumer.publish(payload(server.rows[1] as ReturnType<typeof message>)));
      await waitFor(() => expect(screen.getAllByTestId("chat-message")).toHaveLength(2));
      expect(screen.queryByTestId("chat-outbox")).toBeNull();
      expect(screen.getAllByText("one bubble")).toHaveLength(1);
      await act(async () => {
        release?.();
        await Promise.resolve();
      });
      expect(screen.getAllByText("one bubble")).toHaveLength(1);
    } finally {
      env.restore();
    }
  });

  function Sender(): ReactElement {
    const send = useSendMessage(CONVERSATION_ID);
    return (
      <button type="button" data-testid="send" onClick={() => send.mutate({ body: "one bubble" })}>
        send
      </button>
    );
  }

  it("a frame that left and a REST retry with its key are one message", async () => {
    const env = installBrowserWebSocket();
    try {
      const server = deliveryServer([message(1, { body: "opening" })]);
      let thread: ConversationThreadBag | null = null;
      let send: ReturnType<typeof useSendMessage> | null = null;
      const Probe = (): ReactElement => {
        send = useSendMessage(CONVERSATION_ID);
        return (
          <ConversationThread conversationId={CONVERSATION_ID} conversation={conversation()}>
            {(bag) => {
              thread = bag;
              return null;
            }}
          </ConversationThread>
        );
      };
      render(
        <TestHarness server={server} realtime={realtime}>
          <Probe />
        </TestHarness>
      );
      await waitFor(() => expect(env.sockets.length).toBe(1));
      const consumer = new ChatServer(env.last(), { stream: `chat:conv:${CONVERSATION_ID}` });
      act(() => consumer.accept());
      const bag = (): ConversationThreadBag => thread as unknown as ConversationThreadBag;
      await waitFor(() => expect(bag().socket.available).toBe(true));
      const attachments = [{ key: "image/a", type: "image" }];
      const left = bag().socket.send("over the wire", { attachments });
      // The consumer stored it; the socket died before the live frame.
      server.store(env.last().received("send")[0]?.payload as never);
      act(() => env.last().serverClose(1006));
      act(() =>
        (send as unknown as ReturnType<typeof useSendMessage>).mutate({
          body: "over the wire",
          attachments,
          clientMsgId: left.clientMsgId as string,
        })
      );
      await waitFor(() => expect(server.sends).toHaveLength(1));
      expect(server.rows).toHaveLength(2);
      expect(keys(server)).toEqual([left.clientMsgId]);
    } finally {
      env.restore();
    }
  });
});

it("a socket refusal of a file is a sentence, not a code", () => {
  expect(chatSocketRefusalKey("attachment_not_owned")).toBe(CHAT_I18N_KEYS.messageFileRefused);
});
