/**
 * Scenarios against a server that keeps state, with stapel-tasks 0.5 PATCH
 * semantics: an explicit `null` clears, an absent field is left alone. Every
 * write waits until the test answers it, one by one, in any order.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import type { ReactElement, ReactNode } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { registerAuthSeam } from "@stapel/core";
import type { AuthSeam } from "@stapel/core";
import { useTask } from "../src/index.js";
import type { CreateTasksRuntimeOptions } from "../src/index.js";
import { TaskSheet } from "../src/default/index.js";
import { Harness, setViewport, testQueryClient } from "./helpers.js";

const DESKTOP = 1280;
const REFUSED = "error.400.tasks_invalid_assignees";
const DUE = "2026-09-02T00:00:00Z";
const key = (id: string) => ["tasks", "task", id] as const;

function card(id: string, priority: number): Record<string, unknown> {
  return {
    id,
    board_id: "b",
    column: "todo",
    category: "backlog",
    position: "1",
    title: `Card ${id}`,
    description: "Two paragraphs.",
    creator_id: null,
    assignee_ids: [],
    priority,
    due_at: DUE,
    blocked_by_ids: [],
    features: {},
    completed_at: null,
    is_archived: false,
    checklist: [],
    created_at: "2026-08-01T09:00:00Z",
  };
}

interface Write {
  readonly method: string;
  readonly path: string;
  readonly body: Record<string, unknown>;
  answered: boolean;
  readonly ok: () => Promise<void>;
  readonly refuse: (code?: string) => Promise<void>;
  /** Answers 403 with a step-up challenge. */
  readonly challenge: () => Promise<void>;
}

function server() {
  const rows: Record<string, Record<string, unknown>> = {
    A: card("A", 3),
    B: card("B", 4),
  };
  const writes: Write[] = [];
  const reads: (() => void)[] = [];
  const control = { holdReads: false };
  const answer = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

  const fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? "GET";
    const path = url.slice(url.indexOf("tasks/api/v1/") + "tasks/api/v1/".length);
    const id = path.split("/")[1] ?? "";
    const row = rows[id] ?? {};
    if (method === "GET") {
      if (path.endsWith("/comments") || path.endsWith("/checklist")) {
        return Promise.resolve(
          answer(
            path.endsWith("/checklist")
              ? [{ id: "s1", text: "Ask legal", state: "pending", order: 0 }]
              : []
          )
        );
      }
      // The snapshot is taken when the read is made, not when it is answered.
      const snapshot = { ...row };
      if (!control.holdReads) return Promise.resolve(answer(snapshot));
      return new Promise<Response>((resolve) => {
        reads.push(() => resolve(answer(snapshot)));
      });
    }
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    return new Promise<Response>((resolve, reject) => {
      // Like a real fetch: an aborted signal ends the request, sent or not.
      const signal = init?.signal;
      if (signal?.aborted === true) reject(signal.reason as Error);
      signal?.addEventListener("abort", () => {
        reject(signal.reason as Error);
      });
      const write: Write = {
        method,
        path,
        body,
        answered: false,
        ok: async () => {
          write.answered = true;
          Object.assign(row, body);
          resolve(answer({ ...row }));
          await settle();
        },
        challenge: async () => {
          write.answered = true;
          resolve(answer({ verification: { challenge_id: "c1" } }, 403));
          await settle();
        },
        refuse: async (code = "error.500.internal") => {
          write.answered = true;
          resolve(answer({ localizable_error: code, error: "refused" }, 400));
          await settle();
        },
      };
      writes.push(write);
    });
  }) as typeof globalThis.fetch;

  /** The n-th write on the wire, once it is there. */
  const write = async (n: number): Promise<Write> => {
    await waitFor(() => {
      expect(writes.length).toBeGreaterThan(n);
    });
    return writes[n] as Write;
  };
  const releaseReads = async (): Promise<void> => {
    control.holdReads = false;
    reads.splice(0).forEach((release) => release());
    await settle();
  };
  return { fetch, rows, writes, write, control, releaseReads, settle };
}

type Server = ReturnType<typeof server>;

