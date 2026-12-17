// Delivery against a collector that stores every row it receives (no
// write-time dedupe): each page is a facade with the real collector adapter,
// its own fetch and its own handle on one origin storage; a page that unloads
// stops running after the microtasks of its pagehide turn, so a write or an
// answer that would land later never lands.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Analytics, AnalyticsOptions, PersistStorage } from "@stapel/core";
import { createAnalytics, stapelCollectorProvider } from "../src/index.js";

/** Longer than any lease the facade keeps on an event handed to a transport. */
const PAST_LEASE = 10 * 60_000;

interface Rows {
  ids: string[];
  take(body: unknown): void;
  /** Ids stored more than once. */
  dupes(): string[];
  distinct(): number;
}

function collector(): Rows {
  const ids: string[] = [];
  return {
    ids,
    take: (body) => {
      for (const event of (body as { events: { id: string }[] }).events) ids.push(event.id);
    },
    dupes: () => [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))],
    distinct: () => new Set(ids).size,
  };
}

/**
 * The origin's storage. "sync" applies a write when it is made (localStorage);
 * "async" lands it a timer later (IndexedDB), so it is lost when the page
 * unloads first.
 */
type StoreMode = "sync" | "async";

function storeFor(data: Map<string, string>, life: { dead: boolean }, mode: StoreMode): PersistStorage {
  const run = <T>(fn: () => T): Promise<T> =>
    mode === "sync" ? Promise.resolve(fn()) : new Promise((resolve) => setTimeout(() => resolve(fn()), 1));
  return {
    get: (key) => run(() => (life.dead || !data.has(key) ? undefined : (JSON.parse(data.get(key) ?? "null") as unknown))),
    set: (key, value) => {
      const raw = JSON.stringify(value);
      return run(() => {
        if (!life.dead) data.set(key, raw);
      });
    },
    del: (key) =>
      run(() => {
        if (!life.dead) data.delete(key);
      }),
    keys: () => run(() => (life.dead ? [] : [...data.keys()])),
  };
}

interface Call {
  ids: string[];
  answer(status?: number): void;
  fail(): void;
}

/** How the network treats a POST: does it reach the collector, and what comes back. */
interface Net {
  arrive: boolean;
  answer: "202" | "hold" | "lost";
}

interface Page {
  a: Analytics;
  calls: Call[];
  net: Net;
  /** visibilitychange to hidden, then pagehide; an unload (not bfcache) ends the page after this turn. */
  hide(persisted?: boolean): Promise<void>;
  show(): void;
  /** The page dies without a page hide (a crash, a killed tab): nothing it holds is written again. */
  crash(): void;
}

let server: Rows;
let origin: Map<string, string>;

function setVisibility(state: "hidden" | "visible"): void {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
}

async function microtasks(): Promise<void> {
  for (let i = 0; i < 50; i += 1) await Promise.resolve();
}

function open(
  options: { store?: StoreMode; net?: Partial<Net> } & Omit<AnalyticsOptions, "providers" | "storage"> = {}
): Page {
  const { store = "sync", net: netOptions, ...rest } = options;
  const life = { dead: false };
  const calls: Call[] = [];
  const net: Net = { arrive: true, answer: "202", ...netOptions };
  const fetchImpl = (_url: unknown, init?: { body?: unknown }): Promise<Response> => {
    if (life.dead) return new Promise<Response>(() => undefined);
    const body = JSON.parse(String(init?.body)) as { events: { id: string }[] };
    return new Promise<Response>((resolve, reject) => {
      const call: Call = {
        ids: body.events.map((e) => e.id),
        answer: (status = 202) => {
          if (!life.dead) resolve({ ok: status < 300, status } as Response);
        },
        fail: () => {
          if (!life.dead) reject(new TypeError("Failed to fetch"));
        },
      };
      calls.push(call);
      if (net.arrive) server.take(body);
      if (net.answer === "202") call.answer();
      else if (net.answer === "lost") call.fail();
    });
  };
  const handlers: [string, EventListener][] = [];
  const keep = (type: string, fn: EventListenerOrEventListenerObject | null): void => {
    if (typeof fn === "function") handlers.push([type, fn]);
  };
  const onWindow = vi.spyOn(window, "addEventListener").mockImplementation(keep);
  const onDocument = vi.spyOn(document, "addEventListener").mockImplementation(keep);
  let a: Analytics;
  try {
    a = createAnalytics({
      consent: "granted",
      ...rest,
      providers: {
        collector: stapelCollectorProvider({ baseUrl: "", fetch: fetchImpl as typeof fetch }),
      },
      storage: storeFor(origin, life, store),
    });
  } finally {
    onWindow.mockRestore();
    onDocument.mockRestore();
  }
  const fire = (event: Event): void => {
    for (const [type, fn] of handlers) if (type === event.type) fn(event);
  };
  return {
    a,
    calls,
    net,
    hide: async (persisted = false) => {
      setVisibility("hidden");
      fire(new Event("visibilitychange"));
      fire(Object.assign(new Event("pagehide"), { persisted }));
      await microtasks();
      if (persisted) return;
      // The document is gone: nothing it scheduled runs, nothing it sends lands.
      life.dead = true;
      a.unregister("collector");
      setVisibility("visible");
    },
    crash: () => {
      life.dead = true;
      a.unregister("collector");
    },
    show: () => {
      setVisibility("visible");
      fire(Object.assign(new Event("pageshow"), { persisted: true }));
    },
  };
}

