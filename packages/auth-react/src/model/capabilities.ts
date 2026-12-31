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
import { askedToWait } from "./answerHeaders.js";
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
/** A read without an answer counts as failed after this; its answer is taken until the next read starts. */
const ANSWER_WAIT_MS = 15_000;
/** Only a person ends a request without an answer before it is this old: a slow server may still answer. */
const HANGING_MS = 45_000;
/** Pauses before each repeat of a failed read, give or take a fifth; the last one stays. */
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
  /** The server asked for this pause (`Retry-After`): only a person ends it early. */
  readonly asked: boolean;
  /** Until then the request may still be answered, and only a person ends it; 0 where it is over. */
  readonly open: number;
}
const failures = new WeakMap<AuthApi, Failure>();
/** The request on its way, for everybody who asks meanwhile. */
const underway = new WeakMap<AuthApi, Underway>();
interface Underway {
  readonly request: Promise<Capabilities>;
  /** Sends it anew, for the same callers. */
  readonly start: () => void;
  /** A person asked for it. */
  pressed: boolean;
}
/** Where a person has asked for the read that is about to start. */
const pressed = new WeakSet<AuthApi>();
/** How to end the request without an answer, also one that counts as failed. */
const hanging = new WeakMap<AuthApi, Set<() => void>>();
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

/**
 * The pause after the failure number `times`, spread so that browsers which
 * failed together do not come back together. The first is a second or more.
 */
function pauseAfter(times: number): number {
  const spread = 0.2 * (2 * Math.random() - 1);
  return (PAUSES_MS[Math.min(times, PAUSES_MS.length - 1)] ?? 0) * (1 + (times === 0 ? Math.abs(spread) : spread));
}

/** Let the next read start at once: a person asked, the network or the tab is back. */
function endPause(api: AuthApi, person = false): void {
  const failure = failures.get(api);
  if (failure && (person || !failure.asked)) failures.set(api, { ...failure, until: person ? 0 : failure.open });
}

/** Of every reader: look again, as a request that counted as failed is over. */
const looks = new Set<() => void>();

type Send = (signal: AbortSignal) => Promise<Capabilities>;

/** One request for all who ask while it is on its way, and none in the pause after a failed one. */
function ask(api: AuthApi, send: Send, late: (document: Capabilities) => void): Promise<Capabilities> {
  const before = underway.get(api);
  if (before) return before.request;
  const failure = failures.get(api);
  if (failure && capabilitiesPause(api) > 0) return Promise.reject(failure.error as Error);
  let start = (): void => undefined;
  const request = new Promise<Capabilities>((resolve, reject) => {
    let over = false;
    start = () => {
      const number = ++requests;
      const wire = new AbortController();
      let ended = false;
      const times = failures.get(api)?.times ?? 0;
      const own = pauseAfter(times);
      // Also for one that has counted as failed and is refused later: its pause starts then.
      const fail = (error: unknown, open = 0): void => {
        if (ended) return;
        const wanted = askedToWait(api, error);
        const until = Math.max(open, performance.now()) + Math.max(own, wanted);
        failures.set(api, { error, times: times + 1, until, asked: wanted > own, open });
        reject(error as Error);
      };
      const timer = setTimeout(() => {
        fail(new Error("no answer to the capabilities read"), performance.now() + HANGING_MS - ANSWER_WAIT_MS);
        over = true;
      }, ANSWER_WAIT_MS);
      const sent = hanging.get(api) ?? new Set();
      // One on the wire at a time: a server that does not answer gets no pile of them.
      for (const endEarlier of [...sent]) endEarlier();
      const end = (): void => {
        ended = true;
        clearTimeout(timer);
        sent.delete(end);
        wire.abort();
      };
      hanging.set(api, sent.add(end));
      send(wire.signal)
        .then((answer) => {
          if (ended) return;
          if (!isDocument(answer)) throw new Error("the capabilities answer is not the document");
          if ((known.get(api)?.request ?? 0) > number) return;
          readBy.set(answer, new Set([api]));
          known.set(api, { document: answer, at: Date.now(), request: number });
          failures.delete(api);
          if (over) late(answer);
          else resolve(answer);
        })
        .catch((error: unknown) => fail(error))
        .finally(() => {
          clearTimeout(timer);
          sent.delete(end);
          if (over && !ended) for (const look of [...looks]) look();
        });
    };
    start();
  });
  const done = (): void => void underway.delete(api);
  underway.set(api, { request, start, pressed: pressed.delete(api) });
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
  send: Send = (signal) => api.capabilities({ signal })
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
        const document = client.getQueryData<Capabilities>(queryKey);
        if (document === undefined || !isCapabilitiesRead(api, document)) client.setQueryData(queryKey, answer);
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

/**
 * Read them at once, for a person who does not want to wait: neither for the pause to
 * end nor for a request that hangs, which is ended. Nothing more while a read that a
 * person asked for is on its way.
 */
export async function retryCapabilities(client: QueryClient, source: CapabilitiesSource): Promise<void> {
  const { api } = source;
  const running = underway.get(api);
  if (!running?.pressed) {
    endPause(api, true);
    if (running) {
      running.pressed = true;
      running.start();
    } else pressed.add(api);
  }
  await readCapabilities(client, source);
  pressed.delete(api);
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
  const over = (): void => {
    if (visible()) look();
  };
  looks.add(over);
  window.addEventListener("online", back);
  document.addEventListener("visibilitychange", seen);
  return {
    waiting,
    look,
    stop: () => {
      clearTimeout(timer);
      unsubscribe();
      looks.delete(over);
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
