/**
 * What a host can set: who manages boards, which workspace is read, and which
 * card is open.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode } from "react";
import type { ReactElement } from "react";
import { BoardsPane, KanbanBoard } from "../src/default/index.js";
import { registerAuthSeam } from "@stapel/core";
import type { AuthSeam } from "@stapel/core";
import {
  createTasksRuntime,
  tasksQueryKeys,
  useBoard,
  useBoards,
  useTask,
} from "../src/index.js";
import type { Task, TaskBag } from "../src/index.js";
import {
  BOARD_ID,
  Harness,
  TASK_ID,
  routedFetch,
  setViewport,
  testQueryClient,
} from "./helpers.js";

afterEach(cleanup);

const columns = [
  {
    id: "c1",
    board_id: BOARD_ID,
    key: "todo",
    name: "To do",
    name_key: "tasks.column.todo",
    order: 0,
    category: "backlog",
    wip_limit: null,
  },
];
const board = { id: BOARD_ID, name: "Launch", columns };
const task = {
  id: TASK_ID,
  board_id: BOARD_ID,
  column: "todo",
  category: "backlog",
  position: "1",
  title: "Card one",
  description: "",
  assignee_ids: [],
  blocked_by_ids: [],
  features: {},
  checklist: [],
};

function boardFetch(overrides: Record<string, unknown> = {}) {
  return routedFetch({
    "boards/presets": { presets: [], categories: [], checklist_states: [], priority_scale: [] },
    [`boards/${BOARD_ID}/cards`]: {
      board_id: BOARD_ID,
      columns,
      cards: { todo: [task] },
      count: 1,
      truncated: false,
    },
    [`boards/${BOARD_ID}`]: board,
    boards: [board],
    [`tasks/${TASK_ID}/comments`]: [],
    [`tasks/${TASK_ID}/checklist`]: [],
    [`tasks/${TASK_ID}`]: task,
    ...overrides,
  });
}

const byTestId = (id: string): Element | null =>
  document.querySelector(`[data-testid="${id}"]`);

async function present(id: string): Promise<void> {
  await waitFor(() => {
    expect(byTestId(id)).not.toBeNull();
  });
}

describe("canManageBoards", () => {
  const CONTROLS = ["tasks-boards-create", `tasks-board-archive-${BOARD_ID}`];

  it("shows create, archive and manage-columns by default", async () => {
    setViewport(1280);
    render(
      <Harness fetch={boardFetch()}>
        <BoardsPane />
        <KanbanBoard boardId={BOARD_ID} />
      </Harness>
    );
    await present(`tasks-board-archive-${BOARD_ID}`);
    for (const id of CONTROLS) expect(byTestId(id)).not.toBeNull();
    expect(byTestId("tasks-board-manage-columns")).not.toBeNull();
  });

  it("hides all three when false, and keeps the rest", async () => {
    setViewport(1280);
    render(
      <Harness fetch={boardFetch()} runtime={{ canManageBoards: false }}>
        <BoardsPane />
        <KanbanBoard boardId={BOARD_ID} />
      </Harness>
    );
    await present(`tasks-board-open-${BOARD_ID}`);
    await present("tasks-column-todo");
    for (const id of CONTROLS) expect(byTestId(id)).toBeNull();
    expect(byTestId("tasks-board-manage-columns")).toBeNull();
  });

  it("an empty list offers no create button either", async () => {
    setViewport(390);
    render(
      <Harness fetch={boardFetch({ boards: [] })} runtime={{ canManageBoards: false }}>
        <BoardsPane />
      </Harness>
    );
    await present("tasks-boards-empty");
    expect(screen.queryByText("New board")).toBeNull();
  });
});

interface Sent {
  readonly method: string;
  readonly url: string;
  readonly scope: string | null;
  readonly headers: Headers;
}

/** Answers each workspace with its own board and records what was sent. */
function scopedFetch(sent: Sent[]): typeof globalThis.fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const scope = headers.get("X-Workspace-Id");
    const method = init?.method ?? "GET";
    sent.push({ method, url: String(input), scope, headers });
    const one = { id: `b-${scope ?? "none"}`, name: `Board of ${scope ?? "none"}` };
    return Promise.resolve(
      new Response(JSON.stringify(method === "GET" ? [one] : one), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );
  }) as typeof globalThis.fetch;
}

