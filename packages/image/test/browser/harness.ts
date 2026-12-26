/** Serves `page/` over the source tree, and drives a gallery with raw CDP input. */
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import type { ViteDevServer } from "vite";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, CDPSession, Page } from "playwright-core";
import { expect } from "vitest";

const PAGE = fileURLToPath(new URL("./page", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../..", import.meta.url));

/** How long a browser may take to start, or a page to become ready. Far above
 * what either needs, so that only a hung one runs out, not a loaded machine. */
export const LOAD_TIMEOUT = 120_000;

/** How long the strip may take to come to rest. */
const REST_TIMEOUT = 15_000;

/** A release at least this fast is a flick (`src/gallery/rules.ts`). */
const FLICK_PX_PER_MS = 0.5;

export function launch(executablePath: string): Promise<Browser> {
  // The page is on 127.0.0.1. A system proxy setting would still be resolved
  // before each new context's first request, which can take many seconds.
  return chromium.launch({ executablePath, args: ["--no-proxy-server"], timeout: LOAD_TIMEOUT });
}

export async function servePage(): Promise<ViteDevServer> {
  const server = await createServer({
    configFile: false,
    root: PAGE,
    mode: "development",
    logLevel: "error",
    cacheDir: `${PACKAGE}node_modules/.vite-browser`,
    server: { host: "127.0.0.1", fs: { strict: false }, hmr: false, watch: null },
    esbuild: { jsx: "automatic" },
    resolve: { alias: [{ find: /^@image/, replacement: `${PACKAGE}src` }], dedupe: ["react", "react-dom"] },
  });
  await server.listen(0);
  return server;
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface OpenOptions {
  readonly touch?: boolean;
  readonly reducedMotion?: boolean;
}

export interface DragOptions {
  /** Moves between the press and the release, `ms` apart. */
  readonly steps?: number;
  readonly ms?: number;
  /** A rest before the release, so that it has no speed. */
  readonly hold?: number;
  /** `false` leaves the button down. */
  readonly release?: boolean;
  /** Steps after which to record the pointer's travel and the strip's. */
  readonly sampleAt?: readonly number[];
}

export interface State {
  readonly active: number;
  readonly counter: string | null;
  readonly scrollLeft: number;
  readonly seen: readonly number[];
  readonly hash: string;
}

/** One gallery on its own page. */
export class Gallery {
  private constructor(
    private readonly context: BrowserContext,
    readonly page: Page,
    private readonly cdp: CDPSession,
    readonly box: { readonly x: number; readonly y: number; readonly width: number },
    /** One slide's width. */
    readonly slide: number,
    private readonly errors: string[]
  ) {}

  static async open(browser: Browser, url: string, options: OpenOptions = {}): Promise<Gallery> {
    const context = await browser.newContext({
      viewport: { width: 700, height: 340 },
      reducedMotion: options.reducedMotion ? "reduce" : "no-preference",
      ...(options.touch ? { hasTouch: true, isMobile: true } : {}),
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("https://cdn.example/**", (route) => {
      const n = "abcd".indexOf(route.request().url().slice(-1));
      return route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="${["teal", "tomato", "gold", "navy"][n] ?? "gray"}"/></svg>`,
      });
    });
    await page.goto(url, { timeout: LOAD_TIMEOUT });
    const element = page.locator('[data-testid="g"]');
    await element.waitFor({ timeout: LOAD_TIMEOUT });
    // One picture, not all: which of the off-screen ones are fetched is up to
    // the browser.
    await page.waitForFunction(
      () => [...document.images].some((image) => image.complete && image.naturalWidth > 0),
      undefined,
      { timeout: LOAD_TIMEOUT }
    );
    const box = await element.boundingBox();
    if (!box) throw new Error("the gallery has no box");
    const slide = await page.evaluate(() => (document.querySelector("li") as HTMLElement).getBoundingClientRect().width);
    const gallery = new Gallery(context, page, await context.newCDPSession(page), box, slide, errors);
    await gallery.rest();
    await gallery.record();
    return gallery;
  }

  /** Starts the record of reports, native events and release speeds. */
  private record(): Promise<void> {
    return this.page.evaluate(() => {
      const w = window as unknown as { __events: string[]; __speed: number[] };
      window.__seen.length = 0;
      w.__events = [];
      w.__speed = [];
      let trail: (readonly [number, number])[] = [];
      for (const type of ["pointerdown", "pointermove", "pointerup"] as const) {
        document.addEventListener(
          type,
          (event) => {
            if (type === "pointerdown") trail = [];
            trail.push([event.clientX, event.timeStamp]);
            if (type !== "pointerup") return;
            // The speed over the last 100ms of the press, the release included.
            const [x, t] = trail.find((q) => event.timeStamp - q[1] <= 100) ?? [event.clientX, event.timeStamp];
            w.__speed.push((event.clientX - x) / Math.max(1, event.timeStamp - t));
          },
          true
        );
      }
      for (const type of ["dragstart", "pointercancel"]) {
        document.addEventListener(type, (event) => w.__events.push(type + (event.defaultPrevented ? "!" : "")));
      }
    });
  }

  mouse(type: "mouseMoved" | "mousePressed" | "mouseReleased", x: number, buttons = 0): Promise<unknown> {
    return this.cdp.send("Input.dispatchMouseEvent", {
      type,
      x,
      y: this.box.y + 80,
      button: type === "mouseMoved" && !buttons ? "none" : "left",
      buttons,
      clickCount: 1,
    });
  }

  /** How far the strip is scrolled, to a tenth of a pixel. */
  scroll(): Promise<number> {
    return this.page.evaluate(() => Math.round((document.querySelector("ul") as HTMLElement).scrollLeft * 10) / 10);
  }

  /** A mouse drag of `dx` from `from`. */
  async drag(from: number, dx: number, options: DragOptions = {}): Promise<{ pointer: number; strip: number }[]> {
    const { steps = 10, ms = 30, hold = 200, release = true, sampleAt = [] } = options;
    const samples: { pointer: number; strip: number }[] = [];
    const origin = await this.scroll();
    await this.mouse("mouseMoved", from);
    await this.mouse("mousePressed", from, 1);
    for (let step = 1; step <= steps; step += 1) {
      await sleep(ms);
      const pointer = (dx * step) / steps;
      await this.mouse("mouseMoved", from + pointer, 1);
      if (sampleAt.includes(step)) {
        await sleep(60);
        samples.push({ pointer, strip: origin - (await this.scroll()) });
      }
    }
    if (hold) await sleep(hold);
    if (release) await this.mouse("mouseReleased", from + dx);
    return samples;
  }

  /** A quick drag released at once: two steps, which a loaded machine still
   * delivers above the flick speed. */
  async flick(from: number, dx: number): Promise<void> {
    await this.drag(from, dx, { steps: 2, ms: 8, hold: 0 });
  }

  /** Every release so far was fast enough to be a flick. A held drag releases
   * at speed 0 and is named by its place in `held`. */
  async expectFlicks(count: number, held: readonly number[] = []): Promise<void> {
    const speeds = await this.page.evaluate(() => (window as unknown as { __speed: number[] }).__speed);
    const flicks = speeds.filter((_, i) => !held.includes(i));
    expect(flicks, "releases measured").toHaveLength(count);
    for (const speed of flicks) {
      expect(
        Math.abs(speed),
        `input too slow: a flick was released at ${speed.toFixed(2)} px/ms`
      ).toBeGreaterThan(FLICK_PX_PER_MS);
    }
  }

  async swipe(dx: number): Promise<void> {
    const from = this.box.x + this.box.width * 0.8;
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) =>
      this.cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: x === undefined ? [] : [{ x, y: this.box.y + 80 }],
      });
    await touch("touchStart", from);
    for (let step = 1; step <= 10; step += 1) {
      await sleep(16);
      await touch("touchMove", from + (dx * step) / 10);
    }
    await touch("touchEnd");
  }

  /** A new `index`, returned from once React has rendered it and run its effects. */
  setIndex(index: number): Promise<void> {
    return this.page.evaluate(
      (next) =>
        new Promise<void>((resolve) => {
          window.__setIndex(next);
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
      index
    );
  }

  cancel(): Promise<void> {
    return this.page.evaluate(() => {
      document
        .querySelector("ul")
        ?.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1, pointerType: "mouse" }));
    });
  }

  /** Waits until the strip has its snap back and has stood still for 200ms. */
  rest(): Promise<void> {
    return this.page.evaluate(
      (limit) =>
        new Promise<void>((resolve, reject) => {
          const strip = document.querySelector("ul") as HTMLElement;
          let last = NaN;
          let since = 0;
          let frames = 0;
          let seen = 0;
          let handle = 0;
          const deadline = setTimeout(() => {
            cancelAnimationFrame(handle);
            reject(
              new Error(
                `the strip did not come to rest in ${String(limit)}ms: scrollLeft ${String(strip.scrollLeft)}, ` +
                  `snap "${strip.style.scrollSnapType}", ${String(seen)} frames drawn`
              )
            );
          }, limit);
          const frame = (now: number) => {
            seen += 1;
            const still = strip.scrollLeft === last && strip.style.scrollSnapType === "";
            frames = still ? frames + 1 : 0;
            if (!still) since = now;
            last = strip.scrollLeft;
            if (frames >= 10 && now - since >= 200) {
              clearTimeout(deadline);
              resolve();
            } else handle = requestAnimationFrame(frame);
          };
          handle = requestAnimationFrame(frame);
        }),
      REST_TIMEOUT
    );
  }

  state(): Promise<State> {
    return this.page.evaluate(() => {
      const gallery = document.querySelector('[data-testid="g"]') as HTMLElement;
      return {
        active: Number(gallery.dataset["galleryActive"]),
        counter: document.querySelector('[data-testid="g-counter"]')?.textContent ?? null,
        scrollLeft: Math.round((gallery.querySelector("ul") as HTMLElement).scrollLeft),
        seen: [...window.__seen],
        hash: location.hash,
      };
    });
  }

  /**
   * The strip comes to rest showing `want`, the counter agrees, and the gesture
   * left nothing behind: no selected text, no page error, and no native drag
   * unless `nativeDrag` says the gallery reads no drag.
   */
  async expectRest(
    want: Partial<State> & { readonly active: number },
    { nativeDrag = false }: { readonly nativeDrag?: boolean } = {}
  ): Promise<void> {
    await this.rest();
    const got = await this.state();
    expect(got).toMatchObject({ counter: `${String(want.active + 1)} / 4`, ...want });
    const leftovers = await this.page.evaluate(() => ({
      selected: String(getSelection()),
      nativeDrag: (window as unknown as { __events: string[] }).__events.includes("dragstart"),
    }));
    expect(leftovers).toEqual({ selected: "", nativeDrag });
    expect(this.errors).toEqual([]);
  }

  close(): Promise<void> {
    return this.context.close();
  }
}
