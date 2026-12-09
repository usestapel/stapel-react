/**
 * Turns, mirrors, the source -> frame map and the drawing plan of
 * `stapel.image-edit`. The plan is a list of drawing instructions in output
 * pixels; the editor's preview and the exporter execute the same list, so the
 * preview is the export.
 */
import {
  arrowHead,
  isMeaningful,
  outlineColorFor,
  rectBetween,
  textBaselines,
  textLines,
  textOutlineWidth,
} from "./geometry.js";
import { frameOf, regionOf } from "./model.js";
import type { EditColor, EditPoint, EditRect, EditShape, ImageEdit, PixelSize, QuarterTurns } from "./model.js";

/**
 * A 2D affine map `(x, y) -> (a x + c y + tx, b x + d y + ty)`; the same
 * argument order as `CanvasRenderingContext2D.setTransform`.
 */
export interface Matrix {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
}

/** The identity map. */
export const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

/** `m` followed by `next`: `next(m(p))`. */
export function thenMatrix(m: Matrix, next: Matrix): Matrix {
  return {
    a: next.a * m.a + next.c * m.b,
    b: next.b * m.a + next.d * m.b,
    c: next.a * m.c + next.c * m.d,
    d: next.b * m.c + next.d * m.d,
    tx: next.a * m.tx + next.c * m.ty + next.tx,
    ty: next.b * m.tx + next.d * m.ty + next.ty,
  };
}

/** A scale by (`sx`, `sy`). */
export function scaleMatrix(sx: number, sy: number): Matrix {
  return { a: sx, b: 0, c: 0, d: sy, tx: 0, ty: 0 };
}

/** A translation by (`dx`, `dy`). */
export function translateMatrix(dx: number, dy: number): Matrix {
  return { a: 1, b: 0, c: 0, d: 1, tx: dx, ty: dy };
}

/** A quarter turn clockwise of a picture `height` pixels high: `(x, y) -> (height - y, x)`. */
export function quarterTurnMatrix(height: number): Matrix {
  return { a: 0, b: 1, c: -1, d: 0, tx: height, ty: 0 };
}

/** A left-to-right mirror of a picture `width` pixels wide: `(x, y) -> (width - x, y)`. */
export function mirrorMatrix(width: number): Matrix {
  return { a: -1, b: 0, c: 0, d: 1, tx: width, ty: 0 };
}

/** Where `m` takes `p`. */
export function applyMatrix(m: Matrix, p: EditPoint): EditPoint {
  return { x: m.a * p.x + m.c * p.y + m.tx, y: m.b * p.x + m.d * p.y + m.ty };
}

/** The inverse map (an axis-aligned or rotated affine map is always invertible here). */
export function invertMatrix(m: Matrix): Matrix {
  const det = m.a * m.d - m.b * m.c;
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    tx: (m.c * m.ty - m.d * m.tx) / det,
    ty: (m.b * m.tx - m.a * m.ty) / det,
  };
}

/** The map from upright source pixels (full resolution) onto the frame: the turns, then the mirror. */
export function sourceToFrame(edit: ImageEdit): Matrix {
  let m = IDENTITY;
  let size: PixelSize = edit.source;
  for (let i = 0; i < edit.quarterTurns; i++) {
    m = thenMatrix(m, quarterTurnMatrix(size.height));
    size = { width: size.height, height: size.width };
  }
  if (edit.mirrored) m = thenMatrix(m, mirrorMatrix(size.width));
  return m;
}

function mapRect(r: EditRect, m: Matrix): EditRect {
  return rectBetween(
    applyMatrix(m, { x: r.x, y: r.y }),
    applyMatrix(m, { x: r.x + r.width, y: r.y + r.height })
  );
}

/**
 * The shape with every coordinate moved by `m` (an axis-aligned map). Widths
 * and text stay: a label stays horizontal and readable, only its anchor moves.
 */
