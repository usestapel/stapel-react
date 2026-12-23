/**
 * A minted download address is opened only when it is a web address. Anything
 * else is reported the way a failed mint is, and nothing is opened.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { createDocsRuntime } from "../src/model/runtime.js";
import { DocsProvider } from "../src/headless/DocsProvider.js";
import { registerDocsI18n } from "../src/i18n/keys.js";
import {
  DocumentListPane,
  FileCard,
  RevisionsModal,
} from "../src/default/index.js";

const BASE = "https://docs.example/docs/api/v1";

const DOCUMENT = {
  id: "d-1",
  workspace_id: "ws-1",
  folder_id: null,
  type: "file",
  title: "Contract.pdf",
  head_seq: 4,
  snapshot_seq: 4,
  size_bytes: 12,
  mime_type: "application/pdf",
  metadata: {},
  editor_hint: "",
  collab: "snapshot",
  diffable: false,
  created_at: "2026-08-01T09:00:00Z",
  updated_at: "2026-08-02T09:00:00Z",
};

const REVISION = {
  id: "rev-1",
  document_id: "d-1",
  kind: "named",
  name: "first draft",
  seq: 3,
  size_bytes: 12,
  created_by: "u-1",
  created_at: "2026-08-02T08:00:00Z",
};

const REFUSED = "data:text/html,x";
const MINTED = "HTTPS://Files.Example:443/d/1?sig=a";
const NORMALISED = "https://files.example/d/1?sig=a";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

/** Every read the three surfaces make; the mints answer with `url`. */
function serve(url: string | null): void {
  const mint = (): Response =>
    url === null
      ? new HttpResponse(null, { status: 500 })
      : HttpResponse.json({ url });
  server.use(
    http.get(`${BASE}/folders`, () => HttpResponse.json([])),
    http.get(`${BASE}/documents`, () => HttpResponse.json([DOCUMENT])),
    http.get(`${BASE}/documents/d-1`, () => HttpResponse.json(DOCUMENT)),
    http.get(`${BASE}/documents/d-1/revisions`, () =>
      HttpResponse.json([REVISION])
    ),
    http.get(`${BASE}/documents/d-1/download`, mint),
    http.get(`${BASE}/documents/d-1/revisions/rev-1/download`, mint)
  );
}

/** `retry` is the host's default for mutations. */
function mount(children: ReactNode, retry = 0): () => void {
  const runtime = createDocsRuntime({ baseUrl: BASE });
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry, retryDelay: 0 },
    },
  });
  const i18n = createI18n({ locale: "en" });
  registerDocsI18n(i18n);
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <DocsProvider runtime={runtime}>{children}</DocsProvider>
      </I18nProvider>
    </QueryClientProvider>
  ).unmount;
}

function spyOpen() {
  return vi.spyOn(window, "open").mockImplementation(() => null);
}

async function downloadFromList(retry = 0): Promise<() => void> {
  const unmount = mount(
    <DocumentListPane workspaceId="ws-1" folderId={null} />,
    retry
  );
  fireEvent.contextMenu(await screen.findByText(DOCUMENT.title));
  fireEvent.click(await screen.findByText("Download"));
  return unmount;
}

async function downloadRevision(retry = 0): Promise<() => void> {
  const unmount = mount(
    <RevisionsModal documentId="d-1" open onClose={() => undefined} />,
    retry
  );
  fireEvent.click(await screen.findByText(REVISION.name));
  fireEvent.click(await screen.findByTestId("docs-revision-download"));
  return unmount;
}

describe("<DocumentListPane/> download", () => {
  it("shows the list error for an address that is not a web address", async () => {
    serve(REFUSED);
    const opened = spyOpen();
    await downloadFromList();
    expect(await screen.findByTestId("docs-list-error")).toBeDefined();
    expect(opened).not.toHaveBeenCalled();
  });

  it("opens the normalised web address", async () => {
    serve(MINTED);
    const opened = spyOpen();
    await downloadFromList();
    await waitFor(() =>
      expect(opened).toHaveBeenCalledWith(NORMALISED, "_blank", "noopener")
    );
    expect(screen.queryByTestId("docs-list-error")).toBeNull();
  });
});

