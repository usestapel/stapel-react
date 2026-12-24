/**
 * The code step in a real Chrome, on both ends of the declared antd range.
 * jsdom has no input method, clipboard or caret of its own, and those are what
 * antd's own code field came to handle differently within antd 6.
 *
 * Run by `run.mjs` beside it, which finds the browser.
 */
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, devices } from "playwright-core";
import type { Browser, CDPSession, Locator, Page, Route } from "playwright-core";
import { createServer } from "vite";
import type { ViteDevServer } from "vite";
import type { components } from "../../src/api/generated/schema.js";
import pkg from "../../package.json";
import { capabilitiesDoc, testUser } from "../helpers.js";

const PAGE = fileURLToPath(new URL("./page", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../..", import.meta.url));

let browser: Browser;
beforeAll(async () => {
  const executablePath = process.env["STAPEL_CHROMIUM"];
  if (!executablePath) throw new Error("no browser named: start this with `pnpm test:browser`");
  // The page is on 127.0.0.1. A system proxy setting would still be resolved
  // before each new context's first request, which can take many seconds.
  browser = await chromium.launch({ executablePath, args: ["--no-proxy-server"] });
});
afterAll(() => browser.close());

function capabilities(): object {
  const axes = { phone: true, email: false, password: false, oauth: [], sso: false };
  const phone = { id: "phone", enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "" };
  return {
    registration: { ...axes, anonymous: false },
    login: { ...axes, qr: false, passkey: false, magic_link: false },
    mfa: { totp: false, passkey: false },
    otp: { email_code_length: 6, phone_code_length: 6, totp_code_length: 6, resend_cooldown_seconds: 30 },
    methods: [{ ...phone, can_login: true, can_register: true }],
  };
}

describe.each(["antd-floor", "antd-latest"] as const)("the code step in Chrome, %s", (antd) => {
  let server: ViteDevServer;
  let page: Page;
  let keyboard: CDPSession;
  let cells: Locator;
  let sent: string[];
  /** The code calls, `request/` and `verify/`, in order. */
  let codeCalls: { readonly path: string; readonly body: unknown }[];

  beforeAll(async () => {
    server = await createServer({
      configFile: false,
      root: PAGE,
      mode: "development",
      logLevel: "error",
      cacheDir: `${PACKAGE}node_modules/.vite-${antd}`,
      server: { host: "127.0.0.1", fs: { strict: false }, hmr: false, watch: null },
      esbuild: { jsx: "automatic" },
      resolve: { alias: [{ find: /^antd$/, replacement: `${PACKAGE}node_modules/${antd}/es/index.js` }], dedupe: ["react", "react-dom"] },
    });
    await server.listen(0);
  }, 120_000);
  afterAll(() => server.close());
  afterEach(() => page.context().close());

  /**
   * Open the page and find the cells. `answers` go before the sign-in's own, by
   * path; a `[status, body]` pair is a refusal.
   */
  async function visit(
    search: string,
    before: () => Promise<void>,
    answers: Readonly<Record<string, unknown>> = {}
  ): Promise<void> {
    const context = await browser.newContext(devices["Pixel 7"]);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    page = await context.newPage();
    sent = [];
    codeCalls = [];
    const answer = (route: Route, status: number, json: object): Promise<void> => route.fulfill({ status, json });
    await page.route("**/auth/api/**", (route) => {
      const url = route.request().url();
      const body = route.request().postDataJSON() as { code?: string } | null;
      if (body?.code !== undefined) sent.push(body.code);
      const path = new URL(url).pathname.slice("/auth/api".length);
      if (/^\/(email|phone)\/(request|verify)\/$/.test(path)) codeCalls.push({ path, body });
      const given = answers[path];
      if (Array.isArray(given)) return answer(route, given[0] as number, given[1] as object);
      if (given !== undefined) return answer(route, 200, given as object);
      if (url.includes("/capabilities/")) return answer(route, 200, capabilities());
      if (url.includes("/request/")) return answer(route, 200, { target: "•••", resend_cooldown_seconds: 30 });
      if (body?.code === undefined) return answer(route, 401, { status: 401, error: "error.401", params: {} });
      return answer(route, 400, { status: 400, error: "error.400.invalid_code", localizable_error: "Wrong.", params: {} });
    });
    await page.goto(`${server.resolvedUrls?.local[0] ?? ""}${search}`);
    expect(await page.locator("html").getAttribute("data-antd")).toBe(pkg.devDependencies[antd].slice("npm:antd@".length));
    keyboard = await context.newCDPSession(page);
    await before();
    await atCells();
  }
  async function atCells(): Promise<void> {
    cells = page.getByRole("group").getByRole("textbox");
    await expect.poll(() => cells.count(), { timeout: 20_000 }).toBe(6);
    await expect.poll(focused).toBe(0);
  }
  /** Go to the code step; every code is refused, so the step stays. */
  const open = (answers: Readonly<Record<string, unknown>> = {}): Promise<void> =>
    visit(
      "",
      async () => {
        const phone = page.getByRole("textbox").first();
        await phone.fill("9161234567");
        await phone.press("Enter");
      },
      answers
    );
  const press = (name: string): Promise<void> => page.getByRole("button", { name, exact: true }).click();
  async function sendTo(email: string, button: string): Promise<void> {
    await page.getByRole("textbox").fill(email);
    await press(button);
  }
  const sentAnswer = { message: "sent", target: "•••" };
  /** The email card of the settings, brought to its first code step by `before`. */
  const openContact = (account: Parameters<typeof testUser>[0], before: () => Promise<void>): Promise<void> =>
    visit("?contact", before, {
      "/capabilities/": capabilitiesDoc({
        passkey: false,
        sso: false,
        delayedContactChange: true,
        currentAccountProof: true,
      }),
      "/me/": testUser(account),
      "/email/change/delayed/status/": { has_pending_change: false },
      "/email/change/delayed/request-new/": sentAnswer,
      "/email/change/instant/request-old/": sentAnswer,
      "/email/change/instant/verify-old/": { status: "OLD_VERIFIED", change_token: "t", expires_at: "2099-01-01T00:00:00Z" },
      "/email/change/instant/request-new/": sentAnswer,
    });
  const toConfirm = (): Promise<void> =>
    openContact({ email: null, contacts_to_confirm: ["email"] }, async () => {
      await press("Confirm email");
      await sendTo("new@app.example", "Send code");
    });
  const toDelayed = (): Promise<void> =>
    openContact({ email: "old@app.example" }, async () => {
      await press("Change email");
      await press("No access to your old email?");
      await sendTo("new@app.example", "Send code to new email");
    });
  /** The field in a form, `typed` into it and the first cell focused again. */
  async function openForm(typed: string): Promise<void> {
    await visit("?form", async () => undefined);
    await page.keyboard.type(typed);
    await cells.first().focus();
  }
  async function submits(code: string): Promise<void> {
    await page.getByRole("button").click();
    await expect.poll(() => page.locator("output").textContent()).toBe(code);
  }
  const values = (): Promise<string[]> =>
    cells.evaluateAll((all) => all.map((cell) => (cell as HTMLInputElement).value));
  const focused = (): Promise<number> =>
    cells.evaluateAll((all) => all.indexOf(document.activeElement as HTMLElement));
  /** The code went out once, and no second one follows. */
  async function sentOnce(code: string): Promise<void> {
    await expect.poll(() => sent.length).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    expect(sent).toEqual([code]);
  }
  /** An input method shows `text` as what it is composing. */
  const compose = (text: string): Promise<unknown> =>
    keyboard.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  const commit = (text: string): Promise<unknown> => keyboard.send("Input.insertText", { text });
  async function pasteText(text: string): Promise<void> {
    await page.evaluate((copied) => navigator.clipboard.writeText(copied), text);
    await page.keyboard.press("ControlOrMeta+V");
  }

  it("cells are 44x48, numeric and one-time-code", async () => {
    await open();
    const seen = await cells.evaluateAll((all) =>
      all.map((cell) => {
        const { width, height } = cell.getBoundingClientRect();
        return [width, height, cell.getAttribute("inputmode"), cell.getAttribute("autocomplete")].join(" ");
      })
    );
    expect(new Set(seen)).toEqual(new Set(["44 48 numeric one-time-code"]));
  });

  /** What a cell looks like and, last, the gap of its row. */
  const look = (index: number): Promise<string[]> =>
    cells.nth(index).evaluate((cell) => {
      const { width, height, fontSize, borderRadius, borderWidth, borderColor, backgroundColor } = getComputedStyle(cell);
      const gap = getComputedStyle(cell.parentElement as Element).columnGap;
      return [width, height, fontSize, borderRadius, borderWidth, borderColor, backgroundColor, gap];
    });
  async function hostStyles(content: string): Promise<void> {
    await page.addStyleTag({ content: `* { transition: none !important } ${content}` });
  }

  it("cells keep the theme's look until a host sets a custom property or styles the class", async () => {
    await open();
    await hostStyles("");
    const themed = await look(1);
    expect(themed.slice(0, 5)).toEqual(["44px", "48px", "22px", "8px", "1px"]);
    await hostStyles(".stapel-auth-code-cell { border-radius: 3px }");
    expect(await look(1)).toEqual(themed.map((value, at) => (at === 3 ? "3px" : value)));
    const set = { width: "30px", height: "36px", "font-size": "14px", radius: "0px", "border-width": "2px" };
    const colours = { "border-color": "rgb(1, 2, 3)", background: "rgb(4, 5, 6)" };
    const all = Object.entries({ ...set, ...colours, gap: "2px" });
    await hostStyles(`:root { ${all.map(([name, value]) => `--stapel-auth-code-cell-${name}: ${value}`).join(";")} }`);
    expect(await look(1)).toEqual(all.map(([, value]) => value));
  });

  it("antd's own cells stay narrower than this skin's, and a typed code is sent once", async () => {
    await visit("?antd", async () => {
      const phone = page.getByRole("textbox").first();
      await phone.fill("9161234567");
      await phone.press("Enter");
    });
    const [width = "", height] = await look(1);
    // antd sizes a cell by `size="1"`, which Chrome turns into a width by the
    // font's own metrics: under 20px with a Mac's system font, 32px on Linux.
    // Stretched over the row they would be wider than this skin's 44px.
    expect(parseFloat(width)).toBeLessThan(44);
    expect(height).toBe("44px");
    await page.keyboard.type("123456", { delay: 50 });
    await sentOnce("123456");
  });

  it("typed: letters are ignored, the last digit sends once, a refusal clears and refocuses", async () => {
    await open();
    await page.keyboard.type("1a2b3456");
    await sentOnce("123456");
    expect(await values()).toEqual(["", "", "", "", "", ""]);
    expect(await focused()).toBe(0);
  });

  it("Backspace takes digits back across the cells", async () => {
    await open();
    await page.keyboard.type("1234");
    for (let i = 0; i < 3; i += 1) await page.keyboard.press("Backspace");
    expect(await values()).toEqual(["1", "", "", "", "", ""]);
    expect(await focused()).toBe(1);
    await page.keyboard.type("56789");
    await sentOnce("156789");
  });

  it("six digits pasted, into the first cell or a later one, are sent once", async () => {
    await open();
    await pasteText("123 456");
    await sentOnce("123456");
    sent.length = 0;
    await page.keyboard.type("98");
    await pasteText("654321");
    await sentOnce("654321");
  });

  it("part of a code pasted leaves the focus after it", async () => {
    await open();
    await pasteText("123");
    await expect.poll(values).toEqual(["1", "2", "3", "", "", ""]);
    expect(await focused()).toBe(3);
  });

  it.each([
    ["set by the browser", "event"],
    ["put in by the keyboard", "insertText"],
  ])("SMS one-time-code autofill, %s, is sent once", async (_name, how) => {
    await open();
    if (how === "insertText") await commit("123456");
    else {
      await cells.first().evaluate((cell) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(cell, "123456");
        cell.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    await sentOnce("123456");
  });

  it("composed digit by digit", async () => {
    await open();
    for (const digit of "123456") {
      await compose(digit);
      await commit(digit);
    }
    await sentOnce("123456");
  });

  it("composed as one growing text: nothing is sent before it ends", async () => {
    await open();
    for (let end = 1; end <= 6; end += 1) await compose("123456".slice(0, end));
    await page.waitForTimeout(300);
    expect(sent).toEqual([]);
    expect(await focused()).toBe(0);
    await commit("123456");
    await sentOnce("123456");
  });

  it("composed in two parts, the first left by a blur", async () => {
    await open();
    await compose("1");
    await compose("12");
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await expect.poll(values).toEqual(["1", "2", "", "", "", ""]);
    await cells.nth(2).focus();
    for (const text of ["3", "34", "345", "3456"]) await compose(text);
    await commit("3456");
    await sentOnce("123456");
  });

  it("a cancelled composition leaves the cells as they were", async () => {
    await open();
    await page.keyboard.type("1");
    await compose("2");
    await compose("");
    expect(await values()).toEqual(["1", "", "", "", "", ""]);
  });

  it("a code typed over a full row, some digits the same", async () => {
    await openForm("123456");
    await page.keyboard.type("193456");
    expect(await values()).toEqual([..."193456"]);
    await submits("193456");
  });

  it("a code typed over part of one, some digits the same", async () => {
    await openForm("1234");
    await page.keyboard.type("129876");
    expect(await values()).toEqual([..."129876"]);
    await submits("129876");
  });

  it("a code composed over a full row, some digits the same", async () => {
    await openForm("123456");
    for (const digit of "193456") {
      await compose(digit);
      await commit(digit);
    }
    expect(await values()).toEqual([..."193456"]);
    await submits("193456");
  });

  it("Backspace clears a filled cell with the caret before its digit", async () => {
    await openForm("123");
    await cells.nth(1).focus();
    await cells.nth(1).evaluate((cell) => (cell as HTMLInputElement).setSelectionRange(0, 0));
    await page.keyboard.press("Backspace");
    expect(await values()).toEqual(["1", "", "3", "", "", ""]);
    expect(await focused()).toBe(1);
  });

  it.each([
    ["confirming a contact", toConfirm],
    ["the delayed change", toDelayed],
  ])("%s: retyped or pasted, a full row is sent once", async (_name, go) => {
    await go();
    await page.keyboard.type("12");
    await cells.first().focus();
    await page.keyboard.type("193456");
    await sentOnce("193456");
    await expect.poll(values).toEqual(["", "", "", "", "", ""]);
    await expect.poll(focused).toBe(0);
    sent.length = 0;
    await pasteText("654 321");
    await sentOnce("654321");
  });

  it("the change with both codes: each is sent once, by its button", async () => {
    await openContact({ email: "old@app.example" }, async () => {
      await press("Change email");
      await press("Send code");
    });
    await page.keyboard.type("123456");
    await cells.first().focus();
    await page.keyboard.type("193456");
    await page.waitForTimeout(300);
    expect(sent).toEqual([]);
    await press("Confirm");
    await sentOnce("193456");
    sent.length = 0;
    await sendTo("new@app.example", "Send code to new email");
    await atCells();
    await pasteText("654 321");
    await press("Confirm");
    await sentOnce("654321");
  });

  it("a first phone: added with a code, and changed from then on", async () => {
    const account = testUser({ email: "ada@app.example", phone: null });
    const withPhone = testUser({ email: "ada@app.example", phone: "+79161234567", is_phone_verified: true });
    const answers: Record<string, unknown> = {
      "/capabilities/": capabilitiesDoc({ passkey: false, sso: false, phone: true, currentAccountProof: true }),
      "/me/": account,
      "/phone/change/delayed/status/": { has_pending_change: false },
      "/phone/request/": sentAnswer,
      "/phone/verify/": { status: "MODIFIED", user: withPhone, tokens: { access: "a", refresh: "r" } },
    };
    await visit(
      "?contact=phone",
      async () => {
        await page.getByRole("button", { name: "Add phone", exact: true }).waitFor();
        expect(await page.getByRole("button").allTextContents()).toEqual(["Add phone"]);
        await press("Add phone");
        await sendTo("9161234567", "Send code");
      },
      answers
    );
    answers["/me/"] = withPhone;
    await page.keyboard.type("123456");
    await sentOnce("123456");
    await page.getByRole("button", { name: "Change phone", exact: true }).waitFor();
    expect(await page.getByRole("button").allTextContents()).toEqual(["Change phone"]);
    const request: components["schemas"]["PhoneAuthRequest"] = { phone: "+79161234567", for_current_account: true };
    const verify: components["schemas"]["PhoneAuthVerify"] = { ...request, code: "123456" };
    expect(codeCalls).toEqual([
      { path: "/phone/request/", body: request },
      { path: "/phone/verify/", body: verify },
    ]);
  });

  it("signed in already: the account and two buttons only, and signed out by keyboard to the filled-in form", async () => {
    const own = capabilities() as { login: object; methods: object[] };
    const other = (id: string): object => ({ ...own.methods[0], id, placement: "bottom", interaction: "modal" });
    await open({
      "/capabilities/": {
        ...own,
        login: { ...own.login, qr: true, passkey: true },
        methods: [...own.methods, other("qr"), other("passkey")],
      },
      "/me/": testUser({ email: "ada@app.example", phone: "+79161234567", is_phone_verified: true }),
      "/phone/verify/": [409, { localizable_error: "error.409.already_signed_in", params: {} }],
      "/logout/": { status: "ok" },
    });
    await page.keyboard.type("123456");
    await sentOnce("123456");
    const onButton = (name: string): Promise<boolean> =>
      page.getByRole("button", { name, exact: true }).evaluate((button) => button === document.activeElement);
    await page.getByText("You are signed in as ada@app.example", { exact: true }).waitFor();
    expect(await page.getByRole("button").allTextContents()).toEqual(["Continue", "Sign out"]);
    expect(await onButton("Continue")).toBe(true);
    await page.keyboard.press("Tab");
    expect(await onButton("Sign out")).toBe(true);
    await page.keyboard.press("Enter");
    const phone = page.getByRole("textbox");
    await expect.poll(async () => (await phone.inputValue()).replace(/\D/g, "")).toBe("79161234567");
    await page.getByRole("button", { name: "QR code", exact: true }).waitFor();
    await page.getByRole("button", { name: "Passkey", exact: true }).waitFor();
    await press("Send code");
    await atCells();
  });

  it("signed in with another number: Enter does nothing until Continue is reached", async () => {
    await open({
      "/me/": testUser({ email: "ada@app.example", phone: "+79160000000" }),
      "/phone/verify/": [409, { localizable_error: "error.409.already_signed_in", params: {} }],
    });
    await page.keyboard.type("123456");
    await page.getByText("This is not the number you entered", { exact: true }).waitFor();
    const step = page.getByRole("group", { name: "You are signed in as ada@app.example" });
    expect(await step.evaluate((group) => group === document.activeElement)).toBe(true);
    expect(await step.evaluate((group) => getComputedStyle(group).outline)).toMatch(/^2px solid /);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    expect(await step.count()).toBe(1);
    await page.keyboard.press("Tab");
    // Without a handler of the host's, the panel leaves for "/".
    await Promise.all([page.waitForEvent("framenavigated"), page.keyboard.press("Enter")]);
  });

  it("Tab leaves the cells from any of them", async () => {
    await openForm("123");
    await page.keyboard.press("Tab");
    expect(await page.getByRole("button").evaluate((button) => button === document.activeElement)).toBe(true);
    await page.keyboard.press("Shift+Tab");
    expect(await focused()).toBe(0);
  });
});
