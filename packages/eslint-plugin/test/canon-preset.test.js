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

  it("resource files turn off only the text rules; mocks also colours and ids; tests also the seam", async () => {
    const screen = `export const S = ({ set }) => { const go = () => set("ru"); return <button onClick={go} data-testid="lang" style={{ color: "#f00" }}>RU</button>; };`;
    // A language switcher in i18n/ is still a screen: a component there is
    // product code, its copy included (only data files are resources).
    expect(await lintAs("src/i18n/LanguageSwitcher.tsx", screen)).toEqual([
      "stapel/interaction-through-seam@2",
      "stapel/no-literal-testid@2",
      "stapel/no-raw-colors@2",
      "stapel/no-hardcoded-text@2",
    ]);
    expect(await lintAs("src/locales/Switch.tsx", screen)).toHaveLength(4);
    expect(await lintAs("src/scenarios/S2.jsx", `export const S2 = () => <h1>Войти в систему</h1>;`)).toEqual(["stapel/no-hardcoded-text@2"]);
    expect(await lintAs("src/locales/L.tsx", `export const L = () => <p>{"Привет"}</p>;`)).toEqual(["stapel/no-hardcoded-text@2"]);
    // Inversion: the copy in a resource DATA file of the same folders is silent.
    expect(await lintAs("src/scenarios/signIn.ts", `export const s = { title: "Войти в систему" };`)).toEqual([]);
    expect(await lintAs("src/locales/ru.js", `export default { hello: "Привет" };`)).toEqual([]);
    // Inversion: the same file outside a resource directory also has its copy reported.
    expect(await lintAs("src/LanguageSwitcher.tsx", screen)).toContain("stapel/no-hardcoded-text@2");
    // A mock may hold colours and literal ids, not raw handlers.
    expect(await lintAs("src/mocks/Row.tsx", screen)).toEqual(["stapel/interaction-through-seam@2"]);
    expect(await lintAs("src/Row.fixture.tsx", screen)).toEqual(["stapel/interaction-through-seam@2"]);
    // Tests are the only place the seam rule is off.
    expect(await lintAs("src/Row.test.tsx", screen)).toEqual([]);
  });

  it("product code cannot import copy from a fixture; tests and mocks can", async () => {
    const code = `import { COPY } from "./fixtures/copy.fixture";\nexport const U = () => <h1>{COPY.title}</h1>;`;
    expect(await lintAs("src/Uses.tsx", code)).toEqual(["stapel/no-mock-import@2"]);
    expect(await lintAs("src/Uses.test.tsx", code)).toEqual([]);
    expect(await lintAs("src/mocks/index.ts", `export * from "../fixtures/rows";`)).toEqual([]);
  });

  it("rule 3 holds in resource, mock and test files for comments and identifiers, not for literal keys", async () => {
    expect(await lintAs("src/i18n/ru.ts", `export default { "Сохранить": "Сохранить" };`)).toEqual([]);
    expect(await lintAs("src/a.ts", `export default { "Сохранить": 1 };`)).toEqual(["stapel/no-cyrillic-source@2"]);
    expect(await lintAs("src/i18n/ru.ts", `const café = 1;\nexport default café;`)).toEqual(["stapel/no-cyrillic-source@2"]);
  });

  it("is silent where the subject lives by path", async () => {
    expect(await lintAs("src/i18n/ru.ts", `export default { save: "Сохранить" };`)).toEqual([]);
    expect(await lintAs("src/mocks/appeals.ts", `export const a = [{ title: "Протечка" }];`)).toEqual([]);
    expect(await lintAs("src/Row.test.tsx", `const x = <button onClick={f} data-testid="row">Сохранить</button>;`)).toEqual([]);
    expect(await lintAs("src/theme/palette.ts", `export const brand = "#4657d9";`)).toEqual([]);
    // …but the script canon still holds in tests.
    expect(await lintAs("src/Row.test.tsx", `// Проверка\nconst x = 1;`)).toContain("stapel/no-cyrillic-source@2");
  });

  it("arms the e2e rules in Playwright's default tests/ directory", async () => {
    expect(await lintAs("tests/appeals.spec.ts", `await page.getByText("Save").click();`)).toEqual(["stapel/e2e-locator-by-id@2"]);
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

// What `canon` enforces, as ESLint computes it for a product file: the list the
// documentation and the PR description quote.
describe("canon: the effective rules of a product file", () => {
  it("lists every stapel rule at its level", async () => {
    const eslint = new ESLint({ cwd: PKG_ROOT, overrideConfigFile: true, overrideConfig: canon });
    const config = await eslint.calculateConfigForFile(virtual("src/Screen.tsx"));
    const on = Object.entries(config.rules)
      .filter(([k, v]) => k.startsWith("stapel/") && (Array.isArray(v) ? v[0] : v) !== 0)
      .map(([k]) => k.slice("stapel/".length))
      .sort();
    expect(on).toEqual(CANON_PRODUCT_RULES);
  });
});

const CANON_PRODUCT_RULES = [
  "antd-alert-title",
  "demo-literal-meta",
  "event-literal-meta",
  "i18n-key-exists",
  "i18n-locale-parity",
  "icon-button-needs-label",
  "interaction-through-seam",
  "known-event",
  "no-adhoc-401",
  "no-adhoc-socket",
  "no-bare-dialog",
  "no-boolean-disabled",
  "no-cyrillic-source",
  "no-direct-analytics-provider",
  "no-double-count",
  "no-flattened-load-state",
  "no-hardcoded-text",
  "no-hardcoded-theme-mode",
  "no-inert-typography-override",
  "no-literal-testid",
  "no-local-skin-theme",
  "no-mixed-script-word",
  "no-mock-import",
  "no-raw-colors",
  "no-raw-dimensions",
  "no-raw-error-shape",
  "no-raw-fetch",
  "no-raw-storage",
  "no-raw-token-import",
  "no-reserved-backend-route",
  "no-self-measuring-ref",
  "no-silent-slot",
  "no-string-paths",
  "no-tooltip-in-skin",
  "query-keys-from-factory",
  "require-disable-description",
  "valid-token-name",
];
