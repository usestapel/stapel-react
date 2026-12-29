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

type Path = readonly string[];

/** A path as its segments: a trailing slash names the same page. */
const segmentsOf = (path: string): Path => path.split("/").filter(Boolean);

/** Do `page`'s segments from `start` on begin with `address`? */
const holdsAt = (page: Path, address: Path, start: number): boolean =>
  start >= 0 && address.every((segment, i) => page[start + i] === segment);

/** Is this page `entry`'s OWN page? A trailing slash makes no difference.
 *
 * An entry's address is its resolved `linkPath`, absolute (`"/login"`) or
 * relative (`"settings"`). A relative one is compared with the pathname's
 * trailing segments, as a whole: one entry alone does not say where a host
 * mounted it. Which entry is CURRENT, on this page and on the pages beneath
 * it, is {@link findActive}'s answer. */
export function matchesLocation(entry: ResolvedNavEntry, pathname: string): boolean {
  const page = segmentsOf(pathname);
  const own = segmentsOf(entry.linkPath);
  if (entry.linkPath.startsWith("/")) {
    return own.length === page.length && holdsAt(page, own, 0);
  }
  return own.length > 0 && holdsAt(page, own, page.length - own.length);
}

/** Every entry, sections followed by their children, in nav order. */
export function flatten(nav: readonly ResolvedNavEntry[]): readonly ResolvedNavEntry[] {
  return nav.flatMap((entry) => (entry.children ? [entry, ...entry.children] : [entry]));
}

/** Where the nav's relative addresses start. */
export interface NavLocationOptions {
  /**
   * The path the routes behind the RELATIVE entries (`"settings"`) are mounted
   * under, `"/"` included. Known, a relative address follows the same rule as
   * an absolute one. Unknown, it is current on its own page only: "begins with
   * this address" cannot be told from "happens to contain this word".
   */
  readonly mountPath?: string | undefined;
}

/** How an entry's address covers the page. */
interface Match {
  /** It is the page, not only the beginning of its address. */
  readonly page: boolean;
  /** How many segments are matched. */
  readonly length: number;
  /** By the entry's own address, not by where its bare segment may lead. */
  readonly own: boolean;
}

function matchEntry(
  entry: ResolvedNavEntry,
  section: ResolvedNavEntry | undefined,
  page: Path,
  mount: Path | undefined
): Match | undefined {
  const from = (address: Path, own: boolean): Match | undefined => {
    const whole = address.length === page.length;
    // The root begins every address, so it is current on its own page only.
    const reaches = whole || (address.length > 0 && entry.exact !== true);
    return reaches && holdsAt(page, address, 0)
      ? { page: whole, length: address.length, own }
      : undefined;
  };
  const ending = (address: Path, own: boolean): Match | undefined =>
    holdsAt(page, address, page.length - address.length)
      ? { page: true, length: address.length, own }
      : undefined;

  const path = segmentsOf(entry.linkPath);
  if (entry.linkPath.startsWith("/")) return from(path, true);
  if (path.length === 0) return undefined;
  const mounted = (address: Path, own: boolean): Match | undefined =>
    mount === undefined ? ending(address, own) : from([...mount, ...address], own);
  // A submenu path is relative to its section; a child at the section's address
  // (an index child, or one that repeats its path: `sectionPages`) is that page.
  if (section === undefined || entry.index || entry.linkPath === section.linkPath) {
    return mounted(path, true);
  }
  const beneath = [...segmentsOf(section.linkPath), ...path];
  return (
    (section.linkPath.startsWith("/") ? from(beneath, true) : mounted(beneath, true)) ??
    mounted(path, false)
  );
}

/** Is `a` a better answer than `b`: the page itself, then the longer address,
 * then the entry's own address. */
function beats(a: Match, b: Match): boolean {
  if (a.page !== b.page) return a.page;
  if (a.length !== b.length) return a.length > b.length;
  return a.own && !b.own;
}

