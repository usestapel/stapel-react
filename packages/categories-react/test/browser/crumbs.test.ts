/**
 * The trail on a phone is one line of the text's own height, opened at its
 * end, with 44px tap targets and every crumb reachable. Boxes jsdom never lays
 * out.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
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

async function open(width: number, query: string, ready: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: true });
  await page.goto(`${server.resolvedUrls?.local[0] ?? ""}crumbs.html${query}`, { timeout: LOAD_TIMEOUT });
  await page.waitForSelector(ready, { timeout: LOAD_TIMEOUT });
  return page;
}

const read = (page: Page) =>
  page.evaluate(() => {
    const nav = document.querySelector('nav[data-testid="categories-breadcrumbs"]') as HTMLElement;
    const list = nav.querySelector("ol") as HTMLElement;
    const scroller = [nav, list].find((e) => getComputedStyle(e).overflowX !== "visible") as HTMLElement;
    const items = [...list.querySelectorAll<HTMLElement>(":scope > li")];
    const links = [...list.querySelectorAll("a")];
    const first = links[0] as HTMLAnchorElement;
    const box = nav.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const middle = (e: Element) => {
      const r = e.getBoundingClientRect();
      return Math.round(r.top + r.height / 2);
    };
    // What a finger lands on, at the top and bottom of the current window.
    const tappable = links.filter((a) => {
      const r = a.getBoundingClientRect();
      const x = (Math.max(r.left, view.left) + Math.min(r.right, view.right)) / 2;
      if (r.right - 1 < view.left || r.left + 1 > view.right) return false;
      return [r.top + 1, r.bottom - 1].every((y) => y < 0 || a.contains(document.elementFromPoint(x, y)));
    }).length;
    const range = document.createRange();
    range.selectNodeContents(first);
    return {
      row: box.height,
      line: parseFloat(getComputedStyle(list).lineHeight),
      lines: new Set(items.map(middle)).size,
      offCentre: Math.max(...items.map((li) => Math.abs(middle(li) - middle(nav)))),
      textOffCentre: Math.abs(range.getBoundingClientRect().top + range.getBoundingClientRect().height / 2 - (box.top + box.height / 2)),
      fromEnd: scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft,
      hidden: scroller.scrollWidth - scroller.clientWidth,
      scrolled: scroller.scrollLeft,
      vertical: scroller.scrollHeight - scroller.clientHeight,
      firstLeft: (items[0] as HTMLElement).getBoundingClientRect().left - view.left,
      mask: getComputedStyle(scroller).maskImage,
      fadeLeft: nav.parentElement?.hasAttribute("data-fade-left") ?? false,
      shortest: Math.min(...links.map((a) => a.getBoundingClientRect().height)),
      tappable,
      covered:
        Math.max(...links.map((a) => a.getBoundingClientRect().bottom)) -
        (document.getElementById("below") as HTMLElement).getBoundingClientRect().top,
      below: (document.getElementById("below") as HTMLElement).getBoundingClientRect().top - box.top,
      top: box.top,
    };
  });

describe.each([390, 360])("a deep trail at %ipx", (width) => {
  it("is a row one text line tall, with every crumb reachable", async () => {
    const page = await open(width, "", 'nav[data-testid="categories-breadcrumbs"]');
    try {
      // Room above, so that the upper half of a target is on the glass.
      await page.evaluate(() => (document.body.style.paddingTop = "40px"));
      await expect.poll(async () => (await read(page)).fromEnd).toBeLessThanOrEqual(1);
      const end = await read(page);
      console.log(`crumbs ${String(width)} at end`, JSON.stringify(end));
      expect(Math.abs(end.row - end.line)).toBeLessThanOrEqual(0.5);
      expect(end.row).toBeLessThanOrEqual(26);
      expect(end.lines).toBe(1);
      expect(end.offCentre).toBeLessThanOrEqual(1);
      expect(end.textOffCentre).toBeLessThanOrEqual(1.5);
      expect(end.hidden).toBeGreaterThan(0);
      expect(end.vertical).toBe(0);
      // The hidden start is faded, not sliced.
      expect(end.firstLeft).toBeLessThan(0);
      expect(end.fadeLeft).toBe(true);
      expect(end.mask).toContain("linear-gradient");
      expect(end.shortest).toBeGreaterThanOrEqual(44);
      expect(end.tappable).toBeGreaterThan(0);
      expect(end.covered).toBeLessThanOrEqual(0);
      // The row and the 8px gap under it, nothing more.
      expect(Math.abs(end.below - (end.row + 8))).toBeLessThanOrEqual(0.5);

      // A finger drags the trail back to its start.
      const cdp = await page.context().newCDPSession(page);
      // Raw touch events: Chrome on Linux sends no touchmove for
      // `Input.synthesizeScrollGesture`, so that gesture scrolls nothing there.
      const y = Math.round(end.top + end.row / 2);
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
      const from = 20;
      const steps = 16;
      // The trail's position once a swipe's momentum has run out.
      const atRest = () =>
        page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const list = document.querySelector('nav[data-testid="categories-breadcrumbs"] ol') as HTMLElement;
              let last = list.scrollLeft;
              let still = 0;
              const frame = () => {
                still = list.scrollLeft === last ? still + 1 : 0;
                last = list.scrollLeft;
                if (still < 10) requestAnimationFrame(frame);
                else resolve(last);
              };
              requestAnimationFrame(frame);
            }),
        );
      // No swipe once at the start: Chrome on Linux takes one there as "back".
      let position = end.scrolled;
      for (let swipe = 0; swipe < 4 && position > 0.5; swipe += 1) {
        await touch("touchStart", from);
        for (let step = 1; step <= steps; step += 1) {
          await touch("touchMove", from + ((width - 40) * step) / steps);
        }
        await touch("touchEnd");
        await expect.poll(async () => (await read(page)).scrolled).toBeLessThan(position);
        position = await atRest();
      }
      await expect.poll(async () => (await read(page)).scrolled).toBeLessThanOrEqual(0.5);
      await expect.poll(async () => (await read(page)).fadeLeft).toBe(false);
      const start = await read(page);
      console.log(`crumbs ${String(width)} at start`, JSON.stringify(start));
      expect(start.firstLeft).toBeGreaterThanOrEqual(-0.5);
      expect(start.tappable).toBeGreaterThan(0);
    } finally {
      await page.close();
    }
  });

  it("holds the same height while it loads", async () => {
    const page = await open(width, "?hold", '[data-testid="categories-breadcrumbs-loading"]');
    try {
      const held = await page.evaluate(() => {
        const below = document.getElementById("below") as HTMLElement;
        return below.getBoundingClientRect().top;
      });
      const landed = await open(width, "", 'nav[data-testid="categories-breadcrumbs"]');
      const after = await read(landed);
      await landed.close();
      expect(Math.abs(held - after.below)).toBeLessThanOrEqual(0.5);
    } finally {
      await page.close();
    }
  });
});
