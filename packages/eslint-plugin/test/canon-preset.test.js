// The `canon` preset's wiring: every canon rule armed at ERROR where it
// applies, silent where the canon says the subject lives (resources, mocks,
// tests, token sources), the superseded rules off, and the three older
// presets untouched.
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import tsParser from "@typescript-eslint/parser";
import plugin, { canon, canonConfig, recommended, strict, tailwind } from "../index.js";

const PKG_ROOT = fileURLToPath(new URL("..", import.meta.url));
const virtual = (relativePath) => `${PKG_ROOT}__virtual__/${relativePath}`;

async function lintAs(relativePath, code, preset = canon) {
  const eslint = new ESLint({
    cwd: PKG_ROOT,
    overrideConfigFile: true,
    overrideConfig: [
      { files: ["**/*.{ts,tsx,js,jsx}"], languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } } },
      ...preset,
    ],
  });
  const [result] = await eslint.lintText(code, { filePath: virtual(relativePath) });
  if (result.messages.length === 1 && result.messages[0].ruleId === null) throw new Error(result.messages[0].message);
  return result.messages.map((m) => `${m.ruleId}@${m.severity}`);
}

const CANON_RULES = ["interaction-through-seam", "no-literal-testid", "e2e-locator-by-id", "no-fixed-wait"];

describe("canon preset", () => {
  it("is exported as configs.canon and canonConfig", () => {
    expect(plugin.configs.canon).toBe(canon);
    expect(plugin.canonConfig).toBe(canonConfig);
  });

  it("leaves recommended, strict and tailwind as they were", () => {
    for (const preset of [recommended, strict, tailwind]) {
      const configured = new Set(preset.flatMap((b) => Object.keys(b.rules ?? {})));
      for (const r of CANON_RULES) expect(configured.has(`stapel/${r}`)).toBe(false);
      const text = preset.flatMap((b) => Object.entries(b.rules ?? {})).filter(([k]) => k === "stapel/no-hardcoded-text");
      expect(text.every(([, v]) => typeof v === "string")).toBe(true);
    }
  });

  it("rule 4: a raw handler and a literal test id fail; the seam passes", async () => {
    expect(await lintAs("src/Row.tsx", `const x = <Button onClick={open} data-testid="row" />;`)).toEqual([
      "stapel/interaction-through-seam@2",
      "stapel/no-literal-testid@2",
    ]);
    expect(
      await lintAs("src/Row.tsx", `const ix = useInteraction();\nconst x = <Button {...ix(opened, { onClick: open })} />;`)
    ).toEqual([]);
    // The superseded rules are off: the free-text opt-out is reported once, by the seam rule.
    const optOut = await lintAs("src/Row.tsx", `const x = <Tabs onChange={set} data-analytics="none" data-analytics-reason="x" />;`);
    expect(optOut.every((r) => r === "stapel/interaction-through-seam@2")).toBe(true);
  });

  it("rules 1-3: canvas paint, Cyrillic copy in .ts, a non-Latin comment", async () => {
    expect(await lintAs("src/editor/paint.ts", `ctx.fillStyle = "#1d1d1f";`)).toEqual(["stapel/no-raw-colors@2"]);
    expect(await lintAs("src/errors.ts", `export const E = { 400: "Неверный запрос" };`)).toEqual(["stapel/no-hardcoded-text@2"]);
    expect(await lintAs("src/a.ts", `// 説明\nexport const a = 1;`)).toEqual(["stapel/no-cyrillic-source@2"]);
  });

  it("is silent where the subject lives by path", async () => {
    expect(await lintAs("src/i18n/ru.ts", `export default { save: "Сохранить" };`)).toEqual([]);
    expect(await lintAs("src/mocks/appeals.ts", `export const a = [{ title: "Протечка" }];`)).toEqual([]);
    expect(await lintAs("src/Row.test.tsx", `const x = <button onClick={f} data-testid="row">Сохранить</button>;`)).toEqual([]);
    expect(await lintAs("src/theme/palette.ts", `export const brand = "#4657d9";`)).toEqual([]);
    // …but the script canon still holds in tests.
    expect(await lintAs("src/Row.test.tsx", `// Проверка\nconst x = 1;`)).toContain("stapel/no-cyrillic-source@2");
  });

  it("arms the e2e rules on e2e files", async () => {
    expect(await lintAs("e2e/appeals.spec.ts", `await page.getByText("Save").click();\nawait page.waitForTimeout(100);`)).toEqual([
      "stapel/e2e-locator-by-id@2",
      "stapel/no-fixed-wait@2",
    ]);
  });

  it("canonConfig({ ui: 'tailwind' }) builds on the tailwind preset with the host manifest", () => {
    const tw = canonConfig({ ui: "tailwind", manifest: "src/tokens/m.json" });
    const settings = tw.find((b) => b.settings?.stapel?.tokensManifestPath)?.settings.stapel.tokensManifestPath;
    expect(settings).toBe("src/tokens/m.json");
    const colors = tw.filter((b) => b.rules?.["stapel/no-raw-colors"]).map((b) => b.rules["stapel/no-raw-colors"]);
    expect(colors).toContainEqual(["error", { classNames: false, anywhere: true }]);
    expect(() => canonConfig({ ui: "mui" })).toThrow(/ui must be/);
  });
});
