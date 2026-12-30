/** A host's own thread beside the inbox: whose the messages are is named by the inbox. */
import type { ReactElement } from "react";
import { act, render } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { createSessionManager } from "@stapel/core";
import { MessageComposer, useChatOutbox } from "../src/index.js";
import type { MessageComposerBag } from "../src/index.js";
import { ConversationListPanel } from "../src/default/index.js";
import { TestHarness } from "./harness.js";
import { BUYER, SELLER } from "./fixtures.js";
import { A, rooms } from "./rooms.js";

describe.each(["a lost session", "a guest's sign-in"])("a message that was not sent, after %s", (how) => {
  it.each([
    ["stays for the same person", BUYER, 1],
    ["is not drawn for another one", SELLER, 0],
  ])("%s", async (_name, next, lines) => {
    const guest = how !== "a lost session";
    const manager = createSessionManager({
      initialStatus: guest ? "anonymous" : "authenticated",
      doRefresh: () => Promise.resolve(null),
      refreshHandoffStorage: null,
    });
    const server = rooms();
    server.fail = 1;
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    let bag: MessageComposerBag | undefined;
    let outbox = 0;
    function OwnThread(): ReactElement {
      outbox = useChatOutbox(A).length;
      return (
        <MessageComposer conversationId={A} clearOnSubmit>
          {(given) => {
            bag = given;
            return null;
          }}
        </MessageComposer>
      );
    }
    const screen = (viewerId: string): ReactElement => (
      <TestHarness server={server.server} queryClient={client}>
        <ConversationListPanel viewerId={viewerId} />
        <OwnThread />
      </TestHarness>
    );
    const view = render(screen(BUYER));
    act(() => bag?.setValue("words"));
    await act(async () => bag?.send());
    await vi.waitFor(() => expect(outbox).toBe(1));
    if (!guest) await act(() => manager.sessionLost("expired"));
    act(() => manager.markAuthenticated());
    view.rerender(screen(next));
    await act(async () => Promise.resolve());
    expect(outbox).toBe(lines);
  });
});
