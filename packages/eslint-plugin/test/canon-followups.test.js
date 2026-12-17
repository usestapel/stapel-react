// Follow-ups from the final review of the canon (PR #17): guards each decided
// by a case of their own, mock imports that are not mock data, i18n default
// texts, and the same-file leaf resolved by scope.
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { ESLint, Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";
import seamRule from "../rules/interaction-through-seam.js";
import textRule from "../rules/no-hardcoded-text.js";
import mockRule from "../rules/no-mock-import.js";
import { canon } from "../index.js";
import { tsxTester } from "./helpers.js";

const EXT = [{ textPositions: "extended" }];
const CANON_TEXT = [{ nonAscii: true, textPositions: "extended" }];
const hard = { messageId: "hardcoded" };
const dflt = { messageId: "i18nDefault" };
const mock = { messageId: "mockImport" };

// ── a. Each read-not-shown guard decides a case of its own ─────────────────

describe("no-hardcoded-text (extended): guards with a case of their own", () => {
  tsxTester().run("stapel/no-hardcoded-text", textRule, {
    valid: [
      // Only the comparison-operand guard: no ?: test, no && left, no call.
      { code: `const x = <li title={x === "Pending review"} />;`, options: EXT },
      { code: `const x = <p>{"Pending review" !== status}</p>;`, options: EXT },
      // Only the member-object guard: a property read, no call above it.
      { code: `const x = <p>{["First option", "Second option"].length}</p>;`, options: EXT },
    ],
    invalid: [
      // The twins: the same literals in a rendered slot.
      { code: `const x = <li title={x ? "Pending review" : ""} />;`, options: EXT, errors: [hard] },
      { code: `const x = <p>{["First option", "Second option"]}</p>;`, options: EXT, errors: [hard, hard] },
    ],
  });
});

// ── c. The default text of an i18n call is copy held in code ───────────────

describe("no-hardcoded-text (extended): i18n default texts", () => {
  tsxTester().run("stapel/no-hardcoded-text", textRule, {
    valid: [
      // The key, and options that are not a default text.
      { code: `const a = t("Save changes");`, options: EXT },
      { code: `const a = t("save", { count: 3, context: "female", ns: "common" });`, options: EXT },
      { code: `const a = t("greeting", { name: "John Smith" });`, options: EXT },
      { code: `const a = t("save", { defaultValue: x === "Save changes" ? k : j });`, options: EXT },
      { code: `const a = t("save", { values: { defaultValue: "Save changes" } });`, options: EXT },
      { code: `const a = t("save", { defaultValueHint: "Save changes" });`, options: EXT },
      // Outside an i18n call `defaultValue` is any other key.
      { code: `const a = useForm({ defaultValue: "Save changes" });`, options: EXT },
      // Classic scope: unchanged.
      `const a = t("save", "Save changes");`,
      `const a = t("save", { defaultValue: "Save changes" });`,
      // A non-English default is rule 3's (no-cyrillic-source literals), not reported twice.
      { code: `const a = t("save", { defaultValue: "Сохранить" });`, options: CANON_TEXT },
    ],
    invalid: [
      { code: `const a = t("save", "Save changes");`, options: EXT, errors: [dflt] },
      { code: `const a = t("save", { defaultValue: "Save changes" });`, options: EXT, errors: [dflt] },
      { code: `const a = i18n.t("save", { defaultValue: ok ? "Yes" : "No" });`, options: EXT, errors: [dflt, dflt] },
      { code: `const a = intl.formatMessage({ id: "save", defaultMessage: "Save changes" });`, options: EXT, errors: [dflt] },
      // i18next plural defaults.
      {
        code: `const a = t("files", { count: n, defaultValue_one: "One file", defaultValue_other: "Many files" });`,
        options: EXT,
        errors: [dflt, dflt],
      },
      { code: `const a = t("place", { ordinal: true, defaultValue_ordinal_two: "Second place" });`, options: EXT, errors: [dflt] },
      { code: `const a = <p>{t("save", { defaultValue: "Save changes" })}</p>;`, options: CANON_TEXT, errors: [dflt] },
    ],
  });

  it("in the preset: an English default is reported once, a Russian one by rule 3 only", async () => {
    expect(await lintCanon("src/a.ts", `export const a = t("save", { defaultValue: "Save changes" });`)).toEqual([
      "no-hardcoded-text:i18nDefault@1",
    ]);
    expect(await lintCanon("src/a.ts", `export const a = t("save", { defaultValue: "Сохранить" });`)).toEqual([
      "no-cyrillic-source:nonEnglishLiteral@1",
    ]);
  });
});

// ── b. no-mock-import: seed as a directory, dev-only bootstraps, allow ─────

describe("no-mock-import: what is not mock data", () => {
  tsxTester().run("stapel/no-mock-import", mockRule, {
    valid: [
      // A module NAMED seed is a PRNG seed as often as mock data.
      `import { seed } from "./lib/seed";`,
      `import seed from "./random/seed.js";`,
      `const s = await import("./seed.ts");`,
      `import seed from "@acme/seed";`,
      // The dev-only mock-worker bootstrap.
      `if (import.meta.env.DEV) { const { worker } = await import("./mocks/browser"); await worker.start(); }`,
      `if (import.meta.env.DEV) await import("./mocks/browser");`,
      `if (!import.meta.env.PROD) await import("./mocks/browser");`,
      `if (process.env.NODE_ENV !== "production") await import("./mocks/browser");`,
      `if ("production" != process.env.NODE_ENV) await import("./mocks/browser");`,
      `if (process.env.NODE_ENV === "development") await import("./mocks/browser");`,
      `if (import.meta.env.MODE === "development") await import("./mocks/browser");`,
      `if (import.meta.env.MODE !== "development") start(); else await import("./mocks/browser");`,
      // A local binding named otherwise, with process the global.
      `function boot() { const env = {}; if (process.env.NODE_ENV !== "production") return import("./mocks/browser"); }`,
      `if (import.meta.env.DEV && params.has("mock")) await import("./mocks/browser");`,
      `if (import.meta.env.PROD) start(); else await import("./mocks/browser");`,
      `import.meta.env.DEV && import("./mocks/browser");`,
      `import.meta.env.PROD || import("./mocks/browser");`,
      `const w = import.meta.env.DEV ? await import("./mocks/browser") : null;`,
      // allow: globs against the source as written.
      { code: `import { worker } from "./mocks/browser";`, options: [{ allow: ["mocks/browser"] }] },
      { code: `import { handlers } from "../../mocks/handlers";`, options: [{ allow: ["**/mocks/handlers"] }] },
    ],
    invalid: [
      // seed as a directory stays mock data.
      { code: `import { users } from "./seed/users";`, errors: [mock] },
      { code: `import users from "some-pkg/seed/users";`, errors: [mock] },
      // A bare package named mocks is mock data (decision, documented).
      { code: `import { rows } from "@acme/mocks";`, errors: [{ messageId: "mockImport", data: { source: "@acme/mocks", part: "mocks" } }] },
      // No guard, or one that does not prove a non-production build.
      { code: `await import("./mocks/browser");`, errors: [mock] },
      { code: `if (import.meta.env.DEV || flag) await import("./mocks/browser");`, errors: [mock] },
      { code: `if (!(import.meta.env.DEV && flag)) await import("./mocks/browser");`, errors: [mock] },
      { code: `if (import.meta.env.DEV) start(); else await import("./mocks/browser");`, errors: [mock] },
      { code: `if (process.env.NODE_ENV === "production") await import("./mocks/browser");`, errors: [mock] },
      { code: `if (process.env.NODE_ENV !== "development") await import("./mocks/browser");`, errors: [mock] },
      { code: `if (flag) await import("./mocks/browser");`, errors: [mock] },
      // Vite's MODE is a name: `vite build --mode staging` is a production build.
      { code: `if (import.meta.env.MODE !== "production") await import("./mocks/browser");`, errors: [mock] },
      { code: `if (import.meta.env.MODE === "staging") await import("./mocks/browser");`, errors: [mock] },
      { code: `if (import.meta.env.MODE !== "development") await import("./mocks/browser");`, errors: [mock] },
      // A local look-alike of process is not the build's environment.
      {
        code: `const process = { env: { NODE_ENV: "development" } };\nif (process.env.NODE_ENV !== "production") await import("./mocks/browser");`,
        errors: [mock],
      },
      { code: `function boot(process) { if (process.env.NODE_ENV === "development") return import("./mocks/browser"); }`, errors: [mock] },
      // Reported on purpose: the early return, and a guarded call of an unguarded import.
      { code: `async function boot() { if (!import.meta.env.DEV) return; await import("./mocks/browser"); }`, errors: [mock] },
      { code: `const startMocks = () => import("./mocks/browser");\nif (import.meta.env.DEV) startMocks();`, errors: [mock] },
      // A static require is bundled whatever guards it.
      { code: `if (import.meta.env.DEV) require("./mocks/browser");`, errors: [mock] },
      // allow names only what it names.
      { code: `import { rows } from "./mocks/rows";`, options: [{ allow: ["mocks/browser"] }], errors: [mock] },
    ],
  });

  it("refuses an allow entry that matches every source", () => {
    for (const glob of ["**", "*", "**/*", " "]) {
      expect(() => lintWith(`import a from "./mocks/a";`, { allow: [glob] })).toThrow(/matches every source/);
    }
    expect(() => lintWith(`import a from "./mocks/a";`, { allow: [""] })).toThrow();
    expect(lintWith(`import a from "./mocks/a";`, { allow: ["mocks/a"] })).toEqual([]);
  });

  it("in the preset: a module named seed is product code, a seed/ directory is data", async () => {
    const data = `export const SURNAMES = ["Петров", "Каменева"];`;
    expect(await lintCanon("src/seed/users.ts", data)).toEqual([]);
    expect(await lintCanon("src/lib/seed.ts", data)).toEqual(["no-hardcoded-text:nonAscii@1", "no-hardcoded-text:nonAscii@1"]);
    expect(await lintCanon("src/lib/fixtures.ts", data)).toEqual([]);
  });
});

// ── d. The same-file leaf is the binding the element refers to ─────────────

describe("interaction-through-seam: the same-file leaf by scope, not by name", () => {
  const TOP_IX = `function MyButton({ onClick }) { const ix = useInteraction(); return <button {...ix(pressed, { onClick })} />; }\n`;
  const TOP_RAW = `function MyButton({ onClick }) { return <button onClick={onClick} />; }\n`;
  const LOCAL_RAW = `function MyButton({ onClick }) { return <button onClick={onClick} />; }`;
  const LOCAL_IX = `function MyButton({ onClick }) { const ix = useInteraction(); return <button {...ix(pressed, { onClick })} />; }`;
  tsxTester().run("stapel/interaction-through-seam", seamRule, {
    valid: [
      // The local leaf counts: the raw forward is credited to it.
      TOP_RAW + `function Page({ go }) { ${LOCAL_IX} return <MyButton onClick={go} />; }`,
      // The caller counts and the shadowing leaf does not: once, not twice.
      TOP_IX + `function Page({ go }) { const ix = useInteraction(); ${LOCAL_RAW} return <MyButton {...ix(saved, { onClick: () => go(1) })} />; }`,
      // Outside the shadowing scope the top-level leaf still counts.
      TOP_IX + `function Page({ go }) { return <MyButton onClick={go} />; }\nfunction Other() { ${LOCAL_RAW} return null; }`,
    ],
    invalid: [
      // The top-level leaf counts, the one this element names does not.
      { code: TOP_IX + `function Page({ go }) { ${LOCAL_RAW} return <MyButton onClick={go} />; }`, errors: [{ messageId: "forwardedRaw" }] },
      // The shadowing leaf counts and so does the caller: twice.
      {
        code: TOP_RAW + `function Page({ go }) { const ix = useInteraction(); ${LOCAL_IX} return <MyButton {...ix(saved, { onClick: () => go(1) })} />; }`,
        errors: [{ messageId: "doubleCount" }],
      },
    ],
  });
});

// ── helpers ────────────────────────────────────────────────────────────────

function lintWith(code, options) {
  const linter = new Linter({ configType: "flat" });
  return linter.verify(code, {
    languageOptions: { ecmaVersion: "latest", sourceType: "module" },
    plugins: { stapel: { rules: { "no-mock-import": mockRule } } },
    rules: { "stapel/no-mock-import": ["error", options] },
  });
}

const PKG_ROOT = fileURLToPath(new URL("..", import.meta.url));

async function lintCanon(path, code) {
  const eslint = new ESLint({
    cwd: PKG_ROOT,
    overrideConfigFile: true,
    overrideConfig: [
      { files: ["**/*.{ts,tsx,js,jsx}"], languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } } },
      ...canon,
    ],
  });
  const [r] = await eslint.lintText(code, { filePath: `${PKG_ROOT}__followups__/${path}` });
  return r.messages.map((m) => `${m.ruleId?.replace("stapel/", "")}:${m.messageId}@${m.line}`);
}
