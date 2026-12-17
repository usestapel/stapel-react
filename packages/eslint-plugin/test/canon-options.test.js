// The options the canon preset turns on, each with its defect reproduced
// first and its fixed twin silent, plus the option-off control.
import { describe } from "vitest";
import text from "../rules/no-hardcoded-text.js";
import script from "../rules/no-cyrillic-source.js";
import colors from "../rules/no-raw-colors.js";
import meta from "../rules/event-literal-meta.js";
import { TOKEN_SETTINGS, tsxTester } from "./helpers.js";

const NON_ASCII = [{ nonAscii: true }];
const EXT = [{ textPositions: "extended" }];

describe("no-hardcoded-text — any letter, nonAscii, text positions", () => {
  tsxTester().run("stapel/no-hardcoded-text", text, {
    valid: [
      // Fixed twins.
      `const x = <button>{t("auth.sign_in")}</button>;`,
      `const x = <Button label={t("save")} />;`,
      // Exempt positions, even with nonAscii.
      { code: `import x from "./данные";`, options: NON_ASCII },
      { code: `const m = { "ключ": 1 };`, options: NON_ASCII },
      { code: `const s = t("key", { defaultValue: "Текст" });`, options: NON_ASCII },
      { code: `const e = defineEvent({ name: "a.b.c", description: "Описание" });`, options: NON_ASCII },
      { code: `const x = <div className="текст" data-x="значение" />;`, options: NON_ASCII },
      // Technical literals and non-text positions (ASCII).
      `const x = <Button variant="primary text" />;`,
      `const k = "appeals.list:item/open";`,
      { code: `console.log("Loading the user profile");`, options: EXT },
      { code: `throw new Error("Something went very wrong");`, options: EXT },
      // Classic scope: the new positions stay silent without the option.
      `const x = <Field label="Email address" />;`,
      `toast.success("Settings saved");`,
      // Keys and identifiers are not copy.
      { code: `const x = <Alert message="awaitingScan" />;`, options: EXT },
      { code: "const x = <Cell label={`fontSize.${name}`} />;", options: EXT },
      `throw new Error("Something went very wrong");`,
      // Without nonAscii a non-ASCII literal outside a text position passes.
      `const m = { code: "Ошибка сервера" };`,
    ],
    invalid: [
      // A1: a Cyrillic JSX text node (was never prose under /[A-Za-zÀ-ɏ]/).
      { code: `const x = <button>Войти в систему</button>;`, errors: [{ messageId: "hardcoded" }] },
      { code: `const x = <span>提交</span>;`, errors: [{ messageId: "nonAscii" }], options: NON_ASCII },
      { code: `const x = <input placeholder="Введите адрес" />;`, errors: [{ messageId: "hardcoded" }] },
      // New text positions.
      { code: `const x = <span>{"Choose a plan"}</span>;`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `const x = <Field label="Email address" />;`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `const x = <Popconfirm okText="Delete forever" />;`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `toast.success("Settings saved");`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `message.error({ content: "Upload failed" });`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `document.title = "Inbox overview";`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: "const x = <p title={`Hello there ${name}`} />;", options: EXT, errors: [{ messageId: "hardcoded" }] },
      // A4: copy outside text positions — nonAscii catches it in any position.
      { code: `const m = { code: "Ошибка сервера" };`, options: NON_ASCII, errors: [{ messageId: "nonAscii" }] },
      { code: "const f = `${n} заявок`;", options: NON_ASCII, errors: [{ messageId: "nonAscii" }] },
      // console / Error are exempt only for ASCII.
      { code: `console.log("Загрузка");`, options: NON_ASCII, errors: [{ messageId: "nonAscii" }] },
      { code: `throw new Error("Ошибка");`, options: NON_ASCII, errors: [{ messageId: "nonAscii" }] },
    ],
  });
});

describe("no-cyrillic-source — scripts: non-latin", () => {
  tsxTester().run("stapel/no-cyrillic-source", script, {
    valid: [
      // Latin with diacritics passes; default scope ignores other scripts.
      { code: `// café, naïve, Zürich\nconst x = 1;`, options: [{ scripts: "non-latin" }] },
      `// 注释\nconst x = 1;`,
      `// Ελληνικά\nconst x = 1;`,
      // Literals stay out of scope (rule 2 owns them).
      { code: `const s = "注释";`, options: [{ scripts: "non-latin" }] },
    ],
    invalid: [
      { code: `// 注释\nconst x = 1;`, options: [{ scripts: "non-latin" }], errors: [{ messageId: "nonEnglishComment" }] },
      { code: `// Ελληνικά\nconst x = 1;`, options: [{ scripts: "non-latin" }], errors: [{ messageId: "nonEnglishComment" }] },
      { code: `const 名前 = 1;`, options: [{ scripts: "non-latin" }], errors: [{ messageId: "nonEnglishIdentifier" }] },
      { code: `// Русский\nconst x = 1;`, options: [{ scripts: "non-latin" }], errors: [{ messageId: "nonEnglishComment" }] },
    ],
  });
});

