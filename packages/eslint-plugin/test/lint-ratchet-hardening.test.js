// stapel-lint-ratchet hardening, end to end: finer subjects (a swap is new),
// the format-1 migration, the no-growth gate, staged / file-list runs that
// escalate to a full run, moved files, warn-level findings, inert rules, and
// unused disable directives. Each behaviour has its inversion beside it.
import { afterEach, describe, expect, it } from "vitest";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SUBJECT_RENAMES, growth, nameStatus, pairMoves, pairRenames, parse, parseHunks, unpairedAdded } from "../lib/ratchet.js";

const BIN = fileURLToPath(new URL("../bin/stapel-lint-ratchet.js", import.meta.url));
const PLUGIN = fileURLToPath(new URL("../index.js", import.meta.url));

const RULES = {
  "stapel/interaction-through-seam": "error",
  "stapel/no-literal-testid": "error",
  "stapel/no-hardcoded-text": ["error", { nonAscii: true, textPositions: "extended" }],
  "stapel/no-raw-colors": ["error", { anywhere: true }],
  "stapel/no-cyrillic-source": ["error", { scripts: "english" }],
};

const dirs = [];
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop(), { recursive: true, force: true });
});

/** A throwaway project: eslint.config.mjs over .jsx with `rules`, optional extra config text. */
function project(rules = RULES, extra = "") {
  const dir = mkdtempSync(join(tmpdir(), "stapel-ratchet-h-"));
  dirs.push(dir);
  mkdirSync(join(dir, "src"));
  writeFileSync(
    join(dir, "eslint.config.mjs"),
    `import stapel from ${JSON.stringify(PLUGIN)};
export default [
  { files: ["**/*.jsx"], languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } }, plugins: { stapel }, rules: ${JSON.stringify(rules)} },
  ${extra}
];
`
  );
  const p = {
    dir,
    write: (path, text) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    },
    read: (path) => readFileSync(join(dir, path), "utf8"),
    baseline: () => JSON.parse(readFileSync(join(dir, "lint-baseline.json"), "utf8")),
    run: (...args) => runIn(dir, {}, ...args),
    runEnv: (env, ...args) => runIn(dir, env, ...args),
    git: (...args) =>
      execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
        cwd: dir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
  };
  return p;
}

function gitProject(rules, extra) {
  const p = project(rules, extra);
  p.git("init", "-q", "-b", "main");
  return p;
}

// Async on purpose (see lint-ratchet.test.js): a synchronous child blocks the worker.
function runIn(cwd, env, ...args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [BIN, ...args], { cwd, env: { ...process.env, ...env }, encoding: "utf8" }, (error, stdout, stderr) => {
      resolve(error ? { code: typeof error.code === "number" ? error.code : 1, out: `${stdout}${stderr}` } : { code: 0, out: `${stdout}${stderr}` });
    });
  });
}

const screen = (body) => `export const S = () => (\n  <section>\n${body}\n  </section>\n);\n`;

describe("subjects are fine enough that a swap is a new finding", () => {
  it("interaction-through-seam: the element and the handler prop are the subject", async () => {
    const p = project();
    p.write("src/s.jsx", screen(`    <div onClick={() => save()} />`));
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    expect(p.baseline().findings.map((e) => e.subject)).toEqual(["rawHandler:div|onClick"]);
    // One raw handler removed, another written on another element: same count, new key.
    p.write("src/s.jsx", screen(`    <button onClick={() => drop()} />`));
    const r = await p.run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("1 new finding(s)");
    expect(r.out).toContain('"rawHandler:div|onClick" ×1');
    // Inversion: the same element and prop with another handler body is the same key.
    p.write("src/s.jsx", screen(`    <div onClick={() => drop()} />`));
    expect((await p.run()).code).toBe(0);
  });

  it("no-literal-testid: the id is the subject", async () => {
    const p = project();
    p.write("src/s.jsx", screen(`    <div data-testid="save" />`));
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    expect(p.baseline().findings[0].subject).toBe("literal:data-testid|save");
    p.write("src/s.jsx", screen(`    <div data-testid="drop" />`));
    expect((await p.run()).code).toBe(1);
    p.write("src/s.jsx", screen(`    <div data-testid="save" />`));
    expect((await p.run()).code).toBe(0);
  });

  it("no-hardcoded-text: the normalised text, hashed when long; no-raw-colors: the colour", async () => {
    const p = project();
    const long = "This is a long sentence that runs well past the subject limit, ending in";
    p.write("src/s.jsx", screen(`    <p>${long} one</p>\n    <p style={{ color: "#123456" }}>Short   text here</p>`));
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    const subjects = p.baseline().findings.map((e) => e.subject);
    expect(subjects).toContain("hardcoded:Short text here");
    expect(subjects).toContain("rawColor:#123456");
    expect(subjects.find((s) => s.startsWith("hardcoded:This"))).toMatch(/…#[0-9a-f]{8}$/);
    // Same 60-character head, different tail: a different key.
    p.write("src/s.jsx", screen(`    <p>${long} two</p>\n    <p style={{ color: "#123456" }}>Short text here</p>`));
    expect((await p.run()).code).toBe(1);
    p.write("src/s.jsx", screen(`    <p style={{ color: "#654321" }}>Short text here</p>\n    <p>${long} one</p>`));
    const colour = await p.run();
    expect(colour.code).toBe(1);
    expect(colour.out).toContain('"rawColor:#123456"');
  });

  it("no-cyrillic-source names the script: a Latin letter with a diacritic is not Cyrillic", async () => {
    const p = project();
    p.write("src/s.jsx", `// Ø marks the empty set\n// Привет\nexport const s = 1;\n`);
    const r = await p.run();
    expect(r.out).toContain("Non-English letter (Latin with diacritics) in a comment");
    expect(r.out).toContain("Non-English letter (Cyrillic) in a comment");
    expect(r.out).not.toMatch(/Cyrillic\) in a comment: "Ø"/);
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    expect(p.baseline().findings.map((e) => e.subject).sort()).toEqual(["nonEnglishComment:Ø", "nonEnglishComment:Привет"]);
  });
});

