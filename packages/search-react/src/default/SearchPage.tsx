/**
 * `<SearchPage>` — the composed screen the nav manifest points at: the query
 * box, the filters, the sort and the results.
 *
 * It composes the panes and owns NO state of its own. The URL is the state,
 * and it arrives through the `adapter` prop — which is where a host hands in
 * `useRouterSearchParams()` from `@stapel/search-react/router`, or its own
 * binding. The page does not reach for a router, so the same component renders
 * under react-router, under a Next.js app router, and in a test with a plain
 * `URLSearchParams`.
 *
 * The seams a storefront fills: `renderCard` (a `<ListingCard>`),
 * `categoryFeatures` (from categories-react, for facet labels and range rows),
 * `renderCategoryFilter` / `renderGeoFilter` (controls other pairs own),
 * `footer` (the container's own chrome), `filtersHeader`, `resultsHeader` and
 * `resultsHeading`. None of them is optional behaviour in disguise — every one
 * has a working default or a visible placeholder.
 *
 * ── The screen could not start a search ───────────────────────────────────
 *
 * Until this release the page rendered filters, sort and results and NO query
 * box: `q` reached the state only from the address bar, and `setText` had zero
 * callers in the repository. A scaffolded app therefore had a search route and
 * no way to search (audit S-1). `<SearchBox>` is now the first thing on the
 * page — and it is exported, so a container that puts the real box in its
 * header can pass `searchBox={false}` and keep exactly one.
 *
 * ── On a phone the filters are a sheet ────────────────────────────────────
 *
 * The filter column was `xs={24}`: on a 390px screen the entire panel stacked
 * ABOVE the results, so a person scrolled past every facet to reach the first
 * card (§83(b), audit S-6). Below the tablet breakpoint the panel now lives
 * behind a "Filters (N)" button and opens as a bottom sheet through the shared
 * `SkinDialog`, with the count of what is applied on the button itself.
 *
 * ── Where the search opens, and what it calls the place ───────────────────
 *
 * `geoOffer` is a place this search COULD be narrowed to — the visitor's own
 * position, as the host resolved it — and `geoLabel` says what the place a
 * search is ALREADY narrowed to is CALLED. Both are the host's to resolve:
 * this page has a `lat` and a `lon` in its query string and no way on earth to
 * turn them into "Berlin Mitte", which is exactly why it must not print them.
 * A search package that grew a geocoder to say a nicer sentence would have
 * taken on the whole of `geo-react` to avoid one bad line.
 *
 * The offer is never applied on the page's own initiative: it is drawn as a
 * button on the location row, and pressing it is the person's word. See
 * {@link SearchStateProviderProps.geoOffer} for the defect that shape closes.
 *
 * ── The filter column is laid out only when there is something in it ──────
 *
 * `Col md={7}` was unconditional, and on a deployment whose search plan
 * declares no facets that spent a quarter of every results page — `/s`, every
 * category page, every seller page — on an empty-state illustration saying
 * "no filters for this search". Saying it once is honest; reserving a column
 * for it on every screen is not a message, it is a hole. The page asks the
 * facet bag what it has (`useFacetPanel`) and gives the results the whole
 * width when the answer is nothing AND no other filter control has anything
 * to show. Note which way the test runs: the column stays for `loading` and
 * for `failed`, because a panel that has not answered yet is not a panel with
 * nothing in it, and a layout that reflowed underneath a person mid-load would
 * be worse than the hole.
 */
import { useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { Button, Flex } from "antd";
import { SkinDialog, SkinTheme, useDialogSurface } from "@stapel/tokens-antd/skin";
import { useT, useTPlural } from "@stapel/core";
import { breakpoints, spacing } from "@stapel/tokens";
import type { FeatureDef } from "@stapel/attributes-react";
import { SearchStateProvider, useSearchState } from "../headless/SearchStateProvider.js";
import type { SearchParamsAdapter } from "../headless/SearchStateProvider.js";
import { useFacetPanel } from "../headless/FacetPanel.js";
import type { FacetLabelResolver } from "../headless/useFacetLabels.js";
import { useAppliedCount } from "../headless/useAppliedCount.js";
import type { ParseSearchStateOptions } from "../state/urlState.js";
import type { SearchGeo } from "../api/types.js";
import { buildRangeGroups } from "../state/ranges.js";
import { SEARCH_I18N_KEYS } from "../i18n/keys.js";
import { useRailFits } from "./railFit.js";
import {
  RAIL_SCROLLBAR_CLASS,
  RAIL_STYLE_HREF,
  railScrollbarCss,
} from "./scrollbar.js";
import { FacetPanelPane } from "./FacetPanelPane.js";
import type {
  CategoryFilterSlotProps,
  FacetPanelPaneProps,
  GeoFilterSlotProps,
  SearchRailSurface,
} from "./FacetPanelPane.js";
import { FilterChips } from "./FilterChips.js";
import { LocationSummaryLine } from "./LocationSummaryLine.js";
import { PageSizeSelect } from "./PageSizeSelect.js";
import { SearchBox } from "./SearchBox.js";
import type {
  OtherCategoryHrefResolver,
  OtherCategoryNamer,
} from "./OtherCategoriesLine.js";
import { SearchResultsPane } from "./SearchResultsPane.js";
import type {
  ResultsColumns,
  SearchCardSkeletonRenderer,
  SearchEmptyRenderer,
  SearchResultsWrapper,
  SearchToolbarPin,
} from "./SearchResultsPane.js";
import { SortSelect } from "./SortSelect.js";
import { SEARCH_BUILTIN_VIEWS, ViewSwitch, resolveView } from "./ViewSwitch.js";
import type { SearchView } from "./ViewSwitch.js";
import type { DegradationNoticeVariant } from "./DegradationNotice.js";
import type { SearchCardRenderer } from "./SearchResultCard.js";
import { UrlIssueNotice } from "./UrlIssueNotice.js";
import type { ThemeModeProp } from "./types.js";

/** Where the filters live: beside the results, or behind a button in a sheet. */
export type SearchFiltersLayout = "column" | "sheet";

/**
 * WHY the filter sheet's open state moved — handed to `onFiltersOpenChange`
 * beside the new value.
 *
 * A host that only mirrors the boolean can ignore it. A host that ACTS on the
 * close cannot: "the person pressed Show results" and "the person swiped the
 * sheet away" are the same `false` and not the same event, and a container
 * that logs one as the other reports an intent nobody had.
 *
 *  - `open` — the sheet was asked for (the all-filters chip, the location
 *    row's door).
 *  - `apply` — the footer's "Show N results" committed and closed it.
 *  - `dismiss` — the dialog itself closed: the X, the scrim, Escape.
 *  - `consumer` — the host closed it through `filtersHeader`'s `closeFilters`.
 */
export type SearchFiltersOpenReason = "open" | "apply" | "dismiss" | "consumer";

/** What `filtersHeader` is handed when a host passes a function. */
export interface SearchFiltersHeaderSlotProps {
  /**
   * Shut the sheet, with the reason `"consumer"`.
   *
   * This is the whole point of the callback form: a control in this slot that
   * NAVIGATES on a press (a partition or axis chip that changes the route)
   * has to close the sheet on that same press, or the next page opens under a
   * drawer that is still up. Without it a host had to lift the open state out
   * of the page — which it could not, because the page only offered
   * `defaultFiltersOpen`.
   *
   * Harmless in the column layout, where there is no sheet to shut: the page
   * still reports the change, and nothing moves on screen.
   */
  readonly closeFilters: () => void;
  /** Is the sheet open around this header right now. */
  readonly open: boolean;
}

/**
 * The `filtersHeader` slot: a node, or a function told the sheet's state.
 *
 * The node form is what it has always been. The function form exists so a
 * header can close the sheet it is inside without the host owning the open
 * state — see {@link SearchFiltersHeaderSlotProps.closeFilters}.
 */
export type SearchFiltersHeader =
  | ReactNode
  | ((slot: SearchFiltersHeaderSlotProps) => ReactNode);

/**
 * WHERE the filter rail earns its 280px, when the token `tablet` edge is the
 * wrong place to draw it.
 *
 * The default is `useDialogSurface()`, i.e. the same `tablet` breakpoint the
 * bottom sheet is decided by — one rule, one source, and no third opinion
 * about where a phone ends. That is right for a dialog and often wrong for
 * THIS layout: at 768px the rail takes 280 of the window and leaves the
 * results a 470px column, one card wide, which is worse than the sheet the
 * page just stopped drawing. A storefront whose cards want two columns beside
 * the rail says `railFrom={1024}` and gets the sheet below it.
 *
 * A width in CSS pixels, compared against the VIEWPORT — deliberately, and for
 * the same reason `useDialogSurface` may: below the threshold the filters are
 * a bottom sheet anchored to the viewport's edges, and there is no element
 * whose width could be the right input to that decision. Above it the rail is
 * an ordinary column and everything inside it measures its own box again.
 */
export type SearchRailFrom = number;

/**
 * Is the viewport at least this wide right now?
 *
 * `useSyncExternalStore` over one live `matchMedia` handle, the shape
 * `useDialogSurface` uses, so the FIRST client render already has the answer:
 * an effect-based hook would paint the sheet arm on a desktop for one frame
 * and swap it for the rail. `null` when there is nothing to ask — no
 * threshold given, or no DOM (SSR) — and the caller falls back to the shared
 * dialog-surface rule.
 */
function useWiderThan(px: number | undefined): boolean | null {
  const query = px === undefined ? null : `(min-width: ${String(px)}px)`;
  return useSyncExternalStore(
    (onChange: () => void) => {
      if (query === null) return () => undefined;
      const list = matchMediaFor(query);
      if (list === null) return () => undefined;
      list.addEventListener("change", onChange);
      return () => {
        list.removeEventListener("change", onChange);
      };
    },
    () => {
      if (query === null) return null;
      const list = matchMediaFor(query);
      return list === null ? null : list.matches;
    },
    () => null
  );
}

/**
 * The `MediaQueryList` for one query, made once per query string.
 *
 * `useSyncExternalStore` calls its snapshot on every render, so building a
 * fresh live query object each time would ask the platform to parse the same
 * media text on every pass — the cost `useDialogSurface`'s own cache exists to
 * avoid. Keyed on the `matchMedia` function too, so a test that installs its
 * own is never answered by the previous one's handle.
 */
const mediaCache = new Map<string, MediaQueryList>();
let cachedMatchMedia: typeof window.matchMedia | null = null;

function matchMediaFor(query: string): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  if (cachedMatchMedia !== window.matchMedia) {
    cachedMatchMedia = window.matchMedia;
    mediaCache.clear();
  }
  const cached = mediaCache.get(query);
  if (cached !== undefined) return cached;
  const made = window.matchMedia(query);
  mediaCache.set(query, made);
  return made;
}

