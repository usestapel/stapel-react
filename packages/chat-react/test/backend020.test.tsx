/**
 * stapel-chat 0.20.0 (workspace boundary, disabled kinds) beside 0.18 answers:
 * the pair declares `>=0.18 <0.21`, so both wire shapes are driven here.
 */
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CHAT_I18N_KEYS,
  CHAT_KICK_REASONS,
  CHAT_WS_ERRORS,
  ConversationThread,
  chatConversationStream,
  chatErrorBundleEn,
  chatSocketRefusalKey,
  conversationWriteNoticeKey,
  useChatCapabilities,
  useConversation,
  useHideMessage,
} from "../src/index.js";
import type { ChatRealtimeOptions } from "../src/index.js";
import { CONFIRM_OK_TESTID } from "@stapel/tokens-antd/skin";
import { ConversationThreadPanel } from "../src/default/index.js";
import { chatI18nBundleRu } from "../src/i18n/ru.js";
import { chatI18nBundleEs } from "../src/i18n/es.js";
import { ChatServer, TestHarness, installBrowserWebSocket, mockServer } from "./harness.js";
import type { BrowserWebSocketEnvironment, MockServer } from "./harness.js";
import {
  BUYER,
  CONVERSATION_ID,
  conversation,
  errorEnvelope,
  message,
  messagePage,
} from "./fixtures.js";

const CONVERSATION_PATH = `/conversations/${CONVERSATION_ID}`;

/** `GET capabilities` exactly as stapel-chat 0.18 answers it. */
const CAPABILITIES_018 = {
  attachment_types: [],
  activity_states: [],
  chat_kinds: ["direct", "group"],
  attachments: true,
  location_attachments: false,
  attachment_metadata: "cdn",
  max_attachments: 10,
  max_preview_b64_bytes: 4096,
  max_body_length: 4000,
  edit_window_s: 0,
  subject_types: [],
  moderation_target_type: "",
};

/** The same body from 0.20. */
const CAPABILITIES_020 = {
  ...CAPABILITIES_018,
  max_group_participants: 50,
  blocks_enforced: true,
  direct_message_push: false,
  viewing_lease_s: 10,
  workspace_boundary: true,
  disabled_kinds_readable: false,
};

