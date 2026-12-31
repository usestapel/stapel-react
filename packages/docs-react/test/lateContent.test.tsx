/**
 * The engine can be ready before the content is. The default chrome shows a
 * skeleton in the surface's place while the content loads, so a mount effect
 * that only waits for the engine finds no host element and never runs again.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse, delay } from "msw";
import { setupServer } from "msw/node";
import { act, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EditorView } from "@codemirror/view";
import { I18nProvider, createI18n } from "@stapel/core";
import { createDocsRuntime } from "../src/model/runtime.js";
import { DocsProvider } from "../src/headless/DocsProvider.js";
import { DocEditor } from "../src/headless/DocEditor.js";
import type { DocEditorBag } from "../src/headless/DocEditor.js";
import { registerDocsI18n } from "../src/i18n/keys.js";
import type { DocEditorComponent } from "../src/editors/registry.js";
import {
  createCodeMirrorDocEditor,
  loadCodeMirror,
} from "../src/editors/codemirror/index.js";
import { createCollabDocEditor } from "../src/editors/collab/index.js";
import { EditorChrome } from "../src/default/editors.js";
import * as Y from "yjs";
import { yCollab } from "y-codemirror.next";
import type { CollabPeersLoader } from "../src/editors/collab/index.js";
import { CONTENT_KEY } from "../src/editors/collab/session.js";
import type { YjsModule } from "../src/editors/collab/yjsPeer.js";

const BASE = "https://docs.stapel.test/docs/api/v1";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function mount(Editor: DocEditorComponent): { bag: () => DocEditorBag } {
  const runtime = createDocsRuntime({ baseUrl: BASE });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const i18n = createI18n({ locale: "en" });
  registerDocsI18n(i18n);
  let latest: DocEditorBag | null = null;
  render(
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <DocsProvider runtime={runtime}>
          <DocEditor documentId="d-1">
            {(bag) => {
              latest = bag;
              return <Editor bag={bag} />;
            }}
          </DocEditor>
        </DocsProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
  return {
    bag: () => {
      if (latest === null) throw new Error("bag not rendered yet");
      return latest;
    },
  };
}

function view(): EditorView {
  const content = document.querySelector<HTMLElement>(".cm-content");
  const found = content === null ? null : EditorView.findFromDOM(content);
  if (found === null) throw new Error("no editor view");
  return found;
}

describe("content that arrives after the engine", () => {
  it("CodeMirror still mounts, holding the text", async () => {
    const modules = await loadCodeMirror();
    server.use(
      http.get(`${BASE}/documents/d-1/content`, async () => {
        await delay(200);
        return HttpResponse.text("hello", { headers: { "X-Docs-Head-Seq": "1" } });
      })
    );
    mount(
      createCodeMirrorDocEditor({
        wrap: EditorChrome,
        loadPeer: () => Promise.resolve(modules),
      })
    );
    await waitFor(() => expect(view().state.doc.toString()).toBe("hello"));
  });

  it("a refetch while the user types keeps the view, the text and the cursor", async () => {
    let reads = 0;
    server.use(
      http.get(`${BASE}/documents/d-1/content`, async () => {
        reads += 1;
        await delay(50);
        return HttpResponse.text("hello", { headers: { "X-Docs-Head-Seq": "1" } });
      })
    );
    const { bag } = mount(createCodeMirrorDocEditor({ wrap: EditorChrome }));
    await waitFor(() => expect(view().state.doc.toString()).toBe("hello"));
    const before = view();
    act(() => {
      before.dispatch({ changes: { from: 0, insert: "typed " }, selection: { anchor: 6 } });
    });
    act(() => {
      bag().reload();
    });
    await waitFor(() => expect(reads).toBe(2));
    await act(() => delay(100));
    expect(view()).toBe(before);
    expect(before.state.doc.toString()).toBe("typed hello");
    expect(before.state.selection.main.anchor).toBe(6);
  });

  it("the live editor mounts when its session is ready first", async () => {
    const doc = new Y.Doc();
    doc.getText(CONTENT_KEY).insert(0, "hello");
    const state = Y.encodeStateAsUpdate(doc);
    let reads = 0;
    server.use(
      // The first read is the chrome's, the second the session's: hold the
      // first so that the session is ready while the skeleton still stands.
      http.get(`${BASE}/documents/d-1/content`, async () => {
        reads += 1;
        if (reads === 1) await delay(300);
        return new HttpResponse(state.slice().buffer as ArrayBuffer, {
          headers: { "X-Docs-Head-Seq": "1" },
        });
      }),
      http.get(`${BASE}/documents/d-1`, () => HttpResponse.json({ id: "d-1" })),
      http.get(`${BASE}/documents/d-1/updates`, () =>
        HttpResponse.json({ head_seq: 1, updates: [] })
      )
    );
    const loadPeer: CollabPeersLoader = () =>
      Promise.resolve({
        yjs: Y as unknown as YjsModule,
        yCodeMirror: { yCollab: yCollab as (...args: unknown[]) => unknown },
      });
    mount(
      createCollabDocEditor({
        wrap: EditorChrome,
        loadPeer,
        loadCodeMirrorPeer: loadCodeMirror,
        fallbackRefetchInterval: 10_000,
      })
    );
    await waitFor(() => expect(view().state.doc.toString()).toBe("hello"));
  });
});

describe("a save refused with another 409", () => {
  it("keeps what was typed and reports the server's key", async () => {
    server.use(
      http.get(`${BASE}/documents/d-1/content`, () =>
        HttpResponse.text("hello", { headers: { "X-Docs-Head-Seq": "1" } })
      ),
      http.put(`${BASE}/documents/d-1/content`, () =>
        HttpResponse.json(
          { localizable_error: "error.409.account_mismatch" },
          { status: 409 }
        )
      )
    );
    const { bag } = mount(createCodeMirrorDocEditor({ wrap: EditorChrome }));
    await waitFor(() => expect(view().state.doc.toString()).toBe("hello"));
    act(() => {
      view().dispatch({ changes: { from: 0, insert: "typed " } });
    });
    act(() => {
      bag().save();
    });
    await waitFor(() =>
      expect(bag().error?.code).toBe("error.409.account_mismatch")
    );
    expect(bag().conflict).toBeNull();
    expect(bag().dirty).toBe(true);
    expect(view().state.doc.toString()).toBe("typed hello");
  });
});
