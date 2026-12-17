#!/usr/bin/env node
// stapel-lint-ratchet — run ESLint with the project's own config and hold the
// `stapel/*` findings to a committed, counted baseline that can only shrink
// (lib/ratchet.js has the semantics). A project's `pnpm lint` is this command.
//
//   stapel-lint-ratchet [--baseline <file>] [--update [--accept-new]] [--no-e2e-check] [paths… (default .)]
//
// The baseline defaults to the nearest `lint-baseline.json` up from the
// working directory (else next to the nearest eslint.config.*); its file keys
// are relative to its own directory, so running from a subdirectory checks
// that subdirectory against the same file.
//
// Exit 0: nothing new, nothing stale, no other error. Exit 1: a new finding
// (also one silenced by an eslint-disable comment), a stale baseline entry, a
// non-stapel lint error, a parse error, an `--update` that would grow the
// baseline without `--accept-new`, or a Playwright project whose e2e rules saw
// no file. Exit 2: usage, a malformed baseline, no config, or zero files
// checked. Warnings (an unused eslint-disable directive among them) are
// printed and never fail the run; a project that wants them to fail sets
// `linterOptions.reportUnusedDisableDirectives: "error"`, which makes them
// errors outside the ratchet.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { ESLint } from "eslint";
import { bucketOf, compare, entriesOf, inScope, parse, perRule, render } from "../lib/ratchet.js";
import { armCollector, disarmCollector, subjectKey } from "../lib/subjects.js";

const USAGE = "usage: stapel-lint-ratchet [--baseline <file>] [--update [--accept-new]] [--no-e2e-check] [paths…]";
const BASELINE = "lint-baseline.json";
const CONFIGS = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts", "eslint.config.mts", "eslint.config.cts"];
const PLAYWRIGHT = ["playwright.config.ts", "playwright.config.js", "playwright.config.mjs", "playwright.config.cjs", "playwright.config.mts"];

