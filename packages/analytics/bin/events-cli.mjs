// The stapel-events command (bin: stapel-events.mjs): project an app's
// defineEvent / defineMark declarations into events.json (interaction canon
// §2.2), the input of `stapel-ui-canon registry`.
//
//   stapel-events gen [--src src] [--out events.json]   write the projection
//   stapel-events --check [--src src] [--out events.json]
//                                                       fail when the committed
//                                                       file differs, a declaration
//                                                       is not literal, or a name
//                                                       breaks the grammar / repeats
//
// Requires `typescript` in the app (an optional peer of @stapel/analytics).
import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { extractDeclarations, nameProblems, appEventsJson } from "./events-lib.mjs";

const USAGE =
  "usage: stapel-events gen [--src <dir>] [--out <file>]\n" +
  "       stapel-events --check [--src <dir>] [--out <file>]";

const SKIP_DIR = new Set(["node_modules", "dist", "build", "generated", ".git"]);
const SOURCE_FILE = /\.(tsx?|jsx?|mjs|cjs|mts|cts)$/;
const SKIP_FILE = /\.(test|spec|stories|d)\.[a-z]+$/;

export function parseArgs(argv) {
  const opts = { mode: null, src: "src", out: "events.json" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "gen") opts.mode ??= "gen";
    else if (arg === "--check" || arg === "check") opts.mode = "check";
    else if (arg === "--src") opts.src = argv[(i += 1)];
    else if (arg === "--out") opts.out = argv[(i += 1)];
    else if (arg === "-h" || arg === "--help") opts.mode = "help";
    else throw new Error(`unknown argument ${arg}\n${USAGE}`);
  }
  if (opts.src === undefined || opts.out === undefined) throw new Error(USAGE);
  return opts;
}

async function collectSources(dir) {
  const out = [];
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIR.has(entry.name)) out.push(...(await collectSources(full)));
    } else if (SOURCE_FILE.test(entry.name) && !SKIP_FILE.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Build the projection of `srcDir`; `file` paths are relative to `outDir`
 * (the directory of events.json), so the result does not depend on cwd.
 */
export async function project(srcDir, cwd = process.cwd(), outDir = cwd) {
  const files = (await collectSources(resolve(cwd, srcDir))).sort();
  const declarations = [];
  const problems = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    if (!text.includes("defineEvent") && !text.includes("defineMark")) continue;
    const rel = relative(outDir, file).split(sep).join("/");
    const found = extractDeclarations(text, rel);
    declarations.push(...found.declarations);
    problems.push(...found.problems);
  }
  problems.push(...nameProblems(declarations));
  return { files: files.length, json: appEventsJson(declarations), problems };
}

export async function run(argv, cwd = process.cwd(), log = console) {
  const opts = parseArgs(argv);
  if (opts.mode === null || opts.mode === "help") {
    log.error(USAGE);
    return opts.mode === "help" ? 0 : 2;
  }
  const outPath = resolve(cwd, opts.out);
  const { files, json, problems } = await project(opts.src, cwd, dirname(outPath));
  for (const p of problems) log.error(`${p.file}:${p.line}: ${p.message}`);
  if (files === 0) {
    log.error(`stapel-events: checked 0 files under ${opts.src}`);
    return 2;
  }
  if (problems.length > 0) {
    log.error(`stapel-events: ${problems.length} problem(s) in ${files} file(s)`);
    return 1;
  }
  const text = `${JSON.stringify(json, null, 2)}\n`;
  if (opts.mode === "check") {
    let committed = null;
    try {
      committed = await readFile(outPath, "utf8");
    } catch {
      // missing file is drift
    }
    if (committed !== text) {
      log.error(`stapel-events: ${opts.out} is not the projection of ${opts.src}; run stapel-events gen`);
      return 1;
    }
    log.error(`stapel-events: ${json.events.length} declaration(s), checked ${files} file(s), ${opts.out} is current`);
    return 0;
  }
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, text);
  log.error(`stapel-events: ${json.events.length} declaration(s) from ${files} file(s) -> ${opts.out}`);
  return 0;
}
