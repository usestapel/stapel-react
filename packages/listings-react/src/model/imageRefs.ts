/**
 * What `images_draft` may hold, judged before it is sent.
 *
 * The column is a list of CDN references, `<type>/<id>`, and the serializer
 * checks only that each item is a string. So a URL, a `blob:` preview or an
 * object is either a 400 for the whole save or a photo that never loads for
 * anybody. The shape here is the backend's own reference format in both of
 * its kinds, a content hash and a named asset.
 */
import type { ListingDraftValues } from "./draft.js";

const IMAGE_REF = /^[a-z0-9_-]+\/[A-Za-z0-9_-]+$/;

/** Is this a reference the draft may carry? */
export function isListingImageRef(value: unknown): value is string {
  return typeof value === "string" && IMAGE_REF.test(value);
}

/** May the draft carry it: a reference, or a value the listing already holds. */
export function isSendableImage(value: unknown, stored: readonly unknown[]): boolean {
  return isListingImageRef(value) || stored.includes(value);
}

const objectIds = new WeakMap<object, number>();
let lastObjectId = 0;

function plain(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null || Array.isArray(value);
}

/**
 * What tells one photo value from another across renders. Plain data is told
 * apart by its contents, since a host may build it anew each time; a `File` has
 * no contents to read here, so it is told apart by identity.
 */
export function imageValueKey(value: unknown): string {
  if (typeof value !== "object" || value === null) return `${typeof value}:${String(value)}`;
  if (plain(value)) {
    try {
      return `data:${JSON.stringify(value)}`;
    } catch {
      // Circular or not serializable: identity it is.
    }
  }
  let id = objectIds.get(value);
  if (id === undefined) {
    lastObjectId += 1;
    id = lastObjectId;
    objectIds.set(value, id);
  }
  return `object:${String(id)}`;
}

/**
 * The photo values of a draft that must not be sent, in gallery order.
 *
 * A value the server itself returned for this listing is never among them,
 * whatever its shape: refusing it would lock a person out of their own row.
 */
export function invalidListingImages(
  values: Pick<ListingDraftValues, "images" | "storedImages">
): readonly unknown[] {
  const stored = values.storedImages ?? [];
  return values.images.filter((one) => !isSendableImage(one, stored));
}
