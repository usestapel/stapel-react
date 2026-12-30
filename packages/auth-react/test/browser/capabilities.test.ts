/**
 * What a person sees while the server is slow to say what it offers, frame by
 * frame: no code cell of a number the server did not say, and nothing that moves.
 * `CAPS_SHOTS=<folder>` also writes a picture of each state.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium } from "playwright-core";
import type { Browser, Locator, Page, Route } from "playwright-core";
import { createServer } from "vite";
import type { ViteDevServer } from "vite";
import { testUser } from "../helpers.js";

const PAGE = fileURLToPath(new URL("./page", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../..", import.meta.url));
const SHOTS = process.env["CAPS_SHOTS"];

const method = { id: "email", enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "" };
/** What a server offers as installed: a code by email, for sign-in and sign-up. */
function capabilities(length: number, more: object = {}): object {
  const axes = { phone: false, email: true, password: false, oauth: [], sso: false };
  return {
    registration: { ...axes, anonymous: false },
    login: { ...axes, qr: false, passkey: false, magic_link: false },
    mfa: { totp: true, passkey: false },
    password: { management: true, reset: true },
    otp: { email_code_length: length, phone_code_length: length, totp_code_length: length, resend_cooldown_seconds: 30 },
    methods: [{ ...method, can_login: true, can_register: true }],
    ...more,
  };
}

interface Frame {
  readonly at: number;
  readonly cells: number;
  /** Top and height of what must stay in place, by name. */
  readonly boxes: Readonly<Record<string, readonly [number, number]>>;
}
interface Recorded {
  readonly frames: readonly Frame[];
  readonly shift: number;
}

/** Runs in the page before anything else: one entry for each frame that differs from the last. */
function record(): void {
  const frames: { at: number; cells: number; boxes: Record<string, [number, number]> }[] = [];
  const state = { frames, shift: 0 };
  (window as unknown as { recorded: typeof state }).recorded = state;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as unknown as { value: number }[]) state.shift += entry.value;
  }).observe({ type: "layout-shift", buffered: true });
  const look = (): void => {
    const boxes: Record<string, [number, number]> = {};
    const measure = (name: string, element: Element | null | undefined): void => {
      const box = element?.getBoundingClientRect();
      if (box) boxes[name] = [Math.round(box.top * 10) / 10, Math.round(box.height * 10) / 10];
    };
    measure("title", document.querySelector('[data-testid="auth-panel-title"]'));
    measure("panel", document.querySelector('[data-testid="auth-panel"]'));
    const cells = document.querySelectorAll('[role="group"] input').length;
    const last = frames.at(-1);
    if (Object.keys(boxes).length + cells > 0 && (last?.cells !== cells || JSON.stringify(last.boxes) !== JSON.stringify(boxes)))
      frames.push({ at: Math.round(performance.now()), cells, boxes });
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

let browser: Browser;
let server: ViteDevServer;
let page: Page;
beforeAll(async () => {
  const executablePath = process.env["STAPEL_CHROMIUM"];
  if (!executablePath) throw new Error("no browser named: start this with `pnpm test:browser`");
  browser = await chromium.launch({ executablePath, args: ["--no-proxy-server"] });
  server = await createServer({
    configFile: false,
    root: PAGE,
    mode: "development",
    logLevel: "error",
    cacheDir: `${PACKAGE}node_modules/.vite-capabilities`,
    server: { host: "127.0.0.1", fs: { strict: false }, hmr: false, watch: null },
    esbuild: { jsx: "automatic" },
    resolve: { dedupe: ["react", "react-dom"] },
  });
  await server.listen(0);
}, 120_000);
afterAll(async () => {
  await browser.close();
  await server.close();
});
afterEach(() => page.context().close());

let reads: number;
let answer: (status: number, body: object) => void;
/** Open the page; `capabilities/` waits until `answer`. */
async function open(search: string, width = 1280, colorScheme: "light" | "dark" = "light"): Promise<void> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme });
  page = await context.newPage();
  await page.addInitScript(record);
  reads = 0;
  let given: { status: number; json: object } | undefined;
  let waiting: Route[] = [];
  answer = (status, json) => {
    given = { status, json };
    for (const route of waiting) void route.fulfill(given);
    waiting = [];
  };
  const user = testUser({ phone: "+15550001122", is_phone_verified: true });
  const sent = { message: "sent", target: "a***@mail.example" };
  const answers: Record<string, object> = {
    "/me/": user,
    "/email/request/": sent,
    "/password/methods/": { methods: [{ method: "email", target: "a***@mail.example" }] },
    "/password/change/otp/request/": sent,
    "/security/status/": { totp: { is_enabled: false, backup_codes_remaining: 0 }, passkeys: [], sessions_count: 1 },
    "/totp/change/delayed/status/": { has_pending_change: false },
    "/totp/setup/": { secret: "S3CRET", qr_uri: "otpauth://totp/x?secret=S3CRET", device_id: "d" },
  };
  await page.route("**/auth/api/**", (route) => {
    const path = new URL(route.request().url()).pathname.slice("/auth/api".length);
    if (path === "/capabilities/") {
      reads += 1;
      if (given) return route.fulfill(given);
      waiting.push(route);
      return undefined;
    }
    return route.fulfill(answers[path] ? { json: answers[path] } : { status: 404, json: {} });
  });
  await page.goto(`${server.resolvedUrls?.local[0] ?? ""}?${search}`);
}
const recorded = (): Promise<Recorded> =>
  page.evaluate(() => (window as unknown as { recorded: Recorded }).recorded);
