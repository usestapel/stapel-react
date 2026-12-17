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
import { addedLines, growth, nameStatus, pairMoves, parse } from "../lib/ratchet.js";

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

const screen = (body) => `export const S = ({ save, drop }) => (\n  <section>\n${body}\n  </section>\n);\n`;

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
    expect((await p.runEnv({ STAPEL_LINT_NO_GROWTH_VS: "HEAD", STAPEL_LINT_ALLOW_GROWTH: "env reason" })).out).toContain("env reason");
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

  it("a swap on the same element (count holds) is new when its line was added", async () => {
    const p = await adopted();
    p.write("src/s.jsx", screen(`    <button onClick={() => drop()} />`));
    p.git("add", "src/s.jsx");
    const staged = await p.run("--staged");
    expect(staged.code).toBe(1);
    expect(staged.out).toContain("(on a line this change added)");
    expect((await p.run("src/s.jsx")).code).toBe(1);
    // Inversion: a full run has no diff to read, and the count holds.
    expect((await p.run()).code).toBe(0);
    // A moved (re-indented) line is not added.
    p.git("reset", "-q");
    p.git("checkout", "--", ".");
    p.write("src/s.jsx", `\n\n${screen(`        <button onClick={() => save()} />`)}`);
    p.git("add", "src/s.jsx");
    expect((await p.run("--staged")).code).toBe(0);
  });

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
  it("addedLines: added lines net of moved ones; header lines are not content", () => {
    const diff = [
      "diff --git a/src/a.js b/src/a.js",
      "--- a/src/a.js",
      "+++ b/src/a.js",
      "@@ -3 +3 @@",
      "-  old();",
      "+  fresh();",
      "@@ -10,0 +11,2 @@",
      "+    moved();",
      "+++x",
      "@@ -20 +21,0 @@",
      "-moved();",
    ].join("\n");
    expect([...addedLines(diff).get("src/a.js")].sort((a, b) => a - b)).toEqual([3, 12]);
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
