/**
 * The card gallery: the pager of `@stapel/image/gallery/core` in the card's own
 * markup, classes and stylesheet. The gesture rules and their numbers live
 * there and are re-exported here under the same names.
 *
 * A mouse turns the photographs by crossing the box, a finger by scrolling the
 * strip natively. The strip underneath is `<SkinCarousel>`: a tab stop,
 * arrow-key scrollable, with the slides in the document and its own dots, and
 * the card stays one anchor with one accessible name.
 */
import { useImagePager } from "@stapel/image/gallery/core";
import type { ImagePagerBag, ImagePagerOptions } from "@stapel/image/gallery/core";
import { fontSize, radii, spacing } from "@stapel/tokens";

export {
  SCRUB_MEDIA,
  SWIPE_AXIS_RATIO,
  SWIPE_COMMIT_FRACTION,
  SWIPE_FLICK_VELOCITY,
  SWIPE_MIN_PX,
  SWIPE_VELOCITY_WINDOW_MS,
  hasFinePointer,
  measureSlideWidth,
  segmentIndex,
  swipeStep,
  useFinePointer,
} from "@stapel/image/gallery/core";

/** The class the gallery's own box carries — see {@link cardGalleryCss}. */
export const CARD_GALLERY_CLASS = "stapel-listing-gallery";
/** The class the "3 of 16" pill carries — see {@link cardGalleryCss}. */
export const CARD_GALLERY_COUNTER_CLASS = "stapel-listing-gallery-count";
/** The `href` the hoisted gallery stylesheet is deduplicated by. */
export const CARD_GALLERY_STYLE_HREF = "stapel-listings-card-gallery";

/** The handlers and the box reference a gallery hands its media well. */
export type CardGallery = ImagePagerBag;

/** A card counts its hover zones and its drags from the left in either
 * writing direction. */
const CARD_PAGER: ImagePagerOptions = { mirrorRtl: false };

/** The gallery gestures for a media well holding `count` photographs. */
export function useCardGallery(count: number): CardGallery {
  return useImagePager(count, CARD_PAGER);
}

/**
 * The rules an inline style cannot reach: they apply to the STRIP inside the
 * carousel, which this package renders through a component and does not hold
 * a handle on.
 */
export function cardGalleryCss(): string {
  const box = `.${CARD_GALLERY_CLASS}`;
  /* DOUBLED. This pill is a plain span today, so nothing contests it — but the
     same class on an antd Typography.Text is inert at (0,1,0), which is how
     the detail gallery's identical counter lost its size AND its white colour.
     A doubled selector behaves identically where there is no competitor, so
     the cost of not depending on "it is still a span" is zero. */
  const counter = `.${CARD_GALLERY_COUNTER_CLASS}.${CARD_GALLERY_COUNTER_CLASS}`;
  return [
    // The counter is placed against this box, so the box has to be the
    // containing block. Nothing else about the gallery changes: a `relative`
    // with no offsets moves no pixel of what is already in it.
    `${box}{position:relative}`,
    // "3 of 16", bottom-TRAILING corner — the dots own the bottom centre
    // (`SkinCarousel`: `inset-inline:0; justify-content:center`) and two
    // indicators fighting for one spot is worse than neither.
    //
    // `pointer-events:none` is load-bearing rather than tidy: this box owns
    // the hover-scrub and the swipe, and an element that swallowed a pointer
    // would make one corner of every card's photograph dead to both gestures.
    //
    // A FIXED scrim and white text, not a theme role, and this is the one
    // place in the package where that is the right answer: the pill sits on
    // an arbitrary PHOTOGRAPH, which is neither light nor dark, so a value
    // that followed the page's theme would be unreadable on half the photos
    // in either one.
    `${counter}{position:absolute;inset-block-end:${String(spacing[2])}px;` +
      `inset-inline-end:${String(spacing[2])}px;z-index:1;pointer-events:none;` +
      `padding:${String(spacing[1] / 2)}px ${String(spacing[2])}px;` +
      `border-radius:${String(radii.full)}px;` +
      // stapel-color-literal: the counter pill sits ON a photograph, not on a theme surface — its ground is whatever pixels the seller uploaded, so a scrim and white text are correct in BOTH themes and a surface token would be wrong in both.
      `background:rgba(0,0,0,0.55);color:#fff;` +
      `font-size:${String(fontSize.xs.fontSize)}px;` +
      `line-height:${String(fontSize.xs.lineHeight)}px;` +
      // A counter whose digits change width makes the pill twitch on every
      // swipe.
      `font-variant-numeric:tabular-nums}`,
    // BOTH AXES AND THE PINCH ARE THE BROWSER'S: the strip scrolls under the
    // finger, the page scrolls under a vertical one, and the page zooms.
    `${box} [data-stapel-carousel-strip]{touch-action:manipulation}`,
    // A CARD DOES NOT TRAP THE RAIL IT STANDS IN. The carousel keeps an
    // over-scroll to itself; here the sideways pan passes on to the scroller
    // around the card when there is nothing to scroll — a strip of one photo,
    // and, under a finger, the first or last photo of a longer one. A mouse or
    // trackpad keeps the carousel's containment, so running off the end of a
    // card is no history swipe.
    `${box}:is([data-gallery-photos="0"],[data-gallery-photos="1"]) [data-stapel-carousel-strip]{overscroll-behavior-x:auto}`,
    `@media (pointer: coarse){${box} [data-stapel-carousel-strip]{overscroll-behavior-x:auto}}`,
    // A per-pixel scrub must not animate: the strip's own `scroll-behavior:
    // smooth` is right for a swipe committing one photograph and turns a
    // cursor sweep into a queue of easing curves finishing after the pointer
    // has left.
    `${box}[data-scrubbing="true"] [data-stapel-carousel-strip]{scroll-behavior:auto}`,
  ].join("");
}
