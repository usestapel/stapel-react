/**
 * React bindings for the headless shell: the nav model for the router's
 * current location, and the open/closed state of a phone navigation sheet.
 *
 * react-router is this package's optional peer; these hooks are the part of
 * `/headless` that needs it (with `useRouteScrollReset`). A chrome on another
 * router calls {@link buildNavModel} with its own pathname instead.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useResolvedPath } from "react-router";
import { buildNavModel, locateNav } from "./navModel.js";
import type { NavModel, NavModelOptions } from "./navModel.js";
import type { ResolvedNavEntry } from "./resolveNav.js";
import { DEFAULT_CHROME_FROM, useWiderThan } from "./chromeWidth.js";

/**
 * The mount path for a nav's relative addresses, read off the router: the path
 * of the route the chrome sits in, which is where react-router resolves a
 * relative link from. `undefined` when the router does not tell: under a `/*`
 * route its answer is the page itself, and outside any route it is `"/"`, as
 * it is at the root. So `"/"` gives way when the location ends with an entry's
 * whole relative path, unless an entry read from the root IS the page: a page's
 * own entry is a better answer than a prefix of it.
 */
export function useNavMount(nav: readonly ResolvedNavEntry[]): string | undefined {
  const { pathname } = useLocation();
  const mount = useResolvedPath(".").pathname;
  if (mount !== "/") return mount === pathname ? undefined : mount;
  if (locateNav(nav, pathname, { mountPath: mount })?.page === true) return mount;
  return locateNav(nav, pathname)?.page === true ? undefined : mount;
}

/**
 * The {@link NavModel} for the current location: which item is active,
 * which sections are open, what is switched off and why, the badges, and
 * the dock's cut. Rebuilt only when the inputs change.
 *
 * Relative addresses are read from the route the chrome sits in; pass
 * `mountPath` for a chrome drawn outside the routes it links to.
 */
export function useShellNav(
  nav: readonly ResolvedNavEntry[],
  options: NavModelOptions = {}
): NavModel {
  const { pathname } = useLocation();
  const { gate, staff, badges, dockMax } = options;
  const routerMount = useNavMount(nav);
  const mountPath = options.mountPath ?? routerMount;
  return useMemo(
    () =>
      buildNavModel(nav, pathname, {
        ...(gate === undefined ? {} : { gate }),
        ...(staff === undefined ? {} : { staff }),
        ...(badges === undefined ? {} : { badges }),
        ...(dockMax === undefined ? {} : { dockMax }),
        mountPath,
      }),
    [nav, pathname, gate, staff, badges, dockMax, mountPath]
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
