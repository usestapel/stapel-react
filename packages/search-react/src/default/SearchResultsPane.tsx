/**
 * `<SearchResultsPane>` — the antd result page: the count, the degradation
 * banner, the cards, and the keyset controls.
 *
 * Rendered through the shared substrate's `LoadList`, whose FOUR arms are the
 * point. "Nothing matches this search" is reachable only from a search that
 * actually ran; a 5xx renders "we could not run this search" plus a retry. The
 * substitution of one for the other is what cost the 2026-08-09 incident, and
 * the spec's §7.4 negative leg exercises this exact pane against a forced 5xx.
 *
 * The window refusal gets its own sentence. `error.400.search_window_exceeded`
 * is "narrow the search", not "there is nothing here" — it arrives as a 400
 * with an empty body, which is precisely how it would otherwise render as an
 * empty page.
 *
 * ── Two things the pager used to get wrong ────────────────────────────────
 *
 * 1. **Its reasons were in `title=`.** A disabled antd Button receives no
 *    pointer events, so the browser tooltip never fires — on any device — and
 *    a phone has no hover to begin with. Both buttons are `GatedButton` now:
 *    the block's reason is ordinary text beside the control and the button's
 *    `aria-describedby` points at it.
 * 2. **It rendered when there was nothing to page.** Two dead buttons under an
 *    empty state is the fleet's C-DEADPAGER defect; the pager now appears only
 *    when the answer actually has another page in some direction.
 */
import { useCallback, useRef } from "react";
import type { CSSProperties, HTMLAttributes, ReactElement, ReactNode } from "react";
import { Flex, Typography, theme as antdTheme } from "antd";
import { errorCode, useT, useTPlural } from "@stapel/core";
import {
  EmptyState,
  ErrorAlert,
  GatedButton,
  LoadList,
  SkinTheme,
  visuallyHidden,
} from "@stapel/tokens-antd/skin";
import { breakpoints, cssVar, fontSize, spacing } from "@stapel/tokens";
import type { FeatureDef } from "@stapel/attributes-react";
import type { SearchItem } from "../api/types.js";
import { SearchResults } from "../headless/SearchResults.js";
import type { SearchResultsBag } from "../headless/SearchResults.js";
import { useSearchState } from "../headless/SearchStateProvider.js";
import { useScorerNames } from "../headless/useScorerNames.js";
import { SEARCH_WINDOW_EXCEEDED } from "../i18n/errorsMap.js";
import { SEARCH_I18N_KEYS } from "../i18n/keys.js";
import { DegradationNotice } from "./DegradationNotice.js";
import { EmptyArt } from "./EmptyArt.js";
import { EmptyExits, ExitPressedContext } from "./EmptyExits.js";
import type { DegradationNoticeVariant } from "./DegradationNotice.js";
import { OtherCategoriesLine } from "./OtherCategoriesLine.js";
import type {
  OtherCategoryHrefResolver,
  OtherCategoryNamer,
} from "./OtherCategoriesLine.js";
import { RESULTS_SKELETON_MAX, ResultCardSkeleton } from "./ResultCardSkeleton.js";
import { SearchResultCard } from "./SearchResultCard.js";
import { ToolbarLevelContext, useToolbarFit } from "./toolbarFit.js";
import type { SearchCardRenderer } from "./SearchResultCard.js";
import type { SearchResultsLayout } from "./ViewSwitch.js";
import type { ThemeModeProp } from "./types.js";

/**
 * The whole result LAYOUT, for a container that wants its own — a map beside
 * the list, a masonry wall, a table. It receives the loaded rows; the pane
 * still owns the four load arms around it, so "nothing found" and "we could
 * not run this search" stay the pane's sentences rather than the slot's
 * problem.
 */
export type SearchResultsRenderer = (
  items: readonly SearchItem[]
) => ReactNode;

/**
 * A wrapper AROUND the results the pane drew, rather than a replacement for
 * them. It receives the loaded rows and the pane's own rendered arrangement,
 * and returns whatever should stand in its place — normally a provider with
 * the arrangement still inside it.
 *
 * ```tsx
 * wrapResults={(rows, results) => (
 *   <ListingEngagementScope ids={rows.map((row) => Number(row.key))}>
 *     {results}
 *   </ListingEngagementScope>
 * )}
 * ```
 *
 * Called only on the LOADED arm: there are no rows to scope while a search is
 * in flight, has failed, or found nothing, and the pane's four load arms stay
 * the pane's own sentences.
 */
export type SearchResultsWrapper = (
  items: readonly SearchItem[],
  results: ReactNode
) => ReactNode;

/**
 * The widest a column of results is allowed to get.
 *
 * Off the spacing scale and named for it: it is a MEASURE, the reading-width
 * decision every long page has to take. Without it the pane spread the full
 * width of whatever it was dropped into — the visual pass measured a 2560px
 * pane with four cards floating at the top of it and a status row 1350px from
 * the buttons that act on it (class C-NOMAXW).
 *
 * 1400 and not the 1120 it started at: a card GRID is not prose — its rows
 * have no line to lose the thread of — so its measure is the fleet's widest
 * content column, not a paragraph's. At 1120 the cap quietly overrode the
 * grid's own 260px floor (a 1440px desktop drew three 363px cards inside a
 * 1392px content column, the very hole the floor was lowered to fill); at
 * 1400 the floor decides — five columns open, four beside the filter rail —
 * and the 2560px pane the constant was written against is still capped.
 */
export const RESULTS_MAX_WIDTH = 1400;

/**
 * The class on the row that carries the results toolbar — the sort control, the
 * view switch, the page size, the count and the surface's own action.
 *
 * The row had no element of its own: no class, no `data-testid`, and in the
 * compact header it was one child of a 112px vertical stack. A host that wanted
 * it pinned under a fixed header therefore had to reach it with a `:has()` on
 * the heading beside it, a `display: contents` to drop the stack's box, and the
 * pane's own breakpoint restated in a media query — three rules aimed at a
 * shape the pane could change under them at any release.
 *
 * It is the same class in BOTH header shapes, and in both it names THE SAME
 * THING: the controls' own line, and never the heading beside it (D452). The
 * compact shape always drew it that way; the wide shape did not, and pinning a
 * block that carried the `<h1>` pinned 100px of chrome at 1440 and 150px at
 * 1280 — see `WIDE_HEADING_ROW`.
 */
export const RESULTS_TOOLBAR_CLASS = "stapel-search-results-toolbar";

/**
 * Where {@link SearchResultsPaneProps.stickyToolbar} pins the row.
 *
 * `top` is a CSS length — a number is pixels, a string is taken as written, so
 * `top: "var(--stapel-header-height)"` reads the height `<PublicShell>`
 * publishes rather than restating it. Default `0`.
 */
export interface SearchToolbarPin {
  readonly top?: number | string;
}

/**
 * The class the DEFAULT pin's rules are hung on — the media-gated half of
 * {@link SearchResultsPaneProps.toolbarSticky}.
 *
 * A class and a sheet rather than an inline style, for the one reason a sheet
 * is ever right here: the pin is `@media (pointer: fine)` and a media query
 * cannot be said in a `style` attribute. A pinned sort row is a desktop
 * affordance — a phone's toolbar is already one tap from the top of a short
 * scroll, and a bar standing over a 390px viewport spends the fold on chrome
 * the reader did not ask for (REPORT §24, Surface 2: what the reference pins
 * is the DESKTOP feed's sort row).
 */
