import { defaultPersistStorage } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import { guardFreeText, guardPii } from "./pii.js";
import { userHashOf } from "./hash.js";
import { devEnabled } from "./env.js";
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

async function deliverToProvider(
  provider: AnalyticsProvider,
  events: readonly AnalyticsEvent[]
): Promise<void> {
  for (const event of events) {
    if (event.kind === "identify" && provider.identify) {
      await provider.identify(event.userHash ?? "", event.props);
    } else if (event.kind === "page" && provider.page) {
      await provider.page(event.name, event.props);
    } else {
      await provider.track(event);
    }
  }
  await provider.flush?.();
}

/** Reject after `ms` so one provider that never settles cannot hold the rest. */
function withTimeout(work: Promise<void>, ms: number, name: string): Promise<void> {
  if (!Number.isFinite(ms) || ms <= 0) return work;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`provider ${name} did not settle within ${String(ms)} ms`));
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

let warnedSalt = false;

/**
 * The salt when the host gave none: the page origin, so two apps never share
 * a user hash and one app keeps it across devices. Logged once in
 * development: the origin differs between hosts of one app (a brand domain,
 * staging), which splits users; set `hashSalt` per app.
 */
function defaultSalt(): string {
  const origin = (globalThis as { location?: { origin?: string } }).location?.origin ?? "";
  if (devEnabled() && !warnedSalt) {
    warnedSalt = true;
    console.warn(
      `stapel.analytics hashSalt is not set: user ids are hashed with the page origin "${origin}"; ` +
        "set createAnalytics({ hashSalt }) to one stable value per app"
    );
  }
  return origin;
}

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
  const storage: PersistStorage = options.storage ?? defaultPersistStorage();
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

  const eventsKey = `${persistKey}:events`;
  const settledKey = `${persistKey}:settled`;
  const consentKey = `${persistKey}:consent`;
  const anonKey = `${persistKey}:anon`;

  let consent: ConsentState = options.consent ?? "pending";
  /** Every event some provider may still receive, oldest first. */
  let held: Held[] = [];
  let batch: InflightBatch | null = null;
  /** Per provider: the events of an attempt now in flight to it. */
  const inflight = new Map<string, ReadonlySet<Held>>();
  /** Events captured since the last flush started (the maxSize trigger). */
  let fresh = 0;
  let flushing = false;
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
   * While an identify of the current generation is hashing: the chain every
   * later call of that generation waits on, resolving to the hash the calls
   * are stamped with. Null when nothing is pending.
   */
  let waiting: Promise<string | undefined> | null = null;
  /** Bumped by `reset()`: a hash that settles for an older generation is never the subject. */
  let generation = 0;
  let hashSalt = options.hashSalt;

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
      // No provider: analytics is off. Nothing is queued or persisted, and a
      // queue an earlier build left behind is purged, never replayed.
      if (providers.size === 0) {
        await storage.del(eventsKey);
        await storage.del(settledKey);
        return;
      }
      const storedEvents = await storage.get(eventsKey);
      const storedSettled = await storage.get(settledKey);
      if (Array.isArray(storedEvents)) {
        const settledById =
          typeof storedSettled === "object" && storedSettled !== null
            ? (storedSettled as Record<string, unknown>)
            : {};
        const restored = (storedEvents as AnalyticsEvent[]).map((event) => {
          const names = settledById[event.id];
          return {
            event,
            settled: new Set(Array.isArray(names) ? names.map(String) : []),
          };
        });
        // Restored events precede anything captured before init finished.
        held = [...restored, ...held];
        evictOverflow();
      }
    } catch {
      // Storage unavailable — degrade to in-memory only.
    }
    if (providers.size > 0) await loadAnon();
  })();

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
          stateOf(name).dropped += 1;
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

  async function persistQueue(): Promise<void> {
    try {
      if (!anyOpen()) {
        await storage.del(eventsKey);
        await storage.del(settledKey);
        return;
      }
      const settled: Record<string, string[]> = {};
      for (const item of held) {
        if (item.settled.size > 0) settled[item.event.id] = [...item.settled];
      }
      await storage.set(settledKey, settled);
      await storage.set(eventsKey, held.map((item) => item.event));
    } catch {
      // Best-effort.
    }
  }

  /** Coalesce queue writes: a burst of events is one write. */
  function schedulePersist(): void {
    if (persistTimer !== null) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void ready.then(persistQueue);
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
    readonly subject: Subject;
    readonly sessionId: string;
    readonly ts: number;
  }

  function snapshot(): Snapshot {
    const now = Date.now();
    touchSession(now);
    return { subject, sessionId, ts: now };
  }

  /**
   * Accept one call. While an identify of this generation is still hashing,
   * the call waits for it (in call order) and carries the new hash; after
   * `reset()` it never waits on the previous user's identify.
   */
  function accept(kind: AnalyticsEventKind, name: string, props: Record<string, unknown>): void {
    const at = snapshot();
    const pending = waiting;
    if (pending === null) {
      enqueue(kind, name, props, at, userHash);
      return;
    }
    const next = pending.then((hash) => {
      enqueue(kind, name, props, at, hash);
      return hash;
    });
    chain(next);
  }

  /** Make `next` the chain later calls of this generation wait on. */
  function chain(work: Promise<string | undefined>): void {
    const next = work.catch(() => undefined);
    waiting = next;
    pendingOps.push(next);
    void next.then(() => {
      if (waiting === next) waiting = null;
    });
  }

  function enqueue(
    kind: AnalyticsEventKind,
    name: string,
    props: Record<string, unknown>,
    at: Snapshot,
    hash: string | undefined
  ): void {
    if (providers.size === 0) return;
    const event: AnalyticsEvent = {
      id: randomId(),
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
    current.attempts += 1;
    await Promise.all(
      granted().map(async ([name, provider]) => {
        const own = current.items.filter((item) => !item.settled.has(name));
        if (own.length === 0) return;
        const state = stateOf(name);
        inflight.set(name, new Set(own));
        try {
          await withTimeout(deliverToProvider(provider, stamped(own)), providerTimeoutMs, name);
          for (const item of own) {
            if (!item.settled.has(name)) {
              item.settled.add(name);
              state.delivered += 1;
            }
          }
        } catch (error) {
          state.failures += 1;
          state.lastError = String(error);
        } finally {
          inflight.delete(name);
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

  async function flush(): Promise<void> {
    reportThrottled();
    await ready;
    const ops = pendingOps;
    pendingOps = [];
    await Promise.all(ops);
    if (flushing) return;
    flushing = true;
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
      flushing = false;
      prune();
      await persistQueue();
    }
  }

  async function setConsent(state: ConsentState): Promise<void> {
    await ready;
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

  function page(name: string, props?: Record<string, unknown>): void {
    if (!anyOpen()) return;
    accept("page", name, guardPii(name, props ?? {}, piiMode, warnedPii));
  }

  function identify(userId: string, traits?: Record<string, unknown>): void {
    if (!anyOpen()) return;
    const guarded = guardPii("identify", traits ?? {}, piiMode, warnedPii);
    const gen = generation;
    const at = snapshot();
    // A failed digest (no WebCrypto) identifies nobody; later calls go on without a hash.
    const hashed = (waiting ?? Promise.resolve(undefined))
      .then(() => userHashOf(userId, (hashSalt ??= defaultSalt())))
      .catch(() => undefined);
    chain(
      hashed.then((hash) => {
        if (gen === generation) userHash = hash;
        if (hash === undefined) return undefined;
        enqueue("identify", "identify", guarded, at, hash);
        return hash;
      })
    );
  }

  function reset(): void {
    generation += 1;
    waiting = null;
    userHash = undefined;
    const next = randomId();
    subject = { anonId: next };
    sessionId = randomId();
    lastActivity = Date.now();
    for (const provider of providers.values()) {
      try {
        provider.reset?.();
      } catch {
        // A provider never breaks the facade.
      }
    }
    if (providers.size === 0) return;
    pendingOps.push(
      ready.then(async () => {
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
   * events it does not have yet and that are not already in flight to it.
   * What it took is marked delivered for that provider alone, so a second
   * call sends nothing twice, a provider without a beacon still receives the
   * events through the asynchronous flush, and a provider whose consent is
   * still pending keeps them waiting. The settled state is persisted with
   * the queue; a write the browser cuts short replays on the next page with
   * the same event ids (collectors dedupe by id).
   */
  function finalFlush(): void {
    reportThrottled();
    let asyncNeeded = false;
    for (const [name, provider] of granted()) {
      const flying = inflight.get(name);
      const own = held.filter((item) => !item.settled.has(name) && !(flying?.has(item) ?? false));
      if (own.length === 0) continue;
      let sent = false;
      if (provider.beacon !== undefined) {
        try {
          sent = provider.beacon(stamped(own));
        } catch {
          sent = false;
        }
      }
      if (!sent) {
        asyncNeeded = true;
        continue;
      }
      for (const item of own) item.settled.add(name);
      stateOf(name).delivered += own.length;
    }
    prune();
    if (persistTimer !== null) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (asyncNeeded) {
      void flush();
    } else {
      if (batch !== null && !batch.items.some(wanted)) {
        batch = null;
        clearRetryTimer();
      }
      void ready.then(persistQueue);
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
      // The first provider turns analytics on from this moment.
      if (first) pendingOps.push(ready.then(loadAnon));
    },
    unregister: (name) => {
      providers.delete(name);
      if (providers.size === 0) {
        held = [];
        batch = null;
        clearRetryTimer();
        schedulePersist();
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