describe("<FileCard/> download", () => {
  it("blocks the button for an address that is not a web address", async () => {
    serve(REFUSED);
    const opened = spyOpen();
    mount(<FileCard documentId="d-1" />);
    const button = await screen.findByTestId("docs-file-download");
    fireEvent.click(button);
    expect(opened).not.toHaveBeenCalled();
    expect(screen.getByTestId("docs-file-url-error")).toBeDefined();
    expect(
      screen.getByTestId("docs-file-download").getAttribute("aria-disabled")
    ).toBe("true");
  });

  it("opens the normalised web address", async () => {
    serve(MINTED);
    const opened = spyOpen();
    mount(<FileCard documentId="d-1" />);
    fireEvent.click(await screen.findByTestId("docs-file-download"));
    expect(opened).toHaveBeenCalledWith(NORMALISED, "_blank", "noopener");
  });
});

describe("<RevisionsModal/> download", () => {
  it("shows the dialog error when the address cannot be minted", async () => {
    serve(null);
    const opened = spyOpen();
    await downloadRevision();
    expect(await screen.findByTestId("docs-revisions-error")).toBeDefined();
    expect(opened).not.toHaveBeenCalled();
  });

  it("shows the dialog error for an address that is not a web address", async () => {
    serve(REFUSED);
    const opened = spyOpen();
    await downloadRevision();
    expect(await screen.findByTestId("docs-revisions-error")).toBeDefined();
    expect(opened).not.toHaveBeenCalled();
  });

  it("opens the normalised web address", async () => {
    serve(MINTED);
    const opened = spyOpen();
    await downloadRevision();
    await waitFor(() =>
      expect(opened).toHaveBeenCalledWith(NORMALISED, "_blank", "noopener")
    );
    expect(screen.queryByTestId("docs-revisions-error")).toBeNull();
  });
});

const SURFACES = [
  ["<DocumentListPane/>", downloadFromList, "docs-list-error", "d-1/download", 3],
  [
    "<RevisionsModal/>",
    downloadRevision,
    "docs-revisions-error",
    "d-1/revisions/rev-1/download",
    // The dialog asks once: the host's retry setting does not apply to it.
    1,
  ],
] as const;

describe.each(SURFACES)("%s mint", (_name, start, errorId, path, attempts) => {
  it("opens nothing once the surface is gone", async () => {
    serve(MINTED);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = false;
    server.use(
      http.get(`${BASE}/documents/${path}`, async () => {
        asked = true;
        await held;
        return HttpResponse.json({ url: MINTED });
      })
    );
    const opened = spyOpen();
    const unmount = await start();
    await waitFor(() => expect(asked).toBe(true));
    unmount();
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(opened).not.toHaveBeenCalled();
  });

  it("asks once for an address it does not accept, whatever the retry setting", async () => {
    serve(REFUSED);
    let requests = 0;
    server.use(
      http.get(`${BASE}/documents/${path}`, () => {
        requests += 1;
        return HttpResponse.json({ url: REFUSED });
      })
    );
    await start(2);
    expect(await screen.findByTestId(errorId)).toBeDefined();
    expect(requests).toBe(1);
  });

  it(`sends ${String(attempts)} request(s) for a failed mint under retry: 2`, async () => {
    serve(null);
    let requests = 0;
    server.use(
      http.get(`${BASE}/documents/${path}`, () => {
        requests += 1;
        return new HttpResponse(null, { status: 500 });
      })
    );
    await start(2);
    expect(await screen.findByTestId(errorId)).toBeDefined();
    expect(requests).toBe(attempts);
  });
});
