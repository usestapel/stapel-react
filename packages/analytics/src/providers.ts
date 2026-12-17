import type { AnalyticsEvent, AnalyticsProvider, StapelClient } from "@stapel/core";
import { online } from "./env.js";

/** Dev provider: logs every event via console.debug. Never throws. */
export function consoleProvider(): AnalyticsProvider {
  const log = (...args: unknown[]): void => {
    try {
      console.debug("[stapel analytics]", ...args);
    } catch {
      // Never throws — a broken console must not fail a batch.
    }
  };
  return {
    track: (event) => {
      log(event.kind, event.name, event.props);
    },
    identify: (userHash, traits) => {
      log("identify", userHash, traits ?? {});
    },
    page: (name, props) => {
      log("page", name, props ?? {});
    },
  };
}

export interface StapelCollectorOptions {
  /** Collector origin, e.g. `https://api.example.com`. */
  readonly baseUrl?: string;
  /**
   * Alternatively reuse a `StapelClient` (its base URL, auth headers and
   * error envelope handling).
   */
  readonly client?: StapelClient;
  /** Source write key (analytics-standard §3); sent in the batch body. */
  readonly writeKey?: string;
  /** Injectable fetch (tests). */
  readonly fetch?: typeof globalThis.fetch;
  /**
   * The product's own collector is first-party (governed by
   * `firstPartyConsent`). Default true; pass false for a collector run by
   * someone else.
   */
  readonly firstParty?: boolean;
}

const COLLECTOR_PATH = "/analytics/api/v1/events";

/** The emitter context sent with every batch. */
const CONTEXT = { platform: "web", sdk: "@stapel/analytics" };

/**
 * Built-in provider for the stapel-analytics ingest endpoint: buffers
 * events handed over by the facade and POSTs `{events: [...]}` to
 * `{base}/analytics/api/events` on flush (one request per facade batch).
 * During page teardown (document hidden) it prefers `navigator.sendBeacon`
 * so the final batch survives navigation; otherwise fetch with keepalive.
 * On a failed send the buffer is surrendered back to the facade's retry
 * (the facade re-delivers the batch, repopulating the buffer).
 */
export function stapelCollectorProvider(
  options: StapelCollectorOptions
): AnalyticsProvider {
  const baseUrl = options.baseUrl ?? options.client?.baseUrl;
  if (baseUrl === undefined) {
    throw new Error("stapelCollectorProvider requires a baseUrl or a client");
  }
  const endpoint = `${baseUrl.replace(/\/+$/, "")}${COLLECTOR_PATH}`;
  let buffer: AnalyticsEvent[] = [];

  /** The ingest body (stapel-analytics `IngestSerializer`, wire spelling). */
  function bodyOf(events: readonly AnalyticsEvent[]): Record<string, unknown> {
    const body: Record<string, unknown> = {
      events: events.map(({ anonId, sessionId, ...rest }) => ({
        ...rest,
        ...(anonId !== undefined ? { anon_id: anonId } : {}),
        ...(sessionId !== undefined ? { session_id: sessionId } : {}),
      })),
      context: CONTEXT,
    };
    const first = events[0];
    if (first?.anonId !== undefined) body["anon_id"] = first.anonId;
    if (first?.sessionId !== undefined) body["session_id"] = first.sessionId;
    if (options.writeKey !== undefined) body["write_key"] = options.writeKey;
    return body;
  }

  function beacon(events: readonly AnalyticsEvent[]): boolean {
    if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") {
      return false;
    }
    return navigator.sendBeacon(
      endpoint,
      new Blob([JSON.stringify(bodyOf(events))], { type: "application/json" })
    );
  }

  async function send(events: readonly AnalyticsEvent[]): Promise<void> {
    const body = bodyOf(events);

    const teardown =
      typeof document !== "undefined" &&
      document.visibilityState === "hidden" &&
      typeof navigator !== "undefined" &&
      typeof navigator.sendBeacon === "function" &&
      online();
    if (teardown) {
      const accepted = navigator.sendBeacon(
        endpoint,
        new Blob([JSON.stringify(body)], { type: "application/json" })
      );
      if (accepted) return;
      // Beacon rejected (payload too large / unsupported) — fall through.
    }

    if (options.client) {
      await options.client.post(COLLECTOR_PATH, body);
      return;
    }
    const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    });
    if (!response.ok) {
      throw new Error(
        `[stapel analytics] collector responded ${String(response.status)}`
      );
    }
  }

  return {
    firstParty: options.firstParty ?? true,
    beacon,
    track: (event) => {
      buffer.push(event);
    },
    flush: async () => {
      if (buffer.length === 0) return;
      const events = buffer;
      buffer = [];
      await send(events);
    },
  };
}

