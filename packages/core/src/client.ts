import { parseErrorEnvelope } from "./errors.js";
import {
  extractVerificationChallenge,
  VERIFICATION_TOKEN_HEADER,
  type VerificationChallengeHandler,
} from "./verification.js";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface StapelRequestOptions {
  readonly method?: HttpMethod;
  /** JSON-serialized unless it is a `BodyInit` (FormData, Blob, string…). */
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
  /**
   * Appended to the URL; `undefined` values are skipped.
   *
   * An ARRAY value repeats the key — `{ "f.brand": ["a", "b"] }` becomes
   * `?f.brand=a&f.brand=b`, in the given order. Repetition is a contract some
   * backends actually specify (stapel-search reads a repeated `f.<slug>` as OR
   * within a slug and different slugs as AND, `stapel-search/query.py`), and a
   * pair that cannot express it would have to hand-build its own URL — a
   * second query encoder next to this one, outside the client's escaping and
   * outside `stapel/no-string-paths`. An empty array contributes nothing,
   * exactly like `undefined`: "no filter" and "a filter with no values" must
   * not produce different URLs.
   */
  readonly query?: Record<
    string,
    | string
    | number
    | boolean
    | undefined
    | readonly (string | number | boolean)[]
  >;
  readonly signal?: AbortSignal;
  /**
   * Send the request without the client's token and without its 401 → refresh →
   * retry, for a call that must not depend on the current session (a sign-in
   * over a session that can no longer be used). Cookies follow `credentials` as
   * always; an `Authorization` header given in `headers` is still sent.
   */
  readonly omitToken?: boolean;
}

export interface StapelClient {
  readonly baseUrl: string;
  request<T>(path: string, options?: StapelRequestOptions): Promise<T>;
  get<T>(path: string, options?: Omit<StapelRequestOptions, "method" | "body">): Promise<T>;
  post<T>(path: string, body?: unknown, options?: Omit<StapelRequestOptions, "method" | "body">): Promise<T>;
  put<T>(path: string, body?: unknown, options?: Omit<StapelRequestOptions, "method" | "body">): Promise<T>;
  patch<T>(path: string, body?: unknown, options?: Omit<StapelRequestOptions, "method" | "body">): Promise<T>;
  delete<T>(path: string, options?: Omit<StapelRequestOptions, "method" | "body">): Promise<T>;
}

export interface StapelClientOptions {
  /** e.g. `https://api.example.com` or `/api`. */
  readonly baseUrl: string;
  /** Auth seam: current access token (attached as `Authorization: Bearer`). */
  readonly getToken?: () =>
    | string
    | null
    | undefined
    | Promise<string | null | undefined>;
  /**
   * Refresh seam: called once per request on a 401. Concurrent requests each
   * call this independently — wire it to `SessionManager.refresh()`
   * (frontend-core-architecture-v2 §43.1/§43.2), which coalesces them into
   * ONE actual refresh call and hands every caller the same result. This is
   * the ONE legal place a 401 gets handled (`stapel/no-adhoc-401`) — modules
   * do not write their own retry/redirect logic on 401.
   *
   * Three distinct outcomes, not two (owner-diagnosed live incident,
   * 2026-07-17 — this used to collapse the last two into one and broke
   * cookie-mode retries):
   *  - a non-empty string — refresh succeeded AND handed back a new bearer
   *    token (header/bearer mode): retry WITH that token attached.
   *  - an EMPTY string `""` — refresh succeeded but there is no token to
   *    attach (cookie mode: the refresh response's `Set-Cookie` already put
   *    the new httponly cookie in the jar): retry with NO `Authorization`
   *    header, relying on the cookie. Do not confuse this with failure —
   *    `refreshed.length > 0` is the WRONG success check for a client that
   *    supports cookie mode; `refreshed != null` is the right one.
   *  - `null`/`undefined` — refresh genuinely failed: give up, the original
   *    401 is thrown as `StapelApiError`.
   */
  readonly onAuthRefresh?: () => Promise<string | null | undefined>;
  /**
   * Step-up verification seam: called when a 403 body carries a
   * `verification` challenge. On `{retry: true}` the original request is
   * retried exactly once, with `X-Verification-Token` when a token is given.
   */
  readonly onVerificationChallenge?: VerificationChallengeHandler;
  /** Merged into every request (overridable per request). */
  readonly defaultHeaders?: Record<string, string>;
  /**
   * Fetch `credentials` mode for every request (including refresh /
   * verification retries). Cookie-mode backends (HTTP-only JWT cookies) need
   * `"include"` when the API is on another origin — the fetch default
   * (`"same-origin"`) silently drops cookies cross-origin. Default: unset
   * (browser default).
   */
  readonly credentials?: RequestCredentials;
  /** Injectable fetch (tests, SSR, instrumentation). Default: global fetch. */
  readonly fetch?: typeof globalThis.fetch;
}

