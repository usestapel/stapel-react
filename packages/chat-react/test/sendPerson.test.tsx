/**
 * A message is posted only while its person is known to be the one who sent
 * it. Without a session manager a panel says who is there, so a message that
 * waited goes when the chat is open again; with one, the session answers.
 *
 * The tests without a manager come first: a manager stays active in its file.
 */
import type { ReactElement } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MutationCache, QueryClient, onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getActiveSessionManager } from "@stapel/core";
import { MessageComposer, useSendMessage } from "../src/index.js";
import type { MessageComposerBag } from "../src/index.js";
import { ConversationListPanel } from "../src/default/index.js";
import { ChatPersonContext } from "../src/model/sendBook.js";
import { TestHarness } from "./harness.js";
import { BUYER, SELLER } from "./fixtures.js";
import { A, B, rooms } from "./rooms.js";
import {
  client, drop, failed, image, lines, mount, pause, press, send, session, show, store, witnessed, write,
} from "./uploadRig.js";

const unhandled: unknown[] = [];
const note = (error: unknown): void => void unhandled.push(error);
beforeEach(() => {
  unhandled.length = 0;
  process.on("unhandledRejection", note);
});
afterEach(() => void process.off("unhandledRejection", note));

const offline = (): void => act(() => onlineManager.setOnline(false));
const online = async (): Promise<void> => {
  act(() => onlineManager.setOnline(true));
  await pause();
};

/** How a message comes to wait with the chat closed. Answers what ends the wait. */
const WAITS: readonly (readonly [string, (w: ReturnType<typeof witnessed>, r: ReturnType<typeof rooms>) => Promise<() => Promise<void>>])[] = [
  ["an upload in flight", async (w) => {
    const s = store();
    mount(w.server, s.upload);
    await send(image(), "words");
    const upload = await s.next();
    await show({ id: null });
    return () => upload.done();
  }],
  ["a text sent offline", async (w) => {
    mount(w.server, store().upload);
    await screen.findByTestId("chat-message");
    offline();
    await write("words");
    await show({ id: null });
    return online;
  }],
  ["the pause before a repeat", async (w, r) => {
    r.fail = 1;
    mount(w.server, store().upload, { queryClient: client({ retry: 3, retryDelay: 900 }) });
    await write("words");
    await waitFor(() => expect(w.senders).toHaveLength(1));
    w.senders.length = 0;
    await show({ id: null });
    return () => pause(1100);
  }],
];

describe("without a session manager", () => {
  beforeEach(() => expect(getActiveSessionManager()).toBeNull());

  describe.each(WAITS)("%s", (_name, begin) => {
    it("the chat is closed: nothing is posted, whoever is there", async () => {
      const r = rooms();
      const w = witnessed(r);
      const end = await begin(w, r);
      w.who.now = SELLER;
      await end();
      await pause();
      expect(w.senders).toEqual([]);
    });

    it("the same person opens the chat again, in another conversation: it goes, once", async () => {
      const r = rooms();
      const w = witnessed(r);
      const end = await begin(w, r);
      await end();
      await show({ id: B });
      await waitFor(() => expect(w.senders).toEqual([BUYER]));
      expect(r.posts.at(-1)).toMatchObject({ room: "A", body: "words" });
      await show({ id: A });
      expect(lines()).toEqual([]);
    });

    it("another person opens it: dropped, before the wait ends and after", async () => {
      for (const early of [true, false]) {
        const r = rooms();
        const w = witnessed(r);
        const end = await begin(w, r);
        w.who.now = SELLER;
        if (!early) await end();
        await show({ id: A, viewerId: SELLER });
        if (early) await end();
        await pause();
        expect(w.senders).toEqual([]);
        expect(document.body.textContent).not.toContain("words");
        act(() => drop());
      }
    });
  });

  it("the viewer is unknown for a moment: it waits for the name", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image(), "mine");
    await show({ viewerId: null });
    await (await s.next()).done();
    expect(r.posts).toEqual([]);
    expect(lines()).toHaveLength(1);
    await show({ viewerId: BUYER });
    await waitFor(() => expect(r.posts).toHaveLength(1));
  });

  it("Cancel reaches one that waits for its person", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image(), "mine");
    await show({ viewerId: null });
    await (await s.next()).done();
    await press("chat-outbox-cancel");
    await show({ viewerId: BUYER });
    expect(r.posts).toEqual([]);
  });

  it("a host that names nobody: it goes while the chat stays open, and is not sent after it was closed", async () => {
    const r = rooms();
    const s = store();
    mount(r.server, s.upload, { first: { viewerId: null } });
    await send(image(), "one");
    await (await s.next()).done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
    await send(image("b.png"), "two");
    await show({ id: null });
    await (await s.next(2)).done();
    await show({ id: A });
    expect(r.posts).toHaveLength(1);
    expect(failed()).toHaveLength(1);
    // The press is somebody's own.
    await press("chat-outbox-retry");
    await waitFor(() => expect(r.posts).toHaveLength(2));
    expect(s.uploads).toHaveLength(2);
  });

  it("a host that names nobody at first, closes the chat, then names somebody: not posted as theirs", async () => {
    const r = rooms();
    const w = witnessed(r);
    const s = store();
    mount(w.server, s.upload, { first: { viewerId: null } });
    await send(image(), "one");
    await show({ id: null });
    w.who.now = SELLER;
    await show({ id: B, viewerId: SELLER });
    await (await s.next()).done();
    expect(w.senders).toEqual([]);
  });

  it("an empty viewer id is an unknown one, in the thread and in the inbox", async () => {
    const r = rooms();
    const s = store();
    const queryClient = mount(r.server, s.upload);
    await send(image(), "mine");
    const upload = await s.next();
    await show({ viewerId: "" });
    render(
      <TestHarness server={r.server} queryClient={queryClient}>
        <ConversationListPanel viewerId="" />
      </TestHarness>
    );
    await pause();
    expect(upload.signal.aborted).toBe(false);
    await show({ viewerId: BUYER });
    await upload.done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
  });
});