describe("capabilities from both ends of the range", () => {
  const read = async (body: unknown) => {
    const server = mockServer({ "GET /capabilities": { body } });
    const { result } = renderHook(() => useChatCapabilities(), {
      wrapper: ({ children }: { children: ReactNode }): ReactElement => (
        <TestHarness server={server}>{children}</TestHarness>
      ),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    return result.current.data;
  };

  it("0.20 carries the two boundary switches", async () => {
    const data = await read(CAPABILITIES_020);
    expect(data?.workspace_boundary).toBe(true);
    expect(data?.disabled_kinds_readable).toBe(false);
  });

  it("0.18 omits them and they read as absent", async () => {
    const data = await read(CAPABILITIES_018);
    expect(data?.workspace_boundary).toBeUndefined();
    expect(data?.disabled_kinds_readable).toBeUndefined();
    expect(data?.max_body_length).toBe(4000);
  });
});

describe("the new codes have words", () => {
  it("in en, ru and es", () => {
    for (const code of [
      "error.403.chat_workspace_boundary",
      "error.403.chat_kind_disabled",
      "error.503.chat_workspaces_unavailable",
      "error.400.chat_too_many_participants",
    ] as const) {
      expect(chatErrorBundleEn[code]).toBeTruthy();
      expect(chatI18nBundleRu[code]).toBeTruthy();
      expect(chatI18nBundleEs[code]).toBeTruthy();
    }
  });

  it("socket refusals map to a sentence", () => {
    expect(chatSocketRefusalKey(CHAT_WS_ERRORS.workspaceBoundary)).toBe(
      "error.403.chat_workspace_boundary"
    );
    expect(chatSocketRefusalKey(CHAT_WS_ERRORS.kindDisabled)).toBe("error.403.chat_kind_disabled");
    expect(chatSocketRefusalKey(CHAT_WS_ERRORS.sendRefused)).toBe("error.403.chat_send_refused");
    expect(chatSocketRefusalKey(CHAT_WS_ERRORS.unavailable)).toBe(
      "error.503.chat_workspaces_unavailable"
    );
    expect(chatSocketRefusalKey(CHAT_WS_ERRORS.empty)).toBeUndefined();
    expect(chatSocketRefusalKey("constructor")).toBeUndefined();
  });

  it("a 0.18 conversation without can_post stays writable", () => {
    expect(conversationWriteNoticeKey({})).toBeNull();
  });
});

/** A thread whose `can_post` turns false once a write has been refused. */
function refusingThread(
  code: string,
  options: { readonly canPostAfter: boolean; readonly method?: "POST" | "PATCH" | "DELETE" }
): MockServer {
  let refused = false;
  const method = options.method ?? "POST";
  const own = message(1, { id: "m-own", sender_id: BUYER, body: "mine" });
  const refusal = () => {
    refused = true;
    return { status: 403, body: errorEnvelope(code) };
  };
  return mockServer({
    [`${method} ${CONVERSATION_PATH}/messages`]: refusal,
    "GET /messages": { body: { ...messagePage([]), items: [own], count: 1 } },
    "POST /read": { body: {} },
    "GET /conversations/": () => ({
      body: conversation({ can_post: refused ? options.canPostAfter : true }),
    }),
  });
}

function mountPanel(server: MockServer): void {
  render(
    <TestHarness server={server} realtime={{ socketUrl: null }}>
      <ConversationThreadPanel conversationId={CONVERSATION_ID} viewerId={BUYER} />
    </TestHarness>
  );
}

const conversationReads = (server: MockServer): number =>
  server.calls.filter((c) => c.method === "GET" && c.url.endsWith(CONVERSATION_PATH)).length;

async function type(text: string): Promise<void> {
  const input = await screen.findByTestId("chat-composer-input");
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
}

async function openAction(name: "edit" | "delete"): Promise<void> {
  const row = await screen.findByTestId("chat-message");
  fireEvent.pointerDown(row, { pointerType: "touch", clientX: 10, clientY: 10 });
  fireEvent.click(await screen.findByTestId(`chat-message-action-${name}`));
}

describe("a refused write in the default thread", () => {
  it("a disabled kind: the server says can_post false, the composer goes, the line says why", async () => {
    const server = refusingThread("error.403.chat_kind_disabled", { canPostAfter: false });
    mountPanel(server);
    await type("hello");
    await screen.findByTestId("chat-composer-closed");
    expect(screen.queryByTestId("chat-composer-input")).toBeNull();
    expect(screen.getByTestId("chat-outbox-error").textContent).toContain(
      "Conversations of this kind are read-only here"
    );
  });

  it("a boundary refusal the server still calls writable: the composer stays with the refusal", async () => {
    const server = refusingThread("error.403.chat_workspace_boundary", { canPostAfter: true });
    mountPanel(server);
    await type("hello");
    await screen.findByText("You can only write to people you share a workspace with");
    await waitFor(() => expect(conversationReads(server)).toBe(2));
    expect(screen.getByTestId("chat-composer-input")).toBeTruthy();
    expect(screen.queryByTestId("chat-composer-closed")).toBeNull();
    expect(screen.queryByTestId("chat-outbox-error")).toBeNull();
  });

  it("a refusal every older backend knows does not re-read the conversation", async () => {
    const server = refusingThread("error.403.chat_send_refused", { canPostAfter: true });
    mountPanel(server);
    await type("hello");
    await screen.findByText("This message could not be sent");
    expect(conversationReads(server)).toBe(1);
  });

  it("a refused edit is shown", async () => {
    const server = refusingThread("error.403.chat_workspace_boundary", {
      canPostAfter: true,
      method: "PATCH",
    });
    mountPanel(server);
    await openAction("edit");
    const input = (await screen.findByTestId("chat-composer-input")) as HTMLTextAreaElement;
    await waitFor(() => expect(input.value).toBe("mine"));
    fireEvent.change(input, { target: { value: "mine, edited" } });
    fireEvent.click(screen.getByTestId("chat-composer-send"));
    await screen.findByText("You can only write to people you share a workspace with");
  });

  it("a refused delete is shown", async () => {
    const server = refusingThread("error.403.chat_kind_disabled", {
      canPostAfter: false,
      method: "DELETE",
    });
    mountPanel(server);
    await openAction("delete");
    fireEvent.click(await screen.findByTestId(CONFIRM_OK_TESTID));
    const alert = await screen.findByTestId("chat-delete-error");
    expect(alert.textContent).toContain("Conversations of this kind are read-only here");
    await screen.findByTestId("chat-composer-closed");
  });

  it("a moderator's refused hide re-reads the conversation too", async () => {
    const server = mockServer({
      "POST /messages/m-2/hide": {
        status: 403,
        body: errorEnvelope("error.403.chat_workspace_boundary"),
      },
      "GET /conversations/": { body: conversation() },
    });
    function Driver(): null {
      const room = useConversation(CONVERSATION_ID).data;
      const hide = useHideMessage();
      const ready = room !== undefined;
      const { mutate } = hide;
      useEffect(() => {
        if (ready) mutate({ conversationId: CONVERSATION_ID, messageId: "m-2" });
      }, [ready, mutate]);
      return null;
    }
    render(
      <TestHarness server={server} realtime={{ socketUrl: null }}>
        <Driver />
      </TestHarness>
    );
    await waitFor(() => expect(conversationReads(server)).toBe(2));
  });
});

describe("kick workspace_boundary", () => {
  let env: BrowserWebSocketEnvironment;
  beforeEach(() => {
    env = installBrowserWebSocket();
  });
  afterEach(() => {
    env.restore();
  });

  it("is named, and the conversation is read again", async () => {
    const server = mockServer({
      "GET /messages": { body: messagePage([2, 1]) },
      "GET /conversations/": { body: conversation({ kind: "group" }) },
    });
    const realtime: ChatRealtimeOptions = {
      socketUrl: "wss://chat.test",
      schedule: () => () => undefined,
      random: () => 0.5,
    };
    function Room(): null {
      useConversation(CONVERSATION_ID);
      return null;
    }
    render(
      <TestHarness server={server} realtime={realtime}>
        <Room />
        <ConversationThread conversationId={CONVERSATION_ID} refreshIntervalMs={0} autoMarkRead={false}>
          {({ degraded }) => <span data-testid="degraded-key">{degraded?.messageKey ?? ""}</span>}
        </ConversationThread>
      </TestHarness>
    );
    await waitFor(() => expect(env.sockets.length).toBeGreaterThan(0));
    const consumer = new ChatServer(env.last(), {
      stream: chatConversationStream(CONVERSATION_ID).key,
    });
    act(() => {
      consumer.accept();
    });
    await waitFor(() => expect(conversationReads(server)).toBe(1));
    act(() => {
      consumer.revoke(CHAT_KICK_REASONS.workspaceBoundary);
    });
    await waitFor(() =>
      expect(screen.getByTestId("degraded-key").textContent).toBe(
        CHAT_I18N_KEYS.transportWorkspaceBoundary
      )
    );
    await waitFor(() => expect(conversationReads(server)).toBe(2));
    expect(chatI18nBundleRu[CHAT_I18N_KEYS.transportWorkspaceBoundary]).toBeTruthy();
    expect(chatI18nBundleEs[CHAT_I18N_KEYS.transportWorkspaceBoundary]).toBeTruthy();
  });
});
