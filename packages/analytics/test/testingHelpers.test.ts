import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryStorage } from "@stapel/core";
import { createAnalytics, defineEvent, defineMark } from "../src/index.js";
import { act, bindScenario, memoryProvider, recordingProvider, scenario, see, tid } from "../src/testing.js";
import * as main from "../src/index.js";
import type { TestPage } from "../src/testing.js";

const opened = defineEvent({ name: "appeals.list.item.opened", description: "Opened" });
const status = defineMark({ name: "appeals.detail.status", description: "Status chip" });

/** A page double over jsdom: getByTestId → a clickable that runs `onClick`. */
function fakePage(onClick: (id: string) => void): TestPage & { located: string[] } {
  const located: string[] = [];
  return {
    located,
    getByTestId: (id) => {
      located.push(id);
      return {
        click: () => {
          onClick(id);
          return Promise.resolve();
        },
      };
    },
    evaluate: (fn) => Promise.resolve(fn()),
  };
}

afterEach(() => {
  delete (window as { __stapelInteractions?: unknown }).__stapelInteractions;
});

describe("recordingProvider", () => {
  it("captures accepted track events at once, without waiting for consent or batching", () => {
    const rec = recordingProvider({ expose: true });
    const a = createAnalytics({ providers: { rec }, storage: memoryStorage() });
    a.track(opened.name, {});
    expect(rec.events.map((e) => e.name)).toEqual([opened.name]);
    expect((window as { __stapelInteractions?: unknown[] }).__stapelInteractions).toHaveLength(1);
  });

  it("does not expose itself unless asked, and never in a production build", () => {
    recordingProvider();
    expect((window as { __stapelInteractions?: unknown }).__stapelInteractions).toBeUndefined();
    vi.stubEnv("NODE_ENV", "production");
    try {
      recordingProvider({ expose: true });
      expect((window as { __stapelInteractions?: unknown }).__stapelInteractions).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("lives only in @stapel/analytics/testing, not the main entry", () => {
    expect(Object.keys(main)).not.toContain("recordingProvider");
    expect(Object.keys(main)).not.toContain("memoryProvider");
  });

  it("memoryProvider keeps a ring buffer of `capacity` events", () => {
    const mem = memoryProvider({ capacity: 3 });
    const a = createAnalytics({ providers: { mem }, consent: "granted", storage: memoryStorage(), rateLimit: false });
    for (let i = 0; i < 5; i += 1) a.track(`a.b.e${String(i)}`, {});
    expect(mem.events.map((e) => e.name)).toEqual(["a.b.e2", "a.b.e3", "a.b.e4"]);
  });
});

describe("act / see / tid", () => {
  it("act locates by test id, clicks, and passes on exactly one new record", async () => {
    const rec = recordingProvider({ expose: true });
    const a = createAnalytics({ providers: { rec }, consent: "granted", storage: memoryStorage() });
    const page = fakePage(() => {
      a.track(opened.name, {});
    });
    await act(page, opened, { key: "A1" });
    expect(page.located).toEqual(["appeals.list.item.opened#A1"]);
  });

  it("act fails when the act records nothing, or records twice", async () => {
    const rec = recordingProvider({ expose: true });
    const a = createAnalytics({ providers: { rec }, consent: "granted", storage: memoryStorage() });
    await expect(act(fakePage(() => undefined), opened, { timeoutMs: 120 })).rejects.toThrow(
      /exactly one new "appeals.list.item.opened" record, got 0/
    );
    const twice = fakePage(() => {
      a.track(opened.name, {});
      a.track(opened.name, {});
    });
    await expect(act(twice, opened)).rejects.toThrow(/got 2/);
    // A late second record (an async submit after the click) is caught by the settle window.
    const late = fakePage(() => {
      a.track(opened.name, {});
      setTimeout(() => {
        a.track(opened.name, {});
      }, 100);
    });
    await expect(act(late, opened, { settleMs: 250 })).rejects.toThrow(/got 2/);
  });

  it("act refuses to run blind when the log is not exposed", async () => {
    await expect(act(fakePage(() => undefined), opened)).rejects.toThrow(/__stapelInteractions is absent/);
  });

  it("see and tid derive the same ids as the seam", async () => {
    const page = fakePage(() => undefined);
    await see(page, status, 7);
    expect(page.located).toEqual(["appeals.detail.status#7"]);
    expect(tid(status)).toBe("appeals.detail.status");
  });
});

describe("scenario and coverage", () => {
  it("titles start with the id; variants after the first are suffixed", () => {
    const entry = { id: "KEY-17-S04", title: "Takes an appeal", tags: ["smoke"], variants: ["desktop", "phone"] };
    expect(scenario(entry)).toEqual([
      "KEY-17-S04 Takes an appeal",
      { tag: ["@smoke"], annotation: [{ type: "scenario", description: "KEY-17-S04" }] },
    ]);
    expect(scenario(entry, "desktop")[0]).toBe("KEY-17-S04 Takes an appeal");
    expect(scenario(entry, "phone")[0]).toBe("KEY-17-S04.phone Takes an appeal");
  });

  it("a bound page appends {scenario, variant, id, kind} lines to the coverage file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "uicanon-"));
    const path = join(dir, "nested", "coverage.jsonl");
    const prev = process.env["STAPEL_UICANON_COVERAGE"];
    process.env["STAPEL_UICANON_COVERAGE"] = path;
    try {
      const rec = recordingProvider({ expose: true });
      const a = createAnalytics({ providers: { rec }, consent: "granted", storage: memoryStorage() });
      const page = fakePage(() => {
        a.track(opened.name, {});
      });
      bindScenario(page, { scenario: "KEY-17-S04", variant: "phone" });
      await act(page, opened);
      await see(page, status);
      const lines = readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as unknown);
      expect(lines).toEqual([
        { scenario: "KEY-17-S04", variant: "phone", id: "appeals.list.item.opened", kind: "event" },
        { scenario: "KEY-17-S04", variant: "phone", id: "appeals.detail.status", kind: "mark" },
      ]);
    } finally {
      if (prev === undefined) delete process.env["STAPEL_UICANON_COVERAGE"];
      else process.env["STAPEL_UICANON_COVERAGE"] = prev;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
