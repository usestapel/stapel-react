// With cookies blocked, or in a sandboxed third-party frame, the browser's
// `localStorage` (and `indexedDB`) getter throws `SecurityError`: even
// `typeof localStorage` throws. Every probe in core degrades to memory.
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMeCachePersister } from "../src/query.js";
import { createRepository } from "../src/repository.js";
import { defaultPersistStorage } from "../src/storage.js";

const blocked = (): never => {
  throw new DOMException("The operation is insecure.", "SecurityError");
};

let saved: Record<string, PropertyDescriptor | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const name of ["localStorage", "indexedDB"]) {
    saved[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { get: blocked, configurable: true });
  }
});

afterEach(() => {
  for (const [name, descriptor] of Object.entries(saved)) {
    if (descriptor !== undefined) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

describe("blocked storage", () => {
  it("the getter really throws in this test (the case is armed)", () => {
    expect(() => typeof localStorage).toThrow();
  });

  it("defaultPersistStorage falls back to memory", async () => {
    const storage = defaultPersistStorage();
    await storage.set("k", 1);
    expect(await storage.get("k")).toBe(1);
  });

  it.each(["local", "indexeddb"] as const)("createRepository(%s) falls back to memory", async (backend) => {
    const repo = createRepository<number>("blocked", { scope: "app", storage: backend });
    await repo.set("k", 2);
    expect(await repo.get("k")).toBe(2);
    expect(await repo.keys()).toEqual(["k"]);
  });

  it("the /me cache persister reads, writes and clears nothing, without throwing", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const persister = createMeCachePersister({ queryClient: client, queryKeys: [["auth", "me"]] });
    client.setQueryData(["auth", "me"], { id: "u1" });
    expect(() => {
      persister.flushPersist();
    }).not.toThrow();
  });
});
