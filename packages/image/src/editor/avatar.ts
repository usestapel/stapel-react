/**
 * The avatar mode of the editor, headless: a fixed square crop drawn as a
 * circle, zoomed and panned by the person, turned and mirrored, no drawing
 * tools, and an output of its own size. The state machine is the editor's
 * (`setZoom` and the locked aspect); this file is the options, the output
 * policy and the render that always produces a fresh, small file.
 */
import { MIN_JPEG_QUALITY, decodePicture, drawPicture, exportPlan, workingCopy } from "./render.js";
import type { DecodedPicture, DownscalePolicy } from "./render.js";
import type { ImageEdit } from "./model.js";
import type { ImageEditorOptions } from "./state.js";

/** What an avatar editor is configured with. */
export interface AvatarOptions {
  /** The side of the output square in pixels. Default {@link DEFAULT_AVATAR_SIZE}. */
  readonly size?: number;
  /** JPEG quality of the result, (0, 1]. Default 0.85. */
  readonly quality?: number;
  /** The result steps its quality down to stay under this many bytes (to 0.5). Default 300 KiB. */
  readonly maxBytes?: number;
}

/** 512 px covers a 96 px avatar on a 5x screen. */
export const DEFAULT_AVATAR_SIZE = 512;

/** The editor options of an avatar: a locked 1:1 crop drawn as a circle, framing only. */
export function avatarEditorOptions(base: ImageEditorOptions = {}): ImageEditorOptions {
  return { ...base, aspect: 1, tools: [], initialMode: "crop", shape: "circle" };
}

/** The output box of an avatar: a square of `size` (never upscaled), JPEG. */
export function avatarPolicy(options: AvatarOptions = {}): DownscalePolicy {
  const size = Math.max(16, Math.round(options.size ?? DEFAULT_AVATAR_SIZE));
  return {
    maxLongEdge: size,
    maxShortEdge: size,
    jpegQuality: options.quality ?? 0.85,
    keepUnderBytes: options.maxBytes ?? 300 * 1024,
  };
}

function encode(canvas: HTMLCanvasElement | OffscreenCanvas, quality: number): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type: "image/jpeg", quality });
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b === null ? reject(new Error("avatar: encoding failed")) : resolve(b)), "image/jpeg", quality);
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
 * square of at most `size` px on white (transparency is flattened), encoded as
 * JPEG without metadata. Unlike `renderEdit` it never hands back the source
 * untouched: a square 8 MB photo is still downscaled and re-encoded.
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
    const plan = exportPlan({ ...edit, shapes: [] }, policy);
    const canvas = makeCanvas(plan.output.width, plan.output.height);
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (ctx === null) throw new Error("avatar: no 2D canvas context");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, plan.output.width, plan.output.height);
    drawPicture(ctx, picture, edit.source, plan);
    let quality = policy.jpegQuality;
    let blob = await encode(canvas, quality);
    while (blob.size > policy.keepUnderBytes && quality > MIN_JPEG_QUALITY + 1e-6) {
      quality = Math.max(MIN_JPEG_QUALITY, Math.round((quality - 0.1) * 10) / 10);
      blob = await encode(canvas, quality);
    }
    return blob;
  } finally {
    if (owned) picture.close();
  }
}
