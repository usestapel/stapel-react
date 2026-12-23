/**
 * What a refusal drops and what a passing fault keeps: a 401 behind a real
 * session manager, scopes, the persisted cache, reads in flight, gates, the
 * poll's edges. The wire is stubbed; runtime, query client and session are real.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { focusManager, onlineManager } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import {
  REFRESH_UNAVAILABLE,
  createSessionManager,
  createStapelQueryClient,
  registerAuthSeam,
} from "@stapel/core";
import { BoardsPane, KanbanBoard, TaskSheet } from "../src/default/index.js";
import { useCardsPoll } from "../src/default/useCardsPoll.js";
import { tasksQueryKeys, useBoard } from "../src/index.js";
import type { CreateTasksRuntimeOptions } from "../src/index.js";
import {
  BOARD_ID,
  Harness,
  TASK_ID,
  setViewport,
  testQueryClient,
} from "./helpers.js";

afterEach(() => {
  registerAuthSeam(null);
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
});

const columns = ["todo", "done"].map((key, order) => ({
  id: key,
  board_id: BOARD_ID,
  key,
  name: key,
  name_key: "",
  order,
  category: "backlog",
  wip_limit: null,
}));
const board = { id: BOARD_ID, name: "Launch", columns };
const task = {
  id: TASK_ID,
  board_id: BOARD_ID,
  column: "todo",
  category: "backlog",
  position: "1",
  title: "Card one",
  description: "SECRET",
  assignee_ids: [],
  blocked_by_ids: [],
  features: {},
  checklist: [],
};
const cardsAnswer = {
  board_id: BOARD_ID,
  columns,
  cards: { todo: [task], done: [] },
  count: 1,
  truncated: false,
};
const comment = {
  id: "k1",
  task_id: TASK_ID,
  author_id: "u",
  body: "SECRETCOMMENT",
  created_at: "2026-01-01T00:00:00Z",
};

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const refusal = (status: number): Response =>
  json(status, {
    localizable_error: `error.${String(status)}.x`,
    error: "x",
    params: {},
  });

type Kind = "cards" | "board" | "other";
type Override = (
  kind: Kind,
  url: string,
  init: RequestInit | undefined
) => Promise<Response | undefined> | Response | undefined;

function wire(override: Override = () => undefined) {
  const log: string[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const kind: Kind = url.includes(`${BOARD_ID}/cards`)
      ? "cards"
      : url.endsWith(`boards/${BOARD_ID}`)
        ? "board"
        : "other";
    log.push(kind);
    const own = await override(kind, url, init);
    if (own !== undefined) return own;
    if (url.includes("presets")) {
      return json(200, {
        presets: [],
        categories: [],
        checklist_states: [],
        priority_scale: [],
      });
    }
    if (kind === "cards") return json(200, cardsAnswer);
    if (kind === "board") return json(200, board);
    if (url.includes("boards")) return json(200, [board]);
    if (url.includes("comments")) return json(200, [comment]);
    if (url.includes("checklist")) return json(200, []);
    return json(200, task);
  }) as typeof globalThis.fetch;
  const reads = (): number => log.filter((kind) => kind === "cards").length;
  return { fetch, log, reads };
}

const byTestId = (id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
async function present(id: string): Promise<HTMLElement> {
  await waitFor(() => {
    expect(byTestId(id)).not.toBeNull();
  });
  return byTestId(id) as HTMLElement;
}
const sleep = (ms: number): Promise<void> =>
  act(() => new Promise<void>((done) => setTimeout(done, ms)));
const value = (id: string): string | undefined =>
  (byTestId(id) as HTMLTextAreaElement | null)?.value;

function wrap(
  fetch: typeof globalThis.fetch,
  client: QueryClient,
  runtime?: Partial<CreateTasksRuntimeOptions>
) {
  return ({ children }: { children: ReactNode }) => (
    <Harness
      fetch={fetch}
      queryClient={client}
      {...(runtime !== undefined ? { runtime } : {})}
    >
      {children}
    </Harness>
  );
}

/** The headless board with the skin's poll, as `<KanbanBoard>` wires them. */
function usePolled(intervalMs: number) {
  const bag = useBoard(BOARD_ID);
  useCardsPoll(BOARD_ID, bag, { intervalMs });
  return bag;
}

const scopeOf = (init: RequestInit | undefined): string | null =>
  new Headers(init?.headers).get("x-workspace-id");

