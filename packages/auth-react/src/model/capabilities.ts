/**
 * One read of the capabilities for every widget: the query all of them share,
 * and the repeats of a read that failed.
 *
 * The document belongs to the server, not to an account or a language, so it is
 * read once and kept: a sign-in, a sign-out or another locale does not ask again.
 * It is kept beside the host's query cache too, for each api: a host that clears
 * the cache at a sign-out gets the next form from here, and a read that was on
 * its way is taken up instead of sent again. A failure is kept in the same way,
 * with the pause after it: whoever asks, and whatever the host clears, nothing
 * is sent before its time.
 */
import { hashKey, replaceEqualDeep } from "@tanstack/react-query";
import type { FetchQueryOptions, Query, QueryClient } from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";
import type { Capabilities } from "../api/types.js";
import { authQueryKeys } from "./queryKeys.js";

/** How the capabilities are read. See `CreateAuthRuntimeOptions.capabilities`. */
export interface AuthCapabilitiesOptions {
  /**
   * A document the host has already, rendered by its server or kept from the
   * last visit: the forms are drawn from it at once.
   */
  readonly initial?: Capabilities | undefined;
  /**
   * When `initial` was read, in ms. Within five minutes of it nothing is asked;
   * without it the document is read again in the background.
   */
  readonly readAt?: number | undefined;
  /**
   * `"start"` (default): `<AuthProvider>` reads them as it mounts, before any
   * form. `"demand"`: the first widget that needs them does.
   */
  readonly read?: "start" | "demand" | undefined;
}

/** What a read needs of the runtime. */
interface CapabilitiesSource {
  readonly api: AuthApi;
  readonly capabilities?: AuthCapabilitiesOptions | undefined;
}

const FRESH_MS = 5 * 60_000;
/** A read without an answer counts as failed after this; a later answer is still taken. */
const ANSWER_WAIT_MS = 15_000;
/** Pauses before each repeat of a failed read; the last one stays. */
const PAUSES_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000] as const;

/** Counts the requests, to tell an older one that is answered late. */
let requests = 0;
/** What each api read last: the answer to its latest request that has one. */
const known = new WeakMap<AuthApi, { readonly document: Capabilities; readonly at: number; readonly request: number }>();
/** The last read of each api where it failed: how often in a row, and when the next may start. */
interface Failure {
  readonly error: unknown;
  readonly times: number;
  /** On the clock of `performance`, which nobody sets back. */
  readonly until: number;
}
const failures = new WeakMap<AuthApi, Failure>();
/** The request on its way, for everybody who asks meanwhile. */
const underway = new WeakMap<AuthApi, Promise<Capabilities>>();
/** Which apis read a document from their server, as answered and as the cache holds it. */
const readBy = new WeakMap<object, Set<AuthApi>>();
/** The cache entry an api had its last answer for. */
const answeredFor = new WeakMap<AuthApi, object>();

/** The client's current capabilities cache entry. */
export function capabilitiesEntry(client: QueryClient): object | undefined {
  return client.getQueryCache().find({ queryKey: authQueryKeys.capabilities() });
}

/** Did this api read `document` from its server? Not so a restored one, or one read elsewhere. */
export function isCapabilitiesRead(api: AuthApi, document: object): boolean {
  return readBy.get(document)?.has(api) === true;
}

/** Whether `answer` has what every supported server sends, and every form needs. */
function isDocument(answer: unknown): answer is Capabilities {
  const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
  if (!isObject(answer)) return false;
  const { login, registration, methods } = answer as Partial<Record<keyof Capabilities, unknown>>;
  return (
    isObject(login) &&
    Array.isArray((login as { oauth?: unknown }).oauth) &&
    isObject(registration) &&
    Array.isArray(methods) &&
    methods.length > 0
  );
}

/** How long nothing is asked of this api, in ms, after a read that failed. */
export function capabilitiesPause(api: AuthApi): number {
  const left = (failures.get(api)?.until ?? 0) - performance.now();
  // A timer may fire a little early.
  return left > 5 ? left : 0;
}

/** Let the next read start at once: a person asked, the network or the tab is back. */
function endPause(api: AuthApi): void {
  const failure = failures.get(api);
  if (failure) failures.set(api, { ...failure, until: 0 });
}