describe("with a session manager", () => {
  describe.each(WAITS)("%s", (_name, begin) => {
    it("it arrives with the chat closed", async () => {
      session();
      const r = rooms();
      const w = witnessed(r);
      const end = await begin(w, r);
      await end();
      await waitFor(() => expect(w.senders).toEqual([BUYER]));
    });

    it("a guest who signs in under another id: nothing is sent, nothing is drawn", async () => {
      const manager = session("anonymous");
      const r = rooms();
      const w = witnessed(r);
      const end = await begin(w, r);
      act(() => manager.markAuthenticated());
      w.who.now = SELLER;
      await end();
      await pause();
      expect(w.senders).toEqual([]);
      await show({ id: A, viewerId: SELLER });
      expect(w.senders).toEqual([]);
      expect(document.body.textContent).not.toContain("words");
    });

    describe.each(["lost", "guest signed in"] as const)("the session: %s", (how) => {
      const change = async (manager: ReturnType<typeof session>): Promise<void> => {
        if (how === "lost") await act(async () => manager.sessionLost("expired"));
        act(() => manager.markAuthenticated());
      };
      const begun = async () => {
        const manager = session(how === "lost" ? "authenticated" : "anonymous");
        const r = rooms();
        const w = witnessed(r);
        const end = await begin(w, r);
        return { manager, r, w, end };
      };

      it("the same person: it stands as not sent at once, and goes once when sent again", async () => {
        const { manager, r, w, end } = await begun();
        await show({ id: A });
        const before = r.posts.length;
        await change(manager);
        await pause();
        expect(failed()).toHaveLength(1);
        await end();
        await pause(400);
        expect(w.senders).toEqual([]);
        expect(failed()).toHaveLength(1);
        await press("chat-outbox-retry");
        await waitFor(() => expect(lines()).toEqual([]), { timeout: 3000 });
        await pause(400);
        expect(w.senders).toEqual([BUYER]);
        expect(r.posts).toHaveLength(before + 1);
      });

      it("another person, named late, the thread open: nothing is sent, nothing is drawn", async () => {
        const { manager, w, end } = await begun();
        await show({ id: A });
        await change(manager);
        w.who.now = SELLER;
        await end();
        await pause(400);
        expect(w.senders).toEqual([]);
        await show({ viewerId: SELLER });
        await pause();
        expect(w.senders).toEqual([]);
        expect(document.body.textContent).not.toContain("words");
      });

      it("another person, the thread closed: nothing is sent, nothing is drawn", async () => {
        const { manager, w, end } = await begun();
        await change(manager);
        w.who.now = SELLER;
        await end();
        await pause(400);
        await show({ id: A, viewerId: SELLER });
        expect(w.senders).toEqual([]);
        expect(document.body.textContent).not.toContain("words");
      });
    });
  });
});

describe("a guest who signs in and keeps the id", () => {
  it.each([["open", true], ["closed", false]])("the thread %s: it stands as not sent, and goes once", async (_name, open) => {
    const manager = session("anonymous");
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image(), "mine");
    const upload = await s.next();
    if (!open) await show({ id: null });
    act(() => manager.markAuthenticated());
    await pause();
    expect(upload.signal.aborted).toBe(true);
    if (!open) await show({ id: A });
    expect(r.posts).toEqual([]);
    expect(failed()).toHaveLength(1);
    await press("chat-outbox-retry");
    await (await s.next(2)).done();
    await waitFor(() => expect(r.posts).toHaveLength(1));
    await pause();
    expect(r.posts).toHaveLength(1);
    expect(lines()).toEqual([]);
  });

  it("another id, the thread open: nothing is sent, nothing is drawn", async () => {
    const manager = session("anonymous");
    const r = rooms();
    const w = witnessed(r);
    const s = store();
    mount(w.server, s.upload);
    await send(image(), "words");
    const upload = await s.next();
    act(() => manager.markAuthenticated());
    w.who.now = SELLER;
    await show({ viewerId: SELLER });
    await upload.done();
    await pause();
    expect(w.senders).toEqual([]);
    expect(document.body.textContent).not.toContain("words");
  });
});

