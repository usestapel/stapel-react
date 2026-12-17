#!/usr/bin/env node
// stapel-lint-ratchet — run ESLint with the project's own config and hold the
// `stapel/*` findings to a committed, counted baseline that can only shrink
// (lib/ratchet.js has the semantics). A project's `pnpm lint` is this command.
//
//   stapel-lint-ratchet [--baseline <file>] [--update [--accept-new]] [--no-e2e-check]
//                       [--staged | paths… (default .)]
//                       [--no-growth-vs <git-ref> [--allow-growth "<reason>"]]
//
// The baseline defaults to the nearest `lint-baseline.json` up from the
// working directory (else next to the nearest eslint.config.*); its file keys
// are relative to its own directory, so running from a subdirectory checks
// that subdirectory against the same file.
//
// A partial run (`--staged`, or a list of paths) becomes a full run when the
// list names the baseline file, when a listed path no longer exists, when the
// staged change deletes or renames a lintable file, or when a file the
// baseline holds is gone: each of those changes what the baseline must say
// about files outside the list. In a partial run a finding on a line the
// change added (`git diff HEAD -U0`, net of moved lines) is new even when its
// key's count holds.
//
// `--no-growth-vs <ref>` (env STAPEL_LINT_NO_GROWTH_VS) compares the baseline
// file with its version at <ref> (`git show <ref>:<path>`) and fails when the
// total, a rule's count or a key's count grew (a moved file's entries are not
// growth). A ref without the file is the first adoption and passes.
// `--allow-growth "<reason>"` (env STAPEL_LINT_ALLOW_GROWTH) lets growth pass
// and prints the reason.
//
// Exit 0: nothing new, nothing stale, no other error. Exit 1: a new finding
// (also one silenced by an eslint-disable comment, and a warn-level stapel/*
// finding), a stale baseline entry, a non-stapel lint error (an unused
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
  addedLines,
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
  parse,
  perRule,
  render,
} from "../lib/ratchet.js";
import { armCollector, disarmCollector, subjectKey } from "../lib/subjects.js";

const USAGE =
  'usage: stapel-lint-ratchet [--baseline <file>] [--update [--accept-new]] [--no-e2e-check] [--staged | paths…] [--no-growth-vs <git-ref> [--allow-growth "<reason>"]]';
const BASELINE = "lint-baseline.json";
const CONFIGS = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts", "eslint.config.mts", "eslint.config.cts"];
const PLAYWRIGHT = ["playwright.config.ts", "playwright.config.js", "playwright.config.mjs", "playwright.config.cjs", "playwright.config.mts"];

function args(argv, env) {
  const out = {
    baseline: null,
    update: false,
    acceptNew: false,
    e2eCheck: true,
    staged: false,
    noGrowthVs: env.STAPEL_LINT_NO_GROWTH_VS || null,
    allowGrowth: env.STAPEL_LINT_ALLOW_GROWTH ?? null,
    paths: [],
  };
  const value = (i) => (i < argv.length ? argv[i] : null);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--update") out.update = true;
    else if (a === "--accept-new") out.acceptNew = true;
    else if (a === "--no-e2e-check") out.e2eCheck = false;
    else if (a === "--staged") out.staged = true;
    else if (a === "--baseline" || a === "--no-growth-vs" || a === "--allow-growth") {
      const v = value(++i);
      if (v === null) return { error: `${a} needs a value` };
      if (a === "--baseline") out.baseline = v;
      else if (a === "--no-growth-vs") out.noGrowthVs = v;
      else out.allowGrowth = v;
    } else if (a === "--help" || a === "-h") return { error: null };
    else if (a.startsWith("-")) return { error: `unknown option ${a}` };
    else out.paths.push(a);
  }
  if (out.acceptNew && !out.update) return { error: "--accept-new only goes with --update" };
  if (out.staged && out.paths.length > 0) return { error: "--staged takes no paths" };
  if (out.allowGrowth !== null && !out.noGrowthVs) return { error: "--allow-growth only goes with --no-growth-vs" };
  if (out.allowGrowth !== null && out.allowGrowth.trim() === "") return { error: "--allow-growth needs a non-empty reason" };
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

