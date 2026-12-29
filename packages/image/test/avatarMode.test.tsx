/**
 * The avatar mode of the editor: the state machine (locked square, circle, zoom keeping the centre), the output
 * policy, and the skin (zoom control, no drawing, square JPEG out). jsdom has no decoder or 2D canvas, so the render
 * is proven on its plan and with a stand-in canvas.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  DEFAULT_AVATAR_SIZE,
  MAX_CROP_ZOOM,
  avatarEditorOptions,
  avatarPolicy,
  centeredAspectCrop,
  cropAtZoom,
  cropZoom,
  currentEdit,
  emptyEdit,
  imageEditorReducer,
  initImageEditorState,
  renderAvatar,
} from "../src/editor/index.js";
import { ImageEditor } from "../src/default/ImageEditor.js";

const SOURCE = { width: 800, height: 600 };
/** Starts like a JPEG, whatever type it names. */
const jpegBytes = (type: string) => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type });

function avatarState() {
  return initImageEditorState({ source: SOURCE, initial: null, options: avatarEditorOptions() });
}

describe("avatar editor options", () => {
  it("lock a square crop drawn as a circle, framing only", () => {
    const state = avatarState();
    expect(state.aspect).toBe(1);
    expect(state.aspectFixed).toBe(true);
    expect(state.shape).toBe("circle");
    expect(state.tools).toEqual([]);
    expect(state.mode).toBe("crop");
  });

  it("leave the plain editor a rectangle", () => {
    expect(initImageEditorState({ source: SOURCE, initial: null }).shape).toBe("rect");
  });
});

describe("zoom", () => {
  const frame = SOURCE;

  it("1 is the largest square, 2 halves it, and the centre stays", () => {
    const base = centeredAspectCrop(frame, 1);
    expect(cropZoom(base, frame, 1)).toBeCloseTo(1);
    const two = cropAtZoom(base, frame, 1, 2);
    expect(two.width).toBeCloseTo(base.width / 2);
    expect(two.height).toBeCloseTo(two.width);
    expect(two.x + two.width / 2).toBeCloseTo(base.x + base.width / 2);
    expect(two.y + two.height / 2).toBeCloseTo(base.y + base.height / 2);
  });

  it("is bounded to 1 .. MAX_CROP_ZOOM and stays inside the frame near an edge", () => {
    const base = centeredAspectCrop(frame, 1);
    expect(cropAtZoom(base, frame, 1, 0.2).width).toBeCloseTo(base.width);
    expect(cropAtZoom(base, frame, 1, 99).width).toBeCloseTo(base.width / MAX_CROP_ZOOM);
    const corner = { x: 0, y: 0, width: 150, height: 150 };
    const zoomed = cropAtZoom(corner, frame, 1, 1.5);
    expect(zoomed.x).toBeGreaterThanOrEqual(0);
    expect(zoomed.y).toBeGreaterThanOrEqual(0);
    expect(zoomed.x + zoomed.width).toBeLessThanOrEqual(frame.width);
  });

  it("setZoom changes the crop through history and undo restores it; a plain free crop ignores it", () => {
    const start = avatarState();
    const zoomed = imageEditorReducer(start, { type: "setZoom", zoom: 3 });
    const crop = currentEdit(zoomed).crop;
    if (crop === null) throw new Error("no crop");
    expect(crop.width).toBeCloseTo(centeredAspectCrop(SOURCE, 1).width / 3);
    expect(crop.width).toBeCloseTo(crop.height);
    expect(currentEdit(imageEditorReducer(zoomed, { type: "undo" })).crop).toEqual(currentEdit(start).crop);
    const free = initImageEditorState({ source: SOURCE, initial: null });
    expect(imageEditorReducer(free, { type: "setZoom", zoom: 3 })).toBe(free);
  });
});

