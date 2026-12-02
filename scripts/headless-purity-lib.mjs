// The headless purity rule, as functions the gate and its tests share.
//
// THE RULE. Every package publishes two kinds of entry point:
//   - SKIN entries draw with a component library (`./default`, `./default/admin`,
//     `./antd`, `./mui`, and every entry of a paradigm BRIDGE package such as
//     `@stapel/tokens-antd`);
//   - every other JS entry is HEADLESS: logic, data, document runtime.
// A headless entry's BUILT module graph must never reach `antd`,
// `@ant-design/*`, `@mui/*` or `@stapel/tokens-antd` — directly, through a
// relative import, or through another workspace package's entry. Reaching a
// workspace package's SKIN entry is a violation too. The graph is walked
// UNSHAKEN on purpose: `sideEffects: false` lets a bundler drop an unused
// import's code, but it still has to RESOLVE the specifier, so a project
// without antd installed fails to build all the same.
//
// The classification is derived, not hand-listed:
//   - a package can declare it: `"stapel": { "skinEntries": ["./x", …] }` (or
//     `["*"]` for a whole bridge package) in its package.json;
//   - otherwise the naming rule decides: a package named `*-antd` / `*-mui` is a
//     bridge (all entries skin), and an export key whose first segment is
//     `default`, `antd` or `mui` is a skin entry;
//   - an export whose target is not JavaScript (`.json`, `.txt`, `.css`) is DATA
//     and has no import graph.
// The gate PRINTS every entry's class, so a mis-declared entry is visible in
// the log rather than silently exempt.
//
// Imports are read with TypeScript's own pre-processor (`ts.preProcessFile`),
// which skips comments and string contents — a doc comment that says
// `from "antd"` is not an import.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const require = createRequire(import.meta.url);

/** Bare specifiers a headless graph may never reach. */
export const FORBIDDEN = [
  /^antd(\/|$)/,
  /^@ant-design\//,
  /^@mui\//,
  /^@stapel\/tokens-antd(\/|$)/,
];

/** Peers that must be OPTIONAL in any package with a headless entry. */
export const OPTIONAL_PEERS = ["antd", "@stapel/tokens-antd", "@mui/material"];

const SKIN_SEGMENTS = new Set(["default", "antd", "mui"]);
const BRIDGE_NAME = /-(antd|mui)$/;

export function isForbidden(specifier) {
  return FORBIDDEN.some((re) => re.test(specifier));
}

/** `{ kind: "skin"|"headless"|"data", reason }` for one export of `pkg`. */
export function classifyEntry(pkg, key, target) {
  const declared = pkg.stapel?.skinEntries;
  if (typeof target === "string" && !/\.(m?js|cjs)$/.test(target)) {
    return { kind: "data", reason: `target ${target}` };
  }
  if (key === "./package.json") return { kind: "data", reason: "package.json" };
  if (Array.isArray(declared)) {
    if (declared.includes("*")) return { kind: "skin", reason: 'stapel.skinEntries ["*"]' };
    if (declared.includes(key)) return { kind: "skin", reason: "stapel.skinEntries" };
  }
  if (BRIDGE_NAME.test(pkg.name ?? "")) {
    return { kind: "skin", reason: `bridge package (${pkg.name} matches *-antd/*-mui)` };
  }
  const first = key.replace(/^\.\/?/, "").split("/")[0] ?? "";
  if (SKIN_SEGMENTS.has(first)) return { kind: "skin", reason: `"${first}" entry` };
  return { kind: "headless", reason: "not a skin entry" };
}

/** The runtime file an export condition object points at, or null. */
export function exportTarget(value, conditions = ["import", "default"]) {
  if (typeof value === "string") return value;
  if (value === null || typeof value !== "object") return null;
  for (const condition of conditions) {
    if (condition in value) return exportTarget(value[condition], conditions);
  }
  return null;
}

/** The `.d.ts` an export points at, or null. */
export function typesTarget(value) {
  if (value !== null && typeof value === "object" && typeof value.types === "string") {
    return value.types;
  }
  return null;
}

/** Every specifier a module imports (static, re-export, dynamic, side-effect). */
export function importsOf(text) {
  const ts = require("typescript");
  const info = ts.preProcessFile(text, true, true);
  return info.importedFiles.map((f) => f.fileName);
}

