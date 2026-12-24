/**
 * `<ListingCard>` — the one component of this pair that another pair renders.
 *
 * `@stapel/search-react` takes a `renderCard` slot and the container fills it
 * with this (spec §3.7 / §6.2 item 1). The two pairs never import each other;
 * the CONTAINER is the seam, which is why this component takes a plain card
 * row and a plain `href` rather than reaching for a router.
 *
 * ── The CARD is the link ───────────────────────────────────────────────────
 *
 * Owner ruling (2026-08-28, from the live stand): a card carrying its own
 * "view" button is plainly wrong. The card used to render a separate "Open"
 * control under its own content — a full-width primary button captioned with
 * `listings.card.open` — so a person looking at a photo, a price and a title
 * had to find and press a fourth thing to act on the three they were reading.
 * Nothing on a classified works that way: the card IS the target, and the only
 * separate control on it is the favourite heart.
 *
 * So the price, the title, the badges and the location live INSIDE one anchor
 * that covers the whole card, and `listings.card.open` is retired rather than
 * left orphaned in three catalogues.
 *
 * What that must not cost is the anchor semantics won earlier: this is a real
 * `<a href>`, so middle-click opens a tab, ⌘-click opens a tab, "copy link
 * address" works and a crawler can follow it. It is NOT an `onClick` on a div,
 * which is the shape every "whole card clickable" rewrite reaches for first
 * and which has none of those properties.
 *
 * ── One click, one navigation ──────────────────────────────────────────────
 *
 * `href` and `onOpen` used to be two optional props, and a card given both
 * navigated TWICE: the handler ran, and the browser then followed the anchor
 * that was still on the button. They are now three arms of a union — link,
 * button, or neither — and `linkComponent` rides on the link arm so a
 * container can hand in its router's `<Link>` and keep the anchor.
 *
 * ── The accessible name is the TITLE, and only the title ───────────────────
 *
 * An anchor's name is computed from its contents unless it is given one, and
 * the contents here are a photo, a price, three badges and a place: a screen
 * reader reading a list of forty of those announces forty paragraphs. The
 * anchor therefore carries an explicit `aria-label` — the listing's title,
 * nothing else — and everything inside it stays readable by ordinary browsing.
 * A listing with no title falls back to `listings.card.untitled`, because a
 * link announced as nothing is worse than one announced as untitled.
 *
 * ── The photos moved OUT of the anchor, and the card became a ROW ─────────
 *
 * Both from the same measurement of the live desktop SERP, in list view:
 * **one card per screen** — 974×835, of which the photograph was 974×731 —
 * showing a SINGLE photo, with no carousel, and that photo inside the anchor.
 * The phone card beside it was correct on every count.
 *
 * The photo used to be inside the anchor on the argument that a still `<img>`
 * in a link is just a bigger link, which is true and stops being true the
 * moment there is more than one photo: a swipeable strip is a control, a link
 * may not contain one, and a horizontal swipe that ends inside an `<a>` is a
 * swipe the browser may deliver as a click. So the strip is a SIBLING of the
 * anchor — the arrangement `<ListingSerpCard>` has always used, and the reason
 * the phone gallery works — and the anchor still covers everything a person
 * READS. `<ListingPhotoStrip>` is the one gallery both cards draw.
 *
 * The row is the other half. A grid card handed a full-page-wide track keeps
 * its shape and becomes a banner; this card now asks its OWN width
 * (`@container`, see {@link LISTING_CARD_ROW_MIN}) and lays the photo beside
 * the text above 560px. In a grid its column is never that wide, so nothing
 * about the grid changes; in a list several rows fit a screen, which is the
 * only reason a list exists.
 *
 * ── Why the heart is a row under the card and not floating on the photo ────
 *
 * Because for a signed-out visitor — which is most of the traffic a storefront
 * gets — the heart is BLOCKED, and a blocked control states its reason as text
 * beside it. There is nowhere to put that sentence on top of a photograph. The
 * heart therefore sits in its own row beneath the content, outside the anchor
 * (a button inside a link is neither valid nor operable), where the reason has
 * a line to live on.
 *
 * ── What it renders without asking the server anything else ────────────────
 *
 * Badges. `features_badges` is a stored DAO projection, and a DAO carries the
 * display config beside the value, so `formatFeatureValue` can render
 * "1200 W" from the row alone — no category fetch, no second request per
 * card. That property is the whole reason the projection exists, and it is
 * what makes a grid of forty cards cost one query.
 *
 * ── The heart is never hidden, and never explained by hover ────────────────
 *
 * A visitor sees it, blocked, with the reason IN WORDS beside it and the
 * sign-in link the container supplies (`signIn`, typically `?next=<current>`).
 * Hiding it would teach nobody that favourites exist (private-space canon
 * §6.3, spec §6.2 item 6). The reason itself goes through the shared
 * `<GatedControl>`, which renders it as text linked by `aria-describedby` —
 * a disabled antd button receives no pointer events and is not focusable, so
 * the `Tooltip` this component used to offer as a "quieter" volume was a
 * reason nobody could read on any device. The heart itself is never
 * html-`disabled` in ANY volume for the same reason: it carries
 * `aria-disabled` and a live handler, and refuses on ACTIVATION (the gate
 * makes `toggle` a no-op). An inert control cannot be tapped, cannot be
 * focused, and cannot disclose anything. That arm is gone; `blockedReason`
 * is "text" (reason + door), "line" (reason alone, for a grid), or
 * "popover" — the reason and the door disclosed on the heart itself, with
 * the reason still in the accessibility tree. The third arm is NOT the old
 * tooltip back under a new name; see `ListingCardBlockedReason` for what
 * changed and why.
 */
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { Card, Flex, Typography, theme as antdTheme } from "antd";
import type { CardProps, GlobalToken } from "antd";
import { SKIN_CAROUSEL_SLIDE_CLASS, SkinTheme } from "@stapel/tokens-antd/skin";
import { useActionGate, useT } from "@stapel/core";
import type { LinkComponent, SignInCtaProp } from "@stapel/core";
import { cssVar, radii, spacing } from "@stapel/tokens";
import type { ListingCard as ListingCardData } from "../api/types.js";
import { asFeatureDaoList } from "../model/features.js";
import type { FeatureCopySource } from "../model/features.js";
import { lifecycleCaption } from "../model/status.js";
import { isListingViewed } from "../model/engagement.js";
import { useEngagedListing } from "../headless/Engagement.js";
import { useFavoriteToggle } from "../headless/Favorites.js";
import { FavoriteHeart } from "./favorite.js";
import {
  LISTING_ACTIONS_CLASS,
  LISTING_ACTIONS_OVERLAY_CLASS,
  LISTING_CARD_ACTION_CLASS,
} from "./actionRow.js";
import { LISTINGS_I18N_KEYS } from "../i18n/keys.js";
import { CARD_SPEC_LINE_CLASS, CardBadges, CardSpecLine } from "./CardBadges.js";
import { SignInLink } from "./SignInLink.js";
import { PHOTO_LINK_CLASS, ListingPhotoStrip } from "./ListingPhoto.js";
import { ListingPrice } from "./ListingPrice.js";
import {
  CARD_CLAMP_STYLE_HREF,
  LOCATION_CLAMP_CLASS,
  TITLE_CLAMP_CLASS,
  cardClampCss,
} from "./titleClamp.js";
import type { CategoryFeaturesProp, ThemeModeProp } from "./types.js";

