import { defaultPersistStorage } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import { guardFreeText, guardPii } from "./pii.js";
import { sha256Hex } from "./hash.js";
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

interface InflightBatch {
  events: AnalyticsEvent[];
  attempts: number;
  /** Provider names that already accepted this batch (never re-called). */
  delivered: Set<string>;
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

function randomId(): string {
  const crypto = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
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

  const eventsKey = `${persistKey}:events`;
  const consentKey = `${persistKey}:consent`;
  const anonKey = `${persistKey}:anon`;

  let consent: ConsentState = options.consent ?? "pending";
  let queue: AnalyticsEvent[] = [];
  let batch: InflightBatch | null = null;
  /** Batches delivered to every allowed provider, waiting for pending ones. */
  let parked: InflightBatch[] = [];
  let flushing = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let seq = 0;
  const status = new Map<string, ProviderState>();
  const warnedPii = new Set<string>();
  const warnedRegistry = new Set<string>();
  const warnedDouble = new Set<string>();
  const warnedFreeText = new Set<string>();
  /** Dev-only: the tracked() event name whose handler is currently running. */
  let trackedScopeName: string | null = null;
  /** In-flight async work (identify hashing, persist writes) awaited by flush. */
  let pendingOps: Promise<unknown>[] = [];
  /** Serializes identify hashing so enqueue order matches call order. */
  let identifyChain: Promise<void> = Promise.resolve();

  /** The subject stamped on every event. */
  let userHash: string | undefined;
  let anonId: string | undefined;
  let sessionId = randomId();
  let lastActivity = Date.now();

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
      const storedEvents = await storage.get(eventsKey);
      if (Array.isArray(storedEvents)) {
        // Restored events precede anything captured before init finished.
        queue = [...(storedEvents as AnalyticsEvent[]), ...queue];
      }
      const storedAnon = await storage.get(anonKey);
      if (typeof storedAnon === "string" && storedAnon !== "") {
        anonId = storedAnon;
      } else {
        anonId = randomId();
        await storage.set(anonKey, anonId);
      }
    } catch {
      // Storage unavailable — degrade to in-memory only.
      anonId ??= randomId();
    }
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

  /** Whether any provider can still ever receive an event. */
  function anyOpen(): boolean {
    if (providers.size === 0) return consent !== "denied";
    for (const provider of providers.values()) {
      if (consentFor(provider) !== "denied") return true;
    }
    return false;
  }

  /** Fill the anonymous id an event was enqueued without (before restore). */
  function stamped(events: readonly AnalyticsEvent[]): AnalyticsEvent[] {
    return events.map((event) =>
      event.anonId === undefined && anonId !== undefined ? { ...event, anonId } : event
    );
  }

  async function persistQueue(): Promise<void> {
    try {
      const pending = [
        ...parked.flatMap((p) => p.events),
        ...(batch ? batch.events : []),
        ...queue,
      ];
      if (!anyOpen()) {
        await storage.del(eventsKey);
        return;
      }
      await storage.set(eventsKey, pending);
    } catch {
      // Best-effort.
    }
  }