describe("a format-1 baseline", () => {
  const legacy = (findings) => JSON.stringify({ schema: 1, note: "", findings }, null, 2);

  it("is compared by (rule, file) totals, and --update migrates it without --accept-new", async () => {
    const p = project();
    p.write("src/s.jsx", screen(`    <div onClick={() => save()} />\n    <div data-testid="save" />`));
    p.write(
      "lint-baseline.json",
      legacy([
        { rule: "stapel/interaction-through-seam", file: "src/s.jsx", subject: "rawHandler:onClick", count: 1 },
        { rule: "stapel/no-literal-testid", file: "src/s.jsx", subject: "literal:data-testid", count: 1 },
      ])
    );
    const check = await p.run();
    expect(check.code).toBe(0);
    expect(check.out).toContain("is format 1");
    const migrate = await p.run("--update");
    expect(migrate.code).toBe(0);
    expect(migrate.out).toContain("migrated lint-baseline.json from format 1 to 2");
    const b = p.baseline();
    expect(b.schema).toBe(2);
    expect(b.findings.map((e) => e.subject).sort()).toEqual(["literal:data-testid|save", "rawHandler:div|onClick"]);
    expect((await p.run()).code).toBe(0);
  });

  it("a migration from a subdirectory still rewrites every entry", async () => {
    const p = project();
    p.write("src/s.jsx", screen(`    <div data-testid="save" />`));
    p.write("lib/t.jsx", screen(`    <div data-testid="t" />`));
    p.write(
      "lint-baseline.json",
      legacy([
        { rule: "stapel/no-literal-testid", file: "src/s.jsx", subject: "literal:data-testid", count: 1 },
        { rule: "stapel/no-literal-testid", file: "lib/t.jsx", subject: "literal:data-testid", count: 1 },
      ])
    );
    const r = await runIn(join(p.dir, "src"), {}, "--update");
    expect(r.code).toBe(0);
    expect(r.out).toContain("full run");
    expect(p.baseline().findings.map((e) => e.subject).sort()).toEqual(["literal:data-testid|save", "literal:data-testid|t"]);
  });

  it("a migration that would grow a (rule, file) total needs --accept-new", async () => {
    const p = project();
    p.write("src/s.jsx", screen(`    <div onClick={() => save()} />\n    <a onClick={() => drop()} />`));
    p.write("lint-baseline.json", legacy([{ rule: "stapel/interaction-through-seam", file: "src/s.jsx", subject: "rawHandler:onClick", count: 1 }]));
    const before = p.read("lint-baseline.json");
    expect((await p.run()).code).toBe(1);
    const refused = await p.run("--update");
    expect(refused.code).toBe(1);
    expect(refused.out).toContain("migrating lint-baseline.json from format 1");
    expect(p.read("lint-baseline.json")).toBe(before);
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    expect(p.baseline().schema).toBe(2);
  });
});

describe("--no-growth-vs <ref>", () => {
  async function adopted() {
    const p = gitProject();
    p.write("src/s.jsx", screen(`    <div data-testid="save" />`));
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "adopt");
    return p;
  }

  it("a ref without the baseline is the first adoption and passes", async () => {
    const p = gitProject();
    p.write("src/s.jsx", screen(`    <div data-testid="save" />`));
    p.write("README.md", "x\n");
    p.git("add", "README.md");
    p.git("commit", "-q", "-m", "init");
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    const r = await p.run("--no-growth-vs", "HEAD");
    expect(r.code).toBe(0);
    expect(r.out).toContain("first adoption");
  });

  it("fails when --update --accept-new grew the baseline, also a key at the same total", async () => {
    const p = await adopted();
    expect((await p.run("--no-growth-vs", "HEAD")).code).toBe(0);
    // A swap accepted by hand: total and rule count hold, the key is new.
    p.write("src/s.jsx", screen(`    <div data-testid="drop" />`));
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    const swapped = await p.run("--no-growth-vs", "HEAD");
    expect(swapped.code).toBe(1);
    expect(swapped.out).toContain('+ src/s.jsx stapel/no-literal-testid "literal:data-testid|drop" ×1');
    // Inversion: without the gate the run is green.
    expect((await p.run()).code).toBe(0);
    // Growth of the total and the rule.
    p.write("src/s.jsx", screen(`    <div data-testid="drop" />\n    <div data-testid="more" />`));
    expect((await p.run("--update", "--accept-new", "--no-growth-vs", "HEAD")).code).toBe(1);
    const viaEnv = await p.runEnv({ STAPEL_LINT_NO_GROWTH_VS: "HEAD" });
    expect(viaEnv.code).toBe(1);
    expect(viaEnv.out).toContain("GROWS vs HEAD: 2 findings (was 1)");
    expect(viaEnv.out).toContain("stapel/no-literal-testid: 2 (was 1)");
  });

  it("a hand edit that grows the file is caught too", async () => {
    const p = await adopted();
    const b = p.baseline();
    b.findings[0].count = 3;
    p.write("lint-baseline.json", JSON.stringify(b, null, 2));
    const r = await p.run("--no-growth-vs", "HEAD");
    expect(r.code).toBe(1);
    expect(r.out).toContain("GROWS");
  });

  it("--allow-growth passes with its reason printed; an empty reason is a usage error", async () => {
    const p = await adopted();
    p.write("src/s.jsx", screen(`    <div data-testid="save" />\n    <div data-testid="more" />`));
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    expect((await p.run("--no-growth-vs", "HEAD", "--allow-growth", "  ")).code).toBe(2);
    expect((await p.run("--allow-growth", "why")).code).toBe(2);
    const ok = await p.run("--no-growth-vs", "HEAD", "--allow-growth", "vendor table lands, ticket 12");
    expect(ok.code).toBe(0);
    expect(ok.out).toContain("growth ALLOWED (--allow-growth): vendor table lands, ticket 12");
    // An override is a flag in the command, never an environment variable.
    const viaEnv = await p.runEnv({ STAPEL_LINT_NO_GROWTH_VS: "HEAD", STAPEL_LINT_ALLOW_GROWTH: "env reason" });
    expect(viaEnv.code).toBe(1);
    expect(viaEnv.out).not.toContain("ALLOWED");
  });

  it("an unknown ref is exit 2; a renamed file is not growth", async () => {
    const p = await adopted();
    expect((await p.run("--no-growth-vs", "no-such-ref")).code).toBe(2);
    p.git("mv", "src/s.jsx", "src/screen.jsx");
    const moved = await p.run("--update");
    expect(moved.code).toBe(0);
    expect(moved.out).toContain("moved src/s.jsx → src/screen.jsx");
    expect((await p.run("--no-growth-vs", "HEAD")).code).toBe(0);
  });
});

