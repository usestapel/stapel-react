/**
 * Navigation-manifest contract (scripted-fullstack navigation, Phase 1 lib-side
 * core): the shared shape every `@stapel/<module>-react` pair's
 * `src/nav/manifest.ts` exports, and the shape `@stapel/shell-react`'s
 * `resolveNav` consumes. Lives in `@stapel/core` because it is cross-package
 * — the one place every pair and the shell both already depend on.
 *
 * A pair that owns a screen (a `/default` component worth a menu entry —
 * sign-in, settings, a feed) declares ONE OR MORE `NavEntry` values in its
 * own `src/nav/manifest.ts`. `scripts/gen-nav-manifest.mjs` reads those,
 * validates them against this contract, and emits:
 *  - `packages/<pair>/nav-manifest.json` — that pair's own manifest (the
 *    `./nav-manifest` export subpath points here).
 *  - the root `nav-manifest.json` — every wired pair's manifest, combined.
 *
 * `resolveNav` (see `@stapel/shell-react`) is the SINGLE function that turns
 * an array of `PackageNavManifest` (+ a project's override file) into the
 * tree a shell renders. It runs at two call sites with the exact same code:
 * once at scaffold codegen time (baking a default `stapel.nav.json`) and
 * once at runtime in the shipped app (re-applying the project's overrides) —
 * that duality is why this type is a plain, serializable data contract with
 * no React and no I/O.
 */
import type { MandatePrincipal } from "./mandate.js";

/** Where a `NavEntry` renders in the shell's chrome. */
export type NavPlacementLevel = "top" | "submenu";

/**
 * WHO a screen is for — the authorization axis of the nav contract.
 *
 * `requiresAuth` alone could only say "needs a session", and a session is not
 * a mandate: a signed-in guest (`@stapel/core`'s {@link MandatePrincipal})
 * satisfied it, was handed every module's menu entry, and every one of those
 * screens answered 403. One bit cannot express three principals.
 *
 *  - `"public"` — reachable without a mandate: a sign-in screen, a landing, a
 *    meeting joined by link. Note this is about the MANDATE, not the session:
 *    a meeting route is public in this sense while still being entered by an
 *    authenticated person.
 *  - `"member"` — the app shell's own screens, which need a mandate.
 *
 * There is deliberately no third "authenticated but mandate-less" surface:
 * the screen for that principal is the landing, which NAMES their position
 * ("you are signed in as …, and you are not in a workspace") rather than
 * being a hollowed-out shell. Hiding a control teaches nothing — so the axis
 * exists to keep a person away from doors that would refuse them, while the
 * explanation lives on the one surface they do reach.
 */
export type NavSurface = "public" | "member";

/** The route this entry mounts at (react-router v7 shape: a path segment
 * relative to the shell's route tree, plus whether it is that segment's
 * index route). */
export interface NavRoute {
  readonly path: string;
  readonly index?: boolean;
}

/** Which component renders this entry, and where it comes from — a named
 * export off a pair's `/default` subpath (never a default export: the
 * scaffold's codegen imports it by name). */
export interface NavComponentRef {
  /** The named export, e.g. `"AuthPanel"`, `"ProfileSettings"`. */
  readonly export: string;
  /** The pair's subpath this export lives on, e.g. `"default"` for
   * `@stapel/auth-react/default`. */
  readonly subpath: string;
}

/** Where in the shell's chrome an entry is placed. */
export interface NavPlacement {
  readonly level: NavPlacementLevel;
  /** Required when `level === "submenu"` — the `id` of the top-level entry
   * (in the SAME or another pair's manifest) this entry nests under.
   * `resolveNav` degrades gracefully (drops the entry, does not throw) when
   * no entry with this id is present among the installed packages. */
  readonly parentId?: string;
  /**
   * i18n key of the titled group a `"top"` entry is listed under. Entries
   * naming the same key form one group, drawn where its first entry stands in
   * nav order: a group has no address, no order and no declaration of its own.
   * Absent: the entry stands outside every group. Ignored on a submenu entry.
   */
  readonly groupKey?: string;
}

/**
 * One navigable screen a pair contributes to the shell.
 */
