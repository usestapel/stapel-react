/**
 * Analytics facade types (analytics-standard.md §1–2). Packages and hosts
 * talk to the facade only — never to providers directly
 * (frontend-standard §4.7).
 */

import type { PersistStorage } from "../storage.js";
import type { AnyEventDef, EventProps } from "./events.js";

export type AnalyticsEventKind = "track" | "page" | "identify";

export type ConsentState = "granted" | "denied" | "pending";

export type PiiGuardMode = "strip" | "warn" | "off";

/** A captured event as providers receive it (PII-guarded, user id hashed). */
export interface AnalyticsEvent {
  /**
   * Facade-assigned random UUID: globally unique, and the same on every
   * retry, beacon and replay of this event (collectors dedupe by it).
   */
  readonly id: string;
  readonly kind: AnalyticsEventKind;
  /** track: registry event name; page: page name; identify: `"identify"`. */
  readonly name: string;
  /** track/page props or identify traits, after the PII guard. */
  readonly props: Record<string, unknown>;
  /**
   * The pseudonymous user: SHA-256 hex of `hashSalt + userId` (unsalted by
   * default), on every event after `identify` until `reset`. Pseudonymous,
   * not anonymous: whoever knows the salt (it ships in the bundle) can test
   * a guessed id, so a short or sequential id is recoverable.
   */
  readonly userHash?: string;
  /** Anonymous device id (persisted; rotated by `reset`). */
  readonly anonId?: string;
  /** Session id (per facade instance and 30 minutes of inactivity). */
  readonly sessionId?: string;
  /** Epoch ms at capture time. */
  readonly ts: number;
}

/**
 * A fan-out target. Only `track` is mandatory: events of kind `page` /
 * `identify` fall back to `track(event)` when the dedicated method is
 * absent (the event carries its `kind`). `flush` is called after each
 * delivered batch and on page teardown — batching providers (like the
 * Stapel collector) send there. A rejected/thrown delivery marks the whole
 * batch as undelivered for this provider; it will be retried.
 */
export interface AnalyticsProvider {
  track(event: AnalyticsEvent): void | Promise<void>;
  identify?(
    userHash: string,
    traits?: Record<string, unknown>
  ): void | Promise<void>;
  page?(name: string, props?: Record<string, unknown>): void | Promise<void>;
  flush?(): void | Promise<void>;
  /**
   * Sign-out, for providers that keep a user. Called in call order: after
   * every event accepted before the facade's `reset()` was delivered to this
   * provider (by `track`/`identify`/`page` or `beacon`), before any event
   * after it.
   */
  reset?(): void;
  /**
   * Called synchronously for every event the facade accepts (after consent,
   * rate cap and the prop guards), before batching. For in-process
   * observers such as a test recorder; delivery still goes through `track`.
   */
  capture?(event: AnalyticsEvent): void;
  /**
   * Synchronous last-chance delivery on page hide (`navigator.sendBeacon`).
   * Returns true when the events were handed over. Without it the facade
   * falls back to an asynchronous `track` + `flush` that may not finish.
   */
  beacon?(events: readonly AnalyticsEvent[]): boolean;
  /**
   * A first-party provider (the product's own collector) is governed by
   * `AnalyticsOptions.firstPartyConsent`; every other provider waits for the
   * visitor's consent (`setConsent("granted")`). Default false.
   */
  readonly firstParty?: boolean;
}

/** Delivery state of one provider, for a debug screen. */
export interface AnalyticsProviderStatus {
  readonly name: string;
  readonly firstParty: boolean;
  /** Events this provider accepted. */
  readonly delivered: number;
  /** Delivery attempts that threw, rejected or timed out. */
  readonly failures: number;
  /** Events this provider will never receive: given up after `maxAttempts` or evicted by `batch.maxQueued`. */
  readonly dropped: number;
  readonly lastError?: string;
}

export interface AnalyticsBatchOptions {
  /** Queue length that triggers an automatic flush. Default 20. */
  readonly maxSize?: number;
  /** Periodic flush interval, ms. Default 10000. */
  readonly flushIntervalMs?: number;
  /** Delivery attempts per batch before it is dropped. Default 5. */
  readonly maxAttempts?: number;
  /** Base of the exponential retry backoff, ms. Default 500. */
  readonly backoffBaseMs?: number;
  /**
   * How long one provider may take to accept a batch before the attempt
   * counts as failed for that provider alone, ms. Default 10000.
   */
  readonly providerTimeoutMs?: number;
  /**
   * Most events held for delivery (consent pending, offline, retrying);
   * beyond it the oldest are dropped, counted in `getStatus().dropped` and
   * logged once as `stapel.analytics queue full`. Default 1000.
   */
  readonly maxQueued?: number;
}

export interface AnalyticsRateLimit {
  /** Events per name accepted within one window. Default 20. */
  readonly max?: number;
  /** Window length, ms. Default 10000. */
  readonly windowMs?: number;
}