function args(argv) {
  const out = { baseline: null, update: false, acceptNew: false, e2eCheck: true, paths: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--update") out.update = true;
    else if (a === "--accept-new") out.acceptNew = true;
    else if (a === "--no-e2e-check") out.e2eCheck = false;
    else if (a === "--baseline") {
      out.baseline = argv[++i];
      if (!out.baseline) return null;
    } else if (a === "--help" || a === "-h") return null;
    else if (a.startsWith("-")) return null;
    else out.paths.push(a);
  }
  if (out.acceptNew && !out.update) return null;
  if (out.paths.length === 0) out.paths.push(".");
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

async function main() {
  const opts = args(process.argv.slice(2));
  if (!opts) {
    console.error(USAGE);
    return 2;
  }
  const cwd = process.cwd();
  const baselinePath = opts.baseline
    ? resolve(cwd, opts.baseline)
    : join(findUp(cwd, [BASELINE]) ?? findUp(cwd, CONFIGS) ?? cwd, BASELINE);
  const root = dirname(baselinePath);
  const shown = posix(relative(cwd, baselinePath)) || BASELINE;

  const collector = armCollector();
  const eslint = new ESLint({ cwd, errorOnUnmatchedPattern: false });
  let results;
  try {
    results = await eslint.lintFiles(opts.paths);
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

  const findings = [];
  const others = [];
  const notes = [];
  for (const r of checked) {
    const file = posix(relative(root, r.filePath));
    for (const m of r.messages) {
      if (m.fatal || (m.ruleId === null && m.severity === 2)) others.push(`${file}:${m.line}:${m.column} ${m.message}`);
      else if (m.ruleId === null) notes.push(`${file}:${m.line}:${m.column} ${m.message}`);
      else if (m.ruleId.startsWith("stapel/") && m.severity === 2)
        findings.push({ rule: m.ruleId, file, subject: subjectFor(r, m), line: m.line, message: m.message });
      else if (m.severity === 2) others.push(`${file}:${m.line}:${m.column} ${m.message} (${m.ruleId})`);
    }
    // A finding silenced by an eslint-disable comment is still held, in its own bucket.
    for (const m of r.suppressedMessages ?? []) {
      if (m.ruleId?.startsWith("stapel/") && m.severity === 2)
        findings.push({ rule: m.ruleId, file, subject: subjectFor(r, m), suppressed: true, line: m.line, message: m.message });
    }
  }
  if (fallbackSubjects > 0)
    console.warn(
      `stapel-lint-ratchet: ${fallbackSubjects} finding(s) without a recorded subject (keyed by messageId): the config loads another copy of @stapel/eslint-plugin than this bin`
    );
  if (notes.length > 0) {
    console.log(`stapel-lint-ratchet: ${notes.length} warning(s), not counted (an unused eslint-disable directive among them):`);
    for (const n of notes) console.log(`  ${n}`);
  }

  let baseline = new Map();
  if (existsSync(baselinePath)) {
    try {
      baseline = parse(readFileSync(baselinePath, "utf8"), shown);
    } catch (error) {
      console.error(`stapel-lint-ratchet: ${error.message}`);
      return 2;
    }
  }
  // Only what this run looked at is compared: entries of files outside the
  // linted paths are neither stale nor rewritten.
  const roots = opts.paths.map((p) => {
    const rel = posix(relative(root, resolve(cwd, p)));
    return rel.startsWith("..") ? "" : rel;
  });
  const scoped = new Map([...baseline].filter(([, e]) => inScope(e.file, roots)));
  const kept = [...baseline.values()].filter((e) => !inScope(e.file, roots));

  for (const row of perRule(findings, scoped)) console.log(`${row.rule}: held ${row.now} (was ${row.was})`);

  let failed = false;
  if (others.length > 0) {
    failed = true;
    console.error(`stapel-lint-ratchet: ${others.length} error(s) outside the ratchet (non-stapel rules and parse errors always fail):`);
    for (const o of others) console.error(`  ${o}`);
  }

  // A gate must see its subject: a Playwright project whose e2e rules matched no file.
  if (opts.e2eCheck && roots.includes("") && PLAYWRIGHT.some((n) => existsSync(join(root, n))) && collector.e2eFiles.size === 0) {
    failed = true;
    console.error(
      "stapel-lint-ratchet: this project has a Playwright config, but the e2e rules (e2e-locator-by-id, no-fixed-wait) matched no file. Point their `include` (and the config block's `files`) at the test directory, or pass --no-e2e-check."
    );
  }

  const { fresh, stale } = compare(findings, scoped);
  if (opts.update) {
    if (fresh.length > 0) {
      const added = entriesOf(fresh);
      const head = opts.acceptNew
        ? `stapel-lint-ratchet: --accept-new adds ${fresh.length} finding(s) to ${shown}:`
        : `stapel-lint-ratchet: --update would ADD ${fresh.length} finding(s) to ${shown}; it only shrinks or restates. Fix them, or accept them explicitly with --update --accept-new:`;
      (opts.acceptNew ? console.log : console.error)(head);
      for (const a of added) (opts.acceptNew ? console.log : console.error)(`  + ${a.file} ${bucketOf(a)} "${a.subject}" ×${a.count}`);
      if (!opts.acceptNew) return 1;
    }
    for (const s of stale) console.log(`  - ${s.file} ${bucketOf(s)} "${s.subject}" ×${s.count}`);
    writeFileSync(baselinePath, render(findings, kept));
    console.log(`stapel-lint-ratchet: wrote ${shown} (${findings.length + kept.reduce((n, e) => n + e.count, 0)} findings)`);
    return failed ? 1 : 0;
  }

  if (fresh.length > 0) {
    failed = true;
    console.error(`stapel-lint-ratchet: ${fresh.length} new finding(s) the baseline does not hold:`);
    for (const f of fresh) console.error(`  ${f.file}:${f.line} ${bucketOf(f)} ${f.message}`);
  }
  if (stale.length > 0) {
    failed = true;
    console.error(`stapel-lint-ratchet: ${stale.length} baseline entr(y/ies) no longer occur — shrink the baseline with --update:`);
    for (const s of stale) console.error(`  ${s.file} ${bucketOf(s)} "${s.subject}" ×${s.count}`);
  }
  if (!failed) console.log("stapel-lint-ratchet: OK");
  return failed ? 1 : 0;
}

process.exitCode = await main();
