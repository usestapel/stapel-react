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
  imageEditorReducer,
  initImageEditorState,
} from "../src/editor/index.js";
import { ImageEditor } from "../src/default/ImageEditor.js";

const SOURCE = { width: 800, height: 600 };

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
    const source = new Blob(["picture"], { type: "image/jpeg" });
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
});
