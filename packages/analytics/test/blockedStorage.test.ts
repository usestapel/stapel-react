// With cookies blocked, or in a sandboxed third-party frame, the
// `localStorage` getter throws `SecurityError`. Apps build the facade at
// module level, so it must construct, track and deliver anyway (in memory).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Core from "@stapel/core";
import type { AnalyticsEvent } from "@stapel/core";

const blocked = (): never => {
  throw new DOMException("The operation is insecure.", "SecurityError");
};

let saved: PropertyDescriptor | undefined;
let unhandled: unknown[] = [];
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

beforeEach(() => {
  saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { get: blocked, configurable: true });
  unhandled = [];
  process.on("unhandledRejection", onUnhandled);
});

afterEach(() => {
  if (saved !== undefined) Object.defineProperty(globalThis, "localStorage", saved);
  else Reflect.deleteProperty(globalThis, "localStorage");
  process.off("unhandledRejection", onUnhandled);
  vi.doUnmock("@stapel/core");
  vi.resetModules();
});

async function exercise(): Promise<AnalyticsEvent[]> {
  const { createAnalytics } = await import("../src/createAnalytics.js");
  const got: AnalyticsEvent[] = [];
  const a = createAnalytics({
    consent: "granted",
    providers: {
      p: {
        track: (event) => {
          got.push(event);
        },
      },
    },
  });
  a.track("cart.item.added", {});
  await a.flush();
  window.dispatchEvent(new Event("pagehide"));
  await new Promise((r) => setTimeout(r, 300));
  return got;
}

describe("blocked storage", () => {
  it("the getter really throws in this test (the case is armed)", () => {
    expect(() => typeof localStorage).toThrow();
  });

  it("the facade constructs, tracks and delivers (in memory) with no unhandled rejection", async () => {
    const got = await exercise();
    expect(got.map((e) => e.name)).toEqual(["cart.item.added"]);
    expect(unhandled).toEqual([]);
  });

  it("with a core whose stores throw when built, the queue falls back to memory", async () => {
    vi.resetModules();
    vi.doMock("@stapel/core", async (importOriginal) => {
      const core = await importOriginal<typeof Core>();
      return {
        ...core,
        createRepository: () => blocked(),
        defaultPersistStorage: () => blocked(),
      };
    });
    const got = await exercise();
    expect(got.map((e) => e.name)).toEqual(["cart.item.added"]);
    expect(unhandled).toEqual([]);
  });
});
