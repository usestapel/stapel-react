/** The crop rules of `stapel.image-edit`, shared with the Kotlin twin. */
import { distance, EDIT_GEOMETRY, rectBetween, rectContains } from "./geometry.js";
import { fullCrop } from "./model.js";
import type { EditPoint, EditRect, PixelSize } from "./model.js";

/** What a press on the crop frame grabs. */
export type CropHandle = "topLeft" | "topRight" | "bottomLeft" | "bottomRight" | "inside";

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * `rect` forced inside `frame` and up to the minimum crop side (or the
 * frame's side when smaller): size first, then origin, then size again.
 */
export function clampCrop(rect: EditRect, frame: PixelSize): EditRect {
  const fw = frame.width;
  const fh = frame.height;
  const minW = Math.min(EDIT_GEOMETRY.minCrop, fw);
  const minH = Math.min(EDIT_GEOMETRY.minCrop, fh);
  let w = clamp(rect.width, minW, fw);
  let h = clamp(rect.height, minH, fh);
  const x = clamp(rect.x, 0, fw - w);
  const y = clamp(rect.y, 0, fh - h);
  w = Math.min(w, fw - x);
  h = Math.min(h, fh - y);
  return { x, y, width: w, height: h };
}

/**
 * The handle a press at `point` grabs on `rect`, or null when it misses. The
 * nearest corner within `radius` (frame pixels) wins over the inside.
 */
export function cropHandleAt(point: EditPoint, rect: EditRect, radius: number): CropHandle | null {
  const corners: readonly (readonly [CropHandle, EditPoint])[] = [
    ["topLeft", { x: rect.x, y: rect.y }],
    ["topRight", { x: rect.x + rect.width, y: rect.y }],
    ["bottomLeft", { x: rect.x, y: rect.y + rect.height }],
    ["bottomRight", { x: rect.x + rect.width, y: rect.y + rect.height }],
  ];
  let best: CropHandle | null = null;
  let bestDistance = radius;
  for (const [handle, corner] of corners) {
    const d = distance(point, corner);
    if (d <= bestDistance) {
      best = handle;
      bestDistance = d;
    }
  }
  if (best !== null) return best;
  return rectContains(rect, point) ? "inside" : null;
}

/**
 * The grab radius in frame pixels for a target of `grab` px on a screen of
 * `density` px per unit, when one frame pixel is drawn `pixelsPerFramePixel` wide.
 */
export function grabRadius(
  density: number,
  pixelsPerFramePixel: number,
  grab: number = EDIT_GEOMETRY.cropGrab
): number {
  return pixelsPerFramePixel <= 0 ? 0 : (grab * density) / pixelsPerFramePixel;
}

/**
 * `rect` with corner `handle` dragged to `point`: the opposite corner stays,
 * dragging past it flips the rectangle, the result is clamped.
 */
export function resizeCrop(
  rect: EditRect,
  handle: CropHandle,
  point: EditPoint,
  frame: PixelSize
): EditRect {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  let anchor: EditPoint;
  switch (handle) {
    case "topLeft":
      anchor = { x: right, y: bottom };
      break;
    case "topRight":
      anchor = { x: rect.x, y: bottom };
      break;
    case "bottomLeft":
      anchor = { x: right, y: rect.y };
      break;
    case "bottomRight":
      anchor = { x: rect.x, y: rect.y };
      break;
    case "inside":
      return rect;
  }
  return clampCrop(rectBetween(anchor, point), frame);
}

/**
 * `rect` with corner `handle` dragged to `point` keeping width / height =
 * `aspect`: the opposite corner stays, the size follows the axis the pointer
 * went further along, it stops at the frame's edges and the minimum size.
 */
export function resizeCropLocked(
  rect: EditRect,
  handle: CropHandle,
  point: EditPoint,
  frame: PixelSize,
  aspect: number
): EditRect {
  if (aspect <= 0 || handle === "inside") return resizeCrop(rect, handle, point, frame);
  const left = handle === "topLeft" || handle === "bottomLeft";
  const top = handle === "topLeft" || handle === "topRight";
  const ax = left ? rect.x + rect.width : rect.x;
  const sx = left ? -1 : 1;
  const ay = top ? rect.y + rect.height : rect.y;
  const sy = top ? -1 : 1;
  const roomW = sx > 0 ? frame.width - ax : ax;
  const roomH = sy > 0 ? frame.height - ay : ay;
  const most = Math.min(roomW, roomH * aspect);
  let w = Math.max((point.x - ax) * sx, (point.y - ay) * sy * aspect);
  w = Math.min(w, most);
  w = Math.max(
    w,
    Math.min(Math.max(EDIT_GEOMETRY.minCrop, EDIT_GEOMETRY.minCrop * aspect), most)
  );
  const h = w / aspect;
  return { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, width: w, height: h };
}

/** `rect` moved by (`dx`, `dy`); it stops at the frame's edges instead of shrinking. */
export function moveCrop(rect: EditRect, dx: number, dy: number, frame: PixelSize): EditRect {
  const w = Math.min(rect.width, frame.width);
  const h = Math.min(rect.height, frame.height);
  return {
    x: clamp(rect.x + dx, 0, Math.max(0, frame.width - w)),
    y: clamp(rect.y + dy, 0, Math.max(0, frame.height - h)),
    width: w,
    height: h,
  };
}

/** The largest crop of width / height = `aspect` centred in `frame`. */
export function centeredAspectCrop(frame: PixelSize, aspect: number): EditRect {
  if (aspect <= 0) return fullCrop(frame);
  let w = frame.width;
  let h = w / aspect;
  if (h > frame.height) {
    h = frame.height;
    w = h * aspect;
  }
  return { x: (frame.width - w) / 2, y: (frame.height - h) / 2, width: w, height: h };
}

/** How far a fixed-aspect crop zooms in: 6 means a sixth of the largest centred crop's side. */
export const MAX_CROP_ZOOM = 6;

/**
 * Zoom of `crop` for a locked `aspect`: 1 is the largest centred crop of that
 * aspect in `frame`, 2 is half its width (and height), and so on.
 */
export function cropZoom(crop: EditRect, frame: PixelSize, aspect: number): number {
  const base = centeredAspectCrop(frame, aspect).width;
  return crop.width > 0 ? base / crop.width : 1;
}

/**
 * `crop` at `zoom`, keeping its centre, held inside `frame` (zoom is bounded
 * to 1 .. {@link MAX_CROP_ZOOM}). The aspect is exact: height = width / aspect.
 */
export function cropAtZoom(crop: EditRect, frame: PixelSize, aspect: number, zoom: number): EditRect {
  const base = centeredAspectCrop(frame, aspect);
  const width = base.width / Math.min(MAX_CROP_ZOOM, Math.max(1, zoom));
  const height = width / aspect;
  const cx = crop.x + crop.width / 2;
  const cy = crop.y + crop.height / 2;
  const x = clamp(cx - width / 2, 0, frame.width - width);
  const y = clamp(cy - height / 2, 0, frame.height - height);
  return { x, y, width, height };
}
