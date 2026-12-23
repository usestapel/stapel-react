/**
 * The host's screens: title validation, the card sheet and padding on a phone,
 * polling and stale cards, navigation hooks, and the host's error view. The
 * wire is stubbed; the runtime and query client are real.
 */
import { describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import {
  BoardsPane,
  KanbanBoard,
  PADDING_BLOCK_VAR,
  PADDING_INLINE_VAR,
  TaskSheet,
} from "../src/default/index.js";
import { useCardsPoll } from "../src/default/useCardsPoll.js";
import type { TasksFailure } from "../src/default/index.js";
import { useBoard } from "../src/index.js";
import {
  BOARD_ID,
  Harness,
  TASK_ID,
  setViewport,
  testQueryClient,
} from "./helpers.js";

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
const cardsAnswer = {
  board_id: BOARD_ID,
  columns,
  cards: { todo: [task] },
  count: 1,
  truncated: false,
};
const forbidden = {
  localizable_error: "error.403.tasks_forbidden",
  error: "You do not have permission to perform this action",
  params: { board: "b" },
};

/** A wire whose card read and card can be switched to a refusal. */
function wire(initial: { cards?: number; task?: number; boards?: number } = {}) {
  const state = {
    cards: initial.cards ?? 200,
    task: initial.task ?? 200,
    board: 200,
    /** Status of card creation. */
    create: 200,
    boards: initial.boards ?? 200,
    cardReads: 0,
    posts: [] as string[],
  };
  const answer = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(status < 300 ? body : forbidden), {
      status,
      headers: { "content-type": "application/json" },
    });
  const fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const post = init?.method === "POST";
    if (post) state.posts.push(url);
    let response: Response;
    if (url.includes("boards/presets")) {
      response = answer(200, {
        presets: [],
        categories: [],
        checklist_states: [],
        priority_scale: [],
      });
    } else if (url.includes(`boards/${BOARD_ID}/cards`)) {
      state.cardReads += 1;
      response = answer(state.cards, cardsAnswer);
    } else if (url.includes(`boards/${BOARD_ID}/tasks`)) {
      response = answer(state.create, task);
    } else if (url.includes(`boards/${BOARD_ID}`)) {
      response = answer(state.board, board);
    } else if (url.includes("boards")) {
      response = post
        ? answer(200, { ...board, id: "new-board" })
        : answer(state.boards, [board]);
    } else if (url.includes("comments") || url.includes("checklist")) {
      response = answer(200, []);
    } else {
      response = answer(state.task, task);
    }
    return Promise.resolve(response);
  }) as typeof globalThis.fetch;
  return { state, fetch };
}