export const RESULTS_TOOLBAR_STICKY_CLASS = "stapel-search-results-toolbar-sticky";

/** The custom property the default pin reads its offset from. */
export const RESULTS_TOOLBAR_TOP_VAR = "--stapel-search-toolbar-top";

/** The `href` the hoisted toolbar sheet is deduplicated by. */
export const RESULTS_TOOLBAR_STYLE_HREF = "stapel-search-toolbar";

/**
 * THE LAYER A STICKY CHROME BAND PAINTS ON (D473).
 *
 * The row used to say `z-index: 1`, which is not a layer above the feed — it
 * is a layer IN it. Measured on a live stand at 1440, scrolled 900px: a feed
 * card's favourite overlay is `position: absolute; z-index: 2` and its photo
 * counter is `z-index: 1`, so the heart painted over the pinned bar and the
 * counter tied with it and won on document order. Reviewers read the same
 * thing at 390, 768 and 1440 in both themes — a card's heart and its "1 of N"
 * badge over the "105 listings / List / Sort" row, with the card underneath
 * sliced mid-price.
 *
 * `20` is the fleet's existing number for exactly this shape: `listings-react`
 * pins its condensed listing bar at `z-index: 20`, "above a page's own content
 * and deliberately below the range a modal layer uses". `@stapel/tokens` ships
 * NO z-index vocabulary (it carries colour roles, spacing, radii, breakpoints
 * and type — no layering scale), so there is no role to read this from; the
 * number is published here rather than written twice as a literal, and the two
 * pins (the host's inline one and the default rule set) both read it, or they
 * would drift into a bar that is over the feed on one arm and under it on the
 * other.
 *
 * The ceiling is as load-bearing as the floor: `<PublicShell>`'s header is
 * `z-index: 1000` and antd's popups start at `zIndexPopupBase` (1000), so the
 * band has to stay well below both — a sort select must still open OVER its
 * own bar, and the bar must still pass UNDER the header it is pinned beneath.
 */
export const RESULTS_TOOLBAR_Z_INDEX = 20;

/**
 * The default pin's rule set.
 *
 * Everything {@link toolbarPinStyle} writes inline, said once in a sheet and
 * gated on a fine pointer — the offset arrives per instance through
 * {@link RESULTS_TOOLBAR_TOP_VAR}, which is how one static rule serves a page
 * whose header height only the host knows. `0px` is the fallback, which is
 * where a page with no chrome above it pins.
 */
export function toolbarStickyCss(): string {
  const bar = `.${RESULTS_TOOLBAR_STICKY_CLASS}`;
  return (
    `@media (pointer:fine){` +
    `${bar}{position:sticky;top:var(${RESULTS_TOOLBAR_TOP_VAR},0px);` +
    // Over the cards, under the page's own chrome — and under antd's popups,
    // so the sort select still opens over its own bar. Opaque, or the cards
    // scroll THROUGH the row. See {@link RESULTS_TOOLBAR_Z_INDEX} for why the
    // layer is what it is.
    `z-index:${String(RESULTS_TOOLBAR_Z_INDEX)};background:${cssVar("surface")}}}`
  );
}

/**
 * The toolbar row's own block-size, reserved from the FIRST frame.
 *
 * The same discipline — and the same arithmetic — as `chipRowMinHeight`: a
 * NUMBER OUT OF THE THEME rather than a constant, because the shared
 * `SkinTheme` raises `controlHeight` to the 44px touch floor below the tablet
 * breakpoint and a hard-coded reserve is then right on one surface and wrong
 * on the other.
 *
 * Why a row that is already this tall states it anyway: the row's contents
 * arrive in two frames — the count lands with the answer, and a sort select
 * whose options are still loading measures its placeholder — so the box a
 * pinned bar occupies must not be a consequence of what is inside it. A
 * reserve makes the height a constant before and after the pin engages, which
 * is what "no layout shift when it pins" means in a `position: sticky` world:
 * the sticky box keeps its place in flow, so the only way it can move the feed
 * is by changing its own height.
 */
export function toolbarRowMinHeight(controlHeight: number): number {
  return controlHeight + spacing[1] * 2;
}

/** A CSS length from a prop that is a number of pixels or a string as written
 * (a `var()`, a `calc()`, `"4rem"`) — the rule `railStyle` follows. */
function toolbarTopLength(top: number | string | undefined): string {
  if (top === undefined) return "0px";
  return typeof top === "number" ? `${String(top)}px` : top;
}

/**
 * The controls' own line: it takes a SECOND one rather than leaving the
 * viewport.
 *
 * `nowrap` was chosen to keep a pinned bar's height constant while the count
 * lands, and the scroll port was what it did with the overflow. Measured on a
 * 360px phone, the scroll port is not an affordance: the sort select simply
 * ran off the right edge of the screen mid-word, with nothing on screen to say
 * there was anything to the right of it.
 *
 * So the row wraps — giving up the sort caption or the view names where that
 * saves a line, see `toolbarFit.ts` — and the height is a constant anyway: the leading half
 * holds the width of an ordinary count from the first frame
 * ({@link TOOLBAR_LEAD}), so the line is broken, or not, before the number
 * arrives.
 *
 * `overflow-x: auto` stays as the last resort under a group too wide to wrap
 * (one enormous select on a 320px phone), where the alternative is still a
 * control cut by the edge of the screen.
 */
const TOOLBAR_ROW: CSSProperties = {
  flexWrap: "wrap",
  rowGap: spacing[2],
  minInlineSize: 0,
  overflowX: "auto",
  // Thin, and only when there is something to scroll to — the same reason the
  // filter rail states its own: an invisible scroll port is indistinguishable
  // from a row that ends where it was cut.
  scrollbarWidth: "thin",
};

/**
 * The compact header's stack, WITHOUT its box.
 *
 * `position: sticky` travels inside its parent, so a toolbar nested in a 112px
 * stack can move 112px and no further — the parent has to be the results
 * column, which is as tall as the feed. `display: contents` drops the stack's
 * box and hands its three rows straight to that column, which is the same
 * device the fleet's storefront was writing in its own sheet.
 *
 * The one visible consequence: the gap between heading, toolbar and count
 * becomes the column's rather than the stack's.
 */
const COMPACT_STACK: CSSProperties = { display: "contents" };

/**
 * The WIDE shape's heading row — a row of its own, at the results column's
 * full measure (D452).
 *
 * The heading used to be the leading flex item of the block that pins, with
 * the controls as the trailing one. Two things followed, and both were
 * measured on the stand:
 *
 *  - the controls row is `nowrap` and holds a count, a sort select, a page
 *    size and a view switch, so it took whatever width it needed and left the
 *    heading **415px** of a 1200px column. An `<h1>` at 42px (50 at 1280) then
 *    wrapped to TWO LINES;
 *  - those two lines were inside the pinned box, so what stood under the
 *    header while the feed scrolled was **100px** of chrome at 1440 and
 *    **150px** at 1280 — a third of the fold on a laptop.
 *
 * Nothing about the heading belongs in a pinned bar: it names the page once,
 * it is read once, and it is the one element on the page whose length the pair
 * does not control (`resultsHeading` is the host's sentence — "Buy a
 * Samsung Galaxy S23 in Kazan"). So it takes its own line at the full width,
 * where it has room not to wrap, and the pin acts on the controls alone —
 * which is what `header="compact"` already did.
 *
 * `100%` is DECLARED rather than left to the column's `align-items: stretch`:
 * the row is what a host reads to know the heading is not in the pinned box,
 * and a width that only happens to be full is not a contract.
 */