/** `git …` in `cwd` → stdout, or null when git fails (not a repo, unknown ref, no HEAD). */
function git(cwd, ...argv) {
  try {
    return execFileSync("git", ["-c", "core.quotePath=false", ...argv], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024 });
  } catch {
    return null;
  }
}

const entryLine = (e) => `${e.file} ${bucketOf(e)} "${e.subject}" ×${e.count}`;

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

  let baseline = { schema: SCHEMA, entries: new Map() };
  if (existsSync(baselinePath)) {
    try {
      baseline = parse(readFileSync(baselinePath, "utf8"), shown);
    } catch (error) {
      console.error(`stapel-lint-ratchet: ${error.message}`);
      return 2;
    }
  }
  const legacy = baseline.schema !== SCHEMA;
  const inGit = git(root, "rev-parse", "--is-inside-work-tree")?.trim() === "true";
  const hasHead = inGit && git(root, "rev-parse", "--verify", "-q", "HEAD") !== null;

  const collector = armCollector();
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
  let full = null; // the reason a partial run became a full one
  if (opts.staged) {
    if (!inGit) {
      console.error("stapel-lint-ratchet: --staged needs a git work tree");
      return 2;
    }
    const staged = nameStatus(git(root, "diff", "--cached", "--name-status", "-M", "-z", "--relative") ?? "");
    const baselineRel = posix(relative(root, baselinePath));
    const files = [];
    for (const s of staged) {
      if (s.path === baselineRel || s.from === baselineRel) full ??= `${baselineRel} is staged`;
      else if (s.status === "D" || s.status === "R") {
        const gone = s.status === "D" ? s.path : s.from;
        if (await lintable(join(root, gone))) full ??= `${gone} is ${s.status === "D" ? "deleted" : "renamed"}`;
        if (s.status === "R" && (await lintable(join(root, s.path)))) files.push(s.path);
      } else if (existsSync(join(root, s.path)) && (await lintable(join(root, s.path)))) files.push(s.path);
    }
    paths = files.map((f) => posix(relative(cwd, join(root, f))));
    if (paths.length === 0 && !full) {
      console.log("stapel-lint-ratchet: no lintable file is staged; nothing to check");
      return gate(opts, root, baselinePath, shown);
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
      return gate(opts, root, baselinePath, shown);
    }
  }
  if (partial && !full) {
    const gone = [...baseline.entries.values()].find((e) => !existsSync(join(root, e.file)));
    if (gone) full = `${gone.file}, held in ${shown}, no longer exists`;
  }
  // Migrating rewrites every entry, so it sees every file (also from a subdirectory).
  if (opts.update && legacy && !(paths.length === 1 && resolve(cwd, paths[0]) === root))
    full ??= `${shown} is format ${baseline.schema}: migrating rewrites every entry`;
  if (full) {
    console.log(`stapel-lint-ratchet: full run (${full})`);
    paths = [rootArg];
  }

  let results;
  try {
    results = await eslint.lintFiles(paths);
  } catch (error) {
    console.error(`stapel-lint-ratchet: ESLint failed: ${error.message}`);
    return 2;
  } finally {
    disarmCollector();
  }
  const checked = results.filter(
    (r) => !(r.messages.length === 1 && r.messages[0].ruleId === null && /ignored/i.test(r.messages[0].message))
  );
  console.log(`checked ${checked.length} files`);
  if (checked.length === 0) {
    console.error("stapel-lint-ratchet: zero files checked — the gate saw nothing (wrong path or an ignore that covers everything)");
    return 2;
  }

  let fallbackSubjects = 0;
  const subjectFor = (r, m) => {
    const rule = m.ruleId.slice(m.ruleId.indexOf("/") + 1);
    const list = collector.subjects.get(subjectKey(posix(r.filePath), rule, m.line, m.column, m.messageId));
    if (list && list.length > 0) return list.shift();
    fallbackSubjects += 1;
    return m.messageId ?? "message";
  };

  // Every stapel/* report is a finding, at error or at warn: a config that
  // lowers a canon rule to warn cannot take it out of the ratchet.
  const findings = [];
  const others = [];
  const notes = [];
  let warnLevel = 0;
  for (const r of checked) {
    const file = posix(relative(root, r.filePath));
    for (const m of r.messages) {
      if (m.fatal || (m.ruleId === null && m.severity === 2)) others.push(`${file}:${m.line}:${m.column} ${m.message}`);
      else if (m.ruleId === null) notes.push(`${file}:${m.line}:${m.column} ${m.message}`);
      else if (m.ruleId.startsWith("stapel/")) {
        if (m.severity === 1) warnLevel += 1;
        findings.push({ rule: m.ruleId, file, subject: subjectFor(r, m), line: m.line, message: m.message });
      } else if (m.severity === 2) others.push(`${file}:${m.line}:${m.column} ${m.message} (${m.ruleId})`);
    }
    // A finding silenced by an eslint-disable comment is still held, in its own bucket.
    for (const m of r.suppressedMessages ?? []) {
      if (m.ruleId?.startsWith("stapel/"))
        findings.push({ rule: m.ruleId, file, subject: subjectFor(r, m), suppressed: true, line: m.line, message: m.message });
    }
  }
  if (fallbackSubjects > 0)
    console.warn(
      `stapel-lint-ratchet: ${fallbackSubjects} finding(s) without a recorded subject (keyed by messageId): the config loads another copy of @stapel/eslint-plugin than this bin`
    );
  if (warnLevel > 0)
    console.log(`stapel-lint-ratchet: ${warnLevel} warn-level stapel/* finding(s) counted as findings (the ratchet holds every stapel/* rule as an error)`);
  for (const [rule, reason] of [...collector.inert].sort())
    console.log(`stapel-lint-ratchet: stapel/${rule} is inert in this run: ${reason}`);
  if (notes.length > 0) {
    console.log(`stapel-lint-ratchet: ${notes.length} warning(s), not counted (an unused eslint-disable directive among them):`);
    for (const n of notes) console.log(`  ${n}`);
  }

  // Only what this run looked at is compared: entries of files outside the
  // linted paths are neither stale nor rewritten.
  const roots = paths.map((p) => {
    const rel = posix(relative(root, resolve(cwd, p)));
    return rel.startsWith("..") ? "" : rel;
  });
  const scoped = new Map([...baseline.entries].filter(([, e]) => inScope(e.file, roots)));
  const kept = [...baseline.entries.values()].filter((e) => !inScope(e.file, roots));

  // A finding on a line the change added is new whatever its key holds (a swap).
  let added = () => false;
  if (partial && inGit && !legacy) {
    if (hasHead) {
      const lines = addedLines(git(root, "diff", "HEAD", "-U0", "-M", "--no-color", "--no-ext-diff", "--relative") ?? "");
      added = (f) => lines.get(f.file)?.has(f.line) ?? false;
    } else console.log("stapel-lint-ratchet: no HEAD commit yet; added lines are not told apart");
  }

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

  const { fresh, stale } = compare(keyed, held, added);
  const renames = new Map();
  if (inGit) {
    for (const s of nameStatus(git(root, "diff", "--cached", "--name-status", "-M", "-z", "--relative") ?? ""))
      if (s.status === "R") renames.set(s.from, s.path);
    if (hasHead)
      for (const s of nameStatus(git(root, "diff", "HEAD", "--name-status", "-M", "-z", "--relative") ?? ""))
        if (s.status === "R") renames.set(s.from, s.path);
  }
  // Fresh findings on added lines are never a move: the change wrote them.
  const movable = fresh.filter((f) => !added(f));
  const paired = pairMoves(entriesOf(movable), stale, renames);
  // What is left new once the moves are taken out (findings on added lines always).
  const budget = entryMap(paired.grown);
  const freshLeft = fresh.filter((f) => {
    if (added(f)) return true;
    const b = budget.get(keyString(f));
    if (!b || b.count === 0) return false;
    b.count -= 1;
    return true;
  });

  if (opts.update) {
    for (const m of paired.moves) console.log(`  ~ moved ${m.from} → ${m.to} ${bucketOf(m)} "${m.subject}" ×${m.count}`);
    if (freshLeft.length > 0) {
      const addedEntries = entriesOf(freshLeft);
      const migrating = legacy ? ` (migrating ${shown} from format ${baseline.schema}: these (rule, file) totals grew)` : "";
      const head = opts.acceptNew
        ? `stapel-lint-ratchet: --accept-new adds ${freshLeft.length} finding(s) to ${shown}${migrating}:`
        : `stapel-lint-ratchet: --update would ADD ${freshLeft.length} finding(s) to ${shown}${migrating}; it only shrinks or restates. Fix them, or accept them explicitly with --update --accept-new:`;
      (opts.acceptNew ? console.log : console.error)(head);
      for (const a of addedEntries) (opts.acceptNew ? console.log : console.error)(`  + ${entryLine(a)}`);
      if (!opts.acceptNew) return 1;
    }
    for (const s of paired.shrunk) console.log(`  - ${entryLine(s)}`);
    // Entries of files that no longer exist leave the baseline in any run.
    const keptLive = kept.filter((e) => {
      if (existsSync(join(root, e.file))) return true;
      console.log(`  - ${entryLine(e)} (file deleted)`);
      return false;
    });
    if (legacy) console.log(`stapel-lint-ratchet: migrated ${shown} from format ${baseline.schema} to ${SCHEMA}`);
    writeFileSync(baselinePath, render(findings, legacy ? [] : keptLive));
    console.log(`stapel-lint-ratchet: wrote ${shown} (${findings.length + (legacy ? 0 : keptLive.reduce((n, e) => n + e.count, 0))} findings)`);
    return (await gate(opts, root, baselinePath, shown)) || (failed ? 1 : 0);
  }

  if (fresh.length > 0) {
    failed = true;
    console.error(`stapel-lint-ratchet: ${fresh.length} new finding(s) the baseline does not hold:`);
    for (const f of fresh) console.error(`  ${f.file}:${f.line} ${bucketOf(f)} ${f.message}${added(f) ? " (on a line this change added)" : ""}`);
  }
  if (stale.length > 0) {
    failed = true;
    console.error(`stapel-lint-ratchet: ${stale.length} baseline entr(y/ies) no longer occur — shrink the baseline with \`${updateCommand}\`:`);
    for (const s of stale) console.error(`  ${entryLine(s)}${existsSync(join(root, s.file)) ? "" : " (file deleted)"}`);
  }
  if (paired.moves.length > 0) {
    console.error(`stapel-lint-ratchet: ${paired.moves.length} of these look moved, not new; \`${updateCommand}\` restates them:`);
    for (const m of paired.moves) console.error(`  ~ ${m.from} → ${m.to} ${bucketOf(m)} "${m.subject}" ×${m.count}`);
  }
  const gated = await gate(opts, root, baselinePath, shown);
  if (gated === 2) return 2;
  if (!failed && gated === 0) console.log("stapel-lint-ratchet: OK");
  return failed || gated ? 1 : 0;
}

