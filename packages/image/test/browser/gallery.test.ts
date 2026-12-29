/**
 * The gestures of `<ImagePager>` and `<ImageCarousel>`: a strip that follows a
 * mouse and settles, flicks, hover zones and a finger's swipe. jsdom scrolls
 * nothing and lays nothing out.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Browser } from "playwright-core";
import type { ViteDevServer } from "vite";
import { Gallery, launch, paced, servePage, sleep } from "./harness.js";
import type { OpenOptions } from "./harness.js";

let browser: Browser;
let server: ViteDevServer;
let opened: Gallery | undefined;

async function open(query = "", options: OpenOptions = {}): Promise<Gallery> {
  await opened?.close();
  const url = `${server.resolvedUrls?.local[0] ?? ""}gallery.html?${query}`;
  opened = await Gallery.open(browser, url, options);
  return opened;
}

beforeAll(async () => {
  const executablePath = process.env["STAPEL_CHROMIUM"];
  if (!executablePath) throw new Error("no browser named: start this with `pnpm test:browser`");
  browser = await launch(executablePath);
  server = await servePage();
  // The server bundles the dependencies on the first load.
  await (await open()).close();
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

/** Near the right edge of the box, where a drag to the left starts. */
const right = (g: Gallery) => g.box.x + g.box.width * 0.85;

/** The strip is where the pointer put it, to a pixel. */
function expectFollowed(samples: readonly { pointer: number; strip: number }[]): void {
  expect(samples).toHaveLength(3);
  for (const { pointer, strip } of samples) expect(Math.abs(pointer - strip)).toBeLessThanOrEqual(1);
}

describe("carousel: a mouse drag", () => {
  it("is followed one to one and settles on the next picture", async () => {
    const g = await open();
    const samples = await g.drag(right(g), -200, { sampleAt: [3, 6, 9], release: false });
    expectFollowed(samples);
    await g.mouse("mouseReleased", right(g) - 200);
    await g.expectRest({ active: 1, seen: [1] });
  });

  it.each([
    [20, 0, []],
    [40, 0, []],
    [60, 1, [1]],
  ] as const)("released at %i% of a slide rests on picture %i", async (percent, active, seen) => {
    const g = await open();
    expectFollowed(await g.drag(right(g), (-percent / 100) * g.slide, { sampleAt: [3, 6, 9] }));
    await g.expectRest({ active, seen });
  });

  it("stands still past the first picture", async () => {
    const g = await open();
    await g.drag(g.box.x + 60, 200, { release: false });
    expect(await g.scroll()).toBe(0);
    await g.mouse("mouseReleased", g.box.x + 260);
    await g.expectRest({ active: 0, scrollLeft: 0 });
  });

  it("ends at a release outside the box, past its right edge", async () => {
    const g = await open();
    await g.drag(g.box.x + g.box.width - 20, 280);
    await g.expectRest({ active: 0, scrollLeft: 0 });
  });

  it("ends at a release outside the box, past its left edge", async () => {
    const g = await open();
    const from = g.box.x + g.box.width - 60;
    await g.drag(from, 2 - from);
    await g.expectRest({ active: 1 });
  });

  it("follows a mouse that leaves the box at once", async () => {
    const g = await open("index=2");
    await g.drag(g.box.x + g.box.width - 3, 240, { steps: 8 });
    await g.expectRest({ active: 1 });
  });

  it("goes back to the picture it started on when cancelled", async () => {
    const g = await open();
    await g.drag(right(g), -0.7 * g.slide, { release: false });
    await g.cancel();
    await g.expectRest({ active: 0, scrollLeft: 0, seen: [1, 0] });
  });

  it("turns one picture on, then another, then one back", async () => {
    const g = await open();
    await g.drag(right(g), -0.6 * g.slide);
    await g.rest();
    await g.drag(right(g), -0.6 * g.slide);
    await g.rest();
    await g.drag(g.box.x + 60, 0.6 * g.slide);
    await g.expectRest({ active: 1, seen: [1, 2, 1] });
  });
});

