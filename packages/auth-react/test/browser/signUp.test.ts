/** The step after a sign-up in a real Chrome: the code, another code, "Not now", a reload. */
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, devices } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import { createServer } from "vite";
import type { ViteDevServer } from "vite";
import type { components } from "../../src/api/generated/schema.js";
import { testUser } from "../helpers.js";

const PAGE = fileURLToPath(new URL("./page", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../..", import.meta.url));
const ADA = "ada@mail.example";
const COOLDOWN = 3;

const axes = { phone: false, email: true, password: true, oauth: [], sso: false };
const CAPABILITIES = {
  registration: { ...axes, anonymous: false },
  login: { ...axes, qr: false, passkey: false, magic_link: false },
  mfa: { totp: false, passkey: false },
  otp: { email_code_length: 6, phone_code_length: 6, totp_code_length: 6, ttl_seconds: 600, resend_cooldown_seconds: COOLDOWN },
  contact_proof: { current_account: true },
  methods: [
    { id: "password", enabled: true, placement: "main", order: 0, interaction: "inline", icon_svg: "", can_login: true, can_register: true },
  ],
};

let browser: Browser;
beforeAll(async () => {
  const executablePath = process.env["STAPEL_CHROMIUM"];
  if (!executablePath) throw new Error("no browser named: start this with `pnpm test:browser`");
  browser = await chromium.launch({ executablePath, args: ["--no-proxy-server"] });
});
afterAll(() => browser.close());

describe.each(["antd-floor", "antd-latest"] as const)("after a sign-up in Chrome, %s", (antd) => {
  let server: ViteDevServer;
  let page: Page;
  let calls: { readonly path: string; readonly body: unknown }[];

  beforeAll(async () => {
    server = await createServer({
      configFile: false,
      root: PAGE,
      mode: "development",
      logLevel: "error",
      cacheDir: `${PACKAGE}node_modules/.vite-sign-up-${antd}`,
      server: { host: "127.0.0.1", fs: { strict: false }, hmr: false, watch: null },
      esbuild: { jsx: "automatic" },
      resolve: { alias: [{ find: /^antd$/, replacement: `${PACKAGE}node_modules/${antd}/es/index.js` }], dedupe: ["react", "react-dom"] },
    });
    await server.listen(0);
  }, 120_000);
  afterAll(() => server.close());
  afterEach(() => page.context().close());

  /** Sign up and arrive at the step. */
  async function open(): Promise<void> {
    const context = await browser.newContext(devices["Pixel 7"]);
    page = await context.newPage();
    calls = [];
    let user = testUser({ id: "u_new", email: ADA, is_email_verified: false });
    await page.route("**/auth/api/**", (route) => {
      const path = new URL(route.request().url()).pathname.slice("/auth/api".length);
      const body = route.request().postDataJSON() as Record<string, string> | null;
      if (route.request().method() === "POST") calls.push({ path, body });
      const refused = (status: number, code: string, params = {}): Promise<void> =>
        route.fulfill({ status, json: { localizable_error: code, error: code, params, error_language: "en" } });
      switch (path) {
        case "/capabilities/":
          return route.fulfill({ json: CAPABILITIES });
        case "/me/":
          return route.fulfill({ json: user });
        case "/password/register/":
          return route.fulfill({ json: { status: "REGISTERED", user, tokens: { access: "a", refresh: "r" } } });
        case "/email/request/":
          return route.fulfill({ json: { message: "Verification code sent successfully", target: "a***@mail.example" } });
        case "/email/verify/":
          if (body?.["code"] !== "123456") return refused(400, "error.400.invalid_code_attempts", { attempts_remaining: 4 });
          user = { ...user, email: body["email"] ?? "", is_email_verified: true };
          return route.fulfill({ json: { status: "MODIFIED", user, tokens: { access: "a2", refresh: "r2" } } });
        default:
          return refused(401, "error.401.unauthorized");
      }
    });
    await page.goto(`${server.resolvedUrls?.local[0] ?? ""}?sign-up`);
    await page.getByLabel("Email").fill(ADA);
    const passwords = page.locator("input[type=password]");
    await passwords.nth(0).fill("correct horse");
    await passwords.nth(1).fill("correct horse");
    await passwords.nth(1).press("Enter");
    await page.getByRole("heading", { name: "Confirm your email" }).waitFor();
    await atCells();
  }
  const cells = () => page.getByRole("group").getByRole("textbox");
  async function atCells(): Promise<void> {
    await expect.poll(() => cells().count(), { timeout: 20_000 }).toBe(6);
    await expect
      .poll(() => cells().evaluateAll((all) => all.indexOf(document.activeElement as HTMLElement)))
      .toBe(0);
  }
  const press = (name: string): Promise<void> => page.getByRole("button", { name }).click();
  const paths = (): string[] => calls.map((call) => call.path);
  /** The host was sent on once, and not again. */
  async function leftOnce(): Promise<void> {
    await page.locator("output").waitFor();
    await page.waitForTimeout(300);
    expect(await page.locator("output").textContent()).toBe("1");
  }

  it("a wrong code is refused on the step, the right one leaves", async () => {
    await open();
    expect(await page.locator("output").count()).toBe(0);
    await page.keyboard.type("999999");
    await page.getByRole("alert").waitFor();
    await atCells();
    await page.keyboard.type("123456");
    await leftOnce();
    const request: components["schemas"]["EmailAuthRequest"] = { email: ADA, for_current_account: true };
    expect(calls[1]).toEqual({ path: "/email/request/", body: request });
    expect(calls.at(-1)).toEqual({ path: "/email/verify/", body: { ...request, code: "123456" } });
  });

  it("another code can be asked for once the wait has counted down", async () => {
    await open();
    await page.getByText(/^Resend in \ds$/).waitFor();
    await page.getByText(/^Resend in/).waitFor({ state: "detached" });
    await press("Resend code");
    await expect.poll(paths).toEqual(["/password/register/", "/email/request/", "/email/request/"]);
    await page.getByText(/^Resend in \ds$/).waitFor();
  });

  it("another address takes the code, and \"Not now\" leaves without one", async () => {
    await open();
    await press("Change address");
    await page.getByRole("textbox").fill("ada.l@mail.example");
    await press("Send code");
    await page.getByText("ada.l@mail.example").waitFor();
    await atCells();
    await press("Not now");
    await leftOnce();
    expect(paths()).not.toContain("/email/verify/");
  });
});