/**
 * How the card opens — ONE of three, and the type says so.
 *
 * It used to be two optional props, and a caller that passed both got two
 * navigations for one click: the handler ran and the browser then followed the
 * anchor anyway. The storefront worked around it by passing `onOpen` only,
 * which cost it a real anchor (no middle-click, no "open in new tab", nothing
 * for a crawler to follow) on the most linkable element in the app.
 *
 * So the union has three arms and no fourth: a link, a button, or neither.
 * `linkComponent` belongs to the link arm because it IS the link — handing a
 * `<Link>` to a card that navigates by callback would be two answers to one
 * question again.
 */
export type ListingCardOpenProps =
  | {
      /** Where the card leads. A plain path — the pair never calls
       * `window.location` and never builds a router descriptor. */
      readonly href: string;
      /** The host's `<Link>`, so the click stays inside the SPA. Absent: an
       * antd link-button carrying the `href`, which reloads the page in a
       * router app — correct, just not fast. */
      readonly linkComponent?: LinkComponent;
      readonly onOpen?: undefined;
    }
  | {
      /** The card opens by callback: rendered as a button, with no `href` for
       * the browser to follow after the handler has already navigated. */
      readonly onOpen: (id: number) => void;
      readonly href?: undefined;
      readonly linkComponent?: undefined;
    }
  | {
      /** No open control at all — a card inside a screen that is already the
       * listing. */
      readonly href?: undefined;
      readonly onOpen?: undefined;
      readonly linkComponent?: undefined;
    };

/**
 * How loudly a blocked favourite states its reason on THIS surface.
 *
 * `"text"` (the default) is the sentence under the controls, with the sign-in
 * door beside it — the right volume for a card that stands alone.
 *
 * `"line"` collapses it to the reason alone, no door: a grid of forty cards
 * repeating "sign in to do this — sign in" forty times is not forty pieces of
 * help, it is the loudest thing on the page, and every one of those doors
 * leads where the header's own sign-in button already leads.
 *
 * `"popover"` takes the standing copy out of the card's layout entirely: the
 * reason and the door render in a disclosure anchored to the heart itself,
 * opening on hover AND focus AND click/tap, while a visually-hidden copy of
 * the reason stays wired to the button via `aria-describedby`.
 *
 * This docstring used to end "there is no third setting", on the argument
 * that the only way to be quieter than a line of text is to hide the reason
 * behind hover, and hover does not exist on the device most of these cards
 * are read on. Half of that argument held up and half was answered. What
 * held: the desktop walk measured the standing caption printed under EVERY
 * card — 24 copies per screen — and the product ruling is that the door
 * belongs on interaction, not as standing copy; a pooled scope and a
 * per-card line are both still STANDING copy, so neither volume above can
 * satisfy it. What was answered: the disclosure is not hover-gated (a tap
 * opens it, so a thumb is one gesture from the reason — the same distance
 * as a cursor), its anchor is never an html-disabled control (the events
 * arrive), and the reason never leaves the accessibility tree. Interaction
 * disclosure keeps the reason one gesture away on both pointer and touch;
 * what it stops doing is shouting it twenty-four times. Mechanics in
 * `GateReasonPopover`.
 */
export type ListingCardBlockedReason = "text" | "line" | "popover";

/**
 * ONE ROLE, ONE SCALE — the card title and the card price, wherever a card is
 * drawn.
 *
 * Measured on the live storefront at 1440: the SERP list card priced at 22px
 * and the grid card at 16px, the same role rendered two ways inside one
 * product, which is worse than any gap against a reference. The titles were
 * 16px on both against the reference's 18px desktop tier.
 *
 * Two things this fixes at once, and the second is the reason it is CSS and
 * not a style object:
 *
 *  - the SERP price read `fontSize.xl.fontSize` — a NUMBER imported from
 *    `@stapel/tokens`, which is the DEFAULT theme's ladder (xl 22/30). A
 *    brand that publishes its own ladder (this one is lg 18/22, xl 21/26)
 *    never reached the component, because a JS import is resolved at build
 *    time and a brand is chosen at run time. Reading the custom property
 *    instead is what makes the brand's ladder the one that applies.
 *  - one declaration per role, in one place, rather than a size at each call
 *    site. A second call site is how the two scales parted in the first
 *    place.
 *
 * This shared scale is the results ROW's: `md` on a narrow card and `lg` once
 * the card is wide enough to be a row, asked of the card rather than of the
 * window. The grid tile has a hierarchy of its own, see
 * {@link CARD_TILE_DEFAULTS}. Weight is NOT set here — the price is
 * `<Typography.Text strong>` and the brand's own `fontWeightStrong` decides
 * what strong means.
 */