/**
 * The desktop filter rail's width.
 *
 * A rail, not a half-page. `Col md={7}` gave the panel a SHARE of the page, so
 * on a wide screen the filters grew with it — the visual pass measured 570 of
 * 1280px (45%) spent on the controls that narrow a list, next to the list they
 * narrow. Filters are a fixed instrument: a checkbox column needs the width of
 * its longest label and nothing more, and every pixel past that comes out of
 * the results. 280px is that width at the default type step, and it is the
 * same panel the phone sheet draws — one component, two frames.
 */
export const FILTERS_RAIL_WIDTH = 280;

/**
 * The rail: fixed width, never squeezed, never grown — and STICKY.
 *
 * A catalogue page is thirty cards long and the filters are at the top of it,
 * so by the fourth row of results the controls that narrow the list are a
 * screenful above the list they narrow: the only way to change a filter after
 * scrolling was to scroll back. The rail now stays put while the results move
 * under it, and scrolls INTERNALLY when its own content is taller than the
 * window (`overflowY: auto` + a viewport-height cap), which is the one place a
 * viewport measure is right — the sticky box's height IS the window's.
 *
 * `alignSelf: flex-start` is load-bearing: a flex child stretches to the row's
 * height by default, and a stretched box has nothing to stick to.
 */
/** The class the rail's own geometry and scrollbar rules are hung on. */
export const RAIL_CLASS = "stapel-search-rail";

/**
 * The skin's scrollbar, which is no longer only the RAIL's — the dictionary
 * facet inside the panel is a scroll port too, and it kept the platform's bar
 * painted over its count column. The rule set, the class, the `href` and the
 * track's width now live in `./scrollbar.ts` so both ports mount one hoisted
 * sheet; they are re-exported here unchanged because they are this package's
 * published surface.
 */
export {
  RAIL_SCROLLBAR_CLASS,
  RAIL_SCROLLBAR_WIDTH,
  RAIL_STYLE_HREF,
  railScrollbarCss,
} from "./scrollbar.js";

/** Whose scrollbar the rail's own scroll port draws — see
 * {@link SearchPageProps.railScrollbar}. */
export type SearchRailScrollbar = "styled" | "system";

/** WHAT SCROLLS when the filters are longer than the window — see
 * {@link SearchPageProps.railScroll}. */
export type SearchRailScroll = "internal" | "page";

const RAIL: CSSProperties = {
  flex: `0 0 ${String(FILTERS_RAIL_WIDTH)}px`,
  // Both bounds, not just the upper one. `flex-shrink: 0` already holds the
  // column at its basis in this row, but the panel is handed to hosts and to
  // the sheet as well, and a filter column that can be squeezed is how the
  // word "Filters" ended up laid out down its left edge (defect C14). The
  // width is a property of the instrument, so it is stated as one.
  minWidth: FILTERS_RAIL_WIDTH,
  maxWidth: FILTERS_RAIL_WIDTH,
  position: "sticky",
  top: 0,
  alignSelf: "flex-start",
  maxHeight: "100dvh",
  overflowY: "auto",
  overscrollBehavior: "contain",
  // The gutter is the rail's, whichever bar draws in it: reserved here so the
  // panel's right edge does not move when the thumb arrives. The bar's own
  // width and colour are the skin's and live in `railScrollbarCss` — a rule
  // set, not an inline pair, because a thumb that appears on hover cannot be
  // said in a style attribute.
  scrollbarGutter: "stable",
  // Room for the focus ring of the last control against the scroll edge.
  paddingBlockEnd: spacing[2],
};

/**
 * The rail that is NOT a scroll port — `railScroll="page"`.
 *
 * The column, and nothing that makes it a container: no `overflow-y`, no
 * height cap, no scroll gutter, no `overscroll-behavior`. What decides
 * `position` is not written here but MEASURED — see {@link railStyle} and
 * `useRailFits`.
 */
const RAIL_IN_PAGE: CSSProperties = {
  flex: `0 0 ${String(FILTERS_RAIL_WIDTH)}px`,
  minWidth: FILTERS_RAIL_WIDTH,
  maxWidth: FILTERS_RAIL_WIDTH,
  // Load-bearing in both arms: a flex child stretches to the row's height by
  // default, and a stretched box has nothing to stick to.
  alignSelf: "flex-start",
  paddingBlockEnd: spacing[2],
};

/**
 * The rail with a host's own offset under it.
 *
 * Under the default `"internal"` arm, `top` and the height cap move TOGETHER,
 * and that is the whole reason this is a function rather than one property: a
 * rail pushed 64px down the window whose cap is still `100dvh` ends 64px past
 * the foot of the screen, so its last control is unreachable — the internal
 * scroll has scrolled past the window.
 *
 * Under `"page"` there is no cap and no port. The rail is sticky WHILE IT
 * FITS (`fits`, measured by `useRailFits`) and static when it does not, since
 * a stuck box taller than the window is cut off at the foot of the screen with
 * no scroll of its own to reveal the rest. The offset is written twice on
 * purpose: as `top`, which is what sticky uses, and as `scroll-margin-top`,
 * which is the one property that MEANS "this much of the top of the scrollport
 * is covered" and which the engine resolves to pixels for the fit test to read
 * back.
 *
 * A number is pixels; a string is taken as written, so
 * `railTop="var(--stapel-header-height)"` reads the height `<PublicShell>`
 * publishes instead of restating it.
 */
export function railStyle(
  top: number | string | undefined,
  scroll: SearchRailScroll = "internal",
  fits = false
): CSSProperties {
  if (scroll === "page") {
    const offset = top ?? 0;
    return {
      ...RAIL_IN_PAGE,
      scrollMarginTop: offset,
      ...(fits ? { position: "sticky", top: offset } : { position: "static" }),
    };
  }
  if (top === undefined) return RAIL;
  const offset = typeof top === "number" ? `${String(top)}px` : top;
  return { ...RAIL, top, maxHeight: `calc(100dvh - ${offset})` };
}

/** The results take what is left. `minWidth: 0` so a long word inside a card
 * cannot push the grid wider than its column. */
const RESULTS_COLUMN: CSSProperties = { flex: "1 1 auto", minWidth: 0 };

/** A wrapper that names a slot without occupying one — see `resultsHeader`. */
const CONTENTS_BOX: CSSProperties = { display: "contents" };

/* ── THE RHYTHM: ONE GAP BETWEEN BLOCKS, SAID ONCE ─────────────────────────
 *
 * This page is an assembly of BLOCKS — the query box, the breadcrumb, the
 * location row, the header band, the applied chips, the columns — and every
 * gap between two of them used to be `spacing[4]` on the root plus whatever
 * outer margin the block itself happened to carry. Sixteen pixels is what a
 * form's fields are spaced by, not what a page's sections are: on the walked
 * storefront the blocks read as one undifferentiated column, and the owner's
 * word for it was that everything is stuck together.
 *
 * The gap is now ONE PAIR of custom properties, declared as a usage and not as
 * a definition — `var(--stapel-block-gap, 32px)`. That is the whole point of
 * the shape: a host (or a container's own stylesheet, or a brand) sets the
 * property anywhere above this page and every block on it moves together,
 * while a host that sets nothing gets the design system's own spacing step.
 *
 * The compact value is for a COARSE POINTER or a narrow window, in one query
 * with two arms: a phone has less height to spend on air, and a tablet held in
 * a hand is a phone for this purpose whatever its width says.
 *
 * The names are the pair's published contract, which is why they are exported:
 * `categories-react`'s pages declare the same two, so a storefront that tunes
 * the rhythm tunes BOTH pairs with one declaration.
 */

/** The custom property every block gap on this page reads. */
export const BLOCK_GAP_VAR = "--stapel-block-gap";

/** Its coarse-pointer / narrow-window twin. */
export const BLOCK_GAP_COMPACT_VAR = "--stapel-block-gap-compact";

/** The class the rhythm's rules are hung on. */
export const BLOCK_RHYTHM_CLASS = "stapel-block-rhythm";

/** The `href` the hoisted rhythm sheet is deduplicated by. */
export const BLOCK_RHYTHM_STYLE_HREF = "stapel-block-rhythm";

/** Where the page's block gap comes from — see
 * {@link SearchPageProps.blockRhythm}. */
export type SearchBlockRhythm = "token" | "legacy";

/**
 * The rhythm's rule set.
 *
 * Three rules, and the third is half of the fix: `margin-block: 0` on every
 * direct child. A gap only governs the space a container puts BETWEEN its
 * children — a block that also carries its own top or bottom margin adds to it
 * and the spacing stops being one number, which is exactly how a page ends up
 * with four different distances nobody chose.
 *
 * A sheet rather than inline styles because the compact arm is a media query
 * and the reset addresses children this component does not own.
 */
export function blockRhythmCss(): string {
  const block = `.${BLOCK_RHYTHM_CLASS}`;
  const narrow = `(max-width:${String(breakpoints.tablet - 1)}px)`;
  return [
    `${block}{gap:var(${BLOCK_GAP_VAR},${String(spacing[6])}px)}`,
    `@media (pointer:coarse),${narrow}{` +
      `${block}{gap:var(${BLOCK_GAP_COMPACT_VAR},${String(spacing[5])}px)}}`,
    // A block's own outer margin is a second opinion about the same distance.
    `${block}>*{margin-block:0}`,
  ].join("\n");
}

