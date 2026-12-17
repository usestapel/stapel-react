// stapel-lint-ratchet, end to end: a throwaway project with its own
// eslint.config.mjs, the real bin, and each behaviour inverted.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compare, inScope, parse, render } from "../lib/ratchet.js";
import { subjectOf } from "../lib/subjects.js";

const BIN = fileURLToPath(new URL("../bin/stapel-lint-ratchet.js", import.meta.url));
const PLUGIN = fileURLToPath(new URL("../index.js", import.meta.url));
const SUBJECTS = fileURLToPath(new URL("../lib/subjects.js", import.meta.url));

let dir;

// Async on purpose: a synchronous child process blocks the vitest worker, and
// a CI runner under load then misses the worker's RPC deadline
// ("Timeout calling onTaskUpdate") although every test passed.
function runIn(cwd, env, ...args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [BIN, ...args], { cwd, env: { ...process.env, ...env }, encoding: "utf8" }, (error, stdout, stderr) => {
      resolve(error ? { code: typeof error.code === "number" ? error.code : 1, out: `${stdout}${stderr}` } : { code: 0, out: stdout });
    });
  });
}

const run = (...args) => runIn(dir, {}, ...args);

const write = (path, text) => writeFileSync(join(dir, path), text);

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "stapel-ratchet-"));
  mkdirSync(join(dir, "src"));
  write(
    "eslint.config.mjs",
    `import stapel from ${JSON.stringify(PLUGIN)};
export default [
  { files: ["**/*.js"], plugins: { stapel }, rules: { "stapel/no-raw-colors": ["error", { anywhere: true }], "no-debugger": "error" } },
];
`
  );
  write("src/a.js", `const a = "#111111";\nconst b = "#222222";\n`);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("stapel-lint-ratchet", () => {
  it("fails with no baseline, then holds what --update wrote", async () => {
    const first = await run();
    expect(first.code).toBe(1);
    expect(first.out).toContain("2 new finding(s)");
    expect(first.out).toContain("checked 2 files");
    // --update never grows the baseline on its own…
    const grow = await run("--update");
    expect(grow.code).toBe(1);
    expect(grow.out).toContain("would ADD 2 finding(s)");
    expect(existsSync(join(dir, "lint-baseline.json"))).toBe(false);
    // …--accept-new does, and prints every added key.
    const accept = await run("--update", "--accept-new");
    expect(accept.code).toBe(0);
    expect(accept.out).toContain('+ src/a.js stapel/no-raw-colors "rawColor:#111111" ×1');
    expect(accept.out).toContain('+ src/a.js stapel/no-raw-colors "rawColor:#222222" ×1');
    const ok = await run();
    expect(ok.code).toBe(0);
    expect(ok.out).toContain("stapel/no-raw-colors: held 2 (was 2)");
  });

  it("--update with a new finding refuses and leaves the baseline as it was", async () => {
    const before = readFileSync(join(dir, "lint-baseline.json"), "utf8");
    write("src/a.js", `const a = "#111111";\nconst b = "#222222";\nconst c = "#333333";\n`);
    const r = await run("--update");
    expect(r.code).toBe(1);
    expect(r.out).toContain('+ src/a.js stapel/no-raw-colors "rawColor:#333333" ×1');
    expect(readFileSync(join(dir, "lint-baseline.json"), "utf8")).toBe(before);
    write("src/a.js", `const a = "#111111";\nconst b = "#222222";\n`);
    // Restating is allowed.
    expect((await run("--update")).code).toBe(0);
    expect(readFileSync(join(dir, "lint-baseline.json"), "utf8")).toBe(before);
  });

  it("an eslint-disable comment does not hide a finding: it is held in a suppressed bucket", async () => {
    write("src/c.js", `// eslint-disable-next-line stapel/no-raw-colors -- legacy\nconst c = "#333333";\n`);
    const r = await run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("stapel/no-raw-colors (suppressed): held 1 (was 0)");
    expect(r.out).toContain("1 new finding(s)");
    // Inversion: the same line without the comment is the ordinary bucket, also new.
    write("src/c.js", `const c = "#333333";\n`);
    expect((await run()).out).toContain("stapel/no-raw-colors: held 3 (was 2)");
    // Held like any other once accepted.
    write("src/c.js", `// eslint-disable-next-line stapel/no-raw-colors -- legacy\nconst c = "#333333";\n`);
    expect((await run("--update", "--accept-new")).code).toBe(0);
    expect((await run()).code).toBe(0);
    const baseline = JSON.parse(readFileSync(join(dir, "lint-baseline.json"), "utf8"));
    expect(baseline.findings).toContainEqual({ rule: "stapel/no-raw-colors", file: "src/c.js", subject: "rawColor:#333333", suppressed: true, count: 1 });
    rmSync(join(dir, "src/c.js"));
    expect((await run("--update")).code).toBe(0);
  });

  it("an unused eslint-disable directive is a printed warning, never a failure", async () => {
    write("src/c.js", `// eslint-disable-next-line stapel/no-raw-colors -- stale\nconst c = 1;\n`);
    const r = await run();
    expect(r.code).toBe(0);
    expect(r.out).toContain("warning(s), not counted");
    expect(r.out).toContain("Unused eslint-disable directive");
    rmSync(join(dir, "src/c.js"));
  });

  it("runs from a subdirectory against the same baseline (paths relative to the baseline file)", async () => {
    const sub = await runIn(join(dir, "src"), {});
    expect(sub.code).toBe(0);
    expect(sub.out).toContain("stapel/no-raw-colors: held 2 (was 2)");
    // Linting only a part neither stales nor drops the rest of the baseline.
    write("src/other.js", `const o = 1;\n`);
    const part = await runIn(dir, {}, "src/other.js");
    expect(part.code).toBe(0);
    expect((await run("--update", "src/other.js")).code).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, "lint-baseline.json"), "utf8")).findings).toHaveLength(2);
    rmSync(join(dir, "src/other.js"));
  });

  it("fails on a new finding, also a second occurrence of a held key", async () => {
    write("src/a.js", `const a = "#111111";\nconst b = "#222222";\nconst c = "#111111";\n`);
    const r = await run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("1 new finding(s)");
    expect(r.out).toMatch(/src\/a\.js:3 stapel\/no-raw-colors/);
  });

  it("moving a line changes nothing", async () => {
    write("src/a.js", `\n\n// moved\nconst b = "#222222";\n\nconst a = "#111111";\n`);
    expect((await run()).code).toBe(0);
  });

  it("a fixed finding fails until --update shrinks the baseline", async () => {
    write("src/a.js", `const a = "#111111";\n`);
    const r = await run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("no longer occur");
    expect(r.out).toContain('"rawColor:#222222"');
    expect((await run("--update")).code).toBe(0);
    expect((await run()).code).toBe(0);
    const baseline = JSON.parse(readFileSync(join(dir, "lint-baseline.json"), "utf8"));
    expect(baseline.findings).toEqual([{ rule: "stapel/no-raw-colors", file: "src/a.js", subject: "rawColor:#111111", count: 1 }]);
  });

  it("a non-stapel error always fails, baseline or not", async () => {
    write("src/b.js", `debugger;\n`);
    const r = await run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("outside the ratchet");
    expect((await run("--update")).code).toBe(1);
    rmSync(join(dir, "src/b.js"));
    expect((await run()).code).toBe(0);
  });

  it("zero files checked is exit 2", async () => {
    mkdirSync(join(dir, "empty"), { recursive: true });
    const r = await run("empty");
    expect(r.code).toBe(2);
    expect(r.out).toContain("checked 0 files");
  });

  it("a malformed baseline and bad usage are exit 2", async () => {
    expect((await run("--bogus")).code).toBe(2);
    expect((await run("--accept-new")).code).toBe(2);
    const good = readFileSync(join(dir, "lint-baseline.json"), "utf8");
    write("lint-baseline.json", `{"schema":2,"findings":[{"rule":"x"}]}`);
    expect((await run()).code).toBe(2);
    write("lint-baseline.json", `{"schema":7,"findings":[]}`);
    expect((await run()).code).toBe(2);
    write("lint-baseline.json", good);
  });
});

