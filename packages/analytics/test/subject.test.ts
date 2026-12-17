// The subject a facade stamps and stores: off without providers, the identify
// race against reset, reset as an ordered barrier, the user hash.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "@stapel/core";
import type { AnalyticsEvent, AnalyticsProvider, PersistStorage } from "@stapel/core";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAnalytics } from "../src/createAnalytics.js";
import { userHashOf } from "../src/hash.js";
import { memoryProvider } from "../src/testing.js";

function sink(): AnalyticsProvider & { got: AnalyticsEvent[] } {
  const got: AnalyticsEvent[] = [];
  return {
    got,
    track: (event) => {
      got.push(event);
    },
  };
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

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

  it("leaves a queue an earlier page persisted alone and delivers it on the first register", async () => {
    const storage = memoryStorage();
    const before = createAnalytics({ providers: { p: sink() }, storage });
    before.track("cart.item.added", { n: 1 });
    await before.flush(); // consent pending: held and persisted
    window.dispatchEvent(new Event("pagehide")); // its page unloads
    expect(await persisted(storage)).toHaveLength(1);

    const off = createAnalytics({ consent: "granted", storage });
    await off.flush();
    expect(await persisted(storage)).toHaveLength(1);

    const later = sink();
    off.register("later", later);
    await off.flush();
    expect(later.got.map((e) => e.name)).toEqual(["cart.item.added"]);
    expect(await persisted(storage)).toEqual([]);
  });

  it("a tab without providers never deletes another tab's queue", async () => {
    const storage = memoryStorage();
    const other = createAnalytics({ providers: { p: sink() }, storage });
    other.track("cart.item.added", { n: 1 });
    await other.flush();
    const off = createAnalytics({ storage, consent: "granted" });
    off.identify("42");
    off.track("x.y.clicked", {});
    off.page("home");
    off.reset?.();
    await off.setConsent("denied");
    await off.flush();
    expect(await persisted(storage)).toHaveLength(1);
  });

  it("purgeWhenOff deletes the persisted queue at start", async () => {
    const storage = memoryStorage();
    const before = createAnalytics({ providers: { p: sink() }, storage });
    before.track("cart.item.added", { n: 1 });
    await before.flush();
    const off = createAnalytics({ storage, purgeWhenOff: true });
    await off.flush();
    expect(await persisted(storage)).toEqual([]);
    expect(await storage.get("stapel-analytics:settled")).toBeUndefined();
  });

  it("a provider registered a tick after start gets the last identify and page made before it", async () => {
    const a = createAnalytics({ storage: memoryStorage(), consent: "granted", hashSalt: "s" });
    a.identify("41");
    a.page("landing");
    a.identify("42", { plan: "pro" });
    a.page("home", { tab: "feed" });
    a.track("dropped.while.off", {});
    await tick();
    const p = sink();
    a.register("late", p);
    a.track("x.y.clicked", {});
    await a.flush();
    expect(p.got.map((e) => `${e.kind}:${e.name}`)).toEqual(["identify:identify", "page:home", "track:x.y.clicked"]);
    for (const event of p.got) expect(event.userHash, event.name).toBe(await sha("s42"));
    expect(p.got[0]?.props).toEqual({ plan: "pro" });
    expect(p.got[1]?.props).toEqual({ tab: "feed" });
    expect(p.got[1]?.anonId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("reset while off forgets the kept identify", async () => {
    const a = createAnalytics({ storage: memoryStorage(), consent: "granted" });
    a.identify("42");
    a.reset?.();
    a.page("home");
    const p = sink();
    a.register("late", p);
    await a.flush();
    expect(p.got.map((e) => e.kind)).toEqual(["page"]);
    expect(p.got[0]?.userHash).toBeUndefined();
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
    expect(await persisted(storage)).toHaveLength(1);
    a.unregister("p");
    a.track("after.the.last", {});
    await a.flush();
    expect(await persisted(storage)).toEqual([]);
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
    expect(byName.get("identify")?.userHash).toBe(await sha("appA"));
    expect(byName.get("identify")?.anonId).toBe(before?.anonId);
    for (const name of ["right.after.reset", "later.on"]) {
      expect(byName.get(name)?.userHash, name).toBeUndefined();
      expect(byName.get(name)?.anonId, name).not.toBe(before?.anonId);
    }
  });

  it("a call made while the hash is computed waits for it and carries it", async () => {
    const p = sink();
    const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage(), hashSalt: "app" });
    // The clock stands still while the calls are made and jumps before the
    // hash settles, so a time taken at delivery cannot pass for a call's.
    const start = Date.now();
    let clock = start;
    const now = vi.spyOn(Date, "now").mockImplementation(() => clock);
    try {
      a.identify("A");
      clock += 1;
      a.track("right.after.identify", {});
      clock += 1;
      a.page("home");
      clock += 60_000;
      await a.flush();
    } finally {
      now.mockRestore();
    }
    expect(p.got.map((e) => e.name)).toEqual(["identify", "right.after.identify", "home"]);
    for (const event of p.got) expect(event.userHash, event.name).toBe(await sha("appA"));
    // Each held call keeps its own call time, in call order; none took the delivery time.
    expect(p.got.map((e) => e.ts)).toEqual([start, start + 1, start + 2]);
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
    expect(byName.get("as.user.a")?.userHash).toBe(await sha("appA"));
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
    expect(p.got.find((e) => e.name === "as.user.b")?.userHash).toBe(await sha("appB"));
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
    expect(p.got.filter((e) => e.kind === "identify").map((e) => e.userHash)).toEqual([await sha("appB")]);
  });
});

