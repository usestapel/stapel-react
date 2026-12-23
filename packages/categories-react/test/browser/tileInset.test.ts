/**
 * A tile has no backing, or a backing with an inset: nothing a tile draws may
 * sit closer to the edge of its fill than the inset of its size. Measured on
 * rendered boxes, because a percentage, an aspect ratio and a picture's own
 * size are things jsdom never lays out.
 *
 * Run by `run.mjs` beside it, which finds the browser.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import type { ViteDevServer } from "vite";
import { measure, servePage, settle } from "./harness.js";
import type { Measured } from "./harness.js";

let browser: Browser;
let server: ViteDevServer;
beforeAll(async () => {
  const executablePath = process.env["STAPEL_CHROMIUM"];
  if (!executablePath) throw new Error("no browser named: start this with `pnpm test:browser`");
  browser = await chromium.launch({ executablePath });
  server = await servePage();
}, 120_000);
afterAll(async () => {
  await browser.close();
  await server.close();
});

/** Layout rounding. */
const SLACK = 0.5;
/** `radii.sm`. */
const RADIUS_FLOOR = 4;

/** `spacing[2]` for the small anatomies and the strip's flat pill,
 * `spacing[3]` for the regular tile and the strip's card. */
const inset = (variant: string): number =>
  / (compact|dense) /.test(`${variant} `) || variant === "strip flat" ? 8 : 12;

function tooClose(tiles: readonly Measured[]): string[] {
  return tiles.flatMap((tile) => {
    const min = inset(tile.variant) - SLACK;
    const picture = Math.min(tile.top, tile.right, tile.bottom, tile.left);
    const found: string[] = [];
    if (picture < min) found.push(`picture ${String(picture)}px`);
    // A strip's caption is inline text, and a flat tile's fill lasts as long
    // as the pointer: both are held to the picture's rule only.
    if (tile.variant.startsWith("grid card") && tile.label < 8 - SLACK) {
      found.push(`caption ${String(tile.label)}px`);
    }
    return found.map((what) => `${tile.variant} #${String(tile.index)}: ${what}`);
  });
}

describe.each(["content", "border"])("tile insets, %s-box", (box) => {
  describe.each([320, 390, 1280])("at %i px", (width) => {
    let page: Page;
    let tiles: Measured[];
    beforeAll(async () => {
      page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.goto(`${server.resolvedUrls?.local[0] ?? ""}?box=${box}`);
      await settle(page);
      tiles = await measure(page);
    }, 120_000);
    afterAll(() => page.close());

    it("keeps the picture and the caption inside every backing", () => {
      const backed = tiles.filter((tile) => tile.backed);
      expect(backed.length).toBeGreaterThan(50);
      expect(tooClose(backed)).toEqual([]);
    });

    it("rounds the picture inside a backing", () => {
      const square = tiles
        .filter((tile) => tile.variant.includes(" card ") || tile.variant === "strip card")
        .filter((tile) => tile.artRadius !== null && tile.artRadius < RADIUS_FLOOR)
        .map((tile) => `${tile.variant} #${String(tile.index)}`);
      expect(square).toEqual([]);
    });

    it("backs no flat tile at rest, and no page scrolls sideways", async () => {
      expect(tiles.filter((t) => t.variant.includes("flat") && t.backed)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });

    it("keeps the same inset under the pointer and under keyboard focus", async () => {
      const variants = [...new Set(tiles.map((t) => t.variant).filter((v) => v.includes("flat")))];
      const found: string[] = [];
      for (const variant of variants) {
        const tile = page.locator(`section[data-variant="${variant}"] .stapel-category-tile`).nth(1);
        for (const reach of ["hover", "focus"] as const) {
          if (reach === "hover") await tile.hover();
          else {
            await page.keyboard.press("Tab"); // so that focus() counts as keyboard focus
            await tile.focus();
          }
          let now: Measured[] = [];
          await expect
            .poll(async () => {
              now = (await measure(page)).filter((m) => m.variant === variant && m.index === 1);
              return now.map((m) => m.backed);
            }, { message: `${variant} ${reach}` })
            .toEqual([true]);
          found.push(...tooClose(now));
          await page.mouse.move(0, 0);
          await tile.blur();
        }
      }
      expect(found).toEqual([]);
    });
  });
});