function hook(
  fake: Server,
  client: QueryClient = testQueryClient(),
  runtime: Partial<CreateTasksRuntimeOptions> = {}
) {
  const rendered = renderHook(
    (props: { id: string | undefined }) => useTask(props.id),
    {
      initialProps: { id: "A" as string | undefined },
      wrapper: (props: { children: ReactNode }): ReactElement => (
        <Harness fetch={fake.fetch} queryClient={client} runtime={runtime}>
          {props.children}
        </Harness>
      ),
    }
  );
  const row = (id: string) =>
    client.getQueryData<Record<string, unknown>>(key(id));
  const loaded = () =>
    waitFor(() => {
      expect(rendered.result.current.task.status).toBe("ready");
    });
  const edit = (run: () => Promise<unknown>) =>
    act(async () => {
      run().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  return { ...rendered, client, row, loaded, edit };
}

function sheet(
  fake: Server,
  options: {
    locale?: string;
    runtime?: Partial<CreateTasksRuntimeOptions>;
    client?: QueryClient;
    onClose?: () => void;
  } = {}
) {
  setViewport(DESKTOP);
  const client = options.client ?? testQueryClient();
  const node = (id: string): ReactElement => (
    <Harness
      fetch={fake.fetch}
      queryClient={client}
      {...(options.locale !== undefined ? { locale: options.locale } : {})}
      {...(options.runtime !== undefined ? { runtime: options.runtime } : {})}
    >
      <TaskSheet open taskId={id} onClose={options.onClose ?? (() => undefined)} />
    </Harness>
  );
  const rendered = render(node("A"));
  return { client, show: (id: string) => rendered.rerender(node(id)) };
}

const dueInput = async () =>
  (await screen.findByTestId("tasks-task-due")) as HTMLInputElement;

const picker: Partial<CreateTasksRuntimeOptions> = {
  userPicker: {
    render: (props) => (
      <button
        type="button"
        data-testid="pick"
        onClick={() => {
          props.onChange(["u-unknown"]);
        }}
      />
    ),
  },
};

afterEach(() => {
  cleanup();
  registerAuthSeam(null);
});

const LIMIT = 300;
const pause = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

describe("useTask — clearing priority and due date", () => {
  it.each(["priority", "due_at"] as const)(
    "%s: null goes on the wire, shows at once and survives a refetch",
    async (field) => {
      const fake = server();
      const card = hook(fake);
      await card.loaded();
      await card.edit(() => card.result.current.update({ [field]: null }));
      expect(card.row("A")?.[field]).toBeNull();
      expect((await fake.write(0)).body).toEqual({ [field]: null });
      await (await fake.write(0)).ok();
      await act(async () => {
        card.result.current.refetch();
      });
      await fake.settle();
      expect(card.row("A")?.[field]).toBeNull();
    }
  );

  it("a refused PATCH puts the old value back", async () => {
    const fake = server();
    const card = hook(fake);
    await card.loaded();
    await card.edit(() => card.result.current.update({ priority: null }));
    expect(card.row("A")?.priority).toBeNull();
    await (await fake.write(0)).refuse();
    expect(card.row("A")?.priority).toBe(3);
    expect(card.result.current.fieldErrors.priority).toBeTruthy();
  });
});

describe("useTask — two edits of one card", () => {
  async function two(
    first: Record<string, unknown>,
    second: Record<string, unknown>
  ) {
    const fake = server();
    const card = hook(fake);
    await card.loaded();
    await card.edit(() => card.result.current.update(first));
    await card.edit(() => card.result.current.update(second));
    return { fake, card };
  }

  it("answers cannot overtake each other; the newer value stays", async () => {
    const { fake, card } = await two({ priority: 1 }, { priority: 2 });
    // Newest first, as far as the wire allows it.
    if (fake.writes.length > 1) await (await fake.write(1)).ok();
    await (await fake.write(0)).ok();
    if (!(await fake.write(1)).answered) await (await fake.write(1)).ok();
    expect(card.row("A")?.priority).toBe(2);
    expect(fake.rows.A?.priority).toBe(2);
  });

  it("a refused first edit leaves the pending second on screen", async () => {
    const { fake, card } = await two({ priority: 1 }, { priority: 2 });
    fake.control.holdReads = true;
    await (await fake.write(0)).refuse();
    expect(card.row("A")?.priority).toBe(2);
    await (await fake.write(1)).ok();
    await fake.releaseReads();
    expect(card.row("A")?.priority).toBe(2);
  });

  it("two refusals leave what the server holds, before any refetch", async () => {
    const { fake, card } = await two({ priority: 1 }, { priority: 2 });
    fake.control.holdReads = true;
    await (await fake.write(0)).refuse();
    await (await fake.write(1)).refuse();
    expect(card.row("A")?.priority).toBe(3);
  });

  it("a read made after a refusal cannot undo a later edit of another field", async () => {
    const { fake, card } = await two({ priority: 1 }, { due_at: null });
    fake.control.holdReads = true;
    await (await fake.write(0)).refuse();
    await (await fake.write(1)).ok();
    await fake.releaseReads();
    expect(card.row("A")?.due_at).toBeNull();
    expect(card.row("A")?.priority).toBe(3);
  });

  it("a refused field stays reported while another one saves", async () => {
    const { fake, card } = await two({ priority: 1 }, { due_at: null });
    await (await fake.write(0)).refuse();
    await (await fake.write(1)).ok();
    expect(card.result.current.fieldErrors.priority).toBeTruthy();
    expect(card.result.current.updateError).toBeTruthy();
    expect(card.result.current.fieldErrors.due_at).toBeUndefined();
  });
});

describe("useTask — the card changes while a PATCH is in flight", () => {
  async function clearedOnA() {
    const fake = server();
    const card = hook(fake);
    await card.loaded();
    await card.edit(() => card.result.current.update({ priority: null }));
    return { fake, card };
  }

  async function switchToB(card: Awaited<ReturnType<typeof clearedOnA>>["card"]) {
    card.rerender({ id: "B" });
    await card.loaded();
  }

  it("closed, then refused: A gets its value back and is re-read", async () => {
    const { fake, card } = await clearedOnA();
    card.rerender({ id: undefined });
    await (await fake.write(0)).refuse();
    expect(card.row("A")?.priority).toBe(3);
    expect(card.client.getQueryState(key("A"))?.isInvalidated).toBe(true);
  });

  it("switched to B, then refused: B is untouched and shows no error", async () => {
    const { fake, card } = await clearedOnA();
    await switchToB(card);
    await (await fake.write(0)).refuse();
    expect(card.row("B")?.priority).toBe(4);
    expect(card.row("A")?.priority).toBe(3);
    expect(card.result.current.updateError).toBeNull();
  });

  it("switched to B, then accepted: B stays B and is edited as B", async () => {
    const { fake, card } = await clearedOnA();
    await switchToB(card);
    await (await fake.write(0)).ok();
    expect(card.row("B")?.id).toBe("B");
    expect(card.row("B")?.priority).toBe(4);
    await card.edit(() => card.result.current.update({ priority: 1 }));
    expect((await fake.write(1)).path).toBe("tasks/B");
  });

  it("a second edit of A still queued at the switch is sent to A", async () => {
    const { fake, card } = await clearedOnA();
    await card.edit(() => card.result.current.update({ due_at: null }));
    await switchToB(card);
    await (await fake.write(0)).ok();
    expect((await fake.write(1)).path).toBe("tasks/A");
  });

  it("an assignment of A refused after the switch is not reported on B", async () => {
    const fake = server();
    const card = hook(fake);
    await card.loaded();
    await card.edit(() => card.result.current.assign(["u-unknown"]));
    await switchToB(card);
    await (await fake.write(0)).refuse(REFUSED);
    expect(card.result.current.assignError).toBeNull();
  });
});

describe("<TaskSheet> — clearing priority and due date", () => {
  it("the due date clears at once and stays empty when reopened on the same cache", async () => {
    const fake = server();
    const first = sheet(fake);
    expect((await dueInput()).value).toBe("2026-09-02");
    fireEvent.click(await screen.findByTestId("tasks-task-due-clear"));
    await waitFor(async () => {
      expect((await dueInput()).value).toBe("");
    });
    await (await fake.write(0)).ok();
    expect(fake.writes.map((write) => write.body)).toEqual([{ due_at: null }]);
    cleanup();
    fake.control.holdReads = true;
    sheet(fake, { client: first.client });
    expect((await dueInput()).value).toBe("");
  });

  it("the priority clears at once and stays cleared when reopened on the same cache", async () => {
    const fake = server();
    const first = sheet(fake);
    await dueInput();
    fireEvent.mouseDown(screen.getByTestId("tasks-task-priority-clear"));
    await waitFor(() => {
      expect(screen.getByTestId("tasks-task-priority").textContent).toContain("No priority");
    });
    await (await fake.write(0)).ok();
    expect(fake.writes.map((write) => write.body)).toEqual([{ priority: null }]);
    cleanup();
    fake.control.holdReads = true;
    sheet(fake, { client: first.client });
    await dueInput();
    expect(screen.getByTestId("tasks-task-priority").textContent).toContain(
      "No priority"
    );
  });

  it.each([
    ["en", "Clear due date", "Clear priority"],
    ["ru", "Убрать срок", "Убрать приоритет"],
    ["es", "Quitar la fecha límite", "Quitar la prioridad"],
  ])("both clear controls are named in %s and declare their outcome", async (locale, due, priority) => {
    sheet(server(), { locale });
    await dueInput();
    for (const [testId, name] of [
      ["tasks-task-due-clear", due],
      ["tasks-task-priority-clear", priority],
    ] as const) {
      const control = screen.getByTestId(testId);
      expect(control.getAttribute("aria-label")).toBe(name);
      expect(control.getAttribute("data-analytics")).toBe("none");
      expect(control.getAttribute("data-analytics-reason")).toBeTruthy();
    }
  });
});

describe("<TaskSheet> — typing a date", () => {
  function badInput(input: HTMLInputElement, value: boolean): void {
    Object.defineProperty(input, "validity", {
      configurable: true,
      value: { badInput: value },
    });
  }

  it("a half-typed date saves nothing, on typing or on blur", async () => {
    const fake = server();
    sheet(fake);
    const input = await dueInput();
    badInput(input, true);
    fireEvent.change(input, { target: { value: "" } });
    await fake.settle();
    expect(fake.writes).toHaveLength(0);
    fireEvent.blur(input);
    await fake.settle();
    expect(fake.writes).toHaveLength(0);
    expect(input.value).toBe("2026-09-02");
  });

  it("typing a year saves once, on blur", async () => {
    const fake = server();
    sheet(fake);
    const input = await dueInput();
    for (const value of ["0002-09-02", "0020-09-02", "2027-09-02"]) {
      fireEvent.change(input, { target: { value } });
    }
    await fake.settle();
    expect(fake.writes).toHaveLength(0);
    fireEvent.blur(input);
    expect((await fake.write(0)).body).toEqual({ due_at: "2027-09-02T00:00:00Z" });
    await fake.settle();
    expect(fake.writes).toHaveLength(1);
  });

  it("Enter saves, and an emptied field saves null", async () => {
    const fake = server();
    sheet(fake);
    const input = await dueInput();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 13 });
    expect((await fake.write(0)).body).toEqual({ due_at: null });
  });
});

