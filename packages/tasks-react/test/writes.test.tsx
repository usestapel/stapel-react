/**
 * A write belongs to the workspace it was made in, however late it is sent, and
 * can be persisted while it waits.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { createStapelQueryClient } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import { KanbanBoard } from "../src/default/index.js";
import {
  tasksQueryKeys,
  useBoard,
  useBoards,
  useCreateTask,
  useTask,
} from "../src/index.js";
import type { BoardBag, BoardsBag, CreateTaskBag, TaskBag } from "../src/index.js";
import {
  BOARD_ID,
  Harness,
  TASK_ID,
  routedFetch,
  setViewport,
  testQueryClient,
} from "./helpers.js";

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

const columns = [
  { id: "c1", board_id: BOARD_ID, key: "todo", name: "To do", order: 0, category: "backlog" },
  { id: "c2", board_id: BOARD_ID, key: "done", name: "Done", order: 1, category: "done" },
];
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
const cardsOf = (boardId: string, row: object = task) => ({
  board_id: boardId,
  columns,
  cards: { todo: [row], done: [] },
  count: 1,
  truncated: false,
});

interface Sent {
  readonly method: string;
  readonly url: string;
  readonly scope: string | null;
}

function recording(
  sent: Sent[],
  routes: Record<string, unknown> = {}
): typeof globalThis.fetch {
  const answer = routedFetch({
    "boards/presets": { presets: [], categories: [], checklist_states: [], priority_scale: [] },
    [`boards/${BOARD_ID}/cards`]: cardsOf(BOARD_ID),
    [`boards/${BOARD_ID}/tasks`]: task,
    [`boards/${BOARD_ID}`]: { id: BOARD_ID, name: "Launch", columns },
    boards: [],
    [`tasks/${TASK_ID}/comments`]: [],
    [`tasks/${TASK_ID}/checklist`]: [],
    [`tasks/${TASK_ID}/move`]: { result: "applied" },
    [`tasks/${TASK_ID}`]: task,
    ...routes,
  });
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({
      method: init?.method ?? "GET",
      url: String(input),
      scope: new Headers(init?.headers).get("X-Workspace-Id"),
    });
    return answer(input, init);
  }) as typeof globalThis.fetch;
}

const writesIn = (sent: Sent[]) =>
  sent
    .filter((row) => row.method !== "GET")
    .map((row) => `${row.method} ${row.url.replace("/tasks/api/v1/", "")} ${String(row.scope)}`);

interface Bags {
  boards: BoardsBag;
  board: BoardBag;
  card: TaskBag;
  composer: CreateTaskBag;
}

function probe(sent: Sent[], queryClient: QueryClient) {
  const bags = {} as Bags;
  function Probe(): null {
    bags.boards = useBoards();
    bags.board = useBoard(BOARD_ID);
    bags.card = useTask(TASK_ID);
    bags.composer = useCreateTask(BOARD_ID, "todo");
    return null;
  }
  const fetch = recording(sent);
  const view = (scopeKey: string) => (
    <Harness fetch={fetch} queryClient={queryClient} runtime={{ scopeKey }}>
      <Probe />
    </Harness>
  );
  return { bags, view };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a write made offline, then another workspace", () => {
  it("goes out to the workspace it was made in", async () => {
    const sent: Sent[] = [];
    const queryClient = testQueryClient();
    const { bags, view } = probe(sent, queryClient);
    const rendered = render(view("ws-a"));
    await waitFor(() => {
      expect(bags.board.cards.status).toBe("ready");
      expect(bags.card.task.status).toBe("ready");
      expect(bags.boards.boards.status).toBe("ready");
    });
    await act(async () => {
      bags.composer.setTitle("new card");
    });

    const writes: Promise<unknown>[] = [];
    await act(async () => {
      onlineManager.setOnline(false);
      writes.push(
        bags.boards.runCreate({ name: "new" }),
        bags.card.addComment("hi"),
        bags.card.addItem("step"),
        bags.board.move(TASK_ID, "done", 0),
        bags.board.runAddColumn({ key: "k", name: "K", category: "backlog" }),
        bags.composer.run()
      );
      await tick();
    });
    rendered.rerender(view("ws-b"));
    expect(writesIn(sent)).toEqual([]);

    await act(async () => {
      onlineManager.setOnline(true);
      await Promise.all(writes);
    });
    expect(writesIn(sent).sort()).toEqual([
      "POST boards ws-a",
      `POST boards/${BOARD_ID}/columns ws-a`,
      `POST boards/${BOARD_ID}/tasks ws-a`,
      `POST tasks/${TASK_ID}/checklist ws-a`,
      `POST tasks/${TASK_ID}/comments ws-a`,
      `POST tasks/${TASK_ID}/move ws-a`,
    ]);
  });
});

/** Storage that copies what it is given, as IndexedDB does. */
function cloningStorage(records: Map<string, unknown>): PersistStorage {
  return {
    get: (key) => Promise.resolve(records.get(key)),
    set: async (key, value) => {
      records.set(key, structuredClone(value));
    },
    del: async (key) => {
      records.delete(key);
    },
    keys: () => Promise.resolve([...records.keys()]),
  };
}

interface Persisted {
  readonly state: {
    readonly mutations: readonly unknown[];
    readonly queries: readonly { readonly queryKey: readonly unknown[] }[];
  };
}

