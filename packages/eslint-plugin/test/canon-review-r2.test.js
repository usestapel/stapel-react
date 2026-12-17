// Review round 2 of the canon (PR #17): each defect reproduced as an invalid
// case, its fixed twin (or the inversion) as a valid one.
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import tsParser from "@typescript-eslint/parser";
import seamRule from "../rules/interaction-through-seam.js";
import textRule from "../rules/no-hardcoded-text.js";
import scriptRule from "../rules/no-cyrillic-source.js";
import mockRule from "../rules/no-mock-import.js";
import { canon } from "../index.js";
import { tsxTester } from "./helpers.js";

const EXT = [{ textPositions: "extended" }];
const CANON_TEXT = [{ nonAscii: true, textPositions: "extended" }];
const hard = { messageId: "hardcoded" };

// ── 1. Text positions: only what is rendered ───────────────────────────────

describe("no-hardcoded-text (extended): values the code reads are not copy", () => {
  tsxTester().run("stapel/no-hardcoded-text", textRule, {
    valid: [
      // Comparison operands, also as the test of ?: and the left of &&.
      { code: `const x = <p>{status === "declined" ? a : b}</p>;`, options: EXT },
      { code: `const x = <p>{panel === "loading" && <Spin />}</p>;`, options: EXT },
      { code: `const x = <p>{mode != "Draft" || <Badge />}</p>;`, options: EXT },
      { code: `const x = <li title={role === "menuitemradio" ? a : b} />;`, options: EXT },
      // The right side of a typeof comparison.
      { code: `const x = <p>{typeof value === "string" ? value : null}</p>;`, options: EXT },
      // A switch case test.
      { code: `const x = <p>{(() => { switch (s) { case "Declined": return a; default: return b; } })()}</p>;`, options: EXT },
      // The object of a member call: an id array, a split string.
      { code: `const x = <p>{(["all", "debtors", "paid"]).map((k) => <b key={k}>{t(k)}</b>)}</p>;`, options: EXT },
      { code: `const x = <p>{"Monday Tuesday".split(" ").length}</p>;`, options: EXT },
      // Object keys, and a non-copy key's value inside a text attribute's object.
      { code: `const x = <p>{{ Declined: 1, Paid: 2 }[s]}</p>;`, options: EXT },
      { code: `const x = <Select options={[{ value: cond ? "Paid" : "Debtors", label: t("paid") }]} />;`, options: EXT },
      // Arguments of a call that is not a text sink.
      { code: `const x = <p>{format(date, "Do MMMM")}</p>;`, options: EXT },
      { code: `const x = <p>{lookup("Total amount")}</p>;`, options: EXT },
      // The canon options keep non-ASCII copy reported anywhere; ASCII values stay silent.
      { code: `const x = <p>{status === "declined" ? t("a") : t("b")}</p>;`, options: CANON_TEXT },
    ],
    invalid: [
      // A direct child renders, whatever its shape.
      { code: `const x = <p>{"GET"}</p>;`, options: EXT, errors: [hard] },
      // Both branches of ?:, the operands left out.
      { code: `const x = <p>{status === "declined" ? "Declined by owner" : "Pending review"}</p>;`, options: EXT, errors: [hard, hard] },
      { code: `const x = <p>{a ? (b ? "One more" : "Two more") : "Three more"}</p>;`, options: EXT, errors: [hard, hard, hard] },
      { code: `const x = <li title={open ? "Close panel" : "Open panel"} />;`, options: EXT, errors: [hard, hard] },
      // The right side of && / || / ??.
      { code: `const x = <p>{busy && "Saving changes"}</p>;`, options: EXT, errors: [hard] },
      { code: `const x = <p>{name || "Anonymous user"}</p>;`, options: EXT, errors: [hard] },
      { code: `const x = <p>{name ?? "Anonymous user"}</p>;`, options: EXT, errors: [hard] },
      // String concatenation and templates that end up rendered.
      { code: `const x = <p>{"Hello, " + name}</p>;`, options: EXT, errors: [hard] },
      { code: "const x = <p>{`Total: ${n}`}</p>;", options: EXT, errors: [hard] },
      { code: "const x = <p>{`${ok ? \"Paid in full\" : \"Unpaid\"}`}</p>;", options: EXT, errors: [hard, hard] },
      // Text attributes, copy keys and sinks stay text positions.
      { code: `const x = <Select options={[{ value: "paid", label: ok ? "Paid" : "Unpaid" }]} />;`, options: EXT, errors: [hard, hard] },
      { code: `toast.success(ok ? "Settings saved" : "Nothing changed");`, options: EXT, errors: [hard, hard] },
      { code: `message.error({ content: "Upload failed" });`, options: EXT, errors: [hard] },
      // Non-ASCII in a read position is still (a)'s.
      { code: `const x = <p>{status === "отклонено" ? a : b}</p>;`, options: CANON_TEXT, errors: [{ messageId: "nonAscii" }] },
    ],
  });
});

