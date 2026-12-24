/**
 * `@stapel/listings-react/default` — the antd skin: the cards another pair
 * renders, the listing page, the composer and the seller's dashboard.
 *
 * ── Three cards, because a classified has three shelves ────────────────────
 *
 * `ListingCard` is the grid card (a bordered surface, photo-led, twenty-four
 * to a desktop catalogue). `ListingSerpCard` is the phone result row (one per
 * line, a swipeable photo strip, PRICE first, a vertical action rail).
 * `ListingFeedCard` + `FeedGrid` are the home feed (borderless, two across,
 * the photo carried on the page's own ground). They are three components and
 * not one with a `variant`, because they differ in READING ORDER and in what
 * may live inside the card's anchor — not merely in size.
 *
 * A separate entry point (the convention every pair's `/default` follows) so
 * a host rendering its own visuals over the bags never pulls `antd` into its
 * bundle.
 *
 * ```tsx
 * import { ListingsProvider, createListingsRuntime } from "@stapel/listings-react";
 * import { ListingCard, ListingDetailPane } from "@stapel/listings-react/default";
 *
 * // the search pair's card slot — the container is the seam, not an import
 * <SearchPage renderCard={(item) => <ListingCard listing={item.card} href={`/l/${item.id}`} />} />
 * ```
 *
 * ── What this barrel no longer exports, and where it went ──────────────────
 *
 * `ListingsSkinTheme` and `ErrorAlert` were this pair's copies of two
 * components nine pairs each carried a copy of. They live in
 * `@stapel/tokens-antd/skin` now, as `SkinTheme` and `ErrorAlert`: one place
 * for the reactive-theme fix, one place for the message/detail split. A host
 * that wrapped its own composition in `<ListingsSkinTheme>` imports
 * `<SkinTheme>` from the substrate instead — same props, plus a `surface`.
 */
export {
  ListingCard,
  // The card's row arm, for a container that wants to lay out against the same
  // threshold (and for a test that measures it). See `<ListingCard>`'s header.
  LISTING_CARD_ROW_MIN,
  LISTING_CARD_ROW_MEDIA,
  // The already-seen mark, for a container that wants to dim its own chrome
  // on the same rule (and for a test that reads it). All three cards take it.
  CARD_VIEWED_CLASS,
  LISTING_VIEWED_OPACITY,
} from "./ListingCard.js";
export type {
  ListingCardProps,
  ListingCardBaseProps,
  ListingCardOpenProps,
  ListingCardBlockedReason,
} from "./ListingCard.js";
export { ListingSerpCard } from "./ListingSerpCard.js";
export type {
  ListingSerpCardProps,
  ListingSerpCardBaseProps,
  ListingPriceTrend,
} from "./ListingSerpCard.js";
export { ListingFeedCard } from "./ListingFeedCard.js";
export type {
  ListingFeedCardProps,
  ListingFeedCardBaseProps,
} from "./ListingFeedCard.js";
export { FeedGrid, FEED_GRID_COLUMNS } from "./FeedGrid.js";
export type { FeedGridProps } from "./FeedGrid.js";
export {
  ListingDetailPane,
  DETAIL_MEASURE,
  QUICK_QUESTIONS_MAX,
  // The split layout's two geometry constants, for a container laying out
  // against the same tracks (and for a test that measures them).
  DETAIL_SPLIT_MEASURE,
  DETAIL_SPLIT_ASIDE,
  DETAIL_PHOTO_MIN,
  DETAIL_GALLERY_GUTTER,
} from "./ListingDetailPane.js";
export type {
  ListingDetailPaneProps,
  ListingActionsPlacement,
  ListingDetailRouteProps,
  ListingDetailSlots,
  ListingPageActionsSlot,
} from "./ListingDetailPane.js";
// The gallery's two shapes, its class and the stylesheet behind them — a host
// that wants a third writes CSS against these rather than `!important` over an
// inline `display`.
export {
  LISTINGS_GALLERY_CLASS,
  LISTINGS_GALLERY_COUNTER_CLASS,
  LISTINGS_GALLERY_FRAME_CLASS,
  LISTINGS_GALLERY_STYLE_HREF,
  LISTINGS_GALLERY_STRIP_BASIS,
  detailGalleryCss,
  nearestPhotoIndex,
  useGalleryPosition,
} from "./detailGallery.js";
export type { GalleryPosition, ListingGalleryLayout } from "./detailGallery.js";
// The desktop's third shape and its own geometry — a host laying out beside
// the hero measures against the same numbers instead of guessing them back
// out of a screenshot.
export {
  DETAIL_HERO_MAX,
  DETAIL_THUMB_SIZE,
  LIGHTBOX_MAX_HEIGHT,
  LISTINGS_FILMSTRIP_CLASS,
  LISTINGS_HERO_CLASS,
  LISTINGS_LIGHTBOX_CLASS,
  LISTINGS_LIGHTBOX_STAGE_CLASS,
  LISTINGS_THUMB_CLASS,
} from "./detailGallery.js";
export { ListingHeroGallery } from "./ListingHeroGallery.js";
export type { ListingHeroGalleryProps } from "./ListingHeroGallery.js";
// The listing page's block rhythm: the reset that keeps a child's own margin
// out of the column's gap, and the section rule's own token spacing.
export {
  DETAIL_PRICE_CLASS,
  DETAIL_RHYTHM_CLASS,
  DETAIL_RHYTHM_STYLE_HREF,
  DETAIL_RULE_CLASS,
  DETAIL_RULE_SPACE,
  DETAIL_TITLE_CLASS,
  DETAIL_TITLE_RESET,
  DETAIL_TYPE_DEFAULTS,
  detailRhythmCss,
} from "./detailRhythm.js";
// The condensed top bar the pane draws for `actionsPlacement="condensed-top"`
// — its classes and sheet, so a container retunes the geometry with a selector
// rather than `!important` over a pair's own.
export {
  CONDENSED_BAR_CLASS,
  CONDENSED_BAR_STYLE_HREF,
  CONDENSED_TITLE_CLASS,
  condensedBarCss,
} from "./condensedBar.js";
// The two "find more" strips, for a host composing them itself.
export {
  ListingRelatedStrip,
  RELATED_ARROW_CLASS,
  RELATED_CARD_GAP,
  RELATED_CARD_WIDTH,
  RELATED_FRAME_CLASS,
  RELATED_STRIP_CLASS,
  RELATED_STYLE_HREF,
  relatedStripCss,
} from "./ListingRelated.js";
export type {
  ListingRelatedContext,
  ListingRelatedStripProps,
} from "./ListingRelated.js";
export {
  ListingComposerPage,
  COMPOSER_DETAILS_PLACEMENT,
  COMPOSER_MEASURE,
  composerFieldId,
} from "./ListingComposerPage.js";
export type {
  ListingComposerPageProps,
  ComposerCategorySlot,
  ComposerCurrencySlot,
  ComposerLocationSlot,
  ComposerLocationValue,
  ComposerLocationPickerProps,
} from "./ListingComposerPage.js";
export { MyListingsPane } from "./MyListingsPane.js";
export { ListingBoardPane } from "./ListingBoardPane.js";
export type { ListingBoardPaneProps } from "./ListingBoardPane.js";
export type { MyListingsPaneProps, MyListingHrefRow } from "./MyListingsPane.js";
export { ListingCardSkeleton } from "./ListingCardSkeleton.js";
export { FavoritesPane, FAVORITES_CARD_MIN } from "./FavoritesPane.js";
export type {
  FavoritesPaneProps,
  FavoritesPaneOpenProps,
  FavoritesHrefRow,
} from "./FavoritesPane.js";

