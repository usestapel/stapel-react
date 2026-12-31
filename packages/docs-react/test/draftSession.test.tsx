/** Whose the unsaved text is, how long it is kept, and where: the session it
 * was typed in, the editor it was typed into, memory only. */
import { StrictMode } from "react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  I18nProvider,
  createI18n,
  createSessionManager,
  createStapelQueryClient,
  registerAuthSeam,
} from "@stapel/core";
import type { SessionManager } from "@stapel/core";
import { createDocsRuntime } from "../src/model/runtime.js";
import { stayOf } from "../src/model/drafts.js";
import { DocsProvider } from "../src/headless/DocsProvider.js";
import { DocEditor } from "../src/headless/DocEditor.js";
import type { DocEditorBag } from "../src/headless/DocEditor.js";
import { createMilkdownDocEditor } from "../src/editors/milkdown/index.js";
import { registerDocsI18n } from "../src/i18n/keys.js";

const docs = new Map<string, { text: string; seq: number }>();
const puts: { id: string; body: string; ifMatch: string }[] = [];
let gate: Promise<void> = Promise.resolve();
let headGate: Promise<void> = Promise.resolve();
let token: string | Promise<string> | null = null;

const doc = (id: string) => {
  let found = docs.get(id);
  if (!found) docs.set(id, (found = { text: id.toUpperCase(), seq: 1 }));
  return found;
};

function held(): [Promise<void>, () => void] {
  let release = (): void => {};
  return [new Promise<void>((resolve) => (release = resolve)), () => release()];
}

beforeEach(() => {
  docs.clear();
  puts.length = 0;
  gate = headGate = Promise.resolve();
  token = jwt("1");
  registerAuthSeam({ getToken: () => token, onAuthRefresh: () => Promise.resolve(null) });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const id = /documents\/([^/?]+)/.exec(String(url))?.[1] ?? "";
    const d = doc(id);
    if (init?.method === "PUT") {
      const ifMatch = (new Headers(init.headers).get("If-Match") ?? "").replace(/"/g, "");
      puts.push({ id, body: String(init.body), ifMatch });
      await gate;
      if (ifMatch !== String(d.seq)) return new Response("{}", { status: 409 });
      d.text = String(init.body);
      d.seq += 1;
      return Response.json({ head_seq: d.seq });
    }
    if (String(url).includes("/content")) {
      return new Response(d.text, {
        headers: { "X-Docs-Head-Seq": String(d.seq), "Content-Type": "text/plain" },
      });
    }
    await headGate;
    return Response.json({ id, type: "text", title: id, head_seq: d.seq });
  });
});

afterEach(() => {
  cleanup();
  registerAuthSeam(null);
  vi.unstubAllGlobals();
});

const plainClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