const byTestId = (id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

async function present(id: string): Promise<HTMLElement> {
  await waitFor(() => {
    expect(byTestId(id)).not.toBeNull();
  });
  return byTestId(id) as HTMLElement;
}

const HINT = "Give the card a title first.";
const sleep = (ms: number): Promise<void> =>
  act(() => new Promise<void>((done) => setTimeout(done, ms)));

describe("the empty-title hint", () => {
  it("is not said until an add is tried, and leaves on typing", async () => {
    setViewport(1280);
    const { state, fetch } = wire();
    render(
      <Harness fetch={fetch}>
        <KanbanBoard boardId={BOARD_ID} />
      </Harness>
    );
    const input = await present("tasks-add-card-todo");
    expect(screen.queryByText(HINT)).toBeNull();
    // The row does not stretch the input to its neighbour's height.
    expect(input.parentElement?.className).toContain("align-flex-start");

    fireEvent.click(byTestId("tasks-add-card-submit-todo") as HTMLElement);
    expect(screen.getByRole("alert").textContent).toBe(HINT);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(state.posts).toEqual([]);

    fireEvent.change(input, { target: { value: "x" } });
    expect(screen.queryByText(HINT)).toBeNull();
    fireEvent.change(input, { target: { value: "" } });
    expect(screen.queryByText(HINT)).toBeNull();

    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(screen.queryByText(HINT)).not.toBeNull();
  });

  it("behaves the same on the checklist's next step", async () => {
    setViewport(1280);
    const { state, fetch } = wire();
    render(
      <Harness fetch={fetch}>
        <TaskSheet open taskId={TASK_ID} onClose={() => undefined} />
      </Harness>
    );
    const input = await present("tasks-checklist-input");
    expect(screen.queryByText(HINT)).toBeNull();
    expect(input.parentElement?.className).toContain("align-flex-start");

    fireEvent.click(byTestId("tasks-checklist-add") as HTMLElement);
    expect(screen.queryByText(HINT)).not.toBeNull();
    expect(state.posts).toEqual([]);

    fireEvent.change(input, { target: { value: "Step" } });
    expect(screen.queryByText(HINT)).toBeNull();
    fireEvent.click(byTestId("tasks-checklist-add") as HTMLElement);
    await waitFor(() => {
      expect(state.posts.length).toBe(1);
    });
  });
});

describe("phoneSheetHeight", () => {
  async function open(height?: "content" | "full"): Promise<void> {
    setViewport(390);
    render(
      <Harness fetch={wire().fetch}>
        <KanbanBoard
          boardId={BOARD_ID}
          openTaskId={TASK_ID}
          {...(height !== undefined ? { phoneSheetHeight: height } : {})}
        />
      </Harness>
    );
    await present("tasks-task-title");
  }
  const css = (): string =>
    Array.from(document.querySelectorAll("style"))
      .map((node) => node.textContent ?? "")
      .join("\n");

  it("leaves the sheet sized by its content by default", async () => {
    await open();
    expect(document.querySelector("[data-stapel-tasks-sheet-full]")).toBeNull();
  });

  it("marks the sheet and sizes its wrapper to the viewport", async () => {
    await open("full");
    const mark = document.querySelector("[data-stapel-tasks-sheet-full]");
    expect(mark?.closest(".stapel-sheet-wrapper")).not.toBeNull();
    expect(css()).toContain(
      ".stapel-sheet-wrapper:has([data-stapel-tasks-sheet-full]){height:100dvh !important"
    );
    // The panel inside fills the wrapper.
    expect(css()).toContain(
      ".stapel-sheet-wrapper:has([data-stapel-tasks-sheet-full])>*{height:100%;max-height:100%"
    );
  });
});

describe("screen padding", () => {
  it("reads the two host properties on both screens", async () => {
    setViewport(1280);
    render(
      <Harness fetch={wire().fetch}>
        <KanbanBoard boardId={BOARD_ID} />
        <BoardsPane />
      </Harness>
    );
    for (const [id, px] of [
      ["tasks-board", "12px"],
      ["tasks-boards", "16px"],
    ] as const) {
      const root = await present(id);
      expect(root.getAttribute("style")).toContain(
        `var(${PADDING_BLOCK_VAR}, ${px}) var(${PADDING_INLINE_VAR}, ${px})`
      );
    }
  });
});

describe("cardsRefetch", () => {
  it("polls, and skips ticks while the host pauses", async () => {
    setViewport(1280);
    const { state, fetch } = wire();
    let paused = true;
    render(
      <Harness fetch={fetch}>
        <KanbanBoard
          boardId={BOARD_ID}
          cardsRefetch={{ intervalMs: 20, isPaused: () => paused }}
        />
      </Harness>
    );
    await present("tasks-column-todo");
    await sleep(100);
    expect(state.cardReads).toBe(1);
    // Lifted without any re-render: the next tick reads.
    paused = false;
    await waitFor(() => {
      expect(state.cardReads).toBeGreaterThan(2);
    });
  });

  it("skips ticks while a card is being dragged", async () => {
    const { state, fetch } = wire();
    const client = testQueryClient();
    const { result } = renderHook(
      () => {
        const bag = useBoard(BOARD_ID);
        useCardsPoll(BOARD_ID, bag, { intervalMs: 20 });
        return bag;
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <Harness fetch={fetch} queryClient={client}>
            {children}
          </Harness>
        ),
      }
    );
    await waitFor(() => {
      expect(state.cardReads).toBeGreaterThan(1);
    });
    act(() => {
      result.current.beginDrag(TASK_ID);
    });
    const during = state.cardReads;
    await sleep(100);
    expect(state.cardReads).toBe(during);
    act(() => {
      result.current.cancelDrag();
    });
    await waitFor(() => {
      expect(state.cardReads).toBeGreaterThan(during);
    });
  });
});