describe("<TaskSheet> — refusals are said where they happened", () => {
  it("priority refused while the due date saves: the priority says so", async () => {
    const fake = server();
    sheet(fake);
    await dueInput();
    fireEvent.mouseDown(screen.getByTestId("tasks-task-priority-clear"));
    await fake.write(0);
    fireEvent.click(screen.getByTestId("tasks-task-due-clear"));
    await (await fake.write(0)).refuse();
    await (await fake.write(1)).ok();
    expect(await screen.findByTestId("tasks-task-error-priority")).toBeTruthy();
    expect(screen.queryByTestId("tasks-task-error-due_at")).toBeNull();
  });

  it.each([
    ["en", "One or more users cannot be assigned to this card"],
    ["ru", "Одного или нескольких пользователей нельзя назначить на эту карточку"],
    ["es", "Uno o varios usuarios no se pueden asignar a esta tarjeta"],
  ])("a refused assignee says why in %s", async (locale, sentence) => {
    const fake = server();
    sheet(fake, { locale, runtime: picker });
    fireEvent.click(await screen.findByTestId("pick"));
    await (await fake.write(0)).refuse(REFUSED);
    const alert = await screen.findByTestId("tasks-task-error-assignee_ids");
    expect(alert.textContent).toContain(sentence);
  });

  it("a refused archive keeps the sheet open and says so", async () => {
    const fake = server();
    let closed = 0;
    sheet(fake, {
      onClose: () => {
        closed += 1;
      },
    });
    fireEvent.click(await screen.findByTestId("tasks-task-archive"));
    await waitFor(() => {
      expect(screen.getAllByText("Archive card").length).toBeGreaterThan(1);
    });
    const buttons = screen.getAllByText("Archive card");
    fireEvent.click(buttons[buttons.length - 1] as HTMLElement);
    await (await fake.write(0)).refuse();
    expect(await screen.findByTestId("tasks-task-archive-error")).toBeTruthy();
    expect(closed).toBe(0);
  });

  it("a refused step change and a refused new step are reported and handled", async () => {
    const fake = server();
    sheet(fake);
    fireEvent.click(await screen.findByTestId("tasks-step-check-s1"));
    await (await fake.write(0)).refuse();
    expect(await screen.findByTestId("tasks-checklist-error")).toBeTruthy();
    fireEvent.change(screen.getByTestId("tasks-checklist-input"), {
      target: { value: "Call them" },
    });
    fireEvent.click(screen.getByTestId("tasks-checklist-add"));
    await (await fake.write(1)).refuse();
    expect(await screen.findByTestId("tasks-checklist-error")).toBeTruthy();
  });
});