/**
 * THE SELLER-TRUST PANEL'S COLUMN — a fixed 220px on the card's trailing edge.
 *
 * Measured on the reference's results row: 980px of card holding a photo, the
 * text lines, and a 220px panel carrying the seller's name, a one-line rating,
 * two badges and both verbs. Fixed rather than a flexible remainder, because a
 * remainder makes the panel's width a function of the title's length and the
 * verbs then change size row to row.
 *
 * Only in the ROW arm. Below the row threshold the card is a stacked tile and
 * a 220px column beside a 260px card is not a layout — the panel's parts fall
 * back into the reading column in source order.
 */
export const CARD_PANEL_CLASS = "stapel-listing-card-panel";
export const CARD_PANEL_WIDTH = 220;

export const CARD_TITLE_CLASS = "stapel-listing-card-title";
export const CARD_PRICE_CLASS = "stapel-listing-card-price";

/** The class the whole-card target carries, for {@link cardTargetCss}. */
export const CARD_TARGET_CLASS = "stapel-listing-card-target";
/** The class the card's OUTER box carries — the size container the row layout
 * is asked about. A container cannot answer a query about itself, which is why
 * this is a wrapper and not the frame. */
export const CARD_QUERY_CLASS = "stapel-listing-card-q";
/** The class the media/reading frame carries. */
export const CARD_FRAME_CLASS = "stapel-listing-card-frame";
/** The class the photo strip's box carries. */
export const CARD_MEDIA_CLASS = "stapel-listing-card-media";
/** The class the reading column carries. */
export const CARD_MAIN_CLASS = "stapel-listing-card-main";
/** Added to the frame by a card whose media is FULL-BLEED when stacked
 * (`<ListingCard>`), so the row arm gets the inset the stacked arm does not. */
export const CARD_BLEED_CLASS = "stapel-listing-card-bleed";

/**
 * The class an ALREADY-SEEN card carries — the mark every mature classified
 * puts on a result you have opened before, and the reason a shopper on their
 * third evening of the same search is not re-reading the same twenty offers.
 *
 * All three card surfaces take it, and all three take it on their OUTER box,
 * so the rule below can reach the photo and the reading column while leaving
 * the favourite heart at full strength: a dimmed heart reads as a disabled
 * heart, and the one control on the card must not look switched off because
 * the card behind it is old news.
 */
export const CARD_VIEWED_CLASS = "stapel-listing-card-seen";

/**
 * The class that makes a card LOOK like a target.
 *
 * Measured on a live 1440px grid before this pack: `box-shadow: none`,
 * `transform: none`, the border unchanged and `cursor: auto` — a card that
 * opens a listing and gives a person no reason to believe it does. antd's own
 * `hoverable` was not used: it hard-codes `boxShadowCard` and nothing else, so
 * it cannot state a border and cannot be told to stand still for somebody who
 * asked their system for less motion.
 */
export const CARD_HOVER_CLASS = "stapel-listing-card-hoverable";

/**
 * How far a seen card is dimmed.
 *
 * OPACITY and not a colour, which is the whole reason this needs no dark-mode
 * arm: opacity composites the card against whatever ground the theme painted,
 * so the same number is a grey card on a white page and a dim card on a black
 * one. A `color` here would have to be picked twice, and the second pick is
 * the one nobody photographs. 0.55 is far enough to sort seen from unseen at
 * a glance and not so far that the price stops being readable — a seen
 * listing is still a listing, not a disabled control.
 *
 * A host that wants another value sets `--listing-viewed-opacity` on any
 * ancestor; the rule reads the property and falls back to this.
 */
export const LISTING_VIEWED_OPACITY = 0.55;

/** The `href` the hoisted card stylesheet is deduplicated by. */
export const CARD_TARGET_STYLE_HREF = "stapel-listings-card-target";

/**
 * The card's own inline size above which it stops being a card and becomes a
 * ROW.
 *
 * Measured on the live desktop SERP in "list" view: **one card per screen**,
 * 974×835, of which the photograph was 974×731 — a grid card handed a
 * full-page track and asked to keep its shape. A shopper comparing offers got
 * one offer per scroll.
 *
 * 560px is the width at which a 4:3 photo stops being a banner: below it a
 * two-column row leaves the text nothing, above it the photo is a thumbnail
 * beside a paragraph. A `@container` query rather than a media query because
 * the card does not know the viewport and must not care: the same card is a
 * grid cell 300px wide on a 1440px screen and a full-width row on a 700px one,
 * and only its OWN width decides which it is.
 */
export const LISTING_CARD_ROW_MIN = 560;

/**
 * The class on `<ListingCard>`'s own surface, and on its skeleton's.
 *
 * Below {@link LISTING_CARD_ROW_MIN} the card is a TILE: no outline and no
 * fill, the photograph carries the shape and the text sits on the page under
 * it. Every tile rule hangs off this class inside one `@container` arm, so the
 * row arm and `<ListingSerpCard>` are out of its reach.
 */
export const CARD_TILE_CLASS = "stapel-listing-card-tile";

/** The page's text colour at a few percent: translucent, so it shows on
 * whatever ground the page has, in either theme. */
function tint(percent: number): string {
  return `color-mix(in srgb,${cssVar("text")} ${String(percent)}%,transparent)`;
}
/** What a skeleton's photo and bars are painted with. */
export const CARD_FILL: string = tint(10);

/** On the root of a card that is still loading. */
export const CARD_SKELETON_CLASS = "stapel-listing-card-skeleton";
/** On each bar standing in for a line of text. */
export const CARD_BONE_CLASS = "stapel-listing-card-bone";

/** Below this width of its own a tile's photo is square: two across on a phone
 * a 4:3 picture is less than half of the card. */
export const LISTING_CARD_SQUARE_MAX = 240;

/**
 * What a host may restyle on the tile, with the value used when it does not.
 *
 * Each is read as `var(--stapel-listing-card-<name>, <default>)` and declared
 * nowhere, so setting one on `:root` or on any ancestor is enough: no
 * selector to outrank and no `!important`.
 */
