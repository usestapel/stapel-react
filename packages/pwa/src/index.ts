// @stapel/pwa — the installable web app, opt-in: a typed manifest builder and
// its head tags, the install flow as the permissions layer's `pwa.install`
// kind (Chromium's beforeinstallprompt, iOS Safari's instructions), web push
// subscription seams, the app badge, and the runtime switch (`PwaProvider`,
// off by default). The Vite plugin is `@stapel/pwa/vite`; the service-worker
// push handlers are `@stapel/pwa/sw`.
export { defineWebAppManifest, manifestProblems, manifestHeadTags } from "./manifest.js";
export type {
  WebAppManifest,
  WebAppManifestInput,
  ManifestIcon,
  ManifestShortcut,
  ManifestShareTarget,
  ManifestProtocolHandler,
  ManifestFileHandler,
  ManifestDisplay,
  HeadTag,
  HeadTagsOptions,
} from "./manifest.js";
export {
  PWA_INSTALL_KIND,
  captureInstallPrompt,
  subscribeInstall,
  isStandalone,
  isIosSafari,
  installPath,
  resetInstallCapture,
  pwaInstallHandler,
  pwaInstallScenario,
} from "./install.js";
export type { BeforeInstallPromptEvent, InstallPath, InstallScenarioOptions } from "./install.js";
export {
  urlBase64ToUint8Array,
  pushSupported,
  currentPushSubscription,
  subscribePush,
  pushTokenSeams,
  setAppBadge,
} from "./push.js";
export type { PushTokenSeamsOptions, PushTokenSeams } from "./push.js";
export { PwaProvider, usePwa } from "./react/PwaProvider.js";
export type { PwaProviderProps, PwaBag, EnablePushOptions, EnablePushResult } from "./react/PwaProvider.js";
export { PWA_I18N_KEYS, pwaI18nBundleEn, registerPwaI18n } from "./i18n/keys.js";
