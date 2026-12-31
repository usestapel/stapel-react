// With cookies blocked, or in a sandboxed third-party frame, the browser's
// `localStorage` (and `indexedDB`) getter throws `SecurityError`: even
// `typeof localStorage` throws. The /me cache persister degrades to nothing; a
// repository that names a backend falls back to memory; the default persist store
// throws so its callers can say they run unpersisted.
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

  // The throw is a contract: createCatalogStore turns it into its "running
  // unpersisted" warning. Callers that must not fail (analytics) catch it.
  it("defaultPersistStorage throws, and so does a repository that names no backend", () => {
    expect(() => defaultPersistStorage()).toThrow();
    expect(() => createRepository("blocked", { scope: "app" })).toThrow();
  });

  it.each(["local", "indexeddb"] as const)(
    "a repository that asks for %s keeps its values in memory",
    async (storage) => {
      const repo = createRepository<string>("blocked", { scope: "app", storage });
      await repo.set("k", "v");
      await expect(repo.get("k")).resolves.toBe("v");
      await expect(repo.keys()).resolves.toEqual(["k"]);
      await repo.clear();
      await expect(repo.get("k")).resolves.toBeUndefined();
    }
  );

  it("the /me cache persister reads, writes and clears nothing, without throwing", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const persister = createMeCachePersister({ queryClient: client, queryKeys: [["auth", "me"]] });
    client.setQueryData(["auth", "me"], { id: "u1" });
    expect(() => {
      persister.flushPersist();
    }).not.toThrow();
  });
});