describe("moved files in --update", () => {
  it("git rename detection pairs the entries; without --update the run fails and says they look moved", async () => {
    const p = gitProject();
    p.write("src/s.jsx", screen(`    <div data-testid="save" />\n    <div data-testid="save" />\n    <p>Hello there friend</p>`));
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "adopt");
    p.git("mv", "src/s.jsx", "src/screen.jsx");
    const check = await p.run();
    expect(check.code).toBe(1);
    expect(check.out).toContain("look moved");
    const r = await p.run("--update");
    expect(r.code).toBe(0);
    expect(r.out).toContain('~ moved src/s.jsx → src/screen.jsx stapel/no-literal-testid "literal:data-testid|save" ×2');
    expect(p.baseline().findings.every((e) => e.file === "src/screen.jsx")).toBe(true);
  });

  it("without git, an entry with the same rule, subject and count under another path is a move", async () => {
    const p = project();
    p.write("src/s.jsx", screen(`    <div data-testid="save" />`));
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    mkdirSync(join(p.dir, "src/screens"));
    renameSync(join(p.dir, "src/s.jsx"), join(p.dir, "src/screens/s.jsx"));
    const r = await p.run("--update");
    expect(r.code).toBe(0);
    expect(r.out).toContain("moved src/s.jsx → src/screens/s.jsx");
    // Inversion: a different count is not a move.
    p.write("src/screens/s.jsx", screen(`    <div data-testid="save" />\n    <div data-testid="save" />`));
    renameSync(join(p.dir, "src/screens/s.jsx"), join(p.dir, "src/t.jsx"));
    expect((await p.run("--update")).code).toBe(1);
  });
});

describe("--staged and file lists", () => {
  async function adopted() {
    const p = gitProject();
    p.write("src/s.jsx", screen(`    <button onClick={() => save()} />`));
    p.write("src/t.jsx", screen(`    <div data-testid="t" />`));
    p.write("README.md", "readme\n");
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "adopt");
    return p;
  }

  it("nothing lintable staged is a pass; the baseline staged is a full run", async () => {
    const p = await adopted();
    p.write("README.md", "changed\n");
    p.git("add", "README.md");
    const none = await p.run("--staged");
    expect(none.code).toBe(0);
    expect(none.out).toContain("no lintable file is staged");
    // The same for a hook that passes its file list.
    expect((await p.run("README.md")).out).toContain("nothing to check");
    // A staged baseline edit (here: an entry dropped by hand) must be checked against every file.
    const b = p.baseline();
    b.findings = b.findings.filter((e) => e.file !== "src/t.jsx");
    p.write("lint-baseline.json", JSON.stringify(b, null, 2));
    p.git("add", "lint-baseline.json");
    const full = await p.run("--staged");
    expect(full.code).toBe(1);
    expect(full.out).toContain("full run (lint-baseline.json is staged)");
    expect(full.out).toContain("1 new finding(s)");
    const listed = await p.run("lint-baseline.json");
    expect(listed.code).toBe(1);
    expect(listed.out).toContain("full run");
  });

  it("a deleted lintable file is a full run, and its stale entries name the exact --update", async () => {
    const p = await adopted();
    p.git("rm", "-q", "src/t.jsx");
    const r = await p.run("--staged");
    expect(r.code).toBe(1);
    expect(r.out).toContain("full run (src/t.jsx is deleted)");
    expect(r.out).toContain("shrink the baseline with `npx stapel-lint-ratchet --update`");
    expect(r.out).toContain('src/t.jsx stapel/no-literal-testid "literal:data-testid|t" ×1 (file deleted)');
    // A file list that only names other files still sees the deletion.
    const listed = await p.run("src/s.jsx");
    expect(listed.code).toBe(1);
    expect(listed.out).toContain("src/t.jsx, held in lint-baseline.json, no longer exists");
    expect((await p.run("--update")).code).toBe(0);
    // The hook reads the staged baseline: the shrink counts once it is staged.
    expect((await p.run("--staged")).code).toBe(1);
    p.git("add", "lint-baseline.json");
    expect((await p.run("--staged")).code).toBe(0);
  });

  it("from a subdirectory the command names the baseline's directory", async () => {
    const p = await adopted();
    rmSync(join(p.dir, "src/t.jsx"));
    const r = await runIn(join(p.dir, "src"), {});
    expect(r.code).toBe(1);
    expect(r.out).toContain("`npx stapel-lint-ratchet --update ..`");
  });
});

