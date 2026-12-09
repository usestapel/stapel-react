/**
 * The versioned JSON form of an {@link ImageEdit} (`stapel.image-edit`,
 * version 1), shared by every client.
 *
 * Writing is canonical: keys in a fixed order, colours `#rrggbb` lower case,
 * numbers rounded to two decimals (written without a fraction when whole),
 * meaningless shapes left out, unknown shapes written back as read. Reading
 * is tolerant: unknown fields ignored, unknown shape types kept, a malformed
 * or meaningless known shape dropped, the crop clamped into the frame, a
 * higher version read by the same rules. Only a missing or foreign `format`,
 * a missing or non-positive `version` or a broken `source` refuses it.
 */
import { clampCrop } from "./crop.js";
import { isMeaningful, parseEditColor, roundTo } from "./geometry.js";
import { frameOf, isFullFrame } from "./model.js";
import type {
  EditPoint,
  EditRect,
  EditShape,
  ImageEdit,
  PixelSize,
  QuarterTurns,
} from "./model.js";

/** The `format` value. */
export const IMAGE_EDIT_FORMAT = "stapel.image-edit";
/** The version this implementation writes. */
export const IMAGE_EDIT_VERSION = 1;

/** The edit cannot be read: not the format, a refused version, or a broken required field. */
export class ImageEditFormatError extends Error {
  override readonly name = "ImageEditFormatError";
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function wireNumber(v: number): number {
  return roundTo(v);
}

function pointJson(p: EditPoint): JsonObject {
  return { x: wireNumber(p.x), y: wireNumber(p.y) };
}

function rectJson(r: EditRect): JsonObject {
  return {
    x: wireNumber(r.x),
    y: wireNumber(r.y),
    width: wireNumber(r.width),
    height: wireNumber(r.height),
  };
}

function shapeJson(shape: EditShape): JsonObject {
  switch (shape.type) {
    case "unknown":
      return shape.json as JsonObject;
    case "text":
      return {
        type: "text",
        color: shape.color,
        size: wireNumber(shape.size),
        points: [pointJson(shape.at)],
        text: shape.text,
      };
    case "rect":
      return {
        type: "rect",
        color: shape.color,
        width: wireNumber(shape.width),
        rect: rectJson(shape.rect),
      };
    case "pencil":
      return {
        type: "pencil",
        color: shape.color,
        width: wireNumber(shape.width),
        points: shape.points.map(pointJson),
      };
    case "line":
    case "arrow":
      return {
        type: shape.type,
        color: shape.color,
        width: wireNumber(shape.width),
        points: [pointJson(shape.from), pointJson(shape.to)],
      };
  }
}

/** `edit` as a canonical JSON object. */
export function imageEditToJson(edit: ImageEdit): Record<string, unknown> {
  const out: JsonObject = {
    format: IMAGE_EDIT_FORMAT,
    version: IMAGE_EDIT_VERSION,
    source: { width: edit.source.width, height: edit.source.height },
    quarterTurns: edit.quarterTurns,
    mirrored: edit.mirrored,
  };
  if (edit.crop !== null && !isFullFrame(edit.crop, frameOf(edit))) {
    out["crop"] = rectJson(edit.crop);
  }
  out["shapes"] = edit.shapes.filter(isMeaningful).map(shapeJson);
  return out;
}

/** `edit` as canonical JSON text. */
export function encodeImageEdit(edit: ImageEdit): string {
  return JSON.stringify(imageEditToJson(edit));
}

function point(v: unknown): EditPoint | null {
  if (!isObject(v)) return null;
  const x = num(v["x"]);
  const y = num(v["y"]);
  return x === null || y === null ? null : { x, y };
}

function rect(v: unknown): EditRect | null {
  if (!isObject(v)) return null;
  const x = num(v["x"]);
  const y = num(v["y"]);
  const width = num(v["width"]);
  const height = num(v["height"]);
  if (x === null || y === null || width === null || height === null) return null;
  if (width < 0 || height < 0) return null;
  return { x, y, width, height };
}

function positive(v: number | null): number | null {
  return v !== null && v > 0 ? v : null;
}

const KNOWN_TYPES = new Set(["pencil", "arrow", "line", "rect", "text"]);

function shape(obj: Record<string, unknown>): EditShape | null {
  const type = obj["type"];
  if (typeof type !== "string") return null;
  if (!KNOWN_TYPES.has(type)) return { type: "unknown", wireType: type, json: obj };
  const colorText = obj["color"];
  const color = typeof colorText === "string" ? parseEditColor(colorText) : null;
  if (color === null) return null;
  const rawPoints = obj["points"];
  const points: EditPoint[] = [];
  if (Array.isArray(rawPoints)) {
    for (const raw of rawPoints) {
      const p = point(raw);
      if (p === null) return null;
      points.push(p);
    }
  }
  const width = num(obj["width"]);
  const first = points[0];
  const last = points[points.length - 1];
  let result: EditShape;
  switch (type) {
    case "pencil": {
      const w = positive(width);
      if (w === null) return null;
      result = { type: "pencil", color, width: w, points };
      break;
    }
    case "line":
    case "arrow": {
      const w = positive(width);
      if (w === null || points.length < 2 || first === undefined || last === undefined) return null;
      result = { type, color, width: w, from: first, to: last };
      break;
    }
    case "rect": {
      const w = positive(width);
      const r = rect(obj["rect"]);
      if (w === null || r === null) return null;
      result = { type: "rect", color, width: w, rect: r };
      break;
    }
    default: {
      // `size` is the format's; a legacy text shape carried its font size in `width`.
      const size = positive(num(obj["size"]) ?? width);
      const text = obj["text"];
      if (size === null || typeof text !== "string" || first === undefined) return null;
      result = { type: "text", color, size, at: first, text };
    }
  }
  return isMeaningful(result) ? result : null;
}

/** The edit in a parsed JSON value; throws {@link ImageEditFormatError} when it cannot be read. */
export function imageEditFromJson(value: unknown): ImageEdit {
  if (!isObject(value)) throw new ImageEditFormatError("not a JSON object");
  const format = value["format"];
  if (format !== IMAGE_EDIT_FORMAT) {
    throw new ImageEditFormatError(`format is '${String(format)}', expected '${IMAGE_EDIT_FORMAT}'`);
  }
  const version = num(value["version"]);
  if (version === null || !Number.isInteger(version) || version < 1) {
    throw new ImageEditFormatError("version is missing or not a positive integer");
  }
  const rawSource = value["source"];
  let source: PixelSize | null = null;
  if (isObject(rawSource)) {
    const w = num(rawSource["width"]);
    const h = num(rawSource["height"]);
    if (w !== null && h !== null) {
      const wi = Math.trunc(w);
      const hi = Math.trunc(h);
      if (wi > 0 && hi > 0) source = { width: wi, height: hi };
    }
  }
  if (source === null) throw new ImageEditFormatError("source must hold a positive width and height");
  const rawTurns = num(value["quarterTurns"]);
  const quarterTurns = (rawTurns === null ? 0 : ((Math.trunc(rawTurns) % 4) + 4) % 4) as QuarterTurns;
  const mirrored = value["mirrored"] === true;
  const base: ImageEdit = { source, shapes: [], crop: null, quarterTurns, mirrored };
  const frame = frameOf(base);
  const rawCrop = rect(value["crop"]);
  const clamped = rawCrop === null ? null : clampCrop(rawCrop, frame);
  const crop = clamped === null || isFullFrame(clamped, frame) ? null : clamped;
  const rawShapes = value["shapes"];
  const shapes: EditShape[] = [];
  if (Array.isArray(rawShapes)) {
    for (const raw of rawShapes) {
      if (!isObject(raw)) continue;
      const s = shape(raw);
      if (s !== null) shapes.push(s);
    }
  }
  return { ...base, shapes, crop };
}

/** The edit in `text`; throws {@link ImageEditFormatError} when it cannot be read. */
export function decodeImageEdit(text: string): ImageEdit {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new ImageEditFormatError(`not JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  return imageEditFromJson(parsed);
}

/** The edit in `text`, or null when it cannot be read. */
export function decodeImageEditOrNull(text: string): ImageEdit | null {
  try {
    return decodeImageEdit(text);
  } catch (e) {
    if (e instanceof ImageEditFormatError) return null;
    throw e;
  }
}