async function shoot(name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
function log(name: string, data: Recorded): void {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(`${SHOTS}/${name}.json`, JSON.stringify(data, null, 1));
}
const numbers = (data: Recorded): number[] => [...new Set(data.frames.map((frame) => frame.cells).filter((n) => n > 0))];
const tops = (data: Recorded, name: string): number[] => [
  ...new Set(data.frames.flatMap((frame) => frame.boxes[name]?.[0] ?? [])),
];

describe.each([320, 390, 1280])("a server that answers late, %i px wide", (width) => {
  it.each(["sign-in", "sign-up"])("%s: the form takes the place kept for it, then the right cells", async (screen) => {
    await open(`panel=${screen}`, width);
    await page.getByTestId("auth-panel-title").waitFor();
    await page.waitForTimeout(400);
    expect(await page.locator("form input").count()).toBe(0);
    answer(200, capabilities(4));
    await page.getByRole("textbox").waitFor();
    await page.waitForTimeout(300);
    const data = await recorded();
    log(`layout-${screen}-${width}`, data);
    const heights = data.frames.flatMap((frame) => frame.boxes["panel"]?.[1] ?? []);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
    expect(Math.max(...tops(data, "title")) - Math.min(...tops(data, "title"))).toBeLessThanOrEqual(1);
    expect(data.shift).toBeLessThan(0.002);
    expect(reads).toBe(1);

    await page.getByRole("textbox").fill("ada@mail.example");
    await page.keyboard.press("Enter");
    await page.getByRole("group").getByRole("textbox").first().waitFor();
    await page.waitForTimeout(300);
    expect(numbers(await recorded())).toEqual([4]);
  });

  it("a failed read is told in the same height, and its button leads into the form", async () => {
    await open("panel=sign-in", width);
    await page.getByTestId("auth-panel-title").waitFor();
    answer(500, {});
    const retry = page.getByRole("button", { name: "Try again" });
    await retry.waitFor();
    answer(200, capabilities(6));
    await retry.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("textbox").waitFor();
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("INPUT");
    const data = await recorded();
    log(`layout-failed-${width}`, data);
    const heights = data.frames.flatMap((frame) => frame.boxes["panel"]?.[1] ?? []);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
  });
});

describe("the other screens that ask for a code", () => {
  it.each([
    ["password-change", ["Send code"]],
    ["totp", ["Set up"]],
  ] as const)("%s", async (panel, buttons) => {
    await open(`panel=${panel}`);
    await page.waitForTimeout(400);
    expect(await page.locator("input").count()).toBe(0);
    answer(200, capabilities(4));
    for (const name of buttons) await page.getByRole("button", { name }).click();
    await page.getByRole("group").getByRole("textbox").first().waitFor();
    await page.waitForTimeout(300);
    const data = await recorded();
    log(`layout-${panel}`, data);
    expect(numbers(data)).toEqual([4]);
    expect(reads).toBe(1);
  });
});

it("a card opened after a failed read draws no cells until a read succeeds", async () => {
  await open("panel=password-change");
  await expect.poll(() => reads).toBe(1);
  answer(500, {});
  await page.getByRole("button", { name: "Send code" }).click();
  await page.locator("input[type=password]").first().waitFor();
  await page.waitForTimeout(300);
  answer(200, capabilities(4));
  // What brings a host's own refetch as well as this package's repeat.
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.getByRole("group").getByRole("textbox").first().waitFor();
  await page.waitForTimeout(1500);
  expect(numbers(await recorded())).toEqual([4]);
});

it("the first characters typed by hand into a fresh form are kept", async () => {
  await open("panel=sign-in");
  await expect.poll(() => reads).toBe(1);
  answer(200, capabilities(4));
  const field = page.getByRole("textbox");
  await field.waitFor();
  await field.click();
  await page.keyboard.type("ada");
  expect(await field.inputValue()).toBe("ada");
});

describe("other methods in a background read", () => {
  const more = (): object => {
    const document = capabilities(4) as { login: object; methods: { id: string }[] };
    const phone = { ...document.methods[0], id: "phone", order: 1 };
    return { ...document, login: { ...document.login, phone: true }, methods: [...document.methods, phone] };
  };
  const visit = async (): Promise<Locator> => {
    await open(`panel=sign-in&initial=${encodeURIComponent(JSON.stringify(capabilities(4)))}`);
    await expect.poll(() => reads).toBe(1);
    return page.getByRole("textbox");
  };

  it.each(["Tab", "a press"])("leave an empty form somebody has entered by %s", async (how) => {
    const field = await visit();
    if (how === "Tab") {
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
    } else await field.click();
    const node = await field.elementHandle();
    answer(200, more());
    await page.waitForTimeout(300);
    expect(await page.getByRole("tab").count()).toBe(0);
    expect(await node?.evaluate((input) => input === document.activeElement)).toBe(true);
    await page.keyboard.type("ada");
    expect(await field.inputValue()).toBe("ada");
  });

  it("are drawn while nobody has touched the form", async () => {
    await visit();
    answer(200, more());
    await expect.poll(() => page.getByRole("tab").count()).toBe(2);
  });
});

// Registered only when asked for: the runner takes a skipped scenario for a failure.
if (SHOTS) describe("pictures", () => {
  const looks = [320, 390, 1280].flatMap((width) =>
    (["light", "dark"] as const).flatMap((mode) => ["en", "ru"].map((lang) => [width, mode, lang] as const))
  );
  it.each(looks)("%i %s %s", async (width, mode, lang) => {
    const search = `panel=sign-in&lang=${lang}${mode === "dark" ? "&dark" : ""}`;
    const name = (state: string): string => `${state}-${width}-${mode}-${lang}`;
    await open(search, width, mode);
    await page.getByTestId("auth-form-wait").waitFor();
    await page.waitForTimeout(300);
    await shoot(name("loading"));
    answer(500, {});
    await page.getByRole("alert").waitFor();
    await page.waitForTimeout(300);
    await shoot(name("error"));
    await page.context().close();
    for (const length of [4, 6]) {
      await open(search, width, mode);
      await page.getByTestId("auth-panel-title").waitFor();
      answer(200, capabilities(length));
      await page.getByRole("textbox").waitFor();
      if (length === 4) await shoot(name("form"));
      await page.getByRole("textbox").fill("ada@mail.example");
      await page.keyboard.press("Enter");
      await page.getByRole("group").getByRole("textbox").first().waitFor();
      await page.waitForTimeout(300);
      await shoot(name(`cells${length}`));
      if (length === 4) await page.context().close();
    }
  });
});
