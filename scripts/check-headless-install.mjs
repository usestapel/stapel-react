#!/usr/bin/env node
/**
 * INSTALL-LEVEL PROOF of the headless purity rule.
 *
 * `check-headless-purity.mjs` reads the built graph inside this repo. This
 * asks the question a consumer asks: pack every runtime package as the
 * registry would serve it, install the tarballs into a fresh project that
 * does NOT list antd — with pnpm's strict peer setting and its default
 * auto-install of peers, so a required antd peer anywhere in the tree WOULD
 * be installed — and then:
 *
 *   1. antd, @ant-design/*, @mui/* and @stapel/tokens-antd are absent from the
 *      resolved tree (`pnpm why antd` empty, no store entry);
 *   2. every headless entry imports under Node;
 *   3. a `vite build` of a module importing every headless entry is green.
 *
 * Packages in the fixture: every published package except paradigm bridges
 * (`*-antd`, `*-mui`) and dev tooling (a package with an `eslint` peer).
 * Entries: the same classification the purity gate prints.
 *
 * Needs the registry (react, vite and the packages' third-party deps) and a
 * prior `build`. `--keep` leaves the fixture directory for inspection.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { trackedPackageDirs } from "./packages-lib.mjs";
import { classifyEntry, exportTarget, isForbidden } from "./headless-purity-lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const keep = process.argv.includes("--keep");
// `PNPM_BIN="corepack pnpm"` where pnpm is not on PATH.
const [PNPM_CMD, ...PNPM_PRE] = (process.env.PNPM_BIN ?? "pnpm").split(" ");

function run(cmd, args, cwd, opts = {}) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
}

const packages = trackedPackageDirs(ROOT)
  .map((entry) => {
    const dir = join(ROOT, "packages", entry);
    return { dir, pkg: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) };
  })
  .filter(({ pkg }) => !pkg.private)
  .filter(({ pkg }) => !/-(antd|mui)$/.test(pkg.name))
  .filter(({ pkg }) => pkg.peerDependencies?.eslint === undefined);

const specifiers = [];
for (const { pkg } of packages) {
  for (const [key, value] of Object.entries(pkg.exports ?? {})) {
    const target = exportTarget(value);
    if (classifyEntry(pkg, key, target ?? "").kind !== "headless") continue;
    if (target !== null && target.endsWith(".cjs")) continue; // a config file, not a module
    specifiers.push(key === "." ? pkg.name : `${pkg.name}/${key.slice(2)}`);
  }
}

const work = mkdtempSync(join(process.env.HEADLESS_FIXTURE_DIR ?? tmpdir(), "stapel-headless-"));
const tarballs = join(work, "tarballs");
const app = join(work, "app");
mkdirSync(tarballs);
mkdirSync(app);
console.log(`fixture: ${work}`);
console.log(`packing ${String(packages.length)} packages…`);

const files = new Map();
for (const { dir, pkg } of packages) {
  run(PNPM_CMD, [...PNPM_PRE, "pack", "--pack-destination", tarballs], dir);
  const base = `${pkg.name.replace("@", "").replace("/", "-")}-${pkg.version}.tgz`;
  if (!existsSync(join(tarballs, base))) throw new Error(`pack produced no ${base}`);
  files.set(pkg.name, `file:../tarballs/${base}`);
}

const dependencies = Object.fromEntries(files);
Object.assign(dependencies, {
  react: "^19.1.0",
  "react-dom": "^19.1.0",
  "@tanstack/react-query": "^5.0.0",
  "react-router": "^7.0.0",
  vite: "^6.4.0",
});
writeFileSync(
  join(app, "package.json"),
  `${JSON.stringify(
    {
      name: "headless-fixture",
      private: true,
      type: "module",
      // The repo's own pnpm, so the strictness below means what it means here.
      packageManager: JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).packageManager,
      dependencies,
    },
    null,
    2
  )}\n`
);
// Overrides make every TRANSITIVE @stapel/* resolve to the tarball packed
// here, never to whatever the registry holds. Strict peers; peers
// auto-installed (pnpm's default) — so a required antd peer would land.
const overrides = [...files].map(([name, spec]) => `  "${name}": "${spec}"`).join("\n");
// The one relaxation: a floor BETWEEN two @stapel packages may name the
// version a pending changeset will produce (the workspace is not versioned
// yet), so those peers accept the packed version. Floors between our own
// packages are `check:peer-floors`' question; everything else stays strict.
const allowed = [...files.keys()].map((name) => `    "${name}": "*"`).join("\n");
writeFileSync(
  join(app, "pnpm-workspace.yaml"),
  `strictPeerDependencies: true\nautoInstallPeers: true\nallowBuilds:\n  esbuild: true\n` +
    `peerDependencyRules:\n  allowedVersions:\n${allowed}\noverrides:\n${overrides}\n`
);

console.log("installing (no antd in package.json)…");
run(PNPM_CMD, [...PNPM_PRE, "install", "--no-frozen-lockfile"], app, { stdio: ["ignore", "inherit", "inherit"] });

let failed = false;
const store = readdirSync(join(app, "node_modules", ".pnpm"));
const leaked = store.filter((name) => isForbidden(name.replace(/^(@[^+]+)\+/, "$1/").replace(/@[^@/]+$/, "")));
for (const probe of ["antd", "@stapel/tokens-antd", "@ant-design/cssinjs", "@mui/material"]) {
  const why = run(PNPM_CMD, [...PNPM_PRE, "why", probe], app).trim();
  console.log(`pnpm why ${probe}: ${why === "" ? "(empty)" : why.split("\n").slice(0, 3).join(" | ")}`);
  if (why !== "") failed = true;
}
if (leaked.length > 0) {
  failed = true;
  console.error(`FAIL forbidden packages in the store: ${leaked.join(", ")}`);
} else {
  console.log(`store: ${String(store.length)} entries, none of antd/@ant-design/@mui/tokens-antd`);
}

const nodeFailures = [];
for (const spec of specifiers) {
  try {
    run(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(spec)});`], app);
  } catch (error) {
    nodeFailures.push(`${spec}: ${String(error.stderr ?? error).split("\n").find((l) => l.trim()) ?? ""}`);
  }
}
console.log(`node import: ${String(specifiers.length - nodeFailures.length)}/${String(specifiers.length)} headless entries`);
for (const f of nodeFailures) console.error(`FAIL node import ${f}`);
if (nodeFailures.length > 0) failed = true;

const lines = specifiers.map((spec, i) => `import * as m${String(i)} from ${JSON.stringify(spec)};`);
lines.push(`export const entries = [${specifiers.map((_, i) => `m${String(i)}`).join(", ")}];`);
lines.push("console.log(entries.length);");
writeFileSync(join(app, "entry.js"), `${lines.join("\n")}\n`);
writeFileSync(
  join(app, "vite.config.js"),
  `export default { logLevel: "warn", build: { lib: { entry: "entry.js", formats: ["es"], fileName: "headless" }, rollupOptions: { external: [] } } };\n`
);
try {
  run(join(app, "node_modules", ".bin", "vite"), ["build"], app);
  const out = readdirSync(join(app, "dist"));
  console.log(`vite build: OK (${String(specifiers.length)} entries bundled → dist/${out.join(", dist/")})`);
} catch (error) {
  failed = true;
  console.error(`FAIL vite build:\n${String(error.stdout ?? "")}${String(error.stderr ?? error)}`);
}

if (specifiers.length === 0) {
  failed = true;
  console.error("FAIL no headless entry in the fixture");
}
if (!keep) rmSync(work, { recursive: true, force: true });
if (failed) process.exit(1);
console.log(`headless install: OK — ${String(packages.length)} packages, ${String(specifiers.length)} entries, antd absent`);