describe("scope", () => {
  const seen: string[] = [];
  let create: (() => Promise<unknown>) | null = null;

  function Names(): ReactElement {
    const bag = useBoards();
    create = () => bag.runCreate({ name: "new" });
    const names =
      bag.boards.status === "ready"
        ? bag.boards.data.map((row) => row.name).join()
        : bag.boards.status;
    seen.push(names);
    return <p>{names}</p>;
  }

  it("keys and sends each workspace apart, never showing the other's list", async () => {
    const sent: Sent[] = [];
    const queryClient = testQueryClient();
    const view = (scope: string) => (
      <Harness
        key="same"
        fetch={scopedFetch(sent)}
        queryClient={queryClient}
        runtime={{ scopeKey: scope }}
      >
        <Names />
      </Harness>
    );
    const rendered = render(view("ws-a"));
    await screen.findByText("Board of ws-a");

    seen.length = 0;
    rendered.rerender(view("ws-b"));
    await screen.findByText("Board of ws-b");
    expect(seen).not.toContain("Board of ws-a");

    expect(
      queryClient.getQueryCache().getAll().map((query) => query.queryKey)
    ).toEqual([
      ["tasks", "boards", "ws-a"],
      ["tasks", "boards", "ws-b"],
    ]);
    expect(sent.map((row) => row.scope)).toEqual(["ws-a", "ws-b"]);

    await act(async () => {
      await create?.();
    });
    expect(sent.find((row) => row.method === "POST")?.scope).toBe("ws-b");
    // The create invalidates through the unscoped prefix.
    expect(
      queryClient.getQueryState(["tasks", "boards", "ws-a"])?.isInvalidated
    ).toBe(true);
  });

  it("unset, the key and the request are what they were", async () => {
    const sent: Sent[] = [];
    const queryClient = testQueryClient();
    render(
      <Harness fetch={scopedFetch(sent)} queryClient={queryClient}>
        <Names />
      </Harness>
    );
    await screen.findByText("Board of none");
    expect(queryClient.getQueryCache().getAll()[0]?.queryKey).toEqual(
      tasksQueryKeys.boards
    );
    expect(sent.map((row) => [row.method, row.url, row.scope])).toEqual([
      ["GET", "/tasks/api/v1/boards", null],
    ]);
  });

  it("travels on per-board reads and keeps the host's own headers", async () => {
    const sent: Sent[] = [];
    const runtime = createTasksRuntime({
      baseUrl: "/tasks/api/v1/",
      fetch: scopedFetch(sent),
      defaultHeaders: { "X-Other": "1" },
      scopeKey: "ws-a",
    });
    await runtime.api.boardCards(BOARD_ID);
    expect(sent[0]?.scope).toBe("ws-a");
    expect(sent[0]?.headers.get("X-Other")).toBe("1");
    expect(runtime.scopeKey).toBe("ws-a");
  });

  it("replaces the host's header of any letter case", async () => {
    const sent: Sent[] = [];
    const runtime = createTasksRuntime({
      baseUrl: "/tasks/api/v1/",
      fetch: scopedFetch(sent),
      defaultHeaders: { "x-WORKSPACE-id": "old" },
      scopeKey: "new",
    });
    await runtime.api.boards();
    expect(sent[0]?.scope).toBe("new");
  });

  it.each([
    ["another name", { scopeHeader: "X-Tenant" }, "X-Tenant", "ws-a"],
    ["null", { scopeHeader: null }, "X-Workspace-Id", null],
  ])("scopeHeader %s", async (_name, options, header, expected) => {
    const sent: Sent[] = [];
    const runtime = createTasksRuntime({
      baseUrl: "/tasks/api/v1/",
      fetch: scopedFetch(sent),
      scopeKey: "ws-a",
      ...options,
    });
    await runtime.api.boards();
    expect(sent[0]?.headers.get(header)).toBe(expected);
    expect(runtime.scopeKey).toBe("ws-a");
  });

  it.each(["", "  ", "a\r\nb", "a\n", "a\tb", "caf\u00e9", null, 7])(
    "refuses the scopeKey %j",
    (scopeKey) => {
      expect(() =>
        createTasksRuntime({
          baseUrl: "/tasks/api/v1/",
          scopeKey: scopeKey as string,
        })
      ).toThrow(/scopeKey/);
    }
  );

  it.each(["", "X Y", "X-Y:", "a\r\n", 7])(
    "refuses the scopeHeader %j",
    (scopeHeader) => {
      expect(() =>
        createTasksRuntime({
          baseUrl: "/tasks/api/v1/",
          scopeHeader: scopeHeader as string,
        })
      ).toThrow(/scopeHeader/);
    }
  );

  it("ends every key but the vocabulary's, under the id-only prefix", () => {
    const keys = tasksQueryKeys;
    expect([
      keys.board("B", "w"),
      keys.columns("B", "w"),
      keys.cards("B", undefined, "w"),
      keys.feed("B", undefined, "w"),
      keys.task("T", "w"),
      keys.comments("T", "w"),
      keys.checklist("T", "w"),
    ]).toEqual([
      ["tasks", "board", "B", "w"],
      ["tasks", "columns", "B", "w"],
      ["tasks", "cards", "B", "", "w"],
      ["tasks", "feed", "B", "", "w"],
      ["tasks", "task", "T", "w"],
      ["tasks", "comments", "T", "w"],
      ["tasks", "checklist", "T", "w"],
    ]);
    expect(keys.task("T", null)).toEqual(["tasks", "task", "T"]);
    expect(keys.cards("B")).toEqual(["tasks", "cards", "B", ""]);
  });

  it("is still on the retry after a token refresh", async () => {
    const sent: Sent[] = [];
    const answer = scopedFetch(sent);
    registerAuthSeam({
      getToken: () => "old",
      onAuthRefresh: () => Promise.resolve("fresh"),
    } as AuthSeam);
    try {
      const runtime = createTasksRuntime({
        baseUrl: "/tasks/api/v1/",
        fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
          const ok = await answer(input, init);
          return sent.length === 1 ? new Response("{}", { status: 401 }) : ok;
        }) as typeof globalThis.fetch,
        scopeKey: "ws-a",
      });
      await runtime.api.boards();
    } finally {
      registerAuthSeam(null);
    }
    expect(
      sent.map((row) => [row.scope, row.headers.get("Authorization")])
    ).toEqual([
      ["ws-a", "Bearer old"],
      ["ws-a", "Bearer fresh"],
    ]);
  });
});

