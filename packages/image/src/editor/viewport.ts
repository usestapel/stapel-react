/** Where a region of the frame sits on a stage: fitted, centred, uniformly scaled. */
import type { EditPoint, EditRect, PixelSize } from "./model.js";

/** A region of the frame fitted into a stage (all in CSS pixels). */
export interface EditorView {
  /** The region of the frame shown. */
  readonly region: EditRect;
  /** Screen pixels per frame pixel. */
  readonly scale: number;
  /** Left edge of the region on the stage. */
  readonly offsetX: number;
  /** Top edge of the region on the stage. */
  readonly offsetY: number;
  /** The region's drawn size. */
  readonly size: PixelSize;
}

/** `region` fitted into `stage` with `padding` on every side, centred. */
export function fitView(region: EditRect, stage: PixelSize, padding: number): EditorView {
  const availW = Math.max(1, stage.width - padding * 2);
  const availH = Math.max(1, stage.height - padding * 2);
  const scale = Math.min(availW / region.width, availH / region.height);
  const width = region.width * scale;
  const height = region.height * scale;
  return {
    region,
    scale,
    offsetX: (stage.width - width) / 2,
    offsetY: (stage.height - height) / 2,
    size: { width, height },
  };
}

/** A stage point as a frame point. */
export function viewToFrame(view: EditorView, p: EditPoint): EditPoint {
  return {
    x: view.region.x + (p.x - view.offsetX) / view.scale,
    y: view.region.y + (p.y - view.offsetY) / view.scale,
  };
}

/** A frame point as a stage point. */
export function frameToView(view: EditorView, p: EditPoint): EditPoint {
  return {
    x: view.offsetX + (p.x - view.region.x) * view.scale,
    y: view.offsetY + (p.y - view.region.y) * view.scale,
  };
}

/** `p` held inside `rect`. */
export function clampPoint(p: EditPoint, rect: EditRect): EditPoint {
  return {
    x: Math.min(rect.x + rect.width, Math.max(rect.x, p.x)),
    y: Math.min(rect.y + rect.height, Math.max(rect.y, p.y)),
  };
}