describe("carousel: clicks and links", () => {
  it("opens the link on a click", async () => {
    const g = await open();
    await g.drag(g.box.x + 140, 0, { steps: 0, hold: 0 });
    await g.expectRest({ active: 0, hash: "#opened1", seen: [] });
  });

  it("opens the link after a move under the slop", async () => {
    const g = await open();
    await g.drag(g.box.x + 100, 3, { steps: 3, hold: 0 });
    await g.expectRest({ active: 0, hash: "#opened1", seen: [] });
  });

  it("opens no link after a drag", async () => {
    const g = await open();
    expectFollowed(await g.drag(g.box.x + 200, -60, { sampleAt: [3, 6, 9] }));
    await g.expectRest({ active: 0, hash: "", seen: [] });
  });
});

describe("carousel: flicks", () => {
  it("turns one picture for a 50px flick", async () => {
    const g = await open();
    await g.flick(right(g), -50);
    await g.expectFlicks(1);
    await g.expectRest({ active: 1, seen: [1] });
  });

  it("turns back for a flick to the right", async () => {
    const g = await open("index=1");
    await g.flick(g.box.x + 60, 50);
    await g.expectFlicks(1);
    await g.expectRest({ active: 0 });
  });

  it("turns three pictures for three flicks during the settle of the one before", () =>
    paced(async () => {
      const g = await open();
      for (let i = 0; i < 3; i += 1) {
        await g.flick(right(g), -60);
      }
      await g.expectFlicks(3);
      await g.expectTookOver(Infinity, 2);
      await g.expectRest({ active: 3, seen: [1, 2, 3] });
    }));

  it.each([
    ["a little apart", 120],
    ["each from rest", 700],
  ])("turns three pictures for three flicks %s", async (_, gap) => {
    const g = await open();
    for (let i = 0; i < 3; i += 1) {
      await g.flick(right(g), -60);
      await sleep(gap);
    }
    await g.expectFlicks(3);
    await g.expectRest({ active: 3, seen: [1, 2, 3] });
  });

  it("is taken back by a drag during its settle", () =>
    paced(async () => {
      const g = await open();
      await g.flick(right(g), -60);
      await g.drag(g.box.x + 60, 120, { ms: 10 });
      await g.expectFlicks(1, [1]);
      // From further on, 120px back leaves another picture the nearest.
      await g.expectTookOver(120 + g.slide / 2);
      await g.expectRest({ active: 0, seen: [1, 0] });
    }));

  it("two of them are taken back by one long drag during the settle", () =>
    paced(async () => {
      const g = await open();
      for (let i = 0; i < 2; i += 1) {
        await g.flick(right(g), -60);
      }
      await g.drag(g.box.x + 20, 310, { steps: 20, ms: 10 });
      await g.expectFlicks(2, [2]);
      await g.expectTookOver(310 + g.slide / 2);
      await g.expectRest({ active: 0, seen: [1, 2, 0] });
    }));

  it("stands when the drag that took its settle over is cancelled", () =>
    paced(async () => {
      const g = await open();
      await g.flick(right(g), -60);
      await g.drag(g.box.x + 60, 120, { ms: 10, release: false });
      await g.cancel();
      await g.expectFlicks(1);
      // From further on, the drag does not come near the first picture.
      await g.expectTookOver(120 + g.slide / 2);
      await g.expectRest({ active: 1, seen: [1] });
    }));
});

describe("carousel: right to left", () => {
  it("starts at the first picture, at the right", async () => {
    const g = await open("rtl");
    await g.expectRest({ active: 0, scrollLeft: 0 });
  });

  it("follows a drag to the right and goes forward", async () => {
    const g = await open("rtl");
    expectFollowed(await g.drag(g.box.x + 40, 200, { sampleAt: [3, 6, 9] }));
    await g.expectRest({ active: 1, seen: [1] });
  });

  it("goes back for a flick to the left", async () => {
    const g = await open("rtl&index=2");
    await g.flick(g.box.x + 250, -50);
    await g.expectFlicks(1);
    await g.expectRest({ active: 1 });
  });

  it("turns three pictures for three flicks during each other's settle", () =>
    paced(async () => {
      const g = await open("rtl");
      for (let i = 0; i < 3; i += 1) {
        await g.flick(g.box.x + 40, 60);
      }
      await g.expectFlicks(3);
      await g.expectTookOver(Infinity, 2);
      await g.expectRest({ active: 3, seen: [1, 2, 3] });
    }));
});

