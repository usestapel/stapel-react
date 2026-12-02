#!/usr/bin/env node
/**
 * HEADLESS ENTRIES NEVER REACH A COMPONENT LIBRARY — fleet-wide.
 *
 * A project that draws its own UI (Tailwind, a design system of its own) has
 * to be able to install and import every pair's data layer, the document
 * runtime and the headless shell WITHOUT antd in its tree. One pair's
 * `prodBundlePurity` test guarded that for one entry of one package; this
 * gate asks it of every non-skin entry of every package, through the BUILT
 * output (run after `build`), following imports across workspace packages.
 *
 * Prints every entry's classification (skin / headless / data, with the
 * reason), so an entry declared wrong is visible in the log. Fails when:
 *   - a headless entry's module graph (runtime JS or its `.d.ts`) reaches
 *     antd, @ant-design/*, @mui/* or @stapel/tokens-antd, or a skin entry of
 *     any workspace package;
 *   - a package with a headless entry declares antd / tokens-antd as a
 *     REQUIRED peer (npm ≥7 and pnpm's autoInstallPeers would install it) or
 *     as a dependency;
 *   - no headless entry was checked at all (a gate that saw nothing passes
 *     nothing).
 *
 * The rule and the classification live in `headless-purity-lib.mjs`.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { trackedPackageDirs } from "./packages-lib.mjs";
import { checkPackages } from "./headless-purity-lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const quiet = process.argv.includes("--quiet");

const packages = trackedPackageDirs(ROOT).map((entry) => {
  const dir = join(ROOT, "packages", entry);
  return { dir, pkg: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) };
});

const { rows, violations, peerViolations, headless } = checkPackages(packages);

if (!quiet) {
  console.log("entry classification (package  export  class  reason  [modules walked]):");
  for (const row of rows) {
    const walked = row.kind === "headless" ? `  [${String(row.files)} modules]` : "";
    console.log(`  ${row.package}  ${row.key}  ${row.kind}  ${row.reason}${walked}`);
  }
}

const counts = { skin: 0, headless: 0, data: 0 };
for (const row of rows) counts[row.kind] += 1;
console.log(
  `headless purity: ${String(packages.length)} packages, ${String(rows.length)} entries ` +
    `(${String(counts.headless)} headless, ${String(counts.skin)} skin, ${String(counts.data)} data); ` +
    `checked ${String(headless)} headless entries`
);

let failed = false;
for (const v of violations) {
  failed = true;
  console.error(
    `FAIL ${v.package} "${v.key}" (${v.layer}): ${v.specifier} — ${v.why}\n` +
      `     via ${v.chain.map((c) => c.replace(`${ROOT}/`, "")).join("\n       → ")}`
  );
}
for (const p of peerViolations) {
  failed = true;
  console.error(
    p.dependency
      ? `FAIL ${p.package}: "${p.peer}" is a dependency of a package with headless entries`
      : `FAIL ${p.package}: peer "${p.peer}" must be optional (peerDependenciesMeta) — a package with headless entries`
  );
}
if (headless === 0) {
  failed = true;
  console.error("FAIL no headless entry was checked — the gate saw nothing");
}
if (failed) process.exit(1);
console.log("headless purity: OK");
