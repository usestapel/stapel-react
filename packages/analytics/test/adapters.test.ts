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
