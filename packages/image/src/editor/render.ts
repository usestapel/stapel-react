/**
 * Decoding, drawing and exporting an edit in the browser.
 *
 * Decoding honours the file's EXIF orientation the way the browser displays
 * it (`createImageBitmap(…, { imageOrientation: "from-image" })`, the `<img>`
 * fallback likewise), so the decoded pixels are the upright picture the edit's
 * `source` describes. The editor and the exporter work on a copy bounded to the
 * working resolution (long side 2048) and draw it through the same
 * {@link RenderPlan}, so the preview is the export.
 */
import { decodeError, isJpeg } from "./decodeError.js";
import { EDIT_GEOMETRY, textFont } from "./geometry.js";
import { isEmptyEdit, regionOf } from "./model.js";
import type { ImageEdit, PixelSize } from "./model.js";
import { renderPlan, scaleMatrix, thenMatrix, IDENTITY } from "./transform.js";
import type { DrawOp, Matrix, RenderPlan } from "./transform.js";

/** How an edited picture is sized and encoded for upload. */
export interface DownscalePolicy {
  /** The box's long side. */
  readonly maxLongEdge: number;
  /** The box's short side. */
  readonly maxShortEdge: number;
  /** JPEG quality of a re-encoded picture, (0, 1]. */
  readonly jpegQuality: number;
  /** The size a JPEG steps its quality down to stay under (down to 0.5). */
  readonly keepUnderBytes: number;
}

/** 1920 x 1080, JPEG 0.80, under 1 MiB: the numbers the mobile twin uses. */
export const FULL_HD_POLICY: DownscalePolicy = {
  maxLongEdge: 1920,
  maxShortEdge: 1080,
  jpegQuality: 0.8,
  keepUnderBytes: 1_048_576,
};

/** The lowest JPEG quality the exporter steps down to. */
export const MIN_JPEG_QUALITY = 0.5;

/** `size` fitted into the policy's box, keeping the aspect, never upscaled. */
export function fitToPolicy(size: PixelSize, policy: DownscalePolicy): PixelSize {
  const long = Math.max(size.width, size.height);
  const short = Math.min(size.width, size.height);
  const scale = Math.min(1, Math.min(policy.maxLongEdge / long, policy.maxShortEdge / short));
  if (scale >= 1) return size;
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}

/**
 * The output size of an edit: the crop measured at the working resolution
 * (the source's long side brought down to `workingLongEdge`, never up), then
 * fitted by `policy` when given.
 */
export function outputSize(
  edit: ImageEdit,
  policy: DownscalePolicy | null,
  workingLongEdge: number = EDIT_GEOMETRY.workingLongEdge
): PixelSize {
  const work = Math.min(1, workingLongEdge / Math.max(edit.source.width, edit.source.height));
  const r = regionOf(edit);
  const atWork = {
    width: Math.max(1, Math.floor(r.width * work + 0.5)),
    height: Math.max(1, Math.floor(r.height * work + 0.5)),
  };
  return policy === null ? atWork : fitToPolicy(atWork, policy);
}

/** The export plan: {@link outputSize} under `policy`, the crop drawn into it. */
export function exportPlan(
  edit: ImageEdit,
  policy: DownscalePolicy | null = FULL_HD_POLICY,
  workingLongEdge: number = EDIT_GEOMETRY.workingLongEdge
): RenderPlan {
  return renderPlan(edit, outputSize(edit, policy, workingLongEdge));
}

/** A 2D context of either canvas kind. */
export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** A decoded, upright picture ready to draw. */
export interface DecodedPicture {
  readonly image: CanvasImageSource;
  /** Width of `image` in pixels. */
  readonly width: number;
  /** Height of `image` in pixels. */
  readonly height: number;
  /** Releases the decoded pixels. */
  close(): void;
}

function hasOffscreen(): boolean {
  return typeof OffscreenCanvas === "function";
}

function makeCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (hasOffscreen()) return new OffscreenCanvas(width, height);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

function context(canvas: HTMLCanvasElement | OffscreenCanvas): Canvas2D {
  const ctx = canvas.getContext("2d") as Canvas2D | null;
  if (ctx === null) throw new Error("image editor: no 2D canvas context");
  return ctx;
}

async function decodeWithElement(blob: Blob): Promise<DecodedPicture> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { image: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The picture in `blob`, upright (EXIF applied), at full resolution. Rejects with an `ImageDecodeError`, or with the
 * browser's own error for a blob that cannot be read.
 */
export async function decodePicture(blob: Blob): Promise<DecodedPicture> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Some engines refuse a format in createImageBitmap that <img> decodes (SVG).
    }
  }
  try {
    return await decodeWithElement(blob);
  } catch (cause) {
    throw await decodeError(blob, cause);
  }
}

/** `picture` brought down to at most `maxLongEdge` on its long side (never up); the original is kept when it fits. */
export function workingCopy(
  picture: DecodedPicture,
  maxLongEdge: number = EDIT_GEOMETRY.workingLongEdge
): DecodedPicture {
  const long = Math.max(picture.width, picture.height);
  if (long <= maxLongEdge) return picture;
  const k = maxLongEdge / long;
  const width = Math.max(1, Math.round(picture.width * k));
  const height = Math.max(1, Math.round(picture.height * k));
  const canvas = makeCanvas(width, height);
  const ctx = context(canvas);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture.image, 0, 0, width, height);
  picture.close();
  return { image: canvas, width, height, close: () => undefined };
}

