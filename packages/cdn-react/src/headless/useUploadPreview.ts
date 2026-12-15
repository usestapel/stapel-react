/**
 * What to show for one queue item, at every stage of its life.
 *
 * A tile in an upload grid has three possible sources of pixels and they take
 * turns: the local object URL of the pick (instantly, before any request), the
 * CDN's smallest ready variant (once the ladder exists), and nothing at all
 * (an item restored from a stored reference whose row has not been resolved
 * yet). Every upload control in this fleet has re-derived that sequence by
 * hand; this is it, once.
 */
import { useMemo } from "react";
import { useObjectUrlPreview } from "@stapel/core";
import type { StapelImage, VariantMeta } from "@stapel/image";
import type { CdnImage } from "../api/types.js";
import { toStapelImage } from "../model/refs.js";
import { imageRowOf } from "./useUploadQueue.js";
import type { UploadItem } from "./useUploadQueue.js";

export interface UploadPreview {
  /** The object URL of the local pick, or `null`. Revoked for you. */
  readonly localUrl: string | null;
  /**
   * The uploaded row as a `StapelImage`, once its ladder exists — what a skin
   * hands to `@stapel/image`'s `<Image>`, which picks the rung from the tile's
   * own measured box and the live device pixel ratio. `null` before the row
   * exists or while its variants are still being made.
   */
  readonly image: StapelImage | null;
  /**
   * A ready CDN rung for a tile of `options.tile` CSS px at `options.dpr`:
   * the smallest variant that covers it (cover fit, ×1.1 tolerance), or
   * `null` while the ladder is still being made. For a skin that draws a
   * plain `<img>`; one that can should draw `image` with `<Image>` instead.
   */
  readonly thumbnailUrl: string | null;
  /** Whatever there is to render right now, preferring the local pick. */
  readonly url: string | null;
}

export interface UploadPreviewOptions {
  /**
   * The tile's size in CSS px — one number for a square tile. Default 96, the
   * upload grid's floor cell.
   */
  readonly tile?: number | { readonly width: number; readonly height: number };
  /** Device pixel ratio. Default: the window's, read on render (1 on the server). */
  readonly dpr?: number;
}

const DEFAULT_TILE_CSS = 96;

/**
 * The smallest generated variant, read from `variants_meta` rather than from
 * a `variant_<n>_url` field.
 *
 * The flat fields are always POPULATED — they are computed paths, not
 * evidence — so reading one before the background task has run yields a URL
 * that 404s, which renders as a broken image and reads to the person as "my
 * upload was rejected". `variants_meta` lists only what exists.
 *
 * The cheapest byte, not a tile picture: the lowest rung is a placeholder-size
 * file, soft in any visible tile. A tile takes {@link variantForTile}.
 */
export function smallestVariantUrl(image: CdnImage | null): string | null {
  if (image === null) return null;
  let best: { tier: number; url: string } | null = null;
  for (const variant of image.variants_meta) {
    if (best === null || variant.tier < best.tier) {
      best = { tier: variant.tier, url: variant.url };
    }
  }
  return best?.url ?? null;
}

function area(v: VariantMeta): number {
  return v.width !== null && v.height !== null ? v.width * v.height : 0;
}

/**
 * The rung for a box of `widthPx × heightPx` DEVICE pixels drawn with
 * `object-fit: cover`: the smallest-area variant whose real width and height
 * both reach the box within ×1.1; past every rung, the original when the
 * ladder lists one, else the largest rung. A variant without dimensions is
 * judged by its tier (the px its sides are resized to); `null` for an empty
 * ladder.
 */
export function variantForTile(
  image: StapelImage,
  widthPx: number,
  heightPx: number
): VariantMeta | null {
  const covers = (v: VariantMeta): boolean => {
    if (v.width !== null && v.height !== null && v.width > 0 && v.height > 0) {
      return v.width * 1.1 >= widthPx && v.height * 1.1 >= heightPx;
    }
    const tier = Number(v.tier);
    return Number.isFinite(tier) && tier * 1.1 >= Math.max(widthPx, heightPx);
  };
  const size = (v: VariantMeta): number => {
    const a = area(v);
    if (a > 0) return a;
    const tier = Number(v.tier);
    return Number.isFinite(tier) ? tier * tier : Number.POSITIVE_INFINITY;
  };
  const rungs = image.variants;
  if (rungs.length === 0) return null;
  const covering = rungs.filter(covers);
  if (covering.length > 0) {
    return covering.reduce((best, v) => (size(v) < size(best) ? v : best));
  }
  const original = rungs.find((v) => v.tier === "original");
  if (original !== undefined) return original;
  return rungs.reduce((best, v) => (size(v) > size(best) ? v : best));
}

function windowDpr(): number {
  return typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
}

export function useUploadPreview(item: UploadItem, options?: UploadPreviewOptions): UploadPreview {
  const localUrl = useObjectUrlPreview(item.file);
  // Only an image has a ladder to take a thumbnail from. A video's picture is
  // its poster and an audio row's is its waveform — both live in `render_meta`
  // and are drawn by `<Image>`, not by this hook.
  const row = imageRowOf(item);
  const image = useMemo(
    () => (row === null || row.variants_meta.length === 0 ? null : toStapelImage(row)),
    [row]
  );
  const tile = options?.tile ?? DEFAULT_TILE_CSS;
  const tileW = typeof tile === "number" ? tile : tile.width;
  const tileH = typeof tile === "number" ? tile : tile.height;
  const dpr = options?.dpr ?? windowDpr();
  const thumbnailUrl =
    image === null ? null : (variantForTile(image, tileW * dpr, tileH * dpr)?.url ?? null);
  return { localUrl, image, thumbnailUrl, url: localUrl ?? thumbnailUrl };
}
