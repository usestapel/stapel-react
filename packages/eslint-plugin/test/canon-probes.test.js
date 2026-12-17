// The reviewer's probes for the canon preset (PR #17, round 1), each pinned
// to the exact findings it must produce: one `line rule:messageId` per report.
// A probe line that the canon cannot see is listed in the rule docs' blind
// spots and asserted here as silent, so a later change in either direction is
// a visible diff.
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { canon } from "../index.js";

const PKG_ROOT = fileURLToPath(new URL("..", import.meta.url));

function lint(fix = false) {
  return new ESLint({
    cwd: PKG_ROOT,
    fix,
    overrideConfigFile: true,
    overrideConfig: [
      { files: ["**/*.{js,jsx}"], languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } } },
      ...canon,
    ],
  });
}

async function findings(path, code) {
  const [r] = await lint().lintText(code, { filePath: `${PKG_ROOT}__probe__/${path}` });
  return r.messages.map((m) => `${m.line} ${m.ruleId?.replace("stapel/", "")}:${m.messageId}`);
}

const PROBES = {
  "src/Seam.jsx": {
    code: `import { useInteraction } from "@stapel/analytics";
import { createElement, useCallback, useRef, useEffect } from "react";
import { useDrag } from "@use-gesture/react";
import { useDrag as useDndDrag } from "react-dnd";
import hotkeys from "hotkeys-js";
import { opened, edited, board } from "./events";

export function Probe({ go, onPick, items, text }) {
  const ix = useInteraction();
  const save = () => go(1);
  const cb = useCallback(() => go(2), [go]);
  const handlers = { onClick: save };
  const ref = useRef(null);
  useEffect(() => { ref.current.addEventListener("click", save); }, []);
  useEffect(() => { ref.current.onclick = save; }, []);
  useEffect(() => { const ev = "click"; ref.current.addEventListener(ev, save); }, []);
  const bind = useDrag(({ down }) => go(down));
  const [, drag] = useDndDrag(() => ({ type: "x", end: () => go(3) }));
  useEffect(() => { hotkeys("ctrl+k", save); }, []);
  const opts = { onSwipedLeft: save };
  return (
    <div>
      <button {...handlers}>L12 spread of non-seam object</button>
      <button {...{ onClick: save }}>L13 inline object spread</button>
      <button onClick={cb}>L14 useCallback</button>
      {createElement("button", { onClick: save }, "L15 createElement")}
      <div {...bind()}>L16 use-gesture positional</div>
      <div ref={drag}>L17 react-dnd spec end</div>
      <MyButton onClick={save}>L18 own wrapper with local fn</MyButton>
      <MyButton onClick={go}>L19 own wrapper forwarded param</MyButton>
      <button onClick={go}>L20 DOM forwarded param</button>
      <button {...ix(opened, { onClick: save })}>ok</button>
      <button {...ix(opened, { onClick: save })} {...ix(opened, { onClick: save })}>L22 two ix spreads</button>
      <button {...ix(opened, handlers)}>L23 handlers variable</button>
      <input {...ix(opened, { onChange: save }, { props: (e) => ({ q: e?.target?.value }) })} type="checkbox" />
      <button {...ix(opened, { onClick: save }, { props: ({ target: { value } }) => ({ q: value }) })}>pd</button>
      <button {...ix(opened, { onClick: save }, { props: (ev) => ({ q: ev.nativeEvent.data }) })}>ne</button>
      <button {...ix(opened, { onClick: save }, { props: () => ({ q: text }) })}>state</button>
      <button {...ix(opened, { onClick: save }, { props: () => ({ q: ref.current.value }) })}>ref</button>
      <button {...ix(opened, { onKeyDown: save }, { props: (e) => ({ q: e.key }) })}>key</button>
      <form {...ix(opened, { onSubmit: save }, { props: (e) => ({ q: new FormData(e.currentTarget).get("q") }) })}>fd</form>
      <form {...ix(opened, { onSubmit: save }, { props: (e) => ({ q: new FormData(e["curr" + "entTarget"]).get("q") }) })}>fd2</form>
      <button {...ix(opened, { onClick: save }, { props: mk })}>mk</button>
      <div className={cn({ "overflow-y-auto": true })}>overflow clsx object</div>
      <div className="overflow-y-auto">overflow plain</div>
      <div style={{ overflowY: "auto" }}>overflow style</div>
      <div onPointerMove={save}>stream</div>
      <div onFocus={save}>focus</div>
      <div onMouseEnter={save}>hover</div>
      <Dropdown onOpenChange={save}>dropdown</Dropdown>
      <Menu onClick={save}>menu</Menu>
      <Select onSelect={save}>select</Select>
      <Table onRow={() => ({ onClick: save })}>table onRow</Table>
      <DndContext onDragEnd={save}>dnd</DndContext>
      <Sortable onSortEnd={save}>sortable</Sortable>
      <Carousel afterChange={save}>carousel</Carousel>
      <Button onClick={save} data-testid={TID}>tid identifier</Button>
      <Card onClick={save}>card</Card>
      <a href="/x" onClick={save}>anchor</a>
      <a href="/x">plain link navigation</a>
      <Link to="/x">router link</Link>
    </div>
  );
}
const ix = (e, h) => h;
export const Fake = ({ go }) => <button {...ix("x", { onClick: go })}>fake ix</button>;
const mk = (e) => ({ q: e.target.value });
const TID = "save";
`,
    expected: [
      "14 interaction-through-seam:rawListener",
      "15 interaction-through-seam:rawDomHandler",
      "16 interaction-through-seam:rawListener",
      "17 interaction-through-seam:hookRaw",
      "18 interaction-through-seam:hookRaw",
      "19 interaction-through-seam:hookRaw",
      "23 interaction-through-seam:forwardedRaw",
      "23 no-hardcoded-text:hardcoded",
      "24 interaction-through-seam:forwardedRaw",
      "24 no-hardcoded-text:hardcoded",
      "25 interaction-through-seam:forwardedRaw",
      "25 no-hardcoded-text:hardcoded",
      "26 interaction-through-seam:forwardedRaw",
      "27 no-hardcoded-text:hardcoded",
      "28 no-hardcoded-text:hardcoded",
      "29 interaction-through-seam:forwardedRaw",
      "29 no-hardcoded-text:hardcoded",
      // 30, 31: `go` is forwarded, but its name counts nowhere at Probe's callers.
      "30 interaction-through-seam:forwardedRaw",
      "30 no-hardcoded-text:hardcoded",
      "31 interaction-through-seam:forwardedRaw",
      "31 no-hardcoded-text:hardcoded",
      "33 interaction-through-seam:doubleCount",
      "33 no-hardcoded-text:hardcoded",
      "34 no-hardcoded-text:hardcoded",
      "35 interaction-through-seam:propsReadsInput",
      "36 interaction-through-seam:propsReadsInput",
      "36 interaction-through-seam:propsReadsInput",
      "37 interaction-through-seam:propsReadsInput",
      "38 no-hardcoded-text:hardcoded",
      "39 interaction-through-seam:propsReadsInput",
      "40 interaction-through-seam:propsReadsInput",
      "41 interaction-through-seam:propsReadsInput",
      "42 interaction-through-seam:propsReadsInput",
      "43 interaction-through-seam:propsNotInline",
      "44 interaction-through-seam:overflow",
      "44 no-hardcoded-text:hardcoded",
      "45 interaction-through-seam:overflow",
      "45 no-hardcoded-text:hardcoded",
      "46 interaction-through-seam:overflow",
      "46 no-hardcoded-text:hardcoded",
      "47 interaction-through-seam:forwardedRaw",
      "47 no-hardcoded-text:hardcoded",
      "48 no-hardcoded-text:hardcoded",
      "49 interaction-through-seam:forwardedRaw",
      "49 no-hardcoded-text:hardcoded",
      "50 interaction-through-seam:forwardedRaw",
      "50 no-hardcoded-text:hardcoded",
      "51 interaction-through-seam:forwardedRaw",
      "51 no-hardcoded-text:hardcoded",
      "52 interaction-through-seam:forwardedRaw",
      "52 no-hardcoded-text:hardcoded",
      "53 interaction-through-seam:forwardedRaw",
      "53 no-hardcoded-text:hardcoded",
      "54 interaction-through-seam:forwardedRaw",
      "55 interaction-through-seam:forwardedRaw",
      "55 no-hardcoded-text:hardcoded",
      "56 interaction-through-seam:forwardedRaw",
      "56 no-hardcoded-text:hardcoded",
      "57 interaction-through-seam:forwardedRaw",
      "57 no-literal-testid:literal",
      "57 no-hardcoded-text:hardcoded",
      "58 interaction-through-seam:forwardedRaw",
      "58 no-hardcoded-text:hardcoded",
      "59 interaction-through-seam:forwardedRaw",
      "59 no-hardcoded-text:hardcoded",
      "60 interaction-through-seam:rawLink",
      "60 no-hardcoded-text:hardcoded",
      "61 interaction-through-seam:rawLink",
      "61 no-hardcoded-text:hardcoded",
      "66 no-hardcoded-text:hardcoded",
    ],
  },
  "src/Text.jsx": {
    code: `import { t } from "./i18n";
const LABELS = { save: "Save changes", cancel: "Cancel" };
export const TITLE = "Sign in to continue";
function label() { return "Welcome back"; }
export function T({ n, ok, name, err, ctx }) {
  if (err) throw new Error("Something went wrong, try again");
  ctx.fillStyle = "#1d1d1f";
  ctx.strokeStyle = "red";
  ctx.fillStyle = \`rgba(\${n}, 0, 0, .5)\`;
  const chart = { color: "#abc", line: "white", bg: "transparent" };
  const c2 = { color: "#ABCDEF80", c: "hsl(10 20% 30%)", d: "color-mix(in srgb, red 50%, blue)" };
  return (
    <div style={{ color: "red", background: "#fff", borderColor: "rgb(0 0 0)" }}>
      <p>{LABELS.save}</p>
      <p>{ok ? "Yes" : "No"}</p>
      <p>OK</p><p>Add</p><p>Buy</p><p>Save</p>
      <p>{"Hello, " + name}</p>
      <p>{["Sign", "in"].join(" ")}</p>
      <p>{\`\${n} items\`}</p>
      <p>{label()}</p>
      <img alt="Company logo" src="/x.png" />
      <input placeholder="Search" aria-label="Search the catalog" title="Search" />
      <Tooltip title="Delete this item">x</Tooltip>
      <Button>{t("Сохранить")}</Button>
      <p>{n.toLocaleString("ru-RU")}</p>
      <p>{format(n, "dd MMMM yyyy")}</p>
      <p>Привет</p>
      <svg><path fill="#000" stroke="black" /><circle fill="currentColor" /></svg>
      <div className="bg-[#123456] text-red-500">tw</div>
      <Select options={[{ label: "First option", value: 1 }]} />
      <Menu items={[{ key: "a", label: "Open file" }]} />
      <Empty description={<span>Nothing here yet</span>} />
      <Result title="Payment complete" subTitle="Order number 42" />
      <Form.Item label="Email" rules={[{ required: true, message: "Please enter your email" }]} />
      <Modal title="Confirm" okText="Delete" />
      <a href="#top">Top</a>
    </div>
  );
}
const names = { "Привет": 1 };
// Комментарий на русском
const 名前 = 1;
/* Ελληνικά σχόλια */
const café = "ok";
console.log("Ошибка загрузки");
`,
    expected: [
      "7 no-raw-colors:rawColor",
      "8 no-raw-colors:rawColor",
      "9 no-raw-colors:rawColor",
      "10 no-raw-colors:rawColor",
      "11 no-raw-colors:rawColor",
      "11 no-raw-colors:rawColor",
      "11 no-raw-colors:rawColor",
      "13 no-raw-colors:rawColor",
      "13 no-raw-colors:rawColor",
      "13 no-raw-colors:rawColor",
      "15 no-hardcoded-text:hardcoded",
      "15 no-hardcoded-text:hardcoded",
      "16 no-hardcoded-text:hardcoded",
      "16 no-hardcoded-text:hardcoded",
      "16 no-hardcoded-text:hardcoded",
      "16 no-hardcoded-text:hardcoded",
      "17 no-hardcoded-text:hardcoded",
      // 18: words joined by a call (`[…].join(" ")`) are read, not shown — docs "cannot see".
      "19 no-hardcoded-text:hardcoded",
      "21 no-hardcoded-text:hardcoded",
      "22 no-hardcoded-text:hardcoded",
      "22 no-hardcoded-text:hardcoded",
      "22 no-hardcoded-text:hardcoded",
      "23 no-hardcoded-text:hardcoded",
      "24 no-cyrillic-source:nonEnglishLiteral",
      "27 no-hardcoded-text:nonAscii",
      "28 no-raw-colors:rawColorAttribute",
      "28 no-raw-colors:rawColorAttribute",
      "29 no-raw-colors:arbitraryColor",
      "30 no-hardcoded-text:hardcoded",
      "31 no-hardcoded-text:hardcoded",
      "32 no-hardcoded-text:hardcoded",
      "33 no-hardcoded-text:hardcoded",
      "33 no-hardcoded-text:hardcoded",
      "34 no-hardcoded-text:hardcoded",
      "34 no-hardcoded-text:hardcoded",
      "35 no-hardcoded-text:hardcoded",
      "35 no-hardcoded-text:hardcoded",
      "36 interaction-through-seam:rawLink",
      "36 no-hardcoded-text:hardcoded",
      "40 no-cyrillic-source:nonEnglishLiteral",
      "41 no-cyrillic-source:nonEnglishComment",
      "41 no-cyrillic-source:nonEnglishComment",
      "41 no-cyrillic-source:nonEnglishComment",
      "42 no-cyrillic-source:nonEnglishIdentifier",
      "43 no-cyrillic-source:nonEnglishComment",
      "43 no-cyrillic-source:nonEnglishComment",
      "44 no-cyrillic-source:nonEnglishIdentifier",
      "45 no-hardcoded-text:nonAscii",
    ],
  },
  "src/Antd.jsx": {
    code: `export const A = ({ items }) => { const h = () => 1;
  return <div>
    <Dropdown menu={{ items, onClick: h }}><span /></Dropdown>
    <Table rowSelection={{ onChange: h }} pagination={{ onChange: h }} onRow={() => ({ onClick: h })} />
    <Upload customRequest={h} beforeUpload={h} />
    <Form onValuesChange={h} />
  </div>; };
`,
    expected: [
      "3 interaction-through-seam:rawHandler",
      "4 interaction-through-seam:rawHandler",
      "4 interaction-through-seam:rawHandler",
      "4 interaction-through-seam:rawHandler",
    ],
  },
  "src/Low.jsx": {
    code: `export const Low = ({ n }) => (<div>
  <p>loading...</p>
  <p>{\`\${n} items\`}</p>
  <p>no results</p>
  <span title="close">x</span>
</div>);
`,
    expected: [
      "2 no-hardcoded-text:hardcoded",
      "3 no-hardcoded-text:hardcoded",
      "4 no-hardcoded-text:hardcoded",
      "5 no-hardcoded-text:hardcoded",
    ],
  },
  "src/Uses.jsx": {
    code: `import { PRODUCT_COPY } from "./fixtures/copy.fixture";
export const U = () => <h1>{PRODUCT_COPY.title}</h1>;
`,
    expected: [
      "1 no-mock-import:mockImport",
    ],
  },
  "src/i18n/LanguageSwitcher.jsx": {
    code: `export const LanguageSwitcher = ({ set }) => { const go = () => set("ru"); return <button onClick={go} data-testid="lang" style={{ color: "#f00" }}>RU</button>; };
`,
    expected: [
      "1 interaction-through-seam:forwardedRaw",
      "1 no-literal-testid:literal",
      "1 no-raw-colors:rawColor",
      // A component in i18n/ is product code: its copy is reported.
      "1 no-hardcoded-text:hardcoded",
    ],
  },
  "src/hooks/useShortcuts.js": {
    code: `export function useShortcuts(go) { window.addEventListener("keydown", (e) => go(e.key)); document.addEventListener("click", go); }
`,
    expected: [
      "1 interaction-through-seam:rawListener",
      "1 interaction-through-seam:rawListener",
    ],
  },
  "src/fixtures/copy.fixture.js": {
    code: `export const PRODUCT_COPY = { title: "Войти в систему", cta: "Sign in now" };
`,
    expected: [

    ],
  },
  "fix/F.orig.jsx": {
    code: `import { tracked } from "@stapel/analytics";
export function F({ items, ev, h }) {
  return items.map((it, ix) => <button key={it} onClick={tracked(ev, { id: it }, h)}>{it}</button>);
}
export function G({ ev, h }) {
  const ix = useInteraction();
  return <div>
    <Input onChange={tracked(ev, {}, h)} />
    <button data-testid={ix.mark(m).x} onClick={tracked(ev, (e) => ({ v: e.target.value }), h)} {...rest}>a</button>
  </div>;
}
`,
    expected: [
      "3 interaction-through-seam:rawHandler",
      "8 interaction-through-seam:rawHandler",
      "9 interaction-through-seam:rawHandler",
    ],
  },
  "e2e/a.spec.js": {
    code: `import { test, expect } from "@playwright/test";
import { setTimeout as sleep2 } from "node:timers/promises";
test("x", async ({ page }) => {
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByText("Open").first().click();
  const btn = page.getByLabel("Email"); await btn.fill("a@b.c");
  let b2; b2 = page.getByText("x"); await b2.click();
  await page.click("text=Save");
  await page.fill("#email", "x");
  await page.locator("button.primary").click();
  const sel = "button.primary"; await page.locator(sel).click();
  await page.getByTestId("literal-save").click();
  await page.mouse.click(10, 20);
  await page.getByRole("button").dispatchEvent("click");
  await page.getByRole("button").clear();
  await expect(page.getByRole("heading", { name: "Done" })).toBeVisible();
  await expect(page.getByRole("button")).toBeEnabled();
  await page.waitForTimeout(500);
  await sleep2(500);
  const ms = 300; await new Promise((r) => setTimeout(r, ms));
  await page.getByRole("dialog").getByTestId("x").click();
  await page.getByTestId("row").filter({ hasText: "Alice" }).click();
});
`,
    expected: [
      "4 e2e-locator-by-id:byCopy",
      "5 e2e-locator-by-id:byCopy",
      "6 e2e-locator-by-id:byCopy",
      "7 e2e-locator-by-id:byCopy",
      "8 e2e-locator-by-id:selector",
      "9 e2e-locator-by-id:selector",
      "10 e2e-locator-by-id:byCopy",
      "11 e2e-locator-by-id:byCopy",
      "12 e2e-locator-by-id:literalId",
      "13 e2e-locator-by-id:coordinates",
      "14 e2e-locator-by-id:byCopy",
      "15 e2e-locator-by-id:byCopy",
      "18 no-fixed-wait:fixed",
      "19 no-fixed-wait:fixed",
      "20 no-fixed-wait:fixed",
      "21 e2e-locator-by-id:literalId",
      "22 e2e-locator-by-id:literalId",
      "22 e2e-locator-by-id:byCopy",
    ],
  },
};