function isBodyInit(body: unknown): body is BodyInit {
  return (
    typeof body === "string" ||
    (typeof Blob !== "undefined" && body instanceof Blob) ||
    (typeof FormData !== "undefined" && body instanceof FormData) ||
    (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) ||
    (typeof ArrayBuffer !== "undefined" && body instanceof ArrayBuffer) ||
    (typeof ReadableStream !== "undefined" && body instanceof ReadableStream)
  );
}

function buildUrl(
  baseUrl: string,
  path: string,
  query?: StapelRequestOptions["query"]
): string {
  const base = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  const suffix = path.startsWith("/") ? path : `/${path}`;
  let url = `${base}${suffix}`;
  if (query) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        // `append`, not `set`: the repetition IS the meaning (see the
        // `query` doc comment). Order is preserved so a cursor or a
        // signature over the URL stays reproducible.
        for (const item of value) search.append(key, String(item));
        continue;
      }
      search.set(key, String(value));
    }
    const qs = search.toString();
    if (qs.length > 0) url += `?${qs}`;
  }
  return url;
}

async function parseBody(response: Response): Promise<unknown> {
  if (response.status === 204 || response.status === 205) return undefined;
  const contentType = response.headers.get("content-type") ?? "";
  const text = await response.text();
  if (text.length === 0) return undefined;
  if (contentType.includes("json")) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/**
 * Typed fetch wrapper around the Stapel API conventions: JSON in/out, bearer
 * auth with a refresh seam, the `{localizable_error, error, params}` error
 * envelope, and verification-403 interception (see `StapelClientOptions`).
 */
export function createStapelClient(options: StapelClientOptions): StapelClient {
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);

  async function request<T>(
    path: string,
    requestOptions: StapelRequestOptions = {}
  ): Promise<T> {
    const method = requestOptions.method ?? "GET";
    const url = buildUrl(options.baseUrl, path, requestOptions.query);
    const omitToken = requestOptions.omitToken === true;

    let overrideToken: string | undefined;
    let verificationToken: string | undefined;
    let triedRefresh = false;
    let triedVerification = false;

    for (;;) {
      const headers = new Headers(options.defaultHeaders);
      if (requestOptions.headers) {
        for (const [key, value] of Object.entries(requestOptions.headers)) {
          headers.set(key, value);
        }
      }
      const token = omitToken ? null : (overrideToken ?? (await options.getToken?.()));
      if (token != null && token.length > 0 && !headers.has("authorization")) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      if (verificationToken !== undefined) {
        headers.set(VERIFICATION_TOKEN_HEADER, verificationToken);
      }

      let body: BodyInit | undefined;
      if (requestOptions.body !== undefined) {
        if (isBodyInit(requestOptions.body)) {
          body = requestOptions.body;
        } else {
          body = JSON.stringify(requestOptions.body);
          if (!headers.has("content-type")) {
            headers.set("Content-Type", "application/json");
          }
        }
      }

      const requestInit: RequestInit = { method, headers };
      if (options.credentials !== undefined) {
        requestInit.credentials = options.credentials;
      }
      if (body !== undefined) requestInit.body = body;
      if (requestOptions.signal) requestInit.signal = requestOptions.signal;
      const response = await fetchImpl(url, requestInit);

      if (response.ok) {
        return (await parseBody(response)) as T;
      }

      const errorBody = await parseBody(response);

      if (response.status === 401 && options.onAuthRefresh && !triedRefresh && !omitToken) {
        triedRefresh = true;
        const refreshed = await options.onAuthRefresh();
        // `!= null`, NOT `refreshed.length > 0` — an empty string is a
        // legitimate SUCCESS in cookie mode (see the option's doc comment):
        // there is no token to attach, but the retry must still happen so
        // the new httponly cookie the refresh just set actually gets used.
        if (refreshed != null) {
          overrideToken = refreshed.length > 0 ? refreshed : undefined;
          continue;
        }
      }

      if (
        response.status === 403 &&
        options.onVerificationChallenge &&
        !triedVerification
      ) {
        const challenge = extractVerificationChallenge(errorBody);
        if (challenge) {
          triedVerification = true;
          const outcome = await options.onVerificationChallenge(challenge);
          if (outcome.retry) {
            if (outcome.token !== undefined) {
              verificationToken = outcome.token;
            }
            continue;
          }
        }
      }

      throw parseErrorEnvelope(response.status, errorBody);
    }
  }

  return {
    baseUrl: options.baseUrl,
    request,
    get: (path, opts) => request(path, { ...opts, method: "GET" }),
    post: (path, body, opts) =>
      request(path, { ...opts, method: "POST", body }),
    put: (path, body, opts) => request(path, { ...opts, method: "PUT", body }),
    patch: (path, body, opts) =>
      request(path, { ...opts, method: "PATCH", body }),
    delete: (path, opts) => request(path, { ...opts, method: "DELETE" }),
  };
}