describe("ratchet semantics (lib)", () => {
  const f = (rule, file, subject, line) => ({ rule, file, subject, line });
  it("keys never carry the line; the newest occurrences are the new ones", async () => {
    const baseline = parse(render([f("r", "a", "s", 1)])).entries;
    const { fresh, stale } = compare([f("r", "a", "s", 9), f("r", "a", "s", 3)], baseline);
    expect(fresh.map((x) => x.line)).toEqual([9]);
    expect(stale).toEqual([]);
  });
  it("stale counts the surplus", async () => {
    const baseline = parse(render([f("r", "a", "s", 1), f("r", "a", "s", 2), f("r", "a", "s", 3)])).entries;
    expect(compare([f("r", "a", "s", 5)], baseline).stale).toEqual([{ rule: "r", file: "a", subject: "s", count: 2 }]);
  });
  it("a key holds the suppressed bucket apart", async () => {
    const baseline = parse(render([{ ...f("r", "a", "s", 1), suppressed: true }])).entries;
    expect(compare([f("r", "a", "s", 1)], baseline).fresh).toHaveLength(1);
    expect(compare([{ ...f("r", "a", "s", 4), suppressed: true }], baseline).fresh).toHaveLength(0);
  });
  it("scope: a baseline-relative root, \"\" for everything", async () => {
    expect(inScope("src/a.js", [""])).toBe(true);
    expect(inScope("src/a.js", ["src"])).toBe(true);
    expect(inScope("srcx/a.js", ["src"])).toBe(false);
  });
});

