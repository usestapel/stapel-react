import { test } from "node:test";
import assert from "node:assert/strict";
import { compareRatchet, nextRatchet } from "./interaction-ratchet-lib.mjs";

test("green when counts match and zeros are enforced", () => {
  assert.deepEqual(compareRatchet({ a: 3, b: 0 }, ["b"], { a: 3, b: 0 }), []);
});
test("above the record is red and names the package", () => {
  const p = compareRatchet({ a: 3 }, [], { a: 4 });
  assert.equal(p.length, 1);
  assert.match(p[0], /^a: 4 .* allows 3/);
});
test("below the record is red too: the number must be lowered", () => {
  const p = compareRatchet({ a: 3 }, [], { a: 2 });
  assert.match(p[0], /^a: 2 .* lower it to 2/);
});
test("a package at 0 must be enforced", () => {
  assert.match(compareRatchet({ a: 0 }, [], { a: 0 })[0], /add it to "enforced"/);
});
test("an enforced package with findings is red", () => {
  assert.ok(compareRatchet({ a: 1 }, ["a"], { a: 1 }).some((x) => /enforced .* 1 finding/.test(x)));
});
test("a new package needs an entry; a vanished one must be removed", () => {
  assert.match(compareRatchet({}, [], { n: 0 })[0], /no entry/);
  assert.match(compareRatchet({ gone: 1 }, [], {})[0], /not a package/);
});
test("nextRatchet lowers but never raises, and enforces zeros", () => {
  const n = nextRatchet({ a: 3, b: 2 }, { a: 5, b: 0, c: 0 });
  assert.deepEqual(n.packages, { a: 3, b: 0, c: 0 });
  assert.deepEqual(n.enforced, ["b", "c"]);
});
