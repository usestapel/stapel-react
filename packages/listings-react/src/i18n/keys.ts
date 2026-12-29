import type { I18nDictionary, I18nEngine } from "@stapel/core";
import { listingsErrorBundleEn } from "./generated/errors.gen.js";

/**
 * listings-react's own translation KEYS (frontend-standard §4.2): headless
 * components never render literal strings — hosts resolve these via core's
 * i18n engine (`useT`). Backend error codes flow through the SAME contour: a
 * `StapelApiError.code` is already a key, so the default bundle below ships
 * English fallbacks for the 63 backend error codes (generated) plus the
 * pair's own UI keys. All UI keys live under the `listings.` namespace.
 *
 * ── WHAT IS DELIBERATELY NOT IN THIS FILE ──────────────────────────────────
 *
 * **The twelve `error.400.feature_*` / `description_too_*` keys.** They are
 * owned by `stapel_attributes` and translated by `@stapel/attributes-react`
 * (`/i18n/ru`, `/i18n/es`) — the package that draws and mirrors those values.
 * Restating them here would give one refusal two sentences. A host registers
 * both bundles; `test/i18n.test.ts` proves the union covers the whole
 * registry in all three locales.
 *
 * **A category name, a feature name, an option label.** All three arrive from
 * the wire as translation keys; a deployment's catalogue copy belongs in the
 * HOST's bundle. Same rule `@stapel/categories-react` writes down at length.
 *
 * **`listings.compose.blocked.unsupported_type` is HERE and its twin is
 * not.** `@stapel/attributes-react` owns the FACT (`unsupportedTypes` /
 * `unsupportedTypeGate`) and its own key; this pair raises its own sentence
 * from the same fact rather than re-deriving the fact or borrowing the other
 * package's namespace (spec §13.2, note 3, which called for exactly this
 * split).
 */
