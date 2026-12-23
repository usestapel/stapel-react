/**
 * A tile has no backing, or a backing with an inset.
 *
 * Backed (`"card"`): nothing a tile draws is closer to the edge of its fill
 * than the inset of its size, and no picture or "+N" is cut.
 *
 * Unbacked (`"flat"`): there is no edge, and none of the above applies; its
 * boxes stay where `flat-baseline.json` records them (`record-flat.mjs`).
 *
 * Measured on rendered boxes: percentages, aspect ratios and a picture's own
 * size are things jsdom never lays out. Run by `run.mjs` beside it.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import type { ViteDevServer } from "vite";
import { BOXES, WIDTHS, measureCards, measureFlat, measureSkeleton, open, servePage } from "./harness.js";
import type { CardTile, FlatSection } from "./harness.js";

const BASELINE = JSON.parse(readFileSync(new URL("./flat-baseline.json", import.meta.url), "utf8")) as Record<
  string,
  Record<string, FlatSection>
>;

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

const SHAPES = ["regular", "dense", "compact"] as const;
const LAYOUTS = ["scroll", "wrap"] as const;
/** The kinds that put an `<img>` or `<svg>` in each of the four category tiles. */
const PICTURES = ["library", "natural", "sized", "classed", "wrapped", "picture", "badge", "viewbox", "svg"];

/** Every variant the card page must draw, and how many tiles in each: the
 * "All" tile and four categories; two categories and "+N"; four strip cards. */
const EXPECTED = new Map<string, number>([
  ...SHAPES.flatMap((shape) =>
    LAYOUTS.flatMap((layout) => [
      ...[...PICTURES, "monogram"].map((kind) => [`grid card ${shape} ${layout} ${kind}`, 5] as const),
      [`grid card ${shape} ${layout} many`, 3] as const,
    ])
  ),
  ["strip card", 4],
]);

/** `spacing[2]` for the small anatomies, `spacing[3]` for the rest. */
const inset = (variant: string): number => (/ (compact|dense) /.test(variant) ? 8 : 12);

describe.each(BOXES)("tiles, %s-box", (box) => {
  describe.each(WIDTHS)("at %i px", (width) => {
    let page: Page;
    let cards: Record<string, CardTile[]>;
    const tiles = (): Array<[string, CardTile]> =>
      Object.entries(cards).flatMap(([variant, list]) =>
        list.map((tile, i) => [`${variant} #${String(i)}`, tile] as [string, CardTile])
      );
    beforeAll(async () => {
      page = await browser.newPage({ viewport: { width, height: 900 } });
      await open(page, server, "card", box);
      cards = await measureCards(page);
    }, 120_000);
    afterAll(() => page.close());

    it("draws every card variant, each with all its tiles measured", () => {
      expect(Object.fromEntries(Object.entries(cards).map(([v, list]) => [v, list.length]))).toEqual(
        Object.fromEntries(EXPECTED)
      );
      const unmeasured = tiles().filter(([, t]) => ![...t.gaps, t.caption, t.height].every(Number.isFinite));
      expect(unmeasured.map(([name]) => name)).toEqual([]);
      const empty = tiles().filter(([name, t]) => {
        const kind = name.split(" ")[4] ?? "strip";
        const own = !name.startsWith("strip") && / #0$/.test(name);
        return !own && kind !== "many" && !["monogram", "viewbox", "svg"].includes(kind) && t.pictures.length === 0;
      });
      expect(empty.map(([name]) => name)).toEqual([]);
    });

    it("keeps everything inside the backing's inset", () => {
      const close = tiles().flatMap(([name, t]) => {
        const picture = Math.min(...t.gaps);
        const found: string[] = [];
        if (picture < inset(name) - SLACK) found.push(`${name}: picture ${String(picture)}px`);
        // A strip's caption is inline text beside the picture.
        if (name.startsWith("grid") && t.caption < 8 - SLACK) found.push(`${name}: caption ${String(t.caption)}px`);
        return found;
      });
      expect(close).toEqual([]);
    });

    it('cuts no picture and no "+N"', () => {
      expect(tiles().filter(([, t]) => t.cut).map(([name]) => name)).toEqual([]);
    });

    it("rounds a picture inside a backing and leaves a host's own class in charge", () => {
      const wrong = tiles().flatMap(([name, t]) =>
        t.pictures
          .filter((p) =>
            name.includes(" classed ")
              ? p.radius !== "20px" || p.fit !== "cover"
              : parseFloat(p.radius) < 4
          )
          .map((p) => `${name}: radius ${p.radius}, ${p.fit}`)
      );
      expect(wrong).toEqual([]);
    });

    it("gives the compact rows of a grid one height, held before they arrive", async () => {
      const uneven = Object.entries(cards)
        .filter(([variant]) => variant.includes(" compact "))
        .filter(([, list]) => Math.max(...list.map((t) => t.height)) - Math.min(...list.map((t) => t.height)) > SLACK)
        .map(([variant, list]) => `${variant}: ${list.map((t) => t.height).join(" ")}`);
      expect(uneven).toEqual([]);
      const { held, arrived } = await measureSkeleton(page);
      expect([held.length, arrived.length]).toEqual([4, 5]);
      for (const height of held) expect(Math.abs(height - (arrived[0] ?? NaN))).toBeLessThanOrEqual(SLACK);
    });

    it("leaves every flat tile where the recorded source drew it", async () => {
      const flat = await browser.newPage({ viewport: { width, height: 900 } });
      try {
        await open(flat, server, "flat", box);
        const now = await measureFlat(flat);
        const recorded = BASELINE[`${box} ${String(width)}`] ?? {};
        expect(Object.keys(now)).toEqual(Object.keys(recorded));
        const moved: string[] = [];
        for (const [variant, section] of Object.entries(recorded)) {
          const a = JSON.stringify(section).match(/-?\d+(\.\d+)?/g) ?? [];
          const b = JSON.stringify(now[variant]).match(/-?\d+(\.\d+)?/g) ?? [];
          if (a.length !== b.length || a.some((n, i) => Math.abs(Number(n) - Number(b[i])) > SLACK)) {
            moved.push(`${variant}: ${JSON.stringify(section)} -> ${JSON.stringify(now[variant])}`);
          }
        }
        expect(Object.keys(recorded).length).toBeGreaterThan(70);
        expect(moved).toEqual([]);
        expect(await flat.evaluate(() => document.querySelectorAll(".stapel-category-tile-card").length)).toBe(0);
      } finally {
        await flat.close();
      }
    });
  });
});
