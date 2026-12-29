/**
 * `@stapel/shell-react/headless` — everything a hand-written chrome needs,
 * in any CSS paradigm, with no component library: the resolved nav, the nav
 * model for the current location (active item, open sections, staff gate,
 * badges, the phone dock's cut), the width edge the chrome changes arms at,
 * route scroll reset, the nav glyphs, and the slot ids.
 *
 * ```tsx
 * import {
 *   resolveNav, useShellNav, useShellChrome, useRouteScrollReset, resolveNavIcon,
 * } from "@stapel/shell-react/headless";
 *
 * const model = useShellNav(nav, { staff, badges });
 * const chrome = useShellChrome();
 * useRouteScrollReset(true);
 * // model.items → your header/rail/sheet markup; model.dock → your phone dock
 * ```
 *
 * The antd chrome in `/default` is built on these same exports. The theme
 * control is `/theme` (plain DOM). Session state is `@stapel/core`'s
 * (`useSessionReady`, `useActiveSessionStatus`) and the workspace switcher's state is
 * the workspaces pair's root (`WorkspaceSelectionProvider`): the shell
 * depends on no module, so it re-exports neither. react-router is an
 * optional peer that the hooks here need; the pure functions do not.
 */
export {
  resolveNav,
  resolvePublicNav,
  resolveMemberNav,
  adminNavIds,
  ADMIN_ROOT_ID,
  ADMIN_ROOT_ENTRY,
} from "./resolveNav.js";
export type {
  ResolvedNavEntry,
  NavOverrideEntry,
  NavOverridesFile,
  ResolveNavOptions,
} from "./resolveNav.js";
export {
  activeSection,
  buildNavModel,
  dockEntries,
  dockRenders,
  findActive,
  flatten,
  holdsActive,
  landingEntry,
  matchesLocation,
  openNavGate,
  sectionPages,
  staffNavGate,
  DOCK_MAX_DESTINATIONS,
  DOCK_MIN_DESTINATIONS,
} from "./navModel.js";
export type {
  NavAriaCurrent,
  NavBadges,
  NavGate,
  NavLocationOptions,
  NavModel,
  NavModelGroup,
  NavModelItem,
  NavModelOptions,
} from "./navModel.js";
export { useShellNav, useShellChrome } from "./useShellNav.js";
export type { ShellChromeState } from "./useShellNav.js";
export { DEFAULT_CHROME_FROM, useWiderThan } from "./chromeWidth.js";
export { useRouteScrollReset } from "./routeScroll.js";
export {
  NAV_ICON_NAMES,
  isNavIcon,
  resolveNavIcon,
  MenuGlyph,
  CloseGlyph,
  HomeGlyph,
  LetterGlyph,
  LockGlyph,
} from "./icons.js";
export { SHELL_I18N_KEYS, registerShellI18n } from "../i18n/keys.js";
export type { ShellI18nKey } from "../i18n/keys.js";
export { SHELL_TEMPLATES } from "../templates.js";
export type { ShellTemplate, ShellTemplateId } from "../templates.js";
export type { ShellSlotId } from "@stapel/core";