describe("a failed re-read", () => {
  it("keeps the cards, says they are stale, and recovers", async () => {
    setViewport(1280);
    const { state, fetch } = wire();
    render(
      <Harness fetch={fetch}>
        <KanbanBoard boardId={BOARD_ID} cardsRefetch={{ intervalMs: 20 }} />
      </Harness>
    );
    await present("tasks-column-todo");
    state.cards = 503;
    const notice = await present("tasks-board-stale");
    expect(notice.textContent).toContain("Showing the cards loaded earlier.");
    expect(screen.queryByText("Card one")).not.toBeNull();
    expect(byTestId("tasks-add-card-todo")).not.toBeNull();

    state.cards = 200;
    await waitFor(() => {
      expect(byTestId("tasks-board-stale")).toBeNull();
    });
  });

  it("hands the host the code and params, and retries on demand", async () => {
    setViewport(1280);
    const { state, fetch } = wire();
    const seen: TasksFailure[] = [];
    const client = testQueryClient();
    render(
      <Harness fetch={fetch} queryClient={client}>
        <KanbanBoard
          boardId={BOARD_ID}
          renderError={(failure) => {
            seen.push(failure);
            return (
              <button data-testid="host-error" onClick={failure.retry}>
                {failure.error.code}
              </button>
            );
          }}
        />
      </Harness>
    );
    await present("tasks-column-todo");
    state.cards = 429;
    await act(() => client.invalidateQueries());
    const host = await present("host-error");
    expect(seen.at(-1)?.stale).toBe(true);
    expect(byTestId("tasks-column-todo")).not.toBeNull();
    state.cards = 200;
    fireEvent.click(host);
    await waitFor(() => {
      expect(byTestId("host-error")).toBeNull();
    });
  });

  it("a first read that fails is still the error view with a retry", async () => {
    setViewport(1280);
    render(
      <Harness fetch={wire({ cards: 403 }).fetch}>
        <KanbanBoard boardId={BOARD_ID} />
      </Harness>
    );
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeNull();
    });
    expect(byTestId("tasks-column-todo")).toBeNull();
    expect(byTestId("tasks-board-stale")).toBeNull();
  });
});

describe("a refused re-read", () => {
  const gone = (): void => {
    expect(byTestId("tasks-column-todo")).toBeNull();
    expect(screen.queryByText("Card one")).toBeNull();
    expect(screen.queryByText("Launch")).toBeNull();
    expect(byTestId("tasks-board-stale")).toBeNull();
  };

  it.each([403, 404])(
    "on a poll tick (%i) drops the cards and stops until refreshed",
    async (status) => {
      setViewport(1280);
      const { state, fetch } = wire();
      const client = testQueryClient();
      render(
        <Harness fetch={fetch} queryClient={client}>
          <KanbanBoard
            boardId={BOARD_ID}
            cardsRefetch={{ intervalMs: 20 }}
            renderError={({ error, retry, stale }) => (
              <button data-testid="host-error" onClick={retry}>
                {`${String(error.status)} ${String(stale)}`}
              </button>
            )}
          />
        </Harness>
      );
      await present("tasks-column-todo");
      state.cards = status;
      const host = await present("host-error");
      expect(host.textContent).toBe(`${String(status)} false`);
      gone();
      const held = client
        .getQueryCache()
        .findAll({ queryKey: ["tasks"] })
        .filter((q) => ["board", "cards"].includes(String(q.queryKey[1])))
        .map((q) => q.state.data);
      expect(held).toEqual([undefined, undefined]);
      const reads = state.cardReads;
      await sleep(100);
      expect(state.cardReads).toBe(reads);

      state.cards = 200;
      fireEvent.click(host);
      await present("tasks-column-todo");
      await waitFor(() => {
        expect(state.cardReads).toBeGreaterThan(reads + 1);
      });
    }
  );

  it.each([403, 404])("after a write (%i) drops the cards", async (status) => {
    setViewport(1280);
    const { state, fetch } = wire();
    render(
      <Harness fetch={fetch}>
        <KanbanBoard boardId={BOARD_ID} />
      </Harness>
    );
    const input = await present("tasks-add-card-todo");
    state.cards = status;
    fireEvent.change(input, { target: { value: "Another" } });
    fireEvent.click(byTestId("tasks-add-card-submit-todo") as HTMLElement);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeNull();
    });
    gone();
  });

  it.each([403, 404])(
    "of the board itself (%i) drops the cards and the open card",
    async (status) => {
      setViewport(1280);
      const { state, fetch } = wire();
      const client = testQueryClient();
      render(
        <Harness fetch={fetch} queryClient={client}>
          <KanbanBoard boardId={BOARD_ID} openTaskId={TASK_ID} />
        </Harness>
      );
      await present("tasks-task-title");
      state.board = status;
      await act(() => client.invalidateQueries());
      await waitFor(() => {
        expect(screen.queryByRole("button", { name: "Try again" })).not.toBeNull();
      });
      await waitFor(() => {
        expect(byTestId("tasks-task-title")).toBeNull();
      });
      gone();
    }
  );
});

