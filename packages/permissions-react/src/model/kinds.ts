/**
 * What a permission is about. An open registry: the browser's kinds are
 * predefined below, an app (or another package — `@stapel/pwa` declares
 * `pwa.install`) names its own and answers it with its own platform handler.
 *
 * A kind is its id. The id is stable and lower case (`[a-z0-9._-]`): the
 * persisted prompt state, the default string keys
 * (`stapel.permissions.<id>.…`) and the default icon use it. Where the
 * Kotlin layer (`stapel-kmp` `stapel-permissions`) has the same kind, the id
 * is the same, so one scenario id and one copy key mean the same thing on
 * every client.
 */
export type PermissionKind = string;

const ID = /^[a-z0-9][a-z0-9._-]*$/;

/** True when `id` is a valid kind or scenario id. */
export function isPermissionId(id: string): boolean {
  return ID.test(id);
}

/** `id` as a kind; throws on an id the persisted state could not round-trip. */
export function permissionKind(id: string): PermissionKind {
  if (!ID.test(id)) {
    throw new Error(`permission kind id '${id}' must match ${ID.source}`);
  }
  return id;
}

/**
 * The kinds a browser gates. Ids follow the Kotlin layer where it has the
 * kind (`location.when_in_use`); the two browser-only kinds keep the
 * Permissions API's own names.
 */
export const PermissionKinds: {
  /** `Notification.requestPermission`. On iOS Safari only inside an installed web app (16.4+). */
  readonly notifications: "notifications";
  /** `getUserMedia({ video })`. */
  readonly camera: "camera";
  /** `getUserMedia({ audio })`. */
  readonly microphone: "microphone";
  /** `navigator.geolocation` — the same id as the Kotlin layer's when-in-use location. */
  readonly geolocation: "location.when_in_use";
  /** `navigator.clipboard.readText` (Chromium asks; Safari and Firefox gate each paste instead). */
  readonly clipboardRead: "clipboard-read";
  /** `navigator.storage.persist` (Firefox asks; Chromium decides by itself). */
  readonly persistentStorage: "persistent-storage";
} = {
  notifications: "notifications",
  camera: "camera",
  microphone: "microphone",
  geolocation: "location.when_in_use",
  clipboardRead: "clipboard-read",
  persistentStorage: "persistent-storage",
};

/** Every predefined browser kind, in declaration order. */
export const PREDEFINED_PERMISSION_KINDS: readonly PermissionKind[] = Object.values(PermissionKinds);