describe("subjects come from report data, not message wording", () => {
  it("subjectOf: meta.subject, else the first string datum, else the messageId", async () => {
    expect(subjectOf({ subject: "prop" }, "raw", { el: "button", prop: "onClick" })).toBe("raw:onClick");
    expect(subjectOf({ subject: { raw: "el" } }, "raw", { prop: "onClick", el: "button" })).toBe("raw:button");
    expect(subjectOf({}, "raw", { value: "#fff", suggest: "brand" })).toBe("raw:#fff");
    expect(subjectOf({}, "raw", undefined)).toBe("raw");
    // Composite subjects, and a long value keeps its head plus a hash of the whole.
    expect(subjectOf({ subject: { raw: ["el", "prop"] } }, "raw", { prop: "onClick", el: "button" })).toBe("raw:button|onClick");
    const long = subjectOf({}, "raw", { text: "a".repeat(80) });
    expect(long).toMatch(/^raw:a{48}…#[0-9a-f]{8}$/);
    expect(subjectOf({}, "raw", { text: `${"a".repeat(80)}b` })).not.toBe(long);
  });

  it("rewording a message keeps the baseline valid", async () => {
    const d = mkdtempSync(join(tmpdir(), "stapel-ratchet-msg-"));
    try {
      mkdirSync(join(d, "src"));
      writeFileSync(
        join(d, "eslint.config.mjs"),
        `import stapel from ${JSON.stringify(PLUGIN)};
import { withSubjects } from ${JSON.stringify(SUBJECTS)};
const probe = {
  meta: { type: "problem", schema: [], messages: { m: process.env.PROBE_MESSAGE } },
  create: (context) => ({ Literal(node) { if (node.value === "x") context.report({ node, messageId: "m", data: { what: "x" } }); } }),
};
export default [{ files: ["**/*.js"], plugins: { stapel: { ...stapel, rules: { ...stapel.rules, probe: withSubjects("probe", probe) } } }, rules: { "stapel/probe": "error" } }];
`
      );
      writeFileSync(join(d, "src/a.js"), `const a = "x";\n`);
      expect((await runIn(d, { PROBE_MESSAGE: 'First wording "{{what}}"' }, "--update", "--accept-new")).code).toBe(0);
      expect(JSON.parse(readFileSync(join(d, "lint-baseline.json"), "utf8")).findings[0].subject).toBe("m:x");
      const reworded = await runIn(d, { PROBE_MESSAGE: "A wholly different sentence, no quotes" });
      expect(reworded.code).toBe(0);
      expect(reworded.out).toContain("stapel/probe: held 1 (was 1)");
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});

describe("a Playwright project's e2e rules must see a file", () => {
  it("fails when the e2e rules matched nothing, passes once they do", async () => {
    const d = mkdtempSync(join(tmpdir(), "stapel-ratchet-pw-"));
    try {
      mkdirSync(join(d, "src"));
      mkdirSync(join(d, "specs"));
      writeFileSync(join(d, "playwright.config.ts"), `export default { testDir: "specs" };\n`);
      const config = (include) => `import stapel from ${JSON.stringify(PLUGIN)};
export default [{ files: ["**/*.js"], plugins: { stapel }, rules: { "stapel/no-fixed-wait": ["error", { include: ${JSON.stringify(include)} }] } }];
`;
      writeFileSync(join(d, "src/a.js"), `export const a = 1;\n`);
      writeFileSync(join(d, "specs/a.spec.js"), `export const s = 1;\n`);
      writeFileSync(join(d, "eslint.config.mjs"), config(["**/e2e/**"]));
      const blind = await runIn(d, {});
      expect(blind.code).toBe(1);
      expect(blind.out).toContain("matched no file");
      expect((await runIn(d, {}, "--no-e2e-check")).code).toBe(0);
      writeFileSync(join(d, "eslint.config.mjs"), config(["specs/**"]));
      expect((await runIn(d, {})).code).toBe(0);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