/** An exclusive Web Locks manager shared by every tab of the origin. */
function installLocks(): void {
  const tails = new Map<string, Promise<unknown>>();
  const locks = {
    request: (name: string, callback: () => unknown): Promise<unknown> => {
      const run = (tails.get(name) ?? Promise.resolve()).then(() => callback());
      tails.set(
        name,
        run.catch(() => undefined)
      );
      return run;
    },
  };
  Object.defineProperty(navigator, "locks", { value: locks, configurable: true });
}

/** A Blob that keeps its text, so the beacon stub reads it synchronously. */
class TextBlob {
  constructor(readonly parts: string[]) {}
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  server = collector();
  origin = new Map();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.stubGlobal("Blob", TextBlob);
  Object.defineProperty(navigator, "sendBeacon", {
    value: (_url: string, blob: TextBlob) => {
      server.take(JSON.parse(blob.parts.join("")));
      return true;
    },
    configurable: true,
  });
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  warn.mockRestore();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete (navigator as { sendBeacon?: unknown }).sendBeacon;
  delete (navigator as { locks?: unknown }).locks;
  setVisibility("visible");
});

const wait = (ms: number): Promise<void> => vi.advanceTimersByTimeAsync(ms);

/** Advance the clock in small steps until `work` settles (an asynchronous store needs timers to land). */
async function until(work: Promise<unknown>): Promise<void> {
  let done = false;
  void work.finally(() => {
    done = true;
  });
  for (let i = 0; i < 200 && !done; i += 1) await wait(5);
  expect(done).toBe(true);
}

describe("a session of full page loads", () => {
  it.each(["sync", "async"] as const)(
    "(g) every page view and click is stored once until the lease ends (%s store)",
    async (store) => {
      for (let n = 0; n < 6; n += 1) {
        const page = open({ store });
        page.a.page(`page-${String(n)}`);
        page.a.track("nav.link.clicked", { n });
        await wait(3_000);
        await page.hide();
      }
      expect(server.distinct()).toBe(12);
      expect(server.dupes()).toEqual([]);
    }
  );

  it("(g) with a synchronous store nothing is re-sent even after the lease", async () => {
    for (let n = 0; n < 6; n += 1) {
      const page = open();
      page.a.page(`page-${String(n)}`);
      await wait(3_000);
      await page.hide();
    }
    const last = open();
    await wait(PAST_LEASE);
    await last.a.flush();
    expect(server.distinct()).toBe(6);
    expect(server.dupes()).toEqual([]);
  });
});

describe("(a) a batch POST in flight when the page unloads", () => {
  it("the beacon does not repeat it and the next page does not re-send it within the lease", async () => {
    const first = open({ net: { answer: "hold" } });
    for (let i = 0; i < 3; i += 1) first.a.track("cart.item.added", { i });
    await wait(300);
    void first.a.flush();
    await wait(10);
    expect(first.calls).toHaveLength(1);
    await first.hide();
    expect(server.ids).toHaveLength(3); // the POST reached the collector; its answer never reached the page

    const next = open();
    await next.a.flush();
    await wait(30_000);
    expect(server.dupes()).toEqual([]);
  });

  it("after the lease the next page re-sends it once, with the same ids", async () => {
    const first = open({ net: { answer: "hold" } });
    for (let i = 0; i < 3; i += 1) first.a.track("cart.item.added", { i });
    await wait(300);
    void first.a.flush();
    await wait(10);
    const sent = [...server.ids];
    await first.hide();
    const next = open();
    await wait(PAST_LEASE);
    await next.a.flush();
    expect(server.distinct()).toBe(3);
    expect(server.ids.slice(3).sort()).toEqual([...sent].sort());
  });
});

