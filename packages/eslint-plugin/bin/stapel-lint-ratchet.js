#!/usr/bin/env node
// stapel-lint-ratchet — run ESLint with the project's own config and hold the
// `stapel/*` findings to a committed, counted baseline that can only shrink
// (lib/ratchet.js has the semantics). A project's `pnpm lint` is this command.
//
//   stapel-lint-ratchet [--baseline lint-baseline.json] [--update] [paths… (default .)]
//
// Exit 0: nothing new, nothing stale, no other error. Exit 1: a new finding, a
// stale baseline entry, a non-stapel lint error or a parse error. Exit 2: usage,
// no config, or zero files checked. `--update` rewrites the baseline from the
// current findings (then exits 1 only for non-stapel errors).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { ESLint } from "eslint";
import { compare, parse, perRule, render, subjectOf } from "../lib/ratchet.js";

const USAGE = "usage: stapel-lint-ratchet [--baseline <file>] [--update] [paths…]";

function args(argv) {
  const out = { baseline: "lint-baseline.json", update: false, paths: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--update") out.update = true;
    else if (a === "--baseline") {
      out.baseline = argv[++i];
      if (!out.baseline) return null;
    } else if (a === "--help" || a === "-h") return null;
    else if (a.startsWith("-")) return null;
    else out.paths.push(a);
  }
  if (out.paths.length === 0) out.paths.push(".");
  return out;
}

async function main() {
  const opts = args(process.argv.slice(2));
  if (!opts) {
    console.error(USAGE);
    return 2;
  }
  const cwd = process.cwd();
  const eslint = new ESLint({ cwd, errorOnUnmatchedPattern: false });
  let results;
  try {
    results = await eslint.lintFiles(opts.paths);
  } catch (error) {
    console.error(`stapel-lint-ratchet: ESLint failed: ${error.message}`);
    return 2;
  }
  const checked = results.filter(
    (r) => !(r.messages.length === 1 && r.messages[0].ruleId === null && /ignored/i.test(r.messages[0].message))
  );
  console.log(`checked ${checked.length} files`);
  if (checked.length === 0) {
    console.error("stapel-lint-ratchet: zero files checked — the gate saw nothing (wrong path or an ignore that covers everything)");
    return 2;
  }

  const findings = [];
  const others = [];
  for (const r of checked) {
    const file = relative(cwd, r.filePath).split(sep).join("/");
    for (const m of r.messages) {
      if (m.fatal || m.ruleId === null) others.push(`${file}:${m.line}:${m.column} ${m.message}`);
      else if (m.ruleId.startsWith("stapel/") && m.severity === 2)
        findings.push({ rule: m.ruleId, file, subject: subjectOf(m), line: m.line, message: m.message });
      else if (m.severity === 2) others.push(`${file}:${m.line}:${m.column} ${m.message} (${m.ruleId})`);
    }
  }

  const baselinePath = resolve(cwd, opts.baseline);
  let baseline = new Map();
  if (existsSync(baselinePath)) {
    try {
      baseline = parse(readFileSync(baselinePath, "utf8"), opts.baseline);
    } catch (error) {
      console.error(`stapel-lint-ratchet: ${error.message}`);
      return 2;
    }
  }

  for (const row of perRule(findings, baseline)) console.log(`${row.rule}: held ${row.now} (was ${row.was})`);

  if (opts.update) {
    writeFileSync(baselinePath, render(findings));
    console.log(`stapel-lint-ratchet: wrote ${opts.baseline} (${findings.length} findings)`);
  }

  let failed = false;
  if (others.length > 0) {
    failed = true;
    console.error(`stapel-lint-ratchet: ${others.length} error(s) outside the ratchet (non-stapel rules and parse errors always fail):`);
    for (const o of others) console.error(`  ${o}`);
  }
  if (!opts.update) {
    const { fresh, stale } = compare(findings, baseline);
    if (fresh.length > 0) {
      failed = true;
      console.error(`stapel-lint-ratchet: ${fresh.length} new finding(s) the baseline does not hold:`);
      for (const f of fresh) console.error(`  ${f.file}:${f.line} ${f.rule} ${f.message}`);
    }
    if (stale.length > 0) {
      failed = true;
      console.error(`stapel-lint-ratchet: ${stale.length} baseline entr(y/ies) no longer occur — shrink the baseline with --update:`);
      for (const s of stale) console.error(`  ${s.file} ${s.rule} "${s.subject}" ×${s.count}`);
    }
    if (!failed) console.log("stapel-lint-ratchet: OK");
  }
  return failed ? 1 : 0;
}

process.exitCode = await main();