export function mapShape(shape: EditShape, m: Matrix): EditShape {
  switch (shape.type) {
    case "pencil":
      return { ...shape, points: shape.points.map((p) => applyMatrix(m, p)) };
    case "line":
    case "arrow":
      return { ...shape, from: applyMatrix(m, shape.from), to: applyMatrix(m, shape.to) };
    case "rect":
      return { ...shape, rect: mapRect(shape.rect, m) };
    case "text":
      return { ...shape, at: applyMatrix(m, shape.at) };
    case "unknown":
      return shape;
  }
}

/**
 * The edit after turning the picture a quarter clockwise: shapes and crop
 * follow the frame. On a mirrored edit the stored turn count goes the other
 * way (a turn over a mirror equals the mirror over the opposite turn).
 */
export function rotatedClockwise(edit: ImageEdit): ImageEdit {
  const m = quarterTurnMatrix(frameOf(edit).height);
  return {
    ...edit,
    shapes: edit.shapes.map((s) => mapShape(s, m)),
    crop: edit.crop === null ? null : mapRect(edit.crop, m),
    quarterTurns: ((edit.quarterTurns + (edit.mirrored ? 3 : 1)) % 4) as QuarterTurns,
  };
}

/** The edit after turning the picture a quarter counter-clockwise. */
export function rotatedCounterClockwise(edit: ImageEdit): ImageEdit {
  return rotatedClockwise(rotatedClockwise(rotatedClockwise(edit)));
}

/** The edit after flipping the picture left to right. Labels are not mirrored. */
export function mirroredHorizontally(edit: ImageEdit): ImageEdit {
  const m = mirrorMatrix(frameOf(edit).width);
  return {
    ...edit,
    shapes: edit.shapes.map((s) => mapShape(s, m)),
    crop: edit.crop === null ? null : mapRect(edit.crop, m),
    mirrored: !edit.mirrored,
  };
}

/** The edit after flipping the picture top to bottom: a mirror and half a turn. */
export function mirroredVertically(edit: ImageEdit): ImageEdit {
  return rotatedClockwise(rotatedClockwise(mirroredHorizontally(edit)));
}

/** One step of a stroke's outline. */
export type PathSegment =
  | { readonly op: "moveTo"; readonly x: number; readonly y: number }
  | { readonly op: "lineTo"; readonly x: number; readonly y: number }
  | {
      readonly op: "quadTo";
      readonly cx: number;
      readonly cy: number;
      readonly x: number;
      readonly y: number;
    }
  | { readonly op: "close" };

/** One drawing instruction, in output pixels. */
export type DrawOp =
  | {
      /** Stroke `path` `width` wide, round caps and joins, anti-aliased. */
      readonly kind: "stroke";
      readonly path: readonly PathSegment[];
      readonly color: EditColor;
      readonly width: number;
    }
  | {
      /** One line of a label: outline first, fill over it; `x` is the left edge. */
      readonly kind: "text";
      readonly text: string;
      readonly x: number;
      readonly baseline: number;
      readonly size: number;
      readonly color: EditColor;
      readonly outline: EditColor;
      readonly outlineWidth: number;
    };

/**
 * A pencil stroke as a smooth curve: quadratic segments through the
 * midpoints of the points, each point a control, then a straight segment to
 * the last point.
 */
export function pencilPath(points: readonly EditPoint[]): PathSegment[] {
  const first = points[0];
  if (first === undefined) return [];
  const out: PathSegment[] = [{ op: "moveTo", x: first.x, y: first.y }];
  if (points.length === 1) return out;
  for (let i = 1; i < points.length - 1; i++) {
    const c = points[i] as EditPoint;
    const n = points[i + 1] as EditPoint;
    out.push({ op: "quadTo", cx: c.x, cy: c.y, x: (c.x + n.x) / 2, y: (c.y + n.y) / 2 });
  }
  const last = points[points.length - 1] as EditPoint;
  out.push({ op: "lineTo", x: last.x, y: last.y });
  return out;
}