// ── 2. Leaf principle: a forwarded prop is exempt only when its caller is checked ─

describe("interaction-through-seam: forwarded props whose callers are not checked", () => {
  // Each case names its param; the message carries it (asserted below).
  const fwd = () => ({ messageId: "forwardedRaw" });
  tsxTester().run("stapel/interaction-through-seam", seamRule, {
    valid: [
      // Counting names: the caller is the place that is checked.
      `function Btn({ onClick, children }) { return <button onClick={onClick}>{children}</button>; }`,
      `function Row({ item, onPress }) { return <li onClick={onPress}>{item.name}</li>; }`,
      // The renamed chain stays clean: Mid onPress → Leaf onClick.
      `function Leaf({ onClick }) { return <button onClick={onClick} />; }\nfunction Mid({ onPress }) { return <Leaf onClick={onPress} />; }`,
      // The fixed twin of each invalid case: counted here through the seam.
      `import { useInteraction } from "@stapel/analytics";\nfunction Btn({ action }) { const ix = useInteraction(); return <button {...ix(pressed, { onClick: action })} />; }`,
      // A same-file leaf that counts the prop itself takes a raw forward.
      `function MyButton({ onClick }) { const ix = useInteraction(); return <button {...ix(pressed, { onClick })} />; }\nfunction Page({ go }) { return <MyButton onClick={go} />; }`,
      // cloneElement with a counting forwarded prop, or through the seam.
      `import { cloneElement } from "react";\nfunction Clone({ child, onClick }) { return cloneElement(child, { onClick }); }`,
      `import { cloneElement } from "react";\nimport { useInteraction } from "@stapel/analytics";\nfunction Clone({ child, go }) { const ix = useInteraction(); return cloneElement(child, ix(opened, { onClick: go })); }`,
      `const x = cloneElement(child, { className: "a" });`,
    ],
    invalid: [
      { code: `function Btn({ action, children }) { return <button onClick={action}>{children}</button>; }`, errors: [fwd("action")] },
      { code: `function Row2({ item, select }) { return <li onClick={select}>{item.name}</li>; }`, errors: [fwd("select")] },
      { code: `function Btn(props) { return <button onClick={props.action} />; }`, errors: [fwd("action")] },
      // A leaf-only verb is plumbing at the caller: counted nowhere.
      { code: `function Field(props) { return <input type="checkbox" onChange={props.onToggle} />; }`, errors: [fwd("onToggle")] },
      // Onto a component the file does not see count it.
      { code: `function Mid({ action }) { return <Leaf onClick={action} />; }`, errors: [fwd("action")] },
      { code: `function M({ pick }) { return <Dropdown menu={{ items, onClick: pick }} />; }`, errors: [fwd("pick")] },
      // cloneElement props, like createElement props.
      { code: `import { cloneElement } from "react";\nfunction Clone({ child, go }) { return cloneElement(child, { onClick: go }); }`, errors: [fwd("go")] },
      { code: `import { cloneElement } from "react";\nfunction Clone2({ children }) { const f = () => 1; return cloneElement(children, { onClick: f }); }`, errors: [{ messageId: "rawHandler" }] },
      { code: `const f = () => 1; const x = React.cloneElement(child, { onKeyDown: f });`, errors: [{ messageId: "rawHandler" }] },
    ],
  });

  it("the message names the prop to rename and the place to count", async () => {
    const [m] = await lintCanonMessages("src/Btn.jsx", `export function Btn({ action }) { return <button onClick={action} />; }`);
    expect(m).toContain('"action" of <Btn> reaches "onClick" (pointer) on <button>');
    expect(m).toContain("Rename the prop to a counting name");
    expect(m).toContain("{...ix(event, { onClick: handler })}");
  });

  it("the reviewer's Leaf2 probe: the wrapper is reported, the caller cannot be", async () => {
    const code = `function Btn({ action, children }) { return <button onClick={action}>{children}</button>; }
function Row2({ item, select }) { return <li onClick={select}>{item.name}</li>; }
export function Page({ items }) {
  const save = () => 1;
  const pick = (id) => id;
  return <div>{items.map((it) => <Row2 key={it.id} item={it} select={pick} />)}<Btn action={save}>x</Btn></div>;
}
`;
    const out = await lintCanon("src/Leaf2.jsx", code);
    expect(out.filter((m) => m.startsWith("interaction-through-seam"))).toEqual([
      "interaction-through-seam:forwardedRaw@1",
      "interaction-through-seam:forwardedRaw@2",
    ]);
  });
});