/** The current entry, and whether the location is its own page. */
export function locateNav(
  nav: readonly ResolvedNavEntry[],
  pathname: string,
  options: NavLocationOptions = {}
): { readonly entry: ResolvedNavEntry; readonly page: boolean } | undefined {
  const page = segmentsOf(pathname);
  const mount = options.mountPath === undefined ? undefined : segmentsOf(options.mountPath);
  let best: { entry: ResolvedNavEntry; match: Match } | undefined;
  const offer = (entry: ResolvedNavEntry, section?: ResolvedNavEntry): void => {
    const match = matchEntry(entry, section, page, mount);
    if (match !== undefined && (best === undefined || beats(match, best.match))) {
      best = { entry, match };
    }
  };
  // Children first: at an address a section shares with its index child, the
  // screen the person is looking at is the child's.
  for (const top of nav) for (const child of top.children ?? []) offer(child, top);
  for (const top of nav) offer(top);
  return best && { entry: best.entry, page: best.match.page };
}

/**
 * The entry the location is on: its own page, or a page beneath it. The
 * longest address wins, by whole segments (`/orders` takes `/orders/123` and
 * not `/orders-archive`); `"/"` and an {@link ResolvedNavEntry.exact} entry
 * take their own page only; a child wins over its section at one address.
 * Pass {@link NavLocationOptions.mountPath} for a nav with relative addresses.
 */
export function findActive(
  nav: readonly ResolvedNavEntry[],
  pathname: string,
  options?: NavLocationOptions
): ResolvedNavEntry | undefined {
  return locateNav(nav, pathname, options)?.entry;
}

/** `aria-current` for the current entry: `page` is a claim about the page
 * itself, `true` marks the current item of a set. */
export type NavAriaCurrent = "page" | "true";

/** Rows gathered under one title; no `titleKey` for rows outside a group. */
interface TitledRows<T> {
  readonly titleKey?: string;
  readonly items: readonly T[];
}

/**
 * Rows in the blocks a menu draws them in. A group stands where its first row
 * does and gathers the later ones; rows between two groups that name none form
 * an untitled block. Every row is in exactly one block.
 */
export function groupRows<T>(
  rows: readonly T[],
  keyOf: (row: T) => string | undefined
): readonly TitledRows<T>[] {
  const blocks: { titleKey?: string; items: T[] }[] = [];
  for (const row of rows) {
    const key = keyOf(row);
    const open = key === undefined ? blocks.slice(-1) : blocks;
    const block = open.find((b) => b.titleKey === key);
    if (block !== undefined) block.items.push(row);
    else blocks.push(key === undefined ? { items: [row] } : { titleKey: key, items: [row] });
  }
  return blocks;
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
  pathname: string,
  options?: NavLocationOptions
): ResolvedNavEntry | undefined {
  const active = findActive(nav, pathname, options);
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
  /** Icon NAME — `resolveNavIcon(icon)` draws the shell's glyph for it.
   * Absent when the entry has none: draw the label alone, or a `LetterGlyph`
   * where the glyph is the whole control. */
  readonly icon?: string;
  /** The current item: the location is its page, or a page beneath it. */
  readonly active: boolean;
  /** `aria-current` for the item's link: `page` on its own page, `true`
   * beneath it, absent on every item that is not {@link active}. */
  readonly ariaCurrent?: NavAriaCurrent;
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

/** Top-level items listed under one title. */
export interface NavModelGroup {
  /** i18n key of the title; absent for items outside every group. */
  readonly titleKey?: string;
  readonly items: readonly NavModelItem[];
}

/** The whole nav for one location. */
export interface NavModel {
  /** The top-level items in nav order. */
  readonly items: readonly NavModelItem[];
  /** The same items in the blocks a menu with titles draws, in order: each
   * item is in exactly one. {@link buildNavModel} always sets it; a nav that
   * declares no group is one untitled block. */
  readonly groups?: readonly NavModelGroup[];
  /** Id of the entry the location is on, if any. */
  readonly activeId: string | undefined;
  /** Ids of the sections holding the active entry, own page included. */
  readonly openIds: readonly string[];
  /** The top-level items a phone dock holds (empty when it would not render). */
  readonly dock: readonly NavModelItem[];
}

export interface NavModelOptions extends NavLocationOptions {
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
  const located = locateNav(nav, pathname, options);
  const activeId = located?.entry.id;
  const section = activeSection(nav, pathname, options);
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
      ...(entry.icon === undefined ? {} : { icon: entry.icon }),
      active: entry.id === activeId,
      ...(entry.id === activeId ? { ariaCurrent: located?.page === true ? "page" : "true" } : {}),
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
  const groups = groupRows(items, (row) => row.entry.groupKey);
  return { items, groups, activeId, openIds, dock };
}
