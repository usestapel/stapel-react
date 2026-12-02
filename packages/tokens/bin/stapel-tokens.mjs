#!/usr/bin/env node
// `stapel-tokens` — the @stapel/tokens generator, published AS the package
// (§68 Phase 1 gate: "hosts don't vendor/fork the generator"; the pre-existing
// forked-generator failure mode this closes). Fans the neutral role
// dictionary (theme.json, §68) out to the STABLE CORE CSS substrate (always,
// version-independent) plus addressable Tailwind adapters — default
// `tailwind@4` (`@theme`, no RGB) and legacy `tailwind@3` (RGB triplets + a
// JS config snippet), both owned here so a future `tailwind@5` is one more
// adapter, never a rewrite.
//
// A host with its own `stapel.theme.json` runs this bin directly — no fork,
// no vendored copy of the engine:
//
//   npx stapel-tokens --theme ./stapel.theme.json --out ./src/stapel-tokens
//
// The host theme deep-merges OVER this package's own theme.default.json
// (§68 merge-contract: the host wins on every leaf it defines; everything
// else falls through to the default) — a host theme touching only `ramps.brand`
// still gets every other role. A host whose section is complete on its own
// lists it in `"$replace"` (e.g. `["core", "scales.radii"]`) and the default's
// roles or steps do not leak into it. What a target cannot express (tailwind@3
// and translucent roles, the design-system bridges and host roles) is printed
// per target and recorded in the manifest's `coverage`.
//
// Usage:
//   stapel-tokens [options]
//     --theme <path>     host theme.json, deep-merged over the bundled default
//     --ramps <path>     override the bundled standard ramps (rare)
//     --out <dir>        output directory for the CSS/JS artifacts (default: ./stapel-tokens-out)
//     --targets <csv>    which artifacts to emit — any of: core,tailwind@4,tailwind@3,manifest
//                         (default: core,tailwind@4,tailwind@3). `tailwind@4`
//                         always writes `tokens.manifest.json` beside
//                         `tailwind.css` — the lint catalog must describe the
//                         exact CSS it sits next to; `manifest` alone writes
//                         only the catalog.
//     --scope <brand>    emit this theme as a BRAND overlay instead of the
//                         default set: selectors become
//                         `:root[data-brand="<brand>"]` /
//                         `:root[data-brand="<brand>"][data-theme="dark"]`, and
//                         every output filename gains a `.<brand>` infix
//                         (tokens.northgate.css, tailwind.northgate.css, …) so a
//                         scoped run and the default run coexist in one --out
//                         directory. The key is `[a-z0-9-]+`.
//                         One build, two brands: ship both stylesheets and let
//                         `@stapel/core`'s <SiteProvider> pick with an
//                         attribute at runtime.
//     --pkg <path>       this package's own package.json — enables the SELF
//                         artifacts (tokens.ts, raw.ts, manifest.json, llms.txt)
//                         @stapel/tokens' own build uses to regenerate its
//                         committed src/generated/*; hosts normally omit this.
//     --check            drift gate: generate in memory, diff against what's
//                         already on disk at --out (and, with --pkg, the
//                         self artifacts) — write nothing, exit 1 on any diff
//                         or missing file (frontend-guardrails "drift-gated").
//
//   node bin/stapel-tokens.mjs                 # this package's own defaults
//   pnpm gen:tokens                            # repo-root wrapper (unchanged surface)
//   pnpm gen:tokens:check                      # drift gate
//
//   # a second brand, beside the default set, in one directory:
//   npx stapel-tokens --theme ./stapel.theme.json --out ./src/stapel-tokens
//   npx stapel-tokens --theme ./stapel.theme.northgate.json --scope northgate \
//                     --targets core --out ./src/stapel-tokens
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, "..");

import {
  mergeRamps,
  mergeTheme,
  validateTheme,
  resolveTheme,
  renderCss,
  renderTokensTs,
  renderRawTs,
  renderTailwind4,
  renderTokenManifest,
  renderTailwind3Css,
  renderTailwind3Config,
  renderManifest,
  renderLlms,
  SCOPE_KEY_RE,
  targetCoverage,
  coverageLines,
} from "../src/gen/lib.mjs";