describe("a hung write", () => {
  it("is refused after the limit, and the next write of the card goes out", async () => {
    const fake = server();
    const card = hook(fake, testQueryClient(), { writeTimeoutMs: LIMIT });
    await card.loaded();
    await card.edit(() => card.result.current.update({ priority: null }));
    await card.edit(() => card.result.current.update({ due_at: null }));
    expect(fake.writes).toHaveLength(1);
    expect(card.result.current.savingFields).toEqual(["priority", "due_at"]);
    expect((await fake.write(1)).body).toEqual({ due_at: null });
    await (await fake.write(1)).ok();
    expect(card.result.current.fieldErrors.priority).toBeTruthy();
    expect(card.row("A")?.priority).toBe(3);
    expect(fake.rows.A?.due_at).toBeNull();
    expect(card.result.current.savingFields).toEqual([]);
  });

  it("an assignment is bounded too", async () => {
    const fake = server();
    const card = hook(fake, testQueryClient(), { writeTimeoutMs: LIMIT });
    await card.loaded();
    await card.edit(() => card.result.current.assign(["u1"]));
    await pause(LIMIT * 2);
    expect(card.result.current.assignError).toBeTruthy();
  });

  it("a slow identity confirmation does not cut the retry", async () => {
    registerAuthSeam({
      getToken: () => null,
      onAuthRefresh: () => Promise.resolve(null),
      onVerificationChallenge: async () => {
        await new Promise((resolve) => setTimeout(resolve, LIMIT * 2));
        return { retry: true, token: "proof" };
      },
    } as AuthSeam);
    const fake = server();
    const card = hook(fake, testQueryClient(), { writeTimeoutMs: LIMIT });
    await card.loaded();
    await card.edit(() => card.result.current.update({ priority: 1 }));
    await (await fake.write(0)).challenge();
    await (await fake.write(1)).ok();
    expect(card.result.current.fieldErrors.priority).toBeUndefined();
    expect(card.row("A")?.priority).toBe(1);
  });

  it.each([
    ["en", "Saving…", "Could not reach the server"],
    ["ru", "Сохраняем…", "Не удалось связаться с сервером"],
    ["es", "Guardando…", "servidor"],
  ])("the sheet says it is saving, then why it stopped (%s)", async (locale, saving, failed) => {
    const fake = server();
    sheet(fake, { locale, runtime: { writeTimeoutMs: LIMIT } });
    await dueInput();
    fireEvent.click(screen.getByTestId("tasks-task-due-clear"));
    const status = await screen.findByTestId("tasks-task-saving-due_at");
    expect(status.textContent).toBe(saving);
    expect(status.closest('[role="status"]')).toBeTruthy();
    expect(status.closest("label")).toBeNull();
    const alert = await screen.findByTestId("tasks-task-error-due_at");
    expect(alert.textContent).toContain(failed);
    expect(screen.queryByTestId("tasks-task-saving-due_at")).toBeNull();
  });
});

