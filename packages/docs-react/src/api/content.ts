/**
 * The raw-bytes half of the stapel-docs surface — hand-authored api/ carve-out
 * (the one legal home of `fetch`, `stapel/no-raw-fetch`). `GET/PUT
 * /documents/:id/content`, `GET /documents/:id/export` and revision content
 * carry the document's raw bytes, and the optimistic-concurrency handshake
 * lives in HTTP headers (`If-Match`, `X-Docs-Head-Seq`, `ETag`).
 *
 * Both directions run through `@stapel/core`'s client, so the registered auth
 * seam, the one refresh on a 401, the step-up handler and the error envelope
 * apply here as they do to the JSON operations. A save is a plain
 * `client.request`. A read cannot be: `request` consumes the body as text and
 * returns neither bytes nor headers, so {@link requestResponse} runs a core
 * client whose `fetch` keeps the successful `Response` for the caller.
 *
 * The one request that stays a bare `fetch` is {@link uploadToPutUrl}: its
 * target is the object store, not the API.
 */
import {
  createStapelClient,
  getAuthSeam,
  isStapelApiError,
} from "@stapel/core";
import type { StapelClient } from "@stapel/core";
import type {
  DocumentContent,
  SaveContentOk,
  SaveContentResult,
} from "./types.js";

/** Response header carrying the document's head sequence (also in `ETag`). */
export const DOCS_HEAD_SEQ_HEADER = "X-Docs-Head-Seq";

/** The raw-transport binding `createDocsApi` closes over. */
export interface DocsRawTransport {
  /** e.g. `/docs/api/v1` — same base the pair's `StapelClient` uses. */
  readonly baseUrl: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly credentials?: RequestCredentials;
  /** Merged into every raw request (e.g. a tenant id / auth header). */
  readonly headers?: Record<string, string>;
}

/** Options for {@link putDocumentContent}. */
export interface PutContentOptions {
  /** The `If-Match` value — the head sequence this save is based on. */
  readonly ifMatchSeq: number;
  /** MIME type sent as `Content-Type` (e.g. `text/markdown`). */
  readonly contentType?: string;
  readonly signal?: AbortSignal;
}

function rawUrl(transport: DocsRawTransport, path: string): string {
  const base = transport.baseUrl.endsWith("/")
    ? transport.baseUrl.slice(0, -1)
    : transport.baseUrl;
  return `${base}${path}`;
}

/**
 * The authorized content-stream URL of the document's CURRENT body —
 * `GET /documents/:id/content` spelled as a string for a media
 * subresource (`<img src>` / `<video src>` / `<audio src>`). The
 * browser's own loader carries the `stapel_jwt` cookie exactly as it
 * does for the thumbnail endpoint, and since stapel-docs 0.8.0 the
 * stream answers single-range 206s, so a `<video>` can seek. A
 * header-token host swaps the surface that uses it (the thumbnail-slot
 * precedent) — a URL cannot carry a header.
 */
export function documentContentUrl(
  transport: DocsRawTransport,
  documentId: string
): string {
  return rawUrl(
    transport,
    `/documents/${encodeURIComponent(documentId)}/content`
  );
}

/** The authorized content-stream URL of ONE REVISION's bytes — the media
 * half of a revision preview (`documentContentUrl`'s shape, one rung in). */
export function revisionContentUrl(
  transport: DocsRawTransport,
  documentId: string,
  revisionId: string
): string {
  return rawUrl(
    transport,
    `/documents/${encodeURIComponent(documentId)}/revisions/${encodeURIComponent(revisionId)}/content`
  );
}

/**
 * `GET` through a core client, resolving to the `Response` itself. Non-2xx
 * throws `StapelApiError`, after the client's own 401 and 403 handling.
 */
async function requestResponse(
  transport: DocsRawTransport,
  path: string,
  signal: AbortSignal | undefined
): Promise<Response> {
  const doFetch = transport.fetch ?? globalThis.fetch;
  let received: Response | undefined;
  const client = createStapelClient({
    baseUrl: transport.baseUrl,
    ...(transport.credentials !== undefined
      ? { credentials: transport.credentials }
      : {}),
    ...(transport.headers !== undefined
      ? { defaultHeaders: transport.headers }
      : {}),
    getToken: () => getAuthSeam()?.getToken() ?? null,
    onAuthRefresh: async () => (await getAuthSeam()?.onAuthRefresh()) ?? null,
    onVerificationChallenge: async (challenge) =>
      (await getAuthSeam()?.onVerificationChallenge?.(challenge)) ?? {
        retry: false,
      },
    fetch: async (input, init) => {
      const response = await doFetch(input, init);
      if (!response.ok) return response;
      // Hand the client an empty success so it leaves the body unread.
      received = response;
      return new Response(null, { status: 204 });
    },
  });
  await client.request(path, signal !== undefined ? { signal } : {});
  return received as Response;
}

function headSeqOf(response: Response): number | null {
  const raw = response.headers.get(DOCS_HEAD_SEQ_HEADER);
  if (raw === null) return null;
  const seq = Number(raw);
  return Number.isFinite(seq) ? seq : null;
}

/**
 * `GET /documents/:id/content` — the document's raw bytes plus the head
 * sequence the response headers carry. The seq is what a later save sends
 * back as `If-Match` (snapshot discipline).
 */
export async function getDocumentContent(
  transport: DocsRawTransport,
  documentId: string,
  signal?: AbortSignal
): Promise<DocumentContent> {
  const response = await requestResponse(
    transport,
    `/documents/${encodeURIComponent(documentId)}/content`,
    signal
  );
  return {
    blob: await response.blob(),
    headSeq: headSeqOf(response),
    etag: response.headers.get("ETag"),
    mimeType: response.headers.get("Content-Type"),
  };
}

