/**
 * `<ImageEditor>` and its core in a real browser: what an avatar's file is made
 * of, whether the toolbars fit a phone, and a file that does not decode. jsdom
 * has no decoder, no canvas and no layout.
 */
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Browser, BrowserContext, Page } from "playwright-core";
import type { ViteDevServer } from "vite";
import { LOAD_TIMEOUT, launch, servePage } from "./harness.js";

let browser: Browser;
let server: ViteDevServer;
let context: BrowserContext | undefined;
let errors: string[] = [];

interface Screen {
  readonly width: number;
  readonly height?: number;
  readonly touch?: boolean;
}

async function open(query = "", { width, height = 780, touch = false }: Screen = { width: 390 }): Promise<Page> {
  errors = [];
  context = await browser.newContext({ viewport: { width, height }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${server.resolvedUrls?.local[0] ?? ""}editor.html?${query}`, { timeout: LOAD_TIMEOUT });
  const settled = query.includes("file=") ? "button" : '[data-testid="image-editor-canvas"]';
  await page.locator(settled).first().waitFor({ timeout: LOAD_TIMEOUT });
  return page;
}

beforeAll(async () => {
  const executablePath = process.env["STAPEL_CHROMIUM"];
  if (!executablePath) throw new Error("no browser named: start this with `pnpm test:browser`");
  browser = await launch(executablePath);
  server = await servePage();
  // The server bundles the dependencies on the first load.
  await open();
  await context?.close();
});
afterAll(async () => {
  try {
    await browser.close();
  } finally {
    await server.close();
  }
});
afterEach(async () => {
  await context?.close();
  context = undefined;
});

interface Shot {
  readonly type: string;
  readonly width: number;
  readonly bytes: number;
  /** RGBA at the corner and in the middle of the result. */
  readonly corner: readonly number[];
  readonly middle: readonly number[];
}

interface Drawing {
  readonly width: number;
  readonly height: number;
  readonly encoding: string;
  /** The type the file claims; the encoding when absent. */
  readonly claims?: string;
  /** What is painted: `disc` leaves the corners transparent, `right` clears the right third, `noise` is a disc of noise. */
  readonly paint: "full" | "disc" | "right" | "noise";
}

/** Encodes a drawing in the page, runs it through the core and reads the result back. */
function render(page: Page, how: "avatar" | "edit", drawing: Drawing, options: object = {}): Promise<Shot> {
  return page.evaluate(
    async ([how, d, options]) => {
      const make = (width: number, height: number) => {
        const canvas = new OffscreenCanvas(width, height);
        return [canvas, canvas.getContext("2d") as OffscreenCanvasRenderingContext2D] as const;
      };
      const [canvas, ctx] = make(d.width, d.height);
      ctx.fillStyle = "rgb(200, 40, 40)";
      if (d.paint === "full") ctx.fillRect(0, 0, d.width, d.height);
      else if (d.paint === "right") ctx.fillRect(0, 0, (d.width * 2) / 3, d.height);
      else {
        if (d.paint === "noise") {
          const data = ctx.createImageData(d.width, d.height);
          let seed = 1;
          for (let i = 0; i < data.data.length; i += 1) {
            seed = (seed * 16807) % 2147483647;
            data.data[i] = i % 4 === 3 ? 255 : seed % 256;
          }
          ctx.putImageData(data, 0, 0);
          ctx.globalCompositeOperation = "destination-in";
        }
        ctx.beginPath();
        ctx.arc(d.width / 2, d.height / 2, Math.min(d.width, d.height) / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      const encoded = await canvas.convertToBlob({ type: d.encoding });
      const source = new Blob([encoded], { type: d.claims ?? d.encoding });
      const { renderAvatar, renderEdit, emptyEdit, centeredAspectCrop } = window.__editor;
      const size = { width: d.width, height: d.height };
      // The turn makes it an edit even where the crop is the whole picture.
      const edit = { ...emptyEdit(size), quarterTurns: 2 as const, crop: centeredAspectCrop(size, 1) };
      const blob = await (how === "avatar" ? renderAvatar(source, edit, options) : renderEdit(source, edit));
      const bitmap = await createImageBitmap(blob);
      const [, back] = make(bitmap.width, bitmap.height);
      back.drawImage(bitmap, 0, 0);
      const at = (x: number, y: number) => [...back.getImageData(x, y, 1, 1).data];
      const half = Math.floor(bitmap.width / 2);
      return { type: blob.type, width: bitmap.width, bytes: blob.size, corner: at(2, 2), middle: at(half, half) };
    },
    [how, drawing, options] as const
  );
}

const DISC: Drawing = { width: 600, height: 600, encoding: "image/png", paint: "disc" };

function expectColour(got: readonly number[], want: readonly number[]): void {
  got.forEach((value, i) => expect(Math.abs(value - (want[i] ?? 0)), `rgba ${got.join(",")}`).toBeLessThanOrEqual(6));
}

describe("the file of an avatar", () => {
  it.each(["image/png", "image/webp"])("keeps the transparency of a %s source, as PNG", async (encoding) => {
    const got = await render(await open(), "avatar", { ...DISC, encoding });
    expect(got).toMatchObject({ type: "image/png", width: 512 });
    expect(got.corner[3]).toBe(0);
    expectColour(got.middle, [200, 40, 40, 255]);
  });

  it.each(["", "image/jpeg"])("keeps it for a file that says its type is `%s`", async (claims) => {
    const got = await render(await open(), "avatar", { ...DISC, claims });
    expect(got.type).toBe("image/png");
    expect(got.corner[3]).toBe(0);
  });

  it("is a JPEG for an opaque PNG whose sides do not scale to whole pixels", async () => {
    const got = await render(await open(), "avatar", { width: 3000, height: 2001, encoding: "image/png", paint: "full" });
    expect(got).toMatchObject({ type: "image/jpeg", width: 512 });
    expectColour(got.corner, [200, 40, 40, 255]);
  });

  it("is a JPEG when only the part outside the crop is transparent", async () => {
    const got = await render(await open(), "avatar", { width: 1800, height: 600, encoding: "image/png", paint: "right" });
    expect(got.type).toBe("image/jpeg");
  });

  it("is a JPEG over the `background` a host names, white under a colour it cannot read", async () => {
    const page = await open();
    const blue = await render(page, "avatar", DISC, { background: "rgb(20, 60, 220)" });
    expect(blue.type).toBe("image/jpeg");
    expectColour(blue.corner, [20, 60, 220, 255]);
    const unreadable = await render(page, "avatar", DISC, { background: "no colour" });
    expectColour(unreadable.corner, [255, 255, 255, 255]);
  });

  it("stays under `maxBytes` as a PNG by getting smaller", async () => {
    const got = await render(await open(), "avatar", { ...DISC, paint: "noise" }, { maxBytes: 200_000 });
    expect(got.type).toBe("image/png");
    expect(got.bytes).toBeLessThanOrEqual(200_000);
    expect(got.width).toBeLessThan(512);
    expect(got.corner[3]).toBe(0);
  });
});

describe("the file of an edit", () => {
  it.each(["application/octet-stream", "image/jpeg"])("keeps transparency for a file that says it is %s", async (claims) => {
    const got = await render(await open(), "edit", { ...DISC, claims });
    expect(got.type).toBe("image/png");
    expect(got.corner[3]).toBe(0);
  });

  it("is a JPEG for an opaque PNG whose sides do not scale to whole pixels", async () => {
    const got = await render(await open(), "edit", { width: 3000, height: 2001, encoding: "image/png", paint: "full" });
    expect(got.type).toBe("image/jpeg");
  });
});

/** Everything of the editor that is wider than its place, cut short, or too small for a finger. */
function misfits(page: Page, floor: number): Promise<string[]> {
  return page.evaluate((floor) => {
    const found: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) found.push(`the page scrolls: ${String(root.scrollWidth)}`);
    const section = document.querySelector('[data-testid="image-editor"]') as HTMLElement;
    const name = (el: Element) => el.closest("[data-testid]")?.getAttribute("data-testid") ?? el.className;
    const targets = section.querySelectorAll<HTMLElement>("button, label");
    if (targets.length < 5) found.push(`only ${String(targets.length)} controls`);
    for (const el of targets) {
      const box = el.getBoundingClientRect();
      const what = `${name(el)} "${el.textContent}" ${box.width.toFixed(1)}x${box.height.toFixed(1)} at ${box.left.toFixed(1)}`;
      if (box.left < 0 || box.right > innerWidth || box.bottom > innerHeight) found.push(`outside: ${what}`);
      if (box.width < floor || box.height < floor) found.push(`small: ${what}`);
      // The words themselves and not `scrollWidth`, which counts antd's click ring too.
      const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(texts.currentNode);
        const word = range.getBoundingClientRect();
        for (let around = texts.currentNode.parentElement; around !== null; around = around === el ? null : around.parentElement) {
          const edge = around.getBoundingClientRect();
          if (word.left >= edge.left - 0.5 && word.right <= edge.right + 0.5) continue;
          found.push(`cut: ${what}, the words are ${word.width.toFixed(1)} wide in ${edge.width.toFixed(1)}`);
          break;
        }
      }
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const disabled = el instanceof HTMLButtonElement && el.disabled;
      if (!disabled && (hit === null || !el.contains(hit))) found.push(`covered: ${what}`);
    }
    const slider = section.querySelector<HTMLElement>(".ant-slider");
    if (slider !== null) {
      const box = slider.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      const x = box.left + box.width / 2;
      for (const y of [middle - floor / 2 + 1, middle + floor / 2 - 1]) {
        if (!slider.contains(document.elementFromPoint(x, y))) found.push(`the slider is not under a finger ${String(y - middle)}px off`);
      }
    }
    const stage = document.querySelector('[data-testid="image-editor-canvas"]') as HTMLElement;
    if (stage.clientHeight < 200) found.push(`the picture keeps ${String(stage.clientHeight)}px`);
    return found;
  }, floor);
}

const FINGER = 44;
const SCREENS = [320, 390, 820].flatMap((width) =>
  (["en", "ru", "es"] as const).flatMap((lang) =>
    ["", "mode=crop", "avatar"].map((view) => [width, lang, view] as const)
  )
);

/** The least and the most of each RGBA channel along one edge of a picture. */
interface Edge {
  readonly least: readonly number[];
  readonly most: readonly number[];
}

interface Turn {
  readonly quarterTurns: 0 | 1 | 2 | 3;
  readonly mirrored?: boolean;
  /** The kept part, in shares of the turned picture. */
  readonly crop?: readonly [x: number, y: number, width: number, height: number];
}

/** A picture of one colour, with `border` clear pixels around it, through the core: its type and its four edges. */
function edgesOf(
  page: Page,
  how: "avatar" | "edit",
  picture: { readonly size: readonly [number, number]; readonly colour: string; readonly border?: number; readonly encoding?: string },
  turn: Turn
): Promise<{ type: string; edges: Record<string, Edge> }> {
  return page.evaluate(
    async ([how, { size: [width, height], colour, border = 0, encoding = "image/png" }, turn]) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
      ctx.fillStyle = colour;
      ctx.fillRect(border, border, width - 2 * border, height - 2 * border);
      const source = await canvas.convertToBlob({ type: encoding, quality: 1 });
      const { renderAvatar, renderEdit, emptyEdit, frameOf, centeredAspectCrop } = window.__editor;
      const turned = { ...emptyEdit({ width, height }), quarterTurns: turn.quarterTurns, mirrored: turn.mirrored ?? false };
      const frame = frameOf(turned);
      const share = turn.crop;
      const crop = share
        ? { x: share[0] * frame.width, y: share[1] * frame.height, width: share[2] * frame.width, height: share[3] * frame.height }
        : null;
      const blob =
        how === "avatar"
          ? await renderAvatar(source, { ...turned, crop: centeredAspectCrop(frame, 1) })
          : await renderEdit(source, { ...turned, crop });
      const bitmap = await createImageBitmap(blob);
      const { width: w, height: h } = bitmap;
      const back = new OffscreenCanvas(w, h).getContext("2d") as OffscreenCanvasRenderingContext2D;
      back.drawImage(bitmap, 0, 0);
      const edge = (x: number, y: number, dx: number, dy: number) => {
        const data = back.getImageData(x, y, dx, dy).data;
        const channel = (c: number) => [...data].filter((_, i) => i % 4 === c);
        return {
          least: [0, 1, 2, 3].map((c) => Math.min(...channel(c))),
          most: [0, 1, 2, 3].map((c) => Math.max(...channel(c))),
        };
      };
      const edges = { top: edge(0, 0, w, 1), bottom: edge(0, h - 1, w, 1), left: edge(0, 0, 1, h), right: edge(w - 1, 0, 1, h) };
      return { type: blob.type, edges };
    },
    [how, picture, turn] as const
  );
}

const COLOURS = [
  ["white", 255],
  ["dark", 40],
] as const;
const TURNS: readonly (readonly [string, Turn])[] = [
  ["turned once", { quarterTurns: 1 }],
  ["upside down", { quarterTurns: 2 }],
  ["turned back and mirrored", { quarterTurns: 3, mirrored: true }],
  ["cropped to a corner", { quarterTurns: 0, crop: [0.37, 0.41, 0.63, 0.59] }],
  ["cropped inside and turned", { quarterTurns: 1, crop: [0.113, 0.207, 0.519, 0.611] }],
];
/** Sides that scale to whole pixels in neither, one or both directions. */
const SIZES = [
  [2999, 2001],
  [3000, 1099],
  [1099, 3000],
  [777, 501],
] as const;

describe("the edges of the file", () => {
  it.each(COLOURS.flatMap(([name, value]) => SIZES.map((size) => [name, size, value] as const)))(
    "are those of an opaque %s picture of %j",
    async (_, size, value) => {
      const page = await open();
      const colour = `rgb(${String(value)}, ${String(value)}, ${String(value)})`;
      const wrong: string[] = [];
      for (const encoding of ["image/png", "image/jpeg"])
        for (const how of ["edit", "avatar"] as const)
          for (const [turn, edit] of TURNS) {
            const got = await edgesOf(page, how, { size, colour, encoding }, edit);
            const where = `${encoding}, ${how}, ${turn}`;
            if (got.type !== "image/jpeg") wrong.push(`${where}: ${got.type}`);
            for (const [side, { least, most }] of Object.entries(got.edges))
              if ([...least.slice(0, 3), ...most.slice(0, 3)].some((c) => Math.abs(c - value) > 2))
                wrong.push(`${where}, ${side}: ${least.join(",")} to ${most.join(",")}`);
          }
      expect(wrong).toEqual([]);
    }
  );

  it.each([
    ["edit", [400, 300]],
    ["edit", [2999, 2001]],
    ["avatar", [400, 400]],
    ["avatar", [1200, 1200]],
  ] as const)("keep a clear border of one pixel, %s of %j", async (how, size) => {
    const got = await edgesOf(await open(), how, { size, colour: "white", border: 1 }, { quarterTurns: 2 });
    expect(got.type).toBe("image/png");
    for (const { most } of Object.values(got.edges)) expect(most[3]).toBeLessThan(255);
  });
});

describe("the toolbars under a finger", () => {
  it.each(SCREENS)("fit %ipx in %s, view `%s`", async (width, lang, view) => {
    const page = await open(`lang=${lang}&${view}`, { width, touch: true });
    expect(await misfits(page, FINGER)).toEqual([]);
    expect(errors).toEqual([]);
  });

  it.each([
    ["en", "Preparing"],
    ["ru", "Готовим"],
    ["es", "Preparando"],
  ])("fit 320px while the picture is prepared, in %s", async (lang, words) => {
    const page = await open(`lang=${lang}&avatar`, { width: 320, touch: true });
    await page.evaluate(() => {
      OffscreenCanvas.prototype.convertToBlob = () => new Promise<Blob>(() => undefined);
    });
    await page.locator('[data-testid="image-editor-done"]').tap();
    await page.getByText(words).waitFor();
    // The button loses its icon's animation frame to the first paint.
    await page.waitForTimeout(500);
    expect(await misfits(page, FINGER)).toEqual([]);
  });
});

describe("the width of the editor", () => {
  const widthIn = async (box: string, width: number) => {
    const page = await open(`box=${box}`, { width });
    return page.evaluate(() => {
      const { left, top, width } = (document.querySelector('[data-testid="image-editor"]') as HTMLElement).getBoundingClientRect();
      return { left, top, width, scroll: document.documentElement.scrollWidth };
    });
  };

  it.each([
    ["row", 0],
    ["center", 405],
    ["inline", 0],
    ["indent", 0],
    ["dialog", 405],
  ])("is its own in a parent that takes its width from it, `%s`", async (box, left) => {
    expect(await widthIn(box, 1200)).toEqual({ left, top: 0, width: 390, scroll: 1200 });
  });

  it.each([
    ["narrow", 1200],
    ["row", 320],
    ["center", 320],
  ])("is the parent's when that is narrower, `%s` on a screen of %ipx", async (box, screen) => {
    expect(await widthIn(box, screen)).toEqual({ left: 0, top: 0, width: 320, scroll: screen });
  });

  it.each([
    [320, 288],
    [375, 320],
  ])("holds every button in a dialog centred by hand on %ipx", async (screen, width) => {
    const page = await open("box=dialog", { width: screen });
    const found = await page.evaluate(() => {
      const editor = document.querySelector('[data-testid="image-editor"]') as HTMLElement;
      const { left, right, width } = editor.getBoundingClientRect();
      const outside = [...editor.querySelectorAll("button")].filter((button) => {
        const box = button.getBoundingClientRect();
        return box.left < left - 0.5 || box.right > right + 0.5;
      });
      return { width, outside: outside.map((button) => button.getAttribute("data-testid") ?? button.textContent) };
    });
    expect(found).toEqual({ width, outside: [] });
  });

  it.each(
    ["rowWrapper", "gridWrapper", "inline"].flatMap((box) =>
      [320, 375].flatMap((screen) => [0, 16].map((pad) => [box, screen, pad] as const))
    )
  )("never makes a phone's page wider, `%s` on %ipx with %ipx of padding", async (box, screen, pad) => {
    expect(await widthIn(pad === 0 ? box : `${box}&pad`, screen)).toEqual({ left: pad, top: 0, width: screen - 2 * pad, scroll: screen });
  });
});

/** A picture for the picker. */
async function pngOf(page: Page): Promise<Buffer> {
  const png = await page.evaluate(async () => {
    const blob = await new OffscreenCanvas(40, 30).getContext("2d")?.canvas.convertToBlob();
    return [...new Uint8Array((await blob?.arrayBuffer()) as ArrayBuffer)];
  });
  return Buffer.from(png);
}

async function pick(page: Page, buffer: Buffer): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.locator('[data-testid="image-editor-pick-another"]').click();
  await (await chooser).setFiles({ name: "other.png", mimeType: "image/png", buffer });
}

describe("a file that does not decode", () => {
  it("names HEIC, takes another picture and opens it", async () => {
    const page = await open("file=heic&seams", { width: 320, touch: true });
    await page.getByText("HEIC").waitFor();
    await pick(page, await pngOf(page));
    await page.locator('[data-testid="image-editor-canvas"]').waitFor();
    expect(await page.evaluate(() => window.__calls)).toEqual(["another:other.png"]);
  });

  it("gives the focus to the editor of the picture picked", async () => {
    const page = await open("file=heic&seams");
    await pick(page, await pngOf(page));
    await page.locator('[data-testid="image-editor-canvas"]').waitFor();
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("image-editor");
  });

  const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("data-testid"));

  it("gives it the focus when the host converts the file first", async () => {
    const page = await open("file=heic&seams&convert&field");
    await pick(page, await pngOf(page));
    await page.locator('[data-testid="image-editor-canvas"]').waitFor();
    await expect.poll(() => focused(page)).toBe("image-editor");
  });

  it.each([
    ["refuses the file and changes the picture later", "refuse"],
    ["converts the file first", "convert"],
  ])("leaves the focus where the person put it when the host %s", async (_, host) => {
    const page = await open(`file=heic&seams&${host}&field`);
    await pick(page, await pngOf(page));
    await expect.poll(() => page.evaluate(() => window.__calls.length)).toBe(1);
    await page.locator('[data-testid="field"]').focus();
    if (host === "refuse") await page.evaluate(() => window.__swap());
    await page.locator('[data-testid="image-editor-canvas"]').waitFor();
    // The editor takes the focus in the commit that shows the canvas; two frames later it is settled.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await focused(page)).toBe("field");
  });

  it("hears the same file picked twice", async () => {
    const page = await open("file=heic&seams&refuse");
    const png = join(tmpdir(), `stapel-image-${String(process.pid)}.png`);
    writeFileSync(png, await pngOf(page));
    try {
      for (let i = 0; i < 2; i += 1) {
        const chooser = page.waitForEvent("filechooser");
        await page.locator('[data-testid="image-editor-pick-another"]').click();
        await (await chooser).setFiles(png);
        await expect.poll(() => page.evaluate(() => window.__calls.length)).toBe(i + 1);
      }
    } finally {
      rmSync(png);
    }
  });

  it("hands back the original when the person takes it unedited", async () => {
    const page = await open("file=heic&seams&lang=ru", { width: 390, touch: true });
    await page.locator('[data-testid="image-editor-use-original"]').tap();
    expect(await page.evaluate(() => window.__calls)).toEqual(["original:true"]);
  });

  it.each([320, 390])("explains a damaged file at %ipx and offers only Cancel without the seams", async (width) => {
    const page = await open("file=damaged&lang=ru", { width, touch: true });
    await page.getByText("повреждён").waitFor();
    expect(await page.locator("button").allTextContents()).toEqual(["Отмена"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const box = await page.locator("button").boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(FINGER);
  });
});
