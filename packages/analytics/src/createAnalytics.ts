import { createRepository, defaultPersistStorage, memoryStorage } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import { guardFreeText, guardPii } from "./pii.js";
import { userHashOf } from "./hash.js";
import { devEnabled, online } from "./env.js";
import type { AnyEventDef } from "@stapel/core";
import type {
  Analytics,
  AnalyticsEvent,
  AnalyticsEventKind,
  AnalyticsOptions,
  AnalyticsProvider,
  AnalyticsProviderStatus,
  ConsentState,
} from "@stapel/core";

/** Exponential backoff delay for a batch delivery attempt (1-based). */
export function backoffDelay(attempt: number, baseMs: number): number {
  return Math.min(30_000, baseMs * 2 ** Math.max(0, attempt - 1));
}

/** Inactivity after which the next event opens a new session, ms. */
export const SESSION_IDLE_MS: number = 30 * 60 * 1000;

/** Default cap of events held for delivery (pending consent, offline). */
export const DEFAULT_MAX_QUEUED = 1000;

/** Delay that coalesces queue writes to storage, ms. */
const PERSIST_DEBOUNCE_MS = 250;

/**
 * How long a tab's persisted queue, and an event handed to a transport,
 * belong to it: another tab takes them over only after this much silence
 * (raised to twice `providerTimeoutMs` when that is longer), ms.
 */
export const LEASE_MS: number = 2 * 60 * 1000;

/** The anonymous id of one subject; a new one on every `reset()`. */
interface Subject {
  anonId?: string;
}

/** One event held until every provider that may still receive it is done with it. */
interface Held {
  readonly event: AnalyticsEvent;
  /** The subject it was captured under (absent when restored from storage). */
  readonly subject?: Subject;
  /** Providers done with this event: delivered (track or beacon) or given up. */
  readonly settled: Set<string>;
  /** When it was last handed to a transport; persisted before the request leaves. */
  sent?: number;
  /** Taken over while another tab's request may still be in flight: not sent before this time. */
  wait?: number;
  /** Written to this tab's persisted queue. */
  stored?: boolean;
}

/** A persisted event: the providers done with it and when it was last handed to a transport. */
interface Stored {
  e: AnalyticsEvent;
  s?: string[];
  t?: number;
}

/** One tab's persisted queue: written only by that tab, taken over by another after its lease or release. */
interface TabQueue {
  /** Last write (the lease). */
  t: number;
  /** The page unloaded and let it go. */
  r?: 1;
  q: Stored[];
}

interface InflightBatch {
  items: Held[];
  attempts: number;
}

interface ProviderState {
  delivered: number;
  failures: number;
  dropped: number;
  lastError?: string;
}

/** The kind of the barrier `reset()` places in the queue; never persisted or captured. */
const RESET = "reset";

const isReset = (event: AnalyticsEvent): boolean => (event.kind as string) === RESET;

/** A provider's own `reset`; a throw never breaks the facade. */
function resetOf(provider: AnalyticsProvider): void {
  try {
    provider.reset?.();
  } catch {
    // A provider never breaks the facade.
  }
}

async function deliverToProvider(
  provider: AnalyticsProvider,
  events: readonly AnalyticsEvent[]
): Promise<void> {
  for (const event of events) {
    if (isReset(event)) {
      resetOf(provider);
    } else if (event.kind === "identify" && provider.identify) {
      await provider.identify(event.userHash ?? "", event.props);
    } else if (event.kind === "page" && provider.page) {
      await provider.page(event.name, event.props);
    } else {
      await provider.track(event);
    }
  }
  await provider.flush?.();
}

/** How long `identify` waits for the user hash before going on without it, ms. */
export const HASH_TIMEOUT_MS = 2_000;

