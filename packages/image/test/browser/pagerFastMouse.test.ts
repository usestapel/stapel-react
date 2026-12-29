/** `<ImagePager>` under a mouse that crosses its zones faster than the strip reports them. */
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import type { Browser } from "playwright-core";
import type { ViteDevServer } from "vite";
import { Gallery, launch, servePage } from "./harness.js";

let browser: Browser;
let server: ViteDevServer;
let opened: Gallery | undefined;

async function open(query: string): Promise<Gallery> {
  opened = await Gallery.open(browser, `${server.resolvedUrls?.local[0] ?? ""}gallery.html?${query}`);
  return opened;
}

beforeAll(async () => {
  const executablePath = process.env["STAPEL_CHROMIUM"];
  if (!executablePath) throw new Error("no browser named: start this with `pnpm test:browser`");
  browser = await launch(executablePath);
  server = await servePage();
  // The server bundles the dependencies on the first load.
  await (await open("")).close();
});
afterAll(async () => {
  try {
    await browser.close();
  } finally {
    await server.close();
  }
});
afterEach(async () => {
  await opened?.close();
  opened = undefined;
});

describe("pager", () => {
  it.each([
    ["", 0.3, 0.9],
    ["&rtl", 0.7, 0.1],
  ])("shows the zone of a mouse that is a zone ahead of the strip's report (page `%s`)", async (query, first, second) => {
    const g = await open(`c=pager${query}`);
    // Events made in the page: where in a frame a CDP one lands is up to the machine.
    await g.page.evaluate(
      ([first, second]) => {
        const box = document.querySelector('[data-testid="g"]') as HTMLElement;
        const move = (at: number) => {
          const { left, top, width } = box.getBoundingClientRect();
          const init = { bubbles: true, pointerType: "mouse", clientX: left + width * at, clientY: top + 80 };
          box.dispatchEvent(new PointerEvent("pointermove", init));
        };
        // The strip's `scroll` comes in the frame that ends with its measurement.
        box.querySelector("ul")?.addEventListener("scroll", () => move(second), { once: true });
        move(first);
      },
      [first, second] as const
    );
    await g.expectRest({ active: 3 });
  });
});