export interface NavEntry {
  /** Globally unique across every installed pair's manifest, conventionally
   * `"<module>.<screen>"` (e.g. `"auth.login"`, `"profiles.settings"`). */
  readonly id: string;
  /** i18n key for the menu label — never a string literal (frontend-standard
   * §4.5's i18n discipline applies to nav labels too). */
  readonly labelKey: string;
  /**
   * i18n key for the label a COMPACT chrome uses — a phone dock, a rail, any
   * surface that gives a destination a fixed sliver of a 390px viewport
   * instead of a menu row.
   *
   * Optional, and a compact chrome falls back to {@link labelKey} without it.
   * Declare it when the menu label cannot fit: a five-item dock gives each
   * destination roughly ten characters, and a label written for a menu row
   * ("Post a listing", and its longer Russian translation) ellipsizes to a
   * fragment — a truncated label is a destination a person has to guess at,
   * and a dock is exactly where guessing is worst.
   *
   * A KEY and not a length hint on purpose. Which words survive the cut is a
   * translator's judgement, not an algorithm's: the useful short form of
   * "Post a listing" is the verb, while the useful short form of "My
   * listings" is the noun — and a locale may put those the other way round.
   * No truncation rule finds either, and a shell that measured text would
   * still be choosing WHERE to cut a word it cannot read.
   */
  readonly shortLabelKey?: string;
  /** Icon name (antd icon component name, e.g. `"SettingOutlined"`) —
   * resolved by the shell's icon registry, not imported here (keeps this
   * contract free of any UI-library dependency).
   *
   * Optional. Without one a labelled menu draws the label alone, and a chrome
   * whose control IS the glyph (a rail, a dock) draws the label's first
   * letter. */
  readonly icon?: string;
  readonly route: NavRoute;
  readonly component: NavComponentRef;
  readonly placement: NavPlacement;
  /** Whether this entry shows in the menu out of the box. `false` for
   * redirect targets (e.g. the login screen itself is never a menu item) —
   * `resolveNav`'s override file can still flip it on a per-project basis. */
  readonly menuVisibleDefault: boolean;
  /** Whether the shell's router should gate this route behind an
   * authenticated session before mounting the component.
   *
   * Kept, and still honoured: it is the ALIAS half of {@link surface}
   * (`true` reads as `"member"`, `false` as `"public"`) so every manifest
   * written before the axis existed keeps its meaning. Declare `surface`
   * for anything this cannot say — chiefly a route an authenticated person
   * reaches WITHOUT a mandate. */
  readonly requiresAuth: boolean;
  /** Which principal this screen is for. Optional: omitted, it is derived
   * from `requiresAuth` — see {@link navEntrySurface}, the one place the
   * derivation lives. */
  readonly surface?: NavSurface;
  /** Sort key within its placement level (ascending). Ties break on `id`
   * for a deterministic order. */
  readonly order: number;
  /** The entry is current on its own page only. Default `false`: it is also
   * current on every page beneath it that no longer entry claims. For an entry
   * whose address is a prefix of unrelated pages, such as an app's home. */
  readonly exact?: boolean;
}

/**
 * An entry's effective surface: what it declares, else what `requiresAuth`
 * implies. The single derivation — `resolveNav` and `scripts/
 * gen-nav-manifest.mjs`'s validation both read the axis through here rather
 * than each spelling the fallback out.
 */
export function navEntrySurface(
  entry: Pick<NavEntry, "surface" | "requiresAuth">
): NavSurface {
  return entry.surface ?? (entry.requiresAuth ? "member" : "public");
}

/**
 * May `principal` be shown a `surface`? The whole rule, in one place, for
 * both call sites that need it (`resolveNav`'s menu/route filter, and a
 * host's route guard).
 *
 * Takes a {@link MandatePrincipal} and NOT a `MandateState`, deliberately:
 * `"unresolved"` is not assignable, so a caller holding an unsettled mandate
 * cannot get an answer out of this function at all. They have to render the
 * wait or the error first — which is the point, since the alternative is a
 * menu that silently empties itself whenever the backend hiccups.
 */
export function navSurfaceVisibleTo(
  surface: NavSurface,
  principal: MandatePrincipal
): boolean {
  return surface === "public" || principal === "member";
}

/**
 * The shell slot vocabulary — every named region a chrome may render an
 * embed into. Global and chrome-free on purpose: a pair declares against it
 * without depending on any chrome, and `@stapel/shell-react`'s
 * `SHELL_TEMPLATES` says which template renders which of these.
 *
 * Capacity one: `topbar.center`, `browsebar`, `footer`. `page.actions` is the
 * one PAGE slot: no chrome renders it, the page a {@link NavEmbed.scope}
 * names does (e.g. `@stapel/listings-react`'s `ListingDetailPane`), handing
 * each embed its route params through {@link NavEmbed.routeProps}.
 */
export const SHELL_SLOT_IDS = [
  "topbar.start",
  "topbar.center",
  "topbar.end",
  "sidenav.head",
  "sidenav.foot",
  "sheet.foot",
  "bottombar",
  "browsebar",
  "footer",
  "page.actions",
] as const;