const VALID_TARGETS = new Set(["core", "tailwind@4", "tailwind@3", "manifest"]);

/**
 * `tokens.css` → `tokens.northgate.css`. The infix goes before the LAST
 * extension so `tailwind-v3.config.cjs` stays a `.cjs` file that Node still
 * loads — a suffix would produce `tailwind-v3.config.cjs.northgate` and nothing
 * would require it.
 */
function scopedName(name, scope) {
  if (scope === null) return name;
  const dot = name.lastIndexOf(".");
  return `${name.slice(0, dot)}.${scope}${name.slice(dot)}`;
}

function parseArgs(argv) {
  const args = {
    theme: null,
    ramps: null,
    out: resolve(process.cwd(), "stapel-tokens-out"),
    pkg: null,
    targets: ["core", "tailwind@4", "tailwind@3"],
    scope: null,
    check: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case "--theme":
        args.theme = resolve(process.cwd(), argv[++i]);
        break;
      case "--ramps":
        args.ramps = resolve(process.cwd(), argv[++i]);
        break;
      case "--out":
        args.out = resolve(process.cwd(), argv[++i]);
        break;
      case "--pkg":
        args.pkg = resolve(process.cwd(), argv[++i]);
        break;
      case "--targets": {
        const list = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
        for (const t of list) {
          if (!VALID_TARGETS.has(t)) {
            throw new Error(
              `stapel-tokens: unknown --targets entry "${t}" (valid: ${[...VALID_TARGETS].join(", ")})`
            );
          }
        }
        args.targets = list;
        break;
      }
      case "--scope": {
        const key = (argv[++i] ?? "").trim();
        if (!SCOPE_KEY_RE.test(key)) {
          throw new Error(
            `stapel-tokens: invalid --scope "${key}" — a brand key is [a-z0-9-]+`
          );
        }
        args.scope = key;
        break;
      }
      case "--check":
        args.check = true;
        break;
      case "--help":
      case "-h":
        args.help = true;
        break;
      default:
        throw new Error(`stapel-tokens: unknown argument "${a}" (--help for usage)`);
    }
  }
  return args;
}

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