/** One card id served by two workspaces, so a shared cache entry would show. */
function twinFetch(
  held: Promise<void>,
  sent: Sent[] = []
): typeof globalThis.fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const scope = headers.get("X-Workspace-Id");
    const url = String(input);
    sent.push({ method: init?.method ?? "GET", url, scope, headers });
    if (scope === "ws-b" && !url.includes("presets")) {
      await held;
      return new Response("{}", { status: 404 });
    }
    return boardFetch({
      [`boards/${BOARD_ID}/cards`]: {
        board_id: BOARD_ID,
        columns,
        cards: { todo: [{ ...task, title: "Alpha card" }] },
        count: 1,
        truncated: false,
      },
      [`boards/${BOARD_ID}`]: { ...board, name: "Alpha board" },
      [`tasks/${TASK_ID}/comments`]: [
        { id: "m1", task_id: TASK_ID, author_id: null, body: "Alpha comment" },
      ],
      [`tasks/${TASK_ID}`]: { ...task, title: "Alpha card" },
    })(input, init);
  }) as typeof globalThis.fetch;
}

describe("switching workspace with the same ids", () => {
  it.each([
    ["remounted", true],
    ["kept mounted", false],
  ])("shows nothing of the other, provider %s", async (_name, remount) => {
    setViewport(1280);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetch = twinFetch(held);
    const queryClient = testQueryClient();
    const onChange = vi.fn();
    const view = (scopeKey: string) => (
      <Harness
        key={remount ? scopeKey : "same"}
        fetch={fetch}
        queryClient={queryClient}
        runtime={{ scopeKey }}
      >
        <KanbanBoard
          boardId={BOARD_ID}
          openTaskId={TASK_ID}
          onOpenTaskChange={onChange}
        />
      </Harness>
    );
    const rendered = render(view("ws-a"));
    await screen.findByText("Alpha comment");

    rendered.rerender(view("ws-b"));
    expect(document.body.innerHTML).not.toContain("Alpha");
    // Still hanging after the queries have started.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(document.body.innerHTML).not.toContain("Alpha");
    expect(onChange).not.toHaveBeenCalled();

    await act(async () => {
      release();
      await held;
    });
    await waitFor(() => {
      expect(onChange.mock.calls).toEqual([[null]]);
    });
    expect(document.body.innerHTML).not.toContain("Alpha");

    onChange.mockClear();
    rendered.rerender(view("ws-a"));
    await present("tasks-task-body");
    await screen.findByText("Alpha comment");
    await act(async () => {
      await queryClient.refetchQueries({ type: "active" });
    });
    expect(byTestId("tasks-task-body")).not.toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("sends queued card writes to the workspace they were made in", async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sent: Sent[] = [];
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const scope = headers.get("X-Workspace-Id");
      const method = init?.method ?? "GET";
      sent.push({ method, url: String(input), scope, headers });
      const row = { ...task, title: `of ${String(scope)}` };
      if (method !== "PATCH") {
        return boardFetch({ [`tasks/${TASK_ID}`]: row })(input, init);
      }
      await held;
      return new Response(
        JSON.stringify({ ...row, ...(JSON.parse(String(init?.body)) as object) }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof globalThis.fetch;
    const queryClient = testQueryClient();
    let bag = null as unknown as TaskBag;
    function Probe(): null {
      bag = useTask(TASK_ID);
      return null;
    }
    const view = (scopeKey: string) => (
      <Harness fetch={fetch} queryClient={queryClient} runtime={{ scopeKey }}>
        <Probe />
      </Harness>
    );
    const rowOf = (scope: string): Task | undefined =>
      queryClient.getQueryData<Task>(tasksQueryKeys.task(TASK_ID, scope));
    const rendered = render(view("ws-a"));
    await waitFor(() => {
      expect(rowOf("ws-a")).toBeDefined();
    });

    let writes: Promise<unknown> = Promise.resolve();
    await act(async () => {
      const first = bag.update({ priority: 2 });
      const second = bag.update({ priority: 4 });
      writes = Promise.all([first, second]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(rowOf("ws-a")?.priority).toBe(4);
    rendered.rerender(view("ws-b"));
    await waitFor(() => {
      expect(rowOf("ws-b")).toBeDefined();
    });
    expect(bag.savingFields).toEqual([]);

    await act(async () => {
      release();
      await writes;
    });
    expect(
      sent.filter((row) => row.method === "PATCH").map((row) => row.scope)
    ).toEqual(["ws-a", "ws-a"]);
    expect(rowOf("ws-a")?.priority).toBe(4);
    expect(rowOf("ws-b")?.title).toBe("of ws-b");
    expect(rowOf("ws-b")?.priority).toBeUndefined();
  });

  it("archiving a card under a scope reaches that scope's entries", async () => {
    const sent: Sent[] = [];
    const fetch = twinFetch(Promise.resolve(), sent);
    const queryClient = testQueryClient();
    let bag = null as unknown as TaskBag;
    function Probe(): null {
      useBoard(BOARD_ID);
      bag = useTask(TASK_ID);
      return null;
    }
    render(
      <Harness fetch={fetch} queryClient={queryClient} runtime={{ scopeKey: "ws-a" }}>
        <Probe />
      </Harness>
    );
    await waitFor(() => {
      expect(bag.task.status).toBe("ready");
    });
    const reads = () =>
      sent.filter((row) => row.url.includes("/cards") || row.url.endsWith(`tasks/${TASK_ID}`))
        .filter((row) => row.method === "GET").length;
    const before = reads();
    await act(async () => {
      await bag.archive();
    });
    await waitFor(() => {
      expect(reads()).toBe(before + 2);
    });
    expect(sent.find((row) => row.method === "DELETE")?.scope).toBe("ws-a");
  });
});

describe("<KanbanBoard> open card", () => {
  const missing = [404, { localizable_error: "error.404.tasks_task_not_found" }];

  it("uncontrolled: opens on a click and reports it", async () => {
    setViewport(1280);
    const onChange = vi.fn();
    render(
      <Harness fetch={boardFetch()}>
        <KanbanBoard boardId={BOARD_ID} onOpenTaskChange={onChange} />
      </Harness>
    );
    await present(`tasks-card-${TASK_ID}`);
    fireEvent.click(screen.getByText("Card one"));
    await present("tasks-task-body");
    expect(onChange.mock.calls).toEqual([[TASK_ID]]);
  });

  it("controlled: opens from the prop, asks to close, follows the host", async () => {
    setViewport(1280);
    const onChange = vi.fn();
    const queryClient = testQueryClient();
    const view = (openTaskId: string | null) => (
      <Harness fetch={boardFetch()} queryClient={queryClient}>
        <KanbanBoard
          boardId={BOARD_ID}
          openTaskId={openTaskId}
          onOpenTaskChange={onChange}
        />
      </Harness>
    );
    const rendered = render(view(TASK_ID));
    await present("tasks-task-body");
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape", keyCode: 27 });
    await waitFor(() => {
      expect(onChange.mock.calls).toEqual([[null]]);
    });
    // The host has not moved, so the card stays.
    expect(byTestId("tasks-task-body")).not.toBeNull();

    rendered.rerender(view(null));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it.each([
    ["not found", missing],
    ["no access", [403, { localizable_error: "error.403.tasks_forbidden" }]],
    ["on another board", { ...task, board_id: "elsewhere", title: "Foreign" }],
  ])("controlled: a card %s closes and is reported once", async (_name, answer) => {
    setViewport(1280);
    const onChange = vi.fn();
    const queryClient = testQueryClient();
    const fetch = boardFetch({ [`tasks/${TASK_ID}`]: answer });
    const view = (openTaskId: string | null) => (
      <StrictMode>
        <Harness fetch={fetch} queryClient={queryClient}>
          <KanbanBoard
            boardId={BOARD_ID}
            openTaskId={openTaskId}
            // A new function each render, and the id is never taken back.
            onOpenTaskChange={(id) => {
              onChange(id);
            }}
          />
        </Harness>
      </StrictMode>
    );
    const rendered = render(view(TASK_ID));
    await waitFor(() => {
      expect(onChange).toHaveBeenCalled();
    });
    rendered.rerender(view(TASK_ID));
    await act(async () => {
      await queryClient.refetchQueries();
    });
    expect(onChange.mock.calls).toEqual([[null]]);
    expect(byTestId("tasks-task-body")).toBeNull();
    expect(screen.queryByText("Foreign")).toBeNull();
    await present("tasks-column-todo");
  });

  it("controlled: a server failure stays open with its retry", async () => {
    setViewport(1280);
    const onChange = vi.fn();
    render(
      <Harness fetch={boardFetch({ [`tasks/${TASK_ID}`]: [500, {}] })}>
        <KanbanBoard
          boardId={BOARD_ID}
          openTaskId={TASK_ID}
          onOpenTaskChange={onChange}
        />
      </Harness>
    );
    await waitFor(() => {
      expect(
        screen.getByRole("dialog").querySelector('[data-stapel-load-state="failed"]')
      ).not.toBeNull();
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("a refused card that became readable opens on a click", async () => {
    setViewport(1280);
    let readable = false;
    const fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
      boardFetch(readable ? {} : { [`tasks/${TASK_ID}`]: missing })(
        input,
        init
      )) as typeof globalThis.fetch;
    const onChange = vi.fn();
    render(
      <Harness fetch={fetch}>
        <KanbanBoard
          boardId={BOARD_ID}
          openTaskId={TASK_ID}
          onOpenTaskChange={onChange}
        />
      </Harness>
    );
    await waitFor(() => {
      expect(onChange.mock.calls).toEqual([[null]]);
    });
    await present(`tasks-card-${TASK_ID}`);
    readable = true;
    fireEvent.click(screen.getByText("Card one"));
    await present("tasks-task-body");
    expect(onChange.mock.calls).toEqual([[null], [TASK_ID]]);
  });

  it("accepts a board id in another letter case", async () => {
    setViewport(1280);
    const upper = BOARD_ID.toUpperCase();
    const onChange = vi.fn();
    render(
      <Harness
        fetch={boardFetch({
          [`boards/${upper}/cards`]: {
            board_id: BOARD_ID,
            columns,
            cards: { todo: [task] },
            count: 1,
            truncated: false,
          },
          [`boards/${upper}`]: board,
        })}
      >
        <KanbanBoard
          boardId={upper}
          openTaskId={TASK_ID}
          onOpenTaskChange={onChange}
        />
      </Harness>
    );
    await present("tasks-task-body");
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["on this board", task, 2],
    ["on another board", { ...task, board_id: "elsewhere" }, 0],
  ])("asks for comments and checklist only of a card %s", async (_name, row, count) => {
    setViewport(1280);
    const urls: string[] = [];
    const answer = boardFetch({ [`tasks/${TASK_ID}`]: row });
    const onChange = vi.fn();
    render(
      <Harness
        fetch={((input: RequestInfo | URL, init?: RequestInit) => {
          urls.push(String(input));
          return answer(input, init);
        }) as typeof globalThis.fetch}
      >
        <KanbanBoard
          boardId={BOARD_ID}
          openTaskId={TASK_ID}
          onOpenTaskChange={onChange}
        />
      </Harness>
    );
    const threads = () =>
      urls.filter((url) => /\/(comments|checklist)$/.test(url)).length;
    if (count > 0) await present("tasks-task-body");
    else {
      await waitFor(() => {
        expect(onChange).toHaveBeenCalled();
      });
    }
    await waitFor(() => {
      expect(threads()).toBe(count);
    });
  });
});