export const CARD_TILE_DEFAULTS = {
  "price-size": "20px",
  "title-size": "15px",
  "meta-size": "13px",
  "photo-radius": "var(--stapel-radius-xl)",
  "photo-ratio": "4 / 3",
  "photo-zoom": "1.04",
} as const;

function tileVar(name: keyof typeof CARD_TILE_DEFAULTS, fallback?: string): string {
  return `var(--stapel-listing-card-${name},${fallback ?? CARD_TILE_DEFAULTS[name]})`;
}

/** The photo's width in the row arm. Wide enough to read the goods, narrow
 * enough that several rows fit a screen — the whole point of a list. */
export const LISTING_CARD_ROW_MEDIA = 260;

/**
 * The one rule an inline style cannot express: `:focus-visible`.
 *
 * A whole-card link is the largest focus target on a results page and it must
 * SHOW that it has focus — a keyboard visitor tabbing a grid of forty cards
 * with no ring has no idea which one Enter will open. The outline is drawn
 * from the theme's own focus colour, which arrives as a custom property on the
 * element (the sheet is static, so one hoisted copy serves either theme).
 *
 * `--listing-*` rather than `--stapel-*`: the `--stapel-` namespace is the
 * design system's ROLE catalogue and this is a component's private plumbing.
 */
