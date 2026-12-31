/** A draft belongs to one document: changing `documentId` in place must never
 * show, or save, one document's text as another's. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  I18nProvider,
  createI18n,
  createSessionManager,
  registerAuthSeam,
} from "@stapel/core";
import type { ReactElement } from "react";
import { createDocsRuntime } from "../src/model/runtime.js";
import { DocsProvider } from "../src/headless/DocsProvider.js";
import { DocEditor } from "../src/headless/DocEditor.js";
import type { DocEditorBag } from "../src/headless/DocEditor.js";
import { DocSurface } from "../src/default/index.js";
import { registerDocsI18n } from "../src/i18n/keys.js";

// A token that names the user: what kept text needs to come back.
beforeEach(() => {
  const token = `h.${btoa(JSON.stringify({ user_id: "1" }))}.s`;
  registerAuthSeam({ getToken: () => token, onAuthRefresh: () => Promise.resolve(null) });
});

afterEach(() => {
  registerAuthSeam(null);
  cleanup();
  vi.unstubAllGlobals();
});

interface Put {
  readonly id: string;
  readonly body: string;
  readonly ifMatch: string | null;
}

function backend() {
  const docs = new Map<string, { text: string; seq: number }>();
  const doc = (id: string) => {
    let found = docs.get(id);
    if (!found) docs.set(id, (found = { text: id.toUpperCase(), seq: 1 }));
    return found;
  };
  const puts: Put[] = [];
  let gate: Promise<void> = Promise.resolve();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const id = /documents\/([^/?]+)/.exec(String(url))?.[1] ?? "";
    const d = doc(id);
    if (init?.method === "PUT") {
      const ifMatch = new Headers(init.headers).get("If-Match");
      puts.push({ id, body: String(init.body), ifMatch });
      await gate;
      if (ifMatch?.replace(/"/g, "") !== String(d.seq)) {
        return new Response("{}", { status: 409 });
      }
      d.text = String(init.body);
      d.seq += 1;
      return Response.json({ head_seq: d.seq });
    }
    if (String(url).includes("/content")) {
      return new Response(d.text, {
        headers: { "X-Docs-Head-Seq": String(d.seq), "Content-Type": "text/plain" },
      });
    }
    return Response.json({
      id,
      workspace_id: "w",
      type: "text",
      title: id,
      editor_hint: "text",
      collab: "snapshot",
      head_seq: d.seq,
    });
  });
  return {
    puts,
    doc,
    /** Hold every PUT until the returned release is called. */
    hold(): () => void {
      let release = (): void => {};
      gate = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
  };
}

type Surface = "headless" | "skin";