describe("(b) a 202 that arrives just before the page unloads", () => {
  it.each(["sync", "async"] as const)("is not re-sent by the next page within the lease (%s store)", async (store) => {
    const first = open({ store, net: { answer: "hold" } });
    for (let i = 0; i < 3; i += 1) first.a.track("cart.item.added", { i });
    await wait(300); // the queue is persisted
    void first.a.flush();
    for (let i = 0; i < 40 && first.calls.length === 0; i += 1) await wait(5);
    first.calls[0]?.answer(202);
    await microtasks(); // the receipt is in memory; the page unloads before a timer runs
    expect(server.ids).toHaveLength(3);
    await first.hide();
    const next = open({ store });
    await until(next.a.flush());
    await wait(30_000);
    expect(server.dupes()).toEqual([]);
  });

  it("with a synchronous store it is never re-sent", async () => {
    const first = open();
    for (let i = 0; i < 3; i += 1) first.a.track("cart.item.added", { i });
    await wait(300);
    await first.a.flush();
    await first.hide();
    const next = open();
    await wait(PAST_LEASE);
    await next.a.flush();
    expect(server.ids).toHaveLength(3);
  });
});

describe("(c) two tabs over one persisted queue", () => {
  async function leftBehind(): Promise<void> {
    // A page whose consent was pending persisted three events, then unloaded.
    const before = open({ consent: "pending" });
    for (let i = 0; i < 3; i += 1) before.a.track("cart.item.added", { i });
    await wait(300);
    await before.hide();
  }

  it("two tabs opened together: one of them delivers the restored queue (Web Locks)", async () => {
    installLocks();
    await leftBehind();
    const b = open();
    const c = open();
    await Promise.all([b.a.flush(), c.a.flush()]);
    await wait(30_000);
    expect(server.distinct()).toBe(3);
    expect(server.dupes()).toEqual([]);
  });

  it("without Web Locks, a tab opened after another does not send what the first one claimed", async () => {
    await leftBehind();
    const b = open();
    await b.a.flush();
    const c = open();
    await c.a.flush();
    await wait(30_000);
    expect(server.distinct()).toBe(3);
    expect(server.dupes()).toEqual([]);
  });

  it("a tab that died without a page hide is taken over after its lease, once", async () => {
    installLocks();
    const gone = open({ consent: "pending" });
    for (let i = 0; i < 3; i += 1) gone.a.track("cart.item.added", { i });
    await wait(300);
    gone.crash();
    const b = open();
    await b.a.flush();
    expect(server.ids).toHaveLength(0);
    await wait(PAST_LEASE);
    await b.a.flush();
    expect(server.distinct()).toBe(3);
    expect(server.dupes()).toEqual([]);
  });

  it("a second tab leaves the queue of a live tab alone; the live tab delivers its own", async () => {
    installLocks();
    const a = open({ consent: "pending" });
    for (let i = 0; i < 3; i += 1) a.a.track("cart.item.added", { i });
    await wait(300);
    const b = open();
    await b.a.flush();
    await a.a.setConsent("granted");
    await wait(30_000);
    expect(server.distinct()).toBe(3);
    expect(server.dupes()).toEqual([]);
  });
});

describe("(d) a retry after a network error", () => {
  it("re-sends with the same ids when the first attempt reached the collector (at-least-once)", async () => {
    const page = open({ net: { answer: "lost" }, batch: { backoffBaseMs: 1_000 } });
    page.a.track("cart.item.added", {});
    await page.a.flush();
    page.net.answer = "202";
    await wait(1_000);
    await page.a.flush();
    expect(page.calls.map((c) => c.ids)).toEqual([page.calls[0]?.ids, page.calls[0]?.ids]);
    expect(server.distinct()).toBe(1);
  });

  it("an answer that lands after the timeout counts: the retry does not send it again", async () => {
    const page = open({ net: { answer: "hold" }, batch: { providerTimeoutMs: 1_000, backoffBaseMs: 5_000 } });
    page.a.track("cart.item.added", {});
    void page.a.flush();
    await wait(1_500);
    page.calls[0]?.answer(202);
    await wait(30_000);
    expect(page.calls).toHaveLength(1);
    expect(server.ids).toHaveLength(1);
  });

  it("an attempt that timed out but may still land is not beaconed on top of it", async () => {
    const page = open({ net: { answer: "hold" }, batch: { providerTimeoutMs: 1_000, backoffBaseMs: 60_000 } });
    page.a.track("cart.item.added", {});
    void page.a.flush();
    await wait(1_500); // timed out; the request is still in flight
    expect(page.calls).toHaveLength(1);
    await page.hide();
    expect(server.ids).toHaveLength(1);
  });
});

