/** Loading the flag's rules: once, on demand, and again after a failure. */
import { expect, it, vi } from "vitest";

const attempts = vi.hoisted(() => ({ count: 0 }));

vi.mock("@stapel/core/phone", async (actual) => {
  attempts.count += 1;
  if (attempts.count === 1) throw new Error("chunk did not arrive");
  return actual();
});

it("survives a failed load, asks again, and tells only who is still there", async () => {
  const { subscribeRules } = await import("../src/model/usePrefixCountry.js");
  const early = vi.fn();
  const leave = subscribeRules(early);
  await vi.dynamicImportSettled();
  expect(attempts.count).toBe(1);
  expect(early).not.toHaveBeenCalled();
  leave();

  vi.resetModules();
  const gone = vi.fn();
  const stays = vi.fn();
  subscribeRules(gone)();
  subscribeRules(stays);
  await vi.waitFor(() => expect(stays).toHaveBeenCalled());
  expect(gone).not.toHaveBeenCalled();
  expect(early).not.toHaveBeenCalled();
});
