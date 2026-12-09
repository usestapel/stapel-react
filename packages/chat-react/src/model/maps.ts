/**
 * The map behind a shared point: a static picture composed from raster tiles
 * on the client, and the link that opens the point in a maps app.
 *
 * Self-contained on purpose: no map service, no configuration request. The
 * default tiles are OpenStreetMap's standard layer with its attribution; a
 * host swaps the template (and the attribution that goes with it) through
 * `ChatMapOptions`.
 */
import type { LocationPoint } from "./location.js";

/** Web Mercator tile edge, in pixels. */
export const MAP_TILE_SIZE = 256;

/** OpenStreetMap's standard raster layer. */
export const DEFAULT_MAP_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

/** A street-level view: a few kilometres across a bubble-sized picture. */
export const DEFAULT_MAP_ZOOM = 14;

/** Builds the link that opens a point outside the app. */
export type MapLinkBuilder = (point: LocationPoint, locale: string) => string;

/** How a host overrides the map. */
export interface ChatMapOptions {
  /** `{z}`, `{x}`, `{y}` (and optionally `{s}`) template; default {@link DEFAULT_MAP_TILE_URL}. */
  readonly tileUrl?: string;
  /** The attribution the tile provider requires; default the OpenStreetMap credit. */
  readonly attribution?: string;
  /** Zoom of the static picture; default {@link DEFAULT_MAP_ZOOM}. */
  readonly zoom?: number;
  /** The external link on web platforms; default {@link defaultMapLink}. */
  readonly link?: MapLinkBuilder;
  /** Use the OS `geo:` URI where the OS handles it; default {@link geoUriHandled}. */
  readonly geoUri?: () => boolean;
}

/** One tile placed in a viewport. */
export interface PlacedTile {
  readonly url: string;
  readonly left: number;
  readonly top: number;
}

function fill(template: string, z: number, x: number, y: number): string {
  return template
    .replace("{z}", String(z))
    .replace("{x}", String(x))
    .replace("{y}", String(y))
    .replace("{s}", "abc"[(x + y) % 3] ?? "a");
}

/** The point's world pixel at `zoom` (Web Mercator). */
export function worldPixel(point: Pick<LocationPoint, "lat" | "lon">, zoom: number): { x: number; y: number } {
  const scale = MAP_TILE_SIZE * 2 ** zoom;
  const lat = Math.max(-85.05112878, Math.min(85.05112878, point.lat));
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((point.lon + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

/**
 * The tiles that cover a `width` x `height` picture centred on `point`, each
 * with its offset inside the picture. Columns wrap around the antimeridian;
 * rows beyond the poles are skipped.
 */
export function tilesAround(
  point: Pick<LocationPoint, "lat" | "lon">,
  zoom: number,
  width: number,
  height: number,
  template: string = DEFAULT_MAP_TILE_URL
): readonly PlacedTile[] {
  const centre = worldPixel(point, zoom);
  const left = centre.x - width / 2;
  const top = centre.y - height / 2;
  const count = 2 ** zoom;
  const tiles: PlacedTile[] = [];
  for (let ty = Math.floor(top / MAP_TILE_SIZE); ty <= Math.floor((top + height - 1) / MAP_TILE_SIZE); ty += 1) {
    if (ty < 0 || ty >= count) continue;
    for (let tx = Math.floor(left / MAP_TILE_SIZE); tx <= Math.floor((left + width - 1) / MAP_TILE_SIZE); tx += 1) {
      const wrapped = ((tx % count) + count) % count;
      tiles.push({
        url: fill(template, zoom, wrapped, ty),
        left: Math.round(tx * MAP_TILE_SIZE - left),
        top: Math.round(ty * MAP_TILE_SIZE - top),
      });
    }
  }
  return tiles;
}

function coordinate(value: number): string {
  return value.toFixed(6);
}

/** Yandex Maps for a Russian interface, Google Maps otherwise. */
export function defaultMapLink(point: LocationPoint, locale: string): string {
  const lat = coordinate(point.lat);
  const lon = coordinate(point.lon);
  if (locale.toLowerCase().startsWith("ru")) {
    return `https://yandex.ru/maps/?pt=${lon},${lat}&z=16&l=map`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
}

/** The OS-level link: `geo:` with the point as a query, so the app drops a pin. */
export function geoUri(point: LocationPoint): string {
  const lat = coordinate(point.lat);
  const lon = coordinate(point.lon);
  const label = point.title === null ? "" : `(${encodeURIComponent(point.title)})`;
  return `geo:${lat},${lon}?q=${lat},${lon}${label}`;
}

/** Whether the OS opens `geo:` links in a maps app: Android does. */
export function geoUriHandled(): boolean {
  return typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
}

/** The link a tap on the map follows. */
export function mapLinkFor(point: LocationPoint, locale: string, options: ChatMapOptions = {}): string {
  const useGeo = (options.geoUri ?? geoUriHandled)();
  if (useGeo) return geoUri(point);
  return (options.link ?? defaultMapLink)(point, locale);
}
