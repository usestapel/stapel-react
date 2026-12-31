import {
  ACCOUNT_MISMATCH_CODE,
  askAccount,
  currentId,
  EXPECTED_ACCOUNT_HEADER,
  isOwnAddress,
  isRenewal,
  isSameAccount,
  mayBeSameOwner,
  readAccountId,
  takesAccountHeader,
} from "./account.js";
import { SessionChangedError, untilSessionCloses } from "./closeSession.js";
import { parseErrorEnvelope } from "./errors.js";
import { noteToken } from "./sessionLock.js";
import { isFinalRefusal } from "./unauthorized.js";
import {
  extractVerificationChallenge,
  VERIFICATION_TOKEN_HEADER,
  type VerificationChallengeHandler,
} from "./verification.js";
import { unlessAborted } from "./wait.js";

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
  /**
   * Send the request without naming the account (`getAccountId`), for a call
   * that asks who is signed in or renews the session.
   */
  readonly omitAccount?: boolean;
  /**
   * The request carries something the server checks and may count: a password, a
   * one-time code, a passkey's answer, a single-use token. A 401 is then
   * refreshed and repeated only when its code says that the session was refused
   * before anything was checked (`error.401.unauthorized`, `sign_in_required`,
   * `qr_auth_required`). With another code, or none, one request is sent and its
   * error handed on.
   */
  readonly checksProof?: boolean;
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
   * Refresh seam: called once per request on a 401, unless that is the answer to
   * what was sent (`error.401.invalid_credentials` and the like, see also
   * `checksProof`): such an error is handed on as it is. Concurrent requests each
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
   * retried exactly once, with `X-Verification-Token` when a token is given. Not
   * called for a `ReadableStream` body, which cannot be sent again: the caller
   * gets the 403.
   */
  readonly onVerificationChallenge?: VerificationChallengeHandler;
  /**
   * The user id of the person this client works for: the one the screen belongs
   * to. `null` while it is not known. Synchronous.
   *
   * Taken once, when a request starts, and sent with it as
   * `X-Stapel-Expected-Account`; a server that checks it refuses a request it
   * would have served as somebody else. The request rejects with
   * `SessionChangedError` instead of being sent once the id is another one, and
   * instead of being repeated once it is another one or `null`. Not named: a
   * request to another origin (`accountHeader`), a renewal (a path that ends in
   * `/token/refresh/`), with `omitToken`, `omitAccount` or an `Authorization`
   * header of the caller's own. An
   * `X-Stapel-Expected-Account` header of the caller's own is kept. A named read
   * that is refused twice, or ends in a 401 that is not the answer to what was
   * sent, is asked once more without credentials. Give `onAccountMismatch` with it.
   */
  readonly getAccountId?: () => string | null;
  /**
   * The server refused a request because somebody else is signed in: ask it who.
   * Asked once for all requests that wait. The same person: the request is
   * repeated once. Another one, `null` or no handler: `SessionChangedError`. It
   * has to let the session refresh on its way, and its own call needs
   * `omitAccount`, or it waits for itself until the limit of 15 seconds. Acts
   * only together with `getAccountId`.
   */
  readonly onAccountMismatch?: () => Promise<string | null>;
  /**
   * Where the account is named. `"same-origin"` (default): to the page's own
   * origin, and everywhere where there is no origin (a server, a native app).
   * `"always"`: to another origin too, whose CORS answer has to list
   * `x-stapel-expected-account`.
   */
  readonly accountHeader?: "same-origin" | "always" | "never";
  /**
   * Requests that change something (POST, PUT, PATCH, DELETE) carry
   * `X-Requested-With: XMLHttpRequest`, to the page's own origin and to that of
   * `baseUrl`. A header of the caller's own is kept. `false`: none is added, for
   * an API on another origin whose CORS answer does not list `x-requested-with`.
   */
  readonly requestedWithHeader?: boolean;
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

const CHANGING: readonly string[] = ["POST", "PUT", "PATCH", "DELETE"];
const REQUESTED_WITH_HEADER = "X-Requested-With";

function isBodyInit(body: unknown): body is BodyInit {
  return (
    typeof body === "string" ||
    (typeof Blob !== "undefined" && body instanceof Blob) ||
    (typeof FormData !== "undefined" && body instanceof FormData) ||
    (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) ||
    (typeof ArrayBuffer !== "undefined" && body instanceof ArrayBuffer) ||
    isStream(body)
  );
}

