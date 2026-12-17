// The canon after the ratchet review: every stapel/* rule it arms is an error
// (a warn tier of `strict` cannot slip past the gate), unused disable
// directives are errors, and `allowIn` exempts a named data table without a
// whole-file override.
import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";
import tsParser from "@typescript-eslint/parser";
import stapel, { canonConfig, strict } from "../index.js";
import hardcoded from "../rules/no-hardcoded-text.js";
import cyrillic from "../rules/no-cyrillic-source.js";
import { join } from "node:path";
import { tsxTester } from "./helpers.js";

// A path glob of allowIn is relative to the ESLint working directory.
const FOLD_FILE = join(process.cwd(), "src/search/fold.ts");

const isWarn = (v) => v === "warn" || v === 1 || (Array.isArray(v) && (v[0] === "warn" || v[0] === 1));

describe("canonConfig: every stapel/* rule at error", () => {
  const SAMPLES = ["src/app/Screen.tsx", "src/app/model.ts", "src/default/Skin.tsx", "src/default/sheet.ts", "e2e/flow.spec.ts", "src/i18n/en.ts"];

  for (const ui of ["antd", "tailwind"]) {
    it(`${ui}: no block leaves a stapel/* rule at warn, and the resolved config agrees`, async () => {
      const config = canonConfig({ ui });
      for (const block of config) for (const [name, level] of Object.entries(block.rules ?? {})) if (name.startsWith("stapel/")) expect(isWarn(level), name).toBe(false);
      expect(config.some((b) => b.linterOptions?.reportUnusedDisableDirectives === "error")).toBe(true);
      const eslint = new ESLint({
        cwd: process.cwd(),
        overrideConfigFile: true,
        overrideConfig: [{ files: ["**/*.{ts,tsx}"], languageOptions: { parser: tsParser } }, ...config],
      });
      for (const file of SAMPLES) {
        const resolved = await eslint.calculateConfigForFile(file);
        for (const [name, setting] of Object.entries(resolved.rules)) {
          if (!name.startsWith("stapel/")) continue;
          const level = Array.isArray(setting) ? setting[0] : setting;
          expect([0, 2], `${file} ${name}`).toContain(level);
        }
        expect(resolved.linterOptions.reportUnusedDisableDirectives).toBe(2);
      }
    });
  }

  it("known-event is armed at error in canon (the inversion: strict keeps it at warn)", async () => {
    const resolve = async (config) =>
      (await new ESLint({ cwd: process.cwd(), overrideConfigFile: true, overrideConfig: [{ files: ["**/*.tsx"], languageOptions: { parser: tsParser } }, ...config] }).calculateConfigForFile("src/a.tsx"))
        .rules["stapel/known-event"];
    expect(await resolve(canonConfig())).toEqual([2]);
    expect(await resolve(strict)).toEqual([1]);
  });

  it("the canon does not change the presets it builds on", () => {
    canonConfig();
    expect(strict.some((b) => isWarn(b.rules?.["stapel/known-event"]))).toBe(true);
    expect(stapel.configs.canon).toBeDefined();
  });
});

describe("no-hardcoded-text option allowIn", () => {
  const allowIn = [
    { files: "src/search/fold.ts", declarations: ["FOLD"] },
    { files: ["**/api/errors.ts"], declarations: ["SERVER_MESSAGES", "QUOTA", "isQuota"] },
    { files: ["**/Banner.tsx"], declarations: ["Banner"] },
  ];
  const options = [{ nonAscii: true, textPositions: "extended", allowIn }];
  tsxTester().run("stapel/no-hardcoded-text", hardcoded, {
    valid: [
      // A character-folding map: data the search code reads, never shown.
      { code: `export const FOLD = { "ё": "е", "Ё": "Е" };`, filename: FOLD_FILE, options },
      // Server strings the code compares against, in a named const and a named function.
      { code: `const SERVER_MESSAGES = ["Пользователь не найден"];`, filename: "/p/src/api/errors.ts", options },
      { code: `export const QUOTA = new Set(["Превышена квота"]) satisfies ReadonlySet<string>;`, filename: "/p/src/api/errors.ts", options },
      { code: `const SERVER_MESSAGES = { notFound: "Пользователь не найден" } as const;`, filename: "/p/src/api/errors.ts", options },
    ],
    invalid: [
      // Another declaration in the same file is checked.
      { code: `export const FOLD = { "ё": "е" };\nexport const LABEL = "Поиск";`, filename: FOLD_FILE, options, errors: [{ messageId: "nonAscii" }] },
      // A function or JSX inside a named table is code: its copy stays checked.
      { code: `export const FOLD = { "ё": "е", render: () => <p>Привет</p> };`, filename: FOLD_FILE.replace(/\.ts$/, ".tsx"), options: [{ nonAscii: true, allowIn: [{ files: "src/search/fold.tsx", declarations: ["FOLD"] }] }], errors: [{ messageId: "nonAscii" }] },
      { code: `export const FOLD = { "ё": "е", label() { return "Поиск"; } };`, filename: FOLD_FILE, options, errors: [{ messageId: "nonAscii" }] },
      // A named function or component is not a data table: its copy stays checked.
      { code: `export function isQuota(m) { return m === "Превышена квота"; }`, filename: "/p/src/api/errors.ts", options, errors: [{ messageId: "nonAscii" }] },
      { code: `export const Banner = () => <p>Привет</p>;`, filename: "/p/src/Banner.tsx", options, errors: [{ messageId: "nonAscii" }] },
      // The named declaration in a file the glob does not match is checked.
      { code: `export const FOLD = { "ё": "е" };`, filename: join(process.cwd(), "src/other/fold.ts"), options, errors: [{ messageId: "nonAscii" }] },
      // Without the option (the inversion) the table is reported.
      { code: `export const FOLD = { "ё": "е" };`, filename: FOLD_FILE, options: [{ nonAscii: true }], errors: [{ messageId: "nonAscii" }] },
    ],
  });
});

describe("no-cyrillic-source option allowIn (literals only)", () => {
  const options = [{ scripts: "english", literals: true, allowIn: [{ files: "**/fold.ts", declarations: ["FOLD"] }] }];
  tsxTester().run("stapel/no-cyrillic-source", cyrillic, {
    valid: [{ code: `export const FOLD = { "ё": "е" };`, filename: "/p/src/fold.ts", options }],
    invalid: [
      // A comment inside the table is still code.
      {
        code: `export const FOLD = {\n  // ё folds to е\n  "ё": "е",\n};`,
        filename: "/p/src/fold.ts",
        options,
        errors: [{ messageId: "nonEnglishComment" }, { messageId: "nonEnglishComment" }],
      },
      { code: `export const FOLD = { "ё": "е" };`, filename: "/p/src/fold.ts", options: [{ scripts: "english", literals: true }], errors: [{ messageId: "nonEnglishLiteral" }] },
    ],
  });
});
