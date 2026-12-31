/**
 * The raw-bytes half of the archive surface — hand-authored api/ carve-out
 * (the docs pair's `api/content.ts` precedent). `GET /documents/:id/archive/entry?path=` is not
 * a JSON operation: the payload is the extracted member's raw bytes, and the
 * per-request password travels in a HEADER (`X-Docs-Archive-Password`) that a
 * media element's `src` could never carry — which is why an entry preview is
 * a blob fetch and an object URL rather than a plain `<img src>`.
 *
 * The request runs through `@stapel/core`'s client (the registered auth seam,
 * one refresh on a 401, the step-up handler, the error envelope).
 * `client.request` consumes a body as text and returns neither bytes nor
 * headers, so the client is given a `fetch` that keeps the successful
 * `Response` for this function to read.
 *
 * The password is a parameter of ONE request: it is sent, used by the server
 * for the life of one extraction, and stored nowhere on either side.
 */
import { createStapelClient, getAuthSeam } from "@stapel/core";

/** Request header carrying the ZipCrypto password for one extraction. */
export const ARCHIVE_PASSWORD_HEADER = "X-Docs-Archive-Password";

/** The raw-transport binding (same shape the upload PUT closes over). */
export interface ArchiveRawTransport {
  /** e.g. `/docs/api/v1` — the same base the pair's `StapelClient` uses. */
  readonly baseUrl: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly credentials?: RequestCredentials;
  /** Merged into every raw request (e.g. a tenant id / auth header). */
  readonly headers?: Record<string, string>;
}

/** What one extracted member comes back as. */
export interface ArchiveEntryBytes {
  readonly blob: Blob;
  /** The response's content type — the server's serving decision: the
   * guessed type for a member on the upload allowlist, else
   * `application/octet-stream` (an opaque attachment). */
  readonly mimeType: string;
}

/** Options for {@link fetchArchiveEntry}. */
export interface FetchArchiveEntryOptions {
  /** ZipCrypto password for an encrypted member — one request's worth. */
  readonly password?: string;
  readonly signal?: AbortSignal;
}

export async function fetchArchiveEntry(
  transport: ArchiveRawTransport,
  documentId: string,
  path: string,
  options?: FetchArchiveEntryOptions
): Promise<ArchiveEntryBytes> {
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
      const answer = await doFetch(input, init);
      if (!answer.ok) return answer;
      // Hand the client an empty success so it leaves the body unread.
      received = answer;
      return new Response(null, { status: 204 });
    },
  });
  await client.request(
    `/documents/${encodeURIComponent(documentId)}/archive/entry?path=${encodeURIComponent(path)}`,
    {
      ...(options?.password !== undefined && options.password.length > 0
        ? { headers: { [ARCHIVE_PASSWORD_HEADER]: options.password } }
        : {}),
      ...(options?.signal !== undefined ? { signal: options.signal } : {}),
    }
  );
  const response = received as Response;
  return {
    blob: await response.blob(),
    mimeType: response.headers.get("Content-Type") ?? "application/octet-stream",
  };
}