/** Used up by the first attempt. */
function isStream(body: unknown): boolean {
  return typeof ReadableStream !== "undefined" && body instanceof ReadableStream;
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

  function request<T>(path: string, requestOptions: StapelRequestOptions = {}): Promise<T> {
    return requestOptions.omitToken === true
      ? run<T>(path, requestOptions, () => false)
      : untilSessionCloses((closed) => run<T>(path, requestOptions, closed));
  }

  async function run<T>(
    path: string,
    requestOptions: StapelRequestOptions,
    closed: () => boolean
  ): Promise<T> {
    const method = requestOptions.method ?? "GET";
    const url = buildUrl(options.baseUrl, path, requestOptions.query);
    const omitToken = requestOptions.omitToken === true;

    let overrideToken: string | undefined;
    let verificationToken: string | undefined;
    let triedRefresh = false;
    let triedVerification = false;

    const callerHeaders = new Headers(options.defaultHeaders);
    for (const [key, value] of Object.entries(requestOptions.headers ?? {})) {
      callerHeaders.set(key, value);
    }
    if (
      options.requestedWithHeader !== false &&
      CHANGING.includes(method) &&
      !callerHeaders.has(REQUESTED_WITH_HEADER) &&
      isOwnAddress(url, options.baseUrl)
    ) {
      callerHeaders.set(REQUESTED_WITH_HEADER, "XMLHttpRequest");
    }
    const ownAuthorization = callerHeaders.has("authorization");
    const named = callerHeaders.get(EXPECTED_ACCOUNT_HEADER);
    const screen =
      omitToken || ownAuthorization || requestOptions.omitAccount || isRenewal(url)
        ? null
        : readAccountId(options);
    // Of an unknown screen nothing is said: a header of the caller's own is one like any other.
    const account = screen === null ? null : (named ?? screen);
    const naming =
      account !== null && (named !== null || takesAccountHeader(url, options.accountHeader));
    let confirmed = false;
    let repeat = false;
    let sentToken: string | null | undefined;

    /** The caller's abort is told as such, whatever else there is to tell. */
    const abortOr = (error: Error): unknown => {
      const { signal } = requestOptions;
      return signal?.aborted && signal.reason ? signal.reason : error;
    };
    /** Is the screen another person's by now? Nobody's is not. */
    const isAnothers = (): boolean => {
      const now = account === null ? null : readAccountId(options);
      return account !== null && now !== null && !isSameAccount(account, now);
    };
    const isStillTheirs = (token: string | null | undefined): boolean => {
      if (isAnothers() || (account !== null && readAccountId(options) === null)) {
        return false;
      }
      return !sentToken || (!!token && mayBeSameOwner(sentToken, token));
    };
    /** Every attempt, the first one and each repeat, leaves here and nowhere else. */
    const send = (
      init: RequestInit,
      token: string | null | undefined,
      asNobody = false
    ): Promise<Response> => {
      const refused = repeat ? !asNobody && !isStillTheirs(token) : named === null && isAnothers();
      if (closed() || refused) throw abortOr(new SessionChangedError());
      repeat = true;
      if (!ownAuthorization) sentToken ||= token;
      return fetchImpl(url, init);
    };
    /**
     * A read that was refused under a name, once more without anything that says
     * who asks: what is public is still answered. Otherwise the refusal stands.
     */
    const readAsNobody = async (refusal: Error): Promise<T> => {
      if (method !== "GET") throw refusal;
      const headers = new Headers(callerHeaders);
      headers.delete(EXPECTED_ACCOUNT_HEADER);
      const init: RequestInit = { method, headers, credentials: "omit" };
      if (requestOptions.signal) init.signal = requestOptions.signal;
      const response = await send(init, null, true).catch(() => null);
      if (!response?.ok) throw abortOr(refusal);
      return (await parseBody(response)) as T;
    };

    for (;;) {
      const headers = new Headers(callerHeaders);
      const token = omitToken
        ? null
        : (overrideToken ?? (await unlessAborted(requestOptions.signal, options.getToken?.())));
      if (options.onAuthRefresh && !omitToken) noteToken(token);
      if (token != null && token.length > 0 && !headers.has("authorization")) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      if (verificationToken !== undefined) {
        headers.set(VERIFICATION_TOKEN_HEADER, verificationToken);
      }
      if (naming) headers.set(EXPECTED_ACCOUNT_HEADER, currentId(account));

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
      const response = await send(requestInit, token);

      if (response.ok) {
        return (await parseBody(response)) as T;
      }

      const errorBody = await parseBody(response);
      const error = parseErrorEnvelope(response.status, errorBody);
      if (closed()) throw new SessionChangedError();

      if (naming && response.status === 409 && error.code === ACCOUNT_MISMATCH_CODE) {
        if (isStream(body)) throw error;
        if (confirmed) return readAsNobody(error);
        confirmed = true;
        const asked = askAccount(options).catch(() => {
          throw error;
        });
        const now = await unlessAborted(requestOptions.signal, asked);
        if (now === null || !isSameAccount(now, account)) throw new SessionChangedError();
        // The session may have been refreshed on the way.
        overrideToken = undefined;
        continue;
      }

      const refused = response.status === 401;
      const final = refused && isFinalRefusal(error.code, requestOptions.checksProof === true);
      if (refused && !final && options.onAuthRefresh && !triedRefresh && !omitToken) {
        triedRefresh = true;
        // Another client may have sent something since.
        noteToken(token);
        const refreshed = await unlessAborted(requestOptions.signal, options.onAuthRefresh());
        // `!= null`, NOT `refreshed.length > 0` — an empty string is a
        // legitimate SUCCESS in cookie mode (see the option's doc comment):
        // there is no token to attach, but the retry must still happen so
        // the new httponly cookie the refresh just set actually gets used.
        // A stream cannot be sent again: the renewed session serves the next call.
        if (refreshed != null && !isStream(body)) {
          overrideToken = refreshed.length > 0 ? refreshed : undefined;
          continue;
        }
      }

      if (
        response.status === 403 &&
        options.onVerificationChallenge &&
        !triedVerification &&
        !isStream(body)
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

      if (refused) {
        // "Signed out" would be said to the person who is there now.
        if (isAnothers()) throw new SessionChangedError();
        if (naming && !final) return readAsNobody(error);
      }
      throw error;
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
