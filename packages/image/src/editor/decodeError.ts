/**
 * Why a source did not decode, told from its first bytes: a file name and a
 * declared type both lie, and a browser's own error says nothing a person can
 * act on.
 */

/**
 * `"unsupported"`: a picture of a format that not every browser opens (HEIC
 * outside Safari). `"damaged"`: everything else, a file cut short as well as
 * one that is no picture or is too large for the browser to open.
 */
export type ImageDecodeReason = "unsupported" | "damaged";

/** What {@link decodePicture}, `renderEdit` and `renderAvatar` reject with for a source that does not decode. */
export class ImageDecodeError extends Error {
  override readonly name = "ImageDecodeError";
  constructor(
    readonly reason: ImageDecodeReason,
    /** The recognised format, as a person knows it (`"HEIC"`); null for a damaged file. */
    readonly format: string | null,
    /** The browser's own error. */
    cause: unknown
  ) {
    super(`image editor: ${format ?? "the source"} does not decode (${reason})`, { cause });
  }
}

/** Formats by their first bytes. */
const SIGNATURES: readonly (readonly [signature: string, format: string])[] = [
  ["II*\0", "TIFF"],
  ["MM\0*", "TIFF"],
  ["\xff\x0a", "JPEG XL"],
  ["\0\0\0\x0cJXL ", "JPEG XL"],
  ["\0\0\0\x0cjP  ", "JPEG 2000"],
  ["8BPS", "PSD"],
];

function formatOf(head: string): string | null {
  // An ISO media file lists its brands after `ftyp`; a video is one too.
  if (head.startsWith("ftyp", 4)) {
    const brands = head.slice(8, Math.max(12, head.charCodeAt(2) * 256 + head.charCodeAt(3)));
    if (/avi[fs]/.test(brands)) return "AVIF";
    return /he[iv][cxms]|m[is]f1/.test(brands) ? "HEIC" : null;
  }
  return SIGNATURES.find(([signature]) => head.startsWith(signature))?.[1] ?? null;
}

async function headOf(blob: Blob): Promise<string> {
  return String.fromCharCode(...new Uint8Array(await blob.slice(0, 64).arrayBuffer()));
}

/** Whether `blob` starts like a JPEG; false for one that cannot be read. Never rejects. */
export async function isJpeg(blob: Blob): Promise<boolean> {
  try {
    return (await headOf(blob)).startsWith("\xff\xd8\xff");
  } catch {
    return false;
  }
}

/**
 * The error for `blob`, which failed to decode with `cause`: an {@link ImageDecodeError}, or the browser's own error
 * when the blob cannot be read (moved, changed, a cloud file out of reach), which says nothing about the picture.
 * Never rejects.
 */
export async function decodeError(blob: Blob, cause: unknown): Promise<unknown> {
  let format: string | null;
  try {
    format = formatOf(await headOf(blob));
  } catch (unreadable) {
    return unreadable;
  }
  return new ImageDecodeError(format === null ? "damaged" : "unsupported", format, cause);
}
