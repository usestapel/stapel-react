// The subject a facade stamps and stores: off without providers, the identify
// race against reset, the salted user hash.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "@stapel/core";
import type { AnalyticsEvent, AnalyticsProvider, PersistStorage } from "@stapel/core";
import { createAnalytics } from "../src/createAnalytics.js";

function sink(): AnalyticsProvider & { got: AnalyticsEvent[] } {
  const got: AnalyticsEvent[] = [];
  return {
    got,
    track: (event) => {
      got.push(event);
    },
  };
}

async function sha(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Every key the facade wrote, with its value. */
function recordingStorage(): PersistStorage & { keys: () => string[] } {
  const base = memoryStorage();
  const live = new Set<string>();
  return {
    ...base,
    set: async (key, value) => {
      live.add(key);
      await base.set(key, value);
    },
    del: async (key) => {
      live.delete(key);
      await base.del(key);
    },
    keys: () => [...live].sort(),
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

describe("no providers: analytics is off", () => {
  it("queues, persists and identifies nothing, not even an anonymous id", async () => {
    vi.useFakeTimers();
    const storage = recordingStorage();
    const a = createAnalytics({ storage, hashSalt: "app", rateLimit: false });
    a.identify("42");
    for (let i = 0; i < 30; i += 1) a.track("cart.item.added", { i });
    a.page("home");
    a.reset?.();
    await vi.advanceTimersByTimeAsync(2_000);
    await a.flush();
    expect(storage.keys()).toEqual([]);
    expect(await storage.get("stapel-analytics:anon")).toBeUndefined();
  });

  it("keeps the visitor's consent choice: it is not identity", async () => {
    const storage = recordingStorage();
    const a = createAnalytics({ storage });
    await a.setConsent("denied");
    expect(storage.keys()).toEqual(["stapel-analytics:consent"]);
  });

  it("purges a queue an earlier build persisted, and never replays it", async () => {
    const storage = memoryStorage();
    const before = createAnalytics({ providers: { p: sink() }, storage, hashSalt: "app" });
    before.identify("42");
    before.track("cart.item.added", { n: 1 });
    await before.flush(); // consent pending: held and persisted
    expect(await storage.get("stapel-analytics:events")).toHaveLength(2);

    const off = createAnalytics({ storage });
    await off.flush();
    expect(await storage.get("stapel-analytics:events")).toBeUndefined();
    expect(await storage.get("stapel-analytics:settled")).toBeUndefined();

    const later = sink();
    const on = createAnalytics({ providers: { later }, consent: "granted", storage });
    await on.flush();
    expect(later.got).toEqual([]);
  });

  it("a provider registered later starts from that moment", async () => {
    const storage = recordingStorage();
    const a = createAnalytics({ consent: "granted", storage });
    a.track("before.it.happened", {});
    await a.flush();
    expect(storage.keys()).toEqual([]);
    const p = sink();
    a.register("p", p);
    a.track("after.it.happened", {});
    await a.flush();
    expect(p.got.map((e) => e.name)).toEqual(["after.it.happened"]);
    expect(p.got[0]?.anonId).toBe(await storage.get("stapel-analytics:anon"));
    expect(p.got[0]?.anonId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("unregistering the last provider drops what was held", async () => {
    const storage = memoryStorage();
    const a = createAnalytics({ providers: { p: sink() }, storage });
    a.track("held.while.pending", {});
    await a.flush();
    expect(await storage.get("stapel-analytics:events")).toHaveLength(1);
    a.unregister("p");
    a.track("after.the.last", {});
    await a.flush();
    expect(await storage.get("stapel-analytics:events")).toBeUndefined();
  });
});

describe("identify against reset", () => {
  it("identify then reset: the hash never lands on the rotated subject", async () => {
    const p = sink();
    const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage(), hashSalt: "app" });
    a.track("signed.out.before", {});
    await a.flush();
    a.identify("A");
    a.reset?.();
    a.track("right.after.reset", {});
    await a.flush();
    a.track("later.on", {});
    await a.flush();
    const byName = new Map(p.got.map((e) => [e.name, e]));
    const before = byName.get("signed.out.before");
    // The identify itself belongs to the subject it was made under.
    expect(byName.get("identify")?.userHash).toBe(await sha("app\nA"));
    expect(byName.get("identify")?.anonId).toBe(before?.anonId);
    for (const name of ["right.after.reset", "later.on"]) {
      expect(byName.get(name)?.userHash, name).toBeUndefined();
      expect(byName.get(name)?.anonId, name).not.toBe(before?.anonId);
    }
  });

  it("a call made while the hash is computed waits for it and carries it", async () => {
    const p = sink();
    const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage(), hashSalt: "app" });
    a.identify("A");
    a.track("right.after.identify", {});
    a.page("home");
    await a.flush();
    expect(p.got.map((e) => e.name)).toEqual(["identify", "right.after.identify", "home"]);
    for (const event of p.got) expect(event.userHash, event.name).toBe(await sha("app\nA"));
    // The time is the call's, not the hash's.
    expect(p.got[1]?.ts).toBeLessThanOrEqual(p.got[0]?.ts ?? 0);
  });

  it("a call made before identify carries no hash", async () => {
    const p = sink();
    const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage(), hashSalt: "app" });
    a.track("before.identify", {});
    a.identify("A");
    await a.flush();
    expect(p.got[0]?.name).toBe("before.identify");
    expect(p.got[0]?.userHash).toBeUndefined();
  });

  it("a call between identify and reset keeps that user; one after reset does not", async () => {
    const p = sink();
    const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage(), hashSalt: "app" });
    a.identify("A");
    a.track("as.user.a", {});
    a.reset?.();
    a.track("signed.out", {});
    await a.flush();
    const byName = new Map(p.got.map((e) => [e.name, e]));
    expect(byName.get("as.user.a")?.userHash).toBe(await sha("app\nA"));
    expect(byName.get("signed.out")?.userHash).toBeUndefined();
    expect(byName.get("signed.out")?.anonId).not.toBe(byName.get("as.user.a")?.anonId);
  });

  it("switching users: calls after identify(B) carry B, never A", async () => {
    const p = sink();
    const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage(), hashSalt: "app" });
    a.identify("A");
    await a.flush();
    a.identify("B");
    a.track("as.user.b", {});
    await a.flush();
    expect(p.got.find((e) => e.name === "as.user.b")?.userHash).toBe(await sha("app\nB"));
  });

  it("a failed hash does not stall the facade: later identifies still land", async () => {
    const p = sink();
    const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage(), hashSalt: "app" });
    const digest = vi.spyOn(crypto.subtle, "digest").mockRejectedValueOnce(new Error("no crypto"));
    a.identify("A");
    a.track("after.failed.hash", {});
    await a.flush();
    digest.mockRestore();
    a.identify("B");
    await a.flush();
    expect(p.got.find((e) => e.name === "after.failed.hash")?.userHash).toBeUndefined();
    expect(p.got.filter((e) => e.kind === "identify").map((e) => e.userHash)).toEqual([await sha("app\nB")]);
  });
});