describe("renderError on a refusal", () => {
  const renderError = (failure: TasksFailure): ReactNode => (
    <div data-testid="host-error">
      {`${failure.error.code} ${String(failure.error.status)} ${String(failure.error.params["board"])} ${String(failure.stale)}`}
    </div>
  );
  const EXPECTED = "error.403.tasks_forbidden 403 b false";

  it.each([
    ["the board", { cards: 403 }, <KanbanBoard key="b" boardId={BOARD_ID} renderError={renderError} />],
    ["the list", { boards: 403 }, <BoardsPane key="l" renderError={renderError} />],
    ["a card", { task: 403 }, <TaskSheet key="c" open taskId={TASK_ID} onClose={() => undefined} renderError={renderError} />],
  ])("draws the host's view for %s", async (_name, refusal, screenUnderTest) => {
    setViewport(1280);
    render(<Harness fetch={wire(refusal).fetch}>{screenUnderTest}</Harness>);
    expect((await present("host-error")).textContent).toBe(EXPECTED);
  });

  it("keeps the skin's view when the host returns undefined", async () => {
    setViewport(1280);
    render(
      <Harness fetch={wire({ boards: 403 }).fetch}>
        <BoardsPane renderError={() => undefined} />
      </Harness>
    );
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeNull();
    });
  });

  it("reports why a controlled card was closed", async () => {
    setViewport(1280);
    const changed = vi.fn();
    const refused = vi.fn();
    render(
      <Harness fetch={wire({ task: 403 }).fetch}>
        <KanbanBoard
          boardId={BOARD_ID}
          openTaskId={TASK_ID}
          onOpenTaskChange={changed}
          onOpenTaskRefused={refused}
        />
      </Harness>
    );
    await waitFor(() => {
      expect(refused).toHaveBeenCalledTimes(1);
    });
    expect(changed).toHaveBeenCalledWith(null);
    expect(refused.mock.calls[0]?.[0]).toMatchObject({
      code: "error.403.tasks_forbidden",
      status: 403,
      params: { board: "b" },
    });
  });
});

describe("navigation", () => {
  it("reports the board created here", async () => {
    setViewport(1280);
    const created = vi.fn();
    render(
      <Harness fetch={wire().fetch}>
        <BoardsPane onBoardCreated={created} />
      </Harness>
    );
    await present(`tasks-board-archive-${BOARD_ID}`);
    fireEvent.click(byTestId("tasks-boards-create") as HTMLElement);
    fireEvent.change(await present("tasks-board-create-name"), {
      target: { value: "Release" },
    });
    fireEvent.click(byTestId("tasks-board-create-submit") as HTMLElement);
    await waitFor(() => {
      expect(created).toHaveBeenCalledTimes(1);
    });
    expect(created.mock.calls[0]?.[0]).toMatchObject({ id: "new-board" });
  });

  it("draws the back slot beside the board's name", async () => {
    setViewport(390);
    render(
      <Harness fetch={wire().fetch}>
        <KanbanBoard
          boardId={BOARD_ID}
          backSlot={<a href="/boards" data-testid="host-back">Back</a>}
        />
      </Harness>
    );
    await present("tasks-column-todo");
    expect(byTestId("host-back")?.parentElement?.textContent).toContain("Launch");
  });
});