export const LISTINGS_I18N_KEYS = {
  unknownError: "listings.error.unknown",

  // ── the lifecycle axis (nine states) ─────────────────────────────────────
  statusDraft: "listings.status.draft",
  statusPending: "listings.status.pending",
  statusPublished: "listings.status.published",
  statusPaused: "listings.status.paused",
  statusExpired: "listings.status.expired",
  statusSold: "listings.status.sold",
  statusRejected: "listings.status.rejected",
  statusBlocked: "listings.status.blocked",
  statusArchived: "listings.status.archived",

  // ── the moderation axis (what the owner is told, given BOTH fields) ──────
  /** First submission: nothing is public yet. */
  moderationFirstReview: "listings.moderation.first_review",
  /** THE 0.5.0 sentence: live to everyone, edit under re-screening. */
  moderationLiveEditPending: "listings.moderation.live_edit_pending",
  /** A pending verdict on a listing the lifecycle already took offline. */
  moderationPendingOffline: "listings.moderation.pending_offline",
  moderationNeedsReview: "listings.moderation.needs_review",
  moderationLiveNeedsReview: "listings.moderation.live_needs_review",
  moderationRejected: "listings.moderation.rejected",
  /** Refused by a moderator while the lifecycle has not moved yet. */
  moderationRejectedStillLive: "listings.moderation.rejected_still_live",

  // ── card ─────────────────────────────────────────────────────────────────
  cardNoPhoto: "listings.card.no_photo",
  cardPhotoUnavailable: "listings.card.photo_unavailable",
  cardPriceAbsent: "listings.card.price_absent",
  cardFavoriteAdd: "listings.card.favorite_add",
  cardFavoriteRemove: "listings.card.favorite_remove",
  /**
   * The accessible name of a card whose listing has no title.
   *
   * The whole card is ONE anchor now, and an anchor's name is its `aria-label`
   * — so a titleless listing would otherwise be a link announced as nothing at
   * all, in a list of forty.
   *
   * This replaces `listings.card.open` (retired), which named a separate
   * "Open" control that no longer exists: the card itself is the control.
   */
  cardUntitled: "listings.card.untitled",
  /** The door beside a blocked favourite: the container supplies WHERE. */
  cardSignIn: "listings.card.sign_in",
  /** The accessible name of `<ListingSerpCard>`'s photo strip. `SkinCarousel`
   * requires one — an unnamed scrollable region is announced as nothing — and
   * the token bridge owns no i18n engine, so the copy is this pair's. */
  cardPhotos: "listings.card.photos",
  /** "3 of 16" over a card's photo strip. The dots say WHERE in the strip a
   * reader is; only a counter says how much of it there is, and the reference
   * classifieds all carry one. */
  cardPhotoCounter: "listings.card.photo_counter",
  /** The label on the struck-through previous price. The strike is styling and
   * a screen reader announces none of it, so the word is on the line. */
  cardPriceWas: "listings.card.price_was",
  /** The name of the trend arrow — the whole message of a glyph that would
   * otherwise be a decoration nobody can read. */
  cardPriceDropped: "listings.card.price_dropped",
  cardPriceRaised: "listings.card.price_raised",

  // ── the action cluster: sharing, and what favouriting says back ──────────
  /** The share control's caption AND its accessible name — one string, so a
   * phone (icon only) and a desktop (icon + word) announce the same verb. */
  shareAction: "listings.share.action",
  /** The menu's first row: put the address on the clipboard. */
  shareCopy: "listings.share.copy",
  /** Stated INLINE in the menu and repeated as a toast — a confirmation that
   * only ever appears in a toast is a confirmation a person who looked away
   * never receives. */
  shareCopied: "listings.share.copied",
  /** The clipboard refused: no permission, an insecure origin, a browser
   * without the API. Never swallowed — see `useShare`. */
  shareCopyFailed: "listings.share.copy_failed",
  /** The three networks. Proper nouns, and identical in every locale — they
   * are keys all the same, because a pair that writes one literal string in
   * a skin has written the next twenty somewhere else. */
  shareTelegram: "listings.share.telegram",
  shareWhatsapp: "listings.share.whatsapp",
  shareVk: "listings.share.vk",
  /** What the heart says back. The icon fill is the state; these two are the
   * OUTCOME, spoken once, and they are what a person who pressed a small
   * glyph at the corner of a photograph has to hear. */
  favoriteAdded: "listings.favorite.added",
  favoriteRemoved: "listings.favorite.removed",
  /** How many people saved this one, when the surface was handed a number.
   * The wire carries no such aggregate today (see `<ListingActions>`), so it
   * is a host's fact and never a zero this pair invented. */
  favoriteCount: "listings.favorite.count",

  // ── detail ───────────────────────────────────────────────────────────────
  detailLoading: "listings.detail.loading",
  detailLoadFailed: "listings.detail.load_failed",
  detailRetry: "listings.detail.retry",
  detailNotFound: "listings.detail.not_found",
  /** Soft-deleted: the status probe answers where the detail 404s. */
  detailRemoved: "listings.detail.removed",
  /** Taken down on purpose (archived, not deleted): the detail 404s while
   * the probe still answers and does NOT say "deleted". A different sentence
   * from `detailRemoved`, and above all not the generic retry arm — a retry
   * cannot help a row whose owner took it off the shelf. */
  detailWithdrawn: "listings.detail.withdrawn",
  /** Readable by id, but not on the shelf — and the reader is not the owner. */
  detailNotPublished: "listings.detail.not_published",
  detailOwnerOnlyView: "listings.detail.owner_only_view",
  detailDescription: "listings.detail.description",
  detailSpecs: "listings.detail.specs",
  detailNoSpecs: "listings.detail.no_specs",
  detailUnreadableFeatures: "listings.detail.unreadable_features",
  detailPhotosUnavailable: "listings.detail.photos_unavailable",
  detailPhotoAlt: "listings.detail.photo_alt",
  detailPublishedAt: "listings.detail.published_at",
  detailExpiresAt: "listings.detail.expires_at",
  /** The stock ROW'S LABEL. antd's `<Descriptions>` renders the colon and the
   * quantity in the value cell, so this key carries no `{count}` — it used to,
   * and the live page printed the placeholder. */
  detailStock: "listings.detail.stock",
  /**
   * The VIEWS row's label. Same shape as the stock row and for the same
   * reason: `<Descriptions>` renders the label cell and the number separately,
   * so the key carries no `{count}` — a key that did printed the placeholder
   * on a live page once already.
   */
  detailViews: "listings.detail.views",
  /** The owner's two primaries on their own listing page. */
  detailEdit: "listings.detail.edit",
  detailTakeDown: "listings.detail.take_down",
  /** The condensed bar's back control. Icon-only, so this string IS the whole
   * announcement — the bar has a glyph, the title and the two verbs, and a
   * nameless arrow is the one of the four nothing can read. */
  detailBack: "listings.detail.back",
  /**
   * "Ask the seller" — the caption over the canned questions.
   *
   * The chips underneath are DEFAULTS, not content: four questions every
   * classified's buyers ask, in the pair's own three locales, which a host
   * replaces wholesale through `quickQuestions`. A pair that shipped none
   * would leave every deployment writing the same four sentences.
   */
  detailAskSeller: "listings.detail.ask_seller",
  detailQuestionAvailable: "listings.detail.question_available",
  detailQuestionPrice: "listings.detail.question_price",
  detailQuestionViewing: "listings.detail.question_viewing",
  detailQuestionDelivery: "listings.detail.question_delivery",
  /**
   * THE QUESTIONS A VACANCY AND A SERVICE GET INSTEAD.
   *
   * The four above are a GOODS classified's four, and until now every listing
   * got them: the founder opened a job vacancy on the live site and was
   * offered "is it still for sale?" over a person's advertised job. What a
   * reader wants to ask depends on what kind of thing the page is about, which
   * is a fact about the listing's root category — see `questionTopic` on
   * `<ListingDetailPane>` for why the pair is TOLD which it is rather than
   * guessing from a numeric `category_id`.
   *
   * Every one of these opens with a greeting, in each locale's own form: the
   * chip's whole job is to become the first line of a message to a stranger,
   * and a bare "is it still for sale?" landing in somebody's inbox is the
   * version of this feature that makes a marketplace feel like a machine.
   */
  detailQuestionJobOpen: "listings.detail.question_job_open",
  detailQuestionJobSchedule: "listings.detail.question_job_schedule",
  detailQuestionJobApply: "listings.detail.question_job_apply",
  detailQuestionServiceAvailable: "listings.detail.question_service_available",
  detailQuestionServicePrice: "listings.detail.question_service_price",
  detailQuestionServiceSlot: "listings.detail.question_service_slot",
  /**
   * THE DESKTOP GALLERY'S FOUR CONTROLS — see `<ListingHeroGallery>`.
   *
   * All four are icon-only or picture-only, so each of these strings IS the
   * whole announcement: a hero photograph that opens a lightbox, the two
   * arrows inside it and the way out. The lightbox's own accessible NAME is
   * `cardPhotos` rather than a fifth key — it is already "the photographs of
   * this listing" in all three locales, and a second sentence for one thing
   * is the drift this file's header argues against.
   */
  detailGalleryOpen: "listings.detail.gallery_open",
  detailGalleryPrev: "listings.detail.gallery_prev",
  detailGalleryNext: "listings.detail.gallery_next",
  detailGalleryClose: "listings.detail.gallery_close",
  /** The two "find more" strips' captions — see `<ListingRelatedStrip>`. */
  detailSimilar: "listings.detail.similar",
  detailFromSeller: "listings.detail.from_seller",
  /** One verb for three folds: the spec table past its limit, and either
   * strip's link into the search that holds the rest of it. */
  detailShowAll: "listings.detail.show_all",

  // ── composer ─────────────────────────────────────────────────────────────
  composeNewTitle: "listings.compose.new_title",
  composeEditTitle: "listings.compose.edit_title",
  composeCategory: "listings.compose.category",
  composeCategoryHelp: "listings.compose.category_help",
  composeCategoryRequired: "listings.compose.category_required",
  composeCategoryChangedDropped: "listings.compose.category_changed_dropped",
  composeTitleLabel: "listings.compose.title_label",
  composeTitleTooLong: "listings.compose.title_too_long",
  composeDescriptionLabel: "listings.compose.description_label",
  composePriceLabel: "listings.compose.price_label",
  composePriceInvalid: "listings.compose.price_invalid",
  composeCurrencyLabel: "listings.compose.currency_label",
  composeLocationLabel: "listings.compose.location_label",
  composeLocationHelp: "listings.compose.location_help",
  composeGeoIncomplete: "listings.compose.geo_incomplete",
  composePhotos: "listings.compose.photos",
  /** A publish with no photo where the deployment requires one
   * (`REQUIRE_IMAGE_ON_PUBLISH`, library default on). */
  composeImageRequired: "listings.compose.image_required",
  /** A photo value the host handed over that is not a CDN reference. */
  composeImageInvalid: "listings.compose.image_invalid",
  /** The way out of it: save the listing without those photos. */
  composeDiscardImages: "listings.compose.discard_images",
  composeTooManyImages: "listings.compose.too_many_images",
  composeDetails: "listings.compose.details",
  composeDetailsLoading: "listings.compose.details_loading",
  /** No category has been chosen yet, so nothing is in flight and nothing will
   * be until one is. The section used to print the LOADING sentence in this
   * state — a spinner-shaped claim about a request that was never made. */
  composeDetailsNoCategory: "listings.compose.details_no_category",
  composeDetailsFailed: "listings.compose.details_failed",
  composeDetailsEmpty: "listings.compose.details_empty",
  composeCountable: "listings.compose.countable",
  composeStock: "listings.compose.stock",
  composeAutoRepublish: "listings.compose.auto_republish",
  composeSave: "listings.compose.save",
  /** The quiet exit ON A LIVE EDIT: parks the changes in the draft twin and
   * leaves the published listing untouched (D33 — «Save draft» on a
   * published listing read as the safe choice and silently shelved the
   * seller's first round of edits). */
  composeSaveLive: "listings.compose.save_live",
  composeSavedLive: "listings.compose.saved_live",
  composeSaving: "listings.compose.saving",
  composeSaved: "listings.compose.saved",
  composePublish: "listings.compose.publish",
  composeRepublish: "listings.compose.republish",
  composePublishing: "listings.compose.publishing",
  composePublishedFirst: "listings.compose.published_first",
  composePublishedLive: "listings.compose.published_live",
  composeInvalidSummary: "listings.compose.invalid_summary",

  // ── composer: every switched-off control states its reason ───────────────
  composeBlockedNoCategory: "listings.compose.blocked.no_category",
  composeBlockedUnsupportedType: "listings.compose.blocked.unsupported_type",
  composeBlockedPhotosPending: "listings.compose.blocked.photos_pending",
  composeBlockedNoDraft: "listings.compose.blocked.no_draft",
  composeBlockedBusy: "listings.compose.blocked.busy",
  composeBlockedMirror: "listings.compose.blocked.mirror",
  /** The same refusal BEFORE anything is marked: "fix the highlighted fields"
   * pointed at nothing highlighted, because the mirror only becomes visible
   * once the person has tried to publish. */
  composeBlockedIncomplete: "listings.compose.blocked.incomplete",
  /** The way from the blocked-submit COUNT to the first field it is counting.
   * The count is printed at the foot of a 7000px form whose required fields
   * are two viewports up; a number nobody can act on is not help. */
  composeShowFirstMissing: "listings.compose.show_first_missing",
  composeBlockedDetailsUnavailable: "listings.compose.blocked.details_unavailable",

  // ── the owner's dashboard ────────────────────────────────────────────────
  mineTitle: "listings.mine.title",
  mineTabActive: "listings.mine.tab.active",
  mineTabDrafts: "listings.mine.tab.drafts",
  mineTabArchived: "listings.mine.tab.archived",
  /** The fourth tab: the rows `my/counters` counts in none of the three
   * (D407). Drawn only where there is something in it — see
   * `model/status.ts`. */
  mineTabRemoved: "listings.mine.tab.removed",
  mineLoading: "listings.mine.loading",
  mineLoadFailed: "listings.mine.load_failed",
  mineEmpty: "listings.mine.empty",
  mineRetry: "listings.mine.retry",
  mineCountersFailed: "listings.mine.counters_failed",
  /** Per-tab empties: "no drafts" and "nothing sold yet" are different
   * sentences, and one generic "nothing here" says neither. */
  mineEmptyActive: "listings.mine.empty.active",
  mineEmptyDrafts: "listings.mine.empty.drafts",
  mineEmptyArchived: "listings.mine.empty.archived",
  /** Reachable by address (`?tab=removed`) rather than by clicking, since the
   * tab is not drawn when it is empty — so the sentence is the good news it
   * is, not a shrug. */
  mineEmptyRemoved: "listings.mine.empty.removed",
  /** The takedowns — the rows no tab folds in (`my/counters` counts them in
   * none), shown outside the tabs so they cannot be missed. */
  mineBlockedTitle: "listings.mine.blocked.title",
  mineBlockedLoadFailed: "listings.mine.blocked.load_failed",
  mineLiveUnderReview: "listings.mine.live_under_review",
  mineEdit: "listings.mine.edit",
  mineArchive: "listings.mine.archive",
  mineComplete: "listings.mine.complete",
  mineDelete: "listings.mine.delete",
  /**
   * One caption per MOVE the seller may make, keyed by where the move lands
   * — the vocabulary `available_transitions` speaks.
   *
   * `archived` and `sold` reuse the two captions above, because those two
   * edges have had buttons since this pane existed and renaming them now
   * would be a change of wording pretending to be a change of capability.
   * The rest are the way BACK, which had no route until stapel-listings
   * 0.20.0 and therefore no caption: a seller who marked something sold by
   * mistake could only start again.
   */
  moveToPublished: "listings.mine.move.published",
  moveToPending: "listings.mine.move.pending",
  moveToPaused: "listings.mine.move.paused",
  moveToDraft: "listings.mine.move.draft",
  /** EXPIRED → PENDING is the same edge as "submit", asked at a different
   * moment: nothing is wrong with the listing, its time simply ran out. */
  moveRenew: "listings.mine.move.renew",
  /** Open this listing the way a buyer sees it. */
  mineView: "listings.mine.view",
  /** Deleting is irreversible, so it asks — through the shared SkinConfirm,
   * which is a bottom sheet on a phone. */
  mineDeleteConfirmTitle: "listings.mine.delete_confirm_title",
  /** …offering the archive as the alternative, which it only is while
   * `archived` is a move the listing still has. */
  mineDeleteConfirmBody: "listings.mine.delete_confirm_body",
  /** The same warning for a row that has already spent that alternative — an
   * archived, sold or taken-down listing. The archive tab's dialog used to
   * promise the archive to a person standing in it. */
  mineDeleteConfirmBodyFinal: "listings.mine.delete_confirm_body.final",

  // ── favourites ───────────────────────────────────────────────────────────
  favoritesTitle: "listings.favorites.title",
  boardLoading: "listings.board.loading",
  boardLoadFailed: "listings.board.load_failed",
  boardEmpty: "listings.board.empty",
  favoritesLoading: "listings.favorites.loading",
  favoritesLoadFailed: "listings.favorites.load_failed",
  favoritesEmpty: "listings.favorites.empty",
  favoritesEmptyHint: "listings.favorites.empty_hint",
  favoritesSignInHint: "listings.favorites.sign_in_hint",

  // ── gates shared by every action a visitor cannot take ───────────────────
  blockedSignIn: "listings.blocked.sign_in",
  blockedGuest: "listings.blocked.guest",
  blockedMandateUnknown: "listings.blocked.mandate_unknown",
  /** A lifecycle move the server's whitelist does not allow, named with the
   * status it would be moving FROM. */
  blockedTransition: "listings.blocked.transition",
  blockedDeleteActive: "listings.blocked.delete_active",
  blockedInFlight: "listings.blocked.in_flight",
  /** Editing is a SCREEN, not an endpoint: whether this app has one is the
   * container's fact, and a host that wires no `onEdit` gets a switched-off
   * button that says so instead of one that silently does nothing. */
  blockedNoEditor: "listings.blocked.no_editor",

  // ── keyset pagination ────────────────────────────────────────────────────
  pagePrev: "listings.page.prev",
  pageNext: "listings.page.next",
  pageIndicator: "listings.page.indicator",

  // ── nav labels ───────────────────────────────────────────────────────────
  navDetail: "listings.nav.detail",
  navCompose: "listings.nav.compose",
  // The compact wording a phone dock uses — `NavEntry.shortLabelKey`. The
  // verb, not the sentence: a dock cell is ten characters wide.
  navComposeShort: "listings.nav.compose.short",
  navMine: "listings.nav.mine",
  navMineShort: "listings.nav.mine.short",
  navFavorites: "listings.nav.favorites",
} as const;

