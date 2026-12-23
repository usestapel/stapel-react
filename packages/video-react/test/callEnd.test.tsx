/**
 * How a call ends, and how this browser gets back into one, when the frames
 * that would have said so never arrived.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import type { ReactElement } from "react";
import { CallsProvider, useCalls } from "../src/index.js";
import type { CallFrameLike, CallsApi } from "../src/index.js";
import { CallRoute } from "../src/default/CallRoute.js";
import { IncomingCallOverlay } from "../src/default/IncomingCallOverlay.js";
import { TestProviders, mockServer } from "./harness.js";
import type { Handler, HandlerResult, MockServer } from "./harness.js";

const ALICE = "u-alice";
const BOB = "u-bob";
const TAB = "tab-bob-1";
/** `DisconnectReason.ROOM_DELETED` in livekit-client. */
const ROOM_DELETED = 5;

function call(overrides: Record<string, unknown> = {}): unknown {
  return {
    id: "call-1",
    thread_key: "conv-1",
    caller_id: ALICE,
    callee_id: BOB,
    room_name: "call-call-1",
    media: "video",
    state: "ringing",
    end_reason: "",
    started_at: new Date(Date.now() - 1000).toISOString(),
    answered_at: null,
    ended_at: null,
    duration_seconds: 0,
    expires_at: new Date(Date.now() + 44_000).toISOString(),
    ...overrides,
  };
}

const accepted = (): unknown =>
  call({ state: "accepted", answered_at: new Date().toISOString() });

const GRANT: HandlerResult = { body: { token: "tok-2", url: "wss://sfu.test" } };

function refusal(code: string): HandlerResult {
  return {
    status: 409,
    body: { localizable_error: code, error: code, params: {} },
  };
}

class FakeRoom {
  static rooms: FakeRoom[] = [];
  private readonly handlers = new Map<string, ((...a: unknown[]) => void)[]>();
  connect = vi.fn().mockResolvedValue(undefined);
  disconnect = vi.fn();
  localParticipant = {
    setMicrophoneEnabled: vi.fn().mockResolvedValue(undefined),
    setCameraEnabled: vi.fn().mockResolvedValue(undefined),
  };
  constructor() {
    FakeRoom.rooms.push(this);
  }
  on(event: string, handler: (...a: unknown[]) => void): void {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
  }
  off(event: string, handler: (...a: unknown[]) => void): void {
    this.handlers.set(
      event,
      (this.handlers.get(event) ?? []).filter((h) => h !== handler)
    );
  }
  emit(event: string, ...args: unknown[]): void {
    for (const h of this.handlers.get(event) ?? []) h(...args);
  }
}

interface Mounted {
  readonly server: MockServer;
  readonly api: () => CallsApi;
  readonly frame: (f: CallFrameLike) => void;
  readonly count: (needle: string) => number;
}

function mount(
  routes: Record<string, Handler | HandlerResult>,
  options: {
    session?: string | null;
    userId?: string;
    strict?: boolean;
    rejoinOnMount?: boolean;
    connection?: "lost";
  } = {}
): Mounted {
  FakeRoom.rooms = [];
  const server = mockServer(routes);
  let api: CallsApi | undefined;
  let deliver: ((f: CallFrameLike) => void) | undefined;
  function Probe(): ReactElement {
    const calls = useCalls();
    api = calls;
    return (
      <div>
        <span data-testid="state">{calls.call?.state ?? "none"}</span>
        <span data-testid="incoming">{String(calls.incoming)}</span>
        <span data-testid="elsewhere">{String(calls.heldElsewhere)}</span>
      </div>
    );
  }
  const session = options.session === undefined ? TAB : options.session;
  const tree = (
    <TestProviders
      server={server}
      {...(session !== null ? { clientSessionId: session } : {})}
    >
      <CallsProvider
        userId={options.userId ?? BOB}
        notifyWhenHidden={false}
        {...(options.rejoinOnMount !== undefined
          ? { rejoinOnMount: options.rejoinOnMount }
          : {})}
        subscribe={({ onFrame }) => {
          deliver = onFrame;
          return () => undefined;
        }}
      >
        <Probe />
        <IncomingCallOverlay />
        <CallRoute
          loadPeer={async () => ({ Room: FakeRoom })}
          {...(options.connection !== undefined
            ? { connection: options.connection }
            : {})}
        />
      </CallsProvider>
    </TestProviders>
  );
  render(options.strict === true ? <StrictMode>{tree}</StrictMode> : tree);
  return {
    server,
    api: () => api as CallsApi,
    frame: (f) => deliver?.(f),
    count: (needle) => server.calls.filter((c) => c.url.includes(needle)).length,
  };
}

