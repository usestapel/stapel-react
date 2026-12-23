/** Serves `page/` over a source tree and reads boxes off the rendered tiles. */
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import type { ViteDevServer } from "vite";
import type { Page } from "playwright-core";

const PAGE = fileURLToPath(new URL("./page", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../..", import.meta.url));

export const WIDTHS = [320, 390, 1280] as const;
export const BOXES = ["content", "border"] as const;

export async function servePage(source = `${PACKAGE}src`): Promise<ViteDevServer> {
  const server = await createServer({
    configFile: false,
    root: PAGE,
    mode: "development",
    logLevel: "error",
    cacheDir: `${PACKAGE}node_modules/.vite-browser`,
    server: { host: "127.0.0.1", fs: { strict: false }, hmr: false, watch: null },
    esbuild: { jsx: "automatic" },
    resolve: { alias: [{ find: /^@tiles/, replacement: source }], dedupe: ["react", "react-dom"] },
  });
  await server.listen(0);
  return server;
}

/** Open one surface and wait until every variant and every picture is drawn. */
export async function open(
  page: Page,
  server: ViteDevServer,
  surface: "card" | "flat",
  box: string
): Promise<void> {
  await page.goto(`${server.resolvedUrls?.local[0] ?? ""}?surface=${surface}&box=${box}`);
  await page.waitForFunction(
    () => {
      const sections = [...document.querySelectorAll("section[data-variant]")];
      return (
        sections.length > 0 &&
        sections.every((s) => s.querySelector("a") !== null) &&
        [...document.images].every((img) => {
          img.loading = "eager";
          return img.complete && img.naturalWidth > 0;
        })
      );
    },
    undefined,
    { timeout: 60_000 }
  );
  if (surface !== "flat") return;
  // Recorded numbers mean nothing in a substitute font.
  const faces = await page.evaluate(async () => {
    const loaded = await document.fonts.load("16px Ahem");
    await document.fonts.ready;
    return loaded.length;
  });
  if (faces === 0) throw new Error("the flat page did not load ahem.ttf");
}

/** One section's boxes, `[x, y, width, height]` from its tile's own corner. */
export interface FlatSection {
  readonly height: number;
  readonly tiles: ReadonlyArray<{
    readonly tile: readonly number[];
    readonly art: readonly number[] | null;
    readonly picture: readonly number[] | null;
    /** The caption's offset and height; its width is the font's business. */
    readonly caption: readonly number[] | null;
  }>;
}

/**
 * `flat-baseline.json`. Most tiles and many sections measure the same, so each
 * distinct one is written once and named by its index.
 */
export interface PackedBaseline {
  readonly ref: string;
  readonly tiles: ReadonlyArray<FlatSection["tiles"][number]>;
  /** `[height, ...indexes into tiles]`. */
  readonly sections: ReadonlyArray<readonly number[]>;
  /** `"<box> <width>"` to variant to an index into `sections`. */
  readonly at: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

export function packBaseline(ref: string, at: Record<string, Record<string, FlatSection>>): string {
  const tiles: string[] = [];
  const sections: string[] = [];
  const index = (list: string[], value: unknown) => {
    const text = JSON.stringify(value);
    const found = list.indexOf(text);
    return found === -1 ? list.push(text) - 1 : found;
  };
  const rows = Object.entries(at).map(([key, variants]) => {
    const names = Object.entries(variants).map(
      ([name, s]) =>
        `${JSON.stringify(name)}: ${String(index(sections, [s.height, ...s.tiles.map((t) => index(tiles, t))]))}`
    );
    return `${JSON.stringify(key)}: {\n${names.join(",\n")}\n}`;
  });
  return (
    `{\n"ref": ${JSON.stringify(ref)},\n"tiles": [\n${tiles.join(",\n")}\n],\n` +
    `"sections": [\n${sections.join(",\n")}\n],\n"at": {\n${rows.join(",\n")}\n}\n}\n`
  );
}

/** One `"<box> <width>"` of the baseline, as `measureFlat` returns it. */
export function unpackBaseline(packed: PackedBaseline, key: string): Record<string, FlatSection> {
  return Object.fromEntries(
    Object.entries(packed.at[key] ?? {}).map(([name, i]) => {
      const [height = NaN, ...tiles] = packed.sections[i] ?? [];
      return [name, { height, tiles: tiles.flatMap((t) => packed.tiles[t] ?? []) }];
    })
  );
}

export function measureFlat(page: Page): Promise<Record<string, FlatSection>> {
  return page.evaluate(() => {
    const px = (value: number) => Math.round(value * 10) / 10;
    const out: Record<string, FlatSection> = {};
    for (const section of document.querySelectorAll<HTMLElement>("section[data-variant]")) {
      const strip = section.dataset["variant"]?.startsWith("strip") === true;
      const tiles = [...section.querySelectorAll<HTMLElement>(".stapel-category-tile")].map((tile) => {
        const origin = tile.getBoundingClientRect();
        const rel = (element: Element | null | undefined) => {
          if (!element) return null;
          const r = element.getBoundingClientRect();
          return [px(r.x - origin.x), px(r.y - origin.y), px(r.width), px(r.height)];
        };
        const caption = tile.querySelector('[data-testid^="categories-tile"]');
        const art = [...tile.children].find((child) => child !== caption);
        const picture = rel(tile.querySelector("img,svg"));
        // A strip's pill is as wide as its words.
        if (strip) return { tile: [px(origin.height)], art: null, picture, caption: null };
        const line = rel(caption);
        return {
          tile: [px(origin.width), px(origin.height)],
          art: rel(art),
          picture,
          caption: line ? [line[1] ?? 0, line[3] ?? 0] : null,
        };
      });
      out[section.dataset["variant"] ?? ""] = {
        height: px(section.getBoundingClientRect().height),
        tiles,
      };
    }
    return out;
  });
}

export interface CardTile {
  /** Smallest distance from anything in the art box to each side of the tile. */
  readonly gaps: readonly number[];
  /** Smallest distance from the caption to any side of the tile. */
  readonly caption: number;
  readonly height: number;
  readonly pictures: ReadonlyArray<{ readonly radius: string; readonly fit: string }>;
  /** A picture or a "+N" cut off by itself or by a box around it. */
  readonly cut: boolean;
}

export function measureCards(page: Page): Promise<Record<string, CardTile[]>> {
  return page.evaluate(() => {
    const px = (value: number) => Math.round(value * 10) / 10;
    const out: Record<string, CardTile[]> = {};
    for (const section of document.querySelectorAll<HTMLElement>("section[data-variant]")) {
      const strip = section.dataset["variant"]?.startsWith("strip") === true;
      const found = section.querySelectorAll<HTMLElement>(strip ? ".ant-card" : ".stapel-category-tile");
      out[section.dataset["variant"] ?? ""] = [...found].map((tile) => {
        const outer = tile.getBoundingClientRect();
        const caption = strip
          ? tile.querySelector("a span:not(:has(*))")
          : tile.querySelector('[data-testid^="categories-tile"]');
        const inside = strip
          ? [...tile.querySelectorAll("img")]
          : [...tile.children]
              .filter((c) => c !== caption)
              // Pictures and our own art, not a host's decoration around them.
              .flatMap((c) => [c, ...c.querySelectorAll("img,svg,[data-stapel-tile-art]")]);
        const rects = inside.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
        const distances = (r: DOMRect) => [
          r.top - outer.top,
          outer.right - r.right,
          outer.bottom - r.bottom,
          r.left - outer.left,
        ];

        // What is drawn: pictures by their box, a "+N" by its text's.
        const drawn: Array<readonly [Element, DOMRect]> = [...tile.querySelectorAll("img,svg")]
          .filter((e) => e.closest("svg") === e || e.tagName === "IMG")
          .map((e) => [e, e.getBoundingClientRect()]);
        for (const span of tile.querySelectorAll("span")) {
          if (!/^\+\d+$/.test(span.textContent ?? "")) continue;
          const range = document.createRange();
          range.selectNodeContents(span);
          const text = range.getBoundingClientRect();
          drawn.push([span, text]);
          // Across by the digits, down by the line box: a font's content area
          // is taller than anything a digit draws.
          const line = span.getBoundingClientRect();
          rects.push(new DOMRect(text.x, line.y, text.width, line.height));
        }
        const cut = drawn.some(([element, rect]) => {
          for (let box: Element | null = element; box; box = box.parentElement) {
            // A picture always fits its own box; a glyph may not.
            if (getComputedStyle(box).overflowX !== "visible" && !(box === element && box.tagName !== "SPAN")) {
              const b = box.getBoundingClientRect();
              if (rect.left < b.left - 0.5 || rect.right > b.right + 0.5) return true;
              if (box !== element && (rect.top < b.top - 0.5 || rect.bottom > b.bottom + 0.5)) return true;
            }
            if (box === tile) return false;
          }
          return false;
        });

        return {
          gaps: [0, 1, 2, 3].map((side) => px(Math.min(...rects.map((r) => distances(r)[side] ?? NaN)))),
          caption: caption ? px(Math.min(...distances(caption.getBoundingClientRect()))) : NaN,
          height: px(outer.height),
          pictures: [...tile.querySelectorAll("img")].map((img) => ({
            radius: getComputedStyle(img).borderTopLeftRadius,
            fit: getComputedStyle(img).objectFit,
          })),
          cut,
        };
      });
    }
    return out;
  });
}

/** The height of each held box, and of each arrived compact card tile. */
export function measureSkeleton(page: Page): Promise<{ held: number[]; arrived: number[] }> {
  return page.evaluate(() => {
    const heights = (selector: string) =>
      [...document.querySelectorAll(selector)].map((e) => Math.round(e.getBoundingClientRect().height * 10) / 10);
    return {
      held: heights('[data-skeleton] [data-testid="categories-tile-grid-reserved-list"] > *'),
      arrived: heights('section[data-variant="grid card compact scroll library"] .stapel-category-tile'),
    };
  });
}