function setTransform(ctx: Canvas2D, m: Matrix): void {
  ctx.setTransform(m.a, m.b, m.c, m.d, m.tx, m.ty);
}

/** Executes the plan's marks on `ctx` (in output pixels, under `base`). */
export function executeOps(ctx: Canvas2D, ops: readonly DrawOp[], base: Matrix = IDENTITY): void {
  ctx.save();
  setTransform(ctx, base);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const op of ops) {
    if (op.kind === "stroke") {
      ctx.beginPath();
      for (const seg of op.path) {
        switch (seg.op) {
          case "moveTo":
            ctx.moveTo(seg.x, seg.y);
            break;
          case "lineTo":
            ctx.lineTo(seg.x, seg.y);
            break;
          case "quadTo":
            ctx.quadraticCurveTo(seg.cx, seg.cy, seg.x, seg.y);
            break;
          case "close":
            ctx.closePath();
            break;
        }
      }
      ctx.strokeStyle = op.color;
      ctx.lineWidth = op.width;
      ctx.stroke();
    } else {
      ctx.font = textFont(op.size);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.direction = "ltr";
      ctx.strokeStyle = op.outline;
      ctx.lineWidth = op.outlineWidth;
      ctx.strokeText(op.text, op.x, op.baseline);
      ctx.fillStyle = op.color;
      ctx.fillText(op.text, op.x, op.baseline);
    }
  }
  ctx.restore();
}

/**
 * The map from `picture`'s pixels to output pixels: the copy scaled up to the
 * source's full resolution, then the plan's map. Each side has its own scale,
 * because the copy's sides are whole pixels: with one for both, the picture
 * ends a fraction short of the output and its edge is covered in part.
 */
export function pictureToOutput(picture: PixelSize, source: PixelSize, plan: RenderPlan): Matrix {
  return thenMatrix(scaleMatrix(source.width / picture.width, source.height / picture.height), plan.sourceToOutput);
}

/** Draws the picture through the plan (no marks), under `base`. */
export function drawPicture(
  ctx: Canvas2D,
  picture: DecodedPicture,
  source: PixelSize,
  plan: RenderPlan,
  base: Matrix = IDENTITY
): void {
  ctx.save();
  setTransform(ctx, thenMatrix(pictureToOutput(picture, source, plan), base));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture.image, 0, 0, picture.width, picture.height);
  ctx.restore();
}

/**
 * Whether the picture of `source` drawn on `ctx` lets anything show through. A
 * JPEG never does; everything else is judged by its pixels. What the file says
 * its type is does not count: it may be missing or wrong.
 */
export async function isTransparent(ctx: Canvas2D, size: PixelSize, source: Blob): Promise<boolean> {
  if (await isJpeg(source)) return false;
  const data = ctx.getImageData(0, 0, size.width, size.height).data;
  for (let i = 3; i < data.length; i += 4) if ((data[i] as number) < 255) return true;
  return false;
}

async function encode(canvas: HTMLCanvasElement | OffscreenCanvas, type: string, quality?: number): Promise<Blob> {
  if ("convertToBlob" in canvas) {
    return canvas.convertToBlob(quality === undefined ? { type } : { type, quality });
  }
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b === null ? reject(new Error("image editor: encoding failed")) : resolve(b)),
      type,
      quality
    );
  });
}

/** Options of {@link renderEdit}. */
export interface RenderEditOptions {
  /** The upload box and encoding. Default {@link FULL_HD_POLICY}. */
  readonly policy?: DownscalePolicy;
  /** A picture already decoded from the same source (the editor's working copy). */
  readonly picture?: DecodedPicture;
}

/**
 * `edit` applied to the pristine `source`: decoded upright, bounded to the
 * working resolution, turned, mirrored, cropped, marked, sized into the
 * policy's box and encoded once without metadata — JPEG at the policy's
 * quality (stepping down by 0.1 to 0.5 while above its byte ceiling), PNG
 * when the picture has real transparency. An empty edit returns `source`
 * itself, untouched.
 */
export async function renderEdit(source: Blob, edit: ImageEdit, options: RenderEditOptions = {}): Promise<Blob> {
  if (isEmptyEdit(edit)) return source;
  const policy = options.policy ?? FULL_HD_POLICY;
  const owned = options.picture === undefined;
  const picture = options.picture ?? workingCopy(await decodePicture(source));
  try {
    const plan = exportPlan(edit, policy);
    const canvas = makeCanvas(plan.output.width, plan.output.height);
    const ctx = context(canvas);
    drawPicture(ctx, picture, edit.source, plan);
    const png = await isTransparent(ctx, plan.output, source);
    executeOps(ctx, plan.ops);
    if (png) return await encode(canvas, "image/png");
    let quality = policy.jpegQuality;
    let blob = await encode(canvas, "image/jpeg", quality);
    while (blob.size > policy.keepUnderBytes && quality > MIN_JPEG_QUALITY + 1e-6) {
      quality = Math.max(MIN_JPEG_QUALITY, Math.round((quality - 0.1) * 10) / 10);
      blob = await encode(canvas, "image/jpeg", quality);
    }
    return blob;
  } finally {
    if (owned) picture.close();
  }
}
