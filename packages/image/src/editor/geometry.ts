/**
 * The numbers every implementation of `stapel.image-edit` shares verbatim,
 * and the rules built from them. Pinned by the shared vectors
 * (`test/fixtures/image-edit/geometry.json`, copied from the Kotlin twin).
 */
import type {
  EditColor,
  EditPoint,
  EditRect,
  EditShape,
  EditTool,
  PixelSize,
  TextShape,
} from "./model.js";

/** The three stroke weights; the same control sets the text size. */
export const EDIT_THICKNESSES = ["thin", "medium", "bold"] as const;

/** A stroke weight. */
export type EditThickness = (typeof EDIT_THICKNESSES)[number];

/** Line width and font size per thickness at the reference long side. */
export const THICKNESS_BASE: Readonly<
  Record<EditThickness, { readonly line: number; readonly font: number }>
> = {
  thin: { line: 3, font: 16 },
  medium: { line: 6, font: 26 },
  bold: { line: 10, font: 38 },
};

/** The shared constants of the format (see {@link EDIT_GEOMETRY}). */
export interface EditGeometry {
  readonly baseSide: number;
  readonly scaleCap: number;
  readonly arrowSpreadRad: number;
  readonly arrowHeadPerWidth: number;
  readonly arrowHeadMin: number;
  readonly arrowHeadMaxRatio: number;
  readonly textLineHeightEm: number;
  readonly textBaselineEm: number;
  readonly textWeight: number;
  readonly outlineLumaThreshold: number;
  readonly minMark: number;
  readonly minCrop: number;
  readonly workingLongEdge: number;
  readonly cropGrab: number;
}

/** The shared constants of the format. */
export const EDIT_GEOMETRY: EditGeometry = {
  /** The long side at which the base sizes look as intended. */
  baseSide: 1000,
  /** The largest scale factor: past it marks on a panorama would turn into logs. */
  scaleCap: 6,
  /** Half the spread of an arrow head: 30 degrees. */
  arrowSpreadRad: Math.PI / 6,
  /** Arrow head length per line width. */
  arrowHeadPerWidth: 3.5,
  /** Shortest arrow head, in frame pixels. */
  arrowHeadMin: 10,
  /** Longest arrow head as a share of the shaft. */
  arrowHeadMaxRatio: 0.4,
  /** Line step of a text label, in font sizes. */
  textLineHeightEm: 1.25,
  /** Distance from the top of a line box to its baseline, in font sizes. */
  textBaselineEm: 1,
  /** Text weight (CSS scale). */
  textWeight: 700,
  /** Luma above which a mark gets the dark outline. */
  outlineLumaThreshold: 160,
  /** Smallest meaningful rectangle side and line / arrow length, in frame pixels. */
  minMark: 2,
  /** Smallest crop side, in frame pixels. */
  minCrop: 32,
  /** The long side the editor and the renderer work at. */
  workingLongEdge: 2048,
  /** The finger-sized grab distance of a crop corner, in CSS pixels. */
  cropGrab: 44,
};

/** A palette entry's name. */
export type EditPaletteName = "red" | "orange" | "green" | "blue" | "white" | "black";

/** One colour of the drawing palette. */
export interface EditPaletteEntry {
  readonly name: EditPaletteName;
  /** The colour as `0xRRGGBB`, the Kotlin twin's `EditColor.rgb`. */
  readonly rgb: number;
  /** The wire form, `#rrggbb`. */
  readonly color: EditColor;
}

/** The wire form of `0xRRGGBB`: `#rrggbb`, lower case. */
export function hexOf(rgb: number): EditColor {
  return `#${(rgb & 0xffffff).toString(16).padStart(6, "0")}`;
}

function entry(name: EditPaletteName, rgb: number): EditPaletteEntry {
  return { name, rgb, color: hexOf(rgb) };
}

/**
 * The drawing palette, in toolbar order: red first (it marks almost
 * everything). These are user content — they end up in the picture and in
 * the edit file, identical on every platform — not chrome, so they are fixed
 * values of the format rather than theme tokens.
 */