/** A provider that logs what it is handed, in order. */
function logging(log: string[], beacon = false): AnalyticsProvider {
  const line = (e: AnalyticsEvent): string => `${e.kind}:${e.name}:${e.userHash === undefined ? "-" : e.userHash.slice(0, 8)}`;
  return {
    track: (event) => {
      log.push(line(event));
    },
    reset: () => {
      log.push("reset");
    },
    ...(beacon
      ? {
          beacon: (events: readonly AnalyticsEvent[]) => {
            log.push(`beacon[${events.map(line).join(", ")}]`);
            return true;
          },
        }
      : {}),
  };
}

describe("reset is an ordered barrier", () => {
  it("a provider sees identify(A), A's events, its reset, then the signed-out events", async () => {
    const log: string[] = [];
    const a = createAnalytics({ providers: { p: logging(log) }, consent: "granted", storage: memoryStorage(), hashSalt: "s" });
    a.identify("A");
    a.track("as.user.a", {});
    a.reset?.();
    a.track("signed.out", {});
    await a.flush();
    const h = (await sha("sA")).slice(0, 8);
    expect(log).toEqual([`identify:identify:${h}`, `track:as.user.a:${h}`, "reset", "track:signed.out:-"]);
  });

  it("holds while consent is pending, in the same order", async () => {
    const log: string[] = [];
    const a = createAnalytics({ providers: { p: logging(log) }, storage: memoryStorage() });
    a.identify("A");
    a.track("as.user.a", {});
    a.reset?.();
    a.track("signed.out", {});
    await a.flush();
    expect(log).toEqual([]);
    await a.setConsent("granted");
    expect(log.map((l) => l.split(":").slice(0, 2).join(":"))).toEqual([
      "identify:identify",
      "track:as.user.a",
      "reset",
      "track:signed.out",
    ]);
  });

  it("memoryProvider.log shows that order", async () => {
    const mem = memoryProvider();
    const a = createAnalytics({ providers: { mem }, consent: "granted", storage: memoryStorage() });
    a.identify("A");
    a.track("as.user.a", {});
    a.reset?.();
    a.track("signed.out", {});
    await a.flush();
    expect(mem.log.map((e) => `${e.kind}:${e.name}`)).toEqual([
      "identify:identify",
      "track:as.user.a",
      "reset:reset",
      "track:signed.out",
    ]);
  });

  it("page hide: the beacon takes the events before the barrier, the provider resets, then the rest", () => {
    const log: string[] = [];
    const a = createAnalytics({ providers: { p: logging(log, true) }, consent: "granted", storage: memoryStorage() });
    a.track("as.before", {});
    a.reset?.();
    a.track("signed.out", {});
    window.dispatchEvent(new Event("pagehide"));
    expect(log).toEqual(["beacon[track:as.before:-]", "reset", "beacon[track:signed.out:-]"]);
  });
});