describe("carousel: index, motion, touch and keyboard", () => {
  it("shows the last picture for its index", async () => {
    const g = await open("index=3");
    await g.expectRest({ active: 3 });
  });

  it("moves to a changed index", async () => {
    const g = await open();
    await g.setIndex(2);
    await g.expectRest({ active: 2, seen: [2] });
  });

  // A known open defect, pinned as it is. Expected: the index is applied after
  // the release, `active: 2` and "3 / 4".
  it("does not apply an index changed during a drag", async () => {
    const g = await open();
    await g.drag(right(g), -0.2 * g.slide, { release: false });
    await g.setIndex(2);
    await g.mouse("mouseReleased", right(g) - 0.2 * g.slide);
    await g.expectRest({ active: 0, counter: "1 / 4" });
  });

  it("jumps at the release under reduced motion", async () => {
    const g = await open("", { reducedMotion: true });
    await g.drag(right(g), -0.6 * g.slide);
    await sleep(40);
    expect(await g.scroll()).toBe(300);
    await g.expectRest({ active: 1, seen: [1] });
  });

  it("is swiped by a finger", async () => {
    const g = await open("", { touch: true });
    await g.swipe(-200);
    await g.expectRest({ active: 1, seen: [1] });
  });

  it("turns a picture for an arrow key", async () => {
    const g = await open();
    await g.page.locator("ul").focus();
    await g.page.keyboard.press("ArrowRight");
    await g.expectRest({ active: 1, seen: [1] });
  });

  it("has nothing to turn with one picture, and no counter", async () => {
    const g = await open("one");
    await g.drag(right(g), -200);
    // With no gesture of its own, the box leaves a drag on the link to the browser.
    await g.expectRest({ active: 0, counter: null, scrollLeft: 0, seen: [] }, { nativeDrag: true });
  });
});

describe("pager", () => {
  it("rests on the first picture with its counter and a dot for each", async () => {
    const g = await open("c=pager");
    await g.expectRest({ active: 0, scrollLeft: 0, seen: [] });
    expect(await g.page.locator("[data-stapel-carousel-dot]").count()).toBe(4);
  });

  it("shows the picture of the zone under the mouse", async () => {
    const g = await open("c=pager");
    await g.mouse("mouseMoved", g.box.x + 10);
    await g.rest();
    await g.mouse("mouseMoved", g.box.x + g.box.width * 0.62);
    await g.expectRest({ active: 2, seen: [2] });
  });

  it("counts the zones from the right in a right-to-left page", async () => {
    const g = await open("c=pager&rtl");
    await g.mouse("mouseMoved", g.box.x + g.box.width * 0.5);
    // A frame between the two moves, as between two moves of a real mouse.
    await g.rest();
    await g.mouse("mouseMoved", g.box.x + g.box.width * 0.05);
    await g.expectRest({ active: 3 });
  });

  it("puts the first picture back when the mouse leaves", async () => {
    const g = await open("c=pager");
    await g.mouse("mouseMoved", g.box.x + 10);
    await g.rest();
    await g.mouse("mouseMoved", g.box.x + g.box.width * 0.62);
    await g.rest();
    await g.mouse("mouseMoved", g.box.x + g.box.width + 200);
    await g.expectRest({ active: 0, scrollLeft: 0, seen: [2, 0] });
  });

  it("is swiped by a finger", async () => {
    const g = await open("c=pager", { touch: true });
    await g.swipe(-0.7 * g.box.width);
    await g.expectRest({ active: 1, seen: [1] });
  });
});