export interface SearchPageProps extends ThemeModeProp, ParseSearchStateOptions {
  /** The URL binding. `useRouterSearchParams()` from `./router` is the
   * react-router one. */
  readonly adapter: SearchParamsAdapter;
  readonly renderCard?: SearchCardRenderer;
  /** The placeholder for {@link renderCard}'s card while the results load. See
   * {@link SearchResultsPaneProps.renderCardSkeleton}. */
  readonly renderCardSkeleton?: SearchCardSkeletonRenderer;
  /** The whole empty state of the results, in place of the built-in one. See
   * {@link SearchResultsPaneProps.renderEmpty}. */
  readonly renderEmpty?: SearchEmptyRenderer;
  readonly categoryFeatures?: readonly FeatureDef[];
  /**
   * The schema is ON ITS WAY — the third state `categoryFeatures` does not
   * have. Handed straight to the filter panel, which holds the box it already
   * reserves rather than drawing a rail it is about to re-shape and re-order.
   * See {@link FacetPanelPaneProps.categoryFeaturesPending} for what was
   * measured without it (p41).
   */
  readonly categoryFeaturesPending?: boolean;
  readonly locale?: string;
  /**
   * Name the facet values neither the answer nor the category schema names —
   * see {@link FacetLabelResolver}.
   *
   * Set once here and it reaches BOTH filter surfaces, the desktop panel and
   * the phone chip row, the same way `geoLabel` does. It is the seam a
   * `ref_select` facet needs: its config carries a pointer to a vocabulary and
   * no option table, the vocabulary is a service this pair does not talk to,
   * and a server older than stapel-search 0.4.0 sends no `facet_labels` to
   * cover for it — so without this the chips print `apple` and `128-gb`.
   */
  readonly resolveFacetLabels?: FacetLabelResolver;
  /** Render the query box at the top. `false` for a container whose HEADER
   * already mounts `<SearchBox>` — one box per screen, not two. */
  readonly searchBox?: boolean;
  /** BCP-47 tags this deployment indexes, for the language filter. */
  readonly languages?: readonly string[];
  /**
   * The catalogue picker slot — see {@link FacetPanelPaneProps}.
   *
   * It reaches TWO surfaces: the filter panel's category row, and — on the
   * phone — the LEADING chip of the filter row, which opens the same control
   * in the same kind of sheet as every other chip. The owner's navigation
   * model chooses levels 1-2 from tiles and everything deeper as a
   * characteristic, and on a result list that is what a chip is.
   */
  readonly renderCategoryFilter?: (slot: CategoryFilterSlotProps) => ReactNode;
  /**
   * Draw the "Category" pane in the filter panel at all. Default `true`.
   *
   * `false` removes it entirely — see
   * {@link FacetPanelPaneProps.categoryFilter}. The page passes it on and
   * stops counting the category as a reason to keep the filter column open,
   * so a leaf whose only other filter is a price does not get a column
   * containing one pane the surface asked not to draw.
   */
  readonly categoryFilter?: boolean;
  /**
   * What the current category is CALLED — the chip's own text. The pair holds
   * a path of slugs and no way to turn one into a catalogue name; absent, the
   * chip states the path's last segment. See
   * {@link FilterChipsOpenerProps.categoryLabel}.
   */
  readonly categoryLabel?: ReactNode;
  /** The location control slot (`geo-react`). */
  readonly renderGeoFilter?: (slot: GeoFilterSlotProps) => ReactNode;
  /**
   * What the current location is CALLED, in words — set once here and it
   * reaches both filter surfaces, the desktop panel and the phone chip row.
   * See {@link FacetPanelPaneProps.geoLabel}: this page never prints a
   * coordinate, with or without it.
   */
  readonly geoLabel?: ReactNode;
  /**
   * The partition control, drawn at the top of the filter panel — see
   * {@link FacetPanelPaneProps.partition}.
   */
  readonly partition?: ReactNode;
  /** Facet slugs pinned above every other group — see
   * {@link FacetPanelPaneProps.pinnedFacets}. */
  readonly pinnedFacets?: readonly string[];
  /** Which facet groups open on load, by slug — see
   * {@link FacetPanelPaneProps.openFacetGroups}. Absent keeps the pane's own
   * "first N counted groups". */
  readonly openFacetGroups?: readonly string[];
  /**
   * How a DICTIONARY group is drawn — see
   * {@link FacetPanelPaneProps.dictionaryMode}.
   *
   * Defaulted PER LAYOUT rather than left to the panel's own default, because
   * the two frames want opposite shapes and only this component knows which
   * one it is drawing: the desktop rail gets `"inline"` — the box that finds
   * a value with the values under it — and the phone sheet gets `"sheet"`, a
   * trigger row opening a nested picker with a search box, a recommended band
   * and the rest.
   *
   * THE RAIL'S DEFAULT WAS `"field"` and is not any more. A select-shaped
   * field reading "Any" that has to be pressed before anything can be typed
   * puts one press between a reader and every dictionary axis on the page,
   * and the reference classified puts none there: its make axis is a box
   * captioned "enter a name" with the popular values listed under it, open
   * from the first frame (founder's read of the live site, 2026-09-13). The
   * argument the old default was written under — that a 418-value vocabulary
   * held open is the whole column — is answered by the fold the inline body
   * already has: it shows `visibleOptions` values and then "Show all (N)".
   *
   * The phone default was `"inline"` before it was `"sheet"`, which drew the
   * axis as a wall of checkboxes while the COMPOSER's picker for the very
   * same vocabulary was a trigger and a sheet. Set it to override both;
   * `"field"` is still there for a host that wants the old closed face.
   */
  readonly dictionaryMode?: "field" | "inline" | "sheet";
  /**
   * How many groups the rail draws before the rest fold behind "All filters"
   * — see {@link FacetPanelPaneProps.visibleGroups}.
   *
   * Defaulted PER LAYOUT, the same reasoning as `dictionaryMode`: 16 in the
   * desktop COLUMN, where the rail sits on screen the whole time and the tail
   * is a genuine scroll away; 8 in the phone SHEET, which is already a modal
   * a person paid a tap to open — folding its tail behind a second control
   * saves less than folding a column's does. Set it to override either.
   */
  readonly visibleGroups?: number | null;
  /**
   * The filter panel's footer — what the filters DID (the live count) and the
   * way out of them — see {@link FacetPanelPaneProps.footerBar}.
   *
   * Defaulted PER LAYOUT: `"static"` in the desktop COLUMN (the rail scrolls
   * with the page, and a bar pinned to the port's floor sat on top of the last
   * groups), and none in the phone SHEET, whose own "Show N results" footer is
   * already the count AND the exit.
   *
   * It is a PROP because it could not be reached any other way: the bar writes
   * its own `display` inline, so a host stylesheet cannot suppress it without
   * `!important`, and this page hard-coded the column's value. A surface that
   * draws its own count under the rail passes `false`; one that wants the bar
   * inside the sheet as well passes `"sticky"`.
   */
  readonly footerBar?: FacetPanelPaneProps["footerBar"];
  /** Print the engine's list of uncounted facet slugs in the filter panel.
   * Default `false` — see {@link FacetPanelPaneProps.skippedNotice}. */
  readonly skippedNotice?: boolean;
  /**
   * A location this search could be narrowed to, OFFERED to the visitor — see
   * {@link SearchStateProviderProps.geoOffer} for why it is an offer and not a
   * default, and for the defect that distinction closes.
   *
   * The host resolves the position; this page does not know what a map or a
   * geocoder is and must not learn. A browser prompt (`usePermission`
   * + `geolocation`) or the server's IP guess both arrive here as the same two
   * numbers. Nothing is applied until the person presses the offer, and
   * `geoOfferLabel` is what the button calls the place.
   */
  readonly geoOffer?: SearchGeo | undefined;
  /** Container chrome under the results — e.g. the ranking-disclosure link. */
  readonly footer?: ReactNode;
  /**
   * Rendered at the TOP of the filter column, above everything else.
   *
   * The slot exists for a filter this pair cannot ship and has no named seam
   * for. Whatever a host renders here reads and writes the same URL state as
   * the facets beside it (`useSearchState()`), so it is a filter in every
   * sense that matters and not a decoration bolted on top.
   *
   * A FUNCTION is handed `{ closeFilters, open }` — for a header whose own
   * control navigates away, which on a phone has to take the sheet down with
   * it. See {@link SearchFiltersHeaderSlotProps}.
   */
  readonly filtersHeader?: SearchFiltersHeader;
  /**
   * The block-size that slot will END UP at, declared before it has anything
   * in it — a number in CSS pixels or any length (`"96px"`, `"6rem"`).
   *
   * For the host whose header is a SEPARATE read from the search: a category
   * page's partition row is two chained catalogue requests behind the answer,
   * so the rail draws its groups first and the row drops in over them a beat
   * later, pushing every filter under it down (p41). The band is in flow from
   * the first frame with this set — an empty box of the right height, then the
   * control inside it — and the pair never guesses the number, because the
   * height of a control it does not own is not the pair's to know.
   *
   * A FLOOR, like every other reservation here: a header taller than the
   * declared number still takes the room it needs.
   */
  readonly filtersHeaderReserve?: number | string;
  /**
   * The row ABOVE the chips and the results — where `<LocationSummaryLine>`
   * goes on the phone SERP.
   *
   * A NEW slot rather than a reuse, and the existing four were each checked
   * first: `filtersHeader` is inside the filter panel (it is a filter, and on
   * a phone it is behind the sheet, which is precisely where a location
   * summary must NOT be); `breadcrumb` renders in the right place but names a
   * walk up the CATEGORY tree, and a host wanting a trail AND a location row
   * would have to choose; `resultsHeading` and the pane's `toolbar` are inside
   * the results pane, below the chips. Nothing sat between "the search box"
   * and "the filters", and that gap is exactly the ref's location row.
   *
   * It is rendered in the page's vertical stack, so it spans the full width in
   * BOTH layouts — above the chip row on a phone, above the two columns on a
   * desktop. That is deliberate: whatever states where a search is looking
   * describes the whole page, not the results column of it.
   */
  readonly resultsHeader?: ReactNode;
  /**
   * The top of the RESULTS COLUMN, above the toolbar and the heading row.
   *
   * The fifth slot, and the four before it were each checked first:
   * `resultsHeader` spans the whole page (both columns on a desktop), which is
   * right for a location row and wrong for anything that belongs over the list
   * — a category's own description, a promoted band, a "12 new since
   * yesterday" line all describe the RESULTS and would otherwise sit over the
   * filter rail as well; `breadcrumb` is a walk up the category tree and
   * renders above the heading; `resultsHeading` is the caption itself; the
   * pane's `toolbar` is the row of controls this slot sits above.
   *
   * Rendered inside the column in BOTH layouts, so on a phone it is above the
   * sort row and on a desktop it is above the sort row of the results column
   * only.
   */
  readonly resultsLead?: ReactNode;
  /**
   * Draw the APPLIED filter row in the results header — one chip per applied
   * value and per applied range, each of which removes it
   * (`<FilterChips mode="applied">`).
   *
   * `"desktop"` is the shape this exists for: where the rail is on screen a
   * choice otherwise leaves no trace above the results and dropping one of
   * two constraints means hunting its button back down the column, while on
   * the phone the opener row below already states every applied filter on its
   * own chips. `true` draws it in both layouts; omitted, nothing changes.
   *
   * It renders itself away when nothing is applied, so a host never has to
   * ask.
   */
  readonly appliedChips?: boolean | "desktop";
  /**
   * Draw "Search in other categories: Cars 12 · Buses 3 · …" above the
   * results — one line, from the SAME response the cards came from.
   *
   * It replaces the shape a storefront had built by hand: a full-width block
   * of one row per category, fetched from `/suggest` after the page had
   * settled and pushing everything below it when it landed. Here the rows are
   * `facet_meta.categories`, which the answer already carried, so with results
   * on screen the line costs no request and cannot arrive late. Only an EMPTY
   * result set asks `/suggest`, into a slot whose height is reserved from the
   * first frame.
   *
   * Opt-in, and `categoryName` is what makes it useful: the pair holds id
   * paths and no catalogue — see {@link OtherCategoriesLineProps.categoryName}.
   */
  readonly otherCategories?: boolean;
  /** What a category id path is CALLED, for the line above. The same question
   * `categoryLabel` answers for the chip, asked once per row. */
  readonly categoryName?: OtherCategoryNamer;
  /** A real address for a category id path, for the line above — see
   * {@link OtherCategoriesLineProps.categoryHref}. */
  readonly categoryHref?: OtherCategoryHrefResolver;
  /** Are {@link categoryName}'s answers still on their way? A host whose
   * catalogue is a read of its own says so, and the line holds one line of
   * height and draws once, when they are all in — see
   * {@link OtherCategoriesLineProps.categoryNamesPending}. */
  readonly categoryNamesPending?: boolean;
  /** What this surface calls its result list. See
   * {@link SearchResultsPaneProps.heading}. */
  readonly resultsHeading?: ReactNode;
  /** How the results surface says what the engine could not do (default
   * `"banner"`). Handed straight to `<SearchResultsPane>`. */
  readonly degradationNotice?: DegradationNoticeVariant;
  /**
   * WHERE the filter rail takes over from the sheet, in CSS pixels.
   *
   * Default: the token `tablet` edge, because that is what `useDialogSurface`
   * decides and one rule beats two. At 768px, though, the 280px rail leaves
   * the results a 470px column — one card wide, and worse than the sheet it
   * replaced. `railFrom={1024}` moves the changeover to where this page's
   * cards actually fit beside the rail; below it the filters are the sheet.
   *
   * Read against the viewport (see {@link SearchRailFrom}), live: rotating a
   * tablet across the threshold swaps the surface without a reload.
   * {@link filtersLayout} still wins over it, being the pinned answer.
   */
  readonly railFrom?: SearchRailFrom;
  /**
   * PIN the filter surface, instead of deciding it from the viewport at all.
   *
   * A real prop, not a test seam: a page rendered inside a phone-width
   * container that is not the viewport (a preview frame, an embedded panel, a
   * split view) has a viewport that answers the wrong question, and so does a
   * surface that is a column by product decision at every width. Prefer
   * {@link railFrom} when the answer is still "it depends on the width" and
   * only the threshold is wrong — a pinned `"column"` on a phone puts a 280px
   * rail beside a 110px result column.
   */
  readonly filtersLayout?: SearchFiltersLayout;
  /**
   * WHERE the filter rail's sticky top edge is — the offset of whatever chrome
   * is pinned above this page.
   *
   * ```tsx
   * // the height <PublicShell> publishes, read rather than restated
   * <SearchPage railTop="var(--stapel-header-height)" />
   * ```
   *
   * The rail is `position: sticky; top: 0` written INLINE, and an inline
   * declaration is beaten by nothing but `!important` — so a host with a fixed
   * header had exactly one way to say "start below it", and the fleet's
   * storefront carried that `!important` as the only one in the repo aimed at a
   * pair's own geometry. Every deployment with a pinned header has this
   * problem; none of them could state it.
   *
   * A number is pixels; a string is taken as written (a `var()`, a `calc()`,
   * `"4rem"`). The internal scroll cap moves with it — see {@link railStyle} —
   * so the rail still ends at the foot of the window rather than that far past
   * it. Default `0`, which is where the rail has always started.
   *
   * The phone SHEET is unaffected: it is a dialog, not a column, and it has no
   * header to clear.
   */
  readonly railTop?: number | string;
  /**
   * WHOSE SCROLLBAR the rail's own scroll port draws. Default `"styled"`.
   *
   * The rail is a scroll container and stays one: a person who has scrolled
   * the filters and ticked one does not want the page to have moved under
   * them. What it stopped drawing is the PLATFORM's bar — a grey chrome strip
   * beside the filters, which is what an `overflow-y: auto` box gets when
   * nobody decides otherwise.
   *
   *  - `"styled"` — the skin's own bar, from the tokens, in both themes: a 6px
   *    track, no arrows, no track fill, and a thumb that is transparent at
   *    rest and appears while the rail is hovered or focused within (always,
   *    on a coarse pointer that can do neither). See {@link railScrollbarCss};
   *  - `"system"` — the platform's, untouched, for a host whose own stylesheet
   *    already dresses every scroll port on the page and would then be
   *    dressing this one twice.
   *
   * The default is the NEW behaviour, deliberately: the system bar was never a
   * design decision here — it was the absence of one, and it is the thing the
   * page was measured on.
   *
   * Read under `railScroll="page"` by nothing: a rail that is not a scroll
   * port has no bar to dress, so neither the class nor the rule set is
   * mounted there.
   */
  readonly railScrollbar?: SearchRailScrollbar;
  /**
   * WHAT SCROLLS when the filters are longer than the window.
   * Default `"internal"` — no host changes behaviour by upgrading.
   *
   *  - `"internal"` — the rail is its own scroll container: it stays put at
   *    {@link railTop} and the filters scroll INSIDE it, capped at the height
   *    of the window. A person who has scrolled the filters and ticked one
   *    does not find the page has moved under them;
   *  - `"page"` — the rail is a column of the page and the PAGE is the only
   *    thing that scrolls. No `overflow-y`, no height cap, no gutter, no
   *    `overscroll-behavior`, and no scrollbar of its own to dress.
   *
   * `"page"` is not "sticky off". A rail SHORTER than the room under the
   * host's chrome still pins at {@link railTop}, exactly as it does in the
   * other arm — it is only the rail TALLER than the window that goes static,
   * because a stuck box that tall is cut off at the foot of the screen and the
   * page scroll, which is now the only scroll, cannot reach its last controls.
   * Which of the two a leaf gets is measured (the rail's own height against
   * `window.innerHeight` minus the offset), not guessed from a breakpoint: the
   * same catalogue draws four facet groups on one section and twenty on the
   * next.
   *
   * For the surface whose owner reads a second scrollbar standing beside the
   * results as a second page — a storefront's whole filter column in one
   * gesture with the feed — and for any host whose own chrome already gives
   * the window one scroll and wants no other.
   */
  readonly railScroll?: SearchRailScroll;
  /**
   * WHAT THE FILTER PANEL'S OWN BODY PAINTS. Default `"flat"`.
   *
   * Handed straight to {@link FacetPanelPaneProps.railSurface}, in the column
   * and in the phone sheet alike. `"flat"` draws the controls and no box
   * around them (the stand's dark theme read the old ground as a 270 x 1539
   * filled slab with no radius and no border, standing on the page ground);
   * `"panel"` restores the raised container this page painted until now.
   */
  readonly railSurface?: SearchRailSurface;
  /**
   * WHERE the space between this page's blocks comes from. Default `"token"`.
   *
   *  - `"token"` — one gap for every block, read from
   *    `var(--stapel-block-gap)` (and `var(--stapel-block-gap-compact)` on a
   *    coarse pointer or a narrow window), defaulting to the design system's
   *    own spacing steps. Every direct block also has its outer margin reset,
   *    so the distance between two blocks is ONE number and a host can retune
   *    all of them by declaring the property once — see {@link blockRhythmCss};
   *  - `"legacy"` — the flat `spacing[4]` this page wrote inline for a host
   *    whose own layout was measured against it.
   *
   * The default is the NEW behaviour: 16px between a page's sections was the
   * value a vertical `<Flex>` was given when the page was first assembled, not
   * a rhythm anybody chose, and it is what made the blocks read as one column
   * with no seams.
   */
  readonly blockRhythm?: SearchBlockRhythm;
  /**
   * PIN the results toolbar under whatever chrome is above this page — the
   * other column's half of {@link railTop}.
   *
   * ```tsx
   * <SearchPage
   *   railTop="var(--stapel-header-height)"
   *   stickyToolbar={{ top: "var(--stapel-header-height)" }}
   * />
   * ```
   *
   * Handed straight to `<SearchResultsPane stickyToolbar>`, which pins the row
   * it actually drew — the whole header block in the wide shape, the toolbar
   * alone in the compact one. There is exactly one sort control on a results
   * page and this pins it where it stands; a host that draws a bar of its own
   * over the page ends up with two, and the one a person presses is whichever
   * the layout put under their thumb.
   */
  readonly stickyToolbar?: SearchToolbarPin;
  /**
   * PIN the results toolbar by default, on a fine pointer, at {@link railTop}.
   * Default `true`.
   *
   * {@link stickyToolbar} is the same pin asked for explicitly, and it existed
   * for a release without a single deployment turning it on — a default nobody
   * sets is a feature nobody has. The reference pins its sort bar once a reader
   * has scrolled into the results (REPORT §24, Surface 2) and this page now
   * does the same without being asked:
   *
   *  - it pins at `railTop`, so the two columns clear the host's header by the
   *    same edge and there is no second number to keep in step;
   *  - it is a `@media (pointer: fine)` rule, so a phone keeps its toolbar in
   *    flow — a pinned bar over a 390px viewport spends the fold on chrome;
   *  - the row reserves its own height whether or not it pins, so nothing in
   *    the feed moves when the rule engages.
   *
   * `stickyToolbar` says where a row that sticks stands (every pointer, at its
   * own offset). `false` leaves the row in the flow whatever `stickyToolbar`
   * says — for a surface that draws a bar of its own over the page.
   */
  readonly toolbarSticky?: boolean;
  /**
   * The host's own exits from an empty result — sibling sections with their
   * counts. A SLOT for the same reason `breadcrumb` is one: walking the tree
   * belongs to `categories-react`. Everything the pair can derive on its own
   * (up a level, widen the radius, search everywhere, drop one filter) is
   * offered whether this is filled or not — see {@link EmptyExits}.
   */
  readonly renderEmptyExits?: () => ReactNode;
  /**
   * Open the phone filter sheet on mount.
   *
   * For a container that deep-links INTO the filters ("Refine this search"
   * from a category page), and for the story that photographs the sheet —
   * a state reached only by a tap is a state nothing outside a browser has
   * ever seen. The person still closes it; this is the initial value, not a
   * controlled one — pass `filtersOpen` for that.
   */
  readonly defaultFiltersOpen?: boolean;
  /**
   * The sheet's open state, OWNED BY THE HOST.
   *
   * React's usual contract: pass this and the page stops keeping its own copy
   * — every open and every close is a call to `onFiltersOpenChange` and
   * nothing moves until the value comes back. Leave it out and the page is
   * uncontrolled exactly as before, `defaultFiltersOpen` its initial value.
   *
   * It exists because a control the host renders INSIDE the sheet can end the
   * search that sheet belongs to. A partition chip in `filtersHeader` that
   * navigates leaves the drawer standing over the page it opened, and the
   * host had no handle on the state to shut it — the page exposed the initial
   * value and nothing else. A host that only needs the close and not the
   * state can take `filtersHeader`'s `closeFilters` instead and keep the page
   * uncontrolled.
   *
   * ```tsx
   * const [filtersOpen, setFiltersOpen] = useState(false);
   * <SearchPage
   *   filtersOpen={filtersOpen}
   *   onFiltersOpenChange={(open) => { setFiltersOpen(open); }}
   *   filtersHeader={<PartitionChips onPick={(href) => { setFiltersOpen(false); navigate(href); }} />}
   * />
   * ```
   */
  readonly filtersOpen?: boolean;
  /**
   * Told that the sheet wants to open or close, and WHY — see
   * {@link SearchFiltersOpenReason}.
   *
   * Called in both modes, controlled and not: a host that wants to watch the
   * sheet (an analytics event on the dismiss, a scroll lock of its own) does
   * not have to take ownership of the state to hear about it.
   */
  readonly onFiltersOpenChange?: (
    open: boolean,
    reason: SearchFiltersOpenReason
  ) => void;
  /** Offer a page-size control beside the sort. Default `true`. */
  readonly pageSize?: boolean;
  /**
   * The trail above the heading — "Home / Cars / Sedans".
   *
   * A SLOT, because a breadcrumb is a walk up the CATEGORY tree and the tree
   * belongs to `categories-react`; a search package knows the `category`
   * parameter's value and nothing about its ancestors. Rendered above the
   * results heading, inside the results column, so it sits over the list it
   * describes rather than over the whole two-column page.
   */
  readonly breadcrumb?: ReactNode;
  /**
   * Wrap the results the page drew — a provider, an observer, an analytics
   * boundary — without taking over the arrangement. Handed straight to
   * `<SearchResultsPane wrapResults>`; see {@link SearchResultsWrapper} for
   * why a host cannot do this with `views`/`renderResults` alone.
   */
  readonly wrapResults?: SearchResultsWrapper;
  /**
   * The arrangements the view switch offers. Default: the pair's own list and
   * grid. A deployment adds its own — `{ id: "map", labelKey, icon, render }`
   * — and the switch treats it like the two that ship; see {@link SearchView}.
   *
   * A single view draws no switch at all.
   */
  readonly views?: readonly SearchView[];
  /** Which arrangement the page opens in. Default: the first of `views`. */
  readonly defaultView?: string;
  /** Told when the arrangement changes, for a host that remembers it. The
   * view is NOT url state — see `<ViewSwitch>` for why. */
  readonly onViewChange?: (id: string) => void;
  /**
   * The action at the trailing end of the results toolbar — conventionally
   * "notify me about new ones".
   *
   * A SLOT, and it cannot be anything else: saving a search and mailing its
   * new hits is a subscription with an owner, a schedule and a consent record,
   * none of which this pair has. What the pair CAN state is where such a
   * control belongs and that the page keeps room for it.
   */
  readonly resultsAction?: ReactNode;
  /**
   * The LEADING end of that same row, before the pair's own count and
   * controls — the mirror of {@link resultsAction}.
   *
   * For a host control that belongs IN the toolbar rather than above it: the
   * case it was added for is "where am I searching", which states and changes
   * what the list is, exactly as the sort and the view switch beside it do.
   *
   * The three slots that already exist were each checked first, and each costs
   * a row of its own plus the column's gap — about 50px of a page head:
   *
   *  - {@link resultsHeader} spans BOTH columns by contract, so it would stand
   *    the control over the filter rail as well as over the list;
   *  - {@link resultsLead} is inside the results column, which is closer, but
   *    it renders ABOVE the heading row and the toolbar;
   *  - the pane's own `toolbar` is not forwardable from here at all, because
   *    THIS COMPONENT BUILDS IT — the view switch, the sort select, the page
   *    size and `resultsAction`, in two shapes for phone and desktop. A host
   *    given that prop would be replacing the pair's controls rather than
   *    adding to them: it would have to re-implement the row to add one item
   *    to it, and would lose the shape split on the way. That is the trap this
   *    slot exists to avoid, which is why it is a LEAD and not a passthrough.
   *
   * Rendered in the toolbar row in BOTH layouts.
   */
  readonly toolbarLead?: ReactNode;
  /**
   * Heading level for the results caption. Default `1` — on a results SCREEN
   * the list's name is the page's heading. A container that already prints its
   * own `<h1>` above this page passes a lower level.
   */
  readonly resultsHeadingLevel?: 1 | 2 | 3 | 4 | 5;
  /**
   * How many card columns the results grid draws — `<SearchResultsPane
   * columns>`, forwarded verbatim.
   *
   * It is on the PAGE as well as on the pane because the page is what a
   * storefront mounts on `/s` and `/c/:slug`: a prop that exists only on the
   * component nobody mounts is a prop nobody has, and a host that wanted two
   * cards per row on a tablet was left with an `!important` rule against a
   * grid it could not read back.
   */
  readonly resultsColumns?: ResultsColumns;
  /**
   * The box the results arrive into — `<SearchResultsPane reserve>`,
   * forwarded. Here for the same reason `resultsColumns` is: the page is what
   * a storefront mounts, and this was the last thing on it a host could only
   * reach with `#search-page > :last-child` in its own stylesheet.
   */
  readonly resultsReserve?: number | string;
  /**
   * Is the results caption SEEN below the sheet breakpoint —
   * `<SearchResultsPane headingVisible>`, forwarded. Default: the host's own
   * `resultsHeading` is drawn there and the pair's "Results" is not.
   */
  readonly resultsHeadingVisible?: boolean;
}

