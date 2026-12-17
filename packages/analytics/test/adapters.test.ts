import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "@stapel/core";
import type { AnalyticsEvent, AnalyticsProvider } from "@stapel/core";
import { createAnalytics, stapelCollectorProvider } from "../src/index.js";

function sink(extra: Partial<AnalyticsProvider> = {}): AnalyticsProvider & { got: AnalyticsEvent[] } {
  const got: AnalyticsEvent[] = [];
  return {
    got,
    track: (event) => {
      got.push(event);
    },
    ...extra,
  };
}


/** Every event persisted in any tab's queue under the default persist key. */
async function persisted(storage: { keys(): Promise<string[]> | string[]; get(key: string): Promise<unknown> }): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const key of await storage.keys()) {
    if (key.startsWith("stapel-analytics:q:")) out.push(...((await storage.get(key)) as { q: unknown[] }).q);
  }
  return out;
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  warn.mockRestore();
  vi.useRealTimers();
});

describe("a list of isolated adapters", () => {
  it("a provider that never settles times out alone; the others keep receiving", async () => {
    const hanging = sink({ flush: () => new Promise<void>(() => undefined) });
    const fine = sink();
    const a = createAnalytics({
      providers: { hanging, fine },
      consent: "granted",
      storage: memoryStorage(),
      batch: { providerTimeoutMs: 30, backoffBaseMs: 10, maxAttempts: 2 },
    });
    a.track("a.b.one", {});
    await a.flush();
    a.track("a.b.two", {});
    await a.flush();
    expect(fine.got.map((e) => e.name)).toEqual(["a.b.one", "a.b.two"]);
    const status = a.getStatus?.() ?? [];
    expect(status.find((s) => s.name === "hanging")?.failures).toBeGreaterThan(0);
    expect(status.find((s) => s.name === "hanging")?.lastError).toContain("did not settle");
    expect(status.find((s) => s.name === "fine")?.delivered).toBe(2);
  });
});

describe("consent per provider class", () => {
  it("first-party granted by host config delivers while the visitor's consent is pending; third-party waits", async () => {
    const own = sink({ firstParty: true });
    const vendor = sink();
    const a = createAnalytics({
      providers: { own, vendor },
      storage: memoryStorage(),
      firstPartyConsent: "granted",
    });
    a.track("a.b.c", {});
    await a.flush();
    expect(own.got).toHaveLength(1);
    expect(vendor.got).toHaveLength(0);
    await a.setConsent("granted");
    expect(vendor.got.map((e) => e.name)).toEqual(["a.b.c"]);
    expect(own.got).toHaveLength(1); // never re-delivered
  });

  it("denied: the third party never receives; the first party keeps its legal basis", async () => {
    const own = sink({ firstParty: true });
    const vendor = sink();
    const a = createAnalytics({
      providers: { own, vendor },
      storage: memoryStorage(),
      firstPartyConsent: "granted",
    });
    a.track("a.b.c", {});
    await a.flush();
    await a.setConsent("denied");
    a.track("a.b.d", {});
    await a.flush();
    expect(own.got.map((e) => e.name)).toEqual(["a.b.c", "a.b.d"]);
    expect(vendor.got).toHaveLength(0);
  });

  it("without firstPartyConsent every provider follows the visitor's consent (unchanged)", async () => {
    const own = sink({ firstParty: true });
    const a = createAnalytics({ providers: { own }, storage: memoryStorage() });
    a.track("a.b.c", {});
    await a.flush();
    expect(own.got).toHaveLength(0);
  });
});

describe("page hide", () => {
  it("hands the queue to each provider's synchronous beacon", () => {
    const beaconed: AnalyticsEvent[][] = [];
    const p = sink({
      beacon: (events) => {
        beaconed.push([...events]);
        return true;
      },
    });
    const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage() });
    a.track("a.b.c", {});
    window.dispatchEvent(new Event("pagehide"));
    expect(beaconed.map((b) => b.map((e) => e.name))).toEqual([["a.b.c"]]);
  });

  it("the collector's beacon is navigator.sendBeacon with the ingest body", () => {
    const send = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", { value: send, configurable: true });
    const collector = stapelCollectorProvider({ baseUrl: "https://api.test", writeKey: "wk" });
    const ok = collector.beacon?.([
      { id: "1", kind: "track", name: "a.b.c", props: {}, ts: 1, anonId: "anon", sessionId: "sess" },
    ]);
    expect(ok).toBe(true);
    expect(send).toHaveBeenCalledWith("https://api.test/analytics/api/v1/events", expect.any(Blob));
    expect(collector.firstParty).toBe(true);
  });
});

