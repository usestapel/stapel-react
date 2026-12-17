#!/usr/bin/env node
// stapel-lint-ratchet — run ESLint with the project's own config and hold the
// `stapel/*` findings to a committed, counted baseline that can only shrink
// (lib/ratchet.js has the semantics). A project's `pnpm lint` is this command.
//
//   stapel-lint-ratchet [--baseline <file>] [--update [--accept-new]] [--no-e2e-check]
//                       [--staged | --since <git-ref> | paths… (default .)]
//                       [--no-growth-vs <git-ref> [--allow-growth "<reason>"]]
//                       [--allow-swap "<reason>"]
//
// The baseline defaults to the nearest `lint-baseline.json` up from the
// working directory (else next to the nearest eslint.config.*); its file keys
// are relative to its own directory, so running from a subdirectory checks
// that subdirectory against the same file.
//
// Modes:
//   - full (no paths): the working tree.
//   - paths…: the listed files of the working tree, diffed against HEAD.
//   - --staged (pre-commit hook): the INDEX — staged blobs are linted, the
//     baseline is read from the index, the diff is `git diff --cached`; what
//     is in the working tree but not staged does not count either way.
//   - --since <ref> (CI): the full working tree, diffed against <ref> (the
//     merge base with the target branch).
// A partial run (--staged, paths) becomes a full one when the list names the
// baseline file, a listed path no longer exists, the staged change deletes or
// renames a lintable file, or a file the baseline holds is gone.
//
// Diff-aware modes (paths, --staged, --since) also catch a SWAP — one finding
// fixed and another of the same key written, so the count holds: a finding on
// an added line is new unless a finding of the same key sat on a removed line
// of the same hunk in the file's previous version (lib/ratchet.js
// unpairedAdded). A touched, re-wrapped or renamed line keeps its findings.
// `--allow-swap "<reason>"` (a flag only, never an env var: an override must
// show in the command) lets such findings pass and prints the reason. A full run cannot see a same-key swap.
//
// `--no-growth-vs <ref>` (env STAPEL_LINT_NO_GROWTH_VS) compares the baseline
// (the staged one under --staged) with its version at <ref> and fails when the
// total, a rule's count or a key's count grew (a moved file's entries are not
// growth). A ref without the file is the first adoption and passes.
// `--allow-growth "<reason>"` (a flag only) lets growth pass and prints the
// reason.
//
// Exit 0: nothing new, nothing stale, no other error. Exit 1: a new finding
// (also one silenced by an eslint-disable comment, a warn-level stapel/*
// finding, a swap), a stale baseline entry, a non-stapel lint error (an unused
// disable directive under `reportUnusedDisableDirectives: "error"` among
// them), a parse error, an `--update` that would grow the baseline without
// `--accept-new`, baseline growth against `--no-growth-vs`, or a Playwright
// project whose e2e rules saw no file. Exit 2: usage, a malformed baseline, an
// unknown git ref, no config, or zero files checked.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { ESLint } from "eslint";
import {
  SCHEMA,
  bucketOf,
  coarse,
  coarseEntries,
  compare,
  entriesOf,
  entryMap,
  growth,
  inScope,
  keyString,
  nameStatus,
  pairMoves,
  openRenames,
  pairRenames,
  parse,
  parseHunks,
  perRule,
  render,
  unpairedAdded,
} from "../lib/ratchet.js";
import { armCollector, disarmCollector, subjectKey } from "../lib/subjects.js";

const USAGE =
  'usage: stapel-lint-ratchet [--baseline <file>] [--update [--accept-new]] [--no-e2e-check] [--staged | --since <git-ref> | paths…] [--no-growth-vs <git-ref> [--allow-growth "<reason>"]] [--allow-swap "<reason>"]';
const BASELINE = "lint-baseline.json";
const CONFIGS = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts", "eslint.config.mts", "eslint.config.cts"];
const PLAYWRIGHT = ["playwright.config.ts", "playwright.config.js", "playwright.config.mjs", "playwright.config.cjs", "playwright.config.mts"];
const DIFF = ["-U0", "-M", "--no-color", "--no-ext-diff", "--relative"];