const WIDE_HEADING_ROW: CSSProperties = { inlineSize: "100%", minInlineSize: 0 };

/** The wide heading itself: no margin of its own — the column's gap is the
 * rhythm — and free to shrink inside its row rather than forcing it wider. */
const WIDE_HEADING: CSSProperties = { margin: 0, minInlineSize: 0 };

/**
 * The wide row's trailing group — the surface's controls.
 *
 * `flex: 0 0 auto`: the count on the leading end is the elastic half (it is
 * one short string and it arrives late), and the controls keep every pixel
 * they need. Both ends shrinking is how a sort select ends up narrower than
 * its own longest option.
 */
const TOOLBAR_END: CSSProperties = {
  // It keeps the width it needs while the line has room for it, and when it
  // does not it takes the next line whole, against the trailing edge — which
  // is where `margin-inline-start: auto` puts it once the count is no longer
  // beside it. Shrinking is allowed BELOW that: a controls group wider than a
  // 360px phone has to give something back, and its own items (see the
  // `wrap` on the group) are what fold.
  flex: "0 1 auto",
  minInlineSize: 0,
  marginInlineStart: "auto",
};

/**
 * The wide row's LEADING half, and it is always in the row (D466).
 *
 * The count arrives with the answer, one render after the toolbar is already
 * on screen, and `<Count>` renders nothing at all until it does — so a row
 * spaced by `justify: space-between` had ONE item in the first frame and TWO
 * in the second, which moved the sort/view control from the leading edge to
 * the trailing one as the number landed: x 328→459 at 1280, 564→863 at 1920,
 * 312→796 at 1100, and the same jump on a seller's page.
 *
 * A leading box that is always there, and grows, is what fixes it: the
 * trailing group's x is then `row right − its own width` in every frame,
 * whatever the count says or whether it says anything.
 *
 * THE COUNT IS NEVER CUT. The basis is the count's own width, so a wrapping
 * row gives the controls the next line when the two do not fit on one. And the
 * number landing does not break the line, because {@link CountSlot} holds the
 * room of an ordinary count before it is known.
 */
const TOOLBAR_LEAD: CSSProperties = {
  flex: "1 1 auto",
  minInlineSize: 0,
  // One cell for the count and the width it is held by.
  display: "grid",
  gridTemplateColumns: "minmax(0, max-content)",
};

/** The count {@link CountSlot} holds room for: five digits and a plus. */
const COUNT_SIZER = 10_000;

const COUNT_SIZER_STYLE: CSSProperties = {
  gridArea: "1 / 1",
  visibility: "hidden",
  overflow: "hidden",
  whiteSpace: "nowrap",
  pointerEvents: "none",
};

/**
 * The row's HOST lead — a node the surface puts at the start of the toolbar,
 * ahead of the pair's own count and controls (see
 * {@link SearchResultsPaneProps.toolbarLead}).
 *
 * Sized like {@link TOOLBAR_END} and for the same reason: it keeps the width
 * it needs while the line has room, and gives some back below that rather than
 * forcing the row wider than its column. `min-inline-size: 0` is what lets the
 * host's own node decide HOW it gives it back — an ellipsis, a shorter label —
 * instead of being cut by the row's edge.
 *
 * It deliberately does NOT grow, as {@link TOOLBAR_LEAD} does: that half is
 * the count's reservation (D466), and a second elastic item beside it would
 * split the slack between them.
 */
const TOOLBAR_HOST_LEAD: CSSProperties = {
  flex: "0 1 auto",
  minInlineSize: 0,
};

/** The empty state's headline: a step over body text, and close to the advice
 * under it. */
const EMPTY_TITLE: CSSProperties = { fontSize: fontSize.lg.fontSize };
const EMPTY_HEAD: CSSProperties = { paddingBlockEnd: spacing[2] };

/** The compact shape's toolbar box — the row the pin acts on. */
const COMPACT_TOOLBAR: CSSProperties = {
  display: "flex",
  alignItems: "center",
  ...TOOLBAR_ROW,
};

/**
 * The pin itself, and it is NET-ZERO in flow: `position` and a layer and a
 * background, and not one pixel of padding.
 *
 * A pinned bar that grows padding to breathe over the cards passing under it
 * has to take the same padding back as negative margin or the column pays for
 * it, and the pair does not know which of those two a host's spacing wants. A
 * row that occupies exactly the box it already occupied cannot shift anything.
 */
function toolbarPinStyle(pin: SearchToolbarPin | undefined): CSSProperties | undefined {
  if (pin === undefined) return undefined;
  return {
    position: "sticky",
    top: pin.top ?? 0,
    // Over the cards, under the page's own chrome — and under antd's popups,
    // so the sort select still opens over its own bar. The SAME layer the
    // default rule set uses — see {@link RESULTS_TOOLBAR_Z_INDEX}.
    zIndex: RESULTS_TOOLBAR_Z_INDEX,
    // Opaque, or the cards scroll THROUGH the bar. The theme's own surface
    // role, resolved at paint time, so it follows the brand and the dark side
    // without a second colour being written here.
    background: cssVar("surface"),
  };
}

/**
 * The results grid. `auto-fill` + `minmax(260px, 1fr)`: as many columns as fit,
 * each at least a readable card and never wider than its share — and the same
 * declaration collapses to one column on a phone with no breakpoint to
 * maintain.
 *
 * The floor was 280px and is 260 deliberately: at a 1400px content measure the
 * grid now draws five columns instead of three wide ones, and beside the 280px
 * filter rail, four. The default card's own minimum — title, price and
 * location each on their own line — still fits at 260; the 20px the old floor
 * bought went into card whitespace, not into legibility, and cost a whole
 * column of listings on the reference desktop.
 */
export const RESULTS_AUTO_FILL_COLUMNS = "repeat(auto-fill, minmax(260px, 1fr))";

const RESULTS_GRID: CSSProperties = {
  display: "grid",
  gridTemplateColumns: RESULTS_AUTO_FILL_COLUMNS,
  gap: spacing[3],
  alignItems: "stretch",
};

/**
 * The same grid with the track declaration REMOVED, for the responsive column
 * map — because an inline declaration beats a stylesheet, `!important` or not.
 *
 * The map's rules had nothing to win against: they were hung on a class on the
 * very node that also carried `grid-template-columns: repeat(auto-fill, …)` as
 * an inline style, and the browser resolves that in the inline's favour every
 * time. A stand measuring `{ phone: 1, tablet: 2 }` read pure auto-fill (two
 * columns at 759px, one at 448, three at 1199) — the prop was inert in a
 * browser while every unit test on the emitted CSS string stayed green.
 *
 * A fixed count writes itself inline instead (there is one number and no
 * cascade to run), so this shape is only for the map, whose base rung the
 * sheet now always states — auto-fill when `phone` is left out, so "a key left
 * out inherits the rung below it" still holds with nothing inline to inherit
 * from.
 */
const RESULTS_GRID_UNSET_COLUMNS: CSSProperties = {
  display: "grid",
  gap: spacing[3],
  alignItems: "stretch",
};

/**
 * The LIST arrangement: one wide row per result.
 *
 * The same grid with one track, deliberately — not a second layout mechanism.
 * A list is a grid whose column count is one, and expressing it that way is
 * what keeps the card slot, the gap and the stretch identical between the two
 * arrangements, so switching views cannot change anything except the number of
 * columns.
 */