export type ListingsI18nKey =
  (typeof LISTINGS_I18N_KEYS)[keyof typeof LISTINGS_I18N_KEYS];

/**
 * English fallback bundle for listings-react UI keys + backend error codes.
 * The generated backend texts are spread FIRST so coverage of the error
 * registry is by construction; the pair's own copy follows.
 */
export const listingsI18nBundleEn: Record<string, string> = {
  ...listingsErrorBundleEn,

  "listings.error.unknown": "Something went wrong with this listing",

  "listings.status.draft": "Draft",
  "listings.status.pending": "Awaiting review",
  "listings.status.published": "Published",
  "listings.status.paused": "Paused",
  "listings.status.expired": "Expired",
  "listings.status.sold": "Sold",
  "listings.status.rejected": "Rejected",
  "listings.status.blocked": "Taken down",
  "listings.status.archived": "Archived",

  "listings.moderation.first_review":
    "Sent for review. It goes on sale once a moderator approves it.",
  "listings.moderation.live_edit_pending":
    "Your listing stays published while we review the changes — buyers can see it right now.",
  "listings.moderation.pending_offline":
    "A review was requested, but this listing is no longer on sale.",
  "listings.moderation.needs_review":
    "A moderator is looking at this one by hand.",
  "listings.moderation.live_needs_review":
    "Published, and a moderator is looking at the changes by hand.",
  "listings.moderation.rejected":
    "A moderator refused this listing. Edit it and send it again.",
  "listings.moderation.rejected_still_live":
    "A moderator refused this listing; it is still visible while that is applied.",

  "listings.card.no_photo": "No photo",
  "listings.card.photo_unavailable": "Photo unavailable",
  "listings.card.price_absent": "Price not specified",
  "listings.card.favorite_add": "Save to favourites",
  "listings.card.favorite_remove": "Remove from favourites",
  "listings.card.untitled": "Untitled listing",
  "listings.card.sign_in": "Sign in",
  "listings.card.photos": "Photos of this listing",
  "listings.card.photo_counter": "{index} of {total}",
  "listings.card.price_was": "Was",
  "listings.card.price_dropped": "The price went down",
  "listings.card.price_raised": "The price went up",

  "listings.share.action": "Share",
  "listings.share.copy": "Copy link",
  "listings.share.copied": "Link copied",
  "listings.share.copy_failed": "We could not copy the link — copy it from the address bar",
  "listings.share.telegram": "Telegram",
  "listings.share.whatsapp": "WhatsApp",
  "listings.share.vk": "VK",
  "listings.favorite.added": "Added to favourites",
  "listings.favorite.removed": "Removed from favourites",
  "listings.favorite.count": "{count} saved this",

  "listings.detail.loading": "Loading the listing…",
  "listings.detail.load_failed": "We could not load this listing",
  "listings.detail.retry": "Try again",
  "listings.detail.not_found": "There is no listing at this address",
  "listings.detail.removed": "This listing was removed",
  "listings.detail.withdrawn": "This listing is no longer published",
  "listings.detail.not_published":
    "This listing is not on sale right now, so what you see may be out of date",
  "listings.detail.owner_only_view":
    "Only you can see this — it is not published yet",
  "listings.detail.description": "Description",
  "listings.detail.specs": "Details",
  "listings.detail.no_specs": "The seller listed no extra details",
  "listings.detail.unreadable_features":
    "{count} details of this listing could not be read by this version",
  "listings.detail.photos_unavailable":
    "Photos cannot be shown here — this app has no way to resolve them",
  "listings.detail.photo_alt": "Photo {index} of {total}",
  "listings.detail.published_at": "Published {date}",
  "listings.detail.expires_at": "Listed until {date}",
  "listings.detail.stock": "In stock",
  "listings.detail.views": "Views",
  "listings.detail.edit": "Edit listing",
  "listings.detail.take_down": "Take it down",
  "listings.detail.back": "Back",
  "listings.detail.ask_seller": "Ask the seller",
  "listings.detail.question_available": "Hello! Is it still available?",
  "listings.detail.question_price": "Hello! Is the price negotiable?",
  "listings.detail.question_viewing": "Hello! Can I come and see it?",
  "listings.detail.question_delivery": "Hello! Do you deliver?",
  "listings.detail.question_job_open": "Hello! Is the vacancy still open?",
  "listings.detail.question_job_schedule": "Hello! What are the working hours?",
  "listings.detail.question_job_apply": "Hello! Where should I send my CV?",
  "listings.detail.question_service_available":
    "Hello! Do you still provide this service?",
  "listings.detail.question_service_price": "Hello! How much would this cost?",
  "listings.detail.question_service_slot": "Hello! When are you next available?",
  "listings.detail.gallery_open": "See all photos full size",
  "listings.detail.gallery_prev": "Previous photo",
  "listings.detail.gallery_next": "Next photo",
  "listings.detail.gallery_close": "Close photos",
  "listings.detail.similar": "Similar listings",
  "listings.detail.from_seller": "More from this seller",
  "listings.detail.show_all": "Show all",

  "listings.compose.new_title": "New listing",
  "listings.compose.edit_title": "Edit listing",
  "listings.compose.category": "Category",
  "listings.compose.category_help":
    "The category decides which details buyers are asked for",
  "listings.compose.category_required": "Choose a category first",
  "listings.compose.category_changed_dropped":
    "{count} answers do not apply to this category and were cleared",
  "listings.compose.title_label": "Title",
  "listings.compose.title_too_long":
    "The title must be at most {max_length} characters",
  "listings.compose.description_label": "Description",
  "listings.compose.price_label": "Price",
  "listings.compose.price_invalid":
    "Enter a price as a number, with at most two decimals",
  "listings.compose.currency_label": "Currency",
  "listings.compose.location_label": "Where it is",
  "listings.compose.location_help":
    "Buyers filter by distance, so a listing with no place is a listing they will not find",
  "listings.compose.geo_incomplete":
    "A latitude needs a longitude beside it — half a coordinate points nowhere",
  "listings.compose.photos": "Photos",
  "listings.compose.image_required": "Add at least one photo",
  "listings.compose.image_invalid":
    "Some photos cannot be attached to the listing ({count}). Until you continue without them, changes to the photos are not saved",
  "listings.compose.discard_images": "Continue without these photos",
  "listings.compose.too_many_images":
    "A listing can carry at most {max} photos",
  "listings.compose.details": "Details",
  "listings.compose.details_loading": "Loading what this category asks for…",
  "listings.compose.details_no_category":
    "Choose a category first — what it asks for appears here.",
  "listings.compose.details_failed":
    "We could not load what this category asks for",
  "listings.compose.details_empty": "This category asks for no extra details",
  "listings.compose.countable": "I am selling a countable item",
  "listings.compose.stock": "How many",
  "listings.compose.auto_republish": "Re-publish automatically when it expires",
  "listings.compose.save": "Save draft",
  "listings.compose.save_live": "Stash as draft",
  "listings.compose.saved_live":
    "Changes stashed as a draft — the published listing is unchanged",
  "listings.compose.saving": "Saving…",
  "listings.compose.saved": "Draft saved",
  "listings.compose.publish": "Publish",
  "listings.compose.republish": "Save changes",
  "listings.compose.publishing": "Sending…",
  "listings.compose.published_first":
    "Sent for review. It goes on sale once a moderator approves it.",
  "listings.compose.published_live":
    "Changes sent. Your listing stays published while we review them.",
  "listings.compose.invalid_summary":
    "{count} details need your attention before this can go out",

  "listings.compose.blocked.no_category":
    "Choose a category — the rest of the form depends on it",
  // No `{types}`: the editor type is this build's vocabulary (`size_grid`),
  // and a seller can do nothing with it. The fact they CAN act on is that
  // this listing has to be finished somewhere else.
  "listings.compose.blocked.unsupported_type":
    "{features}: this page cannot fill this in, so the listing cannot be published from here. You can save the draft and finish it where this detail can be filled in",
  "listings.compose.blocked.photos_pending":
    "Wait for the photos to finish uploading",
  "listings.compose.blocked.no_draft": "The draft has not been created yet",
  "listings.compose.blocked.busy": "One moment — the last change is still saving",
  "listings.compose.blocked.mirror":
    "Fix the highlighted fields first",
  "listings.compose.blocked.incomplete": "{count} required details are still empty",
  "listings.compose.show_first_missing": "Take me to the first empty field",
  "listings.compose.blocked.details_unavailable":
    "We could not load what this category asks for, so we cannot check the form",

  "listings.mine.title": "My listings",
  "listings.mine.tab.active": "Active",
  "listings.mine.tab.drafts": "Drafts",
  "listings.mine.tab.archived": "Archived",
  "listings.mine.tab.removed": "Taken down",
  "listings.mine.loading": "Loading your listings…",
  "listings.mine.load_failed": "We could not load your listings",
  "listings.mine.empty": "Nothing here yet",
  "listings.mine.retry": "Try again",
  "listings.mine.counters_failed": "We could not count your listings",
  "listings.mine.empty.active": "Nothing of yours is live or awaiting review",
  "listings.mine.empty.drafts": "No drafts — anything you start appears here",
  "listings.mine.empty.archived": "Nothing archived, paused, expired or sold yet",
  "listings.mine.empty.removed": "Nothing of yours has been taken down",
  "listings.mine.blocked.title":
    "{count} of your listings were taken down by moderation",
  "listings.mine.blocked.title.one":
    "One of your listings was taken down by moderation",
  "listings.mine.blocked.title.other":
    "{count} of your listings were taken down by moderation",
  "listings.mine.blocked.load_failed":
    "We could not check whether any of your listings were taken down",
  "listings.mine.live_under_review":
    "Published, changes under review",
  "listings.mine.edit": "Edit",
  "listings.mine.archive": "Archive",
  "listings.mine.complete": "Mark sold",
  "listings.mine.delete": "Delete",
  "listings.mine.move.published": "Publish again",
  "listings.mine.move.pending": "Send for review",
  "listings.mine.move.paused": "Pause",
  "listings.mine.move.draft": "Move back to drafts",
  "listings.mine.move.renew": "Renew",
  "listings.mine.view": "View",
  "listings.mine.delete_confirm_title": "Delete this listing?",
  "listings.mine.delete_confirm_body":
    "It disappears from your dashboard and cannot be brought back. Archiving keeps it.",
  "listings.mine.delete_confirm_body.final":
    "It disappears from your dashboard and cannot be brought back.",

  "listings.board.loading": "Loading listings…",
  "listings.board.load_failed": "We could not load the listings",
  "listings.board.empty": "No listings here yet",
  "listings.favorites.title": "Favourites",
  "listings.favorites.loading": "Loading your favourites…",
  "listings.favorites.load_failed": "We could not load your favourites",
  "listings.favorites.empty": "You have not saved anything yet",
  "listings.favorites.empty_hint":
    "Tap 'Save to favourites' on any listing and it will be waiting here.",
  "listings.favorites.sign_in_hint":
    "Favourites are kept with your account, so they follow you between devices.",

  "listings.blocked.sign_in": "Sign in to do this",
  "listings.blocked.guest":
    "Your account cannot do this yet — finish setting it up first",
  "listings.blocked.mandate_unknown":
    "We could not check your account, so we are not guessing whether you may do this",
  /**
   * THE REFUSAL DOES NOT QUOTE THE STATE'S CODE NAME.
   *
   * Both sentences below used to carry `{from_status}`, and what landed in
   * that slot was the wire value: a live cabinet told a seller, in Russian,
   * that "a listing in status 'draft' cannot be moved that way" — and then
   * the same sentence with 'archived' — while the row's own status tag, two
   * lines above, said "Draft" and "Archived" in the reader's own words.
   * The translation existed; it simply was not the thing being interpolated.
   *
   * The placeholder is gone rather than fed a translated value, because it
   * was never adding information the screen did not already carry: the status
   * is named, in words, beside every control this refusal appears under. What
   * the reader needs is which MOVE is impossible, and that is the control
   * they are looking at.
   *
   * The SERVER's own 409 (`error.409.invalid_listing_transition`) carried the
   * same placeholder and was reworded here, in the ru and es bundles, for the
   * same reason. That override is GONE as of stapel-listings 0.22.10, which
   * dropped the slot upstream in all three languages — so the refusal now
   * arrives already free of the wire value and this pair authors nothing under
   * `error.*` at all. The refusal is in any case close to unreachable: the
   * dashboard offers only the moves the server declared.
   */
  "listings.blocked.transition":
    "This listing cannot be moved that way from where it is",
  "listings.blocked.delete_active":
    "Archive it first — a listing that is on sale cannot be deleted",
  "listings.blocked.in_flight": "One moment — that is already under way",
  "listings.blocked.no_editor":
    "This app has no screen for editing a listing yet",

  "listings.page.prev": "Previous",
  "listings.page.next": "Next",
  "listings.page.indicator": "Page {page}",

  "listings.nav.detail": "Listing",
  "listings.nav.compose": "Post a listing",
  "listings.nav.compose.short": "Post",
  "listings.nav.mine": "My listings",
  "listings.nav.mine.short": "Listings",
  "listings.nav.favorites": "Favourites",
};

/**
 * Register the English bundle into a core i18n engine. Locale bundles ship as
 * opt-in subpaths (`@stapel/listings-react/i18n/ru`, `…/es`) so a host that
 * needs only English never carries them.
 *
 * A host that renders a listing's details also registers
 * `@stapel/attributes-react`'s bundles — that package owns the twelve
 * `stapel_attributes` error keys in every locale, and the value editors that
 * raise them.
 */
export function registerListingsI18n(i18n: I18nEngine): void {
  i18n.registerBundle("en", listingsI18nBundleEn as I18nDictionary);
}