describe("canon: the review probes", () => {
  for (const [path, { code, expected }] of Object.entries(PROBES)) {
    it(path, async () => {
      expect(await findings(path, code)).toEqual(expected);
    });
  }

  it("the tracked() autofix leaves a map index, a text field and an explicit test id alone", async () => {
    const { code } = PROBES["fix/F.orig.jsx"];
    const [r] = await lint(true).lintText(code, { filePath: `${PKG_ROOT}__probe__/fix/F.orig.jsx` });
    expect(r.output ?? code).toBe(code);
    // Inversion: with the seam in scope and nothing to override, the same shape is fixed.
    const fixable = `import { useInteraction } from "@stapel/analytics";\nexport function H({ ev }) {\n  const ix = useInteraction();\n  const h = () => 1;\n  return <button onClick={tracked(ev, {}, h)}>{t("a.b.c")}</button>;\n}\n`;
    const [f] = await lint(true).lintText(fixable, { filePath: `${PKG_ROOT}__probe__/fix/H.jsx` });
    expect(f.output).toContain("<button {...ix(ev, { onClick: h })}>");
  });

  it("the Playwright default directory is in the e2e scope", async () => {
    expect(await findings("tests/a.spec.js", PROBES["e2e/a.spec.js"].code)).toEqual(PROBES["e2e/a.spec.js"].expected);
  });
});