const RESULTS_LIST: CSSProperties = {
  ...RESULTS_GRID,
  gridTemplateColumns: "1fr",
};

/**
 * HOW MANY CARD COLUMNS, when the host has an opinion.
 *
 * A number is that many columns at every width. A map is one number per token
 * breakpoint, with three named rungs: `phone` is the base, `tablet` and
 * `desktop` take over as the block gets wider. A key left out inherits the
 * rung below it. The widths compared are those of the box around the grid,
 * which the pane makes a query container.
 */
export type ResultsColumns =
  | number
  | Readonly<Partial<Record<"phone" | "tablet" | "desktop", number>>>;

/** The class the responsive arm's rules are hung on. */
export const RESULTS_COLUMNS_CLASS = "stapel-search-results-columns";
/** The class of the query container around a mapped grid: a container query
 * cannot match against the element it styles. */
export const RESULTS_COLUMNS_BOX_CLASS = "stapel-search-results-columns-box";
/** The `href` the hoisted column sheet is deduplicated by. */
export const RESULTS_COLUMNS_STYLE_HREF = "stapel-search-results-columns";

/** N equal tracks, each allowed to shrink below its content — `minmax(0,
 * 1fr)` rather than `1fr`, or one long unbroken title widens the whole row. */
function fixedColumns(count: number): string {
  return `repeat(${String(Math.max(1, Math.floor(count)))}, minmax(0, 1fr))`;
}

/**
 * The map, as CSS — and the query measures the BLOCK, not the window.
 *
 * For a map the rules expect two elements: the grid
 * ({@link RESULTS_COLUMNS_CLASS}) inside a wrapper
 * ({@link RESULTS_COLUMNS_BOX_CLASS}) that is the query container.
 *
 * It has to measure the block: this grid sits in the results column, which on a 1440px desktop
 * is the window minus a 280px filter rail minus the gap. A media query would
 * hand it a desktop column count at a width it never has, and the same three
 * rungs are what `<PopularValues columns="responsive">` already climbs one
 * pane over. The keys NAME the token breakpoints because those are the
 * numbers a host thinks in; what they are compared against is this block's
 * own inline size.
 *
 * Ascending, so the widest matching rung wins by ordinary cascade order.
 */
export function resultsColumnsCss(columns: ResultsColumns): string {
  const block = `.${RESULTS_COLUMNS_CLASS}`;
  if (typeof columns === "number") {
    return `${block}{grid-template-columns:${fixedColumns(columns)}}`;
  }
  // The base rung is always stated, because the pane no longer writes the
  // auto-fill inline when a map is in play: with nothing inline to fall back
  // to, "a key left out inherits the rung below it" has to mean the default
  // grid, said out loud.
  const rules = [
    `.${RESULTS_COLUMNS_BOX_CLASS}{container-type:inline-size}`,
    `${block}{grid-template-columns:${
      columns.phone === undefined
        ? RESULTS_AUTO_FILL_COLUMNS
        : fixedColumns(columns.phone)
    }}`,
  ];
  for (const rung of [
    { at: breakpoints.tablet, count: columns.tablet },
    { at: breakpoints.desktop, count: columns.desktop },
  ]) {
    if (rung.count === undefined) continue;
    rules.push(
      `@container (min-width: ${String(rung.at)}px)` +
        `{${block}{grid-template-columns:${fixedColumns(rung.count)}}}`
    );
  }
  return rules.join("\n");
}

/**
 * One result's placeholder while the search is in flight.
 *
 * Called once per placeholder; what it returns stands in a cell of the pane's
 * own arrangement, exactly where `renderCard`'s card will. The pane supplies
 * the cells, how many of them there are and the busy status around them, so the
 * node needs no `role`, label or outer margin. `layout` says whether the cell
 * is a grid column or a full-width row.
 */
export type SearchCardSkeletonRenderer = (layout: SearchResultsLayout) => ReactNode;

/** What a host's own empty state is composed from. */
export interface SearchEmptyContext {
  /** The built-in advice and exit buttons (`<EmptyExits>`, named from
   * `categoryFeatures`). It draws nothing where there is nothing to offer. */
  readonly exits: ReactNode;
  /** The query text that found nothing; `""` when there is none. */
  readonly query: string;
}

/**
 * The host's own empty state. It replaces the drawing, the headline, the
 * advice and the exits; what it returns is announced to a screen reader only
 * if it carries its own `role="status"`.
 */
export type SearchEmptyRenderer = (context: SearchEmptyContext) => ReactNode;