function mount(surface: Surface) {
  const runtime = createDocsRuntime({ baseUrl: "https://docs.stapel.test/d" });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const i18n = createI18n({ locale: "en" });
  registerDocsI18n(i18n);
  let bag!: DocEditorBag;
  const ui = (id: string): ReactElement => (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <DocsProvider runtime={runtime}>
          {surface === "skin" ? (
            <DocSurface documentId={id} />
          ) : (
            <DocEditor documentId={id}>
              {(b) => {
                bag = b;
                return (
                  <textarea
                    value={b.value}
                    onChange={(event) => b.setValue(event.target.value)}
                  />
                );
              }}
            </DocEditor>
          )}
        </DocsProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  const view = render(ui("b"));
  const area = () => view.container.querySelector("textarea");
  const saveButton = () =>
    [...view.container.querySelectorAll("button")].find((button) =>
      /sav/i.test(button.textContent ?? "")
    ) as HTMLButtonElement;
  return {
    queryClient,
    area,
    go: (id: string) => view.rerender(ui(id)),
    shows: (text: string) => waitFor(() => expect(area()?.value).toBe(text)),
    type: (text: string) => fireEvent.change(area() as HTMLTextAreaElement, { target: { value: text } }),
    dirty: () =>
      surface === "skin"
        ? view.queryByTestId("docs-editor-dirty") !== null
        : bag.dirty,
    save: () =>
      act(async () => {
        if (surface === "skin") fireEvent.click(saveButton());
        else bag.save();
      }),
    bag: () => bag,
  };
}

describe.each<Surface>(["headless", "skin"])("draft per document (%s)", (surface) => {
  it.each([
    ["cached", true],
    ["uncached", false],
  ])("keeps a's text out of b (%s b), and brings it back for a", async (_, cached) => {
    const server = backend();
    const page = mount(surface);
    await page.shows("B");
    if (!cached) page.queryClient.removeQueries();
    page.go("a");
    await page.shows("A");
    page.type("draft of a");
    page.go("b");
    await page.shows("B");
    expect(page.dirty()).toBe(false);
    await page.save();
    // Headless `save()` on a clean editor still PUTs b's own text.
    expect(server.puts.filter((p) => p.body !== "B")).toEqual([]);
    server.puts.length = 0;

    if (!cached) page.queryClient.removeQueries({ queryKey: ["docs"] });
    page.go("a");
    await page.shows("draft of a");
    expect(page.dirty()).toBe(true);
    await page.save();
    await waitFor(() => expect(page.dirty()).toBe(false));
    expect(server.puts.map((p) => [p.id, p.body])).toEqual([["a", "draft of a"]]);
    page.go("b");
    await page.shows("B");
    page.go("a");
    await page.shows("draft of a");
    expect(page.dirty()).toBe(false);
  });

  it("finishes a save under way for a, keeping what was typed after it", async () => {
    const server = backend();
    const page = mount(surface);
    await page.shows("B");
    page.go("a");
    await page.shows("A");
    page.type("sent");
    const release = server.hold();
    await page.save();
    page.type("sent and more");
    page.go("b");
    await page.shows("B");
    page.type("draft of b");
    await act(async () => release());
    await waitFor(() => expect(server.doc("a").text).toBe("sent"));
    expect(page.area()?.value).toBe("draft of b");
    page.go("a");
    await page.shows("sent and more");
    expect(page.dirty()).toBe(true);
    await page.save();
    await waitFor(() => expect(server.doc("a").text).toBe("sent and more"));
    expect(server.doc("b").text).toBe("B");
  });

  it("does not move a kept draft onto a head somebody else saved", async () => {
    const server = backend();
    const page = mount(surface);
    await page.shows("B");
    page.go("a");
    await page.shows("A");
    page.type("mine");
    page.go("b");
    await page.shows("B");
    Object.assign(server.doc("a"), { text: "theirs", seq: 2 });
    await act(() => page.queryClient.invalidateQueries());
    page.go("a");
    await page.shows("mine");
    await act(() => page.queryClient.invalidateQueries());
    await page.save();
    await waitFor(() => expect(server.puts).toHaveLength(1));
    expect(server.puts[0]?.ifMatch?.replace(/"/g, "")).toBe("1");
    expect(server.doc("a").text).toBe("theirs");
  });

  it("does not remount while typing", async () => {
    backend();
    const page = mount(surface);
    await page.shows("B");
    const before = page.area();
    page.type("B1");
    page.type("B12");
    expect(page.area()).toBe(before);
  });

  it("starts from the server's text after a sign-out", async () => {
    const manager = createSessionManager({
      initialStatus: "authenticated",
      doRefresh: () => Promise.resolve(null),
    });
    const server = backend();
    const page = mount(surface);
    await page.shows("B");
    page.go("a");
    await page.shows("A");
    page.type("unsaved");
    await act(() => manager.logout());
    await page.shows("A");
    expect(page.dirty()).toBe(false);
    page.go("b");
    act(() => manager.markAuthenticated());
    page.go("a");
    await page.shows("A");
    expect(page.dirty()).toBe(false);
    expect(server.puts).toEqual([]);
  });

  it("forgets drafts when the host clears the query cache", async () => {
    backend();
    const page = mount(surface);
    await page.shows("B");
    page.go("a");
    await page.shows("A");
    page.type("first account");
    page.go("b");
    await page.shows("B");
    act(() => page.queryClient.clear());
    page.go("a");
    await page.shows("A");
  });
});