/** A provider that records what its beacon carried. */
function beaconing(extra: Partial<AnalyticsProvider> = {}) {
  const beaconed: AnalyticsEvent[][] = [];
  const provider = sink({
    beacon: (events) => {
      beaconed.push([...events]);
      return true;
    },
    ...extra,
  });
  return Object.assign(provider, { beaconed });
}

function hideDocument(): () => void {
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
  return () => {
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  };
}

describe("page hide delivers each event once per provider", () => {
  it("a beacon to every granted provider keeps the events a consent-pending provider still waits for", async () => {
    const own = beaconing({ firstParty: true });
    const vendor = sink();
    const a = createAnalytics({
      providers: { own, vendor },
      storage: memoryStorage(),
      firstPartyConsent: "granted",
    });
    a.track("a.b.c", {});
    await a.flush(); // own receives through track; nothing beaconed yet
    a.track("a.b.d", {});
    window.dispatchEvent(new Event("pagehide"));
    expect(own.beaconed.map((b) => b.map((e) => e.name))).toEqual([["a.b.d"]]);
    await a.setConsent("granted");
    expect(vendor.got.map((e) => e.name)).toEqual(["a.b.c", "a.b.d"]);
    expect(own.got.map((e) => e.name)).toEqual(["a.b.c"]); // never re-sent after the beacon
  });

  it("a provider that beaconed is not re-sent the batch the others still need", async () => {
    const withBeacon = beaconing();
    const without = sink();
    const a = createAnalytics({
      providers: { withBeacon, without },
      consent: "granted",
      storage: memoryStorage(),
    });
    a.track("a.b.c", {});
    window.dispatchEvent(new Event("pagehide"));
    await a.flush();
    expect(withBeacon.beaconed.flat().map((e) => e.name)).toEqual(["a.b.c"]);
    expect(withBeacon.got).toEqual([]);
    expect(without.got.map((e) => e.name)).toEqual(["a.b.c"]);
  });

  it("visibilitychange followed by pagehide beacons once", async () => {
    const p = beaconing();
    const slow = sink(); // no beacon: its async delivery is still under way at pagehide
    const a = createAnalytics({ providers: { p, slow }, consent: "granted", storage: memoryStorage() });
    a.track("a.b.c", {});
    const restore = hideDocument();
    window.dispatchEvent(new Event("pagehide"));
    restore();
    await a.flush();
    expect(p.beaconed.flat().map((e) => e.name)).toEqual(["a.b.c"]);
    expect(p.got).toEqual([]);
    expect(slow.got.map((e) => e.name)).toEqual(["a.b.c"]);
  });

  it("the beaconed state survives a reload: the next page sends only to the provider that missed it", async () => {
    const storage = memoryStorage();
    const own = beaconing({ firstParty: true });
    const a = createAnalytics({
      providers: { own, vendor: sink() },
      storage,
      firstPartyConsent: "granted",
    });
    a.track("a.b.c", {});
    window.dispatchEvent(new Event("pagehide"));
    await a.flush();
    const own2 = beaconing({ firstParty: true });
    const vendor2 = sink();
    const b = createAnalytics({
      providers: { own: own2, vendor: vendor2 },
      storage,
      firstPartyConsent: "granted",
    });
    await b.setConsent("granted");
    expect(vendor2.got.map((e) => e.name)).toEqual(["a.b.c"]);
    expect(own2.got).toEqual([]);
  });
});