describe("zoom coalescing", () => {
  const zoomTo = (state: ReturnType<typeof avatarState>, zoom: number, newStep = false) =>
    imageEditorReducer(state, { type: "setZoom", zoom, newStep });

  it("a drag of many ticks is one undo step, and never flushes the history", () => {
    let state = imageEditorReducer(avatarState(), { type: "rotateRight" });
    const before = state.history.past.length;
    state = zoomTo(state, 1.01, true);
    for (let i = 2; i <= 200; i++) state = zoomTo(state, 1 + i * 0.02);
    expect(state.history.past.length).toBe(before + 1);
    expect(cropZoom(currentEdit(state).crop ?? centeredAspectCrop(SOURCE, 1), { width: 600, height: 800 }, 1)).toBeCloseTo(5, 0);
    const undone = imageEditorReducer(state, { type: "undo" });
    expect(undone.history.past.length).toBe(before);
    expect(currentEdit(undone).quarterTurns).toBe(1);
    expect(undone.history.future.length).toBe(1);
  });

  it("a new step, another action, undo and redo each end the run", () => {
    let state = zoomTo(avatarState(), 2, true);
    state = zoomTo(state, 3);
    expect(state.history.past.length).toBe(1);
    expect(zoomTo(state, 4, true).history.past.length).toBe(2);
    const turned = imageEditorReducer(state, { type: "rotateLeft" });
    expect(zoomTo(turned, 5).history.past.length).toBe(3);
    const redone = imageEditorReducer(imageEditorReducer(state, { type: "undo" }), { type: "redo" });
    expect(zoomTo(redone, 5).history.past.length).toBe(2);
  });
});

describe("zoom is offered by avatar mode, not by every fixed aspect", () => {
  it("a host with only an aspect keeps its controls; avatar options turn zoom on", () => {
    expect(initImageEditorState({ source: SOURCE, options: { aspect: 1 } }).zoomable).toBe(false);
    expect(initImageEditorState({ source: SOURCE, options: { aspect: 1, zoom: true } }).zoomable).toBe(true);
    expect(initImageEditorState({ source: SOURCE, options: { zoom: true } }).zoomable).toBe(false);
    expect(avatarState().zoomable).toBe(true);
  });
});

describe("renderAvatar size guarantee", () => {
  const picture = { image: {} as CanvasImageSource, width: 800, height: 600, close: () => undefined };
  beforeEach(() => {
    const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
    // A stand-in encoder: bytes grow with the pixels and with the quality, never below 100.
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, cb, _type, quality) {
      cb(new Blob([new Uint8Array(Math.max(100, Math.round(this.width * this.height * (quality ?? 1) * 0.5)))]));
    });
  });
  afterEach(() => vi.restoreAllMocks());
  const edit = { ...emptyEdit(SOURCE), crop: centeredAspectCrop(SOURCE, 1) };
  const jpeg = jpegBytes("image/jpeg");

  it("shrinks the picture when quality 0.5 is still over maxBytes", async () => {
    const blob = await renderAvatar(jpeg, edit, { picture, size: 512, maxBytes: 20_000 });
    expect(blob.size).toBeLessThanOrEqual(20_000);
  });

  it("returns the smallest try when even the floor is over the cap", async () => {
    const blob = await renderAvatar(jpeg, edit, { picture, maxBytes: 1 });
    expect(blob.size).toBe(100);
  });

  it("rejects an unusable size, quality or cap instead of looping or producing NaN", async () => {
    for (const bad of [{ size: Number.NaN }, { size: 0 }, { quality: 5 }, { quality: 0 }, { quality: Number.NaN }, { maxBytes: 0 }, { maxBytes: Number.NaN }]) {
      expect(() => avatarPolicy(bad)).toThrow(RangeError);
      await expect(renderAvatar(new Blob(["x"]), edit, { picture, ...bad })).rejects.toThrow(RangeError);
    }
  });
});

describe("renderAvatar format", () => {
  const picture = { image: {} as CanvasImageSource, width: 800, height: 600, close: () => undefined };
  const edit = { ...emptyEdit(SOURCE), crop: centeredAspectCrop(SOURCE, 1) };
  let types: string[];
  /** A canvas whose pixels all have this alpha. */
  function canvasOf(alpha: number): void {
    const ctx = new Proxy({}, {
      get: (_t, key) =>
        key === "getImageData"
          ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(alpha) })
          : () => undefined,
      set: () => true,
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
    types = [];
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb, type) => {
      types.push(String(type));
      cb(new Blob(["x"], { type: String(type) }));
    });
  }
  afterEach(() => vi.restoreAllMocks());
  const png = new Blob(["x"], { type: "image/png" });

  it("is PNG for a transparent crop, JPEG for an opaque one", async () => {
    canvasOf(0);
    expect((await renderAvatar(png, edit, { picture })).type).toBe("image/png");
    canvasOf(255);
    expect((await renderAvatar(png, edit, { picture })).type).toBe("image/jpeg");
    expect(types).toEqual(["image/jpeg"]);
  });

  it("is JPEG over a named background", async () => {
    canvasOf(0);
    expect((await renderAvatar(png, edit, { picture, background: "#ffffff" })).type).toBe("image/jpeg");
  });

  it("goes by the first bytes and not by the declared type", async () => {
    canvasOf(0);
    expect((await renderAvatar(jpegBytes("image/png"), edit, { picture })).type).toBe("image/jpeg");
    expect((await renderAvatar(new Blob(["x"], { type: "image/jpeg" }), edit, { picture })).type).toBe("image/png");
  });

  it("shrinks a PNG that is over maxBytes", async () => {
    canvasOf(0);
    const sides: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, cb, type) {
      sides.push(this.width);
      cb(new Blob([new Uint8Array(this.width * this.height)], { type: String(type) }));
    });
    const blob = await renderAvatar(png, edit, { picture, maxBytes: 100_000 });
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBeLessThanOrEqual(100_000);
    expect(sides.length).toBeGreaterThan(1);
  });
});