export interface SearchResultsPaneProps extends ThemeModeProp {
  /**
   * The card slot (spec §6.2 item 1). A storefront passes
   * `(item) => <ListingCard …/>`; omitted, the generic card renders.
   * Either way the `promoted` marking is the renderer's obligation and the
   * default honours it.
   */
  readonly renderCard?: SearchCardRenderer;
  /**
   * The placeholder for {@link renderCard}'s card, drawn while the first
   * answer is in flight ({@link SearchCardSkeletonRenderer}). Omitted, the
   * pane draws a photo and three lines. In a grid that is the generic card's
   * shape. In a list it is a compact row, shorter than the generic card on wide
   * screens; a host with its own row card passes this. Ignored under {@link renderResults}, whose arrangement the pane
   * does not know; that one loads as plain text bars.
   */
  readonly renderCardSkeleton?: SearchCardSkeletonRenderer;
  /**
   * The layout slot: replaces the grid entirely, `renderCard` and all. Use it
   * when the container's arrangement is not "cards in a grid".
   */
  readonly renderResults?: SearchResultsRenderer;
  /**
   * The scope slot: WRAPS the arrangement instead of replacing it.
   *
   * A container that needs to publish something over the rows the pane just
   * drew — a per-reader overlay, an intersection observer, an analytics
   * boundary — needs the rows AND the pane's own grid, and `renderResults`
   * only offers the first at the price of the second.
   *
   * The measured cost of not having it: a storefront that dims already-seen
   * listings could open its engagement scope on its own landing feed (which
   * mounts the pane directly) and NOT on `/s` or `/c/:slug`, which reach the
   * pane through `<SearchPage>` and its internal `<SearchStateProvider>` —
   * so the feature worked on one of the three screens a buyer scrolls and
   * silently did nothing on the other two (walker D105). Re-implementing the
   * grid to get the rows was the only way through, and a host's copy of this
   * pane's grid is a copy that stops tracking it.
   */
  readonly wrapResults?: SearchResultsWrapper;
  /**
   * Rendered beside the count in the heading row — the sort control, a view
   * switch. The pane owns the heading, so a screen that composes it hands its
   * toolbar in here instead of printing a second caption above the pane.
   */
  readonly toolbar?: ReactNode;
  /**
   * The START of the toolbar row, ahead of the count and of {@link toolbar} —
   * for a host control that belongs IN that row rather than above it.
   *
   * The case it exists for is a "where am I searching" control: it is of the
   * same kind as the row's other items (it states and changes what the list
   * is), and every other way of placing it costs a row of its own plus the
   * column's gap — about 50px of a page head.
   *
   * WHY NOT ONE OF THE SLOTS THAT ALREADY EXIST, because a slot duplicating
   * one of those is worse than none:
   *
   *  - {@link lead} is inside the results column, which is close, but it is
   *    ABOVE the heading row and this row — a block of its own, and a row of
   *    its own;
   *  - `<SearchPage resultsHeader>` is further still: it spans BOTH columns,
   *    so it would stand the control over the filter rail as well;
   *  - {@link toolbar} itself is the wrong seam from `<SearchPage>`, which
   *    BUILDS that value — the view switch, the sort, the page size and the
   *    surface's action, in two shapes. A host handed it would be replacing
   *    the pair's controls rather than adding to them, and would have to
   *    re-implement the row (and its phone/desktop split) to add one item;
   *  - `<SearchPage resultsAction>` is this slot's mirror at the TRAILING end,
   *    and it stays exactly that.
   *
   * Drawn in both shapes of the header: in `"banner"` it is the first item of
   * the controls row, before the count's own half; in `"compact"` it is the
   * first item of the toolbar row that sits between the heading and the count.
   * Nothing is rendered when the host passes nothing — no box, no gap.
   */
  readonly toolbarLead?: ReactNode;
  /**
   * The very top of the pane, ABOVE the heading row and its toolbar.
   *
   * For whatever describes THIS LIST and is not one of its controls: a
   * category's own introduction, a promoted band, a "12 new since yesterday"
   * line. It is inside the results column, which is the difference between
   * this and `<SearchPage resultsHeader>` — that one spans both columns and
   * would put the same block over the filter rail as well.
   */
  readonly lead?: ReactNode;
  /**
   * What this list is CALLED on this surface. Default: "Results".
   *
   * The pane owning the heading row is what stops a screen printing two
   * captions — but "Results" is only the right word when the person performed
   * a search. A landing's newest-first strip is "Fresh listings"; a seller's
   * page is "This seller's listings"; a category page's is the category. Every
   * one of those surfaces had written its own `<Title>` above the pane and got
   * the pane's "Results" underneath it a moment later — two headings, one
   * list, on the three busiest screens of the storefront.
   *
   * So the name comes IN, to the row that already exists, instead of being
   * printed a second time above it. Still exactly one heading either way.
   */
  readonly heading?: ReactNode;
  /**
   * IS THE CAPTION SEEN, on the compact (phone) header?
   *
   * The compact arm hid the heading unconditionally, and for the pair's OWN
   * word that is right: "Results" over a list of results, on a 390px screen
   * whose fold holds four things, is a line that says nothing the person did
   * not just do — it stays in the document for the screen reader and off the
   * glass. A caption the HOST supplied is the opposite: it is the page's own
   * name ("Buy a car in Sochi"), passed with `headingLevel={1}` because on a
   * results screen it IS the page's heading, and the phone clipped it to a
   * 4×4 pixel box. Same markup on both surfaces, one of them a lie.
   *
   * So the default is now the honest one: a host-supplied {@link heading} is
   * DRAWN in the compact arm, the pair's own is not. This prop overrides
   * either way, for a host that wants its caption off a phone (it is already
   * the app bar's title, say) or the pair's word on.
   */
  readonly headingVisible?: boolean;
  /** Rendered under the pager — where the container puts the ranking link. */
  readonly footer?: ReactNode;
  /**
   * How this surface says what the engine could not do (default `"banner"`).
   *
   * A catalogue page wants the warning box. A landing page showing six cards
   * under a hero has no room for one and passes `"inline"` or `"off"` — a
   * decision about THIS surface, not about whether the degradation matters.
   * Note that an `exact_total`-only degradation never raises a banner under
   * any variant: it is a count nuance the count itself already speaks as
   * "N+", not a failed search.
   */
  readonly degradationNotice?: DegradationNoticeVariant;
  readonly enabled?: boolean;
  /** Widest the column of results may grow (default {@link RESULTS_MAX_WIDTH});
   * `null` lets the container decide. */
  readonly maxWidth?: number | null;
  /**
   * THE BOX THE RESULTS ARRIVE INTO — a block-size floor the pane holds while
   * the first answer is in flight, and drops the moment the rows land.
   *
   * The pane cannot know how tall its own page will be (the row count is the
   * host's `limit` and the card height is the host's card), so this is a
   * number the host measures once for its own feed — `limit × card + gaps` —
   * and it stops the fold below the results from rising into the space the
   * feed is about to take.
   *
   * What it replaces is a stylesheet rule aimed at this pane with the only
   * hold a consumer had on it: `#search-page > :last-child`, a selector that
   * silently starts addressing something else the day this page grows a
   * seventh child. The pane's root now also carries
   * `data-testid="search-results-pane"`, so a host that wants its own rule
   * has a handle that is part of this pair's surface instead of a count of
   * siblings.
   */
  readonly reserve?: number | string;
  /**
   * How the loaded rows are arranged: as many card columns as fit
   * (`"grid"`, the default) or one wide row each (`"list"`). The view SWITCH
   * that flips this lives in `<ViewSwitch>`; the pane only draws.
   *
   * Ignored when `renderResults` replaces the arrangement entirely.
   */
  readonly layout?: SearchResultsLayout;
  /**
   * HOW MANY COLUMNS the `"grid"` arrangement draws.
   *
   * Default: none of them — `repeat(auto-fill, minmax(260px, 1fr))` decides,
   * which is the right answer for a storefront that wants as many readable
   * cards as fit and no breakpoint table to maintain. It is the wrong answer
   * for a deployment whose cards are taller or wider than the default's, and
   * such a host had exactly one way to say so: an `!important` rule on this
   * pane's grid from outside, against a declaration it could not read back.
   *
   * A number is that many columns at every width. A map ({@link
   * ResultsColumns}) is one number per token breakpoint — `{ phone: 1, tablet:
   * 2 }` is the two-cards-per-row tablet SERP this exists for — compared
   * against the width of this BLOCK rather than of the window, because the
   * filter rail takes 280px of that window and the cards never see it.
   *
   * Whichever shape is given, the pane stops writing the auto-fill default as
   * an inline style on the grid: an inline declaration beats the column sheet
   * in every browser, which is how this prop shipped inert (a stand set
   * `{ phone: 1, tablet: 2 }` and measured pure auto-fill).
   *
   * Ignored by `layout="list"` (one row per result IS one column) and by
   * `renderResults`, which replaces the arrangement entirely.
   */
  readonly columns?: ResultsColumns;
  /**
   * Heading level for the results caption. Default `4`, which is what every
   * surface that EMBEDS this pane under its own title needs.
   *
   * `<SearchPage>` passes `1`: on a results SCREEN the list's name is the
   * page's heading, and a page whose only heading is an `<h4>` has a document
   * outline that starts three levels down — the thing a screen reader's
   * heading list is for.
   */
  readonly headingLevel?: 1 | 2 | 3 | 4 | 5;
  /**
   * How the row above the results is arranged. Default `"banner"`.
   *
   * `"banner"` — the heading on the left, the count and the toolbar on the
   * right of one line. A desktop results page, where that line is wide enough
   * to hold all three.
   *
   * `"compact"` — the phone form, and it is a different SHAPE rather than the
   * same shape at a smaller size. At 390px the banner's one line wraps to
   * four: a display-size "Results", the count under it, the sort control under
   * that, and the surface's action under that — a whole viewport of chrome
   * above the first card, which is what a live phone SERP printed. Compact
   * gives the toolbar its own row (the surface arranges it: sort at one end,
   * its action at the other) and puts the COUNT immediately above the cards,
   * where it is a caption for the list rather than a fourth heading.
   *
   * The heading does not disappear — a results screen whose only heading is
   * gone has a document outline that starts at the footer. It becomes
   * visually hidden, so a screen reader's heading list is unchanged and the
   * viewport is not spent saying "Results" over a list of results.
   */
  readonly header?: "banner" | "compact";
  /**
   * PIN the toolbar row under whatever chrome is above this pane.
   *
   * ```tsx
   * // the height <PublicShell> publishes, read rather than restated
   * <SearchResultsPane stickyToolbar={{ top: "var(--stapel-header-height)" }} />
   * ```
   *
   * A catalogue page is thirty cards long and the control that reorders them is
   * at the top of it, so by the fourth row the sort is a screenful above the
   * list it sorts — the same argument that made the filter rail sticky, applied
   * to the other column.
   *
   * It pins the row the pane ACTUALLY DREW, which is why this is a prop and not
   * a host's stylesheet: the pane knows which of its two header shapes it is in
   * and a sheet has to guess. In `"banner"` the whole header block pins (it is
   * one line: heading, count, toolbar). In `"compact"` the toolbar alone pins —
   * one row, the height of one phone control — because the stack it sits in is
   * ~112px and that is not a bar anybody can pin under a 56px header.
   *
   * Two things it does NOT do, both deliberate: it adds no padding (see
   * {@link toolbarPinStyle} — a pinned bar that grows to breathe has to give
   * the room back, and which spacing that is belongs to the host), and it draws
   * no second sort control. There is exactly one on a results page, and this
   * pins it where it stands.
   *
   * It says WHERE the row sticks. `toolbarSticky={false}` switches sticking
   * off, this pin included.
   */
  readonly stickyToolbar?: SearchToolbarPin;
  /**
   * PIN the toolbar row by default, on a fine pointer. Default `true`.
   *
   * The same argument as {@link stickyToolbar} and none of the wiring: a
   * catalogue page is thirty cards long, the control that reorders them is at
   * the top of it, and by the fourth row the sort is a screenful above the
   * list it sorts. The reference pins its sort bar once a reader has scrolled
   * into results (REPORT §24, Surface 2); this pair had the mechanism and made
   * every host ask for it, so no deployment had it.
   *
   * What the default does that the explicit prop cannot: it is a `@media
   * (pointer: fine)` rule (see {@link toolbarStickyCss}), so a phone — where
   * a pinned bar costs a fifth of the fold and the feed is a flick long —
   * keeps its toolbar in flow. `stickyToolbar` stays the host's own
   * instruction and is honoured on every pointer; passing it takes this
   * default out of play, so the two can never both be on one row.
   *
   * `false` leaves the row in the flow, whatever {@link stickyToolbar} says:
   * no class, no sheet, no custom property, no inline pin. It is what a host
   * with a bar of its own at the same offset passes.
   */
  readonly toolbarSticky?: boolean;
  /**
   * WHERE the default pin's top edge is — the results column's half of
   * `<SearchPage railTop>`, and the same value.
   *
   * A number is pixels; a string is taken as written, so
   * `toolbarTop="var(--stapel-header-height)"` reads the height
   * `<PublicShell>` publishes rather than restating it. Default `0`.
   */
  readonly toolbarTop?: number | string;
  /**
   * The category's feature schema, used ONLY to name an applied filter in the
   * empty state's exits ("Without Brand" rather than "Without vendor").
   * Absent, an exit falls back to the slug, which is still a removable
   * constraint the person can read.
   */
  readonly categoryFeatures?: readonly FeatureDef[];
  /**
   * The host's own exits from an empty result — sibling sections with their
   * counts, most usefully. Rendered above the derived exits (see
   * {@link EmptyExits}); walking the tree is `categories-react`'s job, so
   * this pair offers the slot and never the tree.
   */
  readonly renderEmptyExits?: () => ReactNode;
  /**
   * The whole empty state, in place of the built-in one
   * ({@link SearchEmptyRenderer}). {@link renderEmptyExits} is ignored when
   * this is given: the host places its own nodes around `exits`.
   */
  readonly renderEmpty?: SearchEmptyRenderer;
  /**
   * Draw "Search in other categories: Cars 12 · Buses 3 · …" above the
   * results — the sections THIS answer is made of, one line, from the same
   * response (`<OtherCategoriesLine>`).
   *
   * Opt-in, because the rows are id PATHS and naming them is the host's
   * (`categoryName`): a deployment that passes neither gets the line only for
   * the paths the server itself named, which on a slug-less catalogue is
   * none. Where it is on, it costs no request while there are results.
   */
  readonly otherCategories?: boolean;
  /** What a category id path is CALLED, for the line above — see
   * {@link OtherCategoriesLineProps.categoryName}. */
  readonly categoryName?: OtherCategoryNamer;
  /** A real address for a category id path, for the line above — see
   * {@link OtherCategoriesLineProps.categoryHref}. */
  readonly categoryHref?: OtherCategoryHrefResolver;
  /** Are {@link categoryName}'s answers still on their way? While `true` the
   * line holds its height and draws nothing — see
   * {@link OtherCategoriesLineProps.categoryNamesPending}. */
  readonly categoryNamesPending?: boolean;
}