/** One request for all who ask while it is on its way, and none in the pause after a failed one. */
function ask(api: AuthApi, send: () => Promise<Capabilities>, late: (document: Capabilities) => void): Promise<Capabilities> {
  const before = underway.get(api);
  if (before) return before;
  const failure = failures.get(api);
  if (failure && capabilitiesPause(api) > 0) return Promise.reject(failure.error as Error);
  const number = ++requests;
  const request = new Promise<Capabilities>((resolve, reject) => {
    let over = false;
    const fail = (error: unknown): void => {
      if (over) return;
      over = true;
      const times = failures.get(api)?.times ?? 0;
      const pause = PAUSES_MS[Math.min(times, PAUSES_MS.length - 1)] ?? 0;
      failures.set(api, { error, times: times + 1, until: performance.now() + pause });
      reject(error as Error);
    };
    const timer = setTimeout(() => fail(new Error("no answer to the capabilities read")), ANSWER_WAIT_MS);
    send()
      .then((answer) => {
        if (!isDocument(answer)) throw new Error("the capabilities answer is not the document");
        if ((known.get(api)?.request ?? 0) > number) return;
        readBy.set(answer, new Set([api]));
        known.set(api, { document: answer, at: Date.now(), request: number });
        failures.delete(api);
        if (over) late(answer);
        else resolve(answer);
      })
      .catch(fail)
      .finally(() => clearTimeout(timer));
  });
  const done = (): void => void underway.delete(api);
  underway.set(api, request);
  request.then(done, done);
  return request;
}

/**
 * The query. It has its own rules instead of the host client's: no retries of
 * the library, because {@link keepReading} repeats a failed read; it is tried
 * offline too, so that a person is told; and it is never dropped from the cache.
 */
export function capabilitiesQuery(
  client: QueryClient,
  { api, capabilities: given }: CapabilitiesSource,
  send: () => Promise<Capabilities> = () => api.capabilities()
): FetchQueryOptions<Capabilities, StapelApiError> & {
  readonly initialData: () => Capabilities | undefined;
  readonly initialDataUpdatedAt: number;
} {
  const queryKey = authQueryKeys.capabilities();
  const kept =
    known.get(api) ??
    (isDocument(given?.initial) ? { document: given.initial, at: given.readAt ?? 0 } : undefined);
  return {
    queryKey,
    queryFn: async () => {
      const entry = capabilitiesEntry(client);
      const document = await ask(api, send, (answer) => {
        if (client.getQueryData(queryKey) === undefined) client.setQueryData(queryKey, answer);
      });
      if (entry) answeredFor.set(api, entry);
      return document;
    },
    // The default sharing, noting whose answer the shared object is.
    structuralSharing: (previous: unknown, next: unknown): unknown => {
      const document: unknown = replaceEqualDeep(previous, next);
      if (document !== next && isDocument(document) && isDocument(next)) {
        for (const reader of readBy.get(next) ?? []) {
          const latest = known.get(reader);
          if (latest?.document === next) known.set(reader, { ...latest, document });
          readBy.set(document, (readBy.get(document) ?? new Set()).add(reader));
        }
      }
      return document;
    },
    initialData: () => kept?.document,
    initialDataUpdatedAt: kept?.at ?? 0,
    staleTime: FRESH_MS,
    gcTime: Infinity,
    retry: false,
    networkMode: "always",
  };
}

/**
 * Read them unless there is a fresh answer or a read is on its way. Never rejects.
 * In the pause after a failed read this is that failure again.
 */
export function readCapabilities(client: QueryClient, source: CapabilitiesSource, staleTime: number = FRESH_MS): Promise<void> {
  return client.prefetchQuery({ ...capabilitiesQuery(client, source), staleTime });
}

/** Read them at once, for a person who does not want to wait for the pause to end. */
export function retryCapabilities(client: QueryClient, source: CapabilitiesSource): Promise<void> {
  endPause(source.api);
  return readCapabilities(client, source);
}

/** Put the failure back into an entry the host has emptied, so that every widget tells it. */
function showFailure(client: QueryClient, source: CapabilitiesSource): void {
  const failure = failures.get(source.api);
  const entry = client.getQueryCache().build(client, client.defaultQueryOptions(capabilitiesQuery(client, source)));
  if (!failure || entry.state.data !== undefined || entry.state.status === "error") return;
  const error = failure.error as StapelApiError;
  entry.setState({ status: "error", error, fetchFailureCount: 1, fetchFailureReason: error });
}

