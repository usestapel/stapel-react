/**
 * Every request to the docs API, the byte ones included, behaves like the rest
 * of the client: the signed-in token, one refresh on a 401, the step-up
 * handler, and the server's error envelope.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { registerAuthSeam, StapelApiError } from "@stapel/core";
import { createDocsRuntime } from "../src/model/runtime.js";

const BASE = "https://docs.stapel.test/docs/api/v1";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  registerAuthSeam(null);
});
afterAll(() => server.close());

/** A session whose first token is stale until it is refreshed. */
function signedIn(): void {
  let token = "stale";
  registerAuthSeam({
    getToken: () => token,
    onAuthRefresh: () => {
      token = "fresh";
      return Promise.resolve(token);
    },
  });
}

const BYTES = new Uint8Array([0, 255, 137, 80, 13, 10, 0]);

function guarded(request: Request): Response | null {
  return request.headers.get("Authorization") === "Bearer fresh"
    ? null
    : HttpResponse.json({ localizable_error: "error.401.unauthorized" }, { status: 401 });
}

function envelope(status: number, key: string, params: Record<string, unknown> = {}) {
  return HttpResponse.json(
    { localizable_error: key, error: key, params },
    { status }
  );
}

describe("byte reads", () => {
  it.each([
    ["content", "/documents/d-1/content"],
    ["shared content", "/shared/tok/content"],
    ["export", "/documents/d-1/export"],
    ["revision content", "/documents/d-1/revisions/r-1/content"],
  ])("%s carries the token, refreshes once and keeps every byte", async (kind, path) => {
    signedIn();
    server.use(
      http.get(`${BASE}${path}`, ({ request }) =>
        guarded(request) ??
        new HttpResponse(BYTES.slice().buffer as ArrayBuffer, {
          headers: { "X-Docs-Head-Seq": "3", ETag: '"3"' },
        })
      )
    );
    const { api } = createDocsRuntime({ baseUrl: BASE });
    let blob: Blob;
    if (kind === "content") {
      const read = await api.getContent("d-1");
      expect([read.headSeq, read.etag]).toEqual([3, '"3"']);
      blob = read.blob;
    } else if (kind === "shared content") {
      blob = (await api.getSharedContent("tok")).blob;
    } else if (kind === "export") {
      blob = await api.exportDocument("d-1", "pdf");
    } else {
      blob = await api.getRevisionContent("d-1", "r-1");
    }
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(BYTES);
  });

  it("a refusal is the server's envelope", async () => {
    server.use(
      http.get(`${BASE}/documents/d-1/content`, () =>
        envelope(403, "error.403.forbidden")
      )
    );
    const { api } = createDocsRuntime({ baseUrl: BASE });
    await expect(api.getContent("d-1")).rejects.toMatchObject({
      status: 403,
      code: "error.403.forbidden",
    });
  });
});

describe("saving", () => {
  it("carries the token, refreshes once and sends a byte view as bytes", async () => {
    signedIn();
    let received: Uint8Array | null = null;
    server.use(
      http.put(`${BASE}/documents/d-1/content`, async ({ request }) => {
        const refused = guarded(request);
        if (refused) return refused;
        received = new Uint8Array(await request.arrayBuffer());
        return HttpResponse.json({ head_seq: 4, revision_id: "r-4" });
      })
    );
    const { api } = createDocsRuntime({ baseUrl: BASE });
    await expect(
      api.putContent("d-1", BYTES.slice(), { ifMatchSeq: 3 })
    ).resolves.toEqual({ status: "saved", headSeq: 4, revisionId: "r-4" });
    expect(received).toEqual(BYTES);
  });

  it("reads the version conflict from the envelope's params", async () => {
    server.use(
      http.put(`${BASE}/documents/d-1/content`, () =>
        envelope(409, "error.409.docs_seq_conflict", {
          head_seq: 7,
          saved_by: "u-2",
          saved_at: "2026-08-02T10:00:00Z",
        })
      )
    );
    const { api } = createDocsRuntime({ baseUrl: BASE });
    await expect(api.putContent("d-1", "mine", { ifMatchSeq: 4 })).resolves.toEqual({
      status: "conflict",
      conflict: { headSeq: 7, savedBy: "u-2", savedAt: "2026-08-02T10:00:00Z" },
    });
  });

  it.each([
    ["another key", "error.409.account_mismatch", "error.409.account_mismatch"],
    ["no key", null, "stapel.http.409"],
  ])("a 409 with %s is an ordinary error", async (_name, key, code) => {
    server.use(
      http.put(`${BASE}/documents/d-1/content`, () =>
        key === null
          ? new HttpResponse(null, { status: 409 })
          : envelope(409, key)
      )
    );
    const { api } = createDocsRuntime({ baseUrl: BASE });
    const thrown = await api
      .putContent("d-1", "mine", { ifMatchSeq: 4 })
      .catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(StapelApiError);
    expect(thrown).toMatchObject({ status: 409, code });
  });
});
