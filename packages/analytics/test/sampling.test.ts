import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { memoryStorage } from "@stapel/core";
import {
  createAnalytics,
  createScrollSampler,
  isFreeText,
  FREE_TEXT_MAX,
  SCROLL_BUCKETS,
  SCROLL_MAX_EVENTS,
  SCROLL_SETTLE_MS,
} from "../src/index.js";
import { memoryProvider } from "../src/testing.js";

// The shared vector file: stapel-kmp runs the same content (canon §2.4).
const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(
  readFileSync(resolve(here, "fixtures/sampling-vectors.json"), "utf8")
) as {
  freeText: { max: number; cases: { value: string; rejected: boolean }[] };
  rateLimit: {
    max: number;
    windowMs: number;
    cases: {
      title: string;
      events: { at: number; name: string; count: number }[];
      accepted: Record<string, number>;
      throttled: { name: string; n: number }[];
    }[];
  };
  scroll: {
    settleMs: number;
    buckets: number[];
    maxEvents: number;
    cases: { title: string; steps: { at: number; fraction: number }[]; emits: number[] }[];
  };
};

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  warn.mockRestore();
  vi.useRealTimers();
});

describe("vectors: constants agree with the shared file", () => {
  it("free-text max, rate cap, scroll settle / buckets / cap", () => {
    expect(FREE_TEXT_MAX).toBe(vectors.freeText.max);
    expect(SCROLL_SETTLE_MS).toBe(vectors.scroll.settleMs);
    expect([...SCROLL_BUCKETS]).toEqual(vectors.scroll.buckets);
    expect(SCROLL_MAX_EVENTS).toBe(vectors.scroll.maxEvents);
    // A percent sampler records each bucket once: under the cap by construction.
    expect(SCROLL_BUCKETS.length).toBeLessThanOrEqual(SCROLL_MAX_EVENTS);
  });
});

describe("vectors: free text", () => {
  for (const c of vectors.freeText.cases) {
    it(`${JSON.stringify(c.value).slice(0, 30)} rejected=${String(c.rejected)}`, () => {
      expect(isFreeText(c.value)).toBe(c.rejected);
    });
  }

  it("drop mode removes the prop and logs `pii rejected` once per event and prop", () => {
    const rec = memoryProvider();
    const a = createAnalytics({
      providers: { rec },
      consent: "granted",
      storage: memoryStorage(),
      freeText: "drop",
    });
    a.track("chat.reply.sent", { body: "hello there", state: "sent" });
    a.track("chat.reply.sent", { body: "hello again", state: "sent" });
    expect(rec.events.map((e) => e.props)).toEqual([{ state: "sent" }, { state: "sent" }]);
    const markers = warn.mock.calls.filter((c) => String(c[0]).includes("pii rejected"));
    expect(markers).toEqual([["stapel.analytics pii rejected chat.reply.sent body"]]);
  });

  it("plain track() drops and warns by default, also under NODE_ENV=test; throw is opt-in", () => {
    const rec = memoryProvider();
    const a = createAnalytics({ providers: { rec }, consent: "granted", storage: memoryStorage() });
    expect(() => {
      a.track("legacy.search.used", { query: "red car" });
    }).not.toThrow();
    expect(rec.events[0]?.props).toEqual({});
    const strict = createAnalytics({ providers: { sink: { track: () => undefined } }, consent: "granted", storage: memoryStorage(), freeText: "throw" });
    expect(() => {
      strict.track("chat.reply.sent", { body: "x".repeat(65) });
    }).toThrow("stapel.analytics pii rejected chat.reply.sent body");
  });

  it("the guard recurses into nested objects and arrays", () => {
    const rec = memoryProvider();
    const a = createAnalytics({ providers: { rec }, consent: "granted", storage: memoryStorage() });
    a.track("review.nested.typed", {
      filters: { q: "red car with spaces", brand: "toyota" },
      list: ["a b c", "ok", { deep: "two words" }],
    });
    expect(rec.events[0]?.props).toEqual({ filters: { brand: "toyota" }, list: ["ok", {}] });
    const markers = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes("pii rejected"));
    expect(markers).toEqual([
      "stapel.analytics pii rejected review.nested.typed filters.q",
      "stapel.analytics pii rejected review.nested.typed list[0]",
      "stapel.analytics pii rejected review.nested.typed list[2].deep",
    ]);
  });

  it("the e-mail guard stays in front: a redacted address is not free text", () => {
    const rec = memoryProvider();
    const a = createAnalytics({ providers: { rec }, consent: "granted", storage: memoryStorage() });
    a.track("auth.signin.started", { login: "ada@example.com" });
    expect(rec.events[0]?.props).toEqual({ login: "[redacted]" });
  });
});

describe("(e) vectors: rate cap", () => {
  for (const c of vectors.rateLimit.cases) {
    it(c.title, async () => {
      vi.useFakeTimers();
      vi.setSystemTime(0);
      const rec = memoryProvider();
      const a = createAnalytics({
        providers: { rec },
        consent: "granted",
        storage: memoryStorage(),
        rateLimit: { max: vectors.rateLimit.max, windowMs: vectors.rateLimit.windowMs },
      });
      for (const step of c.events) {
        vi.setSystemTime(step.at);
        for (let i = 0; i < step.count; i += 1) a.track(step.name, {});
      }
      await a.flush();
      const accepted: Record<string, number> = {};
      for (const e of rec.events) accepted[e.name] = (accepted[e.name] ?? 0) + 1;
      expect(accepted).toEqual(c.accepted);
      const logged = warn.mock.calls
        .map((call) => String(call[0]))
        .filter((line) => line.startsWith("stapel.analytics throttled"));
      expect(logged).toEqual(c.throttled.map((t) => `stapel.analytics throttled ${t.name} ${String(t.n)}`));
    });
  }

  it("defaults to 20 per 10 s; rateLimit: false lifts the cap", () => {
    const rec = memoryProvider();
    const capped = createAnalytics({ providers: { rec }, consent: "granted", storage: memoryStorage() });
    for (let i = 0; i < 30; i += 1) capped.track("a.b.c", {});
    expect(rec.events).toHaveLength(20);
    const free = memoryProvider();
    const open = createAnalytics({
      providers: { free },
      consent: "granted",
      storage: memoryStorage(),
      rateLimit: false,
    });
    for (let i = 0; i < 30; i += 1) open.track("a.b.c", {});
    expect(free.events).toHaveLength(30);
  });
});

describe("(d) vectors: scroll sampler", () => {
  for (const c of vectors.scroll.cases) {
    it(c.title, () => {
      vi.useFakeTimers();
      const emits: number[] = [];
      const sampler = createScrollSampler((s) => {
        emits.push(s.depth);
        expect(s.reached_end).toBe(s.depth === 100);
      });
      let now = 0;
      for (const step of c.steps) {
        vi.advanceTimersByTime(step.at - now);
        now = step.at;
        sampler.observe(step.fraction, () => 1);
      }
      vi.advanceTimersByTime(vectors.scroll.settleMs * 10);
      expect(emits).toEqual(c.emits);
    });
  }

  it("a disposed sampler records nothing", () => {
    vi.useFakeTimers();
    let n = 0;
    const sampler = createScrollSampler(() => {
      n += 1;
    }, 10);
    sampler.dispose();
    sampler.observe(1, () => 1);
    vi.advanceTimersByTime(100);
    expect(n).toBe(0);
  });
});