/** Somebody on the screen who needs the answer. */
interface Waiter extends CapabilitiesSource {
  /** Only one its own api has read will do. */
  readonly own: boolean;
}

interface Reader {
  readonly waiting: Set<Waiter>;
  /** Look whether there is something to read for; `now` does not wait for the pause to end. */
  look(now?: boolean): void;
  stop(): void;
}
const readers = new WeakMap<QueryClient, Reader>();

function startReader(client: QueryClient): Reader {
  const queryKey = authQueryKeys.capabilities();
  const hash = hashKey(queryKey);
  const waiting = new Set<Waiter>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /**
   * One without what they need, whose api has the shortest pause left, then the
   * fewest failures. An api is asked once for an entry others write to as well.
   */
  const unserved = (): Waiter | undefined => {
    const document = client.getQueryData<Capabilities>(queryKey);
    const entry = capabilitiesEntry(client);
    return [...waiting]
      .filter(
        ({ own, api }) =>
          document === undefined || (own && !isCapabilitiesRead(api, document) && answeredFor.get(api) !== entry)
      )
      .sort(
        ({ api: one }, { api: other }) =>
          capabilitiesPause(one) - capabilitiesPause(other) ||
          (failures.get(one)?.times ?? 0) - (failures.get(other)?.times ?? 0)
      )[0];
  };
  const look = (now = false): void => {
    clearTimeout(timer);
    if ((client.getQueryState(queryKey)?.fetchStatus ?? "idle") !== "idle") return;
    const waiter = unserved();
    if (!waiter) return;
    if (now) endPause(waiter.api);
    const pause = capabilitiesPause(waiter.api);
    if (pause > 0) {
      showFailure(client, waiter);
      rest(pause);
      return;
    }
    // A document of somebody else is asked for again, however fresh.
    const theirs = client.getQueryData(queryKey) !== undefined;
    void readCapabilities(client, waiter, theirs ? 0 : FRESH_MS);
  };
  const visible = (): boolean => document.visibilityState === "visible";
  const back = (): void => look(true);
  const seen = (): void => {
    if (visible()) look(true);
  };
  /** Look again after a pause; a hidden tab waits until it is looked at. */
  const rest = (ms: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (visible()) look();
    }, ms);
  };
  /** Look in a moment: several events in a row are one. */
  const soon = (): void => {
    clearTimeout(timer);
    timer = setTimeout(look);
  };
  const isOurs = (query: Query): boolean => hashKey(query.queryKey) === hash;
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (!isOurs(event.query as Query)) return;
    // The host cleared its cache.
    if (event.type === "removed") soon();
    if (event.type !== "updated" || event.query.state.fetchStatus !== "idle") return;
    if (event.action.type === "error") {
      const waiter = unserved();
      // A failure that is not of the request itself, a host's persister say, has a pause too.
      if (waiter) rest(capabilitiesPause(waiter.api) || PAUSES_MS[0]);
    } else if (event.action.type === "success" || event.action.type === "setState") {
      // `setState`: cancelled or reset by the host.
      soon();
    }
  });
  window.addEventListener("online", back);
  document.addEventListener("visibilitychange", seen);
  return {
    waiting,
    look,
    stop: () => {
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("online", back);
      document.removeEventListener("visibilitychange", seen);
    },
  };
}

/**
 * Call while something on the screen needs the answer; returns the end of that.
 * With `own` a document this api did not read itself is read again.
 */
export function keepReading(client: QueryClient, source: CapabilitiesSource, own = false): () => void {
  // One for each caller, whatever source it names.
  const waiter: Waiter = { api: source.api, capabilities: source.capabilities, own };
  let reader = readers.get(client);
  const first = reader === undefined;
  if (reader === undefined) {
    reader = startReader(client);
    readers.set(client, reader);
  }
  const { waiting, look, stop } = reader;
  waiting.add(waiter);
  // Not for every widget that mounts over a failure: the first has seen to it.
  if (first || client.getQueryState(authQueryKeys.capabilities())?.status !== "error") look();
  return () => {
    waiting.delete(waiter);
    if (waiting.size > 0) return;
    stop();
    readers.delete(client);
  };
}