describe("swaps: per-hunk pairing against the file's previous version", () => {
  // Two components, each holding findings; the baseline is committed.
  const BASE = [
    "export const A = ({ save }) => (",
    "  <section>",
    '    <button onClick={() => save()} data-testid="a-save" />',
    "  </section>",
    ");",
    "",
    "export const B = ({ drop }) => (",
    "  <section>",
    '    <div onClick={() => drop()} data-testid="b-drop" />',
    "  </section>",
    ");",
    "",
  ].join("\n");

  async function committed(text = BASE) {
    const p = gitProject();
    p.write("src/s.jsx", text);
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "adopt");
    return p;
  }
  const stage = (p, text) => {
    p.write("src/s.jsx", text);
    p.git("add", "src/s.jsx");
  };

  it("a className added beside a held data-testid is a touch, not a new finding", async () => {
    const p = await committed();
    stage(p, BASE.replace('data-testid="a-save" />', 'data-testid="a-save" className="primary" />'));
    const r = await p.run("--staged");
    expect(r.out).toContain("stapel/no-literal-testid: held 2 (was 2)");
    expect(r.code).toBe(0);
    expect((await p.run("src/s.jsx")).code).toBe(0);
  });

  it("a multi-line re-wrap of the JSX (a formatter) keeps every finding", async () => {
    const p = await committed();
    stage(
      p,
      BASE.replace('    <button onClick={() => save()} data-testid="a-save" />', '    <button\n      onClick={() => save()}\n      data-testid="a-save"\n    />').replace(
        '    <div onClick={() => drop()} data-testid="b-drop" />',
        '    <div\n      onClick={() => drop()}\n      data-testid="b-drop"\n    />'
      )
    );
    expect((await p.run("--staged")).code).toBe(0);
  });

  it("a variable renamed on a line holding findings keeps them", async () => {
    const p = await committed();
    stage(p, BASE.replaceAll("save", "persist").replace('"a-persist"', '"a-save"'));
    expect((await p.run("--staged")).code).toBe(0);
  });

  it("fixing one finding on a line keeps the others held; the fix only shrinks the baseline", async () => {
    const p = await committed();
    stage(p, BASE.replace(' data-testid="a-save"', ""));
    const r = await p.run("--staged");
    expect(r.code).toBe(1);
    expect(r.out).not.toContain("new finding");
    expect(r.out).toContain('"literal:data-testid|a-save" ×1');
    expect((await p.run("--update")).code).toBe(0);
    p.git("add", "lint-baseline.json");
    expect((await p.run("--staged")).code).toBe(0);
  });

  it("a pure reorder of components is not a swap", async () => {
    const p = await committed();
    const [a, b] = BASE.split("\n\n");
    stage(p, `${b}\n\n${a}\n`);
    expect((await p.run("--staged")).code).toBe(0);
  });

  it("a swap fails: a held element removed in one place, a new one of the same key written in another", async () => {
    const p = await committed();
    stage(
      p,
      BASE.replace('    <button onClick={() => save()} data-testid="a-save" />\n', "    <span />\n").replace(
        "    <div onClick={() => drop()}",
        '    <button onClick={() => drop()} data-testid="a-save" />\n    <div onClick={() => drop()}'
      )
    );
    const r = await p.run("--staged");
    expect(r.code).toBe(1);
    expect(r.out).toContain("2 new finding(s)");
    expect(r.out).toContain("written by this change");
    // Inversion: a full run has no diff, and every count holds.
    expect((await p.run()).code).toBe(0);
    // --allow-swap lets it through, visibly; an empty reason is a usage error.
    expect((await p.run("--staged", "--allow-swap", " ")).code).toBe(2);
    const allowed = await p.run("--staged", "--allow-swap", "moved into B, ticket 7");
    expect(allowed.code).toBe(0);
    expect(allowed.out).toContain("ALLOWED (--allow-swap): moved into B, ticket 7");
  });

  it("a swap whose line text equals a removed line elsewhere still fails when the keys do not pair", async () => {
    const multi = BASE.replace("    <button onClick={() => save()}", "    <div\n      onClick={() => save()}\n    />\n    <button");
    const p = await committed(multi);
    // The multi-line <div onClick> leaves A; a <button> with the same onClick line text arrives in B.
    stage(
      p,
      multi.replace("    <div\n      onClick={() => save()}\n    />\n", "").replace("    <div onClick={() => drop()}", "    <button\n      onClick={() => save()}\n    />\n    <div onClick={() => drop()}")
    );
    const r = await p.run("--staged");
    expect(r.code).toBe(1);
    expect(r.out).toContain("written by this change");
  });

  // A multi-line element whose onClick line is the same text everywhere.
  const MULTI = [
    "export const A = ({ send, index }) => (",
    "  <section>",
    "    <IconButton",
    '      icon="send"',
    "      onClick={() => void send(index)}",
    "    />",
    "  </section>",
    ");",
    "",
    "export const B = ({ send, index }) => (",
    "  <section>",
    "    <span />",
    "  </section>",
    ");",
    "",
  ].join("\n");

  it("a new element reusing a fixed one's attribute line is a swap, not a move", async () => {
    const p = await committed(MULTI);
    // The onClick line leaves A's IconButton; a NEW IconButton with the same onClick line arrives in B.
    stage(
      p,
      MULTI.replace("      onClick={() => void send(index)}\n", "").replace(
        "    <span />",
        '    <IconButton\n      icon="reply"\n      onClick={() => void send(index)}\n    />'
      )
    );
    const r = await p.run("--staged");
    expect(r.code).toBe(1);
    expect(r.out).toContain("written by this change");
    // Inversion: the full run sees the count hold.
    expect((await p.run()).code).toBe(0);
  });

  it("a real move of a multi-line element, re-indented, is not a swap", async () => {
    const p = await committed(MULTI);
    stage(
      p,
      MULTI.replace('    <IconButton\n      icon="send"\n      onClick={() => void send(index)}\n    />\n', "    <hr />\n").replace(
        "    <span />",
        '    <div>\n      <IconButton\n        icon="send"\n        onClick={() => void send(index)}\n      />\n    </div>'
      )
    );
    expect((await p.run("--staged")).code).toBe(0);
  });

  it("--allow-swap never covers a finding beyond the count", async () => {
    const p = await committed();
    stage(p, `${BASE}export const C = () => <p data-testid="c" />;\n`);
    const r = await p.run("--staged", "--allow-swap", "reason");
    expect(r.code).toBe(1);
    expect(r.out).toContain("1 new finding(s)");
  });

  it("a new finding accepted into the staged baseline is not a swap", async () => {
    const p = await committed();
    stage(p, `${BASE}export const C = () => <p data-testid="c" />;\n`);
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    p.git("add", "lint-baseline.json");
    expect((await p.run("--staged")).code).toBe(0);
    // …and the growth stays visible to the no-growth gate.
    expect((await p.run("--staged", "--no-growth-vs", "HEAD")).code).toBe(1);
  });

  it("--since <ref> gives CI the same swap gate on a full run", async () => {
    const p = await committed();
    p.git("checkout", "-q", "-b", "feature");
    stage(
      p,
      BASE.replace('    <button onClick={() => save()} data-testid="a-save" />\n', "    <span />\n").replace(
        "    <div onClick={() => drop()}",
        '    <button onClick={() => drop()} data-testid="a-save" />\n    <div onClick={() => drop()}'
      )
    );
    p.git("commit", "-q", "-m", "swap");
    const base = p.git("merge-base", "main", "HEAD").trim();
    const r = await p.run("--since", base, "--no-growth-vs", base);
    expect(r.code).toBe(1);
    expect(r.out).toContain("written by this change");
    expect((await p.run()).code).toBe(0);
    expect((await p.run("--since", "no-such-ref")).code).toBe(2);
    expect((await p.run("--since", base, "src")).code).toBe(2);
  });
});