/** The server's error key for "someone saved past your head sequence". */
const SEQ_CONFLICT_CODE = "error.409.docs_seq_conflict";

/**
 * `PUT /documents/:id/content` with `If-Match: <head_seq>` — the snapshot
 * save. The version conflict (409 `error.409.docs_seq_conflict`, params
 * `{head_seq, saved_by, saved_at}`) and a 412 are folded into the
 * `"conflict"` arm of {@link SaveContentResult} — a conflict is a STATE the
 * editor renders, not an exception. Every other refusal, any other 409
 * included, throws `StapelApiError`.
 */
export async function putDocumentContent(
  client: StapelClient,
  documentId: string,
  body: BodyInit,
  options: PutContentOptions
): Promise<SaveContentResult> {
  const headers: Record<string, string> = {
    "If-Match": String(options.ifMatchSeq),
    // CSRF rule for cookie-authenticated browser clients (mirrors the JSON
    // ops' `mutating()` helper): always sent, harmless for header-token hosts.
    "X-Requested-With": "XMLHttpRequest",
  };
  if (options.contentType !== undefined) {
    headers["Content-Type"] = options.contentType;
  }
  try {
    const ok = await client.request<SaveContentOk>(
      `/documents/${encodeURIComponent(documentId)}/content`,
      {
        method: "PUT",
        // The client would JSON-encode a byte view; a buffer goes out as is.
        body: ArrayBuffer.isView(body)
          ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength).slice()
              .buffer
          : body,
        headers,
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      }
    );
    return {
      status: "saved",
      headSeq: ok.head_seq,
      revisionId: ok.revision_id ?? null,
    };
  } catch (error) {
    if (
      !isStapelApiError(error) ||
      !(
        error.status === 412 ||
        (error.status === 409 && error.code === SEQ_CONFLICT_CODE)
      )
    ) {
      throw error;
    }
    const params = error.params as {
      readonly head_seq?: number;
      readonly saved_by?: string | null;
      readonly saved_at?: string | null;
    };
    return {
      status: "conflict",
      conflict: {
        headSeq: params.head_seq ?? null,
        savedBy: params.saved_by ?? null,
        savedAt: params.saved_at ?? null,
      },
    };
  }
}

/**
 * `GET /documents/:id/export?format=` — a rendered export (e.g. `pdf`) as a
 * Blob. Non-2xx throws `StapelApiError`.
 */
export async function exportDocument(
  transport: DocsRawTransport,
  documentId: string,
  format: string,
  signal?: AbortSignal
): Promise<Blob> {
  const response = await requestResponse(
    transport,
    `/documents/${encodeURIComponent(documentId)}/export?format=${encodeURIComponent(format)}`,
    signal
  );
  return response.blob();
}

/**
 * `GET /documents/:id/revisions/:rid/content` — a revision's raw bytes.
 */
export async function getRevisionContent(
  transport: DocsRawTransport,
  documentId: string,
  revisionId: string,
  signal?: AbortSignal
): Promise<Blob> {
  const response = await requestResponse(
    transport,
    `/documents/${encodeURIComponent(documentId)}/revisions/${encodeURIComponent(revisionId)}/content`,
    signal
  );
  return response.blob();
}

/**
 * `GET /shared/:token/content` — the BEARER's read of the current body.
 *
 * Read-only by construction: there is no PUT on this path, and an anonymous
 * presenter could not write through one anyway (axis §6). Otherwise the same
 * shape as {@link getDocumentContent} — the head sequence still rides
 * `X-Docs-Head-Seq`, because a bearer at `edit` level who later saves through
 * a document URL needs the same `If-Match` handshake everyone else does.
 *
 * The token goes in the PATH, never in a query string or a header: it is the
 * URL the person was handed, and re-shaping it here would make the pair's
 * request differ from the link that was shared.
 */
export async function getSharedContent(
  transport: DocsRawTransport,
  token: string,
  signal?: AbortSignal
): Promise<DocumentContent> {
  const response = await requestResponse(
    transport,
    `/shared/${encodeURIComponent(token)}/content`,
    signal
  );
  return {
    blob: await response.blob(),
    headSeq: headSeqOf(response),
    etag: response.headers.get("ETag"),
    mimeType: response.headers.get("Content-Type"),
  };
}

/**
 * PUT the file's bytes at an upload session's `put_url` (step 2 of
 * `createUpload` → **PUT** → `finalizeUpload`). The URL points at the object
 * store — generally a DIFFERENT origin, no cookie, no JSON envelope — so this
 * is a bare `PUT` with none of the transport's auth binding, resolving to the
 * raw `Response` for the caller to branch on. On the local-storage backend
 * profile `put_url` is not writable at all; callers fall back to
 * {@link putDocumentContent} (see `useUpload`, which exposes both paths).
 */
export async function uploadToPutUrl(
  putUrl: string,
  blob: Blob,
  options?: {
    readonly contentType?: string;
    readonly signal?: AbortSignal;
    readonly fetch?: typeof globalThis.fetch;
  }
): Promise<Response> {
  const doFetch = options?.fetch ?? globalThis.fetch;
  const headers: Record<string, string> = {};
  if (options?.contentType !== undefined) {
    headers["Content-Type"] = options.contentType;
  }
  return doFetch(putUrl, {
    method: "PUT",
    body: blob,
    headers,
    ...(options?.signal !== undefined ? { signal: options.signal } : {}),
  });
}
