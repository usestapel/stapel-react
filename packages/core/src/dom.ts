/**
 * `@stapel/core/dom` — the document runtime every UI paradigm shares: which
 * theme mode and brand scope `<html>` is wearing (read once or followed),
 * which shape a dialog takes at this viewport, the page scroll lock a panel
 * holds while it stands over the page, one element-width measurement, the
 * visually-hidden style, and the chat composer keymap (what Enter does in a
 * message box, `handleComposerKeyDown`).
 *
 * None of it knows about a component library. An antd skin, a Tailwind
 * chrome and a canvas all read the same `data-theme`/`data-brand` stamps
 * through the same single observer, so two surfaces can never disagree about
 * the mode the page is in. `@stapel/tokens-antd` re-exports these names
 * unchanged; this is the one implementation.
 *
 * ```tsx
 * import { useThemeMode, useDialogSurface, lockPageScroll } from "@stapel/core/dom";
 *
 * const mode = useThemeMode();          // "light" | "dark", live
 * const surface = useDialogSurface();   // "sheet" on a phone, "modal" above
 * useEffect(() => (open ? lockPageScroll() : undefined), [open]);
 * ```
 *
 * A separate entry from the root so the root's budget pays for none of it
 * and a Node-only consumer of the root never evaluates DOM code.
 */
export {
  BRAND_ATTRIBUTE,
  THEME_ATTRIBUTE,
  hostBrandFingerprint,
  hostBrandScope,
  liveTokenScope,
  resolveThemeMode,
  subscribeHostBrand,
  subscribeThemeMode,
  useHostBrand,
  useThemeMode,
} from "./dom/themeMode.js";
export type { ThemeMode } from "./dom/themeMode.js";
export { THEME_PREFERENCE_STORAGE_KEY, themeBootstrapScript } from "./dom/themeBootstrap.js";
export type { ThemeBootstrapOptions, ThemeBootstrapPreference } from "./dom/themeBootstrap.js";
export { brandBootstrapScript } from "./dom/brandBootstrap.js";
export type { BrandBootstrapOptions } from "./dom/brandBootstrap.js";
export { BRAND_META_NAME, SITE_MEMORY_STORAGE_KEY } from "./dom/brandStamp.js";
export { MODAL_MEDIA_QUERY, useDialogSurface } from "./dom/dialogSurface.js";
export type { DialogSurface } from "./dom/dialogSurface.js";
export { lockPageScroll, pageScrollLockCount } from "./dom/pageScroll.js";
export { useElementWidth } from "./dom/elementWidth.js";
export type { ElementWidthOptions, ElementWidthReading } from "./dom/elementWidth.js";
export { visuallyHidden } from "./dom/visuallyHidden.js";
export {
  SOFT_KEYBOARD_THRESHOLD_PX,
  breakLine,
  composerKeyAction,
  enterSends,
  handleComposerKeyDown,
  isImeKey,
} from "./dom/composerKeys.js";
export type {
  BrokenLine,
  ComposerField,
  ComposerKey,
  ComposerKeyAction,
  ComposerKeyDownEvent,
  ComposerKeyOptions,
  ComposerView,
} from "./dom/composerKeys.js";