function args(argv, env) {
  const out = {
    baseline: null,
    update: false,
    acceptNew: false,
    e2eCheck: true,
    staged: false,
    since: null,
    noGrowthVs: env.STAPEL_LINT_NO_GROWTH_VS || null,
    // Overrides are flags only: visible in the command (hook file, CI file, diff).
    allowGrowth: null,
    allowSwap: null,
    paths: [],
  };
  const valued = new Map([
    ["--baseline", "baseline"],
    ["--since", "since"],
    ["--no-growth-vs", "noGrowthVs"],
    ["--allow-growth", "allowGrowth"],
    ["--allow-swap", "allowSwap"],
  ]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--update") out.update = true;
    else if (a === "--accept-new") out.acceptNew = true;
    else if (a === "--no-e2e-check") out.e2eCheck = false;
    else if (a === "--staged") out.staged = true;
    else if (valued.has(a)) {
      if (i + 1 >= argv.length) return { error: `${a} needs a value` };
      out[valued.get(a)] = argv[++i];
    } else if (a === "--help" || a === "-h") return { error: null };
    else if (a.startsWith("-")) return { error: `unknown option ${a}` };
    else out.paths.push(a);
  }
  if (out.acceptNew && !out.update) return { error: "--accept-new only goes with --update" };
  if (out.staged && out.since) return { error: "--staged and --since are two modes; pick one" };
  if ((out.staged || out.since) && out.paths.length > 0) return { error: `${out.staged ? "--staged" : "--since"} takes no paths` };
  if (out.update && (out.staged || out.since))
    return { error: `--update rewrites the baseline from the working tree; run it without ${out.staged ? "--staged" : "--since"}` };
  if (out.allowGrowth !== null && !out.noGrowthVs) return { error: "--allow-growth only goes with --no-growth-vs" };
  if (out.allowGrowth !== null && out.allowGrowth.trim() === "") return { error: "--allow-growth needs a non-empty reason" };
  if (out.allowSwap !== null && out.allowSwap.trim() === "") return { error: "--allow-swap needs a non-empty reason" };
  return out;
}