/** One id out of {@link SHELL_SLOT_IDS}. */
export type ShellSlotId = (typeof SHELL_SLOT_IDS)[number];

/** Who sees an embed: `member` only inside the gated shell, `public` only
 * outside it, `any` both. */
export type NavEmbedSurface = "public" | "member" | "any";

/** The width rungs an embed may be limited to. */
export type NavBreakpoint = "phone" | "tablet" | "desktop";

/**
 * One chrome-shaped component a pair offers to a shell slot — a bell, a
 * switcher, a search field. Declared as `navEmbeds` in the pair's
 * `src/nav/manifest.ts`; `scripts/gen-nav-manifest.mjs` validates it and
 * carries it under `embeds`. The scaffold, not the pair, decides which
 * offered embeds a project renders.
 */
export interface NavEmbed {
  /** Globally unique across installed pairs, `"<module>.<thing>"`
   * (`^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$`). */
  readonly id: string;
  readonly slot: ShellSlotId;
  /** The named export rendered in the slot. It takes no required props
   * beyond {@link props} and, when {@link opens} is set, `onOpen`. */
  readonly component: NavComponentRef;
  /** Ascending within the slot; ties break on `id`. */
  readonly order: number;
  /** Omitted reads as `"any"`. */
  readonly surface?: NavEmbedSurface;
  /** Omitted means every width. */
  readonly breakpoints?: readonly NavBreakpoint[];
  /** Static scalar props the container passes verbatim. */
  readonly props?: Readonly<Record<string, string | number | boolean>>;
  /** A `NavEntry` id this embed opens: the container passes `onOpen`
   * navigating to that entry's path. */
  readonly opens?: string;
  /**
   * The page this embed belongs to. Required for `page.actions` (a page slot
   * means nothing without the page) and refused on every chrome slot, which
   * renders on every page. An embed whose scoped entry no installed pair
   * declares is dropped by the scaffold.
   */
  readonly scope?: NavEmbedScope;
  /**
   * Props read from the scoped page's route, `{ <prop>: <route param> }`:
   * `{ purchasableKey: "id" }` on `listings.detail` (`/l/:id`) hands the
   * listing id to the embed as `purchasableKey`. Every value must be a
   * `:param` of the scoped entry's path; requires {@link scope}. See
   * {@link resolveEmbedProps}.
   */
  readonly routeProps?: Readonly<Record<string, string>>;
}

/** Where a page-slot embed renders: the page of one `NavEntry`. */
export interface NavEmbedScope {
  readonly navEntry: string;
}

/** A page's route params as the page hands them to its page-slot embeds
 * (`{ id: "42" }` for `/l/42`). */
export type NavRouteParams = Readonly<Record<string, string | undefined>>;

/** Props an embed renders with: its static props plus its route props. */
export type NavEmbedProps = Readonly<Record<string, string | number | boolean>>;

/**
 * The props one embed renders with on a page: {@link NavEmbed.props} plus
 * each {@link NavEmbed.routeProps} entry read from `params`. Returns `null`
 * when a mapped param is absent or empty, so the caller renders nothing
 * rather than a control bound to no record.
 */
export function resolveEmbedProps(
  embed: Pick<NavEmbed, "props" | "routeProps">,
  params: NavRouteParams
): NavEmbedProps | null {
  const out: Record<string, string | number | boolean> = { ...(embed.props ?? {}) };
  for (const [prop, param] of Object.entries(embed.routeProps ?? {})) {
    const value = params[param];
    if (value === undefined || value === "") return null;
    out[prop] = value;
  }
  return out;
}

/**
 * The embeds `navEntry`'s page renders into `slot`, in render order
 * (`order`, then `id`). Only scoped embeds qualify: an unscoped one belongs
 * to a chrome slot, not to a page.
 */
export function embedsForPage(
  embeds: readonly NavEmbed[],
  navEntry: string,
  slot: ShellSlotId = "page.actions"
): NavEmbed[] {
  return embeds
    .filter((e) => e.slot === slot && e.scope?.navEntry === navEntry)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** A single package's contribution to the nav tree — what
 * `src/nav/manifest.ts` exports, and what `packages/<pair>/nav-manifest.json`
 * (the `./nav-manifest` export subpath) serializes. */
export interface PackageNavManifest {
  /** The npm package name, e.g. `"@stapel/auth-react"`. */
  readonly package: string;
  readonly version: string;
  readonly entries: readonly NavEntry[];
  /** The shell slots this pair can embed into. Absent (never `[]`) when the
   * pair offers none. */
  readonly embeds?: readonly NavEmbed[];
}