describe("avatar policy", () => {
  it("is a square box of 512 px by default, never below 16, JPEG under 300 KiB", () => {
    expect(avatarPolicy()).toMatchObject({ maxLongEdge: DEFAULT_AVATAR_SIZE, maxShortEdge: DEFAULT_AVATAR_SIZE, keepUnderBytes: 300 * 1024 });
    expect(avatarPolicy({ size: 256, maxBytes: 1000 })).toMatchObject({ maxLongEdge: 256, keepUnderBytes: 1000 });
    expect(avatarPolicy({ size: 2 }).maxLongEdge).toBe(16);
  });
});

describe("<ImageEditor avatar>", () => {
  beforeEach(() => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 400, height: 300, close: () => undefined })));
    const ctx = new Proxy({}, { get: (_t, key) => (key === "canvas" ? undefined : () => undefined), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => cb(new Blob(["jpeg"], { type: "image/jpeg" })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("offers zoom, turns and flips but no aspect choice or drawing; Done returns a re-encoded JPEG, never the source", async () => {
    const source = jpegBytes("image/jpeg");
    const onDone = vi.fn();
    render(<ImageEditor source={source} avatar onDone={onDone} onCancel={() => undefined} />);
    expect(await screen.findByTestId("image-editor-zoom")).toBeTruthy();
    expect(screen.queryByTestId("image-editor-aspect")).toBeNull();
    expect(screen.queryByTestId("image-editor-tool-pencil")).toBeNull();
    expect(screen.getByTestId("image-editor-rotate-left")).toBeTruthy();
    fireEvent.click(screen.getByTestId("image-editor-done"));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const result = onDone.mock.calls[0]?.[0];
    expect(result.blob).not.toBe(source);
    expect(result.blob.type).toBe("image/jpeg");
    expect(result.changed).toBe(true);
  });

  it("zoom slider with a drag is one undo step; Undo returns to the opening crop", async () => {
    render(<ImageEditor source={new Blob(["p"], { type: "image/jpeg" })} avatar onDone={() => undefined} onCancel={() => undefined} />);
    const slider = (await screen.findByTestId("image-editor-zoom")).querySelector('[role="slider"]') as HTMLElement;
    fireEvent.pointerDown(slider);
    for (const key of ["ArrowRight", "ArrowRight", "ArrowRight"]) fireEvent.keyDown(slider, { key, keyCode: 39, which: 39 });
    fireEvent.keyUp(slider, { key: "ArrowRight", keyCode: 39, which: 39 });
    const undo = screen.getByTestId("image-editor-undo") as HTMLButtonElement;
    expect(undo.disabled).toBe(false);
    fireEvent.click(undo);
    await waitFor(() => expect((screen.getByTestId("image-editor-undo") as HTMLButtonElement).disabled).toBe(true));
  });

  it("the wheel on the stage zooms in one undo step per burst and only prevents the scroll when it zooms", async () => {
    render(<ImageEditor source={new Blob(["p"], { type: "image/jpeg" })} avatar onDone={() => undefined} onCancel={() => undefined} />);
    const canvas = await screen.findByTestId("image-editor-canvas");
    const wheel = (deltaY: number) => {
      const event = new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(wheel(100)).toBe(false); // already fully zoomed out: the page may scroll
    expect(wheel(-100)).toBe(true);
    expect(wheel(-100)).toBe(true);
    expect(wheel(-100)).toBe(true);
    fireEvent.click(screen.getByTestId("image-editor-undo"));
    await waitFor(() => expect((screen.getByTestId("image-editor-undo") as HTMLButtonElement).disabled).toBe(true));
  });
});