describe("a paused card save and core's persistence", () => {
  it("is stored, survives a user switch, and is not sent once restored", async () => {
    const records = new Map<string, unknown>();
    const storage = cloningStorage(records);
    const first = createStapelQueryClient({ storage });
    await first.setPersistUser("u1");
    const sent: Sent[] = [];
    const { bags, view } = probe(sent, first.queryClient);
    const rendered = render(view("ws-a"));
    await waitFor(() => {
      expect(bags.card.task.status).toBe("ready");
    });
    await act(async () => {
      onlineManager.setOnline(false);
      void bags.card.update({ priority: 2 });
      void bags.card.assign(["u"]);
      await tick();
    });

    await first.flushPersist();
    const stored = records.get("stapel-query:u1") as Persisted;
    expect(stored.state.mutations).toHaveLength(2);

    await first.setPersistUser("u2");
    first.queryClient.setQueryData(["of-u2"], 1);
    await first.flushPersist();
    const keysOf = (key: string) =>
      (records.get(key) as Persisted).state.queries.map((q) => q.queryKey[0]);
    expect(keysOf("stapel-query:u2")).toContain("of-u2");
    expect(keysOf("stapel-query:u1")).not.toContain("of-u2");
    rendered.unmount();

    // A reload: a new client restores the record and the network comes back.
    const second = createStapelQueryClient({ storage });
    await second.setPersistUser("u1");
    const restored = second.queryClient.getMutationCache().getAll();
    expect(restored).toHaveLength(2);
    sent.length = 0;
    onlineManager.setOnline(true);
    await second.queryClient.resumePausedMutations();
    expect(writesIn(sent)).toEqual([]);
    expect(restored.map((m) => m.state.status)).toEqual(["error", "error"]);
  });
});

describe("state kept by the board and not by the server", () => {
  it("filters do not follow into another workspace", async () => {
    const sent: Sent[] = [];
    const { bags, view } = probe(sent, testQueryClient());
    const rendered = render(view("ws-a"));
    await act(async () => {
      bags.board.setFilters({ assigneeId: "person-a", text: "x" });
      await tick();
    });
    sent.length = 0;
    rendered.rerender(view("ws-b"));
    await waitFor(() => {
      expect(bags.board.cards.status).toBe("ready");
    });
    expect(bags.board.filters).toEqual({});
    expect(sent.some((row) => row.url.includes("person-a"))).toBe(false);
    rendered.rerender(view("ws-a"));
    expect(bags.board.filters).toEqual({});
  });

  it("an open card does not follow into another workspace", async () => {
    setViewport(1280);
    const sent: Sent[] = [];
    const fetch = recording(sent);
    const queryClient = testQueryClient();
    const view = (scopeKey: string) => (
      <Harness fetch={fetch} queryClient={queryClient} runtime={{ scopeKey }}>
        <KanbanBoard boardId={BOARD_ID} />
      </Harness>
    );
    const rendered = render(view("ws-a"));
    fireEvent.click(await screen.findByText("Card one"));
    await screen.findByRole("dialog");
    sent.length = 0;
    rendered.rerender(view("ws-b"));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(sent.some((row) => row.url.endsWith(`tasks/${TASK_ID}`))).toBe(false);
  });
});

describe("ids typed into a URL", () => {
  it("moves a card opened by an upper-case id at once", async () => {
    setViewport(1280);
    const sent: Sent[] = [];
    const upper = `tasks/${TASK_ID.toUpperCase()}`;
    const answer = recording(sent, {
      [`${upper}/comments`]: [],
      [`${upper}/checklist`]: [],
      [upper]: task,
    });
    const fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      // The move never answers: only the optimistic placement can show it.
      if (String(input).endsWith("/move")) {
        void answer(input, init);
        return new Promise<Response>(() => undefined);
      }
      return answer(input, init);
    }) as typeof globalThis.fetch;
    render(
      <Harness fetch={fetch}>
        <KanbanBoard boardId={BOARD_ID} openTaskId={TASK_ID.toUpperCase()} />
      </Harness>
    );
    const select = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(select.querySelector('[data-testid="tasks-task-column"]')).not.toBeNull();
    });
    fireEvent.mouseDown(
      select.querySelector('[data-testid="tasks-task-column"] input') as Element
    );
    fireEvent.click(await screen.findByTitle("Done"));
    await waitFor(() => {
      expect(
        document
          .querySelector('[data-testid="tasks-column-done"]')
          ?.querySelector(`[data-testid="tasks-card-${TASK_ID}"]`)
      ).not.toBeNull();
    });
    await waitFor(() => {
      expect(writesIn(sent)).toEqual([`POST tasks/${TASK_ID}/move null`]);
    });
  });

  it("an edit refetches a board read by its upper-case UUID, once", async () => {
    const uuid = "0f8fad5b-d9cb-469f-a165-70867728950e";
    const row = { ...task, board_id: uuid };
    const sent: Sent[] = [];
    const queryClient = testQueryClient();
    let card = null as unknown as TaskBag;
    let board = null as unknown as BoardBag;
    function Probe(): null {
      board = useBoard(uuid.toUpperCase());
      card = useTask(TASK_ID);
      return null;
    }
    render(
      <Harness
        queryClient={queryClient}
        fetch={recording(sent, {
          [`boards/${uuid}/cards`]: cardsOf(uuid, row),
          [`boards/${uuid}`]: { id: uuid, name: "Launch", columns },
          [`tasks/${TASK_ID}`]: row,
        })}
      >
        <Probe />
      </Harness>
    );
    await waitFor(() => {
      expect(board.cards.status).toBe("ready");
      expect(card.task.status).toBe("ready");
    });
    expect(queryClient.getQueryData(tasksQueryKeys.cards(uuid))).toBeDefined();
    const reads = () => sent.filter((s) => s.url.endsWith("/cards")).length;
    const before = reads();
    await act(async () => {
      await card.update({ priority: 2 });
    });
    await waitFor(() => {
      expect(reads()).toBe(before + 1);
    });
  });
});