export function cardTargetCss(): string {
  const q = `.${CARD_QUERY_CLASS}`;
  const frame = `.${CARD_FRAME_CLASS}`;
  const media = `.${CARD_MEDIA_CLASS}`;
  const main = `.${CARD_MAIN_CLASS}`;
  const bleed = `.${CARD_BLEED_CLASS}`;
  const hover = CARD_HOVER_CLASS;
  // Doubled, so that it outranks antd's runtime sheet and the hover rule.
  const tile = `.${CARD_TILE_CLASS}.${CARD_TILE_CLASS}`;
  const focused = `:has(.${CARD_TARGET_CLASS}:focus-visible)`;
  const picture = `.${SKIN_CAROUSEL_SLIDE_CLASS}>*`;
  const pop = `${tile} [data-pop] svg`;
  return [
    // ONE ROLE, ONE SCALE — see CARD_TITLE_CLASS. Custom properties, so the
    // BRAND's ladder applies rather than the default theme's numbers compiled
    // in at build time.
    //
    // The tier asks the CARD's width, not the window's, and at the SAME
    // threshold the row arm below uses: the big tier arrives exactly when the
    // card becomes a horizontal row and has the measure to carry it. A window
    // query would put an 18px title in a 280px grid tile on a wide screen,
    // which is the defect this package's container rule exists to prevent —
    // and `desktopSerpRow.test.tsx` refuses a `@media (min-width` in this
    // sheet for that reason. It caught this rule written the wrong way.
    // DOUBLED, and that is the whole reason this shipped inert the first time.
    // antd generates a per-theme class (`.css-wgezi7`) carrying Typography's
    // own font-size, injects it into <head> at RUNTIME — after this static
    // sheet — and it has the same specificity a single class has, so it wins
    // on order. Measured on the stand: the class was on the element, the
    // container was 1062px, the `@container` rule was in the sheet, and the
    // computed size was still antd's 16px. A `@container` wrapper adds no
    // specificity of its own.
    //
    // Doubling the class is (0,2,0) against antd's (0,1,0) and wins on
    // specificity rather than on order, which is the only thing that is
    // stable against a runtime-injected sheet.
    `.${CARD_TITLE_CLASS}.${CARD_TITLE_CLASS},.${CARD_PRICE_CLASS}.${CARD_PRICE_CLASS}{` +
      `font-size:var(--stapel-font-size-md);` +
      `line-height:var(--stapel-line-height-md)}`,
    `@container (min-width:${String(LISTING_CARD_ROW_MIN)}px){` +
      `.${CARD_TITLE_CLASS}.${CARD_TITLE_CLASS},.${CARD_PRICE_CLASS}.${CARD_PRICE_CLASS}{` +
      `font-size:var(--stapel-font-size-lg);` +
      `line-height:var(--stapel-line-height-lg)}}`,
    // The trust panel's column — see CARD_PANEL_CLASS. Doubled for the reason
    // every rule in this sheet is: a single class ties antd's runtime sheet
    // and loses on order.
    `.${CARD_PANEL_CLASS}.${CARD_PANEL_CLASS}{display:flex;flex-direction:column;` +
      `gap:${String(spacing[2])}px;min-inline-size:0}`,
    `@container (min-width:${String(LISTING_CARD_ROW_MIN)}px){` +
      `.${CARD_PANEL_CLASS}.${CARD_PANEL_CLASS}{` +
      `flex:0 0 ${String(CARD_PANEL_WIDTH)}px;` +
      `inline-size:${String(CARD_PANEL_WIDTH)}px}}`,
    `.${CARD_TARGET_CLASS}{display:block;color:inherit;text-decoration:none}`,
    `.${CARD_TARGET_CLASS}:focus-visible{outline:2px solid var(--listing-card-focus);outline-offset:2px}`,
    // A PRESS, answered where the press lands (D176). The rule is on the
    // TARGET rather than on the card's frame because that is the one element
    // all three surfaces share: the feed tile is a bare div with this anchor
    // over it and no card chrome at all, so a rule written for the frame
    // reached the two surfaces that have one and missed the phone's home
    // screen entirely. `matchMedia("(hover: hover)")` is false on that
    // device, which makes this the ONLY feedback a finger ever gets between
    // touching a tile and the next screen arriving.
    `.${CARD_TARGET_CLASS}{transition:transform 90ms ease}`,
    `.${CARD_TARGET_CLASS}:active{transform:scale(0.985)}`,
    `@media (prefers-reduced-motion:reduce){.${CARD_TARGET_CLASS}{transition:none}` +
      `.${CARD_TARGET_CLASS}:active{transform:none;opacity:0.9}}`,
    // The card asks about its OWN width, not the window's — see
    // `LISTING_CARD_ROW_MIN`.
    // The wrapper is also the card's own stacking context, so the heart and
    // the photo counter are layered inside the card and nowhere else on the
    // page, and a grid of one, so a host that sets the wrapper's height sets
    // the card's.
    `${q}{container-type:inline-size;isolation:isolate;` +
      `display:grid;grid-template-columns:minmax(0,1fr)}`,
    `${frame}{display:flex;flex-direction:column;min-inline-size:0}`,
    // THE MEDIA WELL IS CLIPPED TO THE CARD'S OWN CORNER (D180).
    //
    // The photo strip runs edge to edge at the top of a stacked card, so the
    // card's rounded corner is the corner of the PICTURE. It was not being
    // cut to it: the well was a square box inside a rounded card, and each
    // carousel slide carried a radius of its own — so a multi-photo tile drew
    // a rounded sliver of the next photograph in the corner where the card's
    // curve should be, and every row of tiles on the live feed read as a set
    // of pictures with a torn right edge. One radius, stated by the card,
    // applied to the box that holds the pictures; the slides inside it are
    // square because the well is what has the shape.
    // `position:relative` is the containing block the favourite overlay is
    // pinned inside (see `LISTING_ACTIONS_OVERLAY_CLASS`). A `relative` with
    // no offsets moves no pixel of what is already in the well.
    `${media}{position:relative;min-inline-size:0;overflow:hidden;` +
      `border-start-start-radius:var(--listing-card-radius);` +
      `border-start-end-radius:var(--listing-card-radius)}`,
    `${media} .${SKIN_CAROUSEL_SLIDE_CLASS}{border-radius:0}`,
    `${main}{display:flex;flex-direction:column;flex:1 1 auto;min-inline-size:0}`,
    // The row arm. `align-items:flex-start` so a short text column does not
    // stretch the photo, and a fixed media basis so the picture cannot grow
    // into the 974px banner the live SERP was measured at.
    `@container (min-width:${String(LISTING_CARD_ROW_MIN)}px){` +
      `${frame}{flex-direction:row;align-items:flex-start}` +
      `${media}{flex:0 0 ${String(LISTING_CARD_ROW_MEDIA)}px;` +
      // Inset on every side in the row arm, so the photo is a rounded block
      // beside the text rather than two rounded corners and two square ones.
      `border-radius:var(--listing-card-radius);` +
      `max-inline-size:${String(LISTING_CARD_ROW_MEDIA)}px}` +
      // A full-bleed stacked card has no padding of its own to give the row
      // arm, so the row arm states its own; the reading column's padding is
      // what separates the two.
      `${bleed}{padding-block:var(--listing-card-inset);` +
      `padding-inline-start:var(--listing-card-inset)}` +
      `}`,
    // A linked slide. `display:block` kills the inline baseline gap under the
    // picture, which on a grid of tiles reads as cards of unequal height; the
    // ring is for a browser that focuses an `aria-hidden` anchor anyway.
    `.${PHOTO_LINK_CLASS}{display:block}`,
    `.${PHOTO_LINK_CLASS}:focus-visible{outline:2px solid var(--listing-card-focus);outline-offset:2px}`,
    // The card says it is a target. Two properties, both from the theme's own
    // tokens, and a transition that a person who asked for less motion does
    // not get.
    `.${hover}{transition:box-shadow 160ms ease,border-color 160ms ease}`,
    // HOVER IS FOR A POINTER THAT HAS ONE. Measured on the phone this loop
    // walks: `matchMedia("(hover: hover)")` is false, and an unguarded
    // `:hover` on a touch device is worse than absent — it latches after a
    // tap and leaves one tile lit until something else is touched.
    //
    // The tile answers with its photograph: the picture grows inside its own
    // slide, which clips it. The slide keeps its box, because the hover-scrub
    // and the swipe measure slides.
    `@media (hover:hover){.${hover}:hover{` +
      `box-shadow:var(--listing-card-hover-shadow);` +
      `border-color:var(--listing-card-focus)}` +
      `${tile} ${picture}{transition:transform 400ms ease}` +
      `${tile}:hover ${picture}{transform:var(--listing-photo-zoom,none)}}`,
    // PRESSED, and not the same thing as hovered. The card had a hover state
    // and nothing at all on the way down, so a tap on a phone — where there
    // is no hover to begin with — gave no feedback between the finger landing
    // and the next screen arriving. The lift is TAKEN AWAY rather than
    // increased: a pressed card is a card pushed into the page, which is the
    // one direction a shadow can say without a second token.
    `.${hover}:active{box-shadow:none;border-color:var(--listing-card-focus)}`,
    // The photo is the largest target on the tile and is its own link, so it
    // answers a press on its own — the card behind it may not be under the
    // finger at all.
    `.${PHOTO_LINK_CLASS}:active{opacity:0.88}`,
    // THE TILE — see CARD_TILE_CLASS. After the hover and pressed rules, which
    // it ties on specificity and has to win over: a shadow under a card with
    // no surface is a shadow under nothing.
    `@container not (min-width:${String(LISTING_CARD_ROW_MIN)}px){` +
      `${tile}{border:0;background:none;box-shadow:none;` +
      `--listing-card-top:${String(spacing[2])}px;--listing-card-side:${String(spacing[1] / 2)}px}` +
      // The ring goes round the whole tile: round the text alone, its top edge
      // is painted under the photograph.
      `${tile}${focused}{outline:2px solid var(--listing-card-focus);outline-offset:2px;` +
      `border-radius:${tileVar("photo-radius")}}` +
      `${tile}${focused} .${CARD_TARGET_CLASS}{outline:0}` +
      `${tile} .${CARD_PRICE_CLASS}{font-size:${tileVar("price-size")};line-height:1.2;` +
      `font-variant-numeric:tabular-nums}` +
      `${tile} .${CARD_TITLE_CLASS}{font-size:${tileVar("title-size")};line-height:1.35}` +
      `${tile} .${CARD_SPEC_LINE_CLASS},${tile} .${LOCATION_CLAMP_CLASS}{font-size:${tileVar("meta-size")};line-height:1.4}` +
      `${tile} ${media}{border-radius:${tileVar("photo-radius")};` +
      `--listing-photo-corner:${tileVar("photo-radius")};` +
      // Gives a listing with no photo, or one still loading, a shape. Faint,
      // because "No photo" is written on it.
      `background:${tint(4)};` +
      `--listing-photo-ratio:${tileVar("photo-ratio")};` +
      `--listing-photo-zoom:scale(${tileVar("photo-zoom")})}` +
      `${pop}{animation:stapel-listing-pop 300ms ease}}`,
    `@container (max-width:${String(LISTING_CARD_SQUARE_MAX - 0.02)}px){` +
      `${tile} ${media}{--listing-photo-ratio:${tileVar("photo-ratio", "1")}}}`,
    `@keyframes stapel-listing-pop{50%{transform:scale(1.3)}}`,
    // The skeleton. A bar is the text element itself with nothing written in
    // it, so its line is as tall as the line that replaces it; the clip is
    // what makes it look thinner than that.
    `.${CARD_BONE_CLASS}{background:${CARD_FILL};` +
      `clip-path:inset(15% 0 round ${String(radii.sm)}px)}`,
    `.${CARD_SKELETON_CLASS}{animation:stapel-listing-pulse 1s ease-in-out infinite alternate}`,
    `@keyframes stapel-listing-pulse{to{opacity:0.6}}`,
    `@media (prefers-reduced-motion:reduce){.${hover},${tile} ${picture}{transition:none}` +
      `${tile} ${media}{--listing-photo-zoom:none}` +
      `${pop},.${CARD_SKELETON_CLASS}{animation:none}}`,
    // Forced colours paint every fill as the page's ground; an outline drawn
    // inwards keeps the placeholders visible without changing a box.
    `@media (forced-colors:active){` +
      `.${CARD_BONE_CLASS},.${CARD_SKELETON_CLASS} ${media}` +
      `{outline:1px solid CanvasText;outline-offset:-1px}` +
      `.${CARD_BONE_CLASS}{clip-path:none}}`,
    // Already seen. The photo and everything inside the card's anchor dim
    // together; the heart is outside the anchor and stays as it was — see
    // CARD_VIEWED_CLASS.
    `.${CARD_VIEWED_CLASS} .${CARD_TARGET_CLASS},` +
      `.${CARD_VIEWED_CLASS} .${CARD_MEDIA_CLASS}` +
      `{opacity:var(--listing-viewed-opacity,${String(LISTING_VIEWED_OPACITY)})}`,
  ].join("");
}

