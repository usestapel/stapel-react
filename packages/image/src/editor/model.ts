/**
 * The image edit model: one value describing everything done to a picture
 * (marks, crop, quarter turns, a mirror), never the pixels. It is the web
 * half of the cross-platform `stapel.image-edit` format; the Kotlin twin lives
 * in stapel-kmp's `stapel-image` (`stapel.image.edit`) and both run the same
 * vectors.
 *
 * Coordinate space (the "frame"): `source` is the picture's size as displayed
 * (stored pixels turned upright by EXIF, full resolution). The frame is that
 * upright picture turned `quarterTurns` x 90 degrees clockwise and then, when
 * `mirrored`, flipped left to right. Every coordinate in `crop` and `shapes`
 * is a frame pixel: origin top-left, x right, y down, fractions allowed.
 */

/** A size in whole pixels. */
export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

/** A point in frame pixels. */
export interface EditPoint {
  readonly x: number;
  readonly y: number;
}

/** A rectangle in frame pixels, sides never negative. */
export interface EditRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** An opaque colour of a mark, `#rrggbb` lower case. */
export type EditColor = string;

/** The drawing tools, in toolbar order; each value is the shape `type` on the wire. */
export const EDIT_TOOLS = ["pencil", "arrow", "line", "rect", "text"] as const;

/** A drawing tool. */
export type EditTool = (typeof EDIT_TOOLS)[number];

/** A freehand stroke, drawn as a smoothed curve through its points. */
export interface PencilShape {
  readonly type: "pencil";
  readonly color: EditColor;
  /** Stroke width in frame pixels. */
  readonly width: number;
  readonly points: readonly EditPoint[];
}

/** A straight line. */
export interface LineShape {
  readonly type: "line";
  readonly color: EditColor;
  readonly width: number;
  readonly from: EditPoint;
  readonly to: EditPoint;
}

/** A line with a two-legged head at `to`. */
export interface ArrowShape {
  readonly type: "arrow";
  readonly color: EditColor;
  readonly width: number;
  readonly from: EditPoint;
  readonly to: EditPoint;
}

/** A rectangle outline, the stroke centred on the edge. */
export interface RectShape {
  readonly type: "rect";
  readonly color: EditColor;
  readonly width: number;
  readonly rect: EditRect;
}

/**
 * A text label, horizontal whatever the turns. `at` is the top-left of the
 * first line box; line `i` sits on the baseline `at.y + size * (1 + 1.25 i)`.
 */
export interface TextShape {
  readonly type: "text";
  readonly color: EditColor;
  /** Font size in frame pixels. */
  readonly size: number;
  readonly at: EditPoint;
  readonly text: string;
}

/**
 * A shape of a type this version does not know, kept verbatim so that
 * re-saving an edit made by a newer editor does not lose it. Never drawn.
 */
export interface UnknownShape {
  readonly type: "unknown";
  /** The `type` it carried on the wire. */
  readonly wireType: string;
  /** The whole shape object as read. */
  readonly json: Readonly<Record<string, unknown>>;
}

/** One mark of an edit, in frame pixels. */
export type EditShape = PencilShape | LineShape | ArrowShape | RectShape | TextShape | UnknownShape;

/** Clockwise quarter turns. */
export type QuarterTurns = 0 | 1 | 2 | 3;

/** Everything done to a picture, as one immutable value. */
export interface ImageEdit {
  /** The upright size of the picture at full resolution. */
  readonly source: PixelSize;
  /** The marks, drawn in order. */
  readonly shapes: readonly EditShape[];
  /** The kept part of the frame; null = all of it. */
  readonly crop: EditRect | null;
  /** Clockwise quarter turns, applied before the mirror. */
  readonly quarterTurns: QuarterTurns;
  /** Flipped left to right after the turns. A vertical flip is a mirror plus two turns. */
  readonly mirrored: boolean;
}

/** A fresh edit of a picture of `source`: nothing done. */
export function emptyEdit(source: PixelSize): ImageEdit {
  return { source, shapes: [], crop: null, quarterTurns: 0, mirrored: false };
}

/** The frame's size: `source` with the sides exchanged after an odd number of turns. */
export function frameOf(edit: ImageEdit): PixelSize {
  return edit.quarterTurns % 2 === 1
    ? { width: edit.source.height, height: edit.source.width }
    : edit.source;
}

/** The whole frame as a rectangle. */
export function fullCrop(frame: PixelSize): EditRect {
  return { x: 0, y: 0, width: frame.width, height: frame.height };
}

/** Whether `crop` keeps all of `frame` (within half a pixel). */
export function isFullFrame(crop: EditRect, frame: PixelSize): boolean {
  return (
    crop.x <= 0.5 &&
    crop.y <= 0.5 &&
    crop.width >= frame.width - 0.5 &&
    crop.height >= frame.height - 0.5
  );
}

/** The part of the frame that is output: the crop, or the whole frame. */
export function regionOf(edit: ImageEdit): EditRect {
  return edit.crop ?? fullCrop(frameOf(edit));
}

/**
 * Whether the edit changes nothing: no shape (an unknown one counts as a
 * change), no crop that cuts anything, no turn, no mirror. An empty edit
 * sends the original bytes untouched.
 */
export function isEmptyEdit(edit: ImageEdit): boolean {
  return (
    edit.shapes.length === 0 &&
    (edit.crop === null || isFullFrame(edit.crop, frameOf(edit))) &&
    edit.quarterTurns === 0 &&
    !edit.mirrored
  );
}

/** Structural equality of two edits (what the history uses to skip no-op steps). */
export function sameEdit(a: ImageEdit, b: ImageEdit): boolean {
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}