/**
 * The no-growth gate: the baseline on disk against its version at
 * `opts.noGrowthVs`. → 0 pass (or growth allowed), 1 growth, 2 an unknown ref
 * or a malformed baseline.
 */
async function gate(opts, root, baselinePath, shown) {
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
    now = existsSync(baselinePath) ? parse(readFileSync(baselinePath, "utf8"), shown) : { schema: SCHEMA, entries: new Map() };
  } catch (error) {
    console.error(`stapel-lint-ratchet: ${error.message}`);
    return 2;
  }
  // Two vocabularies (a migration between them) compare by (rule, file) totals.
  const same = was.schema === now.schema;
  const renames = new Map();
  for (const s of nameStatus(git(root, "diff", ref, "--name-status", "-M", "-z", "--relative") ?? ""))
    if (s.status === "R") renames.set(s.from, s.path);
  const g = growth(same ? now.entries : coarseEntries(now.entries), same ? was.entries : coarseEntries(was.entries), renames);
  const grew = g.total.now > g.total.was || g.rules.length > 0 || g.keys.length > 0;
  if (!grew) {
    console.log(`stapel-lint-ratchet: no-growth vs ${ref}: ${g.total.now} (was ${g.total.was})${same ? "" : ` (format ${was.schema} → ${now.schema}: compared by (rule, file) totals)`}`);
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
    `stapel-lint-ratchet: the baseline may not grow. Fix the findings, or record why with --allow-growth "<reason>" (env STAPEL_LINT_ALLOW_GROWTH).`
  );
  return 1;
}

process.exitCode = await main();