const inCall = (): Promise<void> =>
  waitFor(() => expect(screen.getByTestId("video-stage-connected")).toBeTruthy());

const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

describe("a missed `call.ended`", () => {
  it("ends the call when the media room is deleted", async () => {
    let over = false;
    const m = mount({
      "GET /calls/active": () => ({ body: { call: over ? null : accepted() } }),
      "POST /token": GRANT,
    });
    await inCall();
    over = true;
    await act(async () => {
      FakeRoom.rooms[0]?.emit("disconnected", ROOM_DELETED);
    });
    await waitFor(() => expect(screen.queryByTestId("video-call-route")).toBeNull());
    expect(screen.getByTestId("state").textContent).toBe("none");
    expect(FakeRoom.rooms).toHaveLength(1);
    expect(m.count("/token")).toBe(1);
  });

  it("stays ended when a read still answers the old row", async () => {
    const m = mount({
      "GET /calls/active": () => ({ body: { call: accepted() } }),
      "POST /token": GRANT,
    });
    await inCall();
    await act(async () => {
      FakeRoom.rooms[0]?.emit("disconnected", ROOM_DELETED);
    });
    await settle();
    expect(screen.queryByTestId("video-call-route")).toBeNull();
    expect(screen.getByTestId("state").textContent).toBe("none");
    expect(m.count("/token")).toBe(1);
  });

  it("ignores any other disconnect reason", async () => {
    mount({
      "GET /calls/active": { body: { call: accepted() } },
      "POST /token": GRANT,
    });
    await inCall();
    await act(async () => {
      FakeRoom.rooms[0]?.emit("disconnected", 1);
    });
    await settle();
    expect(screen.getByTestId("video-call-route")).toBeTruthy();
  });

  it("ends the call when Reconnect is answered 409 video_call_state", async () => {
    let over = false;
    const m = mount(
      {
        "GET /calls/active": () => ({ body: { call: accepted() } }),
        "POST /token": () =>
          over ? refusal("error.409.video_call_state") : GRANT,
      },
      { connection: "lost" }
    );
    await inCall();
    over = true;
    await act(async () => {
      fireEvent.click(screen.getByTestId("video-call-reconnect"));
    });
    await waitFor(() => expect(screen.queryByTestId("video-call-route")).toBeNull());
    expect(screen.getByTestId("state").textContent).toBe("none");
    expect(m.count("/token")).toBe(2);
  });
});

describe("a page reload during a call", () => {
  it("rejoins the call this tab's session holds, without a click", async () => {
    const m = mount({
      "GET /calls/active": { body: { call: accepted() } },
      "POST /token": GRANT,
    });
    await inCall();
    const token = m.server.calls.find((c) => c.url.includes("/token"));
    expect(JSON.parse(token?.body ?? "{}")).toEqual({ client_session_id: TAB });
  });

  it("joins once and reads once under StrictMode", async () => {
    const m = mount(
      {
        "GET /calls/active": { body: { call: accepted() } },
        "POST /token": GRANT,
      },
      { strict: true }
    );
    await inCall();
    await settle();
    expect(m.count("/token")).toBe(1);
    expect(m.count("/calls/active")).toBe(1);
    expect(FakeRoom.rooms.filter((r) => r.connect.mock.calls.length > 0)).toHaveLength(1);
  });

  it("takes the caller's grant back while still ringing", async () => {
    const m = mount(
      { "GET /calls/active": { body: { call: call() } }, "POST /token": GRANT },
      { userId: ALICE }
    );
    await waitFor(() => expect(m.api().grant?.token).toBe("tok-2"));
  });

  it("asks no token for a ring this person has not answered", async () => {
    const m = mount({
      "GET /calls/active": { body: { call: call() } },
      "POST /token": GRANT,
    });
    await waitFor(() => expect(screen.getByTestId("incoming").textContent).toBe("true"));
    await settle();
    expect(m.count("/token")).toBe(0);
  });

  it("leaves a call held by another session alone", async () => {
    const m = mount({
      "GET /calls/active": { body: { call: accepted() } },
      "POST /token": refusal("error.409.video_call_other_session"),
    });
    await waitFor(() => expect(screen.getByTestId("elsewhere").textContent).toBe("true"));
    await settle();
    expect(m.count("/token")).toBe(1);
    expect(screen.queryByTestId("video-call-route")).toBeNull();
    expect(FakeRoom.rooms).toHaveLength(0);
  });

  it("does not rejoin without a session id", async () => {
    const m = mount(
      { "GET /calls/active": { body: { call: accepted() } }, "POST /token": GRANT },
      { session: null }
    );
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("accepted"));
    await settle();
    expect(m.count("/token")).toBe(0);
  });

  it("does not rejoin when the host turns it off", async () => {
    const m = mount(
      { "GET /calls/active": { body: { call: accepted() } }, "POST /token": GRANT },
      { rejoinOnMount: false }
    );
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("accepted"));
    await settle();
    expect(m.count("/token")).toBe(0);
  });
});

