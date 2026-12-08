import type { I18nDictionary, I18nEngine } from "@stapel/core";

/**
 * `@stapel/pwa`'s copy: the install ask, in the permissions layer's key
 * scheme (`stapel.permissions.<scenario texts>.<step>.<part>`), so the same
 * rationale surface draws it. Two prefixes: `pwa.install` (Chromium's real
 * install dialog follows the main button) and `pwa.install.ios` (Safari has
 * no install API; the ask IS the instructions).
 *
 * The English bundle is registered as the permissions layer's floor by
 * `PwaProvider`, so the ask reads in words without an `<I18nProvider>`.
 */
export const PWA_I18N_KEYS = {
  askTitle: "stapel.permissions.pwa.install.ask.title",
  iosTitle: "stapel.permissions.pwa.install.ios.ask.title",
} as const;

export const pwaI18nBundleEn: I18nDictionary = {
  "stapel.permissions.pwa.install.ask.title": "Install the app?",
  "stapel.permissions.pwa.install.ask.rationale":
    "Open it from your home screen or dock like any other app — in its own window, and with notifications that reach you when the tab is closed.",
  "stapel.permissions.pwa.install.ask.primary": "Install",
  "stapel.permissions.pwa.install.ask.secondary": "Not now",
  "stapel.permissions.pwa.install.ios.ask.title": "Add to Home Screen",
  "stapel.permissions.pwa.install.ios.ask.rationale":
    "Tap the Share button in Safari, then “Add to Home Screen”. Open the app from the new icon to get notifications.",
  "stapel.permissions.pwa.install.ios.ask.primary": "Got it",
  "stapel.permissions.pwa.install.ios.ask.secondary": "Not now",
};

/** Register the `en` copy into a core i18n engine. */
export function registerPwaI18n(engine: I18nEngine, locale = "en"): void {
  engine.registerBundle(locale, pwaI18nBundleEn);
}