/** The anchor: a block that inherits the card's own type colour rather than
 * painting every card's contents link-blue. */
const TARGET_STYLE: CSSProperties = {
  display: "block",
  color: "inherit",
  textDecoration: "none",
};

/** The callback arm's button, reset to look like the anchor does. A card that
 * is a target on one deployment and a card-plus-a-button on another would be
 * two different products. */
const BUTTON_TARGET_STYLE: CSSProperties = {
  ...TARGET_STYLE,
  width: "100%",
  padding: 0,
  border: "none",
  background: "none",
  font: "inherit",
  textAlign: "start",
  cursor: "pointer",
};

export interface ListingCardBaseProps
  extends ThemeModeProp,
    SignInCtaProp,
    CategoryFeaturesProp {
  readonly listing: ListingCardData;
  /** See {@link ListingCardBlockedReason}. Default `"text"`. */
  readonly blockedReason?: ListingCardBlockedReason;
  /** Extra chrome the container adds (a `promoted` tag from search, say —
   * DSA Art. 26 marking belongs to the pair that receives it). */
  readonly badge?: ReactNode;
  /** Hide the favourite control entirely — for a context where it makes no
   * sense (the owner's own dashboard). NOT a way to hide it from visitors. */
  readonly showFavorite?: boolean;
}

export type ListingCardProps = ListingCardBaseProps & ListingCardOpenProps;

/**
 * The card's own body, wrapped in whatever makes it openable: an anchor, a
 * button, or nothing at all.
 *
 * Exactly one of the three renders, so exactly one navigation happens per
 * click — the branch below has no arm in which both a handler and an `href`
 * reach the DOM.
 *
 * The BUTTON arm exists for a container that routes by callback. It wraps the
 * same content in a `<button>` reset to look like nothing, rather than drawing
 * a separate captioned control: a card that is a target on one deployment and
 * a card-plus-a-button on another would be two different products.
 *
 * Exported for this pair's OTHER card surfaces (`<ListingSerpCard>`,
 * `<ListingFeedCard>`) and for no one else — it is deliberately absent from
 * `src/default/index.ts`. Three cards each re-deriving "which of the three
 * arms is this" is three places for the double-navigation defect to come back;
 * one function is one place. The card surfaces differ in what they PUT inside
 * the target, never in how the target is made.
 */
export function CardTarget(
  props: ListingCardOpenProps & {
    readonly listingId: number;
    readonly label: string;
    /** The target's own test id. Each card surface names its own, so a screen
     * holding two kinds of card does not hand a test two elements under one
     * name. Default: the original card's. */
    readonly testId?: string;
    /** The body's test id on the arm where nothing opens. */
    readonly bodyTestId?: string;
    readonly children: ReactNode;
  }
): ReactElement {
  const { label, children } = props;
  const testId = props.testId ?? "listings-card-open";

  if (props.href !== undefined) {
    const Link = props.linkComponent;
    // The host's component is rendered as it comes: this pair has no CSS and
    // no way to hand its own styling to a foreign element. A wrapper element
    // around a link would be a click target that is not the link.
    return Link !== undefined ? (
      <Link
        href={props.href}
        aria-label={label}
        className={CARD_TARGET_CLASS}
        data-testid={testId}
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked()"
      >
        {children}
      </Link>
    ) : (
      <a
        href={props.href}
        aria-label={label}
        className={CARD_TARGET_CLASS}
        style={TARGET_STYLE}
        data-testid={testId}
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked()"
      >
        {children}
      </a>
    );
  }

  if (props.onOpen !== undefined) {
    const onOpen = props.onOpen;
    return (
      <button
        type="button"
        aria-label={label}
        className={CARD_TARGET_CLASS}
        style={BUTTON_TARGET_STYLE}
        data-testid={testId}
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked()"
        onClick={() => {
          onOpen(props.listingId);
        }}
      >
        {children}
      </button>
    );
  }

  // No open control at all — a card inside a screen that IS the listing.
  return (
    <div data-testid={props.bodyTestId ?? "listings-card-body"}>{children}</div>
  );
}