describe("409 video_call_busy", () => {
  it("re-reads and shows the call that is ringing this person", async () => {
    let ringing = false;
    const m = mount({
      "GET /calls/active": () => ({ body: { call: ringing ? call() : null } }),
      "POST /calls": () => {
        ringing = true;
        return refusal("error.409.video_call_busy");
      },
    });
    await waitFor(() => expect(m.count("/calls/active")).toBe(1));
    await settle();
    await act(async () => {
      await expect(m.api().place({ calleeId: ALICE })).rejects.toBeTruthy();
    });
    await waitFor(() => expect(screen.getByTestId("video-ring-accept")).toBeTruthy());
  });

  it("rejoins an ongoing call of this session that it reports", async () => {
    let live = false;
    const m = mount({
      "GET /calls/active": () => ({ body: { call: live ? accepted() : null } }),
      "POST /token": GRANT,
      "POST /calls": () => {
        live = true;
        return refusal("error.409.video_call_busy");
      },
    });
    await waitFor(() => expect(m.count("/calls/active")).toBe(1));
    await settle();
    await act(async () => {
      await expect(m.api().place({ calleeId: ALICE })).rejects.toBeTruthy();
    });
    await inCall();
  });
});

describe("`answered_by_session`", () => {
  async function ringThenAccept(by: string | null): Promise<Mounted> {
    let answered = false;
    const m = mount({
      "GET /calls/active": () => ({
        body: { call: answered ? accepted() : call() },
      }),
      "POST /token": GRANT,
    });
    await waitFor(() => expect(screen.getByTestId("incoming").textContent).toBe("true"));
    answered = true;
    await act(async () => {
      m.frame({
        type: "call.accepted",
        payload: { call_id: "call-1", answered_by_session: by },
      });
    });
    return m;
  }

  it.each(["tab-bob-2", null])(
    "stops ringing and reports another device (%s)",
    async (by) => {
      const m = await ringThenAccept(by);
      await waitFor(() =>
        expect(screen.getByTestId("elsewhere").textContent).toBe("true")
      );
      expect(screen.getByTestId("incoming").textContent).toBe("false");
      expect(screen.queryByTestId("video-call-route")).toBeNull();
      expect(m.count("/token")).toBe(0);
    }
  );

  it("takes the answering session into the call", async () => {
    const m = await ringThenAccept(TAB);
    await inCall();
    expect(screen.getByTestId("elsewhere").textContent).toBe("false");
    expect(m.count("/token")).toBe(1);
  });

  it("asks no second token while this tab's own accept is in flight", async () => {
    let answered = false;
    const server = {
      "GET /calls/active": () => ({
        body: { call: answered ? accepted() : call() },
      }),
      "POST /token": GRANT,
      "POST /accept": {
        body: { call: accepted(), token: "tok", url: "wss://sfu.test" },
      },
    };
    const m = mount(server);
    await waitFor(() => expect(screen.getByTestId("video-ring-accept")).toBeTruthy());
    answered = true;
    await act(async () => {
      fireEvent.click(screen.getByTestId("video-ring-accept"));
      m.frame({
        type: "call.accepted",
        payload: { call_id: "call-1", answered_by_session: TAB },
      });
    });
    await inCall();
    await settle();
    expect(m.count("/token")).toBe(0);
    expect(screen.getByTestId("elsewhere").textContent).toBe("false");
  });
});