describe("<TaskSheet> — closing with a date draft", () => {
  function Closable(props: { fake: Server }): ReactElement {
    const [open, setOpen] = useState(true);
    return (
      <Harness fetch={props.fake.fetch} queryClient={client}>
        <TaskSheet
          open={open}
          {...(open ? { taskId: "A" } : {})}
          onClose={() => {
            setOpen(false);
          }}
        />
      </Harness>
    );
  }
  let client = testQueryClient();

  async function typed(value: string, badInput = false) {
    client = testQueryClient();
    setViewport(DESKTOP);
    const fake = server();
    render(<Closable fake={fake} />);
    const input = await dueInput();
    Object.defineProperty(input, "validity", {
      configurable: true,
      value: { badInput },
    });
    fireEvent.change(input, { target: { value } });
    return { fake, input };
  }

  const escape = (input: HTMLElement) => {
    fireEvent.keyDown(input, { key: "Escape", keyCode: 27, which: 27 });
  };

  it("Escape saves the picked date", async () => {
    const { fake, input } = await typed("2027-01-15");
    escape(input);
    await waitFor(() => {
      expect(screen.queryByTestId("tasks-task-due")).toBeNull();
    });
    expect((await fake.write(0)).body).toEqual({ due_at: "2027-01-15T00:00:00Z" });
    await (await fake.write(0)).ok();
    expect(fake.writes).toHaveLength(1);
  });

  it("Escape over a half-typed date saves nothing", async () => {
    const { fake, input } = await typed("", true);
    escape(input);
    await waitFor(() => {
      expect(screen.queryByTestId("tasks-task-due")).toBeNull();
    });
    await fake.settle();
    expect(fake.writes.map((write) => write.body)).toEqual([]);
  });

  it("a blur followed by the close saves once", async () => {
    const { fake, input } = await typed("2027-01-15");
    fireEvent.blur(input);
    escape(input);
    await fake.write(0);
    await (await fake.write(0)).ok();
    expect(fake.writes).toHaveLength(1);
  });
});

