/** Serves `page/` over the source tree, and drives a gallery with raw CDP input. */
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import type { ViteDevServer } from "vite";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, CDPSession, Page } from "playwright-core";
import { expect } from "vitest";
import { DRAG_SLOP_PX, SWIPE_FLICK_VELOCITY } from "../../src/gallery/rules.js";

const PAGE = fileURLToPath(new URL("./page", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../..", import.meta.url));

/** How long a browser may take to start, or a page to become ready. Far above
 * what either needs, so that only a hung one runs out, not a loaded machine. */
export const LOAD_TIMEOUT = 120_000;

/** How long the strip may take to come to rest. */
const REST_TIMEOUT = 15_000;

/** How often a scenario is played before slow input fails it. */
const ATTEMPTS = 5;

/** A settle over sooner than this after its release was a jump, not an animation. */
const JUMP_MS = 100;

/** The machine delivered a gesture too late to be the one the scenario is about. */
export class SlowInput extends Error {
  override readonly name = "SlowInput";
}

/** Plays a scenario that needs its gestures close together, on a new page after slow input. */
export async function paced(play: () => Promise<void>): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await play();
      return;
    } catch (error) {
      if (!(error instanceof SlowInput)) throw error;
      if (attempt === ATTEMPTS) throw new SlowInput(`${error.message}, in each of ${String(ATTEMPTS)} attempts`);
    }
  }
}

export function launch(executablePath: string): Promise<Browser> {
  // The page is on 127.0.0.1. A system proxy setting would still be resolved
  // before each new context's first request, which can take many seconds.
  return chromium.launch({ executablePath, args: ["--no-proxy-server"], timeout: LOAD_TIMEOUT });
}

let served = 0;

/** A directory of its own for each server: the test files run beside each other,
 * and two servers writing one directory break each other's React. */
function cacheDir(): string {
  served += 1;
  return `${PACKAGE}node_modules/.vite-browser/${process.env["VITEST_POOL_ID"] ?? "0"}-${String(served)}`;
}