function setup(queryClient: QueryClient = plainClient()) {
  const runtime = createDocsRuntime({ baseUrl: "https://docs.stapel.test/d" });
  const i18n = createI18n({ locale: "en" });
  registerDocsI18n(i18n);
  const bags: Record<string, DocEditorBag> = {};
  const shell = (children: ReactNode): ReactElement => (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <DocsProvider runtime={runtime}>{children}</DocsProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  /** One editor per name; a name is `document` or `document/anything`. */
  const ui = (...names: string[]) =>
    shell(
      names.map((name) => (
        <DocEditor key={name} documentId={name.split("/")[0] ?? ""}>
          {(bag) => {
            bags[name] = bag;
            return null;
          }}
        </DocEditor>
      ))
    );
  const bag = (name: string): DocEditorBag => bags[name] as DocEditorBag;
  const shows = (name: string, text: string) =>
    waitFor(() => expect(bags[name]?.value).toBe(text));
  const type = (name: string, text: string) => act(() => bag(name).setValue(text));
  const save = (name: string) => act(async () => bag(name).save());
  return { queryClient, shell, ui, bag, shows, type, save };
}

function session(initialStatus: "authenticated" | "anonymous"): SessionManager {
  const manager = createSessionManager({
    initialStatus,
    doRefresh: () => Promise.resolve(null),
  });
  return manager;
}

const jwt = (user: string, serial = 0) =>
  `h.${btoa(JSON.stringify({ user_id: user, serial })).replace(/=+$/, "")}.s`;

describe("unsaved text ends with its session", () => {
  const ends: [string, "authenticated" | "anonymous", (m: SessionManager) => unknown][] = [
    ["a sign-out", "authenticated", (m) => m.logout()],
    ["a lost session", "authenticated", (m) => m.sessionLost("expired")],
    ["a guest signing in", "anonymous", (m) => m.markAuthenticated()],
  ];
  describe.each(ends)("%s", (_, status, end) => {
    it.each([
      ["left behind", false],
      ["in an open editor", true],
    ])("%s: the document opens with the server's text", async (_place, open) => {
      const manager = session(status);
      const page = setup();
      const view = render(page.ui("a"));
      await page.shows("a", "A");
      page.type("a", "unsaved");
      const before = page.bag("a");
      if (!open) view.rerender(page.ui());
      await act(async () => {
        await end(manager);
      });
      act(() => manager.markAuthenticated());
      view.rerender(page.ui("a"));
      await page.shows("a", "A");
      expect(page.bag("a").dirty).toBe(false);
      // A callback kept from before does nothing either.
      await act(async () => {
        before.save();
        before.overrideSave();
      });
      expect(puts).toEqual([]);
    });
  });

  it("follows the user id in the access token, not the token", async () => {
    token = jwt("1");
    const page = setup();
    const view = render(page.ui("a"));
    await page.shows("a", "A");
    page.type("a", "unsaved");
    view.rerender(page.ui());
    token = jwt("1", 2);
    view.rerender(page.ui("a"));
    await page.shows("a", "unsaved");
    token = jwt("2");
    await page.save("a");
    expect(puts).toEqual([]);
    view.rerender(page.ui("a"));
    await page.shows("a", "A");
  });

  it("does not send an override whose session ended while it read the head", async () => {
    const manager = session("authenticated");
    const page = setup();
    render(page.ui("a"));
    await page.shows("a", "A");
    page.type("a", "unsaved");
    const [wait, release] = held();
    headGate = wait;
    await act(async () => page.bag("a").overrideSave());
    await act(() => manager.logout());
    await act(async () => release());
    expect(puts).toEqual([]);
  });

  it("a save answered after the session ended leaves the next one's cache alone", async () => {
    const manager = session("authenticated");
    const page = setup();
    render(page.ui("a"));
    await page.shows("a", "A");
    page.type("a", "sent");
    const [wait, release] = held();
    gate = wait;
    await page.save("a");
    await act(() => manager.logout());
    const written = vi.spyOn(page.queryClient, "setQueryData");
    await act(async () => release());
    await waitFor(() => expect(doc("a").text).toBe("sent"));
    expect(written).not.toHaveBeenCalled();
  });

  it("a sign-out counts from its start, while other cleanup is still running", async () => {
    const manager = session("authenticated");
    const page = setup();
    render(page.ui("a"));
    await page.shows("a", "A");
    page.type("a", "unsaved");
    const [wait, release] = held();
    manager.registerLogoutHook(() => wait);
    let done!: Promise<void>;
    await act(async () => {
      done = manager.logout();
    });
    expect(manager.getStatus()).toBe("authenticated");
    await page.shows("a", "A");
    await act(async () => {
      release();
      await done;
    });
  });

  it("a session that settles for the first time ends nothing", async () => {
    const manager = createSessionManager({ doRefresh: () => Promise.resolve(null) });
    const { queryClient } = setup();
    const before = stayOf(queryClient);
    manager.markAuthenticated();
    expect(stayOf(queryClient)).toBe(before);
  });
});

describe("unsaved text stays in memory only", () => {
  function store() {
    const entries = new Map<string, unknown>();
    return {
      entries,
      get: (key: string) => Promise.resolve(entries.get(key)),
      // What IndexedDB does with a value.
      set: async (key: string, value: unknown) => {
        entries.set(key, structuredClone(value));
      },
      del: async (key: string) => {
        entries.delete(key);
      },
      keys: () => Promise.resolve([...entries.keys()]),
    };
  }

  it("the persisted cache is written and switched without it", async () => {
    const storage = store();
    const host = createStapelQueryClient({ storage, throttleMs: 1e6 });
    await host.setPersistUser("1");
    const page = setup(host.queryClient);
    const view = render(page.ui("a"));
    await page.shows("a", "A");
    page.type("a", "unsaved");
    await host.flushPersist();
    view.rerender(page.ui());
    await host.flushPersist();
    expect(JSON.stringify(host.queryClient.getQueryCache().getAll().map((q) => q.state))).not.toContain("unsaved");
    const stored = JSON.stringify([...storage.entries.values()]);
    expect(stored).toContain('"A"');
    expect(stored).not.toMatch(/unsaved|docs-drafts/);
    view.rerender(page.ui("a"));
    await page.shows("a", "unsaved");
    await host.setPersistUser("2");
    await host.flushPersist();
    expect([...storage.entries.keys()].some((key) => key.endsWith(":2"))).toBe(true);
  });

  it("resetting and refetching every query keeps the text being typed", async () => {
    const errors = vi.spyOn(console, "error");
    const page = setup();
    render(page.ui("a"));
    await page.shows("a", "A");
    page.type("a", "unsaved");
    await act(() => page.queryClient.resetQueries());
    await act(() => page.queryClient.refetchQueries());
    await page.shows("a", "unsaved");
    expect(page.bag("a").dirty).toBe(true);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("keeps nothing once the text is saved or typed back", async () => {
    const page = setup();
    const { left } = stayOf(page.queryClient);
    const view = render(page.ui("a"));
    await page.shows("a", "A");
    page.type("a", "one");
    view.rerender(page.ui());
    expect(left.size).toBe(1);
    view.rerender(page.ui("a"));
    await page.shows("a", "one");
    expect(left.size).toBe(0);
    page.type("a", "A");
    view.rerender(page.ui());
    expect(left.size).toBe(0);

    view.rerender(page.ui("a"));
    await page.shows("a", "A");
    page.type("a", "two");
    const [wait, release] = held();
    gate = wait;
    await page.save("a");
    view.rerender(page.ui());
    expect(left.size).toBe(1);
    await act(async () => release());
    await waitFor(() => expect(left.size).toBe(0));
    expect(doc("a").text).toBe("two");
  });
});

describe("text is kept for a reopening only where the token names the user", () => {
  const unnamed: [string, () => string | Promise<string> | null][] = [
    ["no token (cookie mode)", () => null],
    ["an opaque token", () => "opaque"],
    ["an async token", () => Promise.resolve(jwt("1"))],
    ["a JWT without a user id", () => `h.${btoa("{}")}.s`],
  ];

  it.each(unnamed)("%s: the document opens with the server's text", async (_, make) => {
    token = make();
    const page = setup();
    const view = render(page.ui("a"));
    await page.shows("a", "A");
    page.type("a", "unsaved");
    view.rerender(page.ui("a"));
    expect(page.bag("a").value).toBe("unsaved");
    view.rerender(page.ui());
    expect(stayOf(page.queryClient).left.size).toBe(0);
    view.rerender(page.ui("a"));
    await page.shows("a", "A");
    expect(page.bag("a").dirty).toBe(false);
  });

  it.each(unnamed)("%s: kept text waits for the token that names the user", async (_, make) => {
    const page = setup();
    const view = render(page.ui("a"));
    await page.shows("a", "A");
    page.type("a", "unsaved");
    view.rerender(page.ui());
    token = make();
    view.rerender(page.ui("a"));
    await page.shows("a", "A");
    view.rerender(page.ui());
    token = jwt("1", 2);
    view.rerender(page.ui("a"));
    await page.shows("a", "unsaved");
  });

  it("an open editor keeps its text without a token", async () => {
    token = null;
    const page = setup();
    render(<StrictMode>{page.ui("a")}</StrictMode>);
    await page.shows("a", "A");
    page.type("a", "unsaved");
    await act(() => page.queryClient.refetchQueries());
    expect(page.bag("a").value).toBe("unsaved");
  });
});

describe("a mounted editor owns its text", () => {
  it("two editors of one document: each saves what it shows", async () => {
    const page = setup();
    render(page.ui("a/one", "a/two"));
    await page.shows("a/two", "A");
    page.type("a/one", "one");
    page.type("a/two", "two");
    expect(page.bag("a/one").value).toBe("one");
    await page.save("a/one");
    await waitFor(() => expect(page.bag("a/one").dirty).toBe(false));
    expect(doc("a").text).toBe("one");
    await page.save("a/two");
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[1]).toMatchObject({ body: "two", ifMatch: "1" });
    expect(doc("a").text).toBe("one");
    expect(page.bag("a/two").value).toBe("two");
  });

  it("two rich editors, each seeded once: Save sends the text on its own screen", async () => {
    const made: Crepe[] = [];
    class Crepe {
      text: string;
      changed: (ctx: unknown, markdown: string) => void = () => undefined;
      constructor(options: { defaultValue: string }) {
        this.text = options.defaultValue;
        made.push(this);
      }
      on(install: (listener: unknown) => void): void {
        install({ markdownUpdated: (fn: Crepe["changed"]) => (this.changed = fn) });
      }
      create = () => Promise.resolve();
      destroy = () => undefined;
      type(more: string): void {
        this.text += more;
        this.changed({}, this.text);
      }
    }
    const Rich = createMilkdownDocEditor({
      loadPeer: () => Promise.resolve({ Crepe } as never),
    });
    const page = setup();
    let first!: DocEditorBag;
    render(
      page.shell(
        ["one", "two"].map((name) => (
          <DocEditor key={name} documentId="a">
            {(bag) => {
              if (name === "one") first = bag;
              return <Rich bag={bag} />;
            }}
          </DocEditor>
        ))
      )
    );
    await waitFor(() => expect(made).toHaveLength(2));
    act(() => made[0]?.type(" one"));
    act(() => made[1]?.type(" two"));
    await act(async () => first.save());
    await waitFor(() => expect(first.dirty).toBe(false));
    expect(doc("a").text).toBe("A one");
  });

  it("only one of two editors opening together takes the text left behind", async () => {
    const page = setup();
    const view = render(<StrictMode>{page.ui("a")}</StrictMode>);
    await page.shows("a", "A");
    page.type("a", "left");
    view.rerender(<StrictMode>{page.ui()}</StrictMode>);
    view.rerender(<StrictMode>{page.ui("a/one", "a/two")}</StrictMode>);
    await page.shows("a/two", "A");
    expect(page.bag("a/one").value).toBe("left");
    page.type("a/one", "more");
    expect(page.bag("a/two").value).toBe("A");
  });

  it("an editor replaced by another of the same document hands its text over", async () => {
    const page = setup();
    const view = render(page.ui("a/one"));
    await page.shows("a/one", "A");
    page.type("a/one", "unsaved");
    view.rerender(page.ui("a/two"));
    await page.shows("a/two", "unsaved");
  });

  it("a setValue kept from the first render does not undo a save", async () => {
    const page = setup();
    render(page.ui("a"));
    await page.shows("a", "A");
    const kept = page.bag("a").setValue;
    page.type("a", "one");
    await page.save("a");
    await waitFor(() => expect(page.bag("a").dirty).toBe(false));
    act(() => kept("two"));
    await page.save("a");
    await waitFor(() => expect(doc("a").text).toBe("two"));
  });
});