describe("offline at page hide", () => {
  it("does not beacon (an accepted beacon would be the receipt); the next page delivers once", async () => {
    const first = open({ net: { arrive: false, answer: "lost" } });
    first.a.track("cart.item.added", {});
    first.a.page("home");
    await wait(300);
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    try {
      await first.hide();
    } finally {
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    }
    expect(server.ids).toEqual([]);
    const next = open();
    await next.a.flush();
    await wait(30_000);
    expect(server.distinct()).toBe(2);
    expect(server.dupes()).toEqual([]);
  });
});

describe("(e) the back/forward cache", () => {
  it("a page hidden into the cache and shown again delivers each event once", async () => {
    const page = open();
    page.a.track("cart.item.added", {});
    await page.hide(true);
    page.show();
    page.a.track("cart.item.removed", {});
    await page.a.flush();
    await wait(30_000);
    await page.hide();
    const next = open();
    await wait(PAST_LEASE);
    await next.a.flush();
    expect(server.distinct()).toBe(2);
    expect(server.dupes()).toEqual([]);
  });
});

describe("(f) the identify and page kept while off", () => {
  it("are delivered once after the first register, and not again by the next page", async () => {
    vi.useRealTimers();
    const life = { dead: false };
    const a = createAnalytics({ consent: "granted", storage: storeFor(origin, life, "sync") });
    a.identify("42");
    a.page("home");
    a.register(
      "collector",
      stapelCollectorProvider({
        baseUrl: "",
        fetch: ((_: unknown, init?: { body?: unknown }) => {
          server.take(JSON.parse(String(init?.body)));
          return Promise.resolve({ ok: true, status: 202 } as Response);
        }) as typeof fetch,
      })
    );
    await a.flush();
    await a.flush();
    expect(server.ids).toHaveLength(2);
    expect(server.dupes()).toEqual([]);
  });
});

describe("the persisted queue", () => {
  it("a queue persisted by 0.4 (events and settled keys) is taken over once and its keys removed", async () => {
    origin.set("stapel-analytics:events", JSON.stringify([
      { id: "e1", kind: "track", name: "cart.item.added", props: {}, ts: Date.now() },
      { id: "e2", kind: "track", name: "cart.item.added", props: {}, ts: Date.now() },
    ]));
    origin.set("stapel-analytics:settled", JSON.stringify({ e1: ["collector"] }));
    const page = open();
    await page.a.flush();
    await wait(30_000);
    expect(server.ids).toEqual(["e2"]);
    expect(origin.has("stapel-analytics:events")).toBe(false);
    expect(origin.has("stapel-analytics:settled")).toBe(false);
  });

  it("lives in localStorage by default, written within the page-hide turn", async () => {
    vi.useRealTimers();
    localStorage.clear();
    const beaconed: string[] = [];
    const a = createAnalytics({
      consent: "pending",
      providers: { p: { track: () => undefined, beacon: (events) => (beaconed.push(...events.map((e) => e.id)), true) } },
    });
    await a.flush();
    a.track("cart.item.added", {});
    // The real default (no storage passed): core's app-scope repository over localStorage.
    const keys = (): string[] =>
      Object.keys(localStorage).filter((k) => k.startsWith("stapel:repo:analytics:stapel-analytics:q:"));
    window.dispatchEvent(new Event("pagehide")); // consent pending: nothing beaconed, the queue is released
    expect(keys()).toHaveLength(1);
    const record = JSON.parse(localStorage.getItem(keys()[0] ?? "") ?? "{}") as { r?: number; q: unknown[] };
    expect(record.r).toBe(1);
    expect(record.q).toHaveLength(1);
    expect(beaconed).toEqual([]);
    localStorage.clear();
  });
});