export async function servePage(): Promise<ViteDevServer> {
  const server = await createServer({
    configFile: false,
    root: PAGE,
    mode: "development",
    logLevel: "error",
    cacheDir: cacheDir(),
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

/** What the page heard of the mouse, on `window.__heard`. */
interface Heard {
  presses: number;
  /** Moves with the button down, and where the last one was. */
  moves: number;
  x: number;
  /** The speed of each release, as the library reads it. */
  speeds: number[];
  /** Of each press that became a drag: where the strip was at that moment if it
   * was in a settle, else null; and how long the last settle to end took, in ms. */
  tookOver: { at: number | null; settledIn: number | null }[];
  /** The native drags and cancels; `!` marks a prevented one. */
  events: string[];
}

/** One gallery on its own page. */
export class Gallery {
  /** The time the last mouse event was stamped with, in ms. */
  private clock = 0;
  /** The presses and moves heard up to the last drag. Kept here, because asking
   * the page costs time that a drag during a settle does not have. */
  private known = { presses: 0, moves: 0 };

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
    try {
      return await Gallery.load(context, url);
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  private static async load(context: BrowserContext, url: string): Promise<Gallery> {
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

  /** Starts the record of reports and of what the page hears. */
  private record(): Promise<void> {
    return this.page.evaluate((slop) => {
      window.__seen.length = 0;
      const heard: Heard = { presses: 0, moves: 0, x: NaN, speeds: [], tookOver: [], events: [] };
      (window as unknown as { __heard: Heard }).__heard = heard;
      const { sample, stampOf, velocityOf } = window.__velocity;
      const strip = document.querySelector("ul") as HTMLElement;
      let trail: { x: number; t: number }[] = [];
      let from: number | null = null;
      let released = 0;
      let settledIn: number | null = null;
      // The strip is without its snap from the start of a settle to its end.
      const settling = () => strip.style.scrollSnapType === "none";
      new MutationObserver(() => {
        if (!settling()) settledIn = performance.now() - released;
      }).observe(strip, { attributeFilter: ["style"] });
      const listen = (type: "pointerdown" | "pointermove" | "pointerup", hear: (event: PointerEvent) => void) =>
        document.addEventListener(type, (event) => event.pointerType === "mouse" && hear(event), true);
      listen("pointerdown", (event) => {
        heard.presses += 1;
        from = event.clientX;
        trail = [{ x: event.clientX, t: stampOf(event) }];
      });
      listen("pointermove", (event) => {
        if ((event.buttons & 1) === 0) return;
        heard.moves += 1;
        heard.x = event.clientX;
        sample(trail, event.clientX, stampOf(event));
        if (from === null || Math.abs(event.clientX - from) < slop) return;
        from = null;
        heard.tookOver.push({ at: settling() ? Math.abs(strip.scrollLeft) : null, settledIn });
      });
      listen("pointerup", (event) => {
        sample(trail, event.clientX, stampOf(event));
        heard.speeds.push(velocityOf(trail));
        released = performance.now();
      });
      for (const type of ["dragstart", "pointercancel"]) {
        document.addEventListener(type, (event) => heard.events.push(type + (event.defaultPrevented ? "!" : "")));
      }
    }, DRAG_SLOP_PX);
  }

  private heard(): Promise<Heard> {
    return this.page.evaluate(() => (window as unknown as { __heard: Heard }).__heard);
  }

  /** `after` is the time since the last mouse event, as the page is told it:
   * the event carries its own time, whenever the machine delivers it. */
  mouse(type: "mouseMoved" | "mousePressed" | "mouseReleased", x: number, buttons = 0, after = 0): Promise<unknown> {
    this.clock += after;
    return this.cdp.send("Input.dispatchMouseEvent", {
      type,
      x,
      y: this.box.y + 80,
      button: type === "mouseMoved" && !buttons ? "none" : "left",
      buttons,
      clickCount: 1,
      ...(this.clock > 0 ? { timestamp: this.clock / 1000 } : {}),
    });
  }

  /** How far the strip is scrolled, to a tenth of a pixel. */
  scroll(): Promise<number> {
    return this.page.evaluate(() => Math.round((document.querySelector("ul") as HTMLElement).scrollLeft * 10) / 10);
  }

  /** A mouse drag of `dx` from `from`. Fails when the page did not hear it. */
  async drag(from: number, dx: number, options: DragOptions = {}): Promise<{ pointer: number; strip: number }[]> {
    const { steps = 10, ms = 30, hold = 200, release = true, sampleAt = [] } = options;
    const samples: { pointer: number; strip: number }[] = [];
    const origin = sampleAt.length > 0 ? await this.scroll() : 0;
    this.clock = Math.max(Date.now(), this.clock + 1);
    await this.mouse("mouseMoved", from);
    await this.mouse("mousePressed", from, 1);
    for (let step = 1; step <= steps; step += 1) {
      await sleep(ms);
      const pointer = (dx * step) / steps;
      await this.mouse("mouseMoved", from + pointer, 1, ms);
      if (sampleAt.includes(step)) {
        await sleep(60);
        samples.push({ pointer, strip: origin - (await this.scroll()) });
      }
    }
    if (hold) {
      await sleep(hold);
      this.clock += hold;
      await this.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }
    const heard = await this.heard();
    expect(heard.presses - this.known.presses, "presses the page heard").toBe(1);
    if (steps > 0) expect(heard.moves - this.known.moves, "moves the page heard").toBeGreaterThan(0);
    // A native drag takes the rest of the moves away from the page.
    if (steps > 0 && !heard.events.includes("dragstart")) {
      expect(Math.abs(heard.x - (from + dx)), "the last move's distance from its place").toBeLessThanOrEqual(1);
    }
    this.known = heard;
    if (release) await this.mouse("mouseReleased", from + dx);
    return samples;
  }

  /** A quick drag released at once. Its speed is in the events' own times
   * (`mouse`), so a loaded machine does not slow it. */
  async flick(from: number, dx: number): Promise<void> {
    await this.drag(from, dx, { steps: 2, ms: 8, hold: 0 });
  }

  /** Every release so far was a flick to the library. A held drag releases at
   * speed 0 and is named by its place in `held`. The speed is stamped into the
   * events, so a wrong one is not the machine's doing. */
  async expectFlicks(count: number, held: readonly number[] = []): Promise<void> {
    const { speeds } = await this.heard();
    const flicks = speeds.filter((_, i) => !held.includes(i));
    expect(flicks, "releases measured").toHaveLength(count);
    for (const speed of flicks) {
      if (Math.abs(speed) < SWIPE_FLICK_VELOCITY) {
        throw new Error(
          `a flick was read at ${speed.toFixed(2)} px/ms, under ${String(SWIPE_FLICK_VELOCITY)}: ` +
            "the library reads the speed wrong, or the timestamps sent with the events do not reach the page"
        );
      }
    }
  }

  /** Each of the last `drags` drags began while the strip was in the settle of
   * the one before, and before the strip was `limit` px on. */
  async expectTookOver(limit = Infinity, drags = 1): Promise<void> {
    const last = (await this.heard()).tookOver.slice(-drags);
    expect(last, "drags that began").toHaveLength(drags);
    for (const { at, settledIn } of last) {
      if (at === null) {
        if (settledIn === null) throw new Error("the strip did not settle after the release: the library started no move");
        const took = `${settledIn.toFixed(0)}ms`;
        if (settledIn < JUMP_MS) throw new Error(`the settle was over in ${took}: the library jumped instead of animating`);
        throw new SlowInput(`input too slow: the settle was over in ${took}, before the drag began`);
      }
      if (at >= limit) {
        throw new SlowInput(`input too slow: the strip was ${at.toFixed(0)}px on when the drag began, ${limit.toFixed(0)} at most`);
      }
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
      nativeDrag: (window as unknown as { __heard: Heard }).__heard.events.includes("dragstart"),
    }));
    expect(leftovers).toEqual({ selected: "", nativeDrag });
    expect(this.errors).toEqual([]);
  }

  close(): Promise<void> {
    return this.context.close();
  }
}
