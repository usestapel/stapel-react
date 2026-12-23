/** Serves `page/` and measures where each tile's picture sits in its backing. */
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import type { ViteDevServer } from "vite";
import type { Page } from "playwright-core";

const PAGE = fileURLToPath(new URL("./page", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../..", import.meta.url));

export async function servePage(): Promise<ViteDevServer> {
  const server = await createServer({
    configFile: false,
    root: PAGE,
    mode: "development",
    logLevel: "error",
    cacheDir: `${PACKAGE}node_modules/.vite-browser`,
    server: { host: "127.0.0.1", fs: { strict: false }, hmr: false, watch: null },
    esbuild: { jsx: "automatic" },
    resolve: { dedupe: ["react", "react-dom"] },
  });
  await server.listen(0);
  return server;
}

/** Every variant has drawn its tiles and every picture has decoded. */
export async function settle(page: Page): Promise<void> {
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
    { timeout: 30_000 }
  );
}

export interface Measured {
  readonly variant: string;
  readonly index: number;
  /** A fill or a border is painted on the tile right now. */
  readonly backed: boolean;
  /** Smallest distance from the picture's box to each side of the tile. */
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
  /** Smallest distance from the caption to any side of the tile. */
  readonly label: number;
  /** Outer corner radius and the picture's own, in px. */
  readonly radius: number;
  readonly artRadius: number | null;
  readonly width: number;
  readonly height: number;
}

export function measure(page: Page): Promise<Measured[]> {
  return page.evaluate(() => {
    const out: Measured[] = [];
    const px = (value: number) => Math.round(value * 10) / 10;
    for (const section of document.querySelectorAll("section[data-variant]")) {
      const tiles = section.querySelectorAll<HTMLElement>(".ant-card, .stapel-category-tile");
      let index = 0;
      for (const tile of tiles) {
        if (tile.closest(".ant-card") !== null && !tile.matches(".ant-card")) continue;
        const outer = tile.getBoundingClientRect();
        const style = getComputedStyle(tile);
        const caption = tile.matches(".ant-card")
          ? tile.querySelector("a span:not(:has(*))")
          : tile.querySelector('[data-testid^="categories-tile"]');
        const slots = tile.matches(".ant-card")
          ? [...tile.querySelectorAll("img")]
          : [...tile.children].filter((c) => c !== caption);
        const boxes = slots
          .flatMap((slot) => [slot, ...slot.querySelectorAll("*")])
          .map((e) => e.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0);
        const gap = (rects: DOMRect[]) => ({
          top: px(Math.min(...rects.map((r) => r.top - outer.top))),
          right: px(Math.min(...rects.map((r) => outer.right - r.right))),
          bottom: px(Math.min(...rects.map((r) => outer.bottom - r.bottom))),
          left: px(Math.min(...rects.map((r) => r.left - outer.left))),
        });
        const img = tile.querySelector("img");
        out.push({
          variant: section.getAttribute("data-variant") ?? "",
          index: index++,
          backed:
            style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
            parseFloat(style.borderTopWidth) > 0,
          ...gap(boxes),
          label: caption ? Math.min(...Object.values(gap([caption.getBoundingClientRect()]))) : NaN,
          radius: parseFloat(style.borderTopLeftRadius),
          artRadius: img ? parseFloat(getComputedStyle(img).borderTopLeftRadius) : null,
          width: px(outer.width),
          height: px(outer.height),
        });
      }
    }
    return out;
  });
}
