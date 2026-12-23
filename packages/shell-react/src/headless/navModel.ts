/**
 * The nav MODEL every chrome renders — selection, availability, badges and
 * the phone dock's cut — as plain data, with no component library.
 *
 * `resolveNav` decides which destinations exist; this module decides, for
 * one location, which of them is current, which are switched off and why,
 * what count each carries, and which few the dock holds. The antd chrome in
 * `/default` reads exactly these functions, and a hand-written chrome in any
 * CSS paradigm reads the same ones, so the two can never disagree about
 * which row is selected.
 *
 * Pure: no React, no router. {@link useShellNav} (`./useShellNav.ts`) is the
 * React binding that feeds it the router's location.
 */
import { actionAvailable, actionBlocked } from "@stapel/core";
import type { ActionAvailability } from "@stapel/core";
import { adminNavIds } from "./resolveNav.js";
import type { ResolvedNavEntry } from "./resolveNav.js";
import { SHELL_I18N_KEYS } from "../i18n/keys.js";

/** Why an entry is offered, or is not. */
export type NavGate = (entry: ResolvedNavEntry) => ActionAvailability;

/**
 * Counts to mark nav destinations with, keyed by `ResolvedNavEntry.id`.
 *
 * The RUNTIME channel over a static manifest: how many of anything is
 * waiting behind a destination is a fact only the module that owns the
 * thing can answer, and the shell depends on no module. The number arrives
 * as data addressed by the id the manifest already gave the entry.
 */
export type NavBadges = Readonly<Record<string, number>>;

const OPEN: ActionAvailability = { available: true };

/** The gate that opens everything. */
export const openNavGate: NavGate = () => OPEN;

/** Does `pathname` refer to `entry`'s route? An entry's address is its
 * resolved `linkPath` (`route.path`, or its SECTION's path for an
 * `route.index` entry), and that address is either absolute (`"/login"`) or
 * a bare relative segment (`"settings"`) per the nav-manifest contract: an
 * absolute path matches exactly, a relative one matches the pathname's
 * trailing segments (the shell does not know the mount prefix a host nested
 * its routes under; a multi-segment relative path such as
 * `workspaces/settings` matches as a whole, never on `settings` alone). */
export function matchesLocation(entry: ResolvedNavEntry, pathname: string): boolean {
  const path = entry.linkPath;
  if (path.startsWith("/")) return pathname === path;
  const segments = pathname.split("/").filter(Boolean);
  const own = path.split("/").filter(Boolean);
  if (own.length === 0 || own.length > segments.length) return false;
  return own.every((segment, i) => segments[segments.length - own.length + i] === segment);
}

/** Every entry, sections followed by their children, in nav order. */
export function flatten(nav: readonly ResolvedNavEntry[]): readonly ResolvedNavEntry[] {
  return nav.flatMap((entry) => (entry.children ? [entry, ...entry.children] : [entry]));
}

/**
 * The entry the current location is ON. Children are considered BEFORE their
 * parent, because an `route.index` child shares its parent's address: at
 * `/app/settings` both `profiles.settings` and an index child of it match,
 * and the one the person is actually looking at is the child.
 */
export function findActive(
  nav: readonly ResolvedNavEntry[],
  pathname: string
): ResolvedNavEntry | undefined {
  for (const top of nav) {
    for (const child of top.children ?? []) {
      if (matchesLocation(child, pathname)) return child;
    }
  }
  return nav.find((entry) => matchesLocation(entry, pathname));
}

/**
 * Every page of a section, in the order a chrome lists them: the section's
 * own page first, then its children. The own page is left out when the
 * section has none (`ownPage: false`) and when a child is mounted at the same
 * address (an `route.index` child IS that page).
 */
export function sectionPages(entry: ResolvedNavEntry): readonly ResolvedNavEntry[] {
  const children = entry.children ?? [];
  const own =
    entry.ownPage !== false && !children.some((child) => child.linkPath === entry.linkPath);
  return own ? [entry, ...children] : children;
}

/**
 * Where a link to a top-level entry has to point: the entry itself, or the
 * first child of a section with no page of its own.
 */
export function landingEntry(entry: ResolvedNavEntry): ResolvedNavEntry {
  return entry.ownPage === false ? (entry.children?.[0] ?? entry) : entry;
}

/** Is the location inside this top-level entry: on it, or on a child of it? */
export function holdsActive(
  entry: ResolvedNavEntry,
  active: ResolvedNavEntry | undefined
): boolean {
  return (
    active !== undefined &&
    (entry.id === active.id ||
      (entry.children?.some((child) => child.id === active.id) ?? false))
  );
}

/** The top-level section holding the current location, own page included;
 * `undefined` on an entry with no children. */
export function activeSection(
  nav: readonly ResolvedNavEntry[],
  pathname: string
): ResolvedNavEntry | undefined {
  const active = findActive(nav, pathname);
  return nav.find((top) => (top.children?.length ?? 0) > 0 && holdsActive(top, active));
}

/**
 * The staff gate over the admin section: every entry under the synthesised
 * admin root is LISTED and switched off, with a stated reason, for a person
 * who is not staff; everything else is open. Listed rather than hidden, so a
 * person asking for access can name what they are asking for.
 */
