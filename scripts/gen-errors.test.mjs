import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), "gen-errors.mjs");

/** Run the generator over one registry entry and its ru sentence. */
function generate(en, params, ru) {
  const dir = mkdtempSync(join(tmpdir(), "gen-errors-"));
  try {
    const code = "error.403.example";
    writeFileSync(
      join(dir, "errors.json"),
      JSON.stringify([{ code, status: 403, params, remediation: "bug", en }])
    );
    writeFileSync(join(dir, "errors.ru.json"), JSON.stringify({ [code]: ru }));
    return spawnSync(process.execPath, [SCRIPT], {
      encoding: "utf8",
      env: {
        ...process.env,
        AUTH_ERRORS_JSON: join(dir, "errors.json"),
        ERRORS_OUT: join(dir, "out"),
        ERRORS_LOCALES: "ru",
        ERRORS_CATALOG_DIR: dir,
        ERRORS_CORE_CATALOG_DIR: join(dir, "no-core"),
        ERRORS_MERGE_CATALOG_DIRS: "",
        ERRORS_LOCALE_EXEMPT_OWNERS: "",
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a declared param the English does not print may be left out", () => {
  const run = generate("Text only", ["content_type"], "Только текст");
  assert.equal(run.status, 0, run.stderr);
});

test("a slot the English prints must be in the translation", () => {
  const run = generate("At most {max}", ["max"], "Не больше");
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /placeholders/);
});

test("an undeclared slot in a translation is refused", () => {
  const run = generate("Text only", [], "Только {kind}");
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /placeholders/);
});