// ── 3. i18n default text is code too ───────────────────────────────────────

describe("no-cyrillic-source (literals): only the key of an i18n call is the key", () => {
  const LIT = [{ scripts: "english", literals: true }];
  const where = (w, text = "Сохранить") => ({ messageId: "nonEnglishLiteral", data: { text, where: w, script: "Cyrillic" } });
  tsxTester().run("stapel/no-cyrillic-source", scriptRule, {
    valid: [
      { code: `const a = t("save", { defaultValue: "Save" });`, options: LIT },
      { code: `const a = t("save", "Save");`, options: LIT },
      { code: `const a = t("save", { count: n });`, options: LIT },
      // Without the option (resource, mock and test files) defaults are data.
      { code: `const a = t("save", { defaultValue: "Сохранить" });`, options: [{ scripts: "english" }] },
      // A callback inside the options is its own code.
      { code: `const a = t("save", { fmt: (x) => x });`, options: LIT },
    ],
    invalid: [
      { code: `const a = t("save", { defaultValue: "Сохранить" });`, options: LIT, errors: [where("an i18n default")] },
      { code: `const a = t("save", "Сохранить");`, options: LIT, errors: [where("an i18n default")] },
      { code: `const a = i18n.t("save", { defaultValue: "Сохранить" });`, options: LIT, errors: [where("an i18n default")] },
      { code: "const a = t(\"items\", `${n} заявок`);", options: LIT, errors: [where("an i18n default", "заявок")] },
      // The key itself stays an i18n key.
      { code: `const a = t("Сохранить", "Сохранить");`, options: LIT, errors: [where("an i18n key"), where("an i18n default")] },
    ],
  });

  it("in the preset: reported in product code, silent in a resource file", async () => {
    const code = `export const a = t("save", { defaultValue: "Сохранить" });`;
    expect(await lintCanon("src/a.ts", code)).toEqual(["no-cyrillic-source:nonEnglishLiteral@1"]);
    expect(await lintCanon("src/i18n/setup.ts", code)).toEqual([]);
  });
});

// ── Measured on the first consumer: a module NAMED fixtures is mock data ───

describe("mock modules by name: fixtures.ts, mocks.ts", () => {
  tsxTester().run("stapel/no-mock-import", mockRule, {
    // A module named seed is not mock data by its name (canon-followups.test.js).
    valid: [`import { a } from "./fixtureSupport";`, `import { a } from "./mockup";`, `import { a } from "./seeding.js";`],
    invalid: [
      { code: `import { createFixtureApi } from "./fixtures.js";`, errors: [{ messageId: "mockImport", data: { source: "./fixtures.js", part: "fixtures.js" } }] },
      { code: `import rows from "../mocks";`, errors: [{ messageId: "mockImport" }] },
      { code: `const s = await import("./__mocks__.ts");`, errors: [{ messageId: "mockImport" }] },
    ],
  });

  it("in the preset: the module's data is silent, product code importing it is reported", async () => {
    const data = `export const SURNAMES = ["Петров", "Каменева"];`;
    expect(await lintCanon("src/finance/fixtures.ts", data)).toEqual([]);
    expect(await lintCanon("src/finance/mocks.ts", data)).toEqual([]);
    // Inversion: the same data in a product module is reported.
    expect(await lintCanon("src/finance/model.ts", data)).toEqual(["no-hardcoded-text:nonAscii@1", "no-hardcoded-text:nonAscii@1"]);
    expect(await lintCanon("src/finance/api.ts", `export { createFixtureApi } from "./fixtures.js";`)).toEqual(["no-mock-import:mockImport@1"]);
  });
});

// ── helpers ────────────────────────────────────────────────────────────────

const PKG_ROOT = fileURLToPath(new URL("..", import.meta.url));

async function lintCanonMessages(path, code) {
  return (await lintCanonRaw(path, code)).filter((m) => m.ruleId === "stapel/interaction-through-seam").map((m) => m.message);
}

async function lintCanon(path, code) {
  return (await lintCanonRaw(path, code)).map((m) => `${m.ruleId?.replace("stapel/", "")}:${m.messageId}@${m.line}`);
}

async function lintCanonRaw(path, code) {
  const eslint = new ESLint({
    cwd: PKG_ROOT,
    overrideConfigFile: true,
    overrideConfig: [
      { files: ["**/*.{ts,tsx,js,jsx}"], languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } } },
      ...canon,
    ],
  });
  const [r] = await eslint.lintText(code, { filePath: `${PKG_ROOT}__r2__/${path}` });
  return r.messages;
}