describe("no-raw-colors — anywhere", () => {
  tsxTester().run("stapel/no-raw-colors", colors, {
    valid: [
      // A5 without the option: canvas paint is not a colour context.
      { code: `ctx.fillStyle = "#1d1d1f";`, settings: TOKEN_SETTINGS },
      // Fixed twin.
      { code: `ctx.fillStyle = cssVar("text");`, settings: TOKEN_SETTINGS, options: [{ anywhere: true }] },
      // Not a colour as a whole, or an address.
      { code: `const s = "see #abc for details";`, settings: TOKEN_SETTINGS, options: [{ anywhere: true }] },
      { code: `const x = <a href="#add">x</a>;`, settings: TOKEN_SETTINGS, options: [{ anywhere: true }] },
      { code: `const m = { "#fff": 1 };`, settings: TOKEN_SETTINGS, options: [{ anywhere: true }] },
    ],
    invalid: [
      // A5: canvas paint.
      { code: `ctx.fillStyle = "#1d1d1f";`, settings: TOKEN_SETTINGS, options: [{ anywhere: true }], errors: [{ messageId: "rawColor" }] },
      { code: `const chart = { series: [{ lineColour: "rgba(0, 0, 0, .4)" }] };`, settings: TOKEN_SETTINGS, options: [{ anywhere: true }], errors: [{ messageId: "rawColor" }] },
      { code: "const c = `rgba(${r}, ${g}, ${b}, 0.5)`;", settings: TOKEN_SETTINGS, options: [{ anywhere: true }], errors: [{ messageId: "rawColor" }] },
      { code: `paint("oklch(0.7 0.1 200)");`, settings: TOKEN_SETTINGS, options: [{ anywhere: true }], errors: [{ messageId: "rawColor" }] },
      { code: `const m = color("color-mix(in srgb, red 50%, blue)");`, settings: TOKEN_SETTINGS, options: [{ anywhere: true }], errors: [{ messageId: "rawColor" }] },
      // One defect, one report: a style colour is not reported twice.
      { code: `const s = { color: "#fff" };`, settings: TOKEN_SETTINGS, options: [{ anywhere: true }], errors: [{ messageId: "rawColor" }] },
    ],
  });
});

describe("event-literal-meta — seam", () => {
  const SEAM = [{ seam: true }];
  tsxTester().run("stapel/event-literal-meta", meta, {
    valid: [
      { code: `const m = defineMark({ name: "a.b.status", description: "Status" });`, options: SEAM },
      { code: `const e = defineEvent({ name: "a.b.opened", description: "d", props: { state: prop.oneOf(["x"], "s") } });`, options: SEAM },
      { code: `import { defineEvent as de } from "@stapel/analytics"; const e = de({ name: "a.b.c", description: "d" });`, options: SEAM },
      // Without the option, the old contract only.
      `const d = defineEvent;`,
      `const e = defineEvent({ name: "a.b.c", description: "d", props: { kind: prop.oneOf(["x"], "k") } });`,
    ],
    invalid: [
      { code: `const d = defineEvent;`, options: SEAM, errors: [{ messageId: "indirect" }] },
      { code: `const all = specs.map(defineMark);`, options: SEAM, errors: [{ messageId: "indirect" }] },
      { code: `export { defineEvent as declare } from "@stapel/analytics";`, options: SEAM, errors: [{ messageId: "indirect" }] },
      { code: `const e = defineEvent({ name: "a.b.c", description: "d", props: { kind: prop.oneOf(["x"], "k") } });`, options: SEAM, errors: [{ messageId: "reservedKind" }] },
      { code: `const m = defineMark({ name: "a.b.c", description: "d", props: {} });`, options: SEAM, errors: [{ messageId: "markProps" }] },
      { code: `const m = defineMark({ description: "d" });`, options: SEAM, errors: [{ messageId: "missingName" }] },
      { code: `const m = defineMark({ name: n, description: "d" });`, options: SEAM, errors: [{ messageId: "dynamicName" }] },
    ],
  });
});
