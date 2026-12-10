/**
 * A shared map point (stapel-chat 0.16.0, `LOCATION_ATTACHMENTS`).
 *
 * On the wire a location is an attachment of `type: "location"` with
 * `key: null` and `href: null` — it is not a CDN object — carrying `lat`
 * (-90..90), `lon` (-180..180), and optionally `accuracy_radius_m` (metres,
 * >= 0) and `title` (<= 200 characters). Both directions use the generated
 * contract: the received fields are `Attachment`'s, the send shape is the
 * location member of `SendMessageRequest["attachments"]`.
 */
import type { Attachment, SendAttachment } from "../api/types.js";

/** The registry type of a map point. */
export const LOCATION_ATTACHMENT_TYPE = "location";

/** A point, as the tile and the preview draw it. */
export interface LocationPoint {
  readonly lat: number;
  readonly lon: number;
  /** How far from the point the sender may be, in metres; null when unknown. */
  readonly accuracyM: number | null;
  /** A short label (a place name); null when none. */
  readonly title: string | null;
}

/** What a message carries to share a point. */
export type LocationDescriptor = Extract<SendAttachment, { type: typeof LOCATION_ATTACHMENT_TYPE }>;

/** The longest title the server accepts. */
export const LOCATION_TITLE_MAX = 200;

function finiteIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

/** The point a `location` attachment carries, or null when it is not one or is malformed. */
export function readLocation(
  attachment: Pick<Attachment, "type" | "lat" | "lon" | "accuracy_radius_m" | "title">
): LocationPoint | null {
  if (attachment.type !== LOCATION_ATTACHMENT_TYPE) return null;
  const { lat, lon, accuracy_radius_m: accuracy, title } = attachment;
  if (!finiteIn(lat, -90, 90) || !finiteIn(lon, -180, 180)) return null;
  return {
    lat,
    lon,
    accuracyM: finiteIn(accuracy, 0, Number.MAX_VALUE) ? accuracy : null,
    title: typeof title === "string" && title !== "" ? title : null,
  };
}

/** The send descriptor for `point`; the title is trimmed to what the server takes. */
export function locationDescriptor(point: LocationPoint): LocationDescriptor {
  return {
    type: LOCATION_ATTACHMENT_TYPE,
    lat: point.lat,
    lon: point.lon,
    ...(point.accuracyM !== null && point.accuracyM >= 0
      ? { accuracy_radius_m: point.accuracyM }
      : {}),
    ...(point.title !== null && point.title !== ""
      ? { title: point.title.slice(0, LOCATION_TITLE_MAX) }
      : {}),
  };
}

/** A point from a browser position. */
export function pointFromPosition(position: {
  readonly coords: { readonly latitude: number; readonly longitude: number; readonly accuracy: number };
}): LocationPoint {
  const { latitude, longitude, accuracy } = position.coords;
  return {
    lat: latitude,
    lon: longitude,
    accuracyM: Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null,
    title: null,
  };
}