interface SearchPageBodyProps {
  readonly renderCard?: SearchCardRenderer;
  readonly renderCardSkeleton?: SearchCardSkeletonRenderer;
  readonly renderEmpty?: SearchEmptyRenderer;
  readonly resultsColumns?: ResultsColumns;
  readonly resultsReserve?: number | string;
  readonly resultsHeadingVisible?: boolean;
  readonly categoryFilter?: boolean;
  readonly resultsLead?: ReactNode;
  readonly dictionaryMode?: "field" | "inline" | "sheet";
  readonly visibleGroups?: number | null;
  readonly footerBar?: FacetPanelPaneProps["footerBar"];
  readonly categoryFeatures?: readonly FeatureDef[];
  readonly categoryFeaturesPending?: boolean;
  readonly filtersHeaderReserve?: number | string;
  readonly renderEmptyExits?: () => ReactNode;
  readonly locale?: string;
  readonly pinnedFacets?: readonly string[];
  /** Which facet groups open on load, by slug — see
   * {@link FacetPanelPaneProps.openFacetGroups}. Absent keeps the pane's own
   * "first N counted groups". */
  readonly openFacetGroups?: readonly string[];
  readonly resolveFacetLabels?: FacetLabelResolver;
  readonly searchBox?: boolean;
  readonly languages?: readonly string[];
  readonly renderCategoryFilter?: (slot: CategoryFilterSlotProps) => ReactNode;
  readonly categoryLabel?: ReactNode;
  readonly renderGeoFilter?: (slot: GeoFilterSlotProps) => ReactNode;
  readonly geoLabel?: ReactNode;
  readonly skippedNotice?: boolean;
  readonly footer?: ReactNode;
  readonly filtersHeader?: SearchFiltersHeader;
  readonly resultsHeader?: ReactNode;
  readonly appliedChips?: boolean | "desktop";
  readonly otherCategories?: boolean;
  readonly categoryName?: OtherCategoryNamer;
  readonly categoryHref?: OtherCategoryHrefResolver;
  readonly categoryNamesPending?: boolean;
  readonly resultsHeading?: ReactNode;
  readonly degradationNotice?: DegradationNoticeVariant;
  readonly railFrom?: SearchRailFrom;
  readonly filtersLayout?: SearchFiltersLayout;
  readonly railTop?: number | string;
  readonly railScrollbar?: SearchRailScrollbar;
  readonly railScroll?: SearchRailScroll;
  readonly railSurface?: SearchRailSurface;
  readonly blockRhythm?: SearchBlockRhythm;
  readonly stickyToolbar?: SearchToolbarPin;
  readonly toolbarSticky?: boolean;
  readonly defaultFiltersOpen?: boolean;
  readonly filtersOpen?: boolean;
  readonly onFiltersOpenChange?: (
    open: boolean,
    reason: SearchFiltersOpenReason
  ) => void;
  readonly pageSize?: boolean;
  readonly breadcrumb?: ReactNode;
  readonly wrapResults?: SearchResultsWrapper;
  readonly views?: readonly SearchView[];
  readonly defaultView?: string;
  readonly onViewChange?: (id: string) => void;
  readonly resultsAction?: ReactNode;
  readonly toolbarLead?: ReactNode;
  readonly resultsHeadingLevel?: 1 | 2 | 3 | 4 | 5;
}

