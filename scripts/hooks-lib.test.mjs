import assert from "node:assert/strict";
import { test } from "node:test";
import { extractHooks } from "./hooks-lib.mjs";

const SOURCE = `
function refresh(client) { client.invalidateQueries({ queryKey: keys.list() }); again(client); }
function again(client) { client.invalidateQueries({ queryKey: keys.item(1) }); refresh(client); }
function unused() { return keys.other(); }
export function shared() { return keys.exported(); }
export function useSave() {
  const api = useApi();
  shared();
  return useMutation({ mutationFn: () => api.save(), onSuccess: () => refresh(client) });
}
export function useOne() { return useMutation({ mutationFn: () => api.one(), onSuccess: () => keys.own() }); }
`;

test("a mutation's keys include those of the file's own functions it calls", () => {
  const hooks = Object.fromEntries(extractHooks(SOURCE, "m.ts", "keys").map((hook) => [hook.name, hook]));
  assert.deepEqual(hooks.useSave.invalidateMethods, ["item", "list"]);
  assert.deepEqual(hooks.useSave.operations, ["save"]);
  assert.deepEqual(hooks.useOne.invalidateMethods, ["own"]);
});