async function readIfExists(path) {
  try {
    return await readFile(path, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

/** Write `content` to `path`, or (in --check mode) diff it against what's there. */
async function emit(path, content, { check, diffs }) {
  if (check) {
    const existing = await readIfExists(path);
    if (existing !== content) diffs.push(path);
    return;
  }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      "stapel-tokens [--theme <path>] [--ramps <path>] [--out <dir>] " +
        "[--targets core,tailwind@4,tailwind@3,manifest] [--scope <brand-key>] " +
        "[--pkg <path>] [--check]"
    );
    return;
  }

  // The SELF artifacts (tokens.ts, raw.ts, manifest.json, llms.txt) describe
  // @stapel/tokens itself — there is one of each, and a brand overlay has no
  // business rewriting them. Refuse rather than silently emit a brand's ramps
  // as the package's own typed surface.
  if (args.scope && args.pkg) {
    throw new Error(
      "stapel-tokens: --scope cannot be combined with --pkg — the self artifacts " +
        "(tokens.ts/raw.ts/manifest.json/llms.txt) describe the package, not a brand"
    );
  }

  const defaultTheme = await readJson(resolve(PKG_ROOT, "theme.default.json"));
  const standardRamps = await readJson(
    args.ramps ?? resolve(PKG_ROOT, "ramps.standard.json")
  );
  const hostTheme = args.theme ? await readJson(args.theme) : {};
  const theme = mergeTheme(defaultTheme, hostTheme);
  const ramps = mergeRamps(standardRamps, theme.ramps ?? {});

  const { errors, warnings } = validateTheme(theme, ramps);
  for (const w of warnings) console.error(`⚠ ${w}`);
  if (errors.length > 0) {
    for (const e of errors) console.error(`✖ ${e}`);
    throw new Error(
      `stapel-tokens: ${errors.length} validation error(s) — see above (§68)`
    );
  }

  const resolved = resolveTheme(theme, ramps);
  // The dictionary the design-system bridges map by name: the default
  // theme's core roles. A target that cannot carry a token says so, loudly.
  const dictionary = Object.keys(defaultTheme.core ?? {}).filter((k) => !k.startsWith("_")).sort();
  const coverage = targetCoverage(resolved, dictionary);
  const reported = { ...coverage };
  if (!args.targets.includes("tailwind@3")) delete reported["tailwind@3"];
  delete reported.core;
  for (const line of coverageLines(reported)) console.error(`⚠ ${line}`);
  const diffs = [];
  const opts = { check: args.check, diffs };

  // Under `--scope`, EVERY artifact this run writes takes the `.<brand>`
  // infix — not just the one whose selectors changed. A scoped run must never
  // overwrite the default set, and a half-infixed output directory (scoped
  // core beside a clobbered tailwind.css) is the version of that mistake
  // nobody notices until the wrong brand renders.
  const out = (name) => resolve(args.out, scopedName(name, args.scope));
  const scoped = { scope: args.scope };

  // ── stable core: always, version-independent ──────────────────────────────
  if (args.targets.includes("core")) {
    await emit(out("tokens.css"), renderCss(resolved, scoped), opts);
  }
  // ── tailwind@4: default versioned adapter ──────────────────────────────────
  if (args.targets.includes("tailwind@4")) {
    await emit(out("tailwind.css"), renderTailwind4(resolved, scoped), opts);
  }
  // ── token manifest: the lint catalog, beside the CSS it describes ─────────
  if (args.targets.includes("tailwind@4") || args.targets.includes("manifest")) {
    await emit(out("tokens.manifest.json"), renderTokenManifest(resolved, { ...scoped, dictionary }), opts);
  }
  // ── tailwind@3: legacy versioned adapter (owned here, not a host fork) ─────
  if (args.targets.includes("tailwind@3")) {
    await emit(out("tailwind-v3.css"), renderTailwind3Css(resolved, scoped), opts);
    await emit(out("tailwind-v3.config.cjs"), renderTailwind3Config(resolved), opts);
  }

  // ── self artifacts: only when regenerating @stapel/tokens' own package ────
  if (args.pkg) {
    const pkg = await readJson(args.pkg);
    const pkgDir = dirname(args.pkg);
    await emit(resolve(args.out, "tokens.ts"), renderTokensTs(resolved), opts);
    await emit(resolve(args.out, "raw.ts"), renderRawTs(ramps), opts);
    const manifest = renderManifest(pkg, resolved, ramps);
    await emit(
      resolve(pkgDir, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      opts
    );
    await emit(resolve(pkgDir, "llms.txt"), renderLlms(pkg, resolved), opts);
  }

  if (args.check) {
    if (diffs.length > 0) {
      console.error(
        `stapel-tokens --check: ${diffs.length} artifact(s) out of date:\n` +
          diffs.map((p) => `  ${p}`).join("\n")
      );
      process.exit(1);
    }
    console.error("stapel-tokens --check: all artifacts up to date");
    return;
  }

  console.error(
    `stapel-tokens: ${Object.keys(resolved.core).length} roles, ` +
      `${Object.keys(resolved.translucent).length} translucent, ` +
      `${Object.keys(resolved.gradients).length} gradients, ` +
      `${Object.keys(resolved.elevation).length} shadows, ` +
      `${Object.keys(resolved.type).length} type, ` +
      `${Object.keys(resolved.surfaces).length} surfaces, ` +
      `${Object.keys(ramps).length} ramps` +
      (warnings.length ? `, ${warnings.length} warning(s)` : "") +
      (args.scope ? `, scope "${args.scope}"` : "") +
      `\n              → ${args.out}` +
      (args.pkg ? ` (+ self artifacts in ${dirname(args.pkg)})` : "")
  );
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
