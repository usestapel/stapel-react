/**
 * The avatar mode of the editor, headless: a fixed square crop drawn as a
 * circle, zoomed and panned by the person, turned and mirrored, no drawing
 * tools, and an output of its own size. The state machine is the editor's
 * (`setZoom` and the locked aspect); this file is the options, the output
 * policy and the render that always produces a fresh, small file.
 */
import { MIN_JPEG_QUALITY, decodePicture, drawPicture, exportPlan, isTransparent, workingCopy } from "./render.js";
import type { DecodedPicture, DownscalePolicy } from "./render.js";
import type { ImageEdit } from "./model.js";
import type { ImageEditorOptions } from "./state.js";

/** What an avatar editor is configured with. */
export interface AvatarOptions {
  /** The side of the output square in pixels. Default {@link DEFAULT_AVATAR_SIZE}. */
  readonly size?: number;
  /** JPEG quality of the result, in (0, 1]; anything else throws a `RangeError`. Default 0.85. A PNG has none. */
  readonly quality?: number;
  /**
   * The result stays under this many bytes (a positive number, else `RangeError`): quality steps down to 0.5,
   * then the picture shrinks by a fifth per step down to {@link MIN_AVATAR_SIZE}; a PNG shrinks at once. Default
   * 300 KiB. Only a cap that even a 16 px picture at quality 0.5 exceeds (a few hundred bytes) can be missed; the
   * smallest try is returned then.
   */
  readonly maxBytes?: number;
  /**
   * A CSS colour to put under a picture with transparency: the result is then a JPEG whatever the source is. White
   * shows through a translucent colour and stands in for one the browser cannot read. Without it transparency is
   * kept and such a picture comes out as a PNG.
   */
  readonly background?: string;
}

/** 512 px covers a 96 px avatar on a 5x screen. */
export const DEFAULT_AVATAR_SIZE = 512;

/** The smallest side of an avatar: the floor of `size` and of the shrinking that enforces `maxBytes`. */
export const MIN_AVATAR_SIZE = 16;

/** The shrink factor of one size step when quality alone cannot meet `maxBytes`. */
const SHRINK = 0.8;

/** The editor options of an avatar: a locked 1:1 crop drawn as a circle, framing only. */
export function avatarEditorOptions(base: ImageEditorOptions = {}): ImageEditorOptions {
  return { ...base, aspect: 1, tools: [], initialMode: "crop", shape: "circle", zoom: true };
}

/** The output box of an avatar: a square of `size` (never upscaled), and the quality and byte cap. */
export function avatarPolicy(options: AvatarOptions = {}): DownscalePolicy {
  const rawSize = options.size ?? DEFAULT_AVATAR_SIZE;
  if (!Number.isFinite(rawSize) || rawSize <= 0) throw new RangeError(`avatar: size must be a positive number, got ${String(rawSize)}`);
  const quality = options.quality ?? 0.85;
  if (!Number.isFinite(quality) || quality <= 0 || quality > 1) {
    throw new RangeError(`avatar: quality must be in (0, 1], got ${String(quality)}`);
  }
  const maxBytes = options.maxBytes ?? 300 * 1024;
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) throw new RangeError(`avatar: maxBytes must be a positive number, got ${String(maxBytes)}`);
  const size = Math.max(MIN_AVATAR_SIZE, Math.round(rawSize));
  return { maxLongEdge: size, maxShortEdge: size, jpegQuality: quality, keepUnderBytes: maxBytes };
}

function encode(canvas: HTMLCanvasElement | OffscreenCanvas, type: string, quality?: number): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob(quality === undefined ? { type } : { type, quality });
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b === null ? reject(new Error("avatar: encoding failed")) : resolve(b)), type, quality);
  });
}

function makeCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas === "function") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * The avatar of `edit` over the pristine `source`: the crop drawn into a
 * square of at most `size` px and encoded without metadata, as a PNG when the
 * crop has transparency and no `background` is named, otherwise as a JPEG.
 * Unlike `renderEdit` it never hands back the source
 * untouched: a square 8 MB photo is still downscaled and re-encoded. The
 * result is under `maxBytes` (quality first, then smaller sides, see
 * {@link AvatarOptions.maxBytes}); bad `size`, `quality` or `maxBytes` throw a `RangeError`.
 */
export async function renderAvatar(
  source: Blob,
  edit: ImageEdit,
  options: AvatarOptions & { readonly picture?: DecodedPicture } = {}
): Promise<Blob> {
  const policy = avatarPolicy(options);
  const owned = options.picture === undefined;
  const picture = options.picture ?? workingCopy(await decodePicture(source));
  try {
    const flat = { ...edit, shapes: [] };
    let target = policy;
    // Decided on the first, largest try, and kept while it shrinks.
    let png: boolean | null = options.background === undefined ? null : false;
    for (;;) {
      const plan = exportPlan(flat, target);
      const canvas = makeCanvas(plan.output.width, plan.output.height);
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (ctx === null) throw new Error("avatar: no 2D canvas context");
      if (png !== false) {
        drawPicture(ctx, picture, edit.source, plan);
        png ??= await isTransparent(ctx, plan.output, source);
      }
      if (!png) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, plan.output.width, plan.output.height);
        if (options.background !== undefined) {
          ctx.fillStyle = options.background;
          ctx.fillRect(0, 0, plan.output.width, plan.output.height);
        }
        drawPicture(ctx, picture, edit.source, plan);
      }
      let quality = policy.jpegQuality;
      let blob = await (png ? encode(canvas, "image/png") : encode(canvas, "image/jpeg", quality));
      while (!png && blob.size > policy.keepUnderBytes && quality > MIN_JPEG_QUALITY + 1e-6) {
        quality = Math.max(MIN_JPEG_QUALITY, Math.round((quality - 0.1) * 10) / 10);
        blob = await encode(canvas, "image/jpeg", quality);
      }
      const side = Math.max(plan.output.width, plan.output.height);
      if (blob.size <= policy.keepUnderBytes || side <= MIN_AVATAR_SIZE) return blob;
      const smaller = Math.max(MIN_AVATAR_SIZE, Math.floor(side * SHRINK));
      target = { ...policy, maxLongEdge: smaller, maxShortEdge: smaller };
    }
  } finally {
    if (owned) picture.close();
  }
}