describe("--staged reads the index, not the working tree", () => {
  async function committed() {
    const p = gitProject();
    p.write("src/s.jsx", screen(`    <div data-testid="save" />`));
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "adopt");
    return p;
  }

  it("a violation staged but reverted in the working tree fails", async () => {
    const p = await committed();
    p.write("src/s.jsx", screen(`    <div data-testid="save" />\n    <div data-testid="more" />`));
    p.git("add", "src/s.jsx");
    p.write("src/s.jsx", screen(`    <div data-testid="save" />`));
    const r = await p.run("--staged");
    expect(r.code).toBe(1);
    expect(r.out).toContain("checked 1 files (staged content)");
    expect(r.out).toContain("1 new finding(s)");
    // Inversion: the working tree (a path list) is clean.
    expect((await p.run("src/s.jsx")).code).toBe(0);
  });

  it("a clean staged change passes while the working tree holds an unstaged violation", async () => {
    const p = await committed();
    p.write("src/s.jsx", screen(`    <div data-testid="save" />\n    <span />`));
    p.git("add", "src/s.jsx");
    p.write("src/s.jsx", screen(`    <div data-testid="save" />\n    <span />\n    <div data-testid="more" />`));
    expect((await p.run("--staged")).code).toBe(0);
    expect((await p.run("src/s.jsx")).code).toBe(1);
  });

  it("the baseline is the staged one: an unstaged --update does not let a stale baseline through", async () => {
    const p = await committed();
    p.write("src/s.jsx", screen(`    <span />`));
    p.git("add", "src/s.jsx");
    expect((await p.run("--update")).code).toBe(0);
    const r = await p.run("--staged");
    expect(r.code).toBe(1);
    expect(r.out).toContain("no longer occur");
    p.git("add", "lint-baseline.json");
    expect((await p.run("--staged")).code).toBe(0);
  });

  it("--update with --staged or --since is a usage error", async () => {
    const p = await committed();
    expect((await p.run("--update", "--staged")).code).toBe(2);
    expect((await p.run("--update", "--since", "HEAD")).code).toBe(2);
  });

  it("--update marks the entries of a deleted file", async () => {
    const p = await committed();
    rmSync(join(p.dir, "src/s.jsx"));
    p.write("src/t.jsx", "export const t = 1;\n");
    const r = await p.run("--update");
    expect(r.code).toBe(0);
    expect(r.out).toContain('- src/s.jsx stapel/no-literal-testid "literal:data-testid|save" ×1 (file deleted)');
  });
});