describe("a 401 is not a refusal", () => {
  it.each([
    ["polling", { cardsRefetch: { intervalMs: 20 } }],
    ["no new props", {}],
  ])(
    "behind an unanswered refresh keeps board, sheet and draft (%s)",
    async (_name, props) => {
      setViewport(1280);
      let expired = false;
      let refreshes = 0;
      const { fetch, reads } = wire((kind) =>
        expired && kind !== "other" ? refusal(401) : undefined
      );
      const session = createSessionManager({
        doRefresh: () => {
          refreshes += 1;
          expired = false;
          return Promise.resolve(REFRESH_UNAVAILABLE);
        },
      });
      session.markAuthenticated();
      registerAuthSeam({
        getToken: () => "t",
        onAuthRefresh: async () => ((await session.refresh()) ? "t2" : null),
      });
      const client = testQueryClient();
      render(
        <Harness fetch={fetch} queryClient={client}>
          <KanbanBoard boardId={BOARD_ID} openTaskId={TASK_ID} {...props} />
        </Harness>
      );
      await present("tasks-column-todo");
      fireEvent.change(await present("tasks-comment-input"), {
        target: { value: "a long draft" },
      });
      expired = true;
      if (!("cardsRefetch" in props)) {
        await act(() =>
          client.invalidateQueries({
            queryKey: tasksQueryKeys.cardsPrefix(BOARD_ID),
          })
        );
      }
      await waitFor(() => {
        expect(refreshes).toBe(1);
      });
      await sleep(80);
      expect(session.getStatus()).toBe("authenticated");
      expect(byTestId("tasks-column-todo")).not.toBeNull();
      expect(value("tasks-comment-input")).toBe("a long draft");
      if ("cardsRefetch" in props) {
        const before = reads();
        await waitFor(() => {
          expect(reads()).toBeGreaterThan(before);
        });
        await waitFor(() => {
          expect(byTestId("tasks-board-stale")).toBeNull();
        });
      } else {
        expect(byTestId("tasks-board-stale")).not.toBeNull();
      }
    }
  );
});

describe("a refusal stays in its scope", () => {
  const refuseB: Override = (kind, _url, init) =>
    scopeOf(init) === "B" && kind !== "other" ? refusal(404) : undefined;

  it("leaves another scope's cache", async () => {
    setViewport(1280);
    const { fetch } = wire(refuseB);
    const client = testQueryClient();
    const ui = (scope: string) => (
      <Harness fetch={fetch} queryClient={client} runtime={{ scopeKey: scope }}>
        <KanbanBoard boardId={BOARD_ID} />
      </Harness>
    );
    const view = render(ui("A"));
    await present("tasks-column-todo");
    view.rerender(ui("B"));
    await waitFor(() => {
      expect(byTestId("tasks-column-todo")).toBeNull();
    });
    await sleep(50);
    expect(client.getQueryData(tasksQueryKeys.board(BOARD_ID, "A"))).toBeDefined();
    expect(
      client.getQueryData(tasksQueryKeys.cards(BOARD_ID, {}, "A"))
    ).toBeDefined();
  });

  it("does not fail another scope's mounted board", async () => {
    const { fetch } = wire(refuseB);
    const client = testQueryClient();
    const a = renderHook(() => useBoard(BOARD_ID), {
      wrapper: wrap(fetch, client, { scopeKey: "A" }),
    });
    await waitFor(() => {
      expect(a.result.current.cards.status).toBe("ready");
    });
    renderHook(() => useBoard(BOARD_ID), {
      wrapper: wrap(fetch, client, { scopeKey: "B" }),
    });
    await sleep(80);
    expect(a.result.current.cards.status).toBe("ready");
  });
});

