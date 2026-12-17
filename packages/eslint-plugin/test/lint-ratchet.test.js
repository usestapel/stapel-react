// stapel-lint-ratchet, end to end: a throwaway project with its own
// eslint.config.mjs, the real bin, and each behaviour inverted.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compare, parse, render, subjectOf } from "../lib/ratchet.js";

const BIN = fileURLToPath(new URL("../bin/stapel-lint-ratchet.js", import.meta.url));
const PLUGIN = fileURLToPath(new URL("../index.js", import.meta.url));

let dir;

function run(...args) {
  try {
    const stdout = execFileSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" });
    return { code: 0, out: stdout };
  } catch (error) {
    return { code: error.status, out: `${error.stdout}${error.stderr}` };
  }
}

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
  it("fails with no baseline, then holds what --update wrote", () => {
    const first = run();
    expect(first.code).toBe(1);
    expect(first.out).toContain("2 new finding(s)");
    expect(first.out).toContain("checked 2 files");
    expect(run("--update").code).toBe(0);
    const ok = run();
    expect(ok.code).toBe(0);
    expect(ok.out).toContain("stapel/no-raw-colors: held 2 (was 2)");
  });

  it("fails on a new finding, also a second occurrence of a held key", () => {
    write("src/a.js", `const a = "#111111";\nconst b = "#222222";\nconst c = "#111111";\n`);
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("1 new finding(s)");
    expect(r.out).toMatch(/src\/a\.js:3 stapel\/no-raw-colors/);
  });

  it("moving a line changes nothing", () => {
    write("src/a.js", `\n\n// moved\nconst b = "#222222";\n\nconst a = "#111111";\n`);
    expect(run().code).toBe(0);
  });

  it("a fixed finding fails until --update shrinks the baseline", () => {
    write("src/a.js", `const a = "#111111";\n`);
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("no longer occur");
    expect(r.out).toContain('"#222222"');
    expect(run("--update").code).toBe(0);
    expect(run().code).toBe(0);
    const baseline = JSON.parse(readFileSync(join(dir, "lint-baseline.json"), "utf8"));
    expect(baseline.findings).toEqual([{ rule: "stapel/no-raw-colors", file: "src/a.js", subject: "#111111", count: 1 }]);
  });

  it("a non-stapel error always fails, baseline or not", () => {
    write("src/b.js", `debugger;\n`);
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("outside the ratchet");
    expect(run("--update").code).toBe(1);
    rmSync(join(dir, "src/b.js"));
    expect(run().code).toBe(0);
  });

  it("zero files checked is exit 2", () => {
    mkdirSync(join(dir, "empty"), { recursive: true });
    const r = run("empty");
    expect(r.code).toBe(2);
    expect(r.out).toContain("checked 0 files");
  });

  it("a malformed baseline and bad usage are exit 2", () => {
    expect(run("--bogus").code).toBe(2);
    const good = readFileSync(join(dir, "lint-baseline.json"), "utf8");
    write("lint-baseline.json", `{"schema":1,"findings":[{"rule":"x"}]}`);
    expect(run().code).toBe(2);
    write("lint-baseline.json", good);
  });
});

describe("ratchet semantics (lib)", () => {
  const f = (rule, file, subject, line) => ({ rule, file, subject, line });
  it("keys never carry the line; the newest occurrences are the new ones", () => {
    const baseline = parse(render([f("r", "a", "s", 1)]));
    const { fresh, stale } = compare([f("r", "a", "s", 9), f("r", "a", "s", 3)], baseline);
    expect(fresh.map((x) => x.line)).toEqual([9]);
    expect(stale).toEqual([]);
  });
  it("stale counts the surplus", () => {
    const baseline = parse(render([f("r", "a", "s", 1), f("r", "a", "s", 2), f("r", "a", "s", 3)]));
    expect(compare([f("r", "a", "s", 5)], baseline).stale).toEqual([{ rule: "r", file: "a", subject: "s", count: 2 }]);
  });
  it("subject is the first quoted segment, cut to 40", () => {
    expect(subjectOf({ message: 'Raw colour "#fff". Use a token "x".' })).toBe("#fff");
    expect(subjectOf({ message: "x `onClick` y" })).toBe("onClick");
    expect(subjectOf({ message: "no quotes", messageId: "m" })).toBe("m");
    expect(subjectOf({ message: `"${"a".repeat(60)}"` }).length).toBe(40);
  });
});
