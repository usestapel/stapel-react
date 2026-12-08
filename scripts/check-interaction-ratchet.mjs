#!/usr/bin/env node
// Interaction-event ratchet: `stapel/interaction-needs-event` findings per
// package may only go DOWN. A warn-only rollout protects nothing (new code can
// add violations freely), so this gate pins the count in
// scripts/interaction-ratchet.json:
//
//   * above the recorded number  -> red, names the package
//   * below the recorded number  -> red too: lower the number in the same change
//   * a package at 0             -> must be listed in "enforced"; the root
//     eslint.config.mjs runs the rule at ERROR for exactly those packages
//
//   node scripts/check-interaction-ratchet.mjs           # the gate (pnpm check:interaction-ratchet)
//   node scripts/check-interaction-ratchet.mjs --write   # lower numbers / enforce zeros; never raises
import { readFileSync, writeFileSync } from "node:fs";
import { runCensus, total } from "./interaction-census-lib.mjs";
import { compareRatchet, nextRatchet } from "./interaction-ratchet-lib.mjs";

const FILE = new URL("./interaction-ratchet.json", import.meta.url);
const file = JSON.parse(readFileSync(FILE, "utf8"));
const { census } = await runCensus("added");
const actual = Object.fromEntries(Object.entries(census).map(([p, row]) => [p, total(row)]));

if (process.argv.includes("--write")) {
  const next = nextRatchet(file.packages, actual);
  writeFileSync(FILE, JSON.stringify({ ...file, ...next }, null, 2) + "\n");
  const raised = Object.keys(actual).filter((p) => actual[p] > next.packages[p]);
  if (raised.length) {
    console.error(`interaction-ratchet: not raised (still red): ${raised.map((p) => `${p} ${actual[p]}>${next.packages[p]}`).join(", ")}`);
    process.exit(1);
  }
  console.log("interaction-ratchet: file updated");
  process.exit(0);
}

const problems = compareRatchet(file.packages, file.enforced, actual);
const sum = Object.values(actual).reduce((a, b) => a + b, 0);
if (problems.length) {
  console.error("interaction-ratchet: FAIL");
  for (const p of problems) console.error("  " + p);
  process.exit(1);
}
console.log(`interaction-ratchet: OK — ${sum} finding(s) in ${Object.values(actual).filter((n) => n > 0).length} package(s), ${file.enforced.length} package(s) enforced at error`);