/** Split `@scope/name/sub/path` into `["@scope/name", "./sub/path"]`. */
export function splitSpecifier(specifier) {
  const parts = specifier.split("/");
  const nameLength = specifier.startsWith("@") ? 2 : 1;
  const name = parts.slice(0, nameLength).join("/");
  const rest = parts.slice(nameLength).join("/");
  return [name, rest ? `./${rest}` : "."];
}

/**
 * Walk the graph of `startFile`. `workspace` maps package name →
 * `{ dir, pkg }`. Returns `{ violations: [{ chain, specifier, why }], files }`.
 * `types` walks `.d.ts` files (`./x.js` → `./x.d.ts`) instead of runtime JS.
 */
export function walkEntry(startFile, workspace, { types = false } = {}) {
  const violations = [];
  const seen = new Set();
  const queue = [{ file: startFile, chain: [startFile] }];
  while (queue.length > 0) {
    const { file, chain } = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!existsSync(file)) {
      violations.push({ chain, specifier: file, why: "file missing (build first)" });
      continue;
    }
    for (const specifier of importsOf(readFileSync(file, "utf8"))) {
      if (specifier.startsWith(".")) {
        let next = resolve(dirname(file), specifier);
        if (types) next = next.replace(/\.js$/, ".d.ts");
        if (!existsSync(next) && types && existsSync(`${next.replace(/\.d\.ts$/, "")}/index.d.ts`)) {
          next = `${next.replace(/\.d\.ts$/, "")}/index.d.ts`;
        }
        queue.push({ file: next, chain: [...chain, next] });
        continue;
      }
      if (isForbidden(specifier)) {
        violations.push({ chain, specifier, why: "forbidden module" });
        continue;
      }
      const [name, sub] = splitSpecifier(specifier);
      const member = workspace.get(name);
      if (member === undefined) continue; // third party (react, router, query…)
      const exportValue = member.pkg.exports?.[sub];
      if (exportValue === undefined) {
        violations.push({ chain, specifier, why: `${name} does not export "${sub}"` });
        continue;
      }
      const target = types ? typesTarget(exportValue) : exportTarget(exportValue);
      const cls = classifyEntry(member.pkg, sub, target ?? "");
      if (cls.kind === "skin") {
        violations.push({ chain, specifier, why: `skin entry (${cls.reason})` });
        continue;
      }
      if (cls.kind === "data" || target === null) continue;
      const next = join(member.dir, target);
      queue.push({ file: next, chain: [...chain, `${specifier} → ${next}`] });
    }
  }
  return { violations, files: seen.size };
}

/**
 * Check every package. `packages` is `[{ dir, pkg }]`. Returns
 * `{ rows, violations, peerViolations, headless }` where `rows` lists every
 * entry with its class (for printing).
 */
export function checkPackages(packages) {
  const workspace = new Map(packages.map((p) => [p.pkg.name, p]));
  const rows = [];
  const violations = [];
  const peerViolations = [];
  let headless = 0;
  for (const { dir, pkg } of packages) {
    let packageHasHeadless = false;
    for (const [key, value] of Object.entries(pkg.exports ?? {})) {
      const target = exportTarget(value);
      const cls = classifyEntry(pkg, key, target ?? "");
      const row = { package: pkg.name, key, kind: cls.kind, reason: cls.reason, files: 0 };
      rows.push(row);
      if (cls.kind !== "headless" || target === null) continue;
      packageHasHeadless = true;
      headless += 1;
      const runtime = walkEntry(join(dir, target), workspace);
      row.files = runtime.files;
      for (const v of runtime.violations) violations.push({ package: pkg.name, key, layer: "js", ...v });
      const types = typesTarget(value);
      if (types !== null) {
        const typed = walkEntry(join(dir, types), workspace, { types: true });
        for (const v of typed.violations) violations.push({ package: pkg.name, key, layer: "d.ts", ...v });
      }
    }
    if (!packageHasHeadless) continue;
    const meta = pkg.peerDependenciesMeta ?? {};
    for (const peer of OPTIONAL_PEERS) {
      if (pkg.peerDependencies?.[peer] !== undefined && meta[peer]?.optional !== true) {
        peerViolations.push({ package: pkg.name, peer });
      }
      if (pkg.dependencies?.[peer] !== undefined) {
        peerViolations.push({ package: pkg.name, peer, dependency: true });
      }
    }
  }
  return { rows, violations, peerViolations, headless };
}