describe("<TaskSheet> — the priority from the keyboard", () => {
  it("choosing No priority sends null", async () => {
    const fake = server();
    sheet(fake);
    await dueInput();
    const box = screen
      .getByTestId("tasks-task-priority")
      .querySelector("input") as HTMLInputElement;
    const press = (key: string, keyCode: number) => {
      fireEvent.keyDown(box, { key, keyCode, which: keyCode });
      fireEvent.keyUp(box, { key, keyCode, which: keyCode });
    };
    press("Enter", 13);
    await screen.findAllByTestId("tasks-task-priority-none");
    for (let step = 0; step < 3; step += 1) press("ArrowUp", 38);
    press("Enter", 13);
    expect((await fake.write(0)).body).toEqual({ priority: null });
    const [option] = screen.getAllByTestId("tasks-task-priority-none");
    expect(option?.getAttribute("data-analytics")).toBe("none");
  });
});

describe("<TaskSheet> — what belongs to a field's label", () => {
  it.each(["priority", "due_at"])("the %s refusal is outside it", async (field) => {
    const fake = server();
    sheet(fake);
    await dueInput();
    if (field === "priority") {
      fireEvent.mouseDown(screen.getByTestId("tasks-task-priority-clear"));
    } else {
      fireEvent.click(screen.getByTestId("tasks-task-due-clear"));
    }
    await (await fake.write(0)).refuse();
    const alert = await screen.findByTestId(`tasks-task-error-${field}`);
    expect(alert.closest("label")).toBeNull();
  });
});
