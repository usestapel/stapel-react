/**
 * The trail on a phone is one line, opened at its end, with tap targets that
 * do not cover what follows. Boxes jsdom never lays out.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Browser } from "playwright-core";
import type { ViteDevServer } from "vite";
import { LOAD_TIMEOUT, launch, servePage } from "./harness.js";

let browser: Browser;
let server: ViteDevServer;
beforeAll(async () => {
  const executablePath = process.env["STAPEL_CHROMIUM"];
  if (!executablePath) throw new Error("no browser named: start this with `pnpm test:browser`");
  browser = await launch(executablePath);
  server = await servePage();
});
afterAll(async () => {
  await browser.close();
  await server.close();
});

it("draws a deep trail as one scrolled line at 390px", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.goto(`${server.resolvedUrls?.local[0] ?? ""}crumbs.html`, { timeout: LOAD_TIMEOUT });
    await page.waitForSelector('nav[data-testid="categories-breadcrumbs"]', { timeout: LOAD_TIMEOUT });
    const read = () =>
      page.evaluate(() => {
        const nav = document.querySelector('nav[data-testid="categories-breadcrumbs"]') as HTMLElement;
        const items = [...nav.querySelectorAll("li")];
        const links = [...nav.querySelectorAll("a")];
        const below = (document.getElementById("below") as HTMLElement).getBoundingClientRect().top;
        return {
          lines: new Set(items.map((li) => Math.round(li.getBoundingClientRect().top + li.getBoundingClientRect().height / 2))).size,
          fromEnd: nav.scrollWidth - nav.clientWidth - nav.scrollLeft,
          hidden: nav.scrollWidth - nav.clientWidth,
          vertical: nav.scrollHeight - nav.clientHeight,
          shortest: Math.min(...links.map((a) => a.getBoundingClientRect().height)),
          covered: Math.max(...links.map((a) => a.getBoundingClientRect().bottom)) - below,
          bar: below,
        };
      });
    await expect.poll(async () => (await read()).fromEnd).toBeLessThanOrEqual(1);
    const trail = await read();
    expect(trail.lines).toBe(1);
    expect(trail.hidden).toBeGreaterThan(0);
    expect(trail.vertical).toBe(0);
    expect(trail.shortest).toBeGreaterThanOrEqual(44);
    expect(trail.covered).toBeLessThanOrEqual(0);
    // The default row (32px) and the gap under it (8px).
    expect(Math.abs(trail.bar - (32 + 8))).toBeLessThanOrEqual(1);
  } finally {
    await page.close();
  }
});