/**
 * What the card and its skeleton hand antd's `<Card>` alike, so that the two
 * cannot be two different boxes.
 *
 * The body's own padding is zero because the frame fills the card and the
 * photo runs edge to edge when it is stacked: padding here would be a strip of
 * card around a picture. {@link CARD_TEXT_STYLE} carries the inset instead, and
 * the row arm states its own (`--listing-card-inset`).
 */
export function cardChrome(token: GlobalToken): Pick<CardProps, "size" | "styles" | "style"> {
  return {
    size: "small",
    styles: { body: { minWidth: 0, padding: 0 } },
    style: {
      ["--listing-card-focus" as string]: token.colorPrimary,
      ["--listing-card-inset" as string]: `${String(token.paddingSM)}px`,
      // The card's OWN corner, handed to the media well so the picture is cut
      // to the same curve the row is drawn with.
      ["--listing-card-radius" as string]: `${String(token.borderRadiusLG)}px`,
      // The theme's own elevation, so the lift is the same one every raised
      // surface in the skin uses and it is right in both modes.
      ["--listing-card-hover-shadow" as string]: token.boxShadowSecondary,
    },
  };
}

/** The reading column's inset: the row's own, or the tile's tighter one. */
const TEXT_SIDE = "var(--listing-card-side,var(--listing-card-inset))";
export const CARD_TEXT_STYLE: CSSProperties = {
  minWidth: 0,
  padding: `var(--listing-card-top,var(--listing-card-inset)) ${TEXT_SIDE} var(--listing-card-inset)`,
};

