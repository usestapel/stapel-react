/**
 * React bindings for the headless shell: the nav model for the router's
 * current location, and the open/closed state of a phone navigation sheet.
 *
 * react-router is this package's optional peer; these hooks are the part of
 * `/headless` that needs it (with `useRouteScrollReset`). A chrome on another
 * router calls {@link buildNavModel} with its own pathname instead.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router";
import { buildNavModel } from "./navModel.js";
import type { NavModel, NavModelOptions } from "./navModel.js";
import type { ResolvedNavEntry } from "./resolveNav.js";
import { DEFAULT_CHROME_FROM, useWiderThan } from "./chromeWidth.js";

/**
 * The {@link NavModel} for the current location: which item is active,
 * which sections are open, what is switched off and why, the badges, and
 * the dock's cut. Rebuilt only when the inputs change.
 */
export function useShellNav(
  nav: readonly ResolvedNavEntry[],
  options: NavModelOptions = {}
): NavModel {
  const { pathname } = useLocation();
  const { gate, staff, badges, dockMax } = options;
  return useMemo(
    () =>
      buildNavModel(nav, pathname, {
        ...(gate === undefined ? {} : { gate }),
        ...(staff === undefined ? {} : { staff }),
        ...(badges === undefined ? {} : { badges }),
        ...(dockMax === undefined ? {} : { dockMax }),
      }),
    [nav, pathname, gate, staff, badges, dockMax]
  );
}

/** The chrome's arm and its navigation sheet, see {@link useShellChrome}. */
export interface ShellChromeState {
  /** At or above `chromeFrom`: the wide arm (a rail or a top bar). */
  readonly wide: boolean;
  /** The phone arm's navigation sheet is open. */
  readonly sheetOpen: boolean;
  openSheet(): void;
  closeSheet(): void;
  toggleSheet(): void;
}

/**
 * Which arm the chrome draws, and the phone sheet's open state. The sheet
 * closes on every navigation and whenever the chrome widens past
 * `chromeFrom` (a sheet left open across a rotation would cover the rail
 * that replaced it).
 */
export function useShellChrome(chromeFrom: number = DEFAULT_CHROME_FROM): ShellChromeState {
  const wide = useWiderThan(chromeFrom);
  const { pathname } = useLocation();
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => {
    setSheetOpen(false);
  }, [pathname, wide]);
  const openSheet = useCallback(() => setSheetOpen(true), []);
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  const toggleSheet = useCallback(() => setSheetOpen((open) => !open), []);
  return { wide, sheetOpen, openSheet, closeSheet, toggleSheet };
}