export { LifecycleTag, ListingStatusBlock, ModerationNote } from "./StatusTags.js";
export type { ListingStatusProps } from "./StatusTags.js";
export {
  ListingPhoto,
  ListingPhotoStrip,
  LISTING_PHOTO_ASPECT,
} from "./ListingPhoto.js";
export type { ListingPhotoProps } from "./ListingPhoto.js";

// ── the listing page's characteristics, and a card's badge line ──────────────
export {
  ListingSpecColumns,
  ListingSpecList,
  SPEC_FOLD_MIN_HIDDEN,
  SPEC_FOOT_CLASS,
  SPEC_LABEL_CLASS,
  SPEC_LIST_CLASS,
  SPEC_ROW_CLASS,
  SPEC_STYLE_HREF,
  SPEC_VALUE_CLASS,
  specListCss,
} from "./ListingSpecList.js";
export type { ListingSpecListProps } from "./ListingSpecList.js";
export {
  CardBadges,
  CardSpecLine,
  CARD_SPEC_LINE_CLASS,
  CARD_SPEC_STYLE_HREF,
  CARD_SPEC_TEXT_CLASS,
  cardSpecLineCss,
} from "./CardBadges.js";
export type { CardBadgesProps } from "./CardBadges.js";

// ── the card gallery's two gestures ─────────────────────────────────────────
export {
  SWIPE_AXIS_RATIO,
  SWIPE_COMMIT_FRACTION,
  SWIPE_FLICK_VELOCITY,
  SWIPE_MIN_PX,
  SWIPE_VELOCITY_WINDOW_MS,
  cardGalleryCss,
  hasFinePointer,
  measureSlideWidth,
  segmentIndex,
  swipeStep,
  useCardGallery,
} from "./cardGallery.js";
export type { CardGallery } from "./cardGallery.js";
// ── the reader's two actions: save it, or send it to somebody ───────────────
export { ListingActions } from "./ListingActions.js";
export type {
  ListingActionsConfig,
  ListingActionsProps,
} from "./ListingActions.js";
export { ShareAction } from "./ShareAction.js";
export type { ShareActionProps } from "./ShareAction.js";
export {
  LISTING_ACTIONS_CLASS,
  LISTING_ACTIONS_OVERLAY_CLASS,
  LISTING_ACTIONS_STYLE_HREF,
  LISTING_ACTION_CLASS,
  LISTING_ACTION_HIT,
  LISTING_ACTION_LABEL_CLASS,
  LISTING_ACTION_SPECIFICITY,
  LISTING_CARD_ACTION_CLASS,
  LISTING_CARD_ACTION_HIT,
  actionRowCss,
} from "./actionRow.js";
export { NOTICE_SECONDS, useNotice } from "./notice.js";
export type { Notice } from "./notice.js";

export { SignInLink } from "./SignInLink.js";
export type { SignInLinkProps } from "./SignInLink.js";
export type { CategoryFeaturesProp, ThemeModeProp } from "./types.js";