export function staffNavGate(nav: readonly ResolvedNavEntry[], staff: boolean): NavGate {
  if (staff) return openNavGate;
  const adminIds = adminNavIds(nav);
  return (entry) =>
    adminIds.has(entry.id) ? actionBlocked(SHELL_I18N_KEYS.navAdminStaffOnly) : actionAvailable();
}

/**
 * How many destinations a phone dock holds. Five is not a preference: at a
 * 390px viewport a sixth destination takes each item below the 44px touch
 * floor.
 */
export const DOCK_MAX_DESTINATIONS: number = 5;

/**
 * Below this a dock draws nothing: an island holding one link is not
 * navigation, it is a button that has been given a bar to sit in.
 */
export const DOCK_MIN_DESTINATIONS: number = 2;

/** Which entries a dock draws: the first top-level entries in nav order. */
export function dockEntries(
  nav: readonly ResolvedNavEntry[],
  max: number = DOCK_MAX_DESTINATIONS
): readonly ResolvedNavEntry[] {
  return nav.slice(0, Math.min(max, DOCK_MAX_DESTINATIONS));
}

/**
 * Will a dock draw an island for this nav? A shell that reserves room at the
 * foot of the page answers the SAME question the dock answers — otherwise a
 * one-entry nav gets a strip of empty page under a dock that never renders.
 */
export function dockRenders(
  nav: readonly ResolvedNavEntry[],
  max: number = DOCK_MAX_DESTINATIONS
): boolean {
  return dockEntries(nav, max).length >= DOCK_MIN_DESTINATIONS;
}

/** One destination of the {@link NavModel}, ready to draw. */
export interface NavModelItem {
  readonly id: string;
  /** Where the item links to (`ResolvedNavEntry.linkPath`). */
  readonly path: string;
  /** Where a DOCK tab for the item links to: `path`, or the first child's for
   * a section with no page of its own (`landingEntry`). */
  readonly landingPath: string;
  readonly labelKey: string;
  /** The compact label a dock prefers; `labelKey` when the manifest has none. */
  readonly shortLabelKey: string;
  /** Icon NAME — `resolveNavIcon(icon)` draws the shell's glyph for it. */
  readonly icon: string;
  /** The location is on this item. */
  readonly active: boolean;
  /** A section holding the location, on its own page or a child's — the one a
   * menu opens by default. */
  readonly open: boolean;
  /** Offered, or switched off with a reason (`block.code` is an i18n key). */
  readonly availability: ActionAvailability;
  /** The count to mark the item with; `0` draws nothing. */
  readonly badge: number;
  /** A child of a blocked section: its reason is stated once, on the section. */
  readonly inheritsBlock: boolean;
  readonly children: readonly NavModelItem[];
  /** The resolved entry this item was built from. */
  readonly entry: ResolvedNavEntry;
}

/** The whole nav for one location. */
export interface NavModel {
  readonly items: readonly NavModelItem[];
  /** Id of the entry the location is on, if any. */
  readonly activeId: string | undefined;
  /** Ids of the sections holding the active entry, own page included. */
  readonly openIds: readonly string[];
  /** The top-level items a phone dock holds (empty when it would not render). */
  readonly dock: readonly NavModelItem[];
}

export interface NavModelOptions {
  /** Per-entry availability. Default: {@link staffNavGate} for `staff`. */
  readonly gate?: NavGate;
  /** Is the viewer staff? Feeds the default gate; default `false`. */
  readonly staff?: boolean;
  readonly badges?: NavBadges;
  /** Fewer dock destinations than {@link DOCK_MAX_DESTINATIONS}. */
  readonly dockMax?: number;
}

/**
 * Build the {@link NavModel} for `nav` at `pathname`. Pure — call it at
 * render time, in a test, or on the server.
 */
export function buildNavModel(
  nav: readonly ResolvedNavEntry[],
  pathname: string,
  options: NavModelOptions = {}
): NavModel {
  const gate = options.gate ?? staffNavGate(nav, options.staff ?? false);
  const active = findActive(nav, pathname);
  const activeId = active?.id;
  const section = activeSection(nav, pathname);
  const openIds = section === undefined ? [] : [section.id];
  const item = (entry: ResolvedNavEntry, parentBlocked: boolean): NavModelItem => {
    const availability = gate(entry);
    const children = (entry.children ?? []).map((child) =>
      item(child, parentBlocked || !availability.available)
    );
    return {
      id: entry.id,
      path: entry.linkPath,
      landingPath: landingEntry(entry).linkPath,
      labelKey: entry.labelKey,
      shortLabelKey: entry.shortLabelKey ?? entry.labelKey,
      icon: entry.icon,
      active: entry.id === activeId,
      open: openIds.includes(entry.id),
      availability,
      badge: options.badges?.[entry.id] ?? 0,
      inheritsBlock: parentBlocked,
      children,
      entry,
    };
  };
  const items = nav.map((entry) => item(entry, false));
  const dockMax = options.dockMax ?? DOCK_MAX_DESTINATIONS;
  const dock = dockRenders(nav, dockMax) ? items.slice(0, dockEntries(nav, dockMax).length) : [];
  return { items, activeId, openIds, dock };
}
