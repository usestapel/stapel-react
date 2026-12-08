import type { I18nDictionary, I18nEngine } from "@stapel/core";

/**
 * `@stapel/permissions-react`'s copy. Keys follow the Kotlin layer:
 * `stapel.permissions.<kind|generic>.<step>.<part>`, so one key names the
 * same sentence on every client.
 *
 * Only what differs per kind is written per kind — the ask and the refusal
 * title and rationale. The buttons are the generic ones, and the destructive
 * step reuses the soft step's title and rationale; the resolution order
 * (scenario key → kind key → generic key, host bundle first, this floor
 * second) is in `react/copy.ts`.
 *
 * The web cannot open a site's settings, so the refusal steps say where the
 * switch is, and their main button checks again instead of opening anything.
 *
 * The English bundle is also the FLOOR the prompt falls back to outside an
 * `<I18nProvider>` — a permission sheet whose buttons read
 * "stapel.permissions.generic.ask.primary" is worse than one in English.
 */
export const PERMISSIONS_I18N_KEYS = {
  /** The dialog's dismiss affordance (the sheet's grab handle, the modal's close button). */
  dismiss: "stapel.permissions.dismiss",
} as const;

export const permissionsI18nBundleEn: I18nDictionary = {
  "stapel.permissions.dismiss": "Close",

  "stapel.permissions.generic.ask.title": "Allow access?",
  "stapel.permissions.generic.ask.rationale": "This feature needs a permission to work.",
  "stapel.permissions.generic.ask.primary": "Continue",
  "stapel.permissions.generic.ask.secondary": "Not now",
  "stapel.permissions.generic.denied_soft.title": "Access is blocked",
  "stapel.permissions.generic.denied_soft.rationale":
    "Your browser blocks this for the site. Open the site settings from the icon next to the address, allow it, then check again.",
  "stapel.permissions.generic.denied_soft.primary": "Check again",
  "stapel.permissions.generic.denied_soft.secondary": "Not now",
  "stapel.permissions.generic.denied_destructive.title": "Access is blocked",
  "stapel.permissions.generic.denied_destructive.rationale":
    "Your browser blocks this for the site. Open the site settings from the icon next to the address, allow it, then check again.",
  "stapel.permissions.generic.denied_destructive.primary": "Check again",
  "stapel.permissions.generic.denied_destructive.secondary": "Don't show again",

  "stapel.permissions.notifications.ask.title": "Turn on notifications?",
  "stapel.permissions.notifications.ask.rationale":
    "We will let you know when something needs your attention, even when this tab is in the background.",
  "stapel.permissions.notifications.denied_soft.title": "Notifications are blocked",
  "stapel.permissions.notifications.denied_soft.rationale":
    "Your browser blocks notifications for this site. Open the site settings from the icon next to the address, allow notifications, then check again.",

  "stapel.permissions.camera.ask.title": "Allow the camera?",
  "stapel.permissions.camera.ask.rationale": "The camera is needed to take photos and videos.",
  "stapel.permissions.camera.denied_soft.title": "The camera is blocked",
  "stapel.permissions.camera.denied_soft.rationale":
    "Your browser blocks the camera for this site. Open the site settings from the icon next to the address, allow the camera, then check again.",

  "stapel.permissions.microphone.ask.title": "Allow the microphone?",
  "stapel.permissions.microphone.ask.rationale": "The microphone is needed to record voice messages and to talk on calls.",
  "stapel.permissions.microphone.denied_soft.title": "The microphone is blocked",
  "stapel.permissions.microphone.denied_soft.rationale":
    "Your browser blocks the microphone for this site. Open the site settings from the icon next to the address, allow the microphone, then check again.",

  "stapel.permissions.location.when_in_use.ask.title": "Allow your location?",
  "stapel.permissions.location.when_in_use.ask.rationale": "Your location is used to show what is near you.",
  "stapel.permissions.location.when_in_use.denied_soft.title": "Location is blocked",
  "stapel.permissions.location.when_in_use.denied_soft.rationale":
    "Your browser blocks location for this site. Open the site settings from the icon next to the address, allow location, then check again.",

  "stapel.permissions.clipboard-read.ask.title": "Allow pasting?",
  "stapel.permissions.clipboard-read.ask.rationale": "Reading the clipboard lets you paste what you copied in one tap.",
  "stapel.permissions.clipboard-read.denied_soft.title": "Clipboard access is blocked",
  "stapel.permissions.clipboard-read.denied_soft.rationale":
    "Your browser blocks clipboard access for this site. Open the site settings from the icon next to the address, allow it, then check again.",

  "stapel.permissions.persistent-storage.ask.title": "Keep your data on this device?",
  "stapel.permissions.persistent-storage.ask.rationale":
    "This stops the browser from clearing what you saved for offline use when space runs low.",
  "stapel.permissions.persistent-storage.denied_soft.title": "Storage stays temporary",
  "stapel.permissions.persistent-storage.denied_soft.rationale":
    "Your browser keeps this site's data as temporary. You can change it in the site settings from the icon next to the address.",
};

/**
 * Register the package's `en` floor into a core i18n engine (call once at
 * startup, before any locale override — the convention every `@stapel/*` pair
 * follows).
 */
export function registerPermissionsI18n(engine: I18nEngine, locale = "en"): void {
  engine.registerBundle(locale, permissionsI18nBundleEn);
}