describe("what a refusal drops", () => {
  it("empties the persisted record of the board and its cards", async () => {
    setViewport(1280);
    let refused = false;
    const { fetch } = wire((kind) =>
      refused && kind !== "other" ? refusal(403) : undefined
    );
    const held = new Map<string, unknown>();
    const runtime = createStapelQueryClient({
      throttleMs: 5,
      storage: {
        get: (key) => Promise.resolve(held.get(key)),
        set: (key, stored) => {
          held.set(key, JSON.parse(JSON.stringify(stored)));
          return Promise.resolve();
        },
        del: (key) => {
          held.delete(key);
          return Promise.resolve();
        },
        keys: () => Promise.resolve([...held.keys()]),
      },
    });
    await runtime.setPersistUser("u");
    render(
      <Harness fetch={fetch} queryClient={runtime.queryClient}>
        <KanbanBoard
          boardId={BOARD_ID}
          openTaskId={TASK_ID}
          cardsRefetch={{ intervalMs: 30 }}
        />
      </Harness>
    );
    const record = (): string => JSON.stringify([...held.values()]);
    await present("tasks-task-title");
    await waitFor(() => {
      expect(record()).toContain("SECRETCOMMENT");
    });
    refused = true;
    await waitFor(() => {
      expect(byTestId("tasks-column-todo")).toBeNull();
    });
    await sleep(100);
    await runtime.flushPersist();
    for (const secret of ["SECRET", "Card one", "Launch"]) {
      expect(record()).not.toContain(secret);
    }
  });

  it("drops filtered lists nobody is looking at", async () => {
    let refused = false;
    const { fetch } = wire((kind) =>
      refused && kind !== "other" ? refusal(403) : undefined
    );
    const client = testQueryClient();
    const view = renderHook(() => useBoard(BOARD_ID), {
      wrapper: wrap(fetch, client),
    });
    await waitFor(() => {
      expect(view.result.current.cards.status).toBe("ready");
    });
    act(() => {
      view.result.current.setFilters({ assigneeId: "u" });
    });
    await waitFor(() => {
      expect(view.result.current.cards.status).toBe("ready");
    });
    expect(
      client.getQueryData(tasksQueryKeys.cards(BOARD_ID, {}))
    ).toBeDefined();
    refused = true;
    await act(() => client.invalidateQueries());
    await waitFor(() => {
      expect(
        client.getQueryData(tasksQueryKeys.cards(BOARD_ID, {}))
      ).toBeUndefined();
    });
  });

  it("cancels reads in flight, so a late answer cannot refill the cache", async () => {
    let refused = false;
    let release: () => void = () => undefined;
    let signal: AbortSignal | null | undefined;
    const { fetch } = wire(async (kind, _url, init) => {
      if (!refused) return undefined;
      if (kind === "board") return refusal(403);
      if (kind === "cards") {
        signal = init?.signal;
        await new Promise<void>((done) => (release = done));
      }
      return undefined;
    });
    const client = testQueryClient();
    const view = renderHook(() => useBoard(BOARD_ID), {
      wrapper: wrap(fetch, client),
    });
    await waitFor(() => {
      expect(view.result.current.cards.status).toBe("ready");
    });
    refused = true;
    act(() => void client.invalidateQueries());
    await waitFor(() => {
      expect(view.result.current.cards.status).toBe("failed");
    });
    await waitFor(() => {
      expect(signal?.aborted).toBe(true);
    });
    await act(async () => {
      release();
    });
    await sleep(50);
    expect(view.result.current.cards.status).toBe("failed");
    expect(
      client.getQueryData(tasksQueryKeys.cards(BOARD_ID, {}))
    ).toBeUndefined();
  });

  it("stays refused when only the cards answer, and returns when both are read", async () => {
    let refused = false;
    const { fetch } = wire((kind) =>
      refused && kind === "cards" ? refusal(403) : undefined
    );
    const client = testQueryClient();
    const view = renderHook(() => usePolled(20), {
      wrapper: wrap(fetch, client),
    });
    await waitFor(() => {
      expect(view.result.current.cards.status).toBe("ready");
    });
    refused = true;
    await waitFor(() => {
      expect(view.result.current.cards.status).toBe("failed");
    });
    await sleep(50);
    refused = false;
    await act(() =>
      client.invalidateQueries({
        queryKey: tasksQueryKeys.cardsPrefix(BOARD_ID),
      })
    );
    await sleep(80);
    expect(view.result.current.cards.status).toBe("failed");
    expect(view.result.current.board.status).toBe("failed");
    expect(
      client.getQueryData(tasksQueryKeys.cards(BOARD_ID, {}))
    ).toBeUndefined();
    act(() => {
      view.result.current.refresh();
    });
    await waitFor(() => {
      expect(view.result.current.board.status).toBe("ready");
    });
    expect(view.result.current.cards.status).toBe("ready");
  });

  it("closes the controlled card and tells the host", async () => {
    setViewport(1280);
    let refused = false;
    const { fetch } = wire((kind) =>
      refused && kind !== "other" ? refusal(403) : undefined
    );
    const client = testQueryClient();
    const changed = vi.fn();
    const told = vi.fn();
    render(
      <Harness fetch={fetch} queryClient={client}>
        <KanbanBoard
          boardId={BOARD_ID}
          openTaskId={TASK_ID}
          onOpenTaskChange={changed}
          onOpenTaskRefused={told}
        />
      </Harness>
    );
    await present("tasks-task-title");
    refused = true;
    await act(() => client.invalidateQueries());
    await waitFor(() => {
      expect(told).toHaveBeenCalledTimes(1);
    });
    expect(changed).toHaveBeenCalledWith(null);
    expect(told.mock.calls[0]?.[0]).toMatchObject({ status: 403 });
    await waitFor(() => {
      expect(byTestId("tasks-task-title")).toBeNull();
    });
  });
});

