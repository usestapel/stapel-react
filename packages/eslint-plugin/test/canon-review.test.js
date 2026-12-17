// Review round 1 of the canon (PR #17): every new behaviour with its defect
// reproduced and its inversion (the fixed twin, or the option off) silent.
import { describe, expect, it } from "vitest";
import { Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";
import seamRule from "../rules/interaction-through-seam.js";
import testidRule from "../rules/no-literal-testid.js";
import textRule from "../rules/no-hardcoded-text.js";
import scriptRule from "../rules/no-cyrillic-source.js";
import colorRule from "../rules/no-raw-colors.js";
import locatorRule from "../rules/e2e-locator-by-id.js";
import waitRule from "../rules/no-fixed-wait.js";
import mockRule from "../rules/no-mock-import.js";
import { matchesAny } from "../lib/glob.js";
import { TOKEN_SETTINGS, tsxTester } from "./helpers.js";

const IX = `import { useInteraction } from "@stapel/analytics";\nconst ix = useInteraction();\n`;
const FAKE = `const ix = (e, h) => h;\n`;

// ── 1. The seam is only what useInteraction() returned ─────────────────────

describe("interaction-through-seam: ix is the hook's binding, nothing else", () => {
  tsxTester().run("stapel/interaction-through-seam", seamRule, {
    valid: [
      // The seam handed down as a prop.
      `function Row({ ix, open }) { const save = () => open(1); return <Button {...ix(opened, { onClick: save })} />; }`,
      IX + `const h = ix(opened, { onClick: open }); const x = <Button onClick={h.onClick} />;`,
    ],
    invalid: [
      // A local fake named ix is not the seam: its result is not a seam value…
      {
        code: FAKE + `const save = () => 1; const h = ix(opened, { onClick: save }); const x = <Button onClick={h.onClick} />;`,
        errors: [{ messageId: "rawHandler" }],
      },
      // …and the real one is checked (inversion of the fake's silence below).
      { code: IX + `const x = <Button {...ix(opened, { onClick: a, onKeyDown: b })} />;`, errors: [{ messageId: "twoCounting" }] },
      // The autofix needs the hook's binding: a map index named ix, a local
      // fake, a text field and an explicit test id are reported, never fixed.
      {
        code: `const x = items.map((it, ix) => <button key={it} onClick={tracked(ev, { id: it }, h)} />);`,
        output: null,
        errors: [{ messageId: "rawHandler" }],
      },
      { code: FAKE + `const x = <Button onClick={tracked(ev, {}, h)} />;`, output: null, errors: [{ messageId: "rawHandler" }] },
      { code: IX + `const x = <Input onChange={tracked(ev, {}, h)} />;`, output: null, errors: [{ messageId: "rawHandler" }] },
      {
        code: IX + `const x = <button data-testid={id} onClick={tracked(ev, {}, h)} />;`,
        output: null,
        errors: [{ messageId: "rawHandler" }],
      },
      {
        code: IX + `const x = <button onClick={tracked(ev, {}, h)} />;`,
        output: IX + `const x = <button {...ix(ev, { onClick: h })} />;`,
        errors: [{ messageId: "rawHandler" }],
      },
    ],
  });

  it("a fake ix is silent where the hook's ix is checked", () => {
    const linter = new Linter({ configType: "flat" });
    const lint = (code) =>
      linter.verify(code, {
        files: ["**/*.tsx"],
        languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
        plugins: { stapel: { rules: { s: seamRule } } },
        rules: { "stapel/s": "error" },
      }, "a.tsx");
    expect(lint(FAKE + `const x = <Button {...ix(opened, { onClick: a, onKeyDown: b })} />;`)).toEqual([]);
    expect(lint(IX + `const x = <Button {...ix(opened, { onClick: a, onKeyDown: b })} />;`).map((m) => m.messageId)).toEqual(["twoCounting"]);
  });
});

// ── 2. Leaf principle: counted exactly once ────────────────────────────────

describe("interaction-through-seam: the leaf principle, exactly once", () => {
  const LEAF_RAW = `function MyButton({ onClick, children }) { return <button onClick={onClick}>{children}</button>; }\n`;
  const LEAF_IX = `function MyButton({ onClick }) { const ix = useInteraction(); return <button {...ix(pressed, { onClick })} />; }\n`;
  tsxTester().run("stapel/interaction-through-seam", seamRule, {
    valid: [
      // Shape 1: a forwarded parameter is exempt on a DOM element…
      LEAF_RAW,
      `const MyButton = memo(({ onPress }) => <button onClick={onPress} />);`,
      `function Field(props) { return <input type="checkbox" onChange={props.onClick} />; }`,
      // Shape 3: …and the caller counts it through the seam.
      LEAF_RAW + IX + `function Page({ go }) { const save = () => go(1); return <MyButton {...ix(saved, { onClick: save })} />; }`,
      // The leaf may count instead, when the caller forwards raw.
      LEAF_IX + `function Page({ go }) { return <MyButton onClick={go} />; }`,
    ],
    invalid: [
      // Shape 2: a local handler meets JSX at the caller — never zero.
      { code: LEAF_RAW + `function Page() { const save = () => persist(1); return <MyButton onClick={save} />; }`, errors: [{ messageId: "rawHandler" }] },
      // A local handler that only hands the act to a parameter whose name does
      // not count: the act is counted nowhere, reported as a forward.
      { code: LEAF_RAW + `function Page({ go }) { const save = () => go(1); return <MyButton onClick={save} />; }`, errors: [{ messageId: "forwardedRaw" }] },
      // A callback's parameter is not a forwarded prop.
      { code: `const x = items.map((it) => <button onClick={it.open} />);`, errors: [{ messageId: "rawHandler" }] },
      // Never twice: the caller's ix and the leaf's ix on the same prop…
      {
        code: LEAF_IX + `function Page({ go }) { const ix = useInteraction(); const save = () => go(1); return <MyButton {...ix(saved, { onClick: save })} />; }`,
        errors: [{ messageId: "doubleCount" }],
      },
      {
        code: LEAF_IX + `function Page({ go }) { const ix = useInteraction(); const h = ix(saved, { onClick: () => go(1) }); return <MyButton onClick={h.onClick} />; }`,
        errors: [{ messageId: "doubleCount" }],
      },
      // …and two counting spreads on one element.
      { code: IX + `const x = <button {...ix(a, { onClick: f })} {...ix(b, { onClick: f })} />;`, errors: [{ messageId: "doubleCount" }] },
    ],
  });
});

// ── 8. What rule 4 now sees ────────────────────────────────────────────────

describe("interaction-through-seam: object props, spreads, DOM properties, imported hooks, links", () => {
  tsxTester().run("stapel/interaction-through-seam", seamRule, {
    valid: [
      // The seam's forms of the same shapes.
      IX + `const x = <Dropdown menu={{ items, ...ix.handlers(picked, { onClick: pick }) }} />;`,
      IX + `const h = ix.handlers(rowOpened, { onClick: open }); const x = <Table onRow={() => ({ onClick: h.onClick })} />;`,
      IX + `const x = <div {...{ ...ix(opened, { onClick: open }) }} />;`,
      `const x = <Table rowSelection={{ selectedRowKeys: keys }} pagination={{ pageSize: 20 }} />;`,
      IX + `import { useDrag } from "@use-gesture/react";\nconst bind = useDrag(ix.untracked(board, "stream", { onDrag: move }).onDrag);`,
      IX + `import { useDrag } from "react-dnd";\nconst [, drag] = useDrag(() => ({ type: "card", end: ix.handlers(moved, { onDragEnd: drop }).onDragEnd }));`,
      IX + `import hotkeys from "hotkeys-js";\nhotkeys("ctrl+k", ix.handlers(paletteOpened, { onKeyDown: open }).onKeyDown);`,
      `el.onclick = null;`,
      `window.addEventListener(ev, h);`,
      { code: `el.onclick = h;`, filename: "/app/src/seam/dom.ts", options: [{ listenerFiles: ["**/seam/**"] }] },
      `const x = <div className={cn({ "overflow-hidden": open })} />;`,
      IX + `const x = <div className={cn({ "overflow-y-auto": true })} {...ix.scroll(listScrolled)} />;`,
      IX + `const x = <Dropdown {...ix(menuOpened, { onOpenChange: setOpen })} />;`,
      `const x = React.createElement("div", { className: "a" });`,
      // Links through the seam, or carrying a mark, or forwarding a parent's spread.
      IX + `const x = <a href="/help" {...ix(helpOpened, { onClick: noop })}>x</a>;`,
      IX + `const x = <Link to="/x" {...ix.mark(homeLink)}>x</Link>;`,
      `function MyLink({ to, ...rest }) { return <Link to={to} {...rest} />; }`,
      `const x = <a name="top" />;`,
    ],
    invalid: [
      { code: `const save = () => 1; const x = <Dropdown menu={{ items, onClick: save }} />;`, errors: [{ messageId: "rawHandler", data: { prop: "menu.onClick", kind: "pointer", el: "Dropdown", fix: "{ ...ix.handlers(event, { onClick: handler }) } inside menu" } }] },
      { code: `const h = () => 1; const x = <Table onRow={() => ({ onClick: h })} />;`, errors: [{ messageId: "rawHandler" }] },
      { code: `const h = () => 1; const x = <Table rowSelection={{ onChange: h }} pagination={{ onChange: h }} />;`, errors: [{ messageId: "rawHandler" }, { messageId: "rawHandler" }] },
      { code: `const save = () => 1; const x = <button {...{ onClick: save }} />;`, errors: [{ messageId: "rawHandler" }] },
      { code: `const save = () => 1; const handlers = { onClick: save }; const x = <button {...handlers} />;`, errors: [{ messageId: "rawHandler" }] },
      { code: `el.onclick = save;`, errors: [{ messageId: "rawDomHandler" }] },
      { code: `const ev = "click"; el.addEventListener(ev, h);`, errors: [{ messageId: "rawListener" }] },
      { code: `import { useDrag } from "@use-gesture/react";\nconst bind = useDrag(({ down }) => go(down));`, errors: [{ messageId: "hookRaw" }] },
      { code: `import { useDrag as useDnd } from "react-dnd";\nconst [, drag] = useDnd(() => ({ type: "card", end: () => go() }));`, errors: [{ messageId: "hookRaw" }] },
      { code: `import { useDrop } from "react-dnd";\nconst [, drop] = useDrop({ accept: "card", drop: (i) => go(i) });`, errors: [{ messageId: "hookRaw" }] },
      { code: `import hotkeys from "hotkeys-js";\nhotkeys("ctrl+k", open);`, errors: [{ messageId: "hookRaw", data: { callee: "hotkeys", prop: "handler", kind: "keyboard" } }] },
      { code: `import key from "hotkeys-js";\nkey("ctrl+k", "editor", open);`, errors: [{ messageId: "hookRaw" }] },
      { code: `const x = <div className={cn({ "overflow-y-auto": tall })} />;`, errors: [{ messageId: "overflow" }] },
      { code: `const set = () => 1; const x = <Dropdown onOpenChange={set} />;`, errors: [{ messageId: "rawHandler" }] },
      { code: `const save = () => 1; const x = React.createElement("button", { onClick: save });`, errors: [{ messageId: "rawHandler" }] },
      { code: `const x = <a href="/help">x</a>;`, errors: [{ messageId: "rawLink", data: { el: "a", attr: "href" } }] },
      { code: `const x = <Link to="/x">x</Link>;`, errors: [{ messageId: "rawLink" }] },
      { code: `const x = <Typography.Link href="/x">x</Typography.Link>;`, errors: [{ messageId: "rawLink" }] },
      // A raw handler on a link is one report, not two.
      { code: `const go = () => 1; const x = <a href="/x" onClick={go}>x</a>;`, errors: [{ messageId: "rawHandler" }] },
    ],
  });
});

// ── 9. Privacy of props functions ──────────────────────────────────────────

describe("interaction-through-seam: what a props function may read", () => {
  const on = (props) => IX + `const x = <button {...ix(opened, { onClick: open }, { props: ${props} })} />;`;
  tsxTester().run("stapel/interaction-through-seam", seamRule, {
    valid: [
      on(`{ id: row.id }`),
      on(`() => ({ id: row.key })`), // a closure's .key is not the event's
      IX + `const STATIC = { tab: "all" };\nconst x = <button {...ix(opened, { onClick: open }, { props: STATIC })} />;`,
    ],
    invalid: [
      { code: IX + `const mk = (e) => ({ q: e.target.value });\nconst x = <button {...ix(opened, { onClick: open }, { props: mk })} />;`, errors: [{ messageId: "propsNotInline" }] },
      { code: on(`(e) => ({ k: e.key })`), errors: [{ messageId: "propsReadsInput", data: { read: "key" } }] },
      { code: on(`({ key }) => ({ k: key })`), errors: [{ messageId: "propsReadsInput", data: { read: "key" } }] },
      { code: on(`(e) => ({ d: e.nativeEvent })`), errors: [{ messageId: "propsReadsInput", data: { read: "nativeEvent" } }] },
      { code: on(`(e) => ({ d: e.data })`), errors: [{ messageId: "propsReadsInput", data: { read: "data" } }] },
      { code: on(`() => ({ s: String(window.getSelection()) })`), errors: [{ messageId: "propsReadsInput", data: { read: "getSelection" } }] },
      { code: on(`(e) => ({ s: e["curr" + "entTarget"] })`), errors: [{ messageId: "propsReadsInput", data: { read: "[computed]" } }] },
      { code: on(`(e) => ({ s: new FormData(form).get("q") })`), errors: [{ messageId: "propsReadsInput", data: { read: "FormData" } }] },
    ],
  });
});

// ── 5, 6. Paths are judged relative to the project, listener files are named ─

describe("path scopes are relative to cwd", () => {
  const verify = (rule, code, cwd, file, options) =>
    new Linter({ configType: "flat", cwd }).verify(code, {
      files: ["**/*.{js,jsx,ts,tsx}"],
      languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
      plugins: { stapel: { rules: { r: rule } } },
      rules: { "stapel/r": options ? ["error", options] : "error" },
    }, `${cwd}/${file}`);

  it("a checkout under …/analytics/ does not exempt listeners", () => {
    const cwd = "/home/dev/analytics/app";
    const opts = { listenerFiles: ["**/analytics/**"] };
    expect(verify(seamRule, `el.addEventListener("click", h);`, cwd, "src/X.jsx", opts)).toHaveLength(1);
    expect(verify(seamRule, `el.addEventListener("click", h);`, cwd, "src/analytics/collector.js", opts)).toHaveLength(0);
  });

  it("a checkout under …/tests/ does not make every file a test", () => {
    const cwd = "/home/dev/tests/app";
    expect(verify(testidRule, `const x = <b data-testid="row" />;`, cwd, "src/Row.jsx")).toHaveLength(1);
    expect(verify(testidRule, `const x = <b data-testid="row" />;`, cwd, "src/tests/Row.jsx")).toHaveLength(0);
    expect(verify(locatorRule, `await page.getByText("Save").click();`, "/home/dev/e2e/app", "src/x.ts")).toHaveLength(0);
    expect(verify(locatorRule, `await page.getByText("Save").click();`, "/home/dev/e2e/app", "e2e/x.ts")).toHaveLength(1);
  });

  it("no listener file by default", () => {
    expect(verify(seamRule, `el.addEventListener("click", h);`, "/w", "src/hooks/useOutside.ts")).toHaveLength(1);
    expect(verify(seamRule, `el.addEventListener("click", h);`, "/w", "src/analytics/x.ts")).toHaveLength(1);
  });

  it("matchesAny ignores a leading slash and never tries absolute suffixes", () => {
    expect(matchesAny("/src/analytics/x.ts", ["**/analytics/**"])).toBe(true);
    expect(matchesAny("/src/x.ts", ["**/analytics/**"])).toBe(false);
    expect(matchesAny("/src/x.ts", ["src/*.ts"])).toBe(true);
  });
});

// ── 10. Copy in text positions ─────────────────────────────────────────────

describe("no-hardcoded-text (extended): text positions are copy, whatever their shape", () => {
  const EXT = [{ textPositions: "extended" }];
  tsxTester().run("stapel/no-hardcoded-text", textRule, {
    valid: [
      // The same strings outside text positions stay technical.
      { code: `const k = "loading...";`, options: EXT },
      { code: `const s = state === "close" ? 1 : 2;`, options: EXT },
      { code: `const x = <Button type="primary" htmlType="submit" />;`, options: EXT },
      { code: "const x = <Cell label={`fontSize.${name}`} />;", options: EXT },
      { code: `const x = <Select options={[{ value: "first_option", key: "a" }]} />;`, options: EXT },
      // Classic scope keeps its exemptions.
      `const x = <p>loading...</p>;`,
      `const x = <p>OK</p>;`,
      `const x = <Select options={[{ label: "First option" }]} />;`,
    ],
    invalid: [
      { code: `const x = <p>loading...</p>;`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `const x = <span title="close">x</span>;`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: "const x = <p>{`${n} items`}</p>;", options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `const x = <p>{ok ? "Yes" : "No"}</p>;`, options: EXT, errors: [{ messageId: "hardcoded" }, { messageId: "hardcoded" }] },
      { code: `const x = <><b>OK</b><b>Add</b></>;`, options: EXT, errors: [{ messageId: "hardcoded" }, { messageId: "hardcoded" }] },
      { code: `const x = <Select options={[{ label: "First option", value: 1 }]} />;`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `const x = <Menu items={[{ key: "a", label: "Open file" }]} />;`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `const x = <Form.Item rules={[{ required: true, message: "Please enter your email" }]} />;`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `const x = <Table columns={[{ title: "Name", dataIndex: "name" }]} />;`, options: EXT, errors: [{ messageId: "hardcoded" }] },
      { code: `const x = <Result subTitle="Order number 42" />;`, options: EXT, errors: [{ messageId: "hardcoded" }] },
    ],
  });
});

// ── Rule 3: English only ───────────────────────────────────────────────────

describe("no-cyrillic-source: english script and code literals", () => {
  const EN = [{ scripts: "english" }];
  const LIT = [{ scripts: "english", literals: true }];
  tsxTester().run("stapel/no-cyrillic-source", scriptRule, {
    valid: [
      // Latin with diacritics passes "non-latin"…
      { code: `const café = 1;`, options: [{ scripts: "non-latin" }] },
      // …literals are not checked without the option…
      { code: `const a = t("Сохранить"); const m = { "Привет": 1 };`, options: EN },
      // …and copy literals are the text rule's, not this one's.
      { code: `const a = "Привет";`, options: LIT },
      { code: `const a = t("auth.sign_in"); const e = defineEvent({ name: "a.b.c", description: "Opened" });`, options: LIT },
    ],
    invalid: [
      { code: `const café = 1;`, options: EN, errors: [{ messageId: "nonEnglishIdentifier", data: { name: "café", script: "Latin with diacritics" } }] },
      { code: `// a naïve note\nconst a = 1;`, options: EN, errors: [{ messageId: "nonEnglishComment", data: { text: "naïve", script: "Latin with diacritics" } }] },
      { code: `const a = t("Сохранить");`, options: LIT, errors: [{ messageId: "nonEnglishLiteral", data: { text: "Сохранить", where: "an i18n key", script: "Cyrillic" } }] },
      { code: `const m = { "Привет": 1 };`, options: LIT, errors: [{ messageId: "nonEnglishLiteral", data: { text: "Привет", where: "an object key", script: "Cyrillic" } }] },
      {
        code: `const e = defineEvent({ name: "a.b.c", description: "Открыто", props: { s: prop.oneOf(["a"], "Состояние") } });`,
        options: LIT,
        errors: [{ messageId: "nonEnglishLiteral" }, { messageId: "nonEnglishLiteral" }],
      },
    ],
  });

  it("holds no state between two configurations of the rule in one run", () => {
    // Both instances are created before the traversal: a module-level regex
    // set in create() would make the first one use the second's script.
    const messages = new Linter({ configType: "flat" }).verify(`// Ελληνικά\nconst a = 1;`, {
      plugins: { s: { rules: { cyr: scriptRule, all: scriptRule } } },
      rules: { "s/cyr": ["error", { scripts: "cyrillic" }], "s/all": ["error", { scripts: "non-latin" }] },
    });
    expect(messages.map((m) => m.ruleId)).toEqual(["s/all"]);
  });
});

// ── Colours on canvas ──────────────────────────────────────────────────────

describe("no-raw-colors (anywhere): canvas paint is a colour context", () => {
  const ANY = [{ anywhere: true }];
  tsxTester().run("stapel/no-raw-colors", colorRule, {
    valid: [
      { code: `ctx.strokeStyle = "red";`, settings: TOKEN_SETTINGS },
      { code: `ctx.fillStyle = cssVar("brand");`, options: ANY, settings: TOKEN_SETTINGS },
      { code: `ctx.font = "12px serif";`, options: ANY, settings: TOKEN_SETTINGS },
    ],
    invalid: [
      { code: `ctx.strokeStyle = "red";`, options: ANY, settings: TOKEN_SETTINGS, errors: [{ messageId: "rawColor" }] },
      { code: `ctx.shadowColor = "black";`, options: ANY, settings: TOKEN_SETTINGS, errors: [{ messageId: "rawColor" }] },
      { code: `ctx.fillStyle = "#1d1d1f";`, options: ANY, settings: TOKEN_SETTINGS, errors: [{ messageId: "rawColor" }] },
    ],
  });
});

// ── 11. E2E accuracy ───────────────────────────────────────────────────────

describe("e2e-locator-by-id: scoping by role, page shortcuts, literal ids", () => {
  const E2E = "/app/e2e/a.spec.ts";
  tsxTester().run("stapel/e2e-locator-by-id", locatorRule, {
    valid: [
      // Scopes by role, acts by id.
      { code: `await page.getByRole("dialog").getByTestId(tid(saved)).click();`, filename: E2E },
      { code: `const dialog = page.getByRole("dialog"); await dialog.getByTestId(tid(saved)).click();`, filename: E2E },
      // A locator's own string arguments are values, not selectors.
      { code: `const f = page.getByTestId(tid(email)); await f.fill("a@b.c"); await f.press("Enter");`, filename: E2E },
      { code: `await page.getByTestId(tid(row, id)).dispatchEvent("click");`, filename: E2E },
      { code: `await page.locator(sel).click();`, filename: E2E },
      { code: `await page.getByTestId(tid(row, id)).filter({ visible: true }).click();`, filename: E2E },
    ],
    invalid: [
      { code: `await page.click("text=Save");`, filename: E2E, errors: [{ messageId: "selector" }] },
      { code: `await page.fill("#email", "x");`, filename: E2E, errors: [{ messageId: "selector" }] },
      { code: `await page.getByTestId("literal-save").click();`, filename: E2E, errors: [{ messageId: "literalId" }] },
      { code: "await expect(page.getByTestId(`row-${id}`)).toBeVisible();", filename: E2E, errors: [{ messageId: "literalId" }] },
      { code: `await page.getByRole("button").dispatchEvent("click");`, filename: E2E, errors: [{ messageId: "byCopy" }] },
      { code: `await page.getByRole("textbox").clear();`, filename: E2E, errors: [{ messageId: "byCopy" }] },
      { code: `let b; b = page.getByText("x"); await b.click();`, filename: E2E, errors: [{ messageId: "byCopy" }] },
      { code: `const sel = "button.primary"; await page.locator(sel).click();`, filename: E2E, errors: [{ messageId: "byCopy" }] },
      { code: `await page.getByTestId(tid(row)).filter({ hasText: "Alice" }).click();`, filename: E2E, errors: [{ messageId: "byCopy" }] },
      { code: `await page.mouse.click(10, 20);`, filename: E2E, errors: [{ messageId: "coordinates" }] },
      { code: `await page.getByText("Save").click();`, filename: "/app/tests/login.spec.ts", errors: [{ messageId: "byCopy" }] },
    ],
  });
});

describe("no-fixed-wait: timers/promises", () => {
  const E2E = "/app/e2e/a.spec.ts";
  tsxTester().run("stapel/no-fixed-wait", waitRule, {
    valid: [
      { code: `import { setImmediate } from "node:timers/promises";\nawait setImmediate();`, filename: E2E },
      { code: `const setTimeout = (f) => f();\nawait setTimeout(500);`, filename: E2E },
    ],
    invalid: [
      { code: `import { setTimeout as sleep2 } from "node:timers/promises";\nawait sleep2(500);`, filename: E2E, errors: [{ messageId: "fixed" }] },
      { code: `import { setTimeout } from "timers/promises";\nawait setTimeout(ms);`, filename: E2E, errors: [{ messageId: "fixed" }] },
      { code: `import * as timers from "node:timers/promises";\nawait timers.setTimeout(500);`, filename: E2E, errors: [{ messageId: "fixed" }] },
    ],
  });
});

// ── 4. Product code reads no mock data ─────────────────────────────────────

describe("no-mock-import", () => {
  tsxTester().run("stapel/no-mock-import", mockRule, {
    valid: [
      `import { t } from "./i18n";`,
      `import { mockup } from "./mockup";`,
      `import seedrandom from "seedrandom";`,
    ],
    invalid: [
      { code: `import { COPY } from "./fixtures/copy.fixture";`, errors: [{ messageId: "mockImport", data: { source: "./fixtures/copy.fixture", part: "fixtures" } }] },
      { code: `import { rows } from "../mocks/rows";`, errors: [{ messageId: "mockImport" }] },
      { code: `export { seed } from "@/seed/users";`, errors: [{ messageId: "mockImport" }] },
      { code: `const m = await import("./api.mock");`, errors: [{ messageId: "mockImport" }] },
      { code: `const m = require("./__mocks__/api");`, errors: [{ messageId: "mockImport" }] },
    ],
  });
});

// ── no-literal-testid: a same-file constant is a literal ───────────────────

describe("no-literal-testid: constants", () => {
  tsxTester().run("stapel/no-literal-testid", testidRule, {
    valid: [`function A({ testId }) { const id = testId; return <b data-testid={id} />; }`],
    invalid: [{ code: `const TID = "save";\nconst x = <Button data-testid={TID} />;`, errors: [{ messageId: "literal" }] }],
  });
});