export function ListingCard(props: ListingCardProps): ReactElement {
  const t = useT();
  // The engagement scope's answer laid over the row, when a container opened
  // one — the same object otherwise. A card fed by search carries no
  // `viewed`/`is_favorited` of its own; see `headless/Engagement.tsx`.
  const listing = useEngagedListing(props.listing);
  const favorite = useFavoriteToggle(listing.id, listing.is_favorited);
  const { token } = antdTheme.useToken();

  const badgeDaos = asFeatureDaoList(listing.features_badges);
  // The category's own option table, when the surface has it: a stored
  // `select` carries no table of its own, so without this a badge prints the
  // storage slug. Absent on a mixed grid, which is why it is optional. Read
  // by the FALLBACK arm of `<CardBadges>` only — an element that speaks the
  // card badge contract carries its own resolved copy.
  const copy: FeatureCopySource =
    props.categoryFeatures !== undefined
      ? { categoryFeatures: props.categoryFeatures }
      : {};
  const titleDaos = asFeatureDaoList(listing.features_title);

  const status = listing.status === undefined ? undefined : lifecycleCaption(listing.status);

  const favoriteGate = useActionGate(favorite.gate);
  const blockedReason = props.blockedReason ?? "text";
  // Absent on every response the fleet answers today, and a plain `false`
  // when it is — no dimming, no attribute, nothing said about it.
  const viewed = isListingViewed(listing);
  const title = listing.title ?? "";
  // The anchor's name is the TITLE and nothing else. A card with no title is
  // still a link, and a link announced as nothing is worse than one announced
  // as untitled.
  const targetLabel =
    title.length > 0 ? title : t(LISTINGS_I18N_KEYS.cardUntitled);

  /**
   * Everything a person READS on the card, in the order a classified reads it:
   * price, title, the seller's own spec line, the badges, the place. The
   * photos are not here — they are the strip beside this, outside the anchor.
   *
   * The search projection carries `title`, `price`, `currency`,
   * `location_label`, `image` and `published_at` and NO feature badges — so
   * every line below is conditional and the card has to look deliberate with
   * all of them absent. That is why the photo and the price carry the layout:
   * they are the two fields a result always has.
   */
  const content = (
    <Flex
      vertical
      gap={spacing[1]}
      style={CARD_TEXT_STYLE}
    >
      {props.badge}

      <Typography.Text
        strong
        className={CARD_PRICE_CLASS}
        data-testid="listings-card-price"
      >
        <ListingPrice
          amount={listing.price}
          {...(listing.currency !== undefined ? { currency: listing.currency } : {})}
        />
      </Typography.Text>

      {/*
        Two lines, clipped at the end of the second — NOT antd's `ellipsis`,
        which is one line and lands the cut in the middle of a word: this card
        cut job titles mid-word on the live storefront's home grid while the
        tile card beside it wrapped the same title over two lines. The rule is
        `titleClamp.ts`'s, shared with that tile.
      */}
      <Typography.Text
        className={`${TITLE_CLAMP_CLASS} ${CARD_TITLE_CLASS}`}
        data-testid="listings-card-title"
      >
        {title}
      </Typography.Text>

      {/* The title features are a stored projection too — the seller's
          "1.5 TB, black" line, already ordered by the server. */}
      <CardSpecLine rows={titleDaos} copy={copy} testId="listings-card-specs" />

      <CardBadges rows={badgeDaos} copy={copy} variant="badges" />

      {/* ONE line (D185, and see `LOCATION_CLAMP_LINES` for why one) — but the
          SAME rule as the title above it, not antd's `ellipsis`. On the live
          storefront at 390px, two cards across, `ellipsis` cut the place
          inside a word: a city, a comma, and the district name that follows
          it chopped four letters in, while the title one row up wrapped
          properly. A card with two answers to "how do I cut text" is the
          defect `titleClamp.ts` exists to stop.

          Nothing is lost by dropping `ellipsis`: it truncated in JS and handed
          the remainder back as a hover-only tooltip, which is nothing at all
          on the phone this was measured on. The clamp hides the overflow in
          CSS, so the WHOLE string stays in the DOM — selectable, findable, and
          read out in full by a screen reader. */}
      {listing.location_label !== undefined &&
      listing.location_label.length > 0 ? (
        <Typography.Text
          type="secondary"
          className={LOCATION_CLAMP_CLASS}
          data-testid="listings-card-location"
        >
          {listing.location_label}
        </Typography.Text>
      ) : null}
    </Flex>
  );

  return (
    <SkinTheme
      surface="bare"
      {...(props.mode !== undefined ? { mode: props.mode } : {})}
    >
      <style href={CARD_TARGET_STYLE_HREF} precedence="default">
        {cardTargetCss()}
      </style>
      <style href={CARD_CLAMP_STYLE_HREF} precedence="default">
        {cardClampCss()}
      </style>
      {/* The size container is OUTSIDE the card, because the card's own
          surface is one of the things that depends on its width. */}
      <div className={CARD_QUERY_CLASS}>
        <Card
          {...cardChrome(token)}
          data-testid="listings-card"
          data-listing-id={listing.id}
          {...(status !== undefined
            ? { "data-listing-status": status.status }
            : {})}
          // `viewed` only when the server actually said so: absent and `null`
          // leave the card's dimming exactly as it renders today.
          className={`${CARD_HOVER_CLASS} ${CARD_TILE_CLASS}${
            viewed ? ` ${CARD_VIEWED_CLASS}` : ""
          }`}
          {...(viewed ? { "data-listing-viewed": "true" } : {})}
        >
          <div className={`${CARD_FRAME_CLASS} ${CARD_BLEED_CLASS}`}>
            {/* The STRIP is outside the anchor — a swipeable scroller is a
                control and a link may not contain one — but each SLIDE is
                linked, so the 267x200 photograph is part of the card's target
                instead of the one place on it where a click does nothing.
                See `<ListingPhotoStrip>` for where that line is drawn. */}
            <div className={CARD_MEDIA_CLASS}>
              <ListingPhotoStrip
                images={listing.images ?? []}
                title={title.length > 0 ? title : String(listing.id)}
                testId="listings-card-photos"
                {...(props.href !== undefined ? { href: props.href } : {})}
                {...(props.href !== undefined && props.linkComponent !== undefined
                  ? { linkComponent: props.linkComponent }
                  : {})}
              />

              {/* THE HEART IS ON THE PHOTOGRAPH (owner, 2026-09-06).
                  It used to be a row UNDER the card, on the argument that a
                  blocked visitor's reason needs a line of text to live on and
                  there is nowhere to put one on top of a picture. Half of
                  that survived: the reason and the door still stand in their
                  own row below (see the block after this one), and only the
                  CONTROL moved. What it buys is the ergonomics every
                  reference classified has and this card did not — the heart
                  in the corner of the picture, where a thumb already is,
                  reachable without opening the listing and without the eye
                  travelling past a price, a title, a spec line and a place to
                  find it.

                  Top-trailing is the one free corner: the strip's dots own
                  the bottom centre and the "3 of 16" counter owns the bottom
                  trailing corner (`cardGalleryCss`).

                  `stopPropagation` on the bubble phase, not the capture: the
                  heart is already a SIBLING of the slide anchors rather than
                  a child, so nothing should reach the card from here — but a
                  press that did would open the listing instead of saving it,
                  and a capture-phase stop would swallow the disclosure's own
                  activation on the way in. */}
              {props.showFavorite === false ? null : (
                <div
                  className={`${LISTING_ACTIONS_CLASS} ${LISTING_ACTIONS_OVERLAY_CLASS}`}
                  data-testid="listings-card-favorite-overlay"
                  onClick={(event) => {
                    event.stopPropagation();
                  }}
                >
                  {/* THE SHARED HEART, not a second copy of it.
                      This card drew its own — a `<Button aria-disabled>` in
                      the popover arm with `onClick={favorite.toggle}` behind
                      it — and that copy stopped tracking `<FavoriteHeart>` the
                      day the door landed (D431). One control, one refusal
                      shape, one door.

                      The two derived ids are pinned to what this card has
                      always published, because a rename is a breaking change
                      dressed as a refactor. */}
                  <FavoriteHeart
                    listingId={listing.id}
                    favorited={listing.is_favorited}
                    testId="listings-card-favorite"
                    gateTestId="listings-card-actions"
                    signInTestId="listings-card-sign-in"
                    className={LISTING_CARD_ACTION_CLASS}
                    {...(blockedReason === "popover"
                      ? { blockedReason: "popover" as const }
                      : {})}
                    {...(props.signIn !== undefined ? { signIn: props.signIn } : {})}
                  />
                </div>
              )}
            </div>

            <div className={CARD_MAIN_CLASS}>
              <CardTarget {...props} listingId={listing.id} label={targetLabel}>
                {content}
              </CardTarget>

              {/* THE REFUSAL'S OWN LINE, which is all that is left down here.
                  The control moved onto the photograph; the sentence a
                  blocked visitor needs cannot follow it there, so it keeps
                  the row it has always had — and the row is drawn only when
                  there is something to put in it, rather than as an empty
                  strip of padding under every card on the page. */}
              {props.showFavorite === false ||
              favoriteGate.reason === undefined ||
              blockedReason !== "text" ? null : (
                <div
                  style={{
                    padding: `0 ${TEXT_SIDE} var(--listing-card-inset)`,
                  }}
                >
                  {/* The DOOR AS A STANDING LINE, which is this card's own
                      decision and not the heart's: `blockedReason="line"`
                      drops it (twenty-four doors to one place is not
                      twenty-four pieces of help) and `"popover"` has already
                      put it inside the disclosure. The press itself routes
                      through the door in every arm — that part is the heart's.
                      */}
                  <Typography.Text
                    type="secondary"
                    data-testid="listings-card-favorite-blocked"
                  >
                    <SignInLink cta={props.signIn} testId="listings-card-sign-in" />
                  </Typography.Text>
                </div>
              )}
            </div>
          </div>
        </Card>
      </div>
    </SkinTheme>
  );
}