describe("warnings, inert rules and disable directives", () => {
  it("a stapel/* rule lowered to warn still counts, and the summary says so", async () => {
    const p = project({ "stapel/no-literal-testid": "warn" });
    p.write("src/s.jsx", screen(`    <div data-testid="save" />`));
    const r = await p.run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("1 warn-level stapel/* finding(s) counted as findings");
    expect(r.out).toContain("1 new finding(s)");
  });

  it("a data-driven rule with no data says it is inert", async () => {
    const p = project({ "stapel/known-event": "error", "stapel/no-literal-testid": "error" });
    p.write("src/s.jsx", `track("x.y");\nexport const s = 1;\n`);
    const r = await p.run();
    expect(r.code).toBe(0);
    expect(r.out).toContain("stapel/known-event is inert in this run: no events catalog");
    // Inversion: with a catalog it is armed, and the unknown name is a finding.
    const q = project({ "stapel/known-event": "error" }, `{ files: ["**/*.jsx"], settings: { stapel: { eventNames: ["a.b"] } } },`);
    q.write("src/s.jsx", `track("x.y");\nexport const s = 1;\n`);
    const armed = await q.run();
    expect(armed.out).not.toContain("inert");
    expect(armed.out).toContain("1 new finding(s)");
  });

  it("reportUnusedDisableDirectives: \"error\" makes an unused directive fail the ratchet", async () => {
    const p = project(RULES, `{ linterOptions: { reportUnusedDisableDirectives: "error" } },`);
    p.write("src/s.jsx", `// eslint-disable-next-line stapel/no-literal-testid -- stale\nexport const s = 1;\n`);
    const r = await p.run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("Unused eslint-disable directive");
  });
});

describe("ratchet lib", () => {
  it("parseHunks: old and new line numbers per hunk; header lines are not content", () => {
    const diff = [
      "diff --git a/src/a.js b/src/b.js",
      "similarity index 90%",
      "rename from src/a.js",
      "rename to src/b.js",
      "--- a/src/a.js",
      "+++ b/src/b.js",
      "@@ -3 +3 @@",
      "-  old();",
      "+  fresh();",
      "@@ -10,0 +11,2 @@",
      "+    added();",
      "+++x",
    ].join("\n");
    const f = parseHunks(diff).get("src/b.js");
    expect(f.from).toBe("src/a.js");
    expect(f.hunks).toEqual([
      { removed: [{ line: 3, text: "old();" }], added: [{ line: 3, text: "fresh();" }] },
      { removed: [], added: [{ line: 11, text: "added();" }, { line: 12, text: "++x" }] },
    ]);
  });

  it("unpairedAdded: pairs by key within a hunk, across hunks only on the same element text", () => {
    const k = (line, subject = "s") => ({ rule: "r", file: "f", subject, line });
    const diff = { hunks: [{ removed: [{ line: 2, text: "a" }], added: [{ line: 2, text: "b" }] }, { removed: [{ line: 9, text: "x" }], added: [] }, { removed: [], added: [{ line: 20, text: "x" }] }] };
    const at = (f, anchor) => ({ ...f, anchor });
    // Same key in the same hunk: a touch.
    expect(unpairedAdded([k(2)], [k(2)], diff).size).toBe(0);
    // Another key in the same hunk: written.
    expect(unpairedAdded([k(2, "t")], [k(2)], diff).size).toBe(1);
    // Across hunks: the same key AND the same whole element (it moved); an equal line is not enough.
    expect(unpairedAdded([at(k(20), "<B onClick={f}>")], [at(k(9), "<B onClick={f}>")], diff).size).toBe(0);
    expect(unpairedAdded([at(k(20), "<B icon=1 onClick={f}>")], [at(k(9), "<B onClick={f}>")], diff).size).toBe(1);
    expect(unpairedAdded([k(20)], [k(9)], diff).size).toBe(1);
    // A finding on a line the change did not add is never in question.
    expect(unpairedAdded([k(5)], [], diff).size).toBe(0);
  });

  it("nameStatus reads renames", () => {
    expect(nameStatus("M\0a.js\0R100\0b.js\0c.js\0D\0d.js\0")).toEqual([
      { status: "M", path: "a.js" },
      { status: "R", from: "b.js", path: "c.js" },
      { status: "D", path: "d.js" },
    ]);
  });

  it("pairMoves: a git rename matches any count; otherwise one candidate with the same count", () => {
    const e = (file, count, subject = "s") => ({ rule: "r", file, subject, count });
    expect(pairMoves([e("b", 3)], [e("a", 2)], new Map([["a", "b"]])).moves).toEqual([{ from: "a", to: "b", rule: "r", subject: "s", count: 2 }]);
    expect(pairMoves([e("b", 3)], [e("a", 2)]).moves).toEqual([]);
    expect(pairMoves([e("x/a", 2), e("y/b", 2)], [e("a", 2)]).moves).toEqual([{ from: "a", to: "x/a", rule: "r", subject: "s", count: 2 }]);
    expect(pairMoves([e("x/c", 2), e("y/b", 2)], [e("a", 2)]).moves).toEqual([]);
    expect(pairMoves([e("b", 2, "t")], [e("a", 2)]).moves).toEqual([]);
  });

  it("growth: total, rules and keys", () => {
    const m = (...entries) => parse(JSON.stringify({ schema: 2, findings: entries })).entries;
    const was = m({ rule: "r", file: "a", subject: "s", count: 1 });
    expect(growth(m({ rule: "r", file: "a", subject: "t", count: 1 }), was).keys).toHaveLength(1);
    expect(growth(m({ rule: "r", file: "b", subject: "s", count: 1 }), was).keys).toHaveLength(0);
    const g = growth(m({ rule: "r", file: "a", subject: "s", count: 2 }), was);
    expect(g.total).toEqual({ now: 2, was: 1 });
    expect(g.rules).toEqual([{ rule: "r", now: 2, was: 1 }]);
  });
});