function Count(props: { bag: SearchResultsBag }): ReactElement | null {
  // A COUNTED sentence: `tPlural` asks Intl.PluralRules for the locale's
  // category, so Russian gets three different endings for 1, 3 and 17 instead
  // of the single one that was right for 5-20 and wrong everywhere else.
  const tPlural = useTPlural();
  const page = props.bag.page;
  if (page === null) return null;
  // No count line at all when the server cannot say. The alternative — some
  // number — is how "About 0 listings" ended up printed over four visible
  // cards: an unknown total rendered as a claim about the catalogue.
  if (page.countKind === "unknown" || page.count === null) return null;
  return (
    <Typography.Text
      type="secondary"
      data-testid="search-count"
      data-count-kind={page.countKind}
      // No clip and no ellipsis: a number with its end missing is a wrong
      // number. A count wider than the whole column folds between its words.
      style={{ gridArea: "1 / 1" }}
    >
      {page.countKind === "at_least"
        ? tPlural(SEARCH_I18N_KEYS.resultsCountAtLeast, { count: page.count })
        : tPlural(SEARCH_I18N_KEYS.resultsCountExact, { count: page.count })}
    </Typography.Text>
  );
}

/**
 * The toolbar's count, in a cell already as wide as an ordinary one.
 *
 * The room is held while the answer is on its way and kept under the count, so
 * the row breaks its line at the same width before and after the number lands.
 * Only a count longer than {@link COUNT_SIZER}'s can move the break. A page
 * whose total the server cannot say holds nothing.
 */
function CountSlot(props: { bag: SearchResultsBag }): ReactElement {
  const tPlural = useTPlural();
  const { page, state } = props.bag;
  const counted = page !== null && page.countKind !== "unknown" && page.count !== null;
  return (
    <>
      {state.status === "loading" || counted ? (
        <Typography.Text
          aria-hidden="true"
          data-testid="search-count-sizer"
          style={COUNT_SIZER_STYLE}
        >
          {tPlural(SEARCH_I18N_KEYS.resultsCountAtLeast, { count: COUNT_SIZER })}
        </Typography.Text>
      ) : null}
      <Count bag={props.bag} />
    </>
  );
}

/**
 * The keyset controls — rendered only when there IS another page.
 *
 * Keyset paging has no page numbers to jump to: there is a next, a previous,
 * and a server-side depth cap. When neither direction exists the pager is not
 * "disabled", it is absent — a control that can never do anything is not a
 * control that needs explaining.
 */