/** Reject after `ms` so work that never settles (a provider, a digest) cannot hold the rest. */
function withTimeout<T>(work: Promise<T>, ms: number, name: string): Promise<T> {
  if (!Number.isFinite(ms) || ms <= 0) return work;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${name} did not settle within ${String(ms)} ms`));
    }, ms);
    (timer as { unref?: () => void }).unref?.();
  });
  return Promise.race([work, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

/**
 * A random v4 UUID. `randomUUID` exists only in secure contexts;
 * `getRandomValues` is everywhere a browser runs.
 */
function randomId(): string {
  const crypto = globalThis.crypto as
    | { randomUUID?: () => string; getRandomValues?: (bytes: Uint8Array) => Uint8Array }
    | undefined;
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof crypto?.getRandomValues === "function") crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * A store, or memory where building it throws: the `localStorage` getter
 * throws `SecurityError` with cookies blocked or in a sandboxed frame, and
 * analytics never stops an app from starting.
 */
function orMemory(make: () => PersistStorage): PersistStorage {
  try {
    return make();
  } catch {
    return memoryStorage();
  }
}

/** A call parked behind a user hash; `hash` marks the identify that computes one. */
type Step = (() => unknown) & { hash?: boolean };

/**
 * The analytics facade (analytics-standard §2): a list of providers, each a
 * thin adapter, isolated from the others (a throw, a rejection or a timeout
 * marks only that provider undelivered); consent per provider class; an
 * offline queue on the core persist layer; batched delivery with
 * retry/backoff; a synchronous beacon on page hide; the PII and free-text
 * guards; a per-name rate cap; the subject (hashed user, anonymous id,
 * session) stamped on every event.
 */
export function createAnalytics(options: AnalyticsOptions = {}): Analytics {
  const providers = new Map<string, AnalyticsProvider>(
    Object.entries(options.providers ?? {})
  );
  const registry =
    options.registry !== undefined ? new Set(options.registry) : null;
  const piiMode = options.piiGuard ?? "strip";
  const persistKey = options.persistKey ?? "stapel-analytics";
  const storage: PersistStorage = options.storage ?? orMemory(defaultPersistStorage);
  const maxSize = options.batch?.maxSize ?? 20;
  const flushIntervalMs = options.batch?.flushIntervalMs ?? 10_000;
  const maxAttempts = options.batch?.maxAttempts ?? 5;
  const backoffBaseMs = options.batch?.backoffBaseMs ?? 500;
  const providerTimeoutMs = options.batch?.providerTimeoutMs ?? 10_000;
  const freeTextMode = options.freeText ?? "drop";
  const firstPartyConsent = options.firstPartyConsent;
  const rateMax =
    options.rateLimit === false ? Infinity : (options.rateLimit?.max ?? 20);
  const rateWindowMs =
    options.rateLimit === false ? 0 : (options.rateLimit?.windowMs ?? 10_000);
  /** Per-name rate window: start, accepted count, dropped count. */
  const windows = new Map<string, { start: number; count: number; dropped: number }>();

  const maxQueued = Math.max(1, options.batch?.maxQueued ?? DEFAULT_MAX_QUEUED);

  /** The queue of 0.4 and earlier, taken over once. */
  const eventsKey = `${persistKey}:events`;
  const settledKey = `${persistKey}:settled`;
  const queuePrefix = `${persistKey}:q:`;
  const tabKey = queuePrefix + randomId();
  const leaseMs = Math.max(LEASE_MS, 2 * providerTimeoutMs);
  /**
   * The queue store must apply a write when it is made: the write that
   * records a page-hide beacon has only the rest of that turn. localStorage
   * does; IndexedDB does not. App scope: like before, it survives sign-out
   * (`reset()` rotates the subject, it does not drop undelivered events).
   */
  const queueStore: PersistStorage =
    options.storage ?? orMemory(() => createRepository("analytics", { scope: "app", storage: "local" }));
  const consentKey = `${persistKey}:consent`;
  const anonKey = `${persistKey}:anon`;

  let consent: ConsentState = options.consent ?? "pending";
  /** Every event some provider may still receive, oldest first. */
  let held: Held[] = [];
  let batch: InflightBatch | null = null;
  /** Per provider: the events of an attempt still in flight to it (a timeout does not end it), and since when. */
  const inflight = new Map<string, { items: ReadonlySet<Held>; at: number }>();
  /** Queue syncs run one at a time (and under a Web Lock across tabs). */
  let syncing: Promise<unknown> = Promise.resolve();
  /** The page unloaded: what this tab still holds is released to the next one. */
  let released = false;
  /** Events captured since the last flush started (the maxSize trigger). */
  let fresh = 0;
  /** The delivery run under way: a second `flush` waits for it. */
  let flushing: Promise<void> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  let evicted = 0;
  const status = new Map<string, ProviderState>();
  const warnedPii = new Set<string>();
  const warnedRegistry = new Set<string>();
  const warnedDouble = new Set<string>();
  const warnedFreeText = new Set<string>();
  /** Dev-only: the tracked() event name whose handler is currently running. */
  let trackedScopeName: string | null = null;
  /** In-flight async work (identify hashing, persist writes) awaited by flush. */
  let pendingOps: Promise<unknown>[] = [];
  /**
   * Calls parked while an identify hashes, in call order: later calls,
   * identifies and the barriers of `reset()`. Drained one by one, so every
   * call carries the hash of the identify before it.
   */
  const steps: Step[] = [];
  /** The drain of `steps`; null when nothing is parked. */
  let draining: Promise<void> | null = null;
  /** Bumped by each reset barrier: an identify still hashing across one is dropped (page hide). */
  let generation = 0;
  let warnedHash = false;
  const hashSalt = options.hashSalt ?? "";
  /** While off (no provider): the last identify and page, in memory only, replayed on the first `register`. */
  let keptIdentify: [string, Record<string, unknown> | undefined, Snapshot] | undefined;
  let keptPage: [string, Record<string, unknown> | undefined, Snapshot] | undefined;
  /**
   * Whether this facade has taken over the persisted queue (restored it when
   * a provider was there). A facade that never had one neither writes nor
   * deletes it, so a tab without providers leaves another tab's queue alone.
   */
  let owned = false;

  /** The subject stamped on every event. */
  let userHash: string | undefined;
  let subject: Subject = {};
  let sessionId = randomId();
  let lastActivity = Date.now();

  /**
   * Load (or create) and persist the anonymous id; only while some provider
   * exists. A subject a `reset()` replaced meanwhile is filled in but not
   * persisted: the reset persists its own.
   */
  async function loadAnon(): Promise<void> {
    const target = subject;
    try {
      const stored = await storage.get(anonKey);
      target.anonId ??= typeof stored === "string" && stored !== "" ? stored : randomId();
      if (target === subject && stored !== target.anonId) await storage.set(anonKey, target.anonId);
    } catch {
      target.anonId ??= randomId();
    }
  }

  async function purgeLegacy(): Promise<void> {
    try {
      await storage.del(eventsKey);
      await storage.del(settledKey);
    } catch {
      // Best-effort.
    }
  }

  async function purge(): Promise<void> {
    await purgeLegacy();
    try {
      for (const key of await queueStore.keys()) if (key.startsWith(queuePrefix)) await queueStore.del(key);
    } catch {
      // Best-effort.
    }
  }

  /**
   * Turn on (a provider is there): take over the persisted queue (it
   * precedes anything captured meanwhile), then the anonymous id.
   */
  async function start(): Promise<void> {
    owned = true;
    let legacy = false;
    try {
      const storedEvents = await storage.get(eventsKey);
      const storedSettled = await storage.get(settledKey);
      if (Array.isArray(storedEvents)) {
        legacy = true;
        const settledById =
          typeof storedSettled === "object" && storedSettled !== null
            ? (storedSettled as Record<string, unknown>)
            : {};
        // Restored events precede anything captured before init finished.
        held = [
          ...(storedEvents as AnalyticsEvent[]).map((event) => {
            const names = settledById[event.id];
            return { event, settled: new Set(Array.isArray(names) ? names.map(String) : []) };
          }),
          ...held,
        ];
        evictOverflow();
      }
    } catch {
      // Storage unavailable — degrade to in-memory only.
    }
    await persistQueue();
    if (legacy) await purgeLegacy();
    await loadAnon();
  }

  /**
   * Consent is restored either way. No provider: analytics is off, and the
   * persisted queue stays untouched for the first `register` (or another
   * tab) unless `purgeWhenOff` asks to delete it.
   */
  const ready: Promise<void> = (async () => {
    try {
      const storedConsent = await storage.get(consentKey);
      if (
        storedConsent === "granted" ||
        storedConsent === "denied" ||
        storedConsent === "pending"
      ) {
        consent = storedConsent;
      }
    } catch {
      // Storage unavailable — degrade to in-memory only.
    }
    if (providers.size > 0) await start();
    else if (options.purgeWhenOff === true) await purge();
  })();
  /** `ready`, then the latest start or purge: what queue writes wait for. */
  let loaded = ready;

  function stateOf(name: string): ProviderState {
    let state = status.get(name);
    if (state === undefined) {
      state = { delivered: 0, failures: 0, dropped: 0 };
      status.set(name, state);
    }
    return state;
  }

  /** The consent that governs one provider. */
  function consentFor(provider: AnalyticsProvider): ConsentState {
    return provider.firstParty === true && firstPartyConsent !== undefined
      ? firstPartyConsent
      : consent;
  }

  function anyAllowed(): boolean {
    for (const provider of providers.values()) {
      if (consentFor(provider) === "granted") return true;
    }
    return false;
  }

  /** Whether any provider can still ever receive an event (none registered: off). */
  function anyOpen(): boolean {
    for (const provider of providers.values()) {
      if (consentFor(provider) !== "denied") return true;
    }
    return false;
  }

  /** Providers allowed to receive now, by name. */
  function granted(): [string, AnalyticsProvider][] {
    return [...providers.entries()].filter(([, p]) => consentFor(p) === "granted");
  }

  /** Whether a granted provider still lacks `item`. */
  function wanted(item: Held): boolean {
    if ((item.wait ?? 0) > Date.now()) return false;
    for (const [name, provider] of providers) {
      if (consentFor(provider) === "granted" && !item.settled.has(name)) return true;
    }
    return false;
  }

  /**
   * Forget the events no provider can still receive: every provider that is
   * granted or pending is done with them. With no provider left, all of them.
   */
  function prune(): void {
    const open = [...providers.entries()].filter(([, p]) => consentFor(p) !== "denied");
    held = held.filter((item) => open.some(([name]) => !item.settled.has(name)));
  }

  /** The cap on held events: the oldest go first, counted per provider, logged once. */
  function evictOverflow(): void {
    if (held.length <= maxQueued) return;
    const gone = held.splice(0, held.length - maxQueued);
    for (const item of gone) {
      for (const [name, provider] of providers) {
        if (consentFor(provider) !== "denied" && !item.settled.has(name)) {
          // An evicted barrier still resets the providers it did not reach.
          if (isReset(item.event)) resetOf(provider);
          else stateOf(name).dropped += 1;
        }
      }
    }
    if (evicted === 0) {
      console.warn(
        `stapel.analytics queue full: dropping the oldest events (cap ${String(maxQueued)})`
      );
    }
    evicted += gone.length;
  }

  /** Fill the anonymous id an event was captured without (before restore): its own subject's. */
  function stamped(items: readonly Held[]): AnalyticsEvent[] {
    return items.map(({ event, subject: own }) => {
      const anonId = (own ?? subject).anonId;
      return event.anonId === undefined && anonId !== undefined ? { ...event, anonId } : event;
    });
  }

  /**
   * Write this tab's queue whole, in one call made now: the tab is its only
   * writer, so the write needs no read and lands within a page-hide turn on
   * a synchronous store. Empty: the key goes.
   */
  function writeQueue(): Promise<void> {
    const kept = held.filter((item) => !isReset(item.event));
    try {
      const record: TabQueue = {
        t: Date.now(),
        ...(released ? { r: 1 as const } : {}),
        q: kept.map(({ event, settled, sent }) => ({
          e: event,
          ...(settled.size > 0 ? { s: [...settled] } : {}),
          ...(sent !== undefined ? { t: sent } : {}),
        })),
      };
      return (kept.length > 0 ? queueStore.set(tabKey, record) : queueStore.del(tabKey)).then(
        () => {
          for (const item of kept) item.stored = true;
        },
        () => undefined
      );
    } catch {
      return Promise.resolve();
    }
  }

  /**
   * Reconcile with the other tabs, then write: events this tab stored that
   * another tab has since taken over are its now; the queue of a tab that
   * unloaded or went silent past its lease is taken over (an event it had
   * handed to a transport waits out the lease, then goes with its own id).
   */
  async function syncQueue(): Promise<void> {
    if (!owned) return;
    if (!anyOpen()) {
      // The last provider went away: the queue goes with it.
      owned = providers.size > 0;
      await purge();
      return;
    }
    try {
      const now = Date.now();
      if (held.some((item) => item.stored === true) && (await queueStore.get(tabKey)) === undefined) {
        held = held.filter((item) => item.stored !== true);
      }
      const ids = new Set(held.map((item) => item.event.id));
      const taken: Held[] = [];
      const gone: string[] = [];
      for (const key of await queueStore.keys()) {
        if (!key.startsWith(queuePrefix) || key === tabKey) continue;
        const other = (await queueStore.get(key)) as TabQueue | undefined;
        if (!Array.isArray(other?.q) || (other.r !== 1 && now - other.t < leaseMs)) continue;
        for (const { e, s, t } of other.q) {
          if (ids.has(e.id)) continue;
          ids.add(e.id);
          taken.push({ event: e, settled: new Set(s), ...(t !== undefined ? { sent: t, wait: t + leaseMs } : {}) });
        }
        gone.push(key);
      }
      if (taken.length > 0) {
        held = [...taken, ...held];
        evictOverflow();
      }
      await writeQueue();
      // Written into this tab's queue first: a crash in between repeats, never loses.
      for (const key of gone) await queueStore.del(key);
    } catch {
      // Best-effort.
    }
  }

  function persistQueue(): Promise<void> {
    const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks;
    const next = syncing.then(() =>
      locks !== undefined ? locks.request(queuePrefix, syncQueue).catch(syncQueue) : syncQueue()
    );
    syncing = next.catch(() => undefined);
    return syncing as Promise<void>;
  }

  /** Coalesce queue writes: a burst of events is one write. */
  function schedulePersist(): void {
    if (persistTimer !== null) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void loaded.then(persistQueue);
    }, PERSIST_DEBOUNCE_MS);
    (persistTimer as { unref?: () => void }).unref?.();
  }

  function clearRetryTimer(): void {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleRetry(delayMs: number): void {
    if (retryTimer !== null) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void flush();
    }, delayMs);
    (retryTimer as { unref?: () => void }).unref?.();
  }

  function touchSession(now: number): void {
    if (now - lastActivity > SESSION_IDLE_MS) sessionId = randomId();
    lastActivity = now;
  }

  /** The subject and time of a call, taken when it is made. */
  interface Snapshot {
    /** The event id, minted with the call: a replay keeps it. */
    readonly id: string;
    readonly subject: Subject;
    readonly sessionId: string;
    readonly ts: number;
  }

  function snapshot(): Snapshot {
    const now = Date.now();
    touchSession(now);
    return { id: randomId(), subject, sessionId, ts: now };
  }

  /**
   * Accept one call. While an identify is hashing, the call is parked behind
   * it (in call order, with its own time and subject) and carries the hash;
   * at most `maxQueued` calls are parked.
   */
  function accept(
    kind: AnalyticsEventKind,
    name: string,
    props: Record<string, unknown>,
    at: Snapshot = snapshot()
  ): void {
    const run = (): void => {
      enqueue(kind, name, props, at, userHash);
    };
    if (draining === null) run();
    else if (steps.length < maxQueued) park(run);
  }

  /** Park a step; the first one starts the drain, which runs them in order. */
  function park(step: Step): void {
    steps.push(step);
    if (draining !== null) return;
    draining = (async () => {
      for (let next = steps.shift(); next !== undefined; next = steps.shift()) {
        try {
          await next();
        } catch {
          // One step never stalls the rest.
        }
      }
      draining = null;
    })();
    pendingOps.push(draining);
  }

  function enqueue(
    kind: AnalyticsEventKind,
    name: string,
    props: Record<string, unknown>,
    at: Snapshot,
    hash: string | undefined
  ): void {
    // Re-checked for a call parked behind the hash: consent may be denied meanwhile.
    if (!anyOpen()) return;
    const event: AnalyticsEvent = {
      id: at.id,
      kind,
      name,
      props,
      ...(hash !== undefined ? { userHash: hash } : {}),
      ...(at.subject.anonId !== undefined ? { anonId: at.subject.anonId } : {}),
      sessionId: at.sessionId,
      ts: at.ts,
    };
    held.push({ event, subject: at.subject, settled: new Set<string>() });
    fresh += 1;
    evictOverflow();
    for (const provider of providers.values()) {
      try {
        provider.capture?.(event);
      } catch {
        // An observer never breaks the facade.
      }
    }
    schedulePersist();
    if (anyAllowed() && fresh >= maxSize) {
      void flush();
    }
  }

  /**
   * One delivery attempt for the current batch: each granted provider gets
   * the events of the batch it does not have yet. True = the batch left the
   * pipeline (every granted provider is done with it, or it was given up).
   */
  async function attemptBatch(): Promise<boolean> {
    const current = batch;
    if (current === null) return true;
    // The attempt time is persisted before any request leaves, and a batch
    // another tab took over meanwhile is left to it.
    const now = Date.now();
    for (const item of current.items) item.sent = now;
    await persistQueue();
    current.items = current.items.filter((item) => held.includes(item));
    current.attempts += 1;
    await Promise.all(
      granted().map(async ([name, provider]) => {
        const own = current.items.filter((item) => !item.settled.has(name));
        if (own.length === 0) return;
        const state = stateOf(name);
        const attempt = { items: new Set(own), at: Date.now() };
        inflight.set(name, attempt);
        const settle = (): void => {
          for (const item of own) {
            if (!item.settled.has(name)) {
              item.settled.add(name);
              if (!isReset(item.event)) state.delivered += 1;
            }
          }
        };
        const done = (): void => {
          if (inflight.get(name) === attempt) inflight.delete(name);
          // No longer in flight anywhere: a restore may send it at once.
          for (const item of own) {
            if (![...inflight.values()].some((other) => other.items.has(item))) delete item.sent;
          }
        };
        const work = deliverToProvider(provider, stamped(own));
        // A delivery that lands after its timeout still counts.
        work.then(() => {
          settle();
          done();
        }, done);
        try {
          await withTimeout(work, providerTimeoutMs, name);
          settle();
        } catch (error) {
          state.failures += 1;
          state.lastError = String(error);
        }
      })
    );
    const failing = granted()
      .filter(([name]) => current.items.some((item) => !item.settled.has(name)))
      .map(([name]) => name);
    if (failing.length === 0) {
      batch = null;
      clearRetryTimer();
      prune();
      return true;
    }
    if (current.attempts >= maxAttempts) {
      for (const name of failing) {
        for (const item of current.items) {
          if (!item.settled.has(name)) {
            item.settled.add(name);
            stateOf(name).dropped += 1;
          }
        }
      }
      console.warn(
        `[stapel analytics] dropping a batch of ${String(current.items.length)} event(s) ` +
          `after ${String(current.attempts)} attempts; undelivered to: ${failing.join(", ")}`
      );
      batch = null;
      clearRetryTimer();
      prune();
      return true;
    }
    scheduleRetry(backoffDelay(current.attempts, backoffBaseMs));
    return false;
  }

  /** The events of an attempt still in flight to a provider, within the lease. */
  function flying(name: string): ReadonlySet<Held> | undefined {
    const attempt = inflight.get(name);
    return attempt !== undefined && Date.now() - attempt.at < leaseMs ? attempt.items : undefined;
  }

  async function flush(): Promise<void> {
    reportThrottled();
    await loaded;
    const ops = pendingOps;
    pendingOps = [];
    await Promise.all(ops);
    flushing ??= deliver().finally(() => {
      flushing = null;
    });
    return flushing;
  }

  async function deliver(): Promise<void> {
    fresh = 0;
    try {
      if (!anyAllowed()) return;
      for (;;) {
        if (batch === null) {
          const items = held.filter(wanted).slice(0, maxSize);
          if (items.length === 0) break;
          batch = { items, attempts: 0 };
        }
        const settled = await attemptBatch();
        if (!settled) break;
      }
    } finally {
      prune();
      await persistQueue();
    }
  }

  async function setConsent(state: ConsentState): Promise<void> {
    await loaded;
    consent = state;
    try {
      await storage.set(consentKey, state);
    } catch {
      // Best-effort.
    }
    if (state === "denied") {
      if (!anyOpen()) {
        held = [];
        batch = null;
        clearRetryTimer();
      }
      // Nothing waits for a denied provider any more.
      prune();
      await persistQueue();
      return;
    }
    if (state === "granted") {
      await flush();
    }
  }

  function reportThrottled(): void {
    for (const [name, window] of windows) {
      if (window.dropped > 0) {
        console.warn(`stapel.analytics throttled ${name} ${String(window.dropped)}`);
        window.dropped = 0;
      }
    }
  }

  /** Rate cap: true when `name` may record now (counts the admission). */
  function admit(name: string): boolean {
    if (rateMax === Infinity) return true;
    const now = Date.now();
    let window = windows.get(name);
    if (window !== undefined && now - window.start >= rateWindowMs) {
      if (window.dropped > 0) {
        console.warn(`stapel.analytics throttled ${name} ${String(window.dropped)}`);
      }
      window = undefined;
    }
    if (window === undefined) {
      window = { start: now, count: 0, dropped: 0 };
      windows.set(name, window);
    }
    if (window.count < rateMax) {
      window.count += 1;
      return true;
    }
    window.dropped += 1;
    return false;
  }

  function track(
    event: string | AnyEventDef,
    props?: Record<string, unknown>
  ): void {
    const name = typeof event === "string" ? event : event.name;
    // Dev-only: a flow.* emission while a tracked() handler runs = double count
    // (the flow step is already auto-instrumented). frontend-guardrails §3.2.
    if (
      trackedScopeName !== null &&
      trackedScopeName !== name &&
      name.startsWith("flow.")
    ) {
      const key = `${trackedScopeName}→${name}`;
      if (!warnedDouble.has(key)) {
        warnedDouble.add(key);
        console.warn(
          `[stapel analytics] double-count: "${trackedScopeName}" is recorded by a ` +
            `wrapper (ix(…) / tracked()) around a handler that also steps flow "${name}". ` +
            `A flow-stepping control is already instrumented: tag it with ` +
            `ix.flow(mark, handlers) instead (interaction canon §2.3).`
        );
      }
    }
    if (!anyOpen()) return;
    if (registry && !registry.has(name) && !warnedRegistry.has(name)) {
      warnedRegistry.add(name);
      console.warn(
        `[stapel analytics] event "${name}" is not in the registry ` +
          "(analytics-standard §1.1) — delivered anyway; declare it in events.json."
      );
    }
    const guarded = guardFreeText(
      name,
      guardPii(name, props ?? {}, piiMode, warnedPii),
      freeTextMode,
      warnedFreeText
    );
    if (!admit(name)) return;
    accept("track", name, guarded);
  }

  function page(name: string, props?: Record<string, unknown>, at: Snapshot = snapshot()): void {
    if (providers.size === 0) {
      keptPage = [name, props, at];
      return;
    }
    if (!anyOpen()) return;
    accept("page", name, guardPii(name, props ?? {}, piiMode, warnedPii), at);
  }

  function identify(
    userId: string,
    traits?: Record<string, unknown>,
    at: Snapshot = snapshot()
  ): void {
    if (providers.size === 0) {
      keptIdentify = [userId, traits, at];
      return;
    }
    if (!anyOpen()) return;
    const guarded = guardPii("identify", traits ?? {}, piiMode, warnedPii);
    const step: Step = async () => {
      const gen = generation;
      // No WebCrypto (an insecure context), or a digest that never settles:
      // nobody is identified, and the calls parked behind go on without a hash.
      const hash = await withTimeout(userHashOf(userId, hashSalt), HASH_TIMEOUT_MS, "the user hash").catch(
        () => {
          if (devEnabled() && !warnedHash) {
            warnedHash = true;
            console.warn("stapel.analytics identify skipped: no user hash (no crypto.subtle, or a timeout)");
          }
          return undefined;
        }
      );
      if (gen !== generation) return;
      userHash = hash;
      if (hash !== undefined) enqueue("identify", "identify", guarded, at, hash);
    };
    step.hash = true;
    park(step);
  }

  /**
   * Sign-out. The subject rotates at once; the user hash is forgotten at the
   * barrier, in call order: calls parked behind an identify still carry that
   * user, and each provider gets its `reset` after the events before it.
   */
  function reset(): void {
    keptIdentify = undefined;
    const next = randomId();
    subject = { anonId: next };
    sessionId = randomId();
    lastActivity = Date.now();
    const barrier = (): void => {
      generation += 1;
      userHash = undefined;
      for (const provider of providers.values()) {
        // A denied provider gets nothing more, so it is reset now.
        if (consentFor(provider) === "denied") resetOf(provider);
      }
      if (!anyOpen()) return;
      held.push({
        event: { id: randomId(), kind: RESET as string as AnalyticsEventKind, name: RESET, props: {}, sessionId, ts: Date.now() },
        settled: new Set<string>(),
      });
    };
    if (draining === null) barrier();
    else park(barrier);
    if (providers.size === 0) return;
    pendingOps.push(
      loaded.then(async () => {
        try {
          await storage.set(anonKey, next);
        } catch {
          // Best-effort.
        }
      })
    );
  }

  /**
   * Page hide (`visibilitychange` to hidden, then `pagehide`; either may come
   * alone): each granted provider with a synchronous beacon gets exactly the
   * events it does not have yet and that are not in flight to it (an attempt
   * that timed out may still land, so it counts as in flight within the
   * lease). A beacon the browser accepted is the receipt: what it took is
   * marked delivered for that provider alone, so a second call sends nothing
   * twice, a provider without a beacon still receives the events through the
   * asynchronous flush, and a provider whose consent is still pending keeps
   * them waiting. This tab's queue is written in the same turn; on an unload
   * it is released, so the next page takes over what is left at once, except
   * the events in flight, which wait out the lease and then go again with
   * their own ids.
   */
  function finalFlush(event?: Event): void {
    // An unload (not the back/forward cache) lets go of what is left.
    if (event?.type === "pagehide" && (event as { persisted?: boolean }).persisted !== true) released = true;
    reportThrottled();
    // Calls parked behind a hash join the queue now, with the hash they have
    // (the identify itself is skipped), so the beacon sees them.
    for (const step of steps.splice(0)) if (step.hash !== true) step();
    let asyncNeeded = false;
    for (const [name, provider] of granted()) {
      const busy = flying(name);
      let own = held.filter(
        (item) => !item.settled.has(name) && !(busy?.has(item) ?? false) && (item.wait ?? 0) <= Date.now()
      );
      // In order: the events before a reset barrier, the provider's reset, the rest.
      while (own.length > 0) {
        const cut = own.findIndex((item) => isReset(item.event));
        const part = cut < 0 ? own : own.slice(0, cut);
        let sent = part.length === 0;
        // Offline, an accepted beacon would be a receipt for nothing: the events stay for the next page.
        if (!sent && provider.beacon !== undefined && online()) {
          try {
            sent = provider.beacon(stamped(part));
          } catch {
            sent = false;
          }
        }
        if (!sent) {
          asyncNeeded = true;
          break;
        }
        for (const item of part) item.settled.add(name);
        stateOf(name).delivered += part.length;
        if (cut < 0) break;
        resetOf(provider);
        own[cut]?.settled.add(name);
        own = own.slice(cut + 1);
      }
    }
    prune();
    if (persistTimer !== null) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    // Recorded in this turn: a page that unloads runs nothing later.
    if (owned && anyOpen()) void writeQueue();
    if (asyncNeeded) {
      void flush();
    } else if (batch !== null && !batch.items.some(wanted)) {
      batch = null;
      clearRetryTimer();
    }
  }

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", finalFlush);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") finalFlush();
    });
  }

  const interval = setInterval(() => {
    if (anyAllowed() && (batch !== null || held.some(wanted))) {
      void flush();
    } else if (owned) {
      // The lease, and the queues of tabs that are gone.
      void persistQueue();
    }
  }, flushIntervalMs);
  (interval as { unref?: () => void }).unref?.();

  const facade: Analytics = {
    track,
    identify,
    page,
    flush,
    setConsent,
    getConsent: () => consent,
    register: (name, provider) => {
      const first = providers.size === 0;
      providers.set(name, provider);
      if (!first) return;
      // The first provider turns analytics on: the persisted queue, then the
      // identify and page made while off (the visit is not anonymous).
      pendingOps.push((loaded = loaded.then(start)));
      if (keptIdentify !== undefined) identify(...keptIdentify);
      if (keptPage !== undefined) page(...keptPage);
      keptIdentify = keptPage = undefined;
    },
    unregister: (name) => {
      providers.delete(name);
      if (providers.size === 0) {
        held = [];
        batch = null;
        clearRetryTimer();
        pendingOps.push((loaded = loaded.then(persistQueue)));
      }
    },
    reset,
    getStatus: (): readonly AnalyticsProviderStatus[] =>
      [...providers.entries()].map(([name, provider]) => {
        const state = stateOf(name);
        return {
          name,
          firstParty: provider.firstParty === true,
          delivered: state.delivered,
          failures: state.failures,
          dropped: state.dropped,
          ...(state.lastError !== undefined ? { lastError: state.lastError } : {}),
        };
      }),
  };
  if (devEnabled()) {
    facade.__trackedScope = (eventName: string): (() => void) => {
      const prev = trackedScopeName;
      trackedScopeName = eventName;
      return () => {
        trackedScopeName = prev;
      };
    };
  }
  return facade;
}