describe("a rule's message-id rename is a restatement, not growth", () => {
  const RULE = "stapel/interaction-through-seam";
  const SEAM = { [RULE]: "error" };
  // A local handler that only forwards a non-counting parameter: forwardedRaw
  // since 0.22.0, rawHandler before (same element and prop).
  const forwarder = (name = "S") => `export const ${name} = ({ go }) => {\n  const save = () => go(1);\n  return <button onClick={save}>x</button>;\n};\n`;
  const oldBaseline = (findings) => JSON.stringify({ schema: 2, note: "x", findings }, null, 2) + "\n";
  const held = (file, subject, count = 1) => ({ rule: RULE, file, subject, count });

  async function adoptedBeforeRename() {
    const p = gitProject(SEAM);
    p.write("src/s.jsx", forwarder());
    p.write("lint-baseline.json", oldBaseline([held("src/s.jsx", "rawHandler:button|onClick")]));
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "adopt");
    return p;
  }

  it("the alias table is explicit and versioned", () => {
    expect(SUBJECT_RENAMES).toContainEqual({ since: "0.22.0", rule: RULE, from: "rawHandler", to: "forwardedRaw" });
  });

  it("a plain check holds the re-keyed finding and says to run --update once", async () => {
    const p = await adoptedBeforeRename();
    const r = await p.run();
    expect(r.code).toBe(0);
    expect(r.out).toContain("1 finding(s) held under a message id a rule renamed; run `npx stapel-lint-ratchet --update` once");
    expect(r.out).toContain('~ src/s.jsx stapel/interaction-through-seam "rawHandler:button|onClick" → "forwardedRaw:button|onClick" ×1 (renamed in stapel/interaction-through-seam 0.22.0)');
    expect(r.out).not.toContain("new finding");
    expect(r.out).not.toContain("no longer occur");
    expect((await p.run("--no-growth-vs", "HEAD")).code).toBe(0);
  });

  it("--update restates it without --accept-new, and the no-growth gate passes without --allow-growth", async () => {
    const p = await adoptedBeforeRename();
    const u = await p.run("--update", "--no-growth-vs", "HEAD");
    expect(u.code).toBe(0);
    expect(u.out).toContain('~ renamed src/s.jsx stapel/interaction-through-seam "rawHandler:button|onClick" → "forwardedRaw:button|onClick" ×1');
    expect(u.out).toContain("no-growth vs HEAD: 1 (was 1) (1 restated by a renamed message id)");
    expect(p.baseline().findings).toEqual([held("src/s.jsx", "forwardedRaw:button|onClick")]);
    const after = await p.run();
    expect(after.code).toBe(0);
    expect(after.out).not.toContain("renamed");
  });

  it("a REAL new forwardedRaw (no stale rawHandler twin) is still new", async () => {
    const p = await adoptedBeforeRename();
    p.write("src/t.jsx", forwarder("T"));
    const r = await p.run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("1 new finding(s)");
    expect(r.out).toContain("src/t.jsx:3");
    // The twin in s.jsx is still restated, not new.
    expect(r.out).toContain('"rawHandler:button|onClick" → "forwardedRaw:button|onClick" ×1');
    const u = await p.run("--update");
    expect(u.code).toBe(1);
    expect(u.out).toContain("--update would ADD 1 finding(s)");
    // A second one in the same file beyond the twin's count is new too.
    const q = await adoptedBeforeRename();
    q.write("src/s.jsx", forwarder() + forwarder("U"));
    const two = await q.run();
    expect(two.code).toBe(1);
    expect(two.out).toContain("1 new finding(s)");
  });

  it("an accepted real growth under the new id is still growth", async () => {
    const p = await adoptedBeforeRename();
    p.write("src/t.jsx", forwarder("T"));
    expect((await p.run("--update", "--accept-new")).code).toBe(0);
    const g = await p.run("--no-growth-vs", "HEAD");
    expect(g.code).toBe(1);
    expect(g.out).toContain('+ src/t.jsx stapel/interaction-through-seam "forwardedRaw:button|onClick" ×1');
    expect(g.out).not.toContain("src/s.jsx");
  });

  // A real raw handler on a kit Button, and the same line rewritten to a
  // forward of a non-counting parameter: a swap dressed as the rename.
  const kit = (button, extra = "") => `export const K = ({ go }) => {\n  const save = () => store(1);\n  return (\n    <section>\n${extra}      ${button}\n    </section>\n  );\n};\n`;
  const RAW = `<Button onClick={save}>a</Button>`;
  const FWD = `<Button onClick={go}>b</Button>`;

  it("the baseline records its writer and how many renames it knew; --update closes the window", async () => {
    const p = await adoptedBeforeRename();
    expect((await p.run("--update")).code).toBe(0);
    const b = p.baseline();
    expect(b.writtenBy).toMatch(/^@stapel\/eslint-plugin@\d+\.\d+\.\d+/);
    expect(b.renamesApplied).toBe(SUBJECT_RENAMES.length);
  });

  it("(a) a finding on a line the change added is never a rename: --since and the no-growth gate catch the swap", async () => {
    const p = gitProject(SEAM);
    p.write("src/k.jsx", kit(RAW));
    p.write("lint-baseline.json", oldBaseline([held("src/k.jsx", "rawHandler:Button|onClick")]));
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "adopt");
    const base = p.git("rev-parse", "HEAD").trim();
    p.write("src/k.jsx", kit(FWD));
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "swap");
    const since = await p.run("--since", base);
    expect(since.code).toBe(1);
    expect(since.out).toContain("1 new finding(s)");
    expect(since.out).not.toContain("renamed");
    // Laundered by a full --update (the window is still open there) …
    expect((await p.run("--update")).code).toBe(0);
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "launder");
    // … the CI run sees the added line: growth, not a restatement.
    const ci = await p.run("--since", base, "--no-growth-vs", base);
    expect(ci.code).toBe(1);
    expect(ci.out).toContain('+ src/k.jsx stapel/interaction-through-seam "forwardedRaw:Button|onClick" ×1');
    expect(ci.out).not.toContain("restated by a renamed message id");
    // A path-list --update sees the diff too: the swap needs --accept-new.
    const q = gitProject(SEAM);
    q.write("src/k.jsx", kit(RAW));
    q.write("lint-baseline.json", oldBaseline([held("src/k.jsx", "rawHandler:Button|onClick")]));
    q.git("add", "-A");
    q.git("commit", "-q", "-m", "adopt");
    q.write("src/k.jsx", kit(FWD));
    const upd = await q.run("--update", "src/k.jsx");
    expect(upd.code).toBe(1);
    expect(upd.out).toContain("--update would ADD 1 finding(s)");
  });

  it("(b) after one --update the rename no longer applies: a plain run catches the swap; an absent field is older", async () => {
    const p = gitProject(SEAM);
    // A legitimate re-key (button) next to a real raw handler (Button).
    p.write("src/s.jsx", forwarder());
    p.write("src/k.jsx", kit(RAW));
    const before = [held("src/s.jsx", "rawHandler:button|onClick"), held("src/k.jsx", "rawHandler:Button|onClick")];
    p.write("lint-baseline.json", oldBaseline(before));
    const legit = await p.run();
    expect(legit.code).toBe(0);
    expect(legit.out).toContain("held under a message id a rule renamed");
    expect((await p.run("--update")).code).toBe(0);
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "upgrade");
    // The swap, on a line no diff is asked about (a full run).
    p.write("src/k.jsx", kit(FWD));
    const plain = await p.run();
    expect(plain.code).toBe(1);
    expect(plain.out).toContain("1 new finding(s)");
    expect(plain.out).toContain('rawHandler:Button|onClick" ×1');
    expect(plain.out).not.toContain("renamed");
    // Inversion: the same baseline without the field is "older" and restates it.
    const b = p.baseline();
    delete b.renamesApplied;
    delete b.writtenBy;
    p.write("lint-baseline.json", JSON.stringify(b, null, 2) + "\n");
    const older = await p.run();
    expect(older.code).toBe(0);
    expect(older.out).toContain('"rawHandler:Button|onClick" → "forwardedRaw:Button|onClick" ×1');
  });

  it("pairRenames pairs only the same rule, file, bucket and value, as many as both hold", () => {
    const e = (file, subject, count, extra = {}) => ({ rule: RULE, file, subject, count, ...extra });
    const r = pairRenames(
      [e("a.jsx", "forwardedRaw:button|onClick", 2), e("b.jsx", "forwardedRaw:div|onClick", 1), e("c.jsx", "forwardedRaw:a|onClick", 1, { suppressed: true })],
      [e("a.jsx", "rawHandler:button|onClick", 1), e("b.jsx", "rawHandler:span|onClick", 1), e("c.jsx", "rawHandler:a|onClick", 1), { ...e("d.jsx", "rawHandler:x|onClick", 1), rule: "stapel/other" }]
    );
    expect(r.renames).toEqual([{ rule: RULE, file: "a.jsx", from: "rawHandler:button|onClick", to: "forwardedRaw:button|onClick", count: 1, since: "0.22.0" }]);
    expect(r.grown.map((x) => `${x.file} ${x.subject} ${x.count}`)).toEqual(["a.jsx forwardedRaw:button|onClick 1", "b.jsx forwardedRaw:div|onClick 1", "c.jsx forwardedRaw:a|onClick 1"]);
    expect(r.shrunk).toHaveLength(3);
    // growth() nets renames out of the keys that grew.
    const m = (list) => new Map(list.map((x) => [`${x.file}${x.subject}`, x]));
    const g = growth(m([e("a.jsx", "forwardedRaw:button|onClick", 1)]), m([e("a.jsx", "rawHandler:button|onClick", 1)]));
    expect(g.keys).toEqual([]);
    expect(g.renames).toHaveLength(1);
    // A grown count written on an added line never pairs.
    const locked = growth(m([e("a.jsx", "forwardedRaw:button|onClick", 1)]), m([e("a.jsx", "rawHandler:button|onClick", 1)]), new Map(), {
      ineligible: new Map([[`${RULE}\ta.jsx\tforwardedRaw:button|onClick\t`, 1]]),
    });
    expect(locked.keys).toHaveLength(1);
    expect(locked.renames).toEqual([]);
    // Inversion: without the alias table the same pair is growth.
    expect(pairRenames([e("a.jsx", "forwardedRaw:button|onClick", 1)], [e("a.jsx", "rawHandler:button|onClick", 1)], []).renames).toEqual([]);
  });
});

describe("run notices are printed once, never failing", () => {
  it("known-event counts the call sites it could not resolve", async () => {
    const p = project({ "stapel/known-event": "error" }, `{ files: ["**/*.jsx"], settings: { stapel: { eventNames: ["a.b"] } } },`);
    p.write("src/s.jsx", `import { opened } from "@/events";\nimport { shown } from "pkg-events";\ntrack(opened);\ntrack(shown);\nexport const s = 1;\n`);
    p.write("src/t.jsx", `import { closed } from "@/events";\ntrack(closed);\ntrack("a.b");\nexport const t = 1;\n`);
    const r = await p.run();
    expect(r.code).toBe(0);
    expect(r.out.match(/could not be resolved/g)).toHaveLength(1);
    expect(r.out).toContain("stapel-lint-ratchet: stapel/known-event: 3 event/mark call site(s) could not be resolved to a declaration");
  });
});