describe("what ends a message by hand stays here", () => {
  const watched = (): { seen: unknown[]; queryClient: QueryClient } => {
    const seen: unknown[] = [];
    return {
      seen,
      queryClient: new QueryClient({
        mutationCache: new MutationCache({ onError: (error) => void seen.push(error) }),
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      }),
    };
  };

  it.each([
    ["Cancel", async () => press("chat-outbox-cancel")],
    ["a sign-out", async () => act(async () => getActiveSessionManager()?.logout())],
  ])("%s is no error of the host's", async (_name, end) => {
    session();
    const { seen, queryClient } = watched();
    const r = rooms();
    const s = store();
    mount(r.server, s.upload, { queryClient });
    await send(image(), "x");
    const upload = await s.next();
    await end();
    await upload.refuse();
    expect(seen).toEqual([]);
    expect(unhandled).toEqual([]);
  });

  it("a sign-out while the request is out is none either", async () => {
    const manager = session();
    const { seen, queryClient } = watched();
    const r = rooms();
    r.held.holdSends = true;
    mount(r.server, store().upload, { queryClient });
    await write("x");
    await pause();
    await act(async () => manager.logout());
    await act(async () => r.held.release.splice(0).forEach((go) => go()));
    await pause();
    expect(seen).toEqual([]);
  });

  it.each(["in flight", "offline", "bound to an earlier conversation"])(
    "mutateAsync of an ended message rejects for its caller only: %s",
    async (how) => {
      const manager = session();
      const { seen, queryClient } = watched();
      const r = rooms();
      r.held.holdSends = true;
      type Hook = ReturnType<typeof useSendMessage>;
      const hook: { now: Hook | null } = { now: null };
      const Host = ({ id }: { readonly id: string }): null => {
        hook.now = useSendMessage(id);
        return null;
      };
      const tree = (id: string): ReactElement => (
        <TestHarness server={r.server} queryClient={queryClient}>
          <Host id={id} />
        </TestHarness>
      );
      const view = render(tree(A));
      const first = hook.now as Hook;
      if (how === "offline") offline();
      if (how.startsWith("bound")) view.rerender(tree(B));
      const caught = vi.fn();
      const onError = vi.fn();
      await act(async () => {
        first.mutateAsync({ body: "x" }).catch(caught);
        first.mutate({ body: "y" }, { onError });
      });
      await pause();
      await act(async () => manager.logout());
      expect(caught).toHaveBeenCalledTimes(1);
      expect(caught.mock.calls[0]?.[0]).toMatchObject({ name: "AbortError" });
      await act(async () => r.held.release.splice(0).forEach((go) => go()));
      if (how === "offline") await online();
      await pause();
      expect(hook.now?.isPending).toBe(false);
      expect(caught).toHaveBeenCalledTimes(1);
      expect(onError).not.toHaveBeenCalled();
      expect(seen).toEqual([]);
      expect(unhandled).toEqual([]);
    }
  );

  it("a composer of the host's own is free again after a lost session, and its caller is told", async () => {
    const manager = session();
    const r = rooms();
    const hook: { now: ReturnType<typeof useSendMessage> | null } = { now: null };
    const Host = (): null => {
      hook.now = useSendMessage(A);
      return null;
    };
    render(
      <TestHarness server={r.server} queryClient={client()}>
        <ChatPersonContext.Provider value={BUYER}>
          <Host />
        </ChatPersonContext.Provider>
      </TestHarness>
    );
    offline();
    const caught = vi.fn();
    await act(async () => void hook.now?.mutateAsync({ body: "x" }).catch(caught));
    await act(async () => manager.sessionLost("expired"));
    await pause();
    expect(caught).toHaveBeenCalledTimes(1);
    expect(caught.mock.calls[0]?.[0]).toMatchObject({ code: "chat.message.failed" });
    expect(hook.now?.isPending).toBe(false);
    await online();
    expect(r.posts).toEqual([]);
  });

  it("the host's uploader gets an AbortError on Cancel", async () => {
    session();
    const reasons: unknown[] = [];
    const begun = vi.fn();
    mount(rooms().server, ({ signal }) =>
      new Promise((_done, refuse) => {
        begun();
        signal.addEventListener("abort", () => {
          reasons.push(signal.reason);
          refuse(signal.reason as Error);
        });
      })
    );
    await send(image(), "x");
    await waitFor(() => expect(begun).toHaveBeenCalled());
    await press("chat-outbox-cancel");
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatchObject({ name: "AbortError" });
  });

  it("an onSent that throws is no unhandled rejection", async () => {
    session();
    const r = rooms();
    const s = store();
    let bag: MessageComposerBag | null = null;
    const onSent = vi.fn(() => {
      throw new Error("the host's own");
    });
    render(
      <TestHarness server={r.server} queryClient={client()}>
        <MessageComposer conversationId={A} upload={s.upload} onSent={onSent}>
          {(given) => {
            bag = given;
            return null;
          }}
        </MessageComposer>
      </TestHarness>
    );
    await act(async () => void bag?.sendFiles?.([image()]));
    await (await s.next()).done();
    await pause();
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(unhandled).toEqual([]);
  });

  it("a composer of the host's own is free again after a sign-out offline", async () => {
    const manager = session();
    const r = rooms();
    let bag: MessageComposerBag | null = null;
    const now = (): MessageComposerBag => bag as MessageComposerBag;
    render(
      <TestHarness server={r.server} queryClient={client()}>
        <MessageComposer conversationId={A}>
          {(given) => {
            bag = given;
            return null;
          }}
        </MessageComposer>
      </TestHarness>
    );
    offline();
    act(() => now().setValue("first"));
    await act(async () => now().send());
    expect(now().isSending).toBe(true);
    await act(async () => manager.logout());
    await waitFor(() => expect(now().isSending).toBe(false));
    await online();
    act(() => now().setValue("second"));
    await act(async () => now().send());
    await waitFor(() => expect(r.posts.map((post) => post.body)).toEqual(["second"]));
  });

  it("an open preview closes when the person changes", async () => {
    session();
    const r = rooms();
    mount(r.server, store().upload);
    fireEvent.change((await screen.findAllByTestId("chat-attach-media-input"))[0] as HTMLElement, {
      target: { files: [image()] },
    });
    await screen.findByTestId("chat-preview-send");
    await show({ viewerId: null });
    expect(screen.queryByTestId("chat-preview-send")).not.toBeNull();
    await show({ viewerId: SELLER });
    await waitFor(() => expect(screen.queryByTestId("chat-preview-send")).toBeNull());
  });
});