export interface AnalyticsOptions {
  /**
   * Initial named providers (more via `register`/`unregister`); give them
   * here when you can. An empty list is off: nothing new is queued or
   * persisted and no anonymous id is created; only the last `identify` and
   * the last `page` are kept, in memory, and replayed on the first
   * `register`, which also restores and delivers a queue an earlier page
   * persisted. A facade without providers never deletes that queue (it may
   * be another tab's) unless `purgeWhenOff` is set; unregistering the last
   * provider deletes it.
   */
  readonly providers?: Record<string, AnalyticsProvider>;
  /**
   * Delete the persisted queue at start when there is no provider ("off"
   * also clears what an earlier page left). Default false: the queue stays
   * for the first `register`. Do not set it when another tab or surface
   * shares the same `persistKey`: a tab without providers would delete the
   * queue of one that has them.
   */
  readonly purgeWhenOff?: boolean;
  /**
   * Salt of the user hash: `userHash` is SHA-256 of `hashSalt + userId`
   * (plain concatenation, no separator), the backend's `hash_user_id` with
   * the same `USER_HASH_SALT`. Default `""`: the hash of the bare id, as in
   * earlier releases. To salt, set the same value on the web, the backend
   * (`USER_HASH_SALT`) and every mobile client; the KMP client has no salt
   * option yet, so do not salt while you have mobile clients. Changing it
   * changes every user's hash. Not a secret (it ships in the bundle): for
   * short or sequential user ids, identify with an opaque id instead.
   */
  readonly hashSalt?: string;
  /**
   * Event registry (analytics-standard §1.1): `track` with a name outside
   * it logs a dev console.warn but still delivers — the hard gate is the
   * eslint rule against the project's events.json.
   */
  readonly registry?: readonly string[];
  /**
   * Initial consent when none has been persisted yet. Default `"pending"`.
   * A state persisted by `setConsent` takes precedence on recreation.
   */
  readonly consent?: ConsentState;
  /** PII guard mode for prop/trait values. Default `"strip"`. */
  readonly piiGuard?: PiiGuardMode;
  /**
   * Free-text guard for `track` props: a string value longer than 64
   * characters or holding whitespace is not a declared fact but user text,
   * and is rejected with `stapel.analytics pii rejected <name> <prop>`.
   * `"drop"` removes the prop; `"throw"` throws from `track`. Default
   * `"drop"` in every environment.
   */
  readonly freeText?: "drop" | "throw";
  /**
   * Per-name rate cap for `track`: at most `max` events per `windowMs`
   * (default 20 per 10 000 ms). Drops are counted and logged once per window
   * as `stapel.analytics throttled <name> <n>`. `false` disables the cap.
   */
  readonly rateLimit?: AnalyticsRateLimit | false;
  /**
   * The legal basis for first-party providers (`firstParty: true`), set by
   * the host from its terms: `"granted"` delivers to them while the visitor's
   * consent is still pending or denied. Default: first-party providers
   * follow the visitor's consent like every other provider.
   */
  readonly firstPartyConsent?: ConsentState;
  readonly batch?: AnalyticsBatchOptions;
  /** Storage key prefix for the offline queue + consent. Default `"stapel-analytics"`. */
  readonly persistKey?: string;
  /**
   * Storage override (tests, custom stores); when given it holds everything,
   * the queue included. Default: consent and the anonymous id in IndexedDB →
   * localStorage → memory; the delivery queue in localStorage (a page-hide
   * write must land synchronously), memory where it is blocked.
   */
  readonly storage?: PersistStorage;
}

export interface Analytics {
  /**
   * Queue a registry event. No-op while consent is `"denied"`.
   *
   * Two forms (frontend-guardrails §3.1):
   *  - `track(name, props?)` — the low-level string form, kept for library
   *    auto-instrumentation (`flow.<id>.<step>`); in app code the eslint rule
   *    steers callers to the typed form.
   *  - `track(event, props)` — the typed form: `event` is a {@link defineEvent}
   *    object, `props` is checked against its schema (required props enforced,
   *    unknown props rejected, `oneOf` narrowed).
   */
  track(event: string, props?: Record<string, unknown>): void;
  track<E extends AnyEventDef>(event: E, props: EventProps<E>): void;
  /**
   * Queue an identify. The raw `userId` never leaves the facade: providers
   * see its SHA-256 hex (salted with `hashSalt` when set). Traits pass the
   * PII guard. Without WebCrypto (an insecure context) or when the digest
   * does not settle within 2 s, nobody is identified (a development warning)
   * and later calls go on without a hash. Calls made while the hash is
   * computed wait for it (in call order) and carry it.
   */
  identify(userId: string, traits?: Record<string, unknown>): void;
  /** Queue a page view. */
  page(name: string, props?: Record<string, unknown>): void;
  /** Deliver everything queued (one delivery attempt per pending batch). */
  flush(): Promise<void>;
  /**
   * Consent gate (analytics-standard §1.4): `"pending"` buffers,
   * `"granted"` flushes the buffer, `"denied"` drops it (memory +
   * persisted) and turns subsequent calls into no-ops. Persisted.
   */
  setConsent(state: ConsentState): Promise<void>;
  /** Current consent state (after async restore; see `flush`). */
  getConsent(): ConsentState;
  /** Register a provider at runtime (merge semantics). */
  register(name: string, provider: AnalyticsProvider): void;
  unregister(name: string): void;
  /**
   * Sign-out: rotate the anonymous id and the session, forget the user hash.
   * An ordered barrier: calls made before it (also those waiting for an
   * identify's hash) keep that user and reach each provider before its
   * `reset`; calls after it carry no user hash.
   * Optional on the seam; `@stapel/analytics` implements it.
   */
  reset?(): void;
  /** Per-provider delivery state. Optional on the seam. */
  getStatus?(): readonly AnalyticsProviderStatus[];
  /**
   * @internal Dev-only double-count detector (frontend-guardrails §3.2).
   * `tracked()` opens a scope around its wrapped handler; a `flow.*` emission
   * inside that scope is a `tracked()`-over-a-flow-step double count and warns.
   * Returns a closer. Absent (undefined) in production builds — callers guard
   * with `?.`.
   */
  __trackedScope?(eventName: string): () => void;
}