export const EDIT_PALETTE: readonly [
  EditPaletteEntry,
  EditPaletteEntry,
  EditPaletteEntry,
  EditPaletteEntry,
  EditPaletteEntry,
  EditPaletteEntry,
] = [
  entry("red", 0xe5484d),
  entry("orange", 0xf5a524),
  entry("green", 0x30a46c),
  entry("blue", 0x0091ff),
  entry("white", 0xffffff),
  entry("black", 0x1a1a1a),
];

/** The dark outline (the palette's black). */
export const OUTLINE_DARK: EditColor = EDIT_PALETTE[5].color;
/** The light outline (the palette's white). */
export const OUTLINE_LIGHT: EditColor = EDIT_PALETTE[4].color;

/** JavaScript's `Math.round` (halves go up); the Kotlin twin uses the same rule. */
export function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5);
}

/** Rounded to `decimals` places, halves up (the wire precision is 2). */
export function roundTo(value: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.floor(value * f + 0.5) / f;
}

/** How much thicker to draw on a frame: long side / 1000, clamped to 1..6. */
export function scaleFactor(frame: PixelSize): number {
  const long = Math.max(frame.width, frame.height);
  return Math.min(EDIT_GEOMETRY.scaleCap, Math.max(1, long / EDIT_GEOMETRY.baseSide));
}

/** Line width for `thickness` on `frame`, rounded, at least 1. */
export function lineWidthFor(thickness: EditThickness, frame: PixelSize): number {
  return Math.max(1, roundHalfUp(THICKNESS_BASE[thickness].line * scaleFactor(frame)));
}

/** Text size for `thickness` on `frame`, rounded, at least 8. */
export function fontSizeFor(thickness: EditThickness, frame: PixelSize): number {
  return Math.max(8, roundHalfUp(THICKNESS_BASE[thickness].font * scaleFactor(frame)));
}