describe("after a refusal", () => {
  it("lists the board again once it is re-read, on core's own client", async () => {
    setViewport(1280);
    let refused = false;
    const { fetch } = wire((kind) =>
      refused && kind !== "other" ? refusal(404) : undefined
    );
    const { queryClient } = createStapelQueryClient({
      storage: {
        get: () => Promise.resolve(undefined),
        set: () => Promise.resolve(),
        del: () => Promise.resolve(),
        keys: () => Promise.resolve([]),
      },
    });
    const ui = (screenNow: ReactNode) => (
      <Harness fetch={fetch} queryClient={queryClient}>
        {screenNow}
      </Harness>
    );
    const view = render(ui(<BoardsPane />));
    await present(`tasks-board-archive-${BOARD_ID}`);
    view.rerender(ui(<KanbanBoard boardId={BOARD_ID} />));
    await present("tasks-column-todo");
    refused = true;
    await act(() =>
      queryClient.invalidateQueries({
        predicate: (q) => ["board", "cards"].includes(String(q.queryKey[1])),
      })
    );
    await waitFor(() => {
      expect(byTestId("tasks-column-todo")).toBeNull();
    });
    await sleep(50);
    // The row went with the refusal.
    expect(queryClient.getQueryData(tasksQueryKeys.boardsIn(null))).toEqual([]);
    refused = false;
    view.rerender(ui(<BoardsPane />));
    await present(`tasks-board-archive-${BOARD_ID}`);
  });

  it("one view's retry frees every view of the board", async () => {
    let refused = false;
    const { fetch } = wire((kind) =>
      refused && kind === "board" ? refusal(404) : undefined
    );
    const client = testQueryClient();
    const views = renderHook(
      () =>
        [useBoard(BOARD_ID), useBoard(BOARD_ID, { assigneeId: "u" })] as const,
      { wrapper: wrap(fetch, client) }
    );
    const statuses = (): string =>
      views.result.current.map((bag) => bag.cards.status).join();
    await waitFor(() => {
      expect(statuses()).toBe("ready,ready");
    });
    refused = true;
    await act(() => client.invalidateQueries());
    await waitFor(() => {
      expect(statuses()).toBe("failed,failed");
    });
    await sleep(50);
    refused = false;
    act(() => {
      views.result.current[1].refetch();
    });
    await waitFor(() => {
      expect(statuses()).toBe("ready,ready");
    });
  });

  it("closes an uncontrolled open card", async () => {
    setViewport(1280);
    let refused = false;
    const { fetch } = wire((kind) =>
      refused && kind !== "other" ? refusal(403) : undefined
    );
    const client = testQueryClient();
    const changed = vi.fn();
    render(
      <Harness fetch={fetch} queryClient={client}>
        <KanbanBoard boardId={BOARD_ID} onOpenTaskChange={changed} />
      </Harness>
    );
    await present("tasks-column-todo");
    fireEvent.click(screen.getByText("Card one"));
    await present("tasks-task-title");
    refused = true;
    await act(() => client.invalidateQueries());
    await waitFor(() => {
      expect(changed).toHaveBeenLastCalledWith(null);
    });
    await waitFor(() => {
      expect(byTestId("tasks-task-title")).toBeNull();
    });
  });

  it("drops comments and checklist of a listed card whose detail was never read", async () => {
    let refused = false;
    const { fetch } = wire((kind) =>
      refused && kind !== "other" ? refusal(403) : undefined
    );
    const client = testQueryClient();
    client.setQueryData(tasksQueryKeys.comments(TASK_ID), [comment]);
    client.setQueryData(tasksQueryKeys.checklist(TASK_ID), []);
    const view = renderHook(() => useBoard(BOARD_ID), {
      wrapper: wrap(fetch, client),
    });
    await waitFor(() => {
      expect(view.result.current.cards.status).toBe("ready");
    });
    refused = true;
    await act(() => client.invalidateQueries());
    await waitFor(() => {
      expect(
        client.getQueryData(tasksQueryKeys.comments(TASK_ID))
      ).toBeUndefined();
    });
    expect(
      client.getQueryData(tasksQueryKeys.checklist(TASK_ID))
    ).toBeUndefined();
  });

  it("refresh() joins a read in flight", async () => {
    let slow = false;
    let aborted = 0;
    const { fetch, reads } = wire(async (kind, _url, init) => {
      if (kind === "cards" && slow) {
        await new Promise<void>((done) => {
          init?.signal?.addEventListener("abort", () => {
            aborted += 1;
          });
          setTimeout(done, 60);
        });
      }
      return undefined;
    });
    const view = renderHook(() => useBoard(BOARD_ID), {
      wrapper: wrap(fetch, testQueryClient()),
    });
    await waitFor(() => {
      expect(view.result.current.cards.status).toBe("ready");
    });
    slow = true;
    act(() => {
      view.result.current.refresh();
    });
    await sleep(10);
    act(() => {
      view.result.current.refresh();
    });
    await sleep(120);
    expect(aborted).toBe(0);
    expect(reads()).toBe(2);
  });
});

