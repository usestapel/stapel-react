import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { renderHook } from "@testing-library/react";
import { createElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { createStapelClient, StapelConfigProvider } from "@stapel/core";
import { memoryStorage } from "@stapel/core";
import { createAnalytics, defineEvent, defineMark, useInteraction } from "../src/index.js";
import type { Interaction } from "../src/index.js";
import {
  act,
  bindScenario,
  clearViolations,
  expectNoViolations,
  memoryProvider,
  scenario,
  see,
  tid,
  violations,
} from "../src/testing.js";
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

describe("memoryProvider", () => {
  it("captures accepted track events at once, without waiting for consent or batching", () => {
    const rec = memoryProvider({ expose: true });
    const a = createAnalytics({ providers: { rec }, storage: memoryStorage() });
    a.track(opened.name, {});
    expect(rec.events.map((e) => e.name)).toEqual([opened.name]);
    expect((window as { __stapelInteractions?: unknown[] }).__stapelInteractions).toHaveLength(1);
  });

  it("does not expose itself unless asked, and never in a production build", () => {
    memoryProvider();
    expect((window as { __stapelInteractions?: unknown }).__stapelInteractions).toBeUndefined();
    vi.stubEnv("NODE_ENV", "production");
    try {
      memoryProvider({ expose: true });
      expect((window as { __stapelInteractions?: unknown }).__stapelInteractions).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("lives only in @stapel/analytics/testing, not the main entry", () => {
    expect(Object.keys(main)).not.toContain("memoryProvider");
  });

  it("memoryProvider keeps a ring buffer of `capacity` events", () => {
    const mem = memoryProvider({ capacity: 3 });
    const a = createAnalytics({ providers: { mem }, consent: "granted", storage: memoryStorage(), rateLimit: false });
    for (let i = 0; i < 5; i += 1) a.track(`a.b.e${String(i)}`, {});
    expect(mem.events.map((e) => e.name)).toEqual(["a.b.e2", "a.b.e3", "a.b.e4"]);
  });

  it("logs identify, page and reset with the envelope a test asserts on", async () => {
    const mem = memoryProvider();
    const a = createAnalytics({ providers: { mem }, consent: "granted", storage: memoryStorage(), hashSalt: "app" });
    await a.flush(); // the stored anonymous id is read; events captured earlier carry none
    a.track("a.b.anonymous", {});
    a.identify("user-1");
    a.page("home");
    await a.flush();
    a.reset?.();
    a.track("a.b.signed_out", {});
    await a.flush();
    expect(mem.log.map((e) => `${e.kind}:${e.name}`)).toEqual([
      "track:a.b.anonymous",
      "identify:identify",
      "page:home",
      "reset:reset",
      "track:a.b.signed_out",
    ]);
    const [anonymous, identified, paged, , signedOut] = mem.log;
    expect(anonymous?.userHash).toBeUndefined();
    expect(identified?.userHash).toMatch(/^[0-9a-f]{64}$/);
    expect(paged?.userHash).toBe(identified?.userHash);
    expect(paged?.anonId).toBe(anonymous?.anonId);
    expect(paged?.sessionId).toBe(anonymous?.sessionId);
    expect(signedOut?.userHash).toBeUndefined();
    expect(signedOut?.anonId).not.toBe(anonymous?.anonId);
    expect(signedOut?.sessionId).not.toBe(anonymous?.sessionId);
    // The track-only view keeps its shape and gains the envelope.
    expect(mem.events.map((e) => e.name)).toEqual(["a.b.anonymous", "a.b.signed_out"]);
    expect(mem.events[0]).toMatchObject({ name: "a.b.anonymous", props: {}, ts: expect.any(Number) });
    expect(mem.events[1]?.id).toMatch(/^[0-9a-f-]{36}$/);
    mem.clear();
    expect(mem.log).toEqual([]);
  });
});

describe("act / see / tid", () => {
  it("act locates by test id, clicks, and passes on exactly one new record", async () => {
    const rec = memoryProvider({ expose: true });
    const a = createAnalytics({ providers: { rec }, consent: "granted", storage: memoryStorage() });
    const page = fakePage(() => {
      a.track(opened.name, {});
    });
    await act(page, opened, { key: "A1" });
    expect(page.located).toEqual(["appeals.list.item.opened#A1"]);
  });

  it("act fails when the act records nothing, or records twice", async () => {
    const rec = memoryProvider({ expose: true });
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
      const rec = memoryProvider({ expose: true });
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

describe("seam violations are assertable", () => {
  const analytics = createAnalytics({ consent: "granted", storage: memoryStorage() });
  const client = createStapelClient({ baseUrl: "https://api.test" });
  const ix: Interaction = renderHook(() => useInteraction(), {
    wrapper: (props: { children: ReactNode }): ReactElement =>
      createElement(StapelConfigProvider, { config: { client }, analytics }, props.children),
  }).result.current;
  const here = dirname(fileURLToPath(import.meta.url));
  const pkg = resolve(here, "..");
  const require = createRequire(import.meta.url);
  const vitestBin = join(dirname(require.resolve("vitest/package.json")), "vitest.mjs");
  // Asynchronous on purpose: a synchronous spawn blocks this worker's event
  // loop for the whole nested run, and vitest's RPC to the worker times out.
  const runFixture = (hook: "on" | "off"): Promise<{ status: number | null; output: string }> =>
    new Promise((done, fail) => {
      const child = spawn(
        process.execPath,
        [vitestBin, "run", "--config", "test/fixtures/vitest.violations.config.ts"],
        {
          cwd: pkg,
          env: { ...process.env, STAPEL_FIXTURE_HOOK: hook, NODE_ENV: "test", NO_COLOR: "1", FORCE_COLOR: "0" },
        }
      );
      let output = "";
      child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
      child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
      child.on("error", fail);
      child.on("close", (status) => {
        done({ status, output });
      });
    });

  it("a suite with failOnViolations(afterEach) fails the test whose click broke the seam; without it that test passes", async () => {
    const [hooked, bare] = await Promise.all([runFixture("on"), runFixture("off")]);
    const hookedOut = hooked.output;
    expect(hooked.status).toBe(1);
    expect(hookedOut).toMatch(/Tests\s+1 failed/);
    expect(hookedOut).toContain("seam violation(s)");
    // Without the hook the test itself is green: the throw inside the React
    // event handler surfaces at most as an unattributed run error (vitest),
    // or nowhere (jest prints it to the virtual console).
    expect(bare.output).toMatch(/Tests\s+1 passed/);
  }, 60_000);

  it("violations() lists, expectNoViolations() throws once and clears", () => {
    clearViolations();
    expect(() => {
      ix(opened, { onClick: () => undefined }, { props: { nope: 1 } as never });
    }).not.toThrow(); // building the props records nothing yet
    const props = ix(opened, { onClick: () => undefined }, { props: { nope: 1 } as never });
    expect(() => {
      props.onClick();
    }).toThrow(/seam rejected/);
    expect(violations()).toEqual([expect.stringContaining("seam rejected appeals.list.item.opened nope")]);
    expect(() => {
      expectNoViolations();
    }).toThrow(/1 seam violation/);
    expect(violations()).toEqual([]);
    expect(() => {
      expectNoViolations();
    }).not.toThrow();
  });
});