/** Distance between two points. */
export function distance(a: EditPoint, b: EditPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** The rectangle spanned by two corners, sides positive. */
export function rectBetween(a: EditPoint, b: EditPoint): EditRect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** Whether `point` lies inside `rect` or on its edge. */
export function rectContains(rect: EditRect, point: EditPoint): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

/** The two legs of an arrow head. */
export interface ArrowHead {
  /** The end of the leg at -30 degrees. */
  readonly left: EditPoint;
  /** The end of the leg at +30 degrees. */
  readonly right: EditPoint;
  readonly length: number;
}

/**
 * The head of an arrow drawn `width` wide: two legs running back from the tip
 * at +/-30 degrees, `max(3.5 * width, 10)` long but at most 40 % of the shaft.
 * Null for a zero-length arrow.
 */
export function arrowHead(from: EditPoint, to: EditPoint, width: number): ArrowHead | null {
  const shaft = distance(from, to);
  if (shaft <= 0) return null;
  const lineWidth = Math.max(1, width);
  const length = Math.min(
    Math.max(lineWidth * EDIT_GEOMETRY.arrowHeadPerWidth, EDIT_GEOMETRY.arrowHeadMin),
    shaft * EDIT_GEOMETRY.arrowHeadMaxRatio
  );
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const spread = EDIT_GEOMETRY.arrowSpreadRad;
  return {
    left: {
      x: to.x - length * Math.cos(angle - spread),
      y: to.y - length * Math.sin(angle - spread),
    },
    right: {
      x: to.x - length * Math.cos(angle + spread),
      y: to.y - length * Math.sin(angle + spread),
    },
    length,
  };
}

/** `#rrggbb` channels, or null for anything that is not one. */
function channels(color: EditColor): readonly [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (m === null || m[1] === undefined) return null;
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
}

/**
 * The colour of `#rrggbb` or `#rgb` (case-insensitive) in canonical lower
 * case, or null for anything else (an alpha channel is not part of the format).
 */
export function parseEditColor(text: string): EditColor | null {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(text);
  if (m === null || m[1] === undefined) return null;
  const body = m[1].toLowerCase();
  return body.length === 3
    ? `#${[...body].map((c) => c + c).join("")}`
    : `#${body}`;
}

/**
 * The outline behind a mark: near-black behind light marks, white behind dark
 * ones (BT.601 luma `(299 r + 587 g + 114 b) / 1000` above 160 is light).
 */
export function outlineColorFor(color: EditColor): EditColor {
  const c = channels(color);
  if (c === null) return OUTLINE_LIGHT;
  const luma = (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000;
  return luma > EDIT_GEOMETRY.outlineLumaThreshold ? OUTLINE_DARK : OUTLINE_LIGHT;
}

/** The outline width of a text label: `max(2, size / 6)`. */
export function textOutlineWidth(size: number): number {
  return Math.max(2, size / 6);
}

/** The lines of a label: split at `\n` (a `\r\n` counts as one break). */
export function textLines(text: string): string[] {
  return text.replace(/\r\n/g, "\n").split("\n");
}

/** The baseline y of every line of a label, in frame pixels. */
export function textBaselines(shape: TextShape): number[] {
  return textLines(shape.text).map(
    (_, i) =>
      shape.at.y +
      shape.size * (EDIT_GEOMETRY.textBaselineEm + EDIT_GEOMETRY.textLineHeightEm * i)
  );
}

/** The height of a label's line boxes: `lines * 1.25 * size`. */
export function textBlockHeight(shape: TextShape): number {
  return textLines(shape.text).length * EDIT_GEOMETRY.textLineHeightEm * shape.size;
}

/** The CSS font of a label of `size` pixels (bold platform sans-serif). */
export function textFont(size: number): string {
  return `${String(EDIT_GEOMETRY.textWeight)} ${String(size)}px sans-serif`;
}

/**
 * Whether a shape is worth keeping: a rectangle at least 2 x 2, a line or
 * arrow at least 2 px long, a pencil of at least 2 points, a non-blank label.
 * An unknown shape is kept (not this version's to judge).
 */
export function isMeaningful(shape: EditShape): boolean {
  switch (shape.type) {
    case "text":
      return shape.text.trim().length > 0;
    case "rect":
      return shape.rect.width >= EDIT_GEOMETRY.minMark && shape.rect.height >= EDIT_GEOMETRY.minMark;
    case "pencil":
      return shape.points.length >= 2;
    case "line":
    case "arrow":
      return distance(shape.from, shape.to) >= EDIT_GEOMETRY.minMark;
    case "unknown":
      return true;
  }
}

/**
 * The shape a tool makes from a gesture's points (frame pixels): a rectangle
 * spans the first and last point, a line and an arrow join them, a pencil
 * keeps them all. Null when the result is not meaningful; text is made directly.
 */
export function shapeFor(
  tool: EditTool,
  color: EditColor,
  width: number,
  points: readonly EditPoint[]
): EditShape | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) return null;
  const w = Math.max(1, roundHalfUp(width));
  let shape: EditShape;
  switch (tool) {
    case "pencil":
      shape = { type: "pencil", color, width: w, points: [...points] };
      break;
    case "arrow":
      shape = { type: "arrow", color, width: w, from: first, to: last };
      break;
    case "line":
      shape = { type: "line", color, width: w, from: first, to: last };
      break;
    case "rect":
      shape = { type: "rect", color, width: w, rect: rectBetween(first, last) };
      break;
    case "text":
      return null;
  }
  return isMeaningful(shape) ? shape : null;
}

/**
 * The points a shape's extent is judged by: a rectangle's corners, a line's
 * ends, a pencil's points, a label's anchor. Unknown shapes have none.
 */
export function anchorPoints(shape: EditShape): readonly EditPoint[] {
  switch (shape.type) {
    case "pencil":
      return shape.points;
    case "line":
    case "arrow":
      return [shape.from, shape.to];
    case "rect": {
      const r = shape.rect;
      return [
        { x: r.x, y: r.y },
        { x: r.x + r.width, y: r.y },
        { x: r.x, y: r.y + r.height },
        { x: r.x + r.width, y: r.y + r.height },
      ];
    }
    case "text":
      return [shape.at];
    case "unknown":
      return [];
  }
}

/** Whether any shape has an anchor outside `crop`: those marks would be cut away. */
export function shapesOutside(shapes: readonly EditShape[], crop: EditRect): boolean {
  return shapes.some((s) => anchorPoints(s).some((p) => !rectContains(crop, p)));
}
