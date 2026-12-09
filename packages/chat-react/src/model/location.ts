/**
 * A shared map point (stapel-chat 0.16.0, `LOCATION_ATTACHMENTS`).
 *
 * On the wire a location is an attachment of `type: "location"` with
 * `key: null` and `href: null` — it is not a CDN object — carrying `lat`
 * (-90..90), `lon` (-180..180), and optionally `accuracy_radius_m` (metres,
 * >= 0) and `title` (<= 200 characters).
 *
 * The pinned generated contract predates those fields, so this module reads
 * them off the record by name and checks every one; the send descriptor is
 * the one shape the capability's gate accepts. {@link LOCATION_WIRE} stops
 * compiling once the pinned `Attachment` gains `lat`: that is the cue to read
 * the generated fields directly and drop {@link LocationDescriptor}.
 */
import type { Attachment } from "../api/types.js";

/** Whether the pinned contract declares the location fields. */
export type LocationWireStatus = "lat" extends keyof Attachment ? "generated" : "read-by-name";

/** This build reads the fields by name; a re-pin onto stapel-chat >= 0.16 turns this into a type error. */
export const LOCATION_WIRE: LocationWireStatus = "read-by-name";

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
export interface LocationDescriptor {
  readonly type: typeof LOCATION_ATTACHMENT_TYPE;
  readonly lat: number;
  readonly lon: number;
  readonly accuracy_radius_m?: number;
  readonly title?: string;
}

/** The longest title the server accepts. */
export const LOCATION_TITLE_MAX = 200;

function finiteIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

/** The point a `location` attachment carries, or null when it is not one or is malformed. */
export function readLocation(attachment: Pick<Attachment, "type">): LocationPoint | null {
  if (attachment.type !== LOCATION_ATTACHMENT_TYPE) return null;
  const record = attachment as Readonly<Record<string, unknown>>;
  const { lat, lon } = record;
  if (!finiteIn(lat, -90, 90) || !finiteIn(lon, -180, 180)) return null;
  const accuracy = record["accuracy_radius_m"];
  const title = record["title"];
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