describe("event ids", () => {
  it("are UUIDs: two instances started in the same millisecond never collide", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    const p1 = sink();
    const p2 = sink();
    const a1 = createAnalytics({ providers: { p1 }, consent: "granted", storage: memoryStorage() });
    const a2 = createAnalytics({ providers: { p2 }, consent: "granted", storage: memoryStorage() });
    a1.track("a.b.c", {});
    a2.track("a.b.c", {});
    await a1.flush();
    await a2.flush();
    now.mockRestore();
    expect(p1.got[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(p1.got[0]?.id).not.toBe(p2.got[0]?.id);
  });

  it("an event keeps its id across a retry and a beacon", async () => {
    let fail = true;
    const seen: string[] = [];
    const flaky = beaconing({
      track: (event) => {
        seen.push(event.id);
        if (fail) throw new Error("offline");
      },
    });
    const a = createAnalytics({
      providers: { flaky },
      consent: "granted",
      storage: memoryStorage(),
      batch: { backoffBaseMs: 60_000 },
    });
    a.track("a.b.c", {});
    await a.flush(); // attempt 1 fails
    await a.flush(); // attempt 2 fails
    window.dispatchEvent(new Event("pagehide"));
    fail = false;
    const id = seen[0];
    expect(id).toBeTruthy();
    expect(seen).toEqual([id, id]);
    expect(flaky.beaconed.flat().map((e) => e.id)).toEqual([id]);
  });
});

describe("held events", () => {
  it("are capped while consent is pending: the oldest go first, counted and logged once", async () => {
    const vendor = sink();
    const a = createAnalytics({
      providers: { vendor },
      storage: memoryStorage(),
      batch: { maxQueued: 3 },
      rateLimit: false,
    });
    for (let i = 1; i <= 5; i += 1) a.track(`a.b.e${String(i)}`, {});
    await a.setConsent("granted");
    expect(vendor.got.map((e) => e.name)).toEqual(["a.b.e3", "a.b.e4", "a.b.e5"]);
    const capped = warn.mock.calls.filter((c: unknown[]) => String(c[0]).includes("queue full"));
    expect(capped).toHaveLength(1);
    expect(a.getStatus?.().find((s) => s.name === "vendor")?.dropped).toBe(2);
  });

  it("are persisted once per burst, not once per event", async () => {
    const base = memoryStorage();
    let writes = 0;
    const storage = {
      ...base,
      set: (key: string, value: unknown) => {
        if (key.includes(":q:")) writes += 1;
        return base.set(key, value);
      },
    };
    vi.useFakeTimers();
    const a = createAnalytics({ providers: { later: { track: () => undefined } }, storage, rateLimit: false });
    for (let i = 0; i < 50; i += 1) a.track("a.b.c", { i });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(writes).toBeLessThanOrEqual(2);
    expect(await persisted(base)).toHaveLength(50);
    void a;
  });
});

describe("the subject on every event", () => {
  it("track and page carry the user hash after identify, the anonymous id and the session; reset rotates them", async () => {
    const p = sink();
    const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage() });
    a.identify("user-1");
    await a.flush();
    a.track("a.b.c", {});
    a.page("home");
    await a.flush();
    const [, tracked, paged] = p.got;
    expect(tracked?.userHash).toMatch(/^[0-9a-f]{64}$/);
    expect(paged?.userHash).toBe(tracked?.userHash);
    expect(tracked?.anonId).toBeTruthy();
    expect(tracked?.sessionId).toBeTruthy();
    a.reset?.();
    a.track("a.b.d", {});
    await a.flush();
    const after = p.got[p.got.length - 1];
    expect(after?.userHash).toBeUndefined();
    expect(after?.anonId).not.toBe(tracked?.anonId);
    expect(after?.sessionId).not.toBe(tracked?.sessionId);
  });

  it("the anonymous id survives a new facade over the same storage", async () => {
    const storage = memoryStorage();
    const p1 = sink();
    const a1 = createAnalytics({ providers: { p1 }, consent: "granted", storage });
    a1.track("a.b.c", {});
    await a1.flush();
    const p2 = sink();
    const a2 = createAnalytics({ providers: { p2 }, consent: "granted", storage });
    a2.track("a.b.c", {});
    await a2.flush();
    expect(p2.got[0]?.anonId).toBe(p1.got[0]?.anonId);
  });
});