describe("calls parked behind the hash", () => {
  it("are dropped, not captured, persisted or delivered later, once consent is denied meanwhile", async () => {
    const storage = memoryStorage();
    const captured: string[] = [];
    const p = { ...sink(), capture: (e: AnalyticsEvent) => captured.push(e.name) };
    const a = createAnalytics({ providers: { p }, consent: "pending", storage, hashSalt: "s" });
    await a.flush();
    a.identify("A");
    a.track("x.y.clicked", {});
    await a.setConsent("denied");
    await a.flush();
    await new Promise((r) => setTimeout(r, 400));
    expect(captured).toEqual([]);
    expect(await persisted(storage)).toEqual([]);
    await a.setConsent("granted");
    expect(p.got).toEqual([]);
  });

  it("no WebCrypto: one development warning, identify is skipped, later calls flow without a hash", async () => {
    vi.stubGlobal("crypto", { getRandomValues: (b: Uint8Array) => b });
    try {
      const p = sink();
      const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage(), hashSalt: "s" });
      a.identify("A");
      a.track("x.y.clicked", {});
      a.identify("B");
      a.track("x.y.again", {});
      await a.flush();
      expect(p.got.map((e) => `${e.kind}:${String(e.userHash)}`)).toEqual(["track:undefined", "track:undefined"]);
      expect(warn.mock.calls.filter((c) => /identify skipped: no user hash/.test(String(c[0])))).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a digest that never settles: after 2 s the calls go on without a hash", async () => {
    vi.useFakeTimers();
    const digest = vi.spyOn(crypto.subtle, "digest").mockReturnValue(new Promise(() => undefined));
    try {
      const p = sink();
      const a = createAnalytics({ providers: { p }, consent: "granted", storage: memoryStorage(), hashSalt: "s" });
      a.identify("A");
      for (let i = 0; i < 5; i += 1) a.track("x.y.clicked", { i });
      let done = false;
      void a.flush().then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(1_900);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect(done).toBe(true);
      expect(p.got.map((e) => e.props["i"])).toEqual([0, 1, 2, 3, 4]);
      expect(p.got.every((e) => e.userHash === undefined)).toBe(true);
    } finally {
      digest.mockRestore();
    }
  });

  it("are seen by the page-hide beacon, at most maxQueued of them", () => {
    const digest = vi.spyOn(crypto.subtle, "digest").mockReturnValue(new Promise(() => undefined));
    try {
      const log: string[] = [];
      const a = createAnalytics({
        providers: { p: logging(log, true) },
        consent: "granted",
        storage: memoryStorage(),
        rateLimit: false,
        batch: { maxQueued: 3 },
      });
      a.identify("A");
      for (let i = 0; i < 5; i += 1) a.track(`x.y.e${String(i)}`, {});
      window.dispatchEvent(new Event("pagehide"));
      expect(log).toEqual(["beacon[track:x.y.e0:-, track:x.y.e1:-, track:x.y.e2:-]"]);
    } finally {
      digest.mockRestore();
    }
  });
});

describe("the user hash matches the backend's hash_user_id", () => {
  const { vectors } = JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "user-hash-vectors.json"), "utf8")
  ) as { vectors: { salt: string; id: string; hash: string }[] };

  it("covers the unsalted, salted and non-ASCII cases", () => {
    expect(vectors.some((v) => v.salt === "")).toBe(true);
    expect(vectors.some((v) => v.salt !== "")).toBe(true);
    expect(vectors.some((v) => [...v.salt + v.id].some((c) => c.charCodeAt(0) > 127))).toBe(true);
  });

  it.each(vectors)("sha256($salt + $id)", async ({ salt, id, hash }) => {
    expect(await userHashOf(id, salt)).toBe(hash);
  });

  it("the facade stamps the same hash: unsalted by default, salted with hashSalt", async () => {
    const hashOf = async (salt?: string): Promise<string | undefined> => {
      const p = sink();
      const a = createAnalytics({
        providers: { p },
        consent: "granted",
        storage: memoryStorage(),
        ...(salt !== undefined ? { hashSalt: salt } : {}),
      });
      a.identify("42");
      await a.flush();
      return p.got[0]?.userHash;
    };
    const vector = (salt: string): string | undefined => vectors.find((v) => v.salt === salt && v.id === "42")?.hash;
    expect(await hashOf()).toBe(vector(""));
    expect(await hashOf("app")).toBe(vector("app"));
    expect(warn).not.toHaveBeenCalled();
  });
});