/** The nearest directory up from `start` holding one of `names`, or null. */
function findUp(start, names) {
  let dir = start;
  for (;;) {
    if (names.some((n) => existsSync(join(dir, n)))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const posix = (p) => p.split(sep).join("/");

/** `git …` in `cwd` → stdout, or null when git fails (not a repo, unknown ref, no such blob). */
function git(cwd, ...argv) {
  try {
    return execFileSync("git", ["-c", "core.quotePath=false", ...argv], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024 });
  } catch {
    return null;
  }
}

const entryLine = (e) => `${e.file} ${bucketOf(e)} "${e.subject}" ×${e.count}`;

/**
 * Findings and other messages of ESLint `results`, with subjects from `collector`.
 * Every stapel/* report is a finding, at error or at warn: a config that lowers
 * a canon rule to warn cannot take it out of the ratchet.
 */
function collect(results, collector, root) {
  const out = { findings: [], others: [], notes: [], warnLevel: 0, fallback: 0 };
  const subjectFor = (r, m) => {
    const rule = m.ruleId.slice(m.ruleId.indexOf("/") + 1);
    const list = collector.subjects.get(subjectKey(posix(r.filePath), rule, m.line, m.column, m.messageId));
    if (list && list.length > 0) return list.shift();
    out.fallback += 1;
    return { subject: m.messageId ?? "message", anchor: null };
  };
  for (const r of results) {
    const file = posix(relative(root, r.filePath));
    for (const m of r.messages) {
      if (m.fatal || (m.ruleId === null && m.severity === 2)) out.others.push(`${file}:${m.line}:${m.column} ${m.message}`);
      else if (m.ruleId === null) out.notes.push(`${file}:${m.line}:${m.column} ${m.message}`);
      else if (m.ruleId.startsWith("stapel/")) {
        if (m.severity === 1) out.warnLevel += 1;
        const { subject, anchor } = subjectFor(r, m);
        out.findings.push({ rule: m.ruleId, file, subject, anchor, line: m.line, message: m.message });
      } else if (m.severity === 2) out.others.push(`${file}:${m.line}:${m.column} ${m.message} (${m.ruleId})`);
    }
    // A finding silenced by an eslint-disable comment is still held, in its own bucket.
    for (const m of r.suppressedMessages ?? []) {
      if (m.ruleId?.startsWith("stapel/")) {
        const { subject, anchor } = subjectFor(r, m);
        out.findings.push({ rule: m.ruleId, file, subject, anchor, suppressed: true, line: m.line, message: m.message });
      }
    }
  }
  return out;
}

const ignoredOnly = (r) => r.messages.length === 1 && r.messages[0].ruleId === null && /ignored/i.test(r.messages[0].message);

async function main() {
  const opts = args(process.argv.slice(2), process.env);
  if (opts.error !== undefined) {
    if (opts.error) console.error(`stapel-lint-ratchet: ${opts.error}`);
    console.error(USAGE);
    return 2;
  }
  const cwd = process.cwd();
  const baselinePath = opts.baseline
    ? resolve(cwd, opts.baseline)
    : join(findUp(cwd, [BASELINE]) ?? findUp(cwd, CONFIGS) ?? cwd, BASELINE);
  const root = dirname(baselinePath);
  const shown = posix(relative(cwd, baselinePath)) || BASELINE;
  const rootArg = posix(relative(cwd, root)) || ".";
  const updateCommand = `npx stapel-lint-ratchet --update${opts.baseline ? ` --baseline ${shown}` : ""}${rootArg !== "." ? ` ${rootArg}` : ""}`;
  const inGit = git(root, "rev-parse", "--is-inside-work-tree")?.trim() === "true";
  const hasHead = inGit && git(root, "rev-parse", "--verify", "-q", "HEAD") !== null;
  if ((opts.staged || opts.since) && !inGit) {
    console.error(`stapel-lint-ratchet: ${opts.staged ? "--staged" : "--since"} needs a git work tree`);
    return 2;
  }
  if (opts.since && git(root, "rev-parse", "--verify", "-q", `${opts.since}^{commit}`) === null) {
    console.error(`stapel-lint-ratchet: --since: ${opts.since} is not a commit here`);
    return 2;
  }

  // Under --staged the baseline is the one the commit will carry: the index's.
  let baselineText = null;
  if (opts.staged) {
    baselineText = git(root, "show", `:./${basename(baselinePath)}`);
    if (baselineText === null && existsSync(baselinePath))
      console.log(`stapel-lint-ratchet: ${shown} is not in the index; the commit carries no baseline`);
  } else if (existsSync(baselinePath)) baselineText = readFileSync(baselinePath, "utf8");
  let baseline = { schema: SCHEMA, entries: new Map() };
  if (baselineText !== null) {
    try {
      baseline = parse(baselineText, shown);
    } catch (error) {
      console.error(`stapel-lint-ratchet: ${error.message}`);
      return 2;
    }
  }
  const legacy = baseline.schema !== SCHEMA;

  const eslint = new ESLint({ cwd, errorOnUnmatchedPattern: false });
  /** ESLint would lint this file (a config matches it and nothing ignores it). */
  const lintable = async (abs) => {
    try {
      if (await eslint.isPathIgnored(abs)) return false;
      return (await eslint.calculateConfigForFile(abs)) !== undefined;
    } catch {
      return false;
    }
  };

  // ── What to lint ────────────────────────────────────────────────────────
  const partial = opts.staged || opts.paths.length > 0;
  let paths = opts.paths.length > 0 ? opts.paths : ["."];
  let stagedFiles = null; // --staged: baseline-relative files whose index blobs are linted
  let full = null; // the reason a partial run became a full one
  const indexFiles = opts.staged ? new Set((git(root, "ls-files", "-z") ?? "").split("\0").filter(Boolean)) : null;
  if (opts.staged) {
    const baselineRel = posix(relative(root, baselinePath));
    const files = [];
    for (const s of nameStatus(git(root, "diff", "--cached", "--name-status", "-M", "-z", "--relative") ?? "")) {
      if (s.path === baselineRel || s.from === baselineRel) full ??= `${baselineRel} is staged`;
      else if (s.status === "D" || s.status === "R") {
        const gone = s.status === "D" ? s.path : s.from;
        if (await lintable(join(root, gone))) full ??= `${gone} is ${s.status === "D" ? "deleted" : "renamed"}`;
        if (s.status === "R" && (await lintable(join(root, s.path)))) files.push(s.path);
      } else if (await lintable(join(root, s.path))) files.push(s.path);
    }
    stagedFiles = files;
    if (files.length === 0 && !full) {
      console.log("stapel-lint-ratchet: no lintable file is staged; nothing to check");
      return gate(opts, root, baselinePath, shown, baselineText);
    }
  } else if (opts.paths.length > 0) {
    const listed = [];
    let regularOnly = true;
    for (const p of opts.paths) {
      const abs = resolve(cwd, p);
      if (abs === baselinePath) full ??= `${shown} is in the list`;
      else if (!existsSync(abs)) full ??= `${p} no longer exists`;
      else if (statSync(abs).isFile()) {
        if (await lintable(abs)) listed.push(p);
      } else {
        regularOnly = false;
        listed.push(p);
      }
    }
    paths = listed;
    if (paths.length === 0 && regularOnly && !full) {
      console.log(`stapel-lint-ratchet: none of the ${opts.paths.length} listed file(s) is lintable; nothing to check`);
      return gate(opts, root, baselinePath, shown, null);
    }
  }
  if (partial && !full) {
    const present = (file) => (indexFiles ? indexFiles.has(file) : existsSync(join(root, file)));
    const gone = [...baseline.entries.values()].find((e) => !present(e.file));
    if (gone) full = `${gone.file}, held in ${shown}, no longer exists`;
  }
  // Migrating rewrites every entry, so it sees every file (also from a subdirectory).
  if (opts.update && legacy && !(paths.length === 1 && resolve(cwd, paths[0]) === root))
    full ??= `${shown} is format ${baseline.schema}: migrating rewrites every entry`;
  if (full) {
    console.log(`stapel-lint-ratchet: full run (${full})`);
    paths = [rootArg];
    if (opts.staged) {
      stagedFiles = [];
      for (const f of indexFiles) if (await lintable(join(root, f))) stagedFiles.push(f);
    }
  }

  const collector = armCollector();
  let results;
  try {
    if (opts.staged) {
      // The commit's content: each staged file's index blob, linted under its real path.
      results = [];
      for (const f of stagedFiles) {
        const text = git(root, "show", `:./${f}`);
        if (text !== null) results.push(...(await eslint.lintText(text, { filePath: join(root, f) })));
      }
    } else results = await eslint.lintFiles(paths);
  } catch (error) {
    console.error(`stapel-lint-ratchet: ESLint failed: ${error.message}`);
    return 2;
  } finally {
    disarmCollector();
  }
  const checked = results.filter((r) => !ignoredOnly(r));
  console.log(`checked ${checked.length} files${opts.staged ? " (staged content)" : ""}`);
  if (checked.length === 0) {
    console.error("stapel-lint-ratchet: zero files checked — the gate saw nothing (wrong path or an ignore that covers everything)");
    return 2;
  }

  const { findings, others, notes, warnLevel, fallback } = collect(checked, collector, root);
  if (fallback > 0)
    console.warn(
      `stapel-lint-ratchet: ${fallback} finding(s) without a recorded subject (keyed by messageId): the config loads another copy of @stapel/eslint-plugin than this bin`
    );
  if (warnLevel > 0)
    console.log(`stapel-lint-ratchet: ${warnLevel} warn-level stapel/* finding(s) counted as findings (the ratchet holds every stapel/* rule as an error)`);
  for (const [rule, reason] of [...collector.inert].sort())
    console.log(`stapel-lint-ratchet: stapel/${rule} is inert in this run: ${reason}`);
  for (const [, { count, text }] of [...collector.notices].sort(([a], [b]) => (a < b ? -1 : 1)))
    console.log(`stapel-lint-ratchet: ${typeof text === "function" ? text(count) : text}`);
  if (notes.length > 0) {
    console.log(`stapel-lint-ratchet: ${notes.length} warning(s), not counted (an unused eslint-disable directive among them):`);
    for (const n of notes) console.log(`  ${n}`);
  }

  // Only what this run looked at is compared: entries of files outside the
  // linted paths are neither stale nor rewritten.
  const roots = opts.staged
    ? full
      ? [""]
      : stagedFiles
    : paths.map((p) => {
        const rel = posix(relative(root, resolve(cwd, p)));
        return rel.startsWith("..") ? "" : rel;
      });
  const scoped = new Map([...baseline.entries].filter(([, e]) => inScope(e.file, roots)));
  const kept = [...baseline.entries.values()].filter((e) => !inScope(e.file, roots));

  // ── Swaps: findings the change wrote, paired per hunk against the file's previous version ──
  const swaps = new Set();
  // Every finding the change wrote on an added line (before the accepted-growth
  // exemption below): never restated as a rename, in any mode with a diff.
  const written = new Set();
  const diffArgs = opts.staged ? ["diff", "--cached", ...DIFF] : opts.since ? ["diff", opts.since, ...DIFF] : opts.paths.length > 0 && hasHead ? ["diff", "HEAD", ...DIFF] : null;
  const baseRev = opts.since ?? "HEAD";
  if (diffArgs && opts.staged && !hasHead) console.log("stapel-lint-ratchet: no HEAD commit yet; swaps are not told apart");
  else if (diffArgs && !legacy) {
    const hunks = parseHunks(git(root, ...diffArgs) ?? "");
    const byFile = new Map();
    for (const f of findings) if (hunks.has(f.file)) (byFile.get(f.file) ?? byFile.set(f.file, []).get(f.file)).push(f);
    for (const [file, target] of byFile) {
      const fileDiff = hunks.get(file);
      const touched = fileDiff.hunks.some((h) => h.added.some((a) => target.some((t) => t.line === a.line)));
      if (!touched) continue;
      let base = [];
      const text = fileDiff.from && (opts.since || hasHead) ? git(root, "show", `${baseRev}:./${fileDiff.from}`) : null;
      if (text !== null) {
        const baseCollector = armCollector();
        try {
          base = collect(await eslint.lintText(text, { filePath: join(root, file) }), baseCollector, root).findings;
        } finally {
          disarmCollector();
        }
      }
      for (const f of unpairedAdded(target, base, fileDiff)) written.add(f);
    }
    // --update rewrites the baseline whatever the diff says; it only needs `written`.
    if (!opts.update) for (const f of written) swaps.add(f);
    // What the change accepted into the baseline (its count there grew against
    // the baseline at the diff's base; the no-growth gate polices that) is not
    // a swap: as many of a key's written findings as its count grew are held.
    if (swaps.size > 0) {
      const atBase = git(root, "show", `${opts.staged ? "HEAD" : baseRev}:./${basename(baselinePath)}`);
      let before = { schema: SCHEMA, entries: new Map() };
      try {
        if (atBase !== null) before = parse(atBase, `${shown}@base`);
      } catch {
        /* an unreadable old baseline accepts nothing */
      }
      const sameFormat = before.schema === SCHEMA;
      const beforeEntries = sameFormat ? before.entries : coarseEntries(before.entries);
      const grown = new Map();
      for (const [k, e] of baseline.entries) {
        const was = beforeEntries.get(sameFormat ? k : keyString(coarse(e)))?.count ?? 0;
        if (e.count > was) grown.set(k, e.count - was);
      }
      for (const f of [...swaps].sort((a, b) => b.line - a.line)) {
        const k = keyString(f);
        const n = grown.get(k) ?? 0;
        if (n > 0) {
          grown.set(k, n - 1);
          swaps.delete(f);
        }
      }
    }
  } else if (opts.paths.length > 0 && inGit && !hasHead) console.log("stapel-lint-ratchet: no HEAD commit yet; swaps are not told apart");
  const isSwap = (f) => swaps.has(f);

  let failed = false;
  if (legacy)
    console.log(
      `stapel-lint-ratchet: ${shown} is format ${baseline.schema} (format ${SCHEMA} keys findings by finer subjects): compared by (rule, file) totals until \`${updateCommand}\` rewrites it`
    );
  const held = legacy ? coarseEntries(scoped) : scoped;
  const keyed = legacy ? findings.map(coarse) : findings;
  for (const row of perRule(findings, scoped)) console.log(`${row.rule}: held ${row.now} (was ${row.was})`);

  if (others.length > 0) {
    failed = true;
    console.error(`stapel-lint-ratchet: ${others.length} error(s) outside the ratchet (non-stapel rules, unused disable directives reported as errors, parse errors always fail):`);
    for (const o of others) console.error(`  ${o}`);
  }

  // A gate must see its subject: a Playwright project whose e2e rules matched no file.
  if (opts.e2eCheck && roots.includes("") && PLAYWRIGHT.some((n) => existsSync(join(root, n))) && collector.e2eFiles.size === 0) {
    failed = true;
    console.error(
      "stapel-lint-ratchet: this project has a Playwright config, but the e2e rules (e2e-locator-by-id, no-fixed-wait) matched no file. Point their `include` (and the config block's `files`) at the test directory, or pass --no-e2e-check."
    );
  }

  const compared = compare(keyed, held, isSwap);
  // A rule that renamed a message id re-keys held findings: restated, not new
  // and not stale (lib/ratchet.js SUBJECT_RENAMES). Swaps are never restated.
  const restated = legacy
    ? { renames: [], shrunk: compared.stale }
    : pairRenames(entriesOf(compared.fresh.filter((f) => !isSwap(f) && !written.has(f))), compared.stale, openRenames(baseline.renamesApplied));
  const writtenCounts = new Map();
  for (const f of written) writtenCounts.set(keyString(f), (writtenCounts.get(keyString(f)) ?? 0) + 1);
  const restatedBudget = entryMap(restated.renames.map((r) => ({ rule: r.rule, file: r.file, subject: r.to, ...(r.suppressed ? { suppressed: true } : {}), count: r.count })));
  const fresh = compared.fresh.filter((f) => {
    if (isSwap(f)) return true;
    const b = restatedBudget.get(keyString(f));
    if (!b || b.count === 0) return true;
    b.count -= 1;
    return false;
  });
  const stale = restated.shrunk;
  const renameLine = (r) => `${r.file} ${bucketOf(r)} "${r.from}" → "${r.to}" ×${r.count} (renamed in ${r.rule} ${r.since})`;
  const renames = new Map();
  if (inGit) {
    for (const s of nameStatus(git(root, "diff", "--cached", "--name-status", "-M", "-z", "--relative") ?? ""))
      if (s.status === "R") renames.set(s.from, s.path);
    if (hasHead)
      for (const s of nameStatus(git(root, "diff", opts.since ?? "HEAD", "--name-status", "-M", "-z", "--relative") ?? ""))
        if (s.status === "R") renames.set(s.from, s.path);
  }
  // Swaps are never a move: the change wrote them.
  const paired = pairMoves(entriesOf(fresh.filter((f) => !isSwap(f))), stale, renames);
  const budget = entryMap(paired.grown);
  const freshLeft = fresh.filter((f) => {
    if (isSwap(f)) return true;
    const b = budget.get(keyString(f));
    if (!b || b.count === 0) return false;
    b.count -= 1;
    return true;
  });
  const deleted = (e) => (existsSync(join(root, e.file)) ? "" : " (file deleted)");

  if (opts.update) {
    for (const r of restated.renames) console.log(`  ~ renamed ${renameLine(r)}`);
    for (const m of paired.moves) console.log(`  ~ moved ${m.from} → ${m.to} ${bucketOf(m)} "${m.subject}" ×${m.count}`);
    if (freshLeft.length > 0) {
      const migrating = legacy ? ` (migrating ${shown} from format ${baseline.schema}: these (rule, file) totals grew)` : "";
      if (!opts.acceptNew) {
        console.error(
          `stapel-lint-ratchet: --update would ADD ${freshLeft.length} finding(s) to ${shown}${migrating}; it only shrinks or restates. Fix them, or accept them explicitly with --update --accept-new:`
        );
        for (const a of entriesOf(freshLeft)) console.error(`  + ${entryLine(a)}`);
        return 1;
      }
      console.log(`stapel-lint-ratchet: --accept-new adds ${freshLeft.length} finding(s) to ${shown}${migrating}:`);
      for (const a of entriesOf(freshLeft)) console.log(`  + ${entryLine(a)}`);
    }
    for (const s of paired.shrunk) console.log(`  - ${entryLine(s)}${deleted(s)}`);
    // Entries of files that no longer exist leave the baseline in any run.
    const keptLive = kept.filter((e) => {
      if (existsSync(join(root, e.file))) return true;
      console.log(`  - ${entryLine(e)} (file deleted)`);
      return false;
    });
    if (legacy) console.log(`stapel-lint-ratchet: migrated ${shown} from format ${baseline.schema} to ${SCHEMA}`);
    writeFileSync(baselinePath, render(findings, legacy ? [] : keptLive));
    console.log(`stapel-lint-ratchet: wrote ${shown} (${findings.length + (legacy ? 0 : keptLive.reduce((n, e) => n + e.count, 0))} findings)`);
    return (await gate(opts, root, baselinePath, shown, null, writtenCounts)) || (failed ? 1 : 0);
  }

  // --allow-swap lets through only what the count holds: a finding beyond the
  // key's count is new by count, whatever the diff says.
  const swapsAllowed = [];
  if (opts.allowSwap !== null) {
    const n = new Map();
    for (const f of keyed) n.set(keyString(f), (n.get(keyString(f)) ?? 0) + 1);
    const surplus = new Map([...n].map(([k, c]) => [k, Math.max(0, c - (held.get(k)?.count ?? 0))]));
    const freshPerKey = new Map();
    for (const f of fresh) freshPerKey.set(keyString(f), [...(freshPerKey.get(keyString(f)) ?? []), f]);
    for (const [k, list] of freshPerKey) swapsAllowed.push(...list.filter(isSwap).slice(0, Math.max(0, list.length - (surplus.get(k) ?? 0))));
  }
  const failing = fresh.filter((f) => !swapsAllowed.includes(f));
  if (failing.length > 0) {
    failed = true;
    console.error(`stapel-lint-ratchet: ${failing.length} new finding(s) the baseline does not hold:`);
    for (const f of failing)
      console.error(`  ${f.file}:${f.line} ${bucketOf(f)} ${f.message}${isSwap(f) ? " (written by this change: nothing of its key left the same hunk)" : ""}`);
    if (failing.some(isSwap))
      console.error(
        '  A finding the change wrote cannot enter the baseline (its count holds): fix it, or let it pass visibly with --allow-swap "<reason>".'
      );
  }
  if (swapsAllowed.length > 0) {
    console.log(`stapel-lint-ratchet: ${swapsAllowed.length} finding(s) written by this change ALLOWED (--allow-swap): ${opts.allowSwap.trim()}`);
    for (const f of swapsAllowed) console.log(`  ${f.file}:${f.line} ${bucketOf(f)} ${f.message}`);
  }
  if (stale.length > 0) {
    failed = true;
    console.error(`stapel-lint-ratchet: ${stale.length} baseline entr(y/ies) no longer occur — shrink the baseline with \`${updateCommand}\`:`);
    for (const s of stale) console.error(`  ${entryLine(s)}${deleted(s)}`);
  }
  if (restated.renames.length > 0) {
    const n = restated.renames.reduce((sum, r) => sum + r.count, 0);
    console.log(`stapel-lint-ratchet: ${n} finding(s) held under a message id a rule renamed; run \`${updateCommand}\` once to restate them (no --accept-new needed):`);
    for (const r of restated.renames) console.log(`  ~ ${renameLine(r)}`);
  }
  if (paired.moves.length > 0) {
    console.error(`stapel-lint-ratchet: ${paired.moves.length} of these look moved, not new; \`${updateCommand}\` restates them:`);
    for (const m of paired.moves) console.error(`  ~ ${m.from} → ${m.to} ${bucketOf(m)} "${m.subject}" ×${m.count}`);
  }
  const gated = await gate(opts, root, baselinePath, shown, opts.staged ? baselineText : null, writtenCounts);
  if (gated === 2) return 2;
  if (!failed && gated === 0) console.log("stapel-lint-ratchet: OK");
  return failed || gated ? 1 : 0;
}

/**
 * The no-growth gate: the baseline (`nowText`, else the file on disk) against
 * its version at `opts.noGrowthVs`. → 0 pass (or growth allowed), 1 growth,
 * 2 an unknown ref or a malformed baseline. A rename restates an entry only
 * when it is open for the baseline at the ref and the grown count was not
 * written on an added line (`written`: Map keyString → count, diff-aware runs).
 */
async function gate(opts, root, baselinePath, shown, nowText, written = new Map()) {
  if (!opts.noGrowthVs) return 0;
  const ref = opts.noGrowthVs;
  if (git(root, "rev-parse", "--verify", "-q", `${ref}^{commit}`) === null) {
    console.error(`stapel-lint-ratchet: --no-growth-vs: ${ref} is not a commit here`);
    return 2;
  }
  const atRef = git(root, "show", `${ref}:./${basename(baselinePath)}`);
  if (atRef === null) {
    console.log(`stapel-lint-ratchet: no-growth: ${ref} has no ${shown} — first adoption, nothing to compare`);
    return 0;
  }
  let was;
  let now;
  try {
    was = parse(atRef, `${shown}@${ref}`);
    const text = nowText ?? (existsSync(baselinePath) ? readFileSync(baselinePath, "utf8") : null);
    now = text !== null ? parse(text, shown) : { schema: SCHEMA, entries: new Map() };
  } catch (error) {
    console.error(`stapel-lint-ratchet: ${error.message}`);
    return 2;
  }
  // Two vocabularies (a migration between them) compare by (rule, file) totals.
  const same = was.schema === now.schema;
  const renames = new Map();
  for (const s of nameStatus(git(root, "diff", ref, "--name-status", "-M", "-z", "--relative") ?? ""))
    if (s.status === "R") renames.set(s.from, s.path);
  const g = growth(same ? now.entries : coarseEntries(now.entries), same ? was.entries : coarseEntries(was.entries), renames, {
    aliases: same ? openRenames(was.renamesApplied) : [],
    ineligible: written,
  });
  const grew = g.total.now > g.total.was || g.rules.length > 0 || g.keys.length > 0;
  if (!grew) {
    const restatedNote = g.renames.length > 0 ? ` (${g.renames.reduce((n, r) => n + r.count, 0)} restated by a renamed message id)` : "";
    console.log(`stapel-lint-ratchet: no-growth vs ${ref}: ${g.total.now} (was ${g.total.was})${same ? "" : ` (format ${was.schema} → ${now.schema}: compared by (rule, file) totals)`}${restatedNote}`);
    return 0;
  }
  const say = opts.allowGrowth !== null ? console.log : console.error;
  say(`stapel-lint-ratchet: ${shown} GROWS vs ${ref}: ${g.total.now} findings (was ${g.total.was})`);
  for (const r of g.rules) say(`  ${r.rule}: ${r.now} (was ${r.was})`);
  for (const k of g.keys) say(`  + ${entryLine(k)}`);
  if (opts.allowGrowth !== null) {
    console.log(`stapel-lint-ratchet: growth ALLOWED (--allow-growth): ${opts.allowGrowth.trim()}`);
    return 0;
  }
  console.error(
    `stapel-lint-ratchet: the baseline may not grow. Fix the findings, or record why with --allow-growth "<reason>".`
  );
  return 1;
}

process.exitCode = await main();