describe("the user hash is salted per app", () => {
  it("is SHA-256 of `<salt>\\n<id>`: stable across devices of one app, distinct across apps", async () => {
    const hashOf = async (salt: string): Promise<string | undefined> => {
      const p = sink();
      const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage(), hashSalt: salt });
      a.identify("42");
      await a.flush();
      return p.got[0]?.userHash;
    };
    const phone = await hashOf("shop.example");
    const laptop = await hashOf("shop.example");
    const other = await hashOf("blog.example");
    expect(phone).toBe(await sha("shop.example\n42"));
    expect(laptop).toBe(phone);
    expect(other).not.toBe(phone);
    expect(phone).not.toBe(await sha("42"));
  });

  it("defaults to the page origin and says so once in development", async () => {
    vi.resetModules();
    const { createAnalytics: fresh } = await import("../src/createAnalytics.js");
    const p = sink();
    const a = fresh({ providers: { p }, consent: "granted", storage: memoryStorage() });
    a.identify("42");
    a.identify("43");
    await a.flush();
    expect(p.got[0]?.userHash).toBe(await sha(`${location.origin}\n42`));
    const saltWarnings = warn.mock.calls.filter((c) => String(c[0]).includes("hashSalt is not set"));
    expect(saltWarnings).toHaveLength(1);
  });
});