/**
 * The two columns, inside the state provider — which is where they have to be,
 * because the layout decision reads the same search the panes read.
 */
function SearchPageBody(props: SearchPageBodyProps): ReactElement {
  const t = useT();
  const tPlural = useTPlural();
  const { categoryFeatures, locale, resolveFacetLabels, filtersHeader } = props;
  const { state, geoOffer } = useSearchState();
  const facets = useFacetPanel({
    ...(categoryFeatures !== undefined ? { categoryFeatures } : {}),
    ...(locale !== undefined ? { locale } : {}),
    ...(resolveFacetLabels !== undefined ? { resolveFacetLabels } : {}),
  });
  const applied = useAppliedCount();
  const surface = useDialogSurface();
  const wideEnoughForRail = useWiderThan(props.railFrom);
  const layout: SearchFiltersLayout =
    props.filtersLayout ??
    (wideEnoughForRail !== null
      ? wideEnoughForRail
        ? "column"
        : "sheet"
      : surface === "sheet"
        ? "sheet"
        : "column");
  /**
   * The rail's footer bar, defaulted PER LAYOUT and overridable — see
   * {@link SearchPageProps.footerBar}.
   *
   * STATIC, not sticky, in the column: the rail scrolls with the page, and a
   * bar pinned to the port's floor sat on top of the last groups. None in the
   * sheet, whose own "Show N results" footer is already the count and the exit.
   */
  const footerBar: FacetPanelPaneProps["footerBar"] =
    props.footerBar ?? (layout === "sheet" ? undefined : "static");
  /*
   * THE RAIL'S OWN GEOMETRY, under `railScroll` — one element, one ref, and a
   * measurement that only runs in the arm that needs it.
   *
   * The ref is on the rail for the whole life of the page: the fit answer must
   * not arrive by REMOUNTING the column. Ticking a facet re-renders the panel
   * inside this box; if the box itself were replaced, the browser would put
   * the new one at the top of its flow and a person three screens down the
   * results would be thrown back up the page — which is the very thing this
   * arm exists to prevent.
   */
  const railRef = useRef<HTMLDivElement | null>(null);
  const railFits = useRailFits(railRef, props.railScroll === "page");
  /* The skin's bar dresses a scroll port, and under `"page"` there is none. */
  const railStyled =
    props.railScroll !== "page" && props.railScrollbar !== "system";
  // Controlled or not, decided by the PRESENCE of `filtersOpen` and read once
  // per render — the state the page keeps is only ever the uncontrolled half,
  // and a controlled host's value is never copied into it (copying it is how
  // a controlled component starts disagreeing with its owner one frame after
  // the owner refuses a change).
  const controlledFiltersOpen = props.filtersOpen;
  const [ownFiltersOpen, setOwnFiltersOpen] = useState(
    props.defaultFiltersOpen === true
  );
  const sheetOpen = controlledFiltersOpen ?? ownFiltersOpen;
  const { onFiltersOpenChange } = props;
  const setSheetOpen = (next: boolean, reason: SearchFiltersOpenReason): void => {
    if (controlledFiltersOpen === undefined) {
      setOwnFiltersOpen(next);
    }
    onFiltersOpenChange?.(next, reason);
  };
  const closeFilters = (): void => {
    setSheetOpen(false, "consumer");
  };

  // How the results are ARRANGED. Component state, not URL state: it changes
  // how the same answer is drawn, never what the answer is, so it must not
  // rewrite the meaning of a link somebody shared (`<ViewSwitch>` §the view is
  // not URL state).
  const views = props.views ?? SEARCH_BUILTIN_VIEWS;
  const [viewId, setViewId] = useState<string | undefined>(props.defaultView);
  const view = resolveView(views, viewId) ?? { id: "", labelKey: "" };
  const changeView = (next: string): void => {
    setViewId(next);
    props.onViewChange?.(next);
  };

  /**
   * "Show 25 results", not "Show results".
   *
   * The sheet's own button is the only place a person learns what the filters
   * they just ticked did — the results are behind it. When the engine cannot
   * say how many there are (`countKind: "unknown"`) the button says so by
   * saying nothing: a fabricated number on the one control that commits the
   * change is worse than a generic verb.
   */
  const applyLabel =
    applied.count === null || applied.kind === "unknown"
      ? t(SEARCH_I18N_KEYS.filtersApply)
      : tPlural(
          applied.kind === "at_least"
            ? SEARCH_I18N_KEYS.filtersShowCountAtLeast
            : SEARCH_I18N_KEYS.filtersShowCount,
          { count: applied.count }
        );

  // "Nothing to filter by" is a LOADED answer of zero facet groups AND no
  // other control with anything to say — see the header. Every clause is a
  // control that would otherwise be hidden behind an empty panel: a numeric
  // range the schema declares, a category or a language the URL carries, a
  // host slot that is filled.
  const ranges = buildRangeGroups({
    state,
    ...(categoryFeatures !== undefined ? { categoryFeatures } : {}),
    // The answer's measured axes count as rows here too: a leaf whose numeric
    // axes are all vocabulary-backed has filters, and the schema alone would
    // have called that column empty.
    ...(facets.ranges !== undefined ? { ranges: facets.ranges } : {}),
  });
  /* A schema still in flight makes every reading below provisional — see
     `FacetPanelPaneProps.categoryFeaturesPending`. "Nothing to filter by" in
     particular: the groups in hand are the ones the panel is about to redraw,
     and a column closed on them would open again a beat later. */
  const schemaPending = props.categoryFeaturesPending === true;
  const filtersEmpty =
    !schemaPending &&
    facets.state.status === "ready" &&
    facets.state.data.length === 0 &&
    // `withheld` (groups the server counted and held back for covering too
    // little of the result set) used to keep the column open so the panel
    // could name how many. It no longer prints that sentence at all (D175,
    // amended) — a reference catalogue says nothing in this case either — so
    // zero groups plus zero of everything else below really is nothing to
    // show.
    facets.activeFilters === 0 &&
    ranges.length === 0 &&
    // A category pane the surface turned off is not a control on this rail,
    // however narrowed the search is: the way back out of a leaf is then the
    // breadcrumb or the tiles above, not a filter (`categoryFilter`).
    (props.categoryFilter === false ||
      (state.category === undefined &&
        props.renderCategoryFilter === undefined)) &&
    state.lang === undefined &&
    (props.languages ?? []).length === 0;
  const showFilters =
    filtersHeader !== undefined ||
    props.filtersHeaderReserve !== undefined ||
    !filtersEmpty;

  const panel = (
    <Flex vertical gap={spacing[4]}>
      {/* THE HOST'S BAND, IN FLOW FROM THE FIRST FRAME (p41). The wrapper is
          drawn whenever there is something to draw OR a height to hold, so a
          header that arrives with a second read lands INTO its box rather than
          inserting one above the groups. See `filtersHeaderReserve`. */}
      {(filtersHeader !== undefined ||
        props.filtersHeaderReserve !== undefined) && (
        <div
          data-testid="search-filters-header"
          {...(props.filtersHeaderReserve !== undefined
            ? { style: { minBlockSize: props.filtersHeaderReserve } }
            : {})}
        >
          {/* The function form is called HERE, inside the slot it fills, so a
              header that reads `open` re-renders with the sheet. Presence is
              still decided by the PROP above and never by what the function
              returned: a header that renders nothing this frame must not
              collapse the box it reserved. */}
          {typeof filtersHeader === "function"
            ? filtersHeader({ closeFilters, open: sheetOpen })
            : filtersHeader}
        </div>
      )}
      {/* The facet panel is skipped entirely when the only thing it would draw
          is its own empty state and the column is open for the host's control
          alone — one empty-state illustration under a working filter is still
          a hole, just a smaller one. */}
      {/* In the sheet the dialog's own title already says "Filters"; the panel
          repeating it printed the word twice, one line apart. */}
      {/* Per layout: the sheet gets no second "Filters" title (the dialog owns
          one) and no footer bar — its own "Show N results" footer is already
          the count AND the exit. The rail gets the sticky footer bar: desktop
          filters apply instantly, and without it the only feedback was a
          result count scrolled out of sight above the fold. */}
      {filtersEmpty ? null : (
        <FacetPanelPane
          {...(layout === "sheet" ? { heading: null } : {})}
          {...(footerBar !== undefined ? { footerBar } : {})}
          {...(props.railSurface !== undefined
            ? { railSurface: props.railSurface }
            : {})}
          dictionaryMode={props.dictionaryMode ?? (layout === "sheet" ? "sheet" : "inline")}
          // `??` would treat an explicit `null` ("never fold") the same as
          // "not set": `visibleGroups` uses `null` as a real value, unlike
          // `dictionaryMode` above, so only `undefined` falls through.
          visibleGroups={
            props.visibleGroups !== undefined
              ? props.visibleGroups
              : layout === "sheet"
                ? 8
                : 16
          }
          {...(categoryFeatures !== undefined ? { categoryFeatures } : {})}
          {...(props.categoryFeaturesPending !== undefined
            ? { categoryFeaturesPending: props.categoryFeaturesPending }
            : {})}
          {...(props.renderEmptyExits !== undefined
            ? { renderEmptyExits: props.renderEmptyExits }
            : {})}
          {...(locale !== undefined ? { locale } : {})}
          {...(resolveFacetLabels !== undefined ? { resolveFacetLabels } : {})}
          {...(props.openFacetGroups !== undefined
            ? { openFacetGroups: props.openFacetGroups }
            : {})}
          {...(props.pinnedFacets !== undefined
            ? { pinnedFacets: props.pinnedFacets }
            : {})}
          {...(props.languages !== undefined ? { languages: props.languages } : {})}
          {...(props.renderCategoryFilter !== undefined
            ? { renderCategoryFilter: props.renderCategoryFilter }
            : {})}
          {...(props.categoryFilter !== undefined
            ? { categoryFilter: props.categoryFilter }
            : {})}
          {...(props.skippedNotice !== undefined
            ? { skippedNotice: props.skippedNotice }
            : {})}
        />
      )}
    </Flex>
  );

  /*
   * The toolbar over the results: how they are ARRANGED, how they are ORDERED,
   * how many per page — and the surface's own action at the trailing end.
   *
   * TWO shapes, because at 390px the desktop shape is not a smaller version of
   * itself, it is four stacked rows. The phone form is the reference's own
   * sort row: the ordering at one end, the surface's action at the other, one
   * line, nothing else. `pageSize` is already the surface's call; the view
   * switch draws nothing for a single view and stays in the row for the
   * surfaces that offer two.
   */
  const phoneToolbar = layout === "sheet";
  const toolbar = phoneToolbar ? (
    /* `wrap` at BOTH levels, and it is the whole fix for what a 360px row did
       to this pair of controls. The view switch and the sort select are one
       unit — "how they are arranged, in what order" — and each holds the width
       it needs (the switch its glyphs, the select its longest label). A line
       too short for the pair therefore breaks BETWEEN the unit and the
       surface's action, and, failing that, between the two controls — rather
       than cutting the trailing one mid-word, which is what a shrinking
       segmented control did: "Grid" arrived as "Gri" behind the select's
       leading edge, with nothing on screen to say a control had been cut. */
    <Flex
      align="center"
      justify="space-between"
      gap={spacing[2]}
      wrap
      style={{ width: "100%" }}
    >
      <Flex
        align="center"
        gap={spacing[2]}
        wrap
        style={{ minWidth: 0, flex: "0 1 auto" }}
        data-testid="search-toolbar-arrangement"
      >
        <ViewSwitch views={views} value={view.id} onChange={changeView} compact />
        <SortSelect compact />
      </Flex>
      {props.resultsAction}
    </Flex>
  ) : (
    <Flex align="center" wrap gap={spacing[3]}>
      <ViewSwitch views={views} value={view.id} onChange={changeView} />
      <SortSelect />
      {props.pageSize !== false && <PageSizeSelect />}
      {props.resultsAction}
    </Flex>
  );

  /* ONE OFFSET FOR BOTH COLUMNS. The rail's sticky top edge and the toolbar's
     are the same edge — the foot of whatever chrome the host pinned above this
     page — so `railTop` feeds both rather than the page asking for the number
     twice and letting the two halves disagree. */
  const results = (
    <SearchResultsPane
      toolbar={toolbar}
      {...(props.toolbarLead !== undefined
        ? { toolbarLead: props.toolbarLead }
        : {})}
      {...(props.resultsLead !== undefined ? { lead: props.resultsLead } : {})}
      {...(phoneToolbar ? { header: "compact" as const } : {})}
      {...(props.stickyToolbar !== undefined
        ? { stickyToolbar: props.stickyToolbar }
        : {})}
      {...(props.toolbarSticky !== undefined
        ? { toolbarSticky: props.toolbarSticky }
        : {})}
      {...(props.railTop !== undefined ? { toolbarTop: props.railTop } : {})}
      headingLevel={props.resultsHeadingLevel ?? 1}
      {...(view.render !== undefined ? { renderResults: view.render } : {})}
      {...(props.wrapResults !== undefined ? { wrapResults: props.wrapResults } : {})}
      {...(view.layout !== undefined ? { layout: view.layout } : {})}
      {...(props.renderCard !== undefined ? { renderCard: props.renderCard } : {})}
      {...(props.renderEmpty !== undefined
        ? { renderEmpty: props.renderEmpty }
        : {})}
      {...(props.renderCardSkeleton !== undefined
        ? { renderCardSkeleton: props.renderCardSkeleton }
        : {})}
      {...(props.resultsColumns !== undefined
        ? { columns: props.resultsColumns }
        : {})}
      {...(props.resultsReserve !== undefined
        ? { reserve: props.resultsReserve }
        : {})}
      {...(props.resultsHeadingVisible !== undefined
        ? { headingVisible: props.resultsHeadingVisible }
        : {})}
      {...(props.footer !== undefined ? { footer: props.footer } : {})}
      {...(props.otherCategories !== undefined
        ? { otherCategories: props.otherCategories }
        : {})}
      {...(props.categoryName !== undefined
        ? { categoryName: props.categoryName }
        : {})}
      {...(props.categoryHref !== undefined
        ? { categoryHref: props.categoryHref }
        : {})}
      {...(props.categoryNamesPending !== undefined
        ? { categoryNamesPending: props.categoryNamesPending }
        : {})}
      {...(props.resultsHeading !== undefined
        ? { heading: props.resultsHeading }
        : {})}
      {...(props.degradationNotice !== undefined
        ? { degradationNotice: props.degradationNotice }
        : {})}
      {...(categoryFeatures !== undefined ? { categoryFeatures } : {})}
      {...(props.renderEmptyExits !== undefined
        ? { renderEmptyExits: props.renderEmptyExits }
        : {})}
    />
  );

  const legacyRhythm = props.blockRhythm === "legacy";
  return (
    <Flex
      vertical
      // ONE gap for every block on this page, from the token pair — or the
      // 16px this page used to state inline, for a host pinned to it.
      {...(legacyRhythm
        ? { gap: spacing[4] }
        : { className: BLOCK_RHYTHM_CLASS })}
      data-testid="search-page"
      data-rhythm={legacyRhythm ? "legacy" : "token"}
      data-filters={showFilters ? "on" : "off"}
      data-filters-layout={layout}
    >
      {/* The rhythm's rules — see `blockRhythmCss`. Hoisted, deduped by
          `href`, and not mounted at all when the host asked for the old
          inline gap. */}
      {!legacyRhythm && (
        <style href={BLOCK_RHYTHM_STYLE_HREF} precedence="default">
          {blockRhythmCss()}
        </style>
      )}
      {props.searchBox !== false && <SearchBox />}
      {props.breadcrumb !== undefined && (
        <div data-testid="search-breadcrumb">{props.breadcrumb}</div>
      )}
      <UrlIssueNotice />

      {/* THE LOCATION CONTROL — a place, its radius, and the way to change
          either. Mounted by the PAGE, not by each host, which is how a
          category results page came to have no way to say where it was
          looking while `/s` had one: the row was a slot every surface had to
          remember to fill, and one of them did not.

          Drawn when this deployment can resolve a place at all, or when the
          address already carries one (a shared link must always be widenable
          by whoever opens it). It is not a filter and it is not in the filter
          count — see `activeFilterCount`.

          Three reasons to draw it, and an offer is one of them: a deployment
          that can place its visitor but ships no place picker still needs
          somewhere for them to accept — otherwise the offer is a value with
          no control, which is the same silence this pack is about. */}
      {(props.renderGeoFilter !== undefined ||
        state.geo !== undefined ||
        geoOffer !== undefined) && (
        <LocationSummaryLine
          {...(props.renderGeoFilter !== undefined
            ? { renderGeoFilter: props.renderGeoFilter }
            : {})}
          {...(props.geoLabel !== undefined ? { geoLabel: props.geoLabel } : {})}
          // No door where the room is already open: the desktop column layout
          // has the whole panel on screen beside this row.
          filtersDoor={layout === "sheet"}
          onOpenAll={() => {
            setSheetOpen(true, "open");
          }}
        />
      )}

      {/* Above the chips in the sheet layout and above the columns in the
          other one — see {@link SearchPageProps.resultsHeader}. `?? null` is
          the written decision, not an oversight: a page with nothing to say
          about location says nothing rather than reserving a blank row. */}
      {props.resultsHeader !== undefined && (
        /* NO BOX OF ITS OWN (`display: contents`). The slot is a NODE, and a
           node that renders nothing is indistinguishable from one that renders
           something until React has run it — so the wrapper was mounted on the
           prop alone and stood in this column as a 1392 x 0 element whenever
           the host's header had nothing to say. Inside the block rhythm an
           empty child is not free: the column's `gap` is charged on BOTH sides
           of it, so the distance between the two real blocks around it
           measured 64px where 32 is declared, on every feed page (owner's
           tidiness probe on the stand).

           `display: contents` generates no box at all: with nothing inside,
           there is no flex item and no gap; with something inside, the host's
           own element IS the column's child and takes exactly one gap. The
           `data-testid` survives either way, and the consumer stylesheet's
           stand-in (`[data-testid="search-results-header"]:empty{display:none}`)
           can go. */
        <div style={CONTENTS_BOX} data-testid="search-results-header">
          {props.resultsHeader}
        </div>
      )}

      {/* What the search is NARROWED to, above the results, each constraint
          beside the control that drops it. Drawn in the same band as the
          results header because that is where a host would otherwise hand-mount
          it — and it draws nothing at all when nothing is applied. */}
      {(props.appliedChips === true ||
        (props.appliedChips === "desktop" && layout !== "sheet")) && (
        <FilterChips
          mode="applied"
          {...(categoryFeatures !== undefined ? { categoryFeatures } : {})}
          {...(locale !== undefined ? { locale } : {})}
          {...(resolveFacetLabels !== undefined ? { resolveFacetLabels } : {})}
        />
      )}

      {showFilters && layout === "sheet" ? (
        <>
          {/* The phone's filter row. It REPLACES the full-width "Filters (3)"
              button that used to stand here: that button said how many
              constraints were applied and not one word about WHICH, and put
              every filter behind one tap onto a sheet you then had to scroll.
              The chips state the filters on the page — and the leading chip is
              still the whole panel, for the person who wants all of it. */}
          <FilterChips
            onOpenAll={() => {
              setSheetOpen(true, "open");
            }}
            {...(categoryFeatures !== undefined ? { categoryFeatures } : {})}
            {...(locale !== undefined ? { locale } : {})}
            {...(resolveFacetLabels !== undefined ? { resolveFacetLabels } : {})}
            /* The catalogue picker becomes the row's leading chip. The panel
               behind the circle keeps its own copy of the control; both write
               the same `category` parameter, so they cannot disagree. */
            {...(props.renderCategoryFilter !== undefined &&
            props.categoryFilter !== false
              ? { renderCategoryFilter: props.renderCategoryFilter }
              : {})}
            {...(props.categoryLabel !== undefined
              ? { categoryLabel: props.categoryLabel }
              : {})}
          />
          <SkinDialog
            open={sheetOpen}
            onClose={() => {
              setSheetOpen(false, "dismiss");
            }}
            title={t(SEARCH_I18N_KEYS.facetsTitle)}
            dismissLabel={t(SEARCH_I18N_KEYS.filtersDismiss)}
            data-testid="search-filters-sheet"
            footer={
              <Button
                block
                type="primary"
                data-testid="search-filters-apply"
                data-analytics="none"
                data-analytics-reason="the filters are already applied; this closes the sheet"
                onClick={() => {
                  setSheetOpen(false, "apply");
                }}
              >
                {applyLabel}
              </Button>
            }
          >
            {panel}
          </SkinDialog>
          {results}
        </>
      ) : showFilters ? (
        <Flex align="flex-start" gap={spacing[5]} data-testid="search-page-columns">
          <div
            ref={railRef}
            className={railStyled ? `${RAIL_CLASS} ${RAIL_SCROLLBAR_CLASS}` : RAIL_CLASS}
            style={railStyle(props.railTop, props.railScroll, railFits)}
            {...(props.railScroll === "page"
              ? {
                  /* What the column IS doing, on the element that is doing it:
                     a stand reads the arm and the measured answer instead of
                     inferring both from a computed style. */
                  "data-rail-scroll": "page",
                  "data-rail-sticky": String(railFits),
                }
              : {})}
          >
            {/* The rail's scrollbar, in the gutter and in the token palette —
                see `railScrollbarCss`. Hoisted, deduped by `href`. Not mounted
                at all under `"system"` — nor under `railScroll="page"`, where
                there is no scroll port to dress: a sheet whose only selector is
                a class nothing carries is dead weight in the document. */}
            {railStyled && (
              <style href={RAIL_STYLE_HREF} precedence="default">
                {railScrollbarCss()}
              </style>
            )}
            {panel}
          </div>
          {/* ONE heading and ONE sort control. The page used to caption
              the toolbar "Results" and then mount a pane whose own heading
              says "Results" again — the live /s page printed both, one
              above the other. The pane owns the heading row; the page puts
              the sort control INTO it, and `resultsHeading` puts this
              surface's own word there rather than above it. */}
          <div style={RESULTS_COLUMN}>{results}</div>
        </Flex>
      ) : (
        results
      )}
    </Flex>
  );
}