/**
 * The drawing instructions of `shapes`, mapped by
 * `p -> ((p.x - originX) * sx, (p.y - originY) * sy)`; widths and text sizes
 * scale by the mean of `sx` and `sy`. Meaningless and unknown shapes draw nothing.
 */
export function drawOps(
  shapes: readonly EditShape[],
  originX: number,
  originY: number,
  sx: number,
  sy: number
): DrawOp[] {
  const s = (sx + sy) / 2;
  const px = (x: number): number => (x - originX) * sx;
  const py = (y: number): number => (y - originY) * sy;
  const ops: DrawOp[] = [];
  for (const shape of shapes) {
    if (!isMeaningful(shape)) continue;
    switch (shape.type) {
      case "pencil":
        ops.push({
          kind: "stroke",
          path: pencilPath(shape.points.map((p) => ({ x: px(p.x), y: py(p.y) }))),
          color: shape.color,
          width: shape.width * s,
        });
        break;
      case "line":
        ops.push({
          kind: "stroke",
          path: [
            { op: "moveTo", x: px(shape.from.x), y: py(shape.from.y) },
            { op: "lineTo", x: px(shape.to.x), y: py(shape.to.y) },
          ],
          color: shape.color,
          width: shape.width * s,
        });
        break;
      case "arrow": {
        const path: PathSegment[] = [
          { op: "moveTo", x: px(shape.from.x), y: py(shape.from.y) },
          { op: "lineTo", x: px(shape.to.x), y: py(shape.to.y) },
        ];
        const head = arrowHead(shape.from, shape.to, shape.width);
        if (head !== null) {
          path.push(
            { op: "moveTo", x: px(head.left.x), y: py(head.left.y) },
            { op: "lineTo", x: px(shape.to.x), y: py(shape.to.y) },
            { op: "lineTo", x: px(head.right.x), y: py(head.right.y) }
          );
        }
        ops.push({ kind: "stroke", path, color: shape.color, width: shape.width * s });
        break;
      }
      case "rect": {
        const r = shape.rect;
        ops.push({
          kind: "stroke",
          path: [
            { op: "moveTo", x: px(r.x), y: py(r.y) },
            { op: "lineTo", x: px(r.x + r.width), y: py(r.y) },
            { op: "lineTo", x: px(r.x + r.width), y: py(r.y + r.height) },
            { op: "lineTo", x: px(r.x), y: py(r.y + r.height) },
            { op: "close" },
          ],
          color: shape.color,
          width: shape.width * s,
        });
        break;
      }
      case "text": {
        const outline = outlineColorFor(shape.color);
        const baselines = textBaselines(shape);
        textLines(shape.text).forEach((line, i) => {
          if (line.trim().length === 0) return;
          ops.push({
            kind: "text",
            text: line,
            x: px(shape.at.x),
            baseline: py(baselines[i] as number),
            size: shape.size * s,
            color: shape.color,
            outline,
            outlineWidth: textOutlineWidth(shape.size) * s,
          });
        });
        break;
      }
      case "unknown":
        break;
    }
  }
  return ops;
}

/** What a renderer draws: the output size, where the source lands on it, and the marks. */
export interface RenderPlan {
  readonly output: PixelSize;
  /** Upright full-resolution source pixels -> output pixels (turns, mirror, crop, scale). */
  readonly sourceToOutput: Matrix;
  /** The marks in output pixels, drawn after the picture in order. */
  readonly ops: readonly DrawOp[];
}

/** The plan that draws `region` of the frame (the crop by default) at exactly `output` pixels. */
export function renderPlan(edit: ImageEdit, output: PixelSize, region: EditRect = regionOf(edit)): RenderPlan {
  const sx = output.width / region.width;
  const sy = output.height / region.height;
  const m = thenMatrix(
    thenMatrix(sourceToFrame(edit), translateMatrix(-region.x, -region.y)),
    scaleMatrix(sx, sy)
  );
  return { output, sourceToOutput: m, ops: drawOps(edit.shapes, region.x, region.y, sx, sy) };
}