describe("only the empty field leaves a button pressable", () => {
  it("an archived card keeps its reason on comment and step", async () => {
    setViewport(1280);
    const { fetch } = wire((_kind, url) =>
      url.endsWith(`tasks/${TASK_ID}`)
        ? json(200, { ...task, is_archived: true })
        : undefined
    );
    render(
      <Harness fetch={fetch}>
        <TaskSheet open taskId={TASK_ID} onClose={() => undefined} />
      </Harness>
    );
    await present("tasks-comment-send");
    for (const id of ["tasks-comment-send", "tasks-checklist-add"]) {
      const gate = byTestId(`${id}-gate`);
      expect(gate?.getAttribute("data-stapel-gated")).toBe("blocked");
      expect(gate?.textContent).toContain("This card is archived.");
    }
    fireEvent.keyDown(byTestId("tasks-checklist-input") as HTMLElement, {
      key: "Enter",
      keyCode: 13,
    });
    fireEvent.click(byTestId("tasks-comment-send") as HTMLElement);
    expect(screen.queryByText("Write something first.")).toBeNull();
    expect(screen.queryByText("Give the card a title first.")).toBeNull();
  });

  it.each([
    ["the comment box", "tasks-comment-input", "Write something first."],
    ["the next step", "tasks-checklist-input", "Give the card a title first."],
  ])("Enter on an empty %s says why, tied to the field", async (_n, id, text) => {
    setViewport(1280);
    render(
      <Harness fetch={wire().fetch}>
        <TaskSheet open taskId={TASK_ID} onClose={() => undefined} />
      </Harness>
    );
    const field = await present(id);
    expect(field.getAttribute("aria-describedby")).toBeNull();
    fireEvent.keyDown(field, { key: "Enter", keyCode: 13 });
    const described = field.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(text);
  });
});