export function SearchPage(props: SearchPageProps): ReactElement {
  const {
    adapter,
    renderCard,
    renderCardSkeleton,
    renderEmpty,
    renderEmptyExits,
    categoryFeatures,
    categoryFeaturesPending,
    locale,
    resolveFacetLabels,
    searchBox,
    languages,
    renderCategoryFilter,
    categoryLabel,
    renderGeoFilter,
    geoLabel,
    skippedNotice,
    geoOffer,
    footer,
    filtersHeader,
    filtersHeaderReserve,
    resultsHeader,
    resultsLead,
    categoryFilter,
    appliedChips,
    otherCategories,
    categoryName,
    categoryHref,
    categoryNamesPending,
    resultsHeading,
    degradationNotice,
    railFrom,
    filtersLayout,
    railTop,
    railScrollbar,
    railScroll,
    railSurface,
    blockRhythm,
    stickyToolbar,
    toolbarSticky,
    defaultFiltersOpen,
    filtersOpen,
    onFiltersOpenChange,
    pageSize,
    breadcrumb,
    wrapResults,
    views,
    defaultView,
    onViewChange,
    resultsAction,
    toolbarLead,
    resultsHeadingLevel,
    resultsColumns,
    resultsReserve,
    resultsHeadingVisible,
    dictionaryMode,
    visibleGroups,
    footerBar,
    pinnedFacets,
    openFacetGroups,
    mode,
    ...parseOptions
  } = props;

  return (
    <SkinTheme surface="base" {...(mode !== undefined ? { mode } : {})}>
      <SearchStateProvider adapter={adapter} geoOffer={geoOffer} {...parseOptions}>
        <SearchPageBody
          {...(renderCard !== undefined ? { renderCard } : {})}
          {...(renderCardSkeleton !== undefined ? { renderCardSkeleton } : {})}
          {...(renderEmpty !== undefined ? { renderEmpty } : {})}
          {...(renderEmptyExits !== undefined ? { renderEmptyExits } : {})}
          {...(resultsColumns !== undefined ? { resultsColumns } : {})}
          {...(resultsReserve !== undefined ? { resultsReserve } : {})}
          {...(resultsHeadingVisible !== undefined ? { resultsHeadingVisible } : {})}
          {...(dictionaryMode !== undefined ? { dictionaryMode } : {})}
          {...(visibleGroups !== undefined ? { visibleGroups } : {})}
          {...(footerBar !== undefined ? { footerBar } : {})}
          {...(pinnedFacets !== undefined ? { pinnedFacets } : {})}
          {...(openFacetGroups !== undefined ? { openFacetGroups } : {})}
          {...(categoryFeatures !== undefined ? { categoryFeatures } : {})}
          {...(categoryFeaturesPending !== undefined
            ? { categoryFeaturesPending }
            : {})}
          {...(locale !== undefined ? { locale } : {})}
          {...(resolveFacetLabels !== undefined ? { resolveFacetLabels } : {})}
          {...(searchBox !== undefined ? { searchBox } : {})}
          {...(languages !== undefined ? { languages } : {})}
          {...(renderCategoryFilter !== undefined ? { renderCategoryFilter } : {})}
          {...(categoryLabel !== undefined ? { categoryLabel } : {})}
          {...(renderGeoFilter !== undefined ? { renderGeoFilter } : {})}
          {...(geoLabel !== undefined ? { geoLabel } : {})}
          {...(skippedNotice !== undefined ? { skippedNotice } : {})}
          {...(footer !== undefined ? { footer } : {})}
          {...(filtersHeader !== undefined ? { filtersHeader } : {})}
          {...(filtersHeaderReserve !== undefined ? { filtersHeaderReserve } : {})}
          {...(resultsHeader !== undefined ? { resultsHeader } : {})}
          {...(resultsLead !== undefined ? { resultsLead } : {})}
          {...(categoryFilter !== undefined ? { categoryFilter } : {})}
          {...(appliedChips !== undefined ? { appliedChips } : {})}
          {...(otherCategories !== undefined ? { otherCategories } : {})}
          {...(categoryName !== undefined ? { categoryName } : {})}
          {...(categoryHref !== undefined ? { categoryHref } : {})}
          {...(categoryNamesPending !== undefined ? { categoryNamesPending } : {})}
          {...(resultsHeading !== undefined ? { resultsHeading } : {})}
          {...(degradationNotice !== undefined ? { degradationNotice } : {})}
          {...(railFrom !== undefined ? { railFrom } : {})}
          {...(filtersLayout !== undefined ? { filtersLayout } : {})}
          {...(railTop !== undefined ? { railTop } : {})}
          {...(railScrollbar !== undefined ? { railScrollbar } : {})}
          {...(railScroll !== undefined ? { railScroll } : {})}
          {...(railSurface !== undefined ? { railSurface } : {})}
          {...(blockRhythm !== undefined ? { blockRhythm } : {})}
          {...(stickyToolbar !== undefined ? { stickyToolbar } : {})}
          {...(toolbarSticky !== undefined ? { toolbarSticky } : {})}
          {...(defaultFiltersOpen !== undefined ? { defaultFiltersOpen } : {})}
          {...(filtersOpen !== undefined ? { filtersOpen } : {})}
          {...(onFiltersOpenChange !== undefined ? { onFiltersOpenChange } : {})}
          {...(pageSize !== undefined ? { pageSize } : {})}
          {...(breadcrumb !== undefined ? { breadcrumb } : {})}
          {...(wrapResults !== undefined ? { wrapResults } : {})}
          {...(views !== undefined ? { views } : {})}
          {...(defaultView !== undefined ? { defaultView } : {})}
          {...(onViewChange !== undefined ? { onViewChange } : {})}
          {...(resultsAction !== undefined ? { resultsAction } : {})}
          {...(toolbarLead !== undefined ? { toolbarLead } : {})}
          {...(resultsHeadingLevel !== undefined ? { resultsHeadingLevel } : {})}
        />
      </SearchStateProvider>
    </SkinTheme>
  );
}