function Pager(props: { bag: SearchResultsBag }): ReactElement | null {
  const t = useT();
  const { page, prev, next, goPrev, goNext } = props.bag;
  if (page === null || (!page.hasNext && !page.hasPrev)) return null;
  return (
    <Flex gap={spacing[2]} justify="center" wrap data-testid="search-pager">
      <GatedButton
        gate={prev}
        onClick={goPrev}
        testId="search-prev"
        data-analytics="none"
        data-analytics-reason="keyset paging is a read, not a flow step"
      >
        {t(SEARCH_I18N_KEYS.resultsPrev)}
      </GatedButton>
      <GatedButton
        gate={next}
        onClick={goNext}
        testId="search-next"
        data-analytics="none"
        data-analytics-reason="keyset paging is a read, not a flow step"
      >
        {t(SEARCH_I18N_KEYS.resultsNext)}
      </GatedButton>
    </Flex>
  );
}

export function SearchResultsPane(props: SearchResultsPaneProps): ReactElement {
  const t = useT();
  const { renderCard, renderCardSkeleton, renderResults, wrapResults } = props;
  const layout = props.layout ?? "grid";
  const { state: searchState } = useSearchState();
  const pageSize = searchState.limit ?? RESULTS_SKELETON_MAX;
  // An exit removes itself along with the empty state it stands in, and focus
  // would fall to <body>. The heading stays through every load arm. Whether a
  // ring shows is the browser's `:focus-visible` rule: after a keyboard press,
  // not after a pointer one.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusHeading = useCallback(() => {
    headingRef.current?.focus();
  }, []);
  const scorerName = useScorerNames();
  const maxWidth = props.maxWidth === undefined ? RESULTS_MAX_WIDTH : props.maxWidth;
  // A column count is the host's opinion about the GRID; the list arrangement
  // is one column by definition and has nothing to say to it.
  // The compact arm's caption: the host's word is drawn, the pair's own is
  // not, and `headingVisible` overrides either way — see that prop.
  const compactHeadingSeen = props.headingVisible ?? props.heading !== undefined;
  /* `toolbarSticky={false}` is the switch and it covers both pins:
     `stickyToolbar` only says where a row that sticks stands. */
  const toolbarPin =
    props.toolbarSticky === false
      ? undefined
      : toolbarPinStyle(props.stickyToolbar);
  // The chips' own height, from the theme they are drawn in — see
  // `toolbarRowMinHeight`.
  const { token } = antdTheme.useToken();
  /* The DEFAULT pin, and the host's explicit one takes precedence: a row
     carrying both would be pinned twice at two offsets, and which one wins
     would be whichever declaration the cascade happened to resolve last. */
  const defaultPin = props.stickyToolbar === undefined && props.toolbarSticky !== false;
  const toolbarClass = defaultPin
    ? `${RESULTS_TOOLBAR_CLASS} ${RESULTS_TOOLBAR_STICKY_CLASS}`
    : RESULTS_TOOLBAR_CLASS;
  /* The reserve is written whether or not the row pins, and that is the
     point: a height that only exists while pinned is a height that changes
     when the pin engages. */
  const toolbarBox: CSSProperties = {
    minBlockSize: toolbarRowMinHeight(token.controlHeight),
    ...(defaultPin
      ? ({ [RESULTS_TOOLBAR_TOP_VAR]: toolbarTopLength(props.toolbarTop) } as CSSProperties)
      : {}),
    ...toolbarPin,
  };
  const toolbarFit = useToolbarFit();
  /* Hoisted and deduped by `href` (React 19), and not mounted at all when
     nothing carries the class — a sheet whose only selector is a class no
     node has is dead weight in the document. */
  const toolbarSheet = defaultPin ? (
    <style href={RESULTS_TOOLBAR_STYLE_HREF} precedence="default">
      {toolbarStickyCss()}
    </style>
  ) : null;
  const columnRules =
    props.columns === undefined || props.layout === "list"
      ? null
      : resultsColumnsCss(props.columns);
  /**
   * The tracks the NODE carries, which is the only declaration a browser
   * actually resolves for it.
   *
   * An inline style beats a stylesheet rule at any specificity, so the pane
   * must not write the auto-fill default onto the same node the column sheet
   * targets: a fixed count is written inline (one number, no cascade to run)
   * and a map leaves the property unset inline so its own rungs — base plus
   * container queries — are the only ones in play.
   */
  const gridStyle: CSSProperties =
    props.layout === "list"
      ? RESULTS_LIST
      : columnRules === null
        ? RESULTS_GRID
        : typeof props.columns === "number"
          ? { ...RESULTS_GRID, gridTemplateColumns: fixedColumns(props.columns) }
          : RESULTS_GRID_UNSET_COLUMNS;

  /** The one arrangement, loaded or loading: the placeholders stand in the
   * tracks the cards will take. */
  const arrange = (
    cells: ReactNode,
    attributes: HTMLAttributes<HTMLDivElement> & { readonly "data-testid": string }
  ): ReactElement => {
    const grid = (
      <div
        {...attributes}
        style={gridStyle}
        data-layout={layout}
        // The class carries the host's column count; without one it is absent
        // and the `auto-fill` default is the only rule in play.
        {...(columnRules !== null
          ? {
              className: RESULTS_COLUMNS_CLASS,
              "data-columns":
                typeof props.columns === "number" ? String(props.columns) : "responsive",
            }
          : {})}
      >
        {columnRules !== null ? (
          <style href={RESULTS_COLUMNS_STYLE_HREF} precedence="default">
            {columnRules}
          </style>
        ) : null}
        {cells}
      </div>
    );
    // A map is compared against its container's width, which cannot be the
    // grid's own.
    return columnRules !== null && typeof props.columns !== "number" ? (
      <div className={RESULTS_COLUMNS_BOX_CLASS}>{grid}</div>
    ) : (
      grid
    );
  };

  return (
    <SkinTheme
      surface="base"
      data-testid="search-results-pane"
      {...(props.mode !== undefined ? { mode: props.mode } : {})}
      style={{
        width: "100%",
        ...(maxWidth !== null ? { maxWidth } : {}),
      }}
    >
      {toolbarSheet}
      <SearchResults {...(props.enabled !== undefined ? { enabled: props.enabled } : {})}>
        {(bag) => (
          <Flex
            vertical
            gap={spacing[4]}
            // The box the results arrive into — see `reserve`. Only until the
            // FIRST answer lands: a floor under rows already on screen would
            // hold a gap open under a short page for the rest of the session.
            {...(props.reserve !== undefined && bag.state.status === "loading"
              ? { style: { minBlockSize: props.reserve } }
              : {})}
          >
            {props.lead !== undefined && (
              <div data-testid="search-results-lead">{props.lead}</div>
            )}
            {props.header === "compact" ? (
              /* No box of its own — see `COMPACT_STACK`. The three rows are
                 items of the results COLUMN, so the toolbar between them has a
                 parent as tall as the feed to travel in. */
              <Flex
                vertical
                gap={spacing[2]}
                style={COMPACT_STACK}
                data-testid="search-results-header-compact"
              >
                <Typography.Title
                  ref={headingRef}
                  tabIndex={-1}
                  level={props.headingLevel ?? 4}
                  style={compactHeadingSeen ? { margin: 0 } : visuallyHidden}
                  data-testid="search-results-heading"
                  data-heading={compactHeadingSeen ? "seen" : "hidden"}
                >
                  {props.heading ?? t(SEARCH_I18N_KEYS.resultsTitle)}
                </Typography.Title>
                <div
                  className={toolbarClass}
                  data-testid="search-results-toolbar"
                  style={{ ...COMPACT_TOOLBAR, ...toolbarBox }}
                >
                  {props.toolbarLead !== undefined && (
                    <div style={TOOLBAR_HOST_LEAD} data-testid="search-toolbar-lead">
                      {props.toolbarLead}
                    </div>
                  )}
                  {props.toolbar}
                </div>
                {/* The line the count will take. Here it is a row of its own
                    above the feed, so a late number would push the cards. */}
                {bag.state.status === "loading" ? (
                  <Typography.Text aria-hidden="true" data-testid="search-count-pending">
                    {"\u00A0"}
                  </Typography.Text>
                ) : (
                  <Count bag={bag} />
                )}
              </Flex>
            ) : (
              /* D452 — the heading is its OWN row, at the column's full width,
                 and the row that pins is the controls. See `WIDE_HEADING_ROW`.
                 Both are direct children of the results column: the toolbar
                 has a parent as tall as the feed to travel in, and the heading
                 has the whole measure to set its line in. */
              <>
                <div style={WIDE_HEADING_ROW} data-testid="search-results-heading-row">
                  <Typography.Title
                    ref={headingRef}
                    tabIndex={-1}
                    level={props.headingLevel ?? 4}
                    style={WIDE_HEADING}
                    data-testid="search-results-heading"
                  >
                    {props.heading ?? t(SEARCH_I18N_KEYS.resultsTitle)}
                  </Typography.Title>
                </div>
                <Flex
                  ref={toolbarFit.ref}
                  align="center"
                  gap={spacing[3]}
                  className={toolbarClass}
                  data-testid="search-results-toolbar"
                  style={{ ...TOOLBAR_ROW, ...toolbarBox }}
                >
                  {/* The surface's own item, at the head of the row. Ahead of
                      the count's half rather than inside it: that half is a
                      reservation, and a host node sharing it would be sharing
                      the slack the reservation exists to absorb. See `TOOLBAR_HOST_LEAD`. */}
                  {props.toolbarLead !== undefined && (
                    <div style={TOOLBAR_HOST_LEAD} data-testid="search-toolbar-lead">
                      {props.toolbarLead}
                    </div>
                  )}
                  {/* The elastic half, present whether or not there is a
                      count in it — see TOOLBAR_LEAD. It is what holds the
                      controls against the trailing edge in the frame before
                      the number arrives, so nothing travels when it does. */}
                  <div style={TOOLBAR_LEAD} data-testid="search-results-toolbar-lead">
                    <CountSlot bag={bag} />
                  </div>
                  {/* `wrap`: when the group itself is wider than the line it
                      was given, its own controls fold onto another one rather
                      than the last of them being cut by the edge. */}
                  <Flex
                    align="center"
                    gap={spacing[3]}
                    wrap
                    style={TOOLBAR_END}
                    data-testid="search-results-toolbar-end"
                  >
                    <ToolbarLevelContext.Provider value={toolbarFit.level}>
                      {props.toolbar}
                    </ToolbarLevelContext.Provider>
                  </Flex>
                </Flex>
              </>
            )}

            <DegradationNotice
              degradations={bag.degradations}
              variant={props.degradationNotice ?? "banner"}
              scorerName={scorerName}
            />

            {/* ABOVE the results and in the SAME frame as them. Under them
                and asynchronously is where it was, and both halves of that
                pushed a page a person had started reading. */}
            {props.otherCategories === true && (
              <OtherCategoriesLine
                {...(props.enabled !== undefined ? { enabled: props.enabled } : {})}
                {...(props.categoryName !== undefined
                  ? { categoryName: props.categoryName }
                  : {})}
                {...(props.categoryHref !== undefined
                  ? { categoryHref: props.categoryHref }
                  : {})}
                {...(props.categoryNamesPending !== undefined
                  ? { categoryNamesPending: props.categoryNamesPending }
                  : {})}
              />
            )}

            <LoadList
              state={bag.state}
              testId="search"
              skeletonRows={6}
              loading={
                renderResults !== undefined
                  ? undefined
                  : arrange(
                      Array.from(
                        { length: Math.min(pageSize, RESULTS_SKELETON_MAX) },
                        (_, slot) => (
                          <div key={`slot-${String(slot)}`}>
                            {renderCardSkeleton !== undefined ? (
                              renderCardSkeleton(layout)
                            ) : (
                              <ResultCardSkeleton layout={layout} />
                            )}
                          </div>
                        )
                      ),
                      {
                        "data-testid": "search-results-skeleton",
                        "aria-hidden": true,
                        inert: true,
                      }
                    )
              }
              onRetry={bag.refetch}
              empty={
                <ExitPressedContext.Provider value={focusHeading}>
                  {props.renderEmpty !== undefined ? (
                    props.renderEmpty({
                      exits: (
                        <EmptyExits
                          {...(props.categoryFeatures !== undefined
                            ? { categoryFeatures: props.categoryFeatures }
                            : {})}
                        />
                      ),
                      query: searchState.q,
                    })
                  ) : (
                    <>
                      <EmptyState
                        icon={<EmptyArt />}
                        title={
                          <span style={EMPTY_TITLE}>
                            {t(SEARCH_I18N_KEYS.resultsEmpty)}
                          </span>
                        }
                        testId="search-empty"
                        style={EMPTY_HEAD}
                      />
                      <EmptyExits
                        {...(props.categoryFeatures !== undefined
                          ? { categoryFeatures: props.categoryFeatures }
                          : {})}
                        {...(props.renderEmptyExits !== undefined
                          ? { renderExtra: props.renderEmptyExits }
                          : {})}
                      />
                    </>
                  )}
                </ExitPressedContext.Provider>
              }
              failed={(error) => {
                // The window refusal is a DIFFERENT sentence from a failed
                // search, and both are different from "nothing found".
                const isWindow = errorCode(error) === SEARCH_WINDOW_EXCEEDED;
                return (
                  <ErrorAlert
                    testId={isWindow ? "search-window-exceeded" : "search-failed"}
                    thrown={error}
                    message={t(
                      isWindow
                        ? SEARCH_I18N_KEYS.resultsWindowExceeded
                        : SEARCH_I18N_KEYS.resultsLoadFailed
                    )}
                    retryLabel={t(SEARCH_I18N_KEYS.resultsRetry)}
                    onRetry={bag.refetch}
                  />
                );
              }}
            >
              {(items) => {
                const arrangement =
                  renderResults !== undefined ? (
                    renderResults(items)
                  ) : (
                    arrange(
                      items.map((item: SearchItem) => (
                        <div key={item.key}>
                          {renderCard !== undefined ? (
                            renderCard(item)
                          ) : (
                            <SearchResultCard item={item} />
                          )}
                        </div>
                      )),
                      { "data-testid": "search-results-grid" }
                    )
                  );
                return (
                  <div data-testid="search-results">
                    {wrapResults !== undefined
                      ? wrapResults(items, arrangement)
                      : arrangement}
                  </div>
                );
              }}
            </LoadList>

            <Pager bag={bag} />
            {props.footer}
          </Flex>
        )}
      </SearchResults>
    </SkinTheme>
  );
}