describe("after Cancel and Discard", () => {
  const touch = (coarse: boolean): void => {
    const real = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) =>
      query === "(pointer: coarse)" ? ({ matches: coarse } as MediaQueryList) : real(query)
    );
  };
  it.each([
    ["a mouse: the field", false, "chat-composer-input"],
    ["a finger: the thread, no keyboard", true, "chat-messages"],
  ])("focus stays in the chat, %s", async (_name, coarse, testId) => {
    session();
    touch(coarse);
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image());
    await (await s.next()).refuse();
    await waitFor(() => expect(screen.queryByTestId("chat-preview-send")).toBeNull());
    screen.getByTestId("chat-outbox-discard").focus();
    await press("chat-outbox-discard");
    expect(document.activeElement).toBe(screen.getByTestId(testId));
  });

  it("a failure is said once, also after coming back", async () => {
    session();
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image());
    await (await s.next()).refuse();
    await pause(200);
    // The composer it was sent from says why; the thread does not repeat it.
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByTestId("chat-outbox-announcement").textContent).toBe("");
    await show({ id: B });
    await show({ id: A });
    await pause(200);
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    expect(screen.getByTestId("chat-outbox-announcement").textContent).toBe("Not sent");
    expect(screen.getByTestId("chat-outbox-announcement").getAttribute("role")).toBe("status");
  });

  it("discarding one of two does not say the other again", async () => {
    session();
    const r = rooms();
    const s = store();
    mount(r.server, s.upload);
    await send(image(), "one");
    await send(image("b.png"), "two");
    await (await s.next(1)).refuse();
    await (await s.next(2)).refuse();
    await show({ id: B });
    await show({ id: A });
    await pause(200);
    const region = screen.getByTestId("chat-outbox-announcement");
    expect(region.textContent).toBe("Not sent");
    const said: (string | null)[] = [];
    const watch = new MutationObserver(() => said.push(region.textContent));
    watch.observe(region, { childList: true, characterData: true, subtree: true });
    fireEvent.click(screen.getAllByTestId("chat-outbox-discard")[1] as HTMLElement);
    await pause(200);
    expect(failed()).toHaveLength(1);
    expect(said).toEqual([]);
    // One that fails later is said.
    await send(image("c.png"), "three");
    await (await s.next(3)).refuse();
    await show({ id: B });
    await show({ id: A });
    await pause(200);
    expect(screen.getByTestId("chat-outbox-announcement").textContent).toBe("Not sent");
    watch.disconnect();
  });
});