  function schedulePersist(): void {
    pendingOps.push(ready.then(persistQueue));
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

  function enqueue(
    kind: AnalyticsEventKind,
    name: string,
    props: Record<string, unknown>,
    identifyHash?: string
  ): void {
    seq += 1;
    const now = Date.now();
    touchSession(now);
    const hash = identifyHash ?? userHash;
    const event: AnalyticsEvent = {
      id: `${String(now)}-${String(seq)}`,
      kind,
      name,
      props,
      ...(hash !== undefined ? { userHash: hash } : {}),
      ...(anonId !== undefined ? { anonId } : {}),
      sessionId,
      ts: now,
    };
    queue.push(event);
    for (const provider of providers.values()) {
      try {
        provider.capture?.(event);
      } catch {
        // An observer never breaks the facade.
      }
    }
    schedulePersist();
    if (anyAllowed() && queue.length >= maxSize) {
      void flush();
    }
  }

  /**
   * One delivery attempt for the current batch, to every provider allowed
   * now. True = the batch left the pipeline (delivered, parked for pending
   * providers, or dropped).
   */
  async function attemptBatch(): Promise<boolean> {
    const current = batch;
    if (current === null) return true;
    current.attempts += 1;
    const events = stamped(current.events);
    await Promise.all(
      [...providers.entries()].map(async ([name, provider]) => {
        if (current.delivered.has(name) || consentFor(provider) !== "granted") return;
        const state = stateOf(name);
        try {
          await withTimeout(deliverToProvider(provider, events), providerTimeoutMs, name);
          current.delivered.add(name);
          state.delivered += events.length;
        } catch (error) {
          state.failures += 1;
          state.lastError = String(error);
        }
      })
    );
    const failing = [...providers.entries()]
      .filter(([name, p]) => consentFor(p) === "granted" && !current.delivered.has(name))
      .map(([name]) => name);
    if (failing.length === 0) {
      const waiting = [...providers.entries()].some(
        ([name, p]) => consentFor(p) === "pending" && !current.delivered.has(name)
      );
      if (waiting) parked.push(current);
      batch = null;
      clearRetryTimer();
      return true;
    }
    if (current.attempts >= maxAttempts) {
      for (const name of failing) stateOf(name).dropped += 1;
      console.warn(
        `[stapel analytics] dropping a batch of ${String(current.events.length)} event(s) ` +
          `after ${String(current.attempts)} attempts; undelivered to: ${failing.join(", ")}`
      );
      batch = null;
      clearRetryTimer();
      return true;
    }
    scheduleRetry(backoffDelay(current.attempts, backoffBaseMs));
    return false;
  }

  /** Parked batches go back in front once a pending provider is granted. */
  function unpark(): void {
    if (parked.length === 0) return;
    const resumable = parked.filter((p) =>
      [...providers.entries()].some(
        ([name, provider]) => consentFor(provider) === "granted" && !p.delivered.has(name)
      )
    );
    parked = parked.filter((p) => !resumable.includes(p));
    for (const p of resumable.reverse()) {
      p.attempts = 0;
      if (batch === null) batch = p;
      else queue.unshift(...p.events);
    }
  }

  async function flush(): Promise<void> {
    reportThrottled();
    await ready;
    const ops = pendingOps;
    pendingOps = [];
    await Promise.all(ops);
    if (flushing) return;
    flushing = true;
    try {
      if (!anyAllowed()) return;
      unpark();
      for (;;) {
        if (batch === null) {
          unpark();
          if (batch === null) {
            if (queue.length === 0 || providers.size === 0) break;
            batch = {
              events: queue.splice(0, maxSize),
              attempts: 0,
              delivered: new Set<string>(),
            };
          }
        }
        const settled = await attemptBatch();
        if (!settled) break;
      }
    } finally {
      flushing = false;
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
      // Nothing waits for a denied provider any more.
      parked = [];
      if (!anyOpen()) {
        queue = [];
        batch = null;
        clearRetryTimer();
      }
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
    if (!anyOpen()) return;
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
    enqueue("track", name, guarded);
  }

  function page(name: string, props?: Record<string, unknown>): void {
    if (!anyOpen()) return;
    enqueue("page", name, guardPii(name, props ?? {}, piiMode, warnedPii));
  }

  function identify(userId: string, traits?: Record<string, unknown>): void {
    if (!anyOpen()) return;
    const guarded = guardPii("identify", traits ?? {}, piiMode, warnedPii);
    identifyChain = identifyChain
      .then(() => sha256Hex(userId))
      .then((hash) => {
        userHash = hash;
        enqueue("identify", "identify", guarded, hash);
      });
    pendingOps.push(identifyChain);
  }

  function reset(): void {
    userHash = undefined;
    anonId = randomId();
    sessionId = randomId();
    lastActivity = Date.now();
    const next = anonId;
    pendingOps.push(
      ready.then(async () => {
        anonId = next;
        try {
          await storage.set(anonKey, next);
        } catch {
          // Best-effort.
        }
      })
    );
  }

  /**
   * Page hide: hand everything undelivered to each allowed provider through
   * its synchronous beacon. Providers without one get a best-effort async
   * flush. Delivery is at-least-once: the persisted queue may replay events a
   * beacon already carried; providers dedupe by event id.
   */
  function finalFlush(): void {
    reportThrottled();
    const pending = stamped([...(batch ? batch.events : []), ...queue]);
    let allBeaconed = pending.length > 0;
    for (const [name, provider] of providers) {
      if (consentFor(provider) !== "granted") continue;
      const own = batch !== null && batch.delivered.has(name) ? stamped(queue) : pending;
      if (own.length === 0) continue;
      if (provider.beacon !== undefined) {
        let sent = false;
        try {
          sent = provider.beacon(own);
        } catch {
          sent = false;
        }
        if (sent) {
          stateOf(name).delivered += own.length;
          continue;
        }
      }
      allBeaconed = false;
    }
    if (allBeaconed) {
      batch = null;
      queue = [];
      clearRetryTimer();
      void persistQueue();
      return;
    }
    void flush();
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
    if (anyAllowed() && (queue.length > 0 || batch !== null || parked.length > 0)) {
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
      providers.set(name, provider);
    },
    unregister: (name) => {
      providers.delete(name);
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