describe("the poll's edges", () => {
  const poll = (intervalMs: number) => () => usePolled(intervalMs);

  it.each([Infinity, Number.NaN, 0, -1, 2 ** 31])(
    "an interval of %s polls nothing and warns",
    async (intervalMs) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const { fetch, reads } = wire();
      renderHook(poll(intervalMs), { wrapper: wrap(fetch, testQueryClient()) });
      await sleep(100);
      expect(reads()).toBe(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("cardsRefetch.intervalMs")
      );
      warn.mockRestore();
    }
  );

  it("waits while unfocused or offline", async () => {
    const { fetch, reads } = wire();
    renderHook(poll(20), { wrapper: wrap(fetch, testQueryClient()) });
    await waitFor(() => {
      expect(reads()).toBeGreaterThan(1);
    });
    for (const [away, back] of [
      [() => focusManager.setFocused(false), () => focusManager.setFocused(true)],
      [() => onlineManager.setOnline(false), () => onlineManager.setOnline(true)],
    ] as const) {
      act(away);
      await sleep(30);
      const then = reads();
      await sleep(100);
      expect(reads()).toBe(then);
      act(back);
      await waitFor(() => {
        expect(reads()).toBeGreaterThan(then);
      });
    }
  });

  it("stops on unmount", async () => {
    const started = vi.spyOn(globalThis, "setInterval");
    const cleared = vi.spyOn(globalThis, "clearInterval");
    const { fetch, reads } = wire();
    const view = renderHook(poll(20), {
      wrapper: wrap(fetch, testQueryClient()),
    });
    await waitFor(() => {
      expect(reads()).toBeGreaterThan(1);
    });
    const timer = started.mock.results[
      started.mock.calls.findLastIndex((call) => call[1] === 20)
    ]?.value as unknown;
    view.unmount();
    expect(cleared).toHaveBeenCalledWith(timer);
    const then = reads();
    await sleep(100);
    expect(reads()).toBe(then);
    started.mockRestore();
    cleared.mockRestore();
  });

  it("cancels a tick in flight when a move starts", async () => {
    let hold = false;
    let held = 0;
    let aborted = 0;
    const { fetch } = wire(async (kind, url, init) => {
      if (url.includes("/move")) return new Promise<Response>(() => undefined);
      if (kind === "cards" && hold) {
        held += 1;
        await new Promise<void>((_done, fail) => {
          init?.signal?.addEventListener("abort", () => {
            aborted += 1;
            fail(new DOMException("aborted", "AbortError"));
          });
        });
      }
      return undefined;
    });
    const view = renderHook(poll(20), {
      wrapper: wrap(fetch, testQueryClient()),
    });
    await waitFor(() => {
      expect(view.result.current.cards.status).toBe("ready");
    });
    hold = true;
    await waitFor(() => {
      expect(held).toBe(1);
    });
    act(() => void view.result.current.move(TASK_ID, "done", 0));
    await waitFor(() => {
      expect(aborted).toBe(1);
    });
  });

  it("leaves its own first load of a new filter alone when a drag starts", async () => {
    let slow = false;
    let aborted = 0;
    const { fetch } = wire(async (kind, url, init) => {
      if (kind === "cards" && slow && url.includes("assignee")) {
        await new Promise<void>((done) => {
          init?.signal?.addEventListener("abort", () => {
            aborted += 1;
          });
          setTimeout(done, 60);
        });
      }
      return undefined;
    });
    const view = renderHook(poll(5000), {
      wrapper: wrap(fetch, testQueryClient()),
    });
    await waitFor(() => {
      expect(view.result.current.cards.status).toBe("ready");
    });
    slow = true;
    act(() => {
      view.result.current.setFilters({ assigneeId: "u" });
    });
    await sleep(10);
    act(() => {
      view.result.current.beginDrag(TASK_ID);
    });
    await sleep(150);
    expect(aborted).toBe(0);
    expect(view.result.current.cards.status).toBe("ready");
  });

  it("leaves another view's first load alone when a drag starts", async () => {
    let slow = false;
    const { fetch } = wire(async (kind, url, init) => {
      if (kind === "cards" && slow && url.includes("assignee")) {
        await new Promise<void>((done, fail) => {
          init?.signal?.addEventListener("abort", () => {
            fail(new DOMException("aborted", "AbortError"));
          });
          setTimeout(done, 60);
        });
      }
      return undefined;
    });
    const client = testQueryClient();
    const mine = renderHook(poll(5000), { wrapper: wrap(fetch, client) });
    await waitFor(() => {
      expect(mine.result.current.cards.status).toBe("ready");
    });
    slow = true;
    const other = renderHook(() => useBoard(BOARD_ID, { assigneeId: "u" }), {
      wrapper: wrap(fetch, client),
    });
    await sleep(10);
    act(() => {
      mine.result.current.beginDrag(TASK_ID);
    });
    await sleep(150);
    expect(other.result.current.cards.status).toBe("ready");
  });
});

describe("the board read", () => {
  it("failing alone is stale, and refresh() reads it again", async () => {
    let down = false;
    const { fetch, log } = wire((kind) =>
      down && kind === "board" ? refusal(503) : undefined
    );
    const client = testQueryClient();
    const view = renderHook(() => useBoard(BOARD_ID), {
      wrapper: wrap(fetch, client),
    });
    await waitFor(() => {
      expect(view.result.current.board.status).toBe("ready");
    });
    down = true;
    await act(() =>
      client.invalidateQueries({ queryKey: tasksQueryKeys.board(BOARD_ID) })
    );
    await waitFor(() => {
      expect(view.result.current.stale).toBe(true);
    });
    expect(view.result.current.board.status).toBe("ready");
    down = false;
    const before = log.filter((kind) => kind === "board").length;
    act(() => {
      view.result.current.refresh();
    });
    await waitFor(() => {
      expect(view.result.current.stale).toBe(false);
    });
    expect(log.filter((kind) => kind === "board").length).toBe(before + 1);
  });
});
