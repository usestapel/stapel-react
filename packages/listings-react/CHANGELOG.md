# @stapel/listings-react

## 0.47.0

### Minor Changes

- 7c2463a: Upgrade: without a code edit, saving a listing keeps the answers this build cannot draw, `ListingComposerPage` lets out listings it held before, and a photo that is not a CDN reference is not sent. `@stapel/listings-react` needs `@stapel/attributes-react` 0.19.0. What to check:

  - **Photos.** `images.refs` must hold references of the form `<type>/<id>`, as `useUploadQueue` in `@stapel/cdn-react` returns them. With a URL, a `blob:` preview or a non-string among them the whole gallery stays out of the save, publishing is blocked until the person presses "Continue without these photos", and `onInvalidImages` gets the values. A host with its own skin has to offer `bag.discardInvalidImages()`. A value the listing already holds is always accepted, and nothing is judged before the listing is in the form. Going on without a photo leaves out the refused values and nothing else: a photo that left the bag was removed and does not come back, and the listing's own photos stay when the bag has never held any. Without a bag the values go from `values.images`.
  - **Publishing.** A row that cannot be drawn blocks publishing only when it is required and unanswered, or its rules do not parse. An optional or already answered one does not. `bag.unsupported` lists the types as before; a host that blocks on it itself should read `bag.undrawableBlocking`.
  - **Values.** `ListingDraftValues` has two optional members, `storedFeatures` and `storedImages`. A host that rebuilds the object field by field has to carry them, and a `Record<keyof ListingDraftValues, …>` needs the two keys.
  - **Copy.** `listings.compose.blocked.unsupported_type` has a new sentence and takes `{features}`; a host override still works without it. New keys: `listings.compose.image_invalid`, `listings.compose.discard_images`, `attributes.undrawable.required`, `.kept`, `.kept_hidden`, `.value` (en, ru, es).

  What changed:

  - **Kept answers.** `save-draft` replaces the whole `features_draft`. The answer to a row without a `type` was left out of the body and so deleted, and the answer to a type unknown to the build lost every key but `type` and `value`. Both go back exactly as they came on autosave, on Save, on publish and on the publish after a refusal. The same holds for vocabulary rows when no `VocabularyClient` is in scope.
  - **Hidden rows and category changes** follow the rule of drawable rows. Hidden by a rule or a blank parent: in the form, not in the body. New category: kept when it asks the same slug, otherwise listed in `droppedOnCategoryChange` and restored by a category that asks for it. A row without a type can send only what is saved: a change whose save has not succeeded by the time the category changes, one in flight included, is listed and restored in the same way, even if that save then succeeds. An answer cleared and saved is not kept.
  - **Saving in an effect on `bag.values`** is safe: a save does not change the object. `values.storedFeatures` takes in what was saved on the next answer or category change.
  - **A unit without a number** (`convertible_unit` stored with a blank value) counts as unanswered in a row that cannot be drawn, for the notice, the body and publishing alike.
  - **The notice** names the row, says that the saved answer stays when it is part of what is sent, and shows it when it can be read; structured data, codes and ids are not printed, nor is a staff-only value. A required row without an answer says why the form cannot be sent from here, and "Take me to the first empty field" reaches it.
  - **The "first empty field" button** wraps where its label is wider than the page, for example in Russian at 320px, on every form. Where it fits on one line it keeps its size and place.
  - **Screen readers** hear the refusal of a photo once, politely.
  - **`@stapel/attributes-react`**: `toFeaturesDto(features, values, { stored, vocabularyClient })`, `readableAnswer`, `carriesAnswer`, `carriedAnswers`, `isBlankAnswer`, `blockingUndrawableFeatures`, `answers` in `RenderabilityOptions`, `stored` on `FeatureFields` and `useFeatureFields`, and optional props on `UnsupportedValueEditor`. `useFeatureFields` blocks its submit by the same narrower rule.
  - **`@stapel/listings-react`**: `isListingImageRef`, `invalidListingImages`, `onInvalidImages`, `bag.invalidImages`, `bag.discardInvalidImages`, `bag.undrawableBlocking`, and an optional third argument of `retainKnownFeatureValues` and `droppedFeatureSlugs`. Without that argument the answer to a row without a type counts as dropped, because it cannot be sent.

  Known limits:

  - A listing seeded from its published half, because the draft read answered 404, has only `type` and `value` for each answer, so extra keys are not there to keep.
  - An entry of a type the server itself has retired is read back without its value; there is nothing to keep, and the row counts as unanswered.
  - The server judges the kept answer on publish. For a row whose config has no type it may refuse; the refusal is shown at the row.
  - `draftPatchFromValues` called directly returns a vocabulary answer whole only with `vocabularyClient: null` in its options. The value itself is kept either way.
  - A unit picked without a number and not saved, followed by a category in which the row is of a type unknown to the build, goes out as an answer without a number. Found by reading, not reproduced.
  - When an equal value was saved under another type and the category then changes to one where the row has no type, the answer goes out with its earlier type.
  - Not checked against a running backend, only against its source and a mocked wire.

## 0.46.2

### Patch Changes

- d5ee22f: Upgrade: needs `@stapel/image` 0.7.0 or newer. Nothing else to change.

  The card's and the listing page's photo gestures are the hooks of `@stapel/image/gallery/core`. The markup, classes, test ids, custom properties and behaviour are the same, and every exported name stays (`swipeStep`, `segmentIndex`, `nearestPhotoIndex`, the `SWIPE_*` numbers, `useCardGallery`, `useGalleryPosition`, `CardGallery`, `GalleryPosition`).

  Known limits: compared with the previous version in Chrome only.

## 0.46.1

### Patch Changes

- 51c64d9: The full-screen photo viewer and the detail page's photo strip page by mouse drag: their images are not draggable, so the browser's image drag does not interrupt the gesture.

  Known limits: a real mouse drag is measured in headless Chrome 159 only. Safari, Firefox and real devices are not verified.

## 0.46.0

### Minor Changes

- 5c0517b: **Upgrade.** The detail page has its own sizes: the title is 24px (36px before with
  `headingLevel={1}`), the price 28px to 34px, and the large photo of the one-column
  layout has a height cap. To tune them, set the custom properties below.

  The listing page's one-column layout (`<ListingDetailPane layout="column"
galleryLayout="hero">`) shows the title and the price on the first screen. A
  host sees two differences on a tablet or a small laptop:

  - the large photo is at most 45% of the screen's height, never under 15rem, and
    is cropped to that box. Phones, the photo strip, the grid and
    `layout="split"` draw their photos as they are;
  - the price is the largest text under the photo in both layouts, 28px on a phone
    to 34px on a desktop, with tabular figures. The title is 24px whatever
    `headingLevel` says, so a page that passes `headingLevel={1}` gets a smaller
    title.

  Three custom properties tune it, set on `:root` or on any element around the
  pane:

  | Custom property                      | Default                                             |
  | ------------------------------------ | --------------------------------------------------- |
  | `--stapel-listing-detail-hero-max`   | `max(15rem, 45svh)`; `none` gives the whole 4:3 box |
  | `--stapel-listing-detail-price-size` | `clamp(28px, 22px + 1.5vw, 34px)`                   |
  | `--stapel-listing-detail-title-size` | `24px`                                              |

  The lightbox shows a photo whole at any proportions and inside the dialog, with
  nothing to scroll. `<ListingPhoto>` takes
  `fit="contain"` for that, and `<ListingHeroGallery>` takes `fitScreen` for the
  cap. Both are optional.

  Known limits: not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own. A browser without `svh` draws the whole 4:3 photo.

## 0.45.0

### Minor Changes

- 33af9be: ### Upgrade

  1. The roots of `<ListingComposerPage/>` and `<MyListingsPane/>` are stacking contexts of their own (`isolation: isolate`). A host dropdown, popover or bar rendered inline inside either root is confined to that root's layer: its `z-index` no longer lifts it over what the host draws outside. Render it through a portal, or put the layer on an element around the page. The skin's own dialogs, popovers, dropdowns and toasts are portalled to the body and are not affected.
  2. Under touch a slow drag settles on the nearest photograph, about half a slide, instead of turning at 30%; a flick still turns one. The 30% or flick threshold remains for a mouse drag, for a pen that does not scroll the strip, and in the full-screen viewer.
  3. The listing page's `galleryLayout="strip"` no longer shows a scrollbar, on any device, and keeps an over-scroll to itself (`overscroll-behavior-x: contain`).

  A host that overrode `touch-action` on these strips, or kept touch events from the gallery, can remove that code.

  ### What is new

  Photo strips on cards and on the listing page (`galleryLayout="strip"`) are scrolled by the browser under a finger: the photograph follows it, a vertical swipe scrolls the page and two fingers zoom it (`touch-action: manipulation`). A card strip with nothing left to scroll passes the sideways pan to the rail around it, so a card inside a horizontal carousel no longer holds the gesture. The full-screen viewer's stage allows pinch-zoom (`pan-y pinch-zoom`).

  The default skin raises no layer above page level, so a host overlay needs only `z-index: 1`. The exceptions are the listing page's condensed header bar (`z-index: 20`) and dialogs, popovers and toasts. A host `z-index` set only to outbid the skin's photographs or rails can be `1`.

  ### Known limits

  - Verified in Chrome with touch emulation only, not on real iOS Safari or Android devices.
  - Not verified: whether an over-scroll past a card's last photograph, with no rail around it, becomes the browser's "back" gesture.

## 0.44.1

### Patch Changes

- 4ce15c4: `@stapel/listings-react`: when the "find more" rail arrow that holds focus
  reaches the edge and leaves, focus moves to the opposite arrow, or to the rail
  itself when neither arrow has anywhere to go. The rail is a `group` named by its
  heading, focusable by script (`tabIndex={-1}`).

  README examples in both packages are complete modules that
  `check:doc-snippets` can lint.

## 0.44.0

### Minor Changes

- f9a78b2: The default look of the grid card changes. `<ListingCard>` below 560px of width has no outline and no fill (560px is the card's outer width; from 560px of outer width it is arranged as a row): the photograph has rounded corners on all four sides and the text sits on the page under it. The price leads at 20px with figures of one width, the title is 15px, the specs and the place are 13px. The photograph is square on a card under 240px wide and 4:3 on a wider one; it grows slightly under a hovering pointer, the focus ring goes round the whole card, and the heart pops when a press fills it. All of that movement is off under `prefers-reduced-motion`. The card's list-row arrangement and `<ListingSerpCard>` look as they did.

  A host restyles the tile with custom properties on any ancestor, no `!important` needed: `--stapel-listing-card-price-size`, `--stapel-listing-card-title-size`, `--stapel-listing-card-meta-size`, `--stapel-listing-card-photo-radius`, `--stapel-listing-card-photo-ratio`, `--stapel-listing-card-photo-zoom`. A host stylesheet that reached for the card's outline or its text padding should be checked against the new look. The `.stapel-listing-card-q` wrapper is the card's outer element, around `[data-testid="listings-card"]`; a host selector that looks for it inside the card needs the same check.

  `<ListingBoardPane>` and `<FavoritesPane>` draw card-shaped placeholders in the cards' own columns while they load, announced once as one busy status. `ListingCardSkeleton` is exported for a container that lays out its own grid.

  The skin keeps its layers to itself. The cards, the similar-listings rail and the listing page's gallery are stacking contexts of their own, so a host's sticky or fixed bar that comes later in the document lies over their hearts, counters and arrows. A height set on `.stapel-listing-card-q` is the card's height.

  Under forced colours the placeholders and the "No photo" tile are outlined. `<FavoritesPane>` draws one row of placeholders while it loads.

  An arrow of the similar-listings rail with nowhere to scroll is not displayed and takes no press.

## 0.43.3

### Patch Changes

- 8860038: Regenerated from stapel-listings 0.31.0: new error code `error.403.delegation_scope`; the published backend contract range is now `>=0.31 <0.32`.

## 0.43.2

### Patch Changes

- Editing a published listing no longer opens blank: each empty draft-twin field shows its published value, unless the composer recorded in `draft_meta.composer_cleared_fields` that it was cleared. Save and publish are blocked until the listing has reached the form, and stay blocked if it could not be read (only a 404 on `/draft/` falls back to the published half). An upload queue that never held a photo no longer deletes the listing's photos — start it with them (README, "Editing a listing"). `useSaveDraft` writes its response into the draft read's cache, so a reopen in the same session sees the last save. The listing gallery draws the chosen photo, and the lightbox answers its keys as soon as it opens.

## 0.43.1

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.43.0

### Minor Changes

- 03d2364: `ListingDetailPane` renders the `page.actions` slot: `slots={{ "page.actions": … }}`
  takes a node or a render function called with the page's route params (`{ id }`),
  and draws it in the reader's buy box under the contact control
  (`listings-detail-page-actions`). This is where other pairs' embeds scoped to
  `listings.detail` land, such as `orders.add_to_cart`. The owner's buy box does not
  draw it.

## 0.42.0

### Minor Changes

- c82f6f5: `<ListingBoardPane>` and `useListingBoard`: the public board, paged, narrowed to categories (`categoryIds`, sent as `?category_id=`, stapel-listings 0.27.0). It is the default grid for `CategoryPage`'s `renderListings` on a deployment without the search module. `ListingsApi.list` takes `ListingBoardParams`. Contract pin to stapel-listings 0.27.0.

## 0.41.1

### Patch Changes

- 90f23b5: Contract pins to stapel-notifications 0.28.0 (device-token registration may answer 409) and stapel-listings 0.26.0 (publish may answer 409 for a paused or sold listing).

## 0.41.0

### Minor Changes

- e3a29cc: Contract pins move to stapel-listings 0.24.0 and stapel-categories 0.25.0, whose schemas pin every enum name: the drf-spectacular collision names (`StatusD41Enum`, `Type104Enum`, …) are gone from the generated `schema.ts` in favour of stable ones (`ListingStatusEnum`, `ConvertibleUnitTypeEnum`, …). `ListingLifecycleStatus` reads `ListingStatusEnum`. A host that referenced a collision name in the generated types renames it.

## 0.40.1

### Patch Changes

- 5992470: Docs teach code that lints and type-checks. listings-react README/MODULE.md: the composer's features wiring is `mapLoad(loadStateFromQuery(useCategoryFeatures(id)), (r) => r.features)` with `featuresError` spread only on failure (it was `features.data?.features ?? []`, which `stapel/no-flattened-load-state` rejects, and a MODULE.md snippet that did not type-check); MODULE.md states that `useCategoryFeatures` answers `CategoryFeaturesResult` (an object), not an array. categories-react README says the same. llms.txt (all three): query hooks carry their return type, and a new "Other hooks" section states each exported hook's call shape with its REQUIRED options (`useUploadQueue(...) — required { max; target }`).

## 0.40.0

### Minor Changes

- 1847758: listings-react: `@stapel/currencies-react` is now a required peer. The `/default` entry imports it statically, so declaring it optional let a host without it fail `vite build`. cdn-react / listings-react docs: `useUploadQueue` examples pass the required `target`, and the composer example reads `useCategoryFeatures(...).data?.features`.

## 0.39.0

### Minor Changes

- 8655353: Composer: answers a category switch drops are shelved and come back (value and provenance) when a later schema asks for them again; `setCategory(id, { quiet: true })` drops without reporting in `droppedOnCategoryChange` — for a partition side switch (new/used).

## 0.38.3

### Patch Changes

- 6f005db: The mirror states the deployment's photo requirement (`requireImageOnPublish`, default on) under `images`: the server's refusal of a photo-less publish is a flat `publish_validation_failed` with no field, which left the composer saying "check the highlighted fields" with nothing highlighted. The gate now names the gallery, and a host's reveal can land on it.

## 0.38.2

### Patch Changes

- 59518e8: `@stapel/core/reveal`: a refused field is reached, not only named. `revealField` opens the section it is folded in, scrolls its row clear of sticky and fixed bars (measured at the scrollport's edges), focuses the control (the row when the control is switched off; a searchable select's keyboard held back on touch) and announces label and error through a polite live region. `revealFirstInvalid` finds the first refused field by `aria-invalid` or a row selector. listings-react's "show the first missing field" goes through it.

## 0.38.1

### Patch Changes

- efe7715: Characteristics on a phone: the label track is capped at 45% of the list (`fit-content(45%)`) and a value wraps by word (`overflow-wrap: break-word`), so one long label no longer leaves the values a 15px column that breaks per letter. A listing with a single photograph fills the gallery strip instead of leaving the 14% peek blank.

## 0.38.0

### Minor Changes

- The status probe answers two bodies now, and the pair reads which one it got.

  `GET /listings/{id}/status/` is `AllowAny` and reads `all_objects`, which is
  the point: it is what lets a page say "this listing was removed" instead of
  the 404 a made-up id also produces. But the full body carried `owner_id` and
  `moderation_status`, and listing ids are sequential — so under `AllowAny` it
  was an enumeration oracle over the whole fleet, other people's drafts and
  rejected rows included.

  stapel-listings 0.23.0 keeps the capability and drops the disclosure:
  `ListingStatusResponse` is a discriminated union on `scope`, the owner (and
  the service transport) still gets `ListingStatus`, everyone else gets
  `ListingStatusPublic` — `{scope, is_deleted}` and nothing more.

  `ListingStatusInfo` is therefore the UNION. New: `isOwnerStatus(body)`, the
  typed narrowing, plus `ListingStatusOwnerInfo` / `ListingStatusPublicInfo`.
  `useListingDetail` narrows before it reads: the two-axis status view and
  `viewerIsOwner` are built from an owner body only, and the removed/withdrawn
  sentences — which need nothing but `is_deleted` — are unchanged for a
  stranger. A host that read `status`, `moderation_status` or `owner_id` off
  `useListingStatus().data` must narrow first; it will no longer compile.

## 0.37.1

### Patch Changes

- f14dd79: Raise the skin bundle's budget 36 -> 37.5 KB, measured at 36.15.

  What the bytes bought: `<ListingSerpCard trustPanel>` — the 220px column the
  reference fills its 980px results row with, a component this card did not have
  in any form — and the detail strip committing a swipe through `swipeStep`
  rather than native scroll-snap, which could express neither half of the
  owner's rule. The two gallery counters and the condensed title also doubled
  their selectors, which is what stopped the detail counter's size, line-height
  and white colour being inert over a black photo scrim.

  Measured rather than assumed: the SAME source builds to 35.44 KB against the
  siblings pinned before this train and 36.15 KB against the ones it bumped, so
  about 710 B of the growth is not this package's source at all — larger than
  the 152 B overage itself. 37.5 leaves 1.35 KB, the headroom the previous raise
  left; 37 would have left 850 B, which is the rounding this entry has warned
  about seven times.

## 0.37.0

### Minor Changes

- fadff50: `<ListingSerpCard trustPanel>` — the seller-trust column the reference draws,
  as slots, without the claims.

  Measured on the reference's 980px results row: a fixed 220px column on the
  card's trailing edge carrying the seller's name, a one-line rating, two badges
  and both verbs. Fixed rather than a flexible remainder, because a remainder
  makes the panel's width a function of the title's length and the verbs then
  change size row to row. Applied in the ROW arm only — below the row threshold
  the card is a stacked tile, and a 220px column beside a 260px card is not a
  layout.

  THE BADGES ARE SLOTS AND NOTHING ELSE, and that is the point rather than a
  detail. The reference's badge wording asserts facts about a seller —
  documents checked, a reliability grade — which a given deployment may not
  hold. A badge is drawn only where the host can name the fact behind it from
  its own data, so this pair ships the shape and never the claim: pass no
  badges and the panel draws none, with no placeholder and no reserved box
  suggesting a verification is coming. An empty array draws nothing too.

  The whole panel is absent when nothing is passed, so a host with only a seller
  name gets a seller name.

### Patch Changes

- d509a8b: The gallery counters and the condensed title outrank antd instead of tying it.

  `stapel/no-inert-typography-override` found the detail gallery's counter still
  carrying the defect 0.36.1 fixed one component over:
  `.stapel-listings-detail-count` is a single class at (0,1,0) and the class
  lands on an antd `Typography.Text`, which carries a per-theme class injected
  into `<head>` at runtime — second, so it wins the tie. The counter's
  `font-size` and `line-height` were inert, and so was its white colour: the
  text on a 55% black photo scrim was whatever antd's Typography says, not the
  white the scrim was designed for.

  The card gallery's identical counter and the condensed bar's title are doubled
  too. Both are plain spans today, so nothing contests them — but the cost of a
  doubled selector where there is no competitor is zero, and "it is still a
  span" is not a property worth depending on when the same defect has now
  shipped three times in this package.

- 0fa3fd6: The listing strip commits on the owner's swipe rule, not the browser's.

  The rule is 30% of a slide OR a flick, and one gesture moves exactly one
  photograph however far it travels. The strip answered with native
  scroll-snap, which can express neither half: there is no threshold to set,
  because the browser snaps to the NEAREST point — 50% by construction, measured
  on the stand as no commit at 45% of the hero's width and a commit at 48% — and
  `scroll-snap-stop: always` governs a fling's momentum rather than a finger the
  scroller is following, so a long continuous drag crossed as many slides as the
  finger did and advanced two photographs.

  The rule now runs where the finger is, through `swipeStep`: the same function
  the card's strip and the desktop lightbox already commit on, which returns
  `-1 | 0 | 1` and is therefore one photograph by construction. Two answers to
  one question inside one package become one.

  `touch-action: pan-y` is the other half — the browser stops panning the strip
  sideways, so exactly one thing moves it and the two cannot disagree. A
  diagonal thumb still scrolls the page.

## 0.36.1

### Patch Changes

- 30a065b: The card type scale outranks antd's runtime sheet instead of racing it.

  0.36.0 declared the scale on a single class and shipped inert. antd generates
  a per-theme class carrying Typography's own `font-size`, injects it into
  `<head>` at RUNTIME — after this package's static sheet — at the same (0,1,0)
  specificity a single class has, so it won on order. Measured on a live
  storefront: the class was on the element, the card's container was 1062px, the
  `@container` rule was in the sheet, and the computed size was still antd's
  16px. A `@container` wrapper adds no specificity of its own.

  Worse than no change, because 0.36.0 also removed the inline `fontSize` the
  SERP card used to carry: the inline style was the one thing that did outrank
  antd, so the card lost its size entirely rather than converging on the shared
  one.

  The selectors are doubled now, which is (0,2,0) against antd's (0,1,0) and
  wins on specificity rather than on order — the only thing that is stable
  against a sheet injected after yours.

## 0.36.0

### Minor Changes

- 967be42: The card title and the card price are one scale, declared once, from the
  brand's ladder.

  Measured on a live storefront at 1440: the SERP list card priced at 22px while
  the grid card beside it priced the same role at 16px. The same role rendered
  two ways inside one product is worse than any gap against a reference, and the
  cause was a second call site — `ListingSerpCard` set `fontSize.xl.fontSize`
  inline and `ListingCard` set nothing.

  That number carried a second defect. `fontSize` from `@stapel/tokens` is the
  DEFAULT theme's ladder, resolved into the bundle at build time, so a brand
  that publishes its own ladder never reached the component: the brand is chosen
  at run time and a compiled-in number does not move. The measured storefront
  draws `lg` at 18/22 and `xl` at 21/26; the card was drawing 22/33.

  Both cards now carry `CARD_TITLE_CLASS` / `CARD_PRICE_CLASS`, and the shared
  sheet declares the scale once in custom properties, so the brand's ladder is
  the one that applies. The tier asks the CARD's width at the row arm's own
  threshold rather than the window's — a window query would put an 18px title in
  a 280px grid tile on a wide screen, and this package's sheet already refuses
  `@media (min-width` for that reason.

  No weight is set: the prices are `<Typography.Text strong>` and the brand's
  own `fontWeightStrong` decides what strong means.

## 0.35.0

### Minor Changes

- 7c9178a: Three things the reviewers measured on a live classified at 390 / 768 / 1024 /
  1440 in both themes: the card's spec line runs past its column, the listing
  page's «find more» rails are staircases, and the characteristics read as prose.

  **The spec line's box, and why last release's fix never acted.** The line's
  truncation was moved onto the span that holds the words a release ago, with
  `min-inline-size: 0` so it could shrink. The class was on the element, the sheet
  was in the document, every declaration was in it — and the span still ran 7px
  past its column on one category page and 47px on another. What was missing is
  that antd writes `a.ant-typography-ellipsis, span.ant-typography-ellipsis
{display:inline-block; max-width:100%}`, which scores (0,1,1) against a single
  class's (0,1,0): it wins on SPECIFICITY, so no load order and no hoisting could
  have saved the rule. The box was never a flex container, the span was therefore
  never a flex child, and `min-inline-size: 0` on an element that is not a flex
  item does nothing. `.ant-typography-ellipsis-single-line`'s `white-space: nowrap`
  then inherited into the span, so it could not break either.

  So the `ellipsis` prop goes — the prop IS what puts those classes on the box —
  and the cut becomes the module this card already answers "how do I cut text"
  with: `titleClamp.ts` at one line, the same class and the same hoisted sheet as
  the title, the place and the description, with the ellipsis after a whole word
  instead of inside one. The box keeps `display: flex` + `min-inline-size: 0`, its
  selector doubled so it outranks any single class or element-plus-class whatever
  the load order. Measured in headless Chromium on the DOM this component renders,
  with antd's own rules, in a 180px column: before, box `display: block`, span
  `display: inline` and 454.77px wide — 274.77px past the column; after, box
  `display: flex`, span 180px, zero past it.

  **The two rails are rails.** `RELATED_CARD_WIDTH` is one fixed 220px instead of
  `min(46%, 220px)`: `min()` takes the smaller, so the share won on any rail
  narrower than about 478px and the same card was 175.72px wide with a 131.78px
  photo at 390 and 220 / 165 at 1440 — one card, several sizes, with the photo
  height following the width. The title reserves two lines (`min-block-size: 2lh`,
  two of its own line-height), because a card whose title fits on one line pulled
  its price 24px up: measured on one live rail, six prices at 1733px and two at 1709. And the rail has EDGE CONTROLS — both always rendered, `hidden` while
  there is nowhere to go in that direction, each stepping one card plus its gap
  through `scroll-behavior: smooth`. The live rail's `scrollWidth` was 1844
  against a `clientWidth` of 988 with no arrow, no fade and no "more" card: the
  last card was cut at the container's edge and nothing said the rail moved.
  New exports: `RELATED_CARD_WIDTH`, `RELATED_CARD_GAP`, `RELATED_FRAME_CLASS`,
  `RELATED_ARROW_CLASS`. `RELATED_CARD_BASIS` is gone with the percentage it held.

  **«Characteristics» is a table again, and not the table it was.** The row was a
  paragraph — a muted label, one non-breaking space, the value in the same flow —
  which fixed a real defect (antd's `<Descriptions>` gave a long answer a cell a
  third of the page wide to wrap inside) and produced the next one: with the label
  inline, every value starts wherever the label before it happened to end, so a
  list of characteristics reads as prose and there is no column for an eye to run
  down. The list is now a grid of `minmax(0, max-content)` and `minmax(0, 1fr)`,
  with the gap from the spacing tokens and the ROW dissolved into it
  (`display: contents`), so its label and its value are the grid's own items and
  one label column is shared by every row. Both findings hold at once, which is
  the point of those tracks: the label column is exactly as wide as the longest
  label and never a reserved third of the page, and the value takes every pixel
  that is left. Measured in headless Chromium: four values began at four different
  x positions before and at one after, at 390 and at 1440, and the long answer's
  measure at 1440 went from 448px to 1334px. New exports: `SPEC_LIST_CLASS`,
  `SPEC_VALUE_CLASS`, `SPEC_FOOT_CLASS`, `SPEC_ROW_CLASS`, `SPEC_LABEL_CLASS`,
  `SPEC_STYLE_HREF`.

## 0.34.0

### Minor Changes

- e2ee9c0: The canned questions fit what the listing is about, and every one of them opens with a greeting.

  The founder opened a job vacancy on the live site on 2026-09-13 and was offered
  to ask the hiring manager whether their vacancy was still for sale, whether the
  price was negotiable and whether there was delivery. Those four are a GOODS
  classified's four, and every listing on the board got them — vacancies,
  services, flats — with no greeting in front of any of them, in a chip whose
  whole job is to become the first line of a message to a stranger.

  `<ListingDetailPane questionTopic>` states what kind of thing the page is about
  — `"transport" | "realty" | "jobs" | "services" | "goods"` — and the pair picks
  the sentences. A vacancy is asked whether it is still open, what the hours are
  and where to send a CV; a service, whether it is still provided, what it would
  cost and when there is a free slot; goods keep the four they had. `"transport"`
  and `"realty"` take the goods set today, because a car and a flat are bought
  with exactly those questions and inventing separate wording for them would be
  this pair writing copy nobody asked for — they are named so a host can state
  the truth about its own tree and so the day one of them earns its own set, no
  call site changes.

  **It is a prop and not a read, and that is a boundary rather than a
  preference.** The detail wire carries `category_id`: a bare string, nullable,
  with no slug, no ancestry and no name. Turning it into "this is a job" is a walk
  up the CATALOGUE, which belongs to `@stapel/categories-react` — a pair this one
  does not import. The storefront routed the visitor here through that tree and
  already knows. A host that states nothing keeps exactly the chips it had, and
  `quickQuestions` still overrides everything.

  Every default now opens with a greeting, written into the copy per locale
  rather than concatenated in front of it: a greeting is punctuation and register
  as much as words, and a pair that prefixed a string would be deciding another
  language's punctuation in TypeScript. Six new keys in `ru`, `en` and `es`.

  New in the headless entry: `quickQuestionKeys`, `ListingQuestionTopic`,
  `DEFAULT_QUESTION_TOPIC`.

## 0.33.1

### Patch Changes

- A card's LOCATION line is cut by the same rule as its title — after a whole
  word, never inside one.

  Measured on the live storefront at 390px, where the grid card is tiled two
  across: the place came out as a city, a comma, and the district name that
  follows it chopped four letters in, on cards for two different Russian cities.
  The title one row above it had already been fixed to wrap and clamp. So the
  card was answering "how do I cut text" two different ways on two adjacent
  rows, which is the thing `titleClamp.ts` was written to stop.

  All three cards were wrong, each in its own way — the grid card and the tile
  card on antd's `<Typography.Text ellipsis>`, the list card on no rule at all,
  so a two-part place name simply wrapped and made the row ragged beside its
  neighbours.

  **The line count is now a parameter of the one rule, not the excuse for a
  second one.** `titleClamp.ts` emits one sheet, under one href, with one arm per
  count: `TITLE_CLAMP_LINES` is 2 and `LOCATION_CLAMP_LINES` is 1. Both arms
  carry the same `-webkit-box` clamp, the same doubled-class specificity, and the
  same `overflow-wrap: normal`.

  One line for the place, and the reason is in the source: the place is a
  subtitle, which city it is reads from the first words, and a card's height has
  to be a property of the GRID rather than of how long this particular
  neighbourhood happens to be called (D185 — a wrapped place name grew the text
  block 104 → 128px and left the two cards beside it standing 24px shorter). One
  line was always the intended count; the bug was only the cut.

  Why swapping `ellipsis` for the clamp fixes it, given both draw one line: antd's
  `ellipsis` is `white-space: nowrap`, so the line has no word boundary to break
  at and the cut falls at whatever pixel the column ends — inside a word, always.
  A one-line `-webkit-box` still wraps: the browser breaks at the last whole word
  that fits, hides the rest, and puts the ellipsis after it. Verified in headless
  Chromium at a 186px column, old rule beside new.

  Two smaller consequences, both improvements:

  - `ellipsis` truncated in JavaScript and offered the remainder back as a
    hover-only tooltip, which is nothing at all on the phone this was measured
    on. The clamp hides the overflow in CSS, so the whole place name stays in the
    DOM — selectable, findable by find-in-page, and read out in full by a screen
    reader.
  - Renamed inside the package, no public API: `titleClampCss` →
    `cardClampCss`, `TITLE_CLAMP_STYLE_HREF` → `CARD_CLAMP_STYLE_HREF`. The
    emitted class names and the stylesheet href are unchanged, so a host
    stylesheet reaching for either still matches.

## 0.33.0

### Minor Changes

- The listing page reads like the reference: a title above two columns, a gallery a person can actually open, and the two verbs above the fold

  Four things the owner's comparison against the reference classified filed against this page, all measured rather than preferred.

  **The desktop's reading order.** The title stood INSIDE the reading column,
  under the gallery, so the one line that says what the page is about arrived
  after a 4/3 photograph — below the fold at 1440×900 on a listing with a tall
  picture. `layout="split"` now draws the reference's order: the title (carrying
  the view count with it) full width, and the two columns under it — photographs
  left, price + actions + seller right. The breadcrumb above it is the host's; it
  owns the route. The one-column arm is untouched.

  **`galleryLayout="hero"` — the desktop gallery.** The walk of 2026-09-12 found
  three absences at once: a grid of equal tiles, no arrows anywhere, and no way to
  enlarge a photograph at all. On a listing with seven pictures a person could see
  seven thumbnails of a phone and never one phone. The hero arm is the reference's
  own anatomy — one large photograph, a filmstrip whose thumbnails change it
  (`aria-current`, so the mark a reader sees and the one a screen reader hears are
  one fact), and a lightbox behind a click on the large one: two arrow controls,
  the two arrow keys, a swipe, and Escape. Focus moves into the lightbox as it
  opens, Tab is trapped across the whole dialog, and every way out returns focus
  to the hero that opened it — none of which the dialog underneath does for
  itself. It is a `<SkinDialog>`, so the theming, the mask and the portal are the
  substrate's. **The default now depends on `layout`**: `"hero"` under
  `layout="split"`, `"grid"` otherwise. `layout="split"` is the host stating it
  granted a desktop, and the desktop's gallery is the hero; a split host that
  wants the old grid says `galleryLayout="grid"`. The phone's `"strip"` is
  untouched.

  **The two verbs above the fold.** The canned questions were drawn ABOVE the
  contact slot, and on a 390px phone four wrapping chips are a row and a half
  standing between the price and the only two controls a buyer came for — the
  contact row needed a scroll on every listing. The chips now follow the verbs,
  which is also the honest order: a chip is a shortcut INTO the conversation the
  button opens.

  **`asidePlacement="before-actions"`.** The reference's phone order is price,
  who is selling it, then the two verbs. The two existing placements could only
  put the seller block under the verbs or a screen further down.

  **And the card photo strip no longer peeks.** Measured on the stand at 390 and
  at 1024, confirmed by two reviewers: the strip's port was 267 CSS pixels and one
  slide 245, so the second photograph began at x=253 and fourteen pixels of it
  were painted between the picture and the card's trailing edge — with the "1 of
  N" counter and the heart standing on top of that sliver. A feed read as a column
  of torn images. The peek is a real affordance where `<SkinCarousel>` argues for
  it (a full-width phone gallery, where the sliver is the only thing saying there
  is more), and a card is the other case: it already draws dots and a counter, so
  the same fact was stated twice and only one of the two statements cut a
  photograph in half. `<ListingPhotoStrip>` passes `peek={false}`; the dots and the
  counter are unchanged, and the listing page's own gallery is untouched.

## 0.32.0

### Minor Changes

- 4d56823: The list card fills its text column, with the description's opening

  Measured at 1440: the card is 1088px, the photo takes 260 and the actions rail
  179, leaving a ~600px text column holding a price, a title, an 81px spec line
  and a place. The column was allocated and empty, which reads as a card that
  stops halfway.

  `descriptionSnippet` is the host's string and arrives ALREADY CUT — the search
  projection carries `description_snippet`: plain text, ~160 characters, ended on
  a whole word, with nothing appended. This card never re-cuts it, because the
  second cut is the one that lands mid-word. It is drawn under the title in the
  secondary tone, carrying the same shared clamp the title does, so one module
  still answers "how does this card cut text" for every string on it.

## 0.31.0

### Minor Changes

- e426b2d: The list card reads its rating with the price, through a slot of its own

  `<ListingSerpCard>` had one seller slot, drawn at the bottom with the place, so
  a container with a rating to show had to put the stars there — three lines
  below the price they qualify. The reference reads photo, stars, price, title.

  `ratingSlot` is a second slot rather than a position for `sellerSlot`, because
  the two answer different questions: a rating is a fact about the offer and is
  read with the price, a seller's NAME is provenance and belongs with the place.
  Both stay outside the anchor, for the reason the photo strip already lives by —
  a rating usually links to the reviews it summarises, and a link inside a link
  is neither valid nor operable.

  The caveat is `sellerSlot`'s and is repeated on the new prop: `<RatingBadge>`
  fetches, so a page of results reads every rating in ONE batched query keyed by
  the distinct owners on the page and hands each card its answer.

## 0.30.6

### Patch Changes

- 0fccad9: The title clamp outranks a host's own selector on the same element

  `-webkit-line-clamp` does nothing without `display: -webkit-box`, and that one
  declaration was the easiest in the rule for a container to overwrite by
  accident. A single class selector scores (0,1,0) — exactly what
  `[data-testid="listings-serp-title"]` scores — so whichever sheet loaded last
  won.

  Measured on a live storefront: the host set `display: block` on its title
  testids to stop two inline spans running together, that rule came second, and
  every clamp in the app went inert. The class was on the element, the sheet was
  in the head, `-webkit-line-clamp: 2` was in the computed style, and a
  113-character title drew three lines — every check that could be made without
  a browser passed.

  The rule now repeats its own class, scoring (0,2,0). It cannot lose that tie,
  and still loses to a host that really means it.

## 0.30.5

### Patch Changes

- e738f0f: The list card clamps its title too, so all three cards read one rule

  `titleClamp.ts` was introduced to end two cards answering one question two
  ways. It ended one of the two: `<ListingSerpCard>` — the card a live
  storefront draws in its DEFAULT view, and therefore the one most people are
  actually looking at — was still a bare `<Typography.Text>` with no clamp at
  all. Not cut mid-word, because it had no ellipsis either; simply unbounded, so
  a long title ran on for as many lines as it wanted and left the row ragged
  beside its neighbours.

  It now carries `TITLE_CLAMP_CLASS` and hoists the same sheet under the same
  `href` as the grid card and the tile. The suite asserts the rule across all
  three cards together rather than card by card, which is the shape of the
  mistake it is there to catch: the first fix reached the tile and missed the
  grid, the second reached the grid and missed the list.

## 0.30.4

### Patch Changes

- 4b2323b: A card title is two lines, and the cut is never inside a word

  `ListingFeedCard` (the tile) clamped its title to two lines. `ListingCard` (the
  grid card) used antd's `<Typography.Text ellipsis>`, which is ONE line and puts
  the cut wherever the line happens to end — in the middle of a word for any real
  title. On a live storefront's home grid that drew job titles cut mid-word,
  while the tile beside it wrapped the same string over two lines.

  Two cards, two different answers to one question, and the wrong one was on the
  busiest surface. The answer now lives once, in `titleClamp.ts`, and both cards
  read it: `-webkit-line-clamp: 2` (so the browser puts its own ellipsis at the
  end of the second line) plus `overflow-wrap: normal` (so a long word moves to
  the next line whole instead of being broken to fill the current one — the same
  defect one level down).

  It stays a hoisted stylesheet rather than a style object, because
  `-webkit-line-clamp` and `-webkit-box-orient` are dropped silently by every
  style serializer outside a browser: a card written that way clamps in Chrome,
  does not clamp in a test, and nothing says which.

  `FEED_TITLE_CLASS`, `FEED_CARD_STYLE_HREF` and `feedCardCss` remain as aliases.
  Both cards now emit the sheet under the same `href`, so React hoists one copy
  for a page showing both card shapes.

## 0.30.3

### Patch Changes

- bbb8454: A swipe advances exactly one photo, and only past a real threshold

  The card gallery committed an advance after a fixed `SWIPE_MIN_PX = 32` of
  travel, whatever the photo's size — 9.1% of a slide on a one-column phone card
  and 18.8% on a two-column feed tile. Worse, the gesture's origin was reset on
  every commit, so one continuous drag committed once per 32px travelled: a drag
  across three slide widths advanced three photos, and a fling advanced as many
  as there were. The middle photo flew past on a light gesture.

  `swipeStep(dx, dy, slideWidth, velocity)` now commits on either:

  - **distance** — at least `SWIPE_COMMIT_FRACTION` (0.3) of the SLIDE's own
    measured width, via `measureSlideWidth()` (the first slide's box, taken once
    at pointerdown; the media well is 8% too generous because of the carousel's
    peek, and the viewport is not the geometry that matters), or
  - **velocity** — at least `SWIPE_FLICK_VELOCITY` (0.5 px/ms) over a
    `SWIPE_VELOCITY_WINDOW_MS` (100ms) moving window, so a gesture that crawls
    and is then thrown is read as the throw the person meant.

  It returns only `-1 | 0 | 1`, and a per-gesture latch means one press can never
  move more than one photo. A horizontal gesture that falls short snaps back to
  the active slide. `SWIPE_MIN_PX` stays as a tap-wobble floor and is documented
  as a floor rather than as the price.

  The detail gallery's strip is native scroll-snap; it gains
  `scroll-snap-stop: always`, so a fling comes to rest on the next photograph
  instead of flying past however many its momentum carried.

  `measureSlideWidth` returns `0` when nothing is laid out, and `swipeStep` then
  falls back to the pixel floor rather than inventing a width. The extra
  parameters are additive, so an existing two-argument caller is unchanged.

## 0.30.2

### Patch Changes

- Changing category no longer carries an answer the new category will not take.

  Retention asked only whether the new schema DECLARED a slug, so two leaves
  that both declare `color` — with different options behind it — kept a value
  the new one refuses. Measured on a live stand: an analysis answered the colour
  `zolotoy` on a wristwatch leaf, the category was corrected to laptops (gold is
  `zolotistyy` there), and the publish gate then shut on a field the catalogue
  marks optional and the server publishes without.

  `retainKnownFeatureValues` and `droppedFeatureSlugs` now judge the VALUE with
  `mirrorValidate` — the same function the publish gate reads, so a kept value
  can never be one the gate refuses — and a dropped answer is named rather than
  lost. The judge runs only when the schema actually changes, so a half-typed
  answer inside one category is still the person's to fix.

## 0.30.1

### Patch Changes

- `<ListingDetailPane>`: a heading's own margin stops adding to the column's
  declared gap.

  The pane's block columns already reset every direct child's `margin-block` to
  zero, and headings were the one child the sheet could not reach: that reset is
  `.column > *` — one class, specificity (0,1,0) — while antd writes its heading
  margins as `h2.ant-typography`, one class AND one element, (0,1,1). So a
  `<Typography.Title>` kept its own margin and it ADDED to the gap. Measured on
  the stand with the reset live: 29px between the price and the button under it
  at 1440 and 27 at 390, where the buy column declares 12; 42.4 and 53.6 in the
  reading column, where it declares 16.

  An inline declaration is the one thing that beats a sheet without an
  `!important`, so the pane's headings state the reset themselves
  (`DETAIL_TITLE_RESET`, exported) — the price, the listing's title, and both
  section headings, swept together, both ends of the block axis because a heading
  after a paragraph takes antd's `margin-top` as well. The column's declared gap
  is now the only spacing between its blocks.

## 0.30.0

### Minor Changes

- 0421227: The listing page gets the four things the reference has and it did not.

  Four rows of the closing-wave comparison inventory, all on
  `<ListingDetailPane>`, plus one verdict that is not a defect in this package.

  **A condensed bar the pane draws itself.** Past the first screen the reference
  classified pins back / title / heart / share to the top of a phone listing;
  this pane offered `renderActionsBar` and left every container to write the
  same four things. `actionsPlacement={["header", "condensed-top"]}` is the pane
  drawing it — `onBack` is the arrow (absent, there is none: a listing opened in
  a new tab has nowhere to go back to), the title is one ellipsised line, and
  the cluster is the SAME travelling `<ListingActions>` the movable-cluster
  portal already moves, so the page still mounts one `useFavoriteToggle` and one
  `aria-pressed` heart. The threshold is the title leaving the fold rather than
  the reference's "~160px", which is a fact about its own header height. A host
  that also passes `renderActionsBar` keeps it: the specific answer beats the
  default one, and two bars never stack.

  **The strip says where it is.** `galleryLayout="strip"` is a native scroll
  container and the page had no active-photo indicator at all (§20b: a full
  slide of `scrollLeft` moved the strip and moved nothing else).
  `useGalleryPosition` reads the strip's own `scroll`, throttled to one
  measurement per animation frame, from live rectangles rather than
  `scrollLeft / slideWidth` — and the "3 of 16" pill stands in a frame BESIDE
  the strip, because an absolutely positioned child of a scroller scrolls away
  with the content it is counting. Nothing here is keyed off a tap: the gesture
  that changes the photograph is not one.

  **Four canned questions above the contact control.** `quickQuestions` (the
  pair's own four, in en/ru/es; a host's own list; `[]` to switch off, capped at
  four) with `onQuickQuestion` reporting the press. The press is a callback and
  not a prefilled composer on purpose: `@stapel/chat-react` 0.12.1's door takes
  no initial message — `<StartDirectChat>` takes a seller and a subject,
  `useStartDirectChat` posts `{userId, subject}`, `<MessageComposer>` opens on an
  empty string — so a pane that claimed to seed it would be inventing a seam the
  other pair does not have. Without the callback the block is not drawn, and the
  owner never sees it: the owner is the person being asked.

  **Two "find more" strips.** `similar` / `fromSeller` take rows and draw
  `<ListingRelatedStrip>`; `renderSimilar` / `renderFromSeller` take the whole
  section and are handed `{listingId, categoryId, ownerKey, axes}` to build a
  query with. Two sections and not one rail, because the reference draws two and
  they answer different questions. The rows come from the host's search: this
  pair does not read search, and the detail wire carries a category id, not a
  slug. Neither strip is drawn empty.

  **And the characteristics table, which was not the bug.** The comparison
  measured ~2.5× fewer fields than the reference on the same kind of listing.
  Read against a live answer: the pane applies no cap and no filter beyond
  dropping form `header` rows, and it counts what it cannot key
  (`listings-detail-unreadable`). The shortfall is in the DATA — the listing the
  comparison measured carries seven feature rows on the wire, and a
  fully-filled one in the same category carries twenty-eight, all of which the
  pane draws. What is added is the reference's FOLD, not rows:
  `<ListingSpecList limit>` / `<ListingDetailPane characteristicsLimit>`, default
  unlimited, folding only when it saves at least two rows, opening in place.

  Also fixed on the way past: `useTitleVisibility` attached a fresh
  `IntersectionObserver` to the heading on every render. `<Typography.Title ref>`
  is antd's, which merges refs and invokes them itself, and a ref callback's
  return value means nothing to a caller that is not React — so the cleanup was
  dropped. Three live observers on one `<h1>` after two crossings, each
  announcing the crossing again to `onTitleVisible`. The hook now holds the one
  live observer by the node it watches and disconnects from an effect as well.

  `test/detailCondensedBar`, `test/detailGalleryPosition`,
  `test/detailQuickQuestions` and `test/detailRelated` are the four; the bar's
  cluster is asserted by ELEMENT IDENTITY across the move, the gallery by a faked
  strip scroll, and the observer by the count of LIVE observers after three
  crossings.

  The `/default` size budget is raised 31 → 33 KB (measured 31.84) — the note in
  `package.json` says what was bought and what was measured against what.

  **And the page's own rhythm, which was the sum of two systems.** The stand's
  tidiness probe measured the gaps INSIDE `<ListingDetailPane>`'s column at 1440
  and 390: 111.05, 53.59, 42.39, 29 and 27 pixels, in a container that declares
  16 (12 in the buy column). Five distances, none of them chosen. A flex `gap`
  governs only the space a container puts BETWEEN its children, and half the
  children here are antd components carrying an outer margin of their own —
  `<Divider>` 24 above and 24 below, `<Typography.Title>` its level's
  margin-block-start, `<Typography.Paragraph>` about a line — and a margin and a
  gap add.

  `detailRhythm.ts` is the answer, and it is deliberately the same three-line
  answer `@stapel/categories-react`'s `blockRhythm.ts` gives a catalogue page:
  `margin-block: 0` on every direct child of each of the pane's three block
  columns (the page column, and the split layout's reading and buy columns). The
  section rule is the one exception, because a horizontal rule is a BREAK and
  not a block: `DETAIL_RULE_CLASS` gives it one token step on each side
  (`DETAIL_RULE_SPACE`, `spacing[2]`), so the break lands at `gap + step` and the
  number is a decision rather than whatever antd's 24 summed to. Specificity, not
  `!important`: `.column > .rule` beats `.column > *`, and a host can still
  out-specify both.

  **The card's spec line was a correct picture over a wrong box.**
  `listings-card-specs-text` measured 57px wider than the element it sits in.
  `<Typography.Text ellipsis>` clips on ITSELF and the badge row's `<span>` is a
  separate inline box that lays out at its natural width regardless — so the
  overflow was hidden and the geometry was still wrong, which is what a container
  measuring the card reads. The line is a flex container now and the span a flex
  child with `min-inline-size: 0` — the declaration without which a flex item
  stays pinned at `min-width: auto` and every other rule is decoration — with the
  `overflow`/`white-space`/`text-overflow` moved onto the span that holds the
  words.

  `test/detailRhythm.tsx` enumerates every direct child of each column and
  asserts the reset's selector matches it (jsdom resolves no `margin-block` from
  a sheet, so the claim is the scope plus the absence of any inline margin that
  would beat it), and `test/cardSpecLineBox.tsx` asserts the flex child and its
  `min-inline-size`. Both were red before: four of the eight assertions fail with
  the classes removed.

  No budget change: `/default` measures 31.98 of 33.

## 0.29.1

### Patch Changes

- 68d5906: The last hand-written error override is gone, because upstream fixed the text.

  `error.409.invalid_listing_transition` interpolated `{from_status}` — the wire
  value, `draft` / `archived` — into translated prose, so a seller read an English
  status word inside a Russian sentence two lines under a status tag rendered in
  their own language. This pair carried a local override for exactly that, with a
  note saying to remove it when upstream dropped the placeholder.

  stapel-listings 0.22.10 dropped it, in all three languages including the en
  canon, so the contract pin moves to `v0.22.10` and the refusal is regenerated:

  - en `Invalid status transition for {from_status}` → `This listing cannot move to that status from the one it is in now`
  - ru `Недопустимая смена статуса для «{from_status}»` → `Из текущего статуса объявление нельзя перевести в выбранный`
  - es `Cambio de estado no válido para {from_status}` → `El anuncio no puede pasar de su estado actual al estado elegido`

  The override is deleted and this pair now authors nothing at all under
  `error.*`. The assertion that guarded the override — `toContain("{from_status}")`
  over the generated bundle — is **inverted rather than removed**, so both ways
  this could regress stay red: a re-added placeholder upstream, and a re-added
  hand-written copy here. `params.from_status` is unchanged and is still what
  `ListingActions` reads.

## 0.29.0

### Minor Changes

- 70ca317: The seventeen refusals this pair used to write are the module's own words now

  `stapel-listings` 0.22.8 ships `translations/errors.ru.json` and
  `errors.es.json` — the first release in which the seventeen error codes it owns
  have any language but English. Until today the pair stood in for that: `gen:errors`
  pointed `ERRORS_CATALOG_DIR` at **stapel-core's** catalogue (a module's own slot
  filled by a stranger), listed `stapel_listings` in `ERRORS_LOCALE_EXEMPT_OWNERS`,
  and `src/i18n/ru.ts` / `es.ts` carried seventeen hand-written sentences beside the
  generated bundle that did not.

  The pin moves to v0.22.8, the exemption drops, and those seventeen hand-written
  lines are **deleted** rather than kept beside the upstream ones. One string, one
  source: with both present the same key resolves twice, nothing in either file can
  say which one a screen showed, and the two drift the next time either side is
  reworded. `listingsErrorBundleRu` / `listingsErrorBundleEs` (the `./i18n/ru` and
  `./i18n/es` exports) therefore grow by those seventeen keys, and stop being
  `Partial` for them.

  Thirteen of the wordings change as a result — upstream is terser than what stood
  in for it (`error.400.category_required` was "you need to pick a category" and is
  now "a category is required"; `error.409.listing_cannot_delete_active` now names
  the archive, which is the move the server actually wants). Four were already
  byte-identical.

  **One override survives, and it is deliberate.** `error.409.invalid_listing_transition`
  interpolates `params.from_status` — the WIRE value, `'draft'` / `'archived'` — into
  translated prose, which is the sentence a live cabinet once showed a seller while
  the row's own status tag two lines above said "Draft" in their language. The pair
  keeps its placeholder-free sentence, commented where it sits, and `test/i18n.test.ts`
  now goes red if upstream drops the placeholder (so the override gets deleted rather
  than quietly duplicating the catalogue). **Upstream ask for stapel-listings**: drop
  `{from_status}` from the ru and es texts for that code.

  The 13 `stapel_attributes` codes stay exempt and stay out. stapel-attributes 0.9.3
  ships a catalogue of its own now, but merging it _here_ would give one refusal two
  sentences from two packages — that catalogue's consumer is `@stapel/attributes-react`,
  which owns those keys.

  Also in the 0.22.4 → 0.22.8 span: `RefSelectDao` gains `prefix` and `postfix`
  (optional, nullable strings) in the generated client, matching `StringDao`/`IntDao`/
  `FloatDao`. `docs/errors.json` and `docs/flows.json` are byte-identical across it.

  `i18n/ru` measures 5.52 KB and `i18n/es` 4.2 KB after the swap; both budgets
  (6 KB / 4.5 KB) unchanged.

## 0.28.1

### Patch Changes

- ef75b1b: listings: a confirmation toast no longer outlives the surface that spoke it — and the suite now says so per test

  **The defect, as CI met it.** `@stapel/listings-react#test` was failing two runs
  in three on inputs whose turbo hash had not moved: all tests passed, and the job
  then died on an unhandled `ReferenceError: window is not defined` thrown out of
  react-dom, blamed on `test/favoriteFeedback.test.tsx` and `test/detail.test.tsx`.
  Neither file was at fault, and no `--pool` setting was going to fix it.

  **Root cause.** `useNotice()` raises its confirmation through a holder mounted
  OUTSIDE the component tree — antd's `<App>` holder where a host mounted one, and
  otherwise a React root antd's static `message` entry renders into the document on
  first use. Nothing unmounts either when the surface that spoke unmounts. And a
  standing notice is not an idle DOM node: `@rc-component/notification` counts its
  `NOTICE_SECONDS` down with a **`requestAnimationFrame` loop**
  (`useNoticeTimer`), and `@rc-component/util`'s `raf` captured
  `window.requestAnimationFrame` at module load. So the listing page's heart toast
  kept stepping frames after the test that pressed it, after `cleanup()`, and past
  the end of the file — and the frame that landed once vitest had torn the jsdom
  environment down called into a `window` that no longer existed.

  **The fix, in the source.** `useNotice` now keeps the handle antd returns for
  each notice it raises and **retires them on unmount** (each handle also retires
  itself the moment its notice closes on its own, so the set holds only what is
  still on screen). Both arms, contextual and static.

  **Behaviour change, and it is the intent.** A person who presses the heart and
  immediately navigates away no longer gets "Saved" floating over the next page,
  about a listing they have left. The toast has always been the AMPLIFIER of a
  gesture on a surface and never the record of it — the heart's own fill and the
  share menu's own sentence are the record — so an amplifier with nothing left to
  amplify is closed rather than left running. A host that wants a confirmation to
  survive the surface should raise it from a component that survives too.

  **The gate.** `test/vitest.setup.ts` now asserts, after `cleanup()` and per test,
  that the test left behind **no pending animation frame** and **no unhandled
  rejection**, both read-and-reset so a leaking test reddens itself and not the
  twenty after it. Verified to fail on the unfixed source, on exactly the two
  files CI named, and to pass on the fixed one. `favoriteFeedback.test.tsx` also
  now awaits the write its detail-page gesture starts, instead of ending with a
  POST in flight.

## 0.28.0

### Minor Changes

- ab0e7a7: listings: the reader's two actions are 44px again, the share menu is reachable on a desktop, a save claims only what it can claim, and the page takes its geometry from the host (D450, D455, D456, D457, §25)

  **D450 — the hit-target rule now WINS.** Measured on the stand: the listing
  page's heart and share glyph were **32 × 44**, and a card's heart **32 × 36**.
  The block axis survived and the inline one did not, because antd's circle shape
  ships `:where(…).ant-btn.ant-btn-circle.ant-btn{min-width:var(--ant-control-height)}`
  — three classes — against this sheet's single `.stapel-listing-action`. A media
  query adds no specificity and `:where()` adds none, so antd's 32 won at every
  width and there was no viewport where the pair's floor applied.

  `actionRowCss()` now writes the floor at a selector that outranks it: the class
  repeated `LISTING_ACTION_SPECIFICITY` (4) times, and both spellings of each axis
  (`min-inline-size` beside `min-width`) because the declaration being beaten is
  the physical one. No `!important` — a host that wants a different target still
  only needs a selector. `LISTING_ACTION_HIT` (44) and `LISTING_CARD_ACTION_HIT`
  (36) are unchanged; what changed is that they take effect.

  **Share prefers the MENU on a fine pointer (§25).** `navigator.share` is true on
  desktop Chrome on macOS, so the capability probe sent every desktop share to the
  OS sheet and this pair's copy-link menu — three networks and a clipboard row,
  built for exactly that platform — was unreachable there. The arm now takes a
  second reading, the primary POINTER, and a surface can overrule it:
  `<ShareAction prefer>` / `useShare({ prefer })` / `<ListingActions sharePrefer>` /
  `<ListingDetailPane sharePrefer>` take `"auto"` (default: the sheet only where
  `(pointer: coarse)` matches AND the API exists), `"menu"` (this pair's menu on
  every device) or `"native"` (the capability alone — the previous behaviour, kept
  reachable by name). A missing `navigator.share` is the menu in all three.
  `preferNativeShare()`, `hasCoarsePointer()` and `SHARE_COARSE_MEDIA` are exported
  so the decision is readable rather than implied. **Behaviour change**: a desktop
  that was getting the platform sheet now gets the menu; `prefer="native"` restores it.

  **`features_draft` is omitted, not emptied, when there is no schema.**
  `draftPatchFromValues(values, features)` walked the CATEGORY SCHEMA to build the
  map, and `save-draft` REPLACES that map rather than merging into it — so a save
  that left before the schema arrived spelled `features_draft: {}` and deleted every
  characteristic the row was holding while the form on screen still showed them.
  Measured by a live container over two cold loads of one draft: the reopen's own
  settled-photo save fires in the first commit, before the row's category has been
  adopted, and the row ALTERNATED between the draft's answers and none of them.
  `{}` is a claim — "this listing has no characteristics" — and a caller with no
  schema is in no position to make it, so the key is now omitted entirely (and
  `features` accepts `undefined`). The general form of the same rule is the new
  third argument: `draftPatchFromValues(values, features, { fields })` writes ONLY
  the fields it names, so a partial save cannot replace what it is not claiming.
  The value rules still apply inside the selection — naming `features_draft`
  without a schema still writes nothing.

  **D455 — "Model:: 90".** One card in twenty-four on a live feed carried a doubled
  colon: the catalogue spells that leaf's name with the colon IN it and presents it
  `name_value`, while the neighbouring listing's row for the same slug spells it
  without and presents it `value`. Punctuation between a caption and its answer is
  the SURFACE's decision (a space in a chip, a colon in a line), so a name arriving
  with its own separator is normalised — `captionName()`, exported — before either
  style joins it. Both spellings of one catalogue name now draw one caption, a
  `name`-presented boolean loses its dangling colon too, and the two-axis
  disambiguation compares names as they will be DRAWN.

  **D456 — the sticky buy column pins under the host's chrome.**
  `<ListingDetailPane buyTop>` (`layout="split"`) sets the column's sticky `top`,
  a number as pixels or a string as written. The column carried an inline
  `top: 16px`, which nothing short of `!important` could beat, so on a page with a
  64px sticky header the top of the column — the price's own first twenty pixels —
  sat under it at every scroll depth. Default unchanged. Same seam and same
  spelling as `<SearchPage railTop>`.

  **D457 — the measure is the host's when the host has a frame.**
  `<ListingDetailPane measure>` sets the pane's own `max-width` (a length, or
  `"none"` to remove the cap), like `<CategoryPage measure>`. Default is the
  constant for the arm on screen, so no existing mount changes shape. Measured at
  1440: the page's content ended at x=1224 with 216px of empty gutter beside it,
  because a container that already holds the site's measure had a second, lower cap
  inside it — and, the cap being inline, could only answer with
  `min-inline-size: 100%` from outside.

## 0.27.0

### Minor Changes

- 630b418: **The reader's cluster can be in two places, and is one thing.**
  `<ListingDetailPane actionsPlacement>` now takes a LIST (`["header", "bar"]`)
  and a new `renderActionsBar` render prop is handed the cluster's MOUNT POINT,
  not a copy of it: `<ListingActions>` is rendered once through a portal whose
  container is moved between the two slots as a DOM node, so the component mounts
  once, holds one `useFavoriteToggle`, and is literally the same element in both
  placements. A container that wanted the two verbs beside the title AND in a
  condensed top bar had to mount a second `<ListingActions>` of its own — two
  hearts agreeing only after a refetch, and its own test ids so the pane's
  `listings-detail-reader-actions` stayed single for anything counting it. That
  second mount can go. Returning `null` from `renderActionsBar` hands the cluster
  back home mid-write; asking for `"bar"` without the render prop changes
  nothing at all, as does every existing single-placement mount.

  **And `onTitleVisible` says when to ask for it.** An `IntersectionObserver` on
  the pane's own title — never a scroll listener — reporting each crossing. The
  same container watched that heading through the pane's published `data-testid`
  and a `MutationObserver` (the title lands with the listing, not with the first
  frame) for a boolean the pane already knew. Nothing is reported in an
  environment with no `IntersectionObserver`: "this page cannot tell" is an
  answer, and a fabricated `true` would wedge a host's bar open on the one arm
  with no scrolling to close it.

  **The gallery's shape is the host's, and saying so costs no `!important`.**
  `<ListingDetailPane galleryLayout>` takes `"grid"` (default, the
  element-width grid this pane has always drawn) or `"strip"` — a snap-scrolling
  horizontal strip, one photograph visible with the next peeking. On a 390px
  phone the grid resolves to ONE column, so a listing with three pictures pushes
  its own title and price nearly three screens down. The pane also stops writing
  `display` and the track INLINE: they are on `LISTINGS_GALLERY_CLASS` plus a
  `data-gallery-layout` attribute now (`detailGalleryCss()`, exported), so a host
  that wants a third shape at its own breakpoints needs a selector rather than
  `!important` over a pair's own geometry. A live storefront was carrying exactly
  that `!important`. What stays inline is what nobody overrides: the page's
  responsive gutter (D418) and the `position: relative` the
  `actionsPlacement="gallery"` overlay is pinned to.

  **The takedown tab draws the SERVER's number (D407, second half).** Pinned to
  stapel-listings **v0.22.4**, which adds `MyCountersResponse.blocked` beside
  `active` / `archived` / `drafts`. The fourth tab was counted from its own
  unpaged `?status=blocked` page — right up to a page and blind past one, and
  only after that page had landed. It is the counter now: the tab appears with
  `my/counters`, the badge is the whole set, and the page stays what it always
  was underneath, the tab's rows. A deployment on a server older than 0.22.4
  sends no `blocked` and degrades to the rows' length — never to a `0`, which is
  the defect wearing the new field.

## 0.26.0

### Minor Changes

- f5a7906: A card's spec line stops printing a caption where a value is expected, and stops
  captioning two axes identically (D421).

  Measured on a live feed (translated): **"HONOR · Model 90 · 256 GB"** — three
  facts, and the middle one reads as a value that begins with the word "Model";
  and **"5 fl. · 9 fl. · 54 m²"** — the floor a flat is on and the number of
  floors in the building, one number and its unit each, twice, with nothing
  saying which is which.

  Neither is a defect in the server's `presentation`: it was right about each
  element ALONE. What it cannot see is where the text is PUT. A badge strip gives
  every element a chip border; a spec line joins them with `" · "`, so a space
  inside one item is not punctuation and a shared unit is not a distinction.

  - **`CardBadgeStyle`.** `cardBadgeText(row, locale, style)` and
    `cardBadgeTexts(rows, locale, style)` take `"badge"` (the default — every
    existing call keeps its bytes) or `"line"`. The `name_value` pair is joined
    with a space in a chip, exactly as the 0.22 contract wrote it, and with a
    **colon** in a line: `"Model: 90"`, which is the punctuation that says what
    follows is the answer to this.
  - **The collision pass.** Ambiguity is a property of the SET, so it is resolved
    once in `cardBadgeTexts`: elements printed without a caption that share a unit
    — or that print identical text — get their catalogue names back, in the
    `name_value` shape the contract already defines (`"Floor: 5 fl. · Floors:
9 fl."`, and in a chip strip `"Floor 5 fl."`). It refuses to act where it
    would not help: a group whose names are missing, or that would wear one word
    twice, is left as the server wrote it rather than captioned with noise.

  `<CardBadges variant="line">` — the spec line under every card's title — passes
  `"line"`; the badge strip is byte-identical.

- f5a7906: The listing gallery's gutter is the page's own, per breakpoint (D418).

  Measured on the live listing page: `getComputedStyle(gallery).gap` answered
  **`12px` at 1280 and `12px` at 390**, and the gaps between neighbouring photos
  were 12 on both — while the page around it declares 4px on a phone and 24px on
  a desktop. Neither declared number was ever on screen: the grid painted a flat
  `spacing[3]`, so its tiles sat closer together than the page edge on a desktop
  and three times further apart than it on a phone.

  `--stapel-page-gutter` is a responsive token role (`@stapel/tokens`: 4 / 8 / 24
  by breakpoint, declared once with its own media arms), and the gap reads it as
  a VAR rather than as a number picked in JS — a computed value is applied at
  render, so a window resized between renders keeps the gutter it was drawn with,
  where a var reflows. Written through `cssVar` so a renamed role fails to
  compile instead of resolving to nothing, with the old flat step as the fallback
  for a host that loads no token stylesheet. Exported as `DETAIL_GALLERY_GUTTER`
  for a container laying out against the same edge.

- f5a7906: A listing a moderator pulled has a tab, and a number (D407).

  The desktop walk opened a cabinet holding one taken-down listing and read
  three statements about it at once: the row itself, saying "taken down by a
  moderator"; the counters over it, reading **"Active 0 · Drafts 0 ·
  Archived 0"**; and the active tab's own empty state, saying nothing of the
  seller's was live. The row was on the page, in no tab and in no number — and a
  person reads the numbers. `blocked` is grouped by `my/counters` in none of the
  three, so the pane fetched it separately and rendered it in a block above the
  tab strip, which is exactly the half that was wrong: a row outside the tabs is
  a row the counters do not describe.

  **`removed` is the fourth tab.** `MY_LISTINGS_TABS` is the server's three plus
  it; `MY_LISTINGS_COUNTED_TABS` and `countedTabOf()` are the three on their own,
  for anything that has to line up with `MyCountersResponse`. Its rows are the
  takedown read that already existed (`?status=blocked`, unpaged, running
  whichever tab is open), so its **count is right while the seller is looking at
  a different tab** — the state the defect was measured in. It is drawn only
  where there is something in it, or where `?tab=removed` asks for it, and the
  line above the tab strip stays as a LINE (`listings-mine-takedowns`, no rows),
  so a takedown still cannot be missed without being printed twice on one screen.

  Not folded into `archived`, which is the other shape this could take: that tab
  reads the server's `archived` integer, which does not count takedowns, so the
  badge would go on reading `0` for everyone not looking at it — and "I put this
  away" and "a moderator took this down" are not one sentence.

  **The gap this leaves, stated rather than papered over:** `my/counters` carries
  three integers and no fourth, so the removed tab's number is the length of one
  unpaged `?status=blocked` page. A seller with more takedowns than that page
  holds would see the page and not the total, and there is no counter on the wire
  to check it against.

  `MyListingsTab` gains `"removed"`; `MyListingsSource` is deliberately **not**
  widened — it stays typed `MyListingsCountedTab`, because the fourth tab never
  goes through a host source and a source written before this release has no
  answer for a tab it has not heard of.

- 510531b: A listing can be sent to somebody, and the heart is where a thumb already is.

  The owner's finding on the live storefront (2026-09-06): **no «Поделиться»
  anywhere in the product.** Not a badly placed share control, not one behind a
  menu — none. The only way to send somebody an offer was the address bar, which
  on a phone is the hardest thing on the screen to reach and which carries the
  SERP query the visitor arrived from, the page anchor and whatever tracking
  parameters came with them. Beside that, the reference measurement (§23): our
  listing page drew a 152px "Save to favourites" button with a word in it at
  every width, where the reference classified draws a 44×44 glyph and puts a
  share glyph next to it.

  **`<ShareAction>` and `useShare`.** Two arms, and the DEVICE picks. Where
  `navigator.share` exists — every phone, almost no desktop — a press opens the
  platform's own sheet with `{title, text, url}`: the person's apps, in their
  order, including the ones we have never heard of. Where it does not, it opens a
  menu: copy the link, Telegram, WhatsApp, VK. The menu is a `Popover` and that
  is a documented exception to `stapel/no-tooltip-in-skin` rather than a hole —
  click-only trigger (a thumb and a cursor use one gesture), a live enabled
  anchor, and four CONTROLS in the overlay rather than a sentence somebody has to
  hover to read. Every outbound link is `target="_blank"` with **both** halves of
  `rel="noopener noreferrer"`, and every field is percent-encoded: a seller's
  title contains `&` and `#` in the wild, and a raw one silently truncates the
  URL the recipient receives at the first `&`.

  **The URL is the host's, never the address bar.** `shareUrl` is used verbatim
  (a path resolved against the document base); `window.location.href` is the
  fallback for a host that supplied nothing, which is honest for a bare mount and
  wrong for an app that has a canonical route.

  **`<ListingActions>` — the reader's two verbs as one cluster.** Icon-only, 44px
  each, at the trailing edge of the title row (`actionsPlacement="gallery"` pins
  them over the photographs instead; `"buy-box"` is the escape hatch for a host
  laid out around the old position). The owner of a listing keeps the share
  button and loses the heart: you do not favourite your own listing, and sending
  somebody your own listing is the first thing a seller does. `actions` now takes
  either the node it always took OR `{ share: false }` / `{ favorite: false }` —
  a plain object was never a legal `ReactNode`, so the two arms cannot be
  confused.

  **The card heart moved onto the photograph.** `<ListingCard>` and
  `<ListingSerpCard>` join `<ListingFeedCard>`, which has drawn it there since it
  existed: trailing top corner — the one corner of the strip that is free, since
  the dots own the bottom centre and the "3 of 16" counter the bottom trailing —
  outside every anchor, and stopping a press from reaching the card behind it.
  Only the blocked visitor's REASON stayed in its row under the card, because a
  sentence has nowhere to live on top of a picture, and that row is now drawn
  only when there is something to put in it rather than as an empty strip of
  padding under every card on a page. The SERP card's action rail keeps whatever
  the container put in it and nothing else.

  **Two hit-target tiers, stated once as a class contract.** 44px for the page's
  controls at every width; 36px for a card's with a cursor and 44px with a thumb
  — the reference's own desktop measurement, and the glyph does not change size
  in either tier. `actionRow.ts` holds both, so "how big is this control" has one
  answer in this package instead of one per surface (the SERP heart was 32px, the
  feed heart 40).

  **Confirmations are said twice, and briefly.** "Link copied" stands inside the
  open menu AND goes out as a two-second toast; the heart's fill is the state and
  "Added to favourites" / "Removed from favourites" is the acknowledgement a
  glyph in the corner of a photograph cannot carry. The message seam is antd's
  own — `App.useApp().message` where the host mounted `<App>`, antd's static
  `message` otherwise — so there is no new dependency, no host wiring, and no
  confirmation that exists only in a toast a person may not have been looking at.

  Ten i18n keys in en/ru/es. Measured with dependencies held constant: `index`
  15.27 → 15.99 KB (ceiling 16 → 17; the old one was hit EXACTLY, and a budget
  passed by rounding is a budget the next sentence fails), `default` 25.34 →
  27.56 KB (ceiling 26 → 29).

### Patch Changes

- f5a7906: A card's photo strip says how many photographs there are.

  The mobile walk drove a real touch swipe across a feed card and watched the
  indicator move correctly — `data-active` hopping from the first dot to the
  second, the strip settling where the finger left it — and then recorded what
  was missing beside it: **no counter of any kind**, where the reference
  classified leads with "1 of 16".

  Dots say WHERE in a strip a reader is and stop being countable at about five.
  Only a number says how deep it goes, and on a phone — where the strip is one
  photograph wide and the next one is off-screen — that number is the only thing
  saying a swipe is worth making. `<ListingPhotoStrip>` (the strip every card
  surface in this pair draws, `<ListingSerpCard>` included) now carries one:
  `<testId>-counter`, bottom-trailing so it never argues with the dots'
  bottom-centre, moving with a swipe, a hover scrub and a native scroll alike
  because it reads the same `active` the dots do.

  `aria-live="polite"`: a finger scrolling the strip changes the picture with
  nothing else to report it. `pointer-events: none`, which is load-bearing rather
  than tidy — the box under it owns the scrub and the swipe, and a pill that
  swallowed a pointer would make one corner of every photograph dead to both. A
  one-photograph strip gets no counter, exactly as it gets no dots and no peek.

  The pill's scrim is a fixed translucent black with white text, and it is the
  one place in this package where a theme role would be wrong: it sits on an
  arbitrary PHOTOGRAPH, which is neither light nor dark.

- f5a7906: The delete dialog stops promising the archive to a listing already in it.

  Measured on the phone walk, deleting from the **Archive** tab: "It disappears
  from your dashboard and cannot be brought back. **Archiving keeps it.**" —
  offered as an alternative to somebody standing in the archive, where it is not
  an alternative at all.

  The sentence now follows the ROW rather than the wording, and the state that
  decides it is the one the seller would have to act on: whether `archived` is
  still a move this listing has. An archived row (and a taken-down one) has spent
  it and gets `listings.mine.delete_confirm_body.final` — the same warning
  without the promise; a draft, a paused or an expired listing still has it and
  still hears it. That is the row's own `available_transitions` and not a table
  about its status: `<MyListingsPane>`'s confirmation hook is now given the
  card's field, as the row's own controls have been since 0.22.0, so "a sold
  listing may be archived" and "this one may" stop being the same claim.

## 0.25.10

### Patch Changes

- 133bdc3: **`bag.setFeature` stopped dropping the third argument.** `@stapel/attributes-react` 0.16.4 emits `onChange(slug, value, source)` because `<FeatureFields>` performs two write-backs of its own — a dependent field's answer cleared when its parent moved (`"cascade"`), and a value the narrowed config left as the only possible one (`"bake"`). This composer's setter took two arguments, so a host wiring `onChange={bag.setFeature}` lost the provenance silently and stamped a cascade reset as the seller's own answer.

  `setFeature(slug, value, source?)` now carries it (`"user"` when omitted, which is what a two-argument call always meant), records it on the bag as `featureSources` — pruned with the value when a category change drops the slug — and reports it to the container through the new `onFeatureChange(slug, value, source)`.

## 0.25.9

### Patch Changes

- `<MyListingsPane gutter>` — the seller's own listings stop being indented twice.

  The same defect `<ListingDetailPane gutter>` closes, on the pane beside it: this one painted a flat `spacing[4]` INSIDE a shell whose content box had already placed the page edge with `--stapel-page-gutter` (a responsive role — 4px on a phone, 24px on a desktop), so the dashboard sat two gutters in from a page that had already decided where its edge was. `"own"` (default) is unchanged; `"shell"` adds none. Only the host knows whether it has a frame, which is why this is a prop and not a context read — and the reading measure is untouched either way, because the edge is not the width.

## 0.25.8

### Patch Changes

- The desktop grid card mounts the shared `<FavoriteHeart>`, so a guest's press opens the door.

  `<ListingCard>` drew its own heart — a `<Button aria-disabled>` with `onClick={favorite.toggle}` behind it — and that copy stopped tracking `<FavoriteHeart>` the day the sign-in door landed (D431). Measured consequence: on the desktop GRID a visitor's press reached a no-op toggle, the control announced itself unavailable, and nothing happened, while the same press on a SERP row or a feed card opened sign-in with `?next=` intact. One control, one refusal shape, one door — the card now mounts the shared component and the duplicate is gone (the `default` bundle is 70 B SMALLER for it: 24.64 → 24.57 KB).

  Nothing a host addresses moves: `FavoriteHeart` gained `gateTestId`/`signInTestId` so this card keeps publishing `listings-card-actions` and `listings-card-sign-in`, and the heart, its reason line and its error keep their own ids. What changes is the behaviour the ids were hiding — with a `signIn` door in hand the heart is a live control that navigates rather than an `aria-disabled` one that does nothing, exactly as on every other surface since 0.25.6.

## 0.25.7

### Patch Changes

- A card's photographs can be swiped on a phone again — the strip's own scroll position is now the truth.

  Measured on the stand with a real touch sequence (probe p23): the gesture and the CSS were fine, the strip received the swipe and scrolled to 335.5px — and 284ms later the same code scrolled it back to 0. Wheel and scripted scrolls ended at 307; every touch drag and fling ended at 0, so on a phone no card's second photograph could be reached at all.

  The cause was two disagreeing answers to "which photograph is on screen". A native scroll moves the strip without telling `useCardGallery`, so its `active` stayed 0 while the browser was showing 1 — and the hook's effect, on the next render, imposed the stale answer by scrolling back. Two changes, both about who owns the position:

  - the effect now drives the strip ONLY for a move the hook asked for (a `requested` ref, honoured once and cleared); an `active` that arrives from the strip is reported, never re-imposed;
  - `<SkinCarousel onSlideChange>` — which the card already mounts for its dots, so it costs no second listener — feeds the scroll-derived index back in, making the browser's position the source of truth for touch;
  - and the rewind-to-first on `pointerleave` is a HOVER rule again: a cursor crossing a grid must leave forty tiles as it found them, but `pointerleave` fires for a touch pointer the moment it lifts, which is what rewound every swipe a fraction of a second after it landed.

  The regression test drives a native scroll to the third slide and the re-render that follows a finger lifting, and asserts nothing scrolls back; it fails against the previous code.

  Measured with dependencies held constant: the `default` bundle 24.59 → 24.64 KB, inside its 25 KB ceiling.

## 0.25.6

### Patch Changes

- 33b10b3: The card's favourite heart is never inert for a visitor. Where the surface
  hands in a `signIn` door, a press GOES THROUGH IT — `?next=` and all — and the
  heart is no longer announced as unavailable, because a control that acts on
  press must not call itself disabled. Measured on the phone feed: the heart was
  `aria-disabled`, a tap produced nothing whatever, and the only explanation
  lived in a hover disclosure a finger never triggers. The reason stays where it
  was, wired by `aria-describedby` and disclosed on hover as a hint. With no door
  in hand nothing changes: blocked, alive, saying why.

## 0.25.5

### Patch Changes

- 000724c: listings-react: the dashboard's Delete is drawn only where there is a route behind it

  A published listing cannot be deleted — the server has no such route — and the
  seller's dashboard drew the control for it anyway, switched off. Pooled into
  the pane's `<PaneGate>`, "switched off" is a live-looking button carrying
  `aria-disabled="true"` whose reason sits somewhere else on the screen: the
  desktop walk pressed it twenty-six times for zero dialogs and zero effect.

  Delete is now drawn on the rows that can be deleted (drafts, archived, sold,
  paused, expired) and not at all on a listing that is on sale, whose own next
  move — Archive — is in `actions.moves` because the server put it there. After
  archiving, Delete appears and works.

  `useListingActions` gains `removable`, the same question `moves` answers for
  the lifecycle edges asked for the one action that is not one of them.
  `remove` still states its reason, so a skin that chooses to draw the control
  anyway says why it is off rather than showing a bare disabled box.

## 0.25.4

### Patch Changes

- 119f326: `<ListingDetailPane headingLevel>` — the listing title can be the page's `h1`

  The pane drew the title at `h3` unconditionally, which is right inside a page
  that already carries its own `h1` and wrong on the route where the pane IS the
  page: measured on a live storefront, that document had no `h1` at all and was
  working around it with an offscreen heading stacked above the pane. Only the
  host knows which of the two it built, so `headingLevel` (`1 | 2 | 3`, default
  `3`) lets it say. Byte-compatible for every existing mount.

## 0.25.3

### Patch Changes

- e41fceb: `<ListingDetailPane>`: the page edge, and where the seller sits on a phone.

  Two host-measured defects of the one-column arm, both about position:

  - `gutter?: "own" | "shell"` — the pane painted a flat `spacing[4]` gutter
    INSIDE a frame that had already placed the page edge with
    `--stapel-page-gutter`, so a desktop read at 40px from the frame and a 360px
    phone lost a ninth of its width to two stacked gutters. `"shell"` says the
    frame owns the edge and the pane adds none; `"own"` is the default and is
    byte-compatible.
  - `asidePlacement?: "end" | "after-actions"` — `"column"` IS the phone
    rendering of this page, and there the host's seller block sat below the
    description, the spec table and the meta table: two screens of scrolling
    between "message the seller" and who the seller is. `"after-actions"` puts
    it directly under the actions, which is the order the split layout has read
    since it shipped. `"end"` is the default and is byte-compatible.

## 0.25.2

### Patch Changes

- 94cfe85: A result card can say who is selling it LAST.

  `<ListingSerpCard sellerSlotPosition="below">` puts the seller line under the
  place instead of over it. The bottom of a result card reads as one descending
  line of provenance — what it is, then where it is, then who is selling it — and
  this card had the seller between the specs and the place, where it reads as
  part of the description rather than as the answer to "who am I buying from".
  The reference classified, and the host measured against it, put it last.

  A prop and not a change of mind, because the order is a surface's decision: a
  seller's OWN page, where every card carries the same seller, wants that line
  out of the way at the bottom, and a cross-seller feed leads with it. `"above"`
  stays the default, so nothing already on screen moves.

  Both arms render from one array rather than two branches, so they cannot drift
  into two different pairs of nodes, and a card with no `location_label` still
  draws the seller — the order spans two lines, one of which may not exist.

- 64f7d57: The seller dashboard's tab is in the address, and a badge cannot contradict
  the rows under it.

  - **`?tab=`.** `/account/listings?tab=drafts` opened Active, a reload threw
    the tab away, and there was no address that meant "my drafts" — the tab was
    component state, which is the same as nowhere. It now reads and writes
    `?tab=` (new `model/tabAddress.ts`); `initialTab` (now a prop on
    `<MyListingsPane>` too) stays as the fallback for when the address names
    none, and an address outranks it because an address is the person's own
    statement about what they want to see. An unknown value falls back rather
    than opening an empty list. Every other parameter is preserved, and the
    write REPLACES: switching tab is a read of your own dashboard, and a push
    per tab makes Back walk Archive → Drafts → Active before it leaves the page.
    A host with a router passes its own `MyListingsAddress`; `NO_ADDRESS` opts
    out.
  - **D407: never `0` while a row is visible.** The tab groupings live in two
    places — `my/counters` aggregates them server-side, `MY_LISTINGS_TAB_STATUSES`
    decides which statuses a tab asks for — and any disagreement (an older
    counter, a status added upstream) lands as a badge contradicting the list: a
    moderator-rejected listing sat in Drafts under a `0`. The new
    `MyListingsBag.tabCounts` raises the OPEN tab's number to the rows actually
    on screen. A floor, not a replacement — the rows are one keyset page and the
    counter is the whole set, so the larger number still wins — and it says
    nothing about the tabs a person is not looking at.

## 0.25.1

### Patch Changes

- 3168ad9: The favourites empty-state hint (`listings.favorites.empty_hint`) said "tap
  the heart" in every locale, but the control it describes is a text button
  labelled by `listings.card.favorite_add`. Rewrote the hint in all three
  bundles (en, ru, es) to quote that label's own wording instead of naming an
  imaginary heart-tap gesture.

## 0.25.0

### Minor Changes

- 1254b0a: **A draft may exist without a category, and the composer now makes one that way.** The SAVE gate no longer requires a category (`firstBlock(mandate, busyGate)`); `ensureListingId` creates the row whether or not one has been chosen, and `createDraftBody()` sends `{}` when it has not — both valid since stapel-listings 0.21.4 made `category_id` nullable on the draft half. The composer could not create the row before the category step, so the analysis job addressed by the draft id had no id to start from and never started. `draftPatchFromValues` omits `category_id` while unchosen rather than sending `""`, and the category picked later is written by the next `save-draft` like any other field. Publishing is unchanged: the category is still on the publish gate, which refuses with "choose a category" ahead of the server's own `publish_validation_failed`. Both seeds read `category_id: null` without crashing — the pin moves to 0.21.4 and the regenerated `ListingDetail`/`ListingDraft` declare it nullable, so the pair reads the contract instead of relaxing it by hand — and `bag.stage === "choosing_category"` no longer implies "no row yet"; `bag.listingId` is the answer to that.

  **Digits are grouped only where they measure something.** A spec row printed a model year as `2 024`. `formatSpecValue` now groups when the feature carries a unit (`prefix`/`postfix`/`postfix1000`) or when the magnitude is at least 10 000 — a threshold no year, floor or room count reaches, so years are sorted from quantities without a "does this slug look like a year" heuristic that a non-English slug would defeat. `2024` stays `2024`, `4` doors stays `4`, `20 000 km` and `42 m²` are unchanged. Grouping is switched off through `Intl.NumberFormat`'s `useGrouping` rather than around it, so a unitless float keeps the reader's decimal mark.

## 0.24.0

### Minor Changes

- 47be22a: listings: characteristics read as sentences with units, badges say what they mean, and a card's photos answer a hover

  Three findings from the live listing page and its cards, all measured, none
  of them a preference.

  **The characteristics list stops being a table.** `<Descriptions column={1}>`
  is a real two-column table, and on a phone — and in the split layout's
  half-width left column — the value cell is narrow enough that a long answer
  wrapped inside it and stacked under itself, beside acres of empty label
  gutter. A spec row is a short question and its answer, not tabular data
  scanned down one axis. `<ListingSpecList>` draws it as a paragraph: a muted
  inline `<span>` label, then the value in the same text flow, wrapping at the
  full measure. `<ListingSpecColumns>` keeps the split layout's two columns —
  of whole ROWS, cut by row count so the category's declaration order still
  reads top-to-bottom, left column first. The label is never a column.

  **A number carries its unit and groups its digits.** The live page read
  "Power 173", "Mileage 20000", "Engine volume 2.0": no unit, no grouping, and
  an invariant decimal point in a Russian storefront. `formatSpecValue`
  (`model/featureText.ts`) typesets `int` and `float` — same value, same
  precision rule, same `postfix1000` switch at a thousand — with the digits
  through `Intl.NumberFormat` and the unit appended. Every other type still
  goes through `@stapel/attributes-react`'s `formatFeatureValue` untouched.

  There is **no generic `unit` key** on a feature definition anywhere in this
  fleet: not on `FeatureDef` (`stapel-attributes/base.py:154-208`), not on
  `IntConfig`/`FloatConfig` (`attributes-react/src/generated/featureDef.ts:163`),
  not on the stored DAO. The unit of a number IS its `postfix`, free text on
  the type's config. `dto_to_dao` copies it at WRITE time
  (`stapel-attributes/types/int/type.py:198`), so a listing published before
  its category gained a unit keeps printing without one for the rest of its
  life — which is exactly the live case. `featureFromDao` now adopts the unit
  keys (`prefix`, `postfix`, `postfix1000`, `unitType`, `unit_m`, `unit_i`)
  from the CATEGORY definition the page already holds, wherever the stored row
  is silent about them; the stored row still wins wherever it said anything,
  the same precedence the option table has always used. `precision` is
  deliberately not adopted: a stored value has already been rounded to the
  precision it was written with. Where nothing declares a unit, the bare number
  stands — none is invented.

  **Card badges say what they mean.** A live card read "Brick · 3 · 9": three
  true facts about a flat and two of them unreadable, because a stored
  `features_badges` element carried the value and nothing that says what the
  value is. stapel-listings 0.21.3's card badge contract adds `label`, `unit`,
  `name` and `presentation` to each element, and `presentation` is the server's
  decision — `value`, `value_unit`, `name_value` ("Floor 3", a space and never
  a colon: a card is a caption, not a form) or `name` for a true boolean, whose
  name IS the badge and whose false twin prints nothing. `cardBadgeText` is the
  one place the four are read, and all three card surfaces call it. Carried as
  a local type extension of `ListingFeatureDao` rather than a regenerated
  schema, for the reason that mirror exists at all — the generated `FeatureDao`
  union is unusable and `features_badges` is a `JSONField`.

  A projection where no element declares a `presentation` is a projection from
  a server older than 0.21.3, and it renders exactly as it rendered before,
  through `<FeatureBadges>` off the stored DAO's own config.

  **A card's photos answer a hover and a swipe.** A card with six photographs
  showed one, and the other five needed a navigation. The media box is now
  divided into as many equal segments as there are photographs, the segment
  under the cursor is the photograph on screen, and the pointer leaving puts
  the first one back — a hover is a look, not an edit. It is gated on
  `(hover: hover) and (pointer: fine)` AND on a `mouse` pointer type, because a
  touch laptop answers the media query and still delivers finger events. On a
  finger, a horizontal drag past 32px and further across than down advances or
  rewinds one photograph; the strip declares `touch-action: pan-y`, so the
  page's vertical scroll stays the browser's at the platform level where no
  handler can argue with it, and a diagonal thumb scrolling a feed changes no
  photograph.

  Neither gesture replaces the strip. Both work by SCROLLING the same
  `<SkinCarousel>` the card already draws, so it stays a focusable scroll
  container the arrow keys move, the slides stay in the document in reading
  order, the dots keep reporting the position — and the card stays ONE link
  target with ONE accessible name, the heart outside it, exactly as the earlier
  ruling left it.

  Size budgets raised with the rationale in the entry names: index 14 → 15 KB
  (measured 14.39) for the two model modules, `/default` 22 → 25 KB (measured
  23.94) for the spec list, the badge renderer and the gallery.

## 0.23.0

### Minor Changes

- 8d50f1c: listings: href builders receive the whole row, and a reopened listing reads its own draft twin

  **`listingHref` and `hrefFor` now receive the row as a second argument.** A
  storefront that addresses listings as `/l/<id>-<title-slug>` had only an id to
  build from — no slug, and the page had to repair the URL with a
  `history.replace` after the fact. `MyListingsPane`'s `listingHref` and
  `FavoritesPane`'s `hrefFor` are now called as `(id, row) => href`, `row` being
  the same card the cabinet row or the favourite grid renders from, `title`
  guaranteed present. `(id) => href` still works unchanged — the id stays the
  first argument.

  **Reopening a listing reads its own draft twin.** `GET /{pk}/draft/`
  (stapel-listings 0.21.1, owner-only) answers the exact `save-draft` response
  shape, closing a gap this pair's own composer named as impossible: no read
  returned the `*_draft` fields, so a draft abandoned mid-edit came back empty
  and a live listing's edit seeded from the published half instead of whatever
  was last typed. `useListingComposer` now tries the draft read first and falls
  back to the published-half seed only when it 404s — nothing was ever saved,
  or the backend predates the route.

## 0.22.1

### Patch Changes

- a609bee: Fixed the seller cabinet stamping "a moderator is looking at this by hand"
  on rows whose lifecycle had already moved past the verdict (D225). A
  `needs_review` moderation verdict now gets the same three-way read as a
  `pending` one: the live-edit sentence while the listing is published, the
  first-review sentence while it is still awaiting its first publish, and the
  "a review was requested but the listing is no longer for sale" sentence for
  a sold/paused/archived/draft row carrying a stale verdict — instead of the
  manual-review sentence printing unconditionally on all four.

## 0.22.0

### Minor Changes

- 9587386: The seller's board is a door in both directions, and every button on it does something

  `MyListingCard.available_transitions` (stapel-listings 0.20.0) is the third
  axis — `status` says where a listing IS, `moderation_status` says what is
  being waited on, and neither answers _what can I do about it_. The dashboard
  was re-deriving that from a local copy of the state table, and got it wrong in
  both directions at once on a live board:

  - **Two of the four buttons on an archived row did nothing.** `canTransition`
    answers `true` for a same-status move — correctly, since the server returns
    early on one — so a SOLD row offered "Mark sold" and an ARCHIVED row offered
    "Archive", both enabled, both clickable, both inert.
  - **There was no way back.** `archive` and `complete` were the whole owner API
    and both are exits, so a seller who marked something sold by a misclick had
    `DELETE` and nothing else. The edges that undo it — SOLD or PAUSED to
    PUBLISHED, ARCHIVED to DRAFT, EXPIRED renewed — were in the machine the
    whole time with no route.

  Now: `POST listings/{id}/transition/` on `ListingsApi`, `useTransitionListing`,
  `OWNER_TRANSITIONS`/`ownerMoves` as the fallback mirror for a surface that
  holds a bare status, and `ListingActionsBag.moves` — the moves the server
  declared, in a stable drawing order, and nothing else. A control that would be
  a no-op is not rendered rather than rendered switched off, because "you cannot
  do the thing you already did" is not a refusal worth a sentence.

  Also here, all measured on the same live board:

  - **`listingHref` / `linkComponent` on `<MyListingsPane>`** — the cabinet held
    ZERO links to a listing, so the one move a seller makes after publishing
    ("did that come out right?") needed a hand-typed URL. A row nobody has ever
    published gets no link: the predicate is the server's own (DRAFT plus
    NOT_SUBMITTED), because a never-published row's public page is a blank one.
  - **A fresh draft is no longer announced as REJECTED.** `moderationNotice`'s
    last branch was an unlabelled fallthrough onto "rejected", so 0.20.0's new
    default `not_submitted` made every newly created draft read "A moderator
    turned this listing down" to somebody who had submitted nothing. Unknown
    verdicts now degrade to silence; `not_submitted` says nothing, because the
    lifecycle already says "Draft".
  - **The refusal stops quoting the wire.** "A listing in status 'draft' cannot
    be moved that way" was printed beside a status tag that said "Draft" in the
    reader's own words two lines above.
  - **The row fits a phone.** Every action is `layout="inline"` except Delete,
    which carries a standing sentence, and the whole list sits in one
    `<PaneGate>` so a refusal is printed once instead of once per row: a
    published row measured 495px of an 844px screen and now measures 376.
  - **The card's photo is cut to the card's own corner** (`--listing-card-radius`
    on the media well, square slides inside it), the place line is ONE line that
    truncates — a two-part district name wrapped and left a row of tiles 24px
    ragged — and the card answers a PRESS, not only a hover, on all three
    surfaces: the phone this is used on reports `(hover: hover)` false, so
    `:active` was the only feedback a finger could ever get. The hover rule is
    now inside `@media (hover: hover)`, where it cannot latch after a tap.

  Contract pin moves to stapel-listings v0.21.0 (`available_transitions`, the
  transition route, `ModerationStatus.NOT_SUBMITTED`, and the public card's
  coarsened coordinates — `geo_precision_km` is optional on the card prop for
  the same reason the engagement fields are: the search document does not carry
  it).

## 0.21.0

### Minor Changes

- 8279cb6: **The picture opens the listing, and the card looks like something you can open.**

  Measured on a live 1440px grid: `<ListingCard>`'s anchor covered only the 267×104 text block. The 267×200 photograph — the largest and most obvious target on the card — sat outside it, with `cursor: auto`, and clicking it left the visitor exactly where they were. The card had no hover state of any kind: `box-shadow: none`, `transform: none`, the border unchanged.

  - `<ListingPhotoStrip href linkComponent>` links each SLIDE. The strip itself stays a sibling of the reading anchor — a swipeable scroller is a control and a link may not contain one — but the picture inside it is now part of the card's target. The slide links are `aria-hidden` + `tabIndex={-1}`, so the card is still one tab stop with one accessible name: a second way to reach a destination, not a second destination.
  - `<ListingCard>` passes its own `href` through and carries `CARD_HOVER_CLASS`, which raises the theme's own `boxShadowSecondary` and the focus colour on the border. antd's `hoverable` was not used: it hard-codes one shadow, cannot state a border, and cannot stand still for somebody who asked their system for less motion — this rule does, under `prefers-reduced-motion`.
  - A surface that passes no `href` to the strip renders exactly as before. `<ListingSerpCard>` passes none: a horizontal swipe is a real gesture on a phone, and it is the gesture that rule was written for.

## 0.20.0

### Minor Changes

- 9c8ee74: listings: the gated heart's reason survives the gesture that opened it, and the view count leaves the specs table

  **The anonymous heart, seventh pass, and the first one with a timeline.** Six walker passes read "tap the heart, nothing happens". The disclosure was there and correct — a popover carrying "Sign in to do this" and the door — and it was, in fact, opening on the tap. The instrumented run on the deployed build says so to the millisecond: `click` at +0 ms, `ant-popover-hidden` dropped at +7 ms, the finger lifts and the emulated hover ends at +10 ms, antd's `mouseLeaveDelay` expires at +110 ms, the leave motion finishes and the overlay is hidden again at +260 ms. A quarter-second flash on a phone is not a disclosure.

  The previous fix made activation MONOTONIC for the duration of the click's own dispatch — a flag set in the capture phase and dropped one microtask later. That is the right rule against the click's own toggle, which is the failure a synthetic click can reproduce, and it is blind to this one: the closer is not part of the gesture, it is a timer a fifth of a second behind it.

  So an activated disclosure now PINS. Once a click, a tap, Enter or Space has opened it, hover-out, blur and the trigger's own toggle may no longer close it; only a dismissal does, and because refusing antd's close takes those away, the component listens for them itself — a pointer down outside both the control and the overlay, or `Escape`. A pointer down INSIDE the overlay does not dismiss, or the sign-in link would be gone between the press and the click that follows it. A hover that was never clicked keeps its old, unpinned behaviour, so a cursor crossing a grid of twenty-four cards does not leave a trail of open popovers behind it.

  Five tests, and the first of them fails on the previous implementation with the deployed symptom.

  **The view count is a fact about the page, not a property of the goods.** It rendered as a `Descriptions.Item` in the same table as the location and the stock — on the measured phone page that put "Views 6" between the colour attribute and "Where it is", roughly 1600px down, read as a characteristic of the phone (walker D106). It now reads on a meta line under the title and above the price, where a reader looks for how much company they have. `data-testid="listings-detail-views"` still holds the bare number; the line around it is `listings-detail-meta`.

  Two consequences worth stating. The specs table renders nothing at all when the listing carries neither stock nor a location — the view count used to hide that empty table by almost always being present. And there is still no favourite COUNT anywhere, because the wire has none: `is_favorited` is a per-reader boolean and the schema carries no aggregate, which the existing contract test pins under all five spellings.

## 0.19.0

### Minor Changes

- a9dbe3e: listings: the heart reports its own outcome, a gated heart discloses on the gesture, and an already-seen card is dimmed — with the engagement overlay that makes any of it visible on a search-served grid

  Three defects measured on a live deployment, plus the engagement axis and the batch read that carries it.

  **The heart gave no feedback.** A signed-in person tapped it and nothing moved: the write went out and the invalidation landed, but the row a card draws from is a prop owned by a list query further up, so the icon kept showing the state from before the tap until that query refetched. `useFavoriteToggle` and `useListingDetail` now predict the next state on the gesture, replace the prediction with the server's own `favorited` when the write lands, and roll it back when the write fails — with the failure stated through the pair's existing `ErrorAlert` rather than left silent. The prediction is tagged with the listing id, because a virtualised grid reuses a hook instance across rows. Saved now draws as a filled accent heart and unsaved as an outline, on the cards and on the listing page.

  `is_favorited: null` — "nobody asked on this person's behalf", which is what every anonymous read sends — renders as the not-favorited outline and never as a third look, while staying distinguishable underneath: `FavoriteToggleBag.known` and `ListingDetailBag.favoriteKnown` are what a caller asks before treating the row as authoritative. `ListingDetailBag.isFavorited` is now `boolean` rather than `boolean | undefined`.

  The wire carries `is_favorited` and no favourite COUNT, so none is drawn. A test asserts that against the generated schema, so the day one lands, rendering it is a decision rather than an invention.

  **An anonymous person's heart was a dead button.** Two causes wearing one symptom. The favourite control is no longer html-`disabled` in any volume on any surface: it carries `aria-disabled` with a live handler and refuses on activation, because an inert button takes no focus, receives no pointer events, and can explain itself to nobody. And `GateReasonPopover` is now a controlled disclosure whose activation is monotonic — an uncontrolled popover triggered by hover and click treated the click as a toggle, so a pointer that rested on the heart and then pressed it closed the only explanation the control had. The existing tests never caught it because a synthetic `click` carries no hover in front of it.

  `<ListingFeedCard>` was the last surface still printing the standing "sign in" caption over its photograph; it now takes `signIn` and `blockedReason` and defaults to the interaction disclosure, since a two-column tile has no line to put a sentence on. A host that wants the standing sentence asks for it with `blockedReason="text"`.

  **A viewed state.** The engagement fields are read through `model/engagement.ts` (`isListingViewed`, `listingViewCount`) and declared as an optional `ListingEngagementFields` extension beside the generated schema, which is emitted from the pinned sibling and not ours to hand-edit. All three cards dim an already-seen listing through one rule in the stylesheet they already share — opacity, so it needs no second colour for dark mode — and the listing page prints the view count when there is one. Absent and `null` are a silent no-op: no dimming, no count, no console noise, no layout shift.

  The flag is `viewed` (stapel-listings 0.16.0/0.17.0 settled it; an earlier draft of this work read `is_viewed` as well, and that hedge is gone). `null` means an anonymous caller — nothing is remembered for a stranger, and `false` would be a claim rather than an absence — so it draws the undimmed card and never claims "not seen".

  **The engagement overlay, which is the half that makes the state visible at all.** On this module's own card list and on the listing page the flags arrive on the row. On the two surfaces a buyer actually scrolls they never do: a storefront's home feed and its SERP are drawn from the SEARCH index, whose stored document can carry neither a flag that differs per reader nor a counter that moves faster than a re-index. Without this, every card on exactly the screens the feature was asked for renders undimmed with an outline heart, and nothing anywhere reports a fault.

  So the pair now speaks `GET /listings/engagement/?ids=…` — one call per page, `{id: {view_count, viewed, is_favorited}}`, `AllowAny` so a signed-out grid is not a second code path. `useListingEngagement` is the read; `<ListingEngagementScope ids={…}>` runs it once and publishes the answer; every card inside looks itself up through `useEngagedListing` and merges the entry over its own row. The cost is per page and the reader is per card, which is why it is a scope and not a prop: an `engagement` prop on the card would make each card responsible for its own answer, and the shortest way to satisfy that is forty requests for a decoration.

  Every failure mode is a silent no-op, deliberately: no scope, an empty page, an id the answer did not carry, a read still in flight, and a read that **failed** all leave the card drawing from its row, with no retry and no error surface. A grid that renders is worth more than a flag. Ids are normalized (sorted, de-duplicated, capped at the server's own `ENGAGEMENT_BATCH_LIMIT`) before both the request and its cache key, so a re-ordered page cannot buy a second request.

  **The contract pin caught up, and the mirrors are gone.** `contract-pins.json` now pins stapel-listings at the 0.17.0 line, so the generated schema carries `viewed`, `view_count`, `ListingEngagement`, `ListingEngagementBatch` and the engagement endpoint. The hand-written mirrors this pair carried while the pin lagged have been deleted: `ListingEngagement` and `ListingEngagementBatch` are now aliases of `Schemas[…]`, and `ListingEngagementFields` picks its field NAMES off `Schemas["ListingCard"]`, so a rename upstream is a compile error here rather than a grid that quietly stops dimming. The test that asserted the schema still lacked the surface — the mirrors' expiry — has been rewritten to assert the derivation instead.

  One deliberate divergence from the generated row survives, and it is load-bearing: the engagement fields are REQUIRED on `Schemas["ListingCard"]` and OPTIONAL on this pair's `ListingCard`, `ListingDetail`, `MyListingCard` and the two pagination envelopes. A generated type is a promise about the contract, not about the bytes a deployment sends — and the pair's most important card source, the search index reached through `renderCard`, cannot supply them at all. Requiring them on the card prop would make the primary consumer unable to satisfy its own type for data no one can produce, which is the very case the overlay exists to answer.

  **Also carried in by the pin bump**, all additive and fixed here rather than left for the next wave:

  - Two new publish refusals, `error.400.listing_location_required` and `error.400.listing_zero_price_not_allowed` (a price of 0 is an empty field, not "free"), now with Russian and Spanish sentences. They arrived English-only and the i18n suite is what caught them; the registry assertion moves 66 → 68.
  - `ListingPriceProps.amount` widens to `string | null | undefined`. `price` is now spelled `string | null` in the schema (D51: a blank price stays null server-side), which is what the component's own `hasAmount` guard has been defending against from the start — the type now says what the runtime already knew.

  **Adopted the substrate's new gate binding.** `@stapel/tokens-antd`'s `GatedControl` now owns "a gated control is never inert" for the whole fleet: it supplies `aria-disabled` in the binding, keeps html `disabled` false, and suppresses the action itself in a capture-phase wrapper. No `tabIndex` rides in the binding and none is needed here: dropping html `disabled` is what restores focus on a native control, and every control this pair gates is one. This pair's three hearts and its composer spread that binding whole instead of deriving `aria-disabled` from `bind.disabled`. Several of this package's tests had been using html `disabled` as a READINESS signal ("wait until the publish button is enabled"), which stopped meaning anything the moment `disabled` became permanently false — they now wait on the gate's own `data-stapel-gated="available"` stamp, which is what they were always trying to ask.

  Bundle budgets move: the headless entry 13 → 14 KB (measured 13.0, for the overlay read, its key and its scope) and the skin 20 → 21 KB (measured 20.38). Both arguments are in `package.json`.

## 0.18.2

### Patch Changes

- The phone SERP card can state a blocked heart's refusal as a gesture (D45).

  `<ListingSerpCard blockedReason="popover">` — the choice the grid card got in
  the desktop pass, now on the one-column card a phone actually uses. A
  signed-out walker measured "sign in to do this" printed fourteen times down
  one search page, once under every card, in the line where a price or a place
  belongs; fourteen copies of one sentence is not fourteen pieces of help. The
  mechanism is this package's existing `GateReasonPopover`: it opens on tap as
  readily as on hover, its anchor is `aria-disabled` rather than html-disabled
  (so the tap is not swallowed), and the sentence stays in the accessibility
  tree wired to the heart. `signIn` puts the door inside the disclosure.

  Default unchanged — a host that says nothing still gets the standing line.
  `<FavoriteHeart>` carries both arms now, so any surface mounting it inherits
  the choice.

## 0.18.1

### Patch Changes

- c9f6b42: Refusals reach the fields on a SUBMIT ATTEMPT, not on a save (D54), and an
  absent price is a sentence, never a zero (D51).

  - `save()` no longer arms `showErrors`. Saves are housekeeping — the flat page
    saves on every blur, a staged host on every step change — and a draft is
    allowed to be incomplete; that is what a draft is. Arming the mirror there
    meant two or three red "field is required" lines under untouched fields
    before the person's first keystroke, on every step they entered. `publish()`
    still arms it, so a refused submit still names every field it refused.
  - `<ListingPrice>` treats a `null` amount off the wire as absence rather than
    reading `.length` off it: with the server keeping a blank price null, the
    card and the detail page now render the catalogue's own no-price line
    instead of throwing or printing a zero. That line is reworded from "price on
    request" to "price not specified" in all three catalogues — a seller who
    skipped the field has not offered to negotiate.

## 0.18.0

### Minor Changes

- e1c517a: The skin component registry — the substrate's second restyle layer (owner
  mandate 2026-08-31; design doc `docs/skin-component-registry.md`).

  `@stapel/tokens-antd/skin` gains `SkinProvider`: a host registers a
  replacement `Button`, `Input` and/or `Dialog` surface ONCE, at the app
  root, and every substrate render below it — `GatedButton`, `ErrorAlert`'s
  retry, `SkinConfirm`'s arms, `RowActions`, `PermissionSheet`, the picker
  footer and search box, `SkinNumberField`, `CountedInput`, `SkinDialog` and
  everything composed on it — draws the host's anatomy instead of antd's.
  Tokens keep answering "what colour"; the registry answers "what IS a
  button". New exports: `SkinProvider`, `SkinButton`, `SkinInput`,
  `useSkinComponents`, and the slot contracts `SkinButtonProps`,
  `SkinInputProps`, `SkinDialogSlotProps` (typed props plus documented
  anatomy duties, checked in dev builds with a loud `console.error` per
  violation). With no provider the markup is byte-identical to 0.14 — pinned
  by pre-change snapshots.

  attributes-react, listings-react and drive-react migrate their default
  skins' direct antd `Button`/plain-`Input` imports to the registry-resolved
  `SkinButton`/`SkinInput` (alias-only import diffs, zero JSX changes) and
  raise their `@stapel/tokens-antd` peer floor to `>=0.15.0`, so a host-level
  registration reskins these pairs completely with no pair wiring.

## 0.17.0

### Minor Changes

- 309890a: The listing page gets a desktop, the blocked heart gets an indoor voice, and
  the taken-down listing gets an honest sentence. All three from one desktop
  walk of a live classified deployment at 1440×900.

  - **`layout="split"` + `aside` on `<ListingDetailPane>`.** Measured: the
    whole listing page was a ~930px single column hugging the start edge, the
    price a 22px line UNDER the title and smaller than it, the right half of
    the screen empty — where the reference design is two columns. The split is
    a CSS grid `minmax(0, 1fr) 380px`: gallery, title, description and specs
    on the left; a sticky buy column on the right with the price LARGE at its
    top (level 2, above everything), then the actions row, then `aside` — the
    host's seller block. Specs render as TWO `<FeatureValueList>` columns in
    the split, halved by row count so category declaration order reads
    top-to-bottom, left column first. The pane's measure widens from the
    one-column `DETAIL_MEASURE` (60rem) to `DETAIL_SPLIT_MEASURE` (75rem) —
    the reading column keeps its line with the buy column beside it. The host
    states the axis (the CategoryPage `subcategories` rule); the default
    `"column"` is byte-compatible, and a column-layout `aside` joins the flow
    directly above `footer`.
  - **`blockedReason: "popover"`** — the third arm on the cards, and a
    `blockedReason?: "text" | "popover"` prop on the pane. Measured: the
    standing "sign in to do this" caption printed under EVERY card, 24 copies
    per screen. The docstring used to argue there is no third setting; the
    honest rewrite is that a pooled scope and a per-card line are both still
    STANDING copy, and the product ruling is that the door belongs on
    interaction. The new arm renders nothing standing: the reason and the
    sign-in door disclose in a Popover on the heart itself, opening on hover
    AND focus AND click/tap — the anchor is `aria-disabled`, never
    html-disabled, so the events actually arrive (the grave the old Tooltip
    died in) — while a visually-hidden copy of the reason stays wired to the
    button via `aria-describedby`, so the refusal reaches assistive tech
    without a pointer.
  - **`withdrawn` on the detail bag, and a fifth sentence on the pane.** A
    taken-down (archived, not deleted) listing answers 404 on the detail read
    while the AllowAny status probe answers 200 — on the live stand the
    probe's whole body was `{"is_deleted": false}` — and the pane fell into
    the generic "could not load / retry" arm: a retry that can never help, on
    a row that is gone on purpose. `useListingDetail` now reports
    `withdrawn` (detail 404 + probe answered + `is_deleted !== true`, guarded
    for a body carrying the flag alone), and the pane's failed ordering is
    removed → not found → withdrawn → generic: the withdrawn arm is an
    `EmptyState` with its own key (`listings.detail.withdrawn`, en/ru/es) and
    NO retry control.

  `/default` budget raised 19 → 20 KB for the second assembly of the money
  page plus the disclosure arm.

## 0.16.0

### Minor Changes

- 6bf6f2d: The edit screen speaks the edit's own language. On an already-published
  listing the composer's primary read like first publication and "Save draft"
  beside it silently parked the edit in the draft twin — a seller's first round
  of edits was lost to that pair of labels. On the live-edit arm
  (`bag.isLiveEdit`) the primary now reads "Save changes"
  (`listings.compose.republish`, re-worded in en/ru/es), the quiet exit reads
  "Stash as draft" (`listings.compose.save_live`, new), and its confirmation
  names the fate: "Changes stashed as a draft — the published listing is
  unchanged" (`listings.compose.saved_live`, new). A draft keeps the draft
  words on both buttons.

## 0.15.1

### Patch Changes

- 47b23c8: `<ListingDetailPane>` takes `signIn` — the same `SignInCta` seam its three
  card skins already take — and renders the container's sign-in door beside the
  blocked favourite's reason. Measured on a live storefront: the pane's heart
  said "sign in to do this" with the nearest sign-in a screen-corner away,
  which is exactly the gap `signIn` closed on the cards.

## 0.15.0

### Minor Changes

- The redacted feature stub reaches the spec table and never reaches an editor

  stapel-listings 0.12.0 redacts `features` per viewer: a row whose value the
  reader may not see arrives as a value-free stub — `{slug, type, name, order,
visibility, redacted: true, present}` and no `value` key at all — kept in place
  and in order rather than dropped. `ListingFeatureDao` now types `visibility`,
  `redacted`, `present` and `verification`.

  `model/features.ts` routes the markers deliberately instead of letting them
  arrive through `config`'s index signature: `visibility` is lifted onto the
  built `FeatureDef`, where it is a genuine canon field and where
  `isPublicFeature` reads it, and `redacted` / `present` / `verification` ride
  the value envelope, which is where `@stapel/attributes-react`'s predicates read
  them. All four join `ENVELOPE`, so none of them reaches a type's config. A
  stored `visibility` this build does not recognise is read as `staff`, not as
  public. `featureFromDao` produces a usable view for a stub rather than dropping
  the row, and `unreadableFeatureCount` does not count one: the field's existence
  is exactly what the stub is there to state.

  **The split that protects stored data.** `featuresDtoFromDaoList` is what seeds
  a composer reopening a published listing, and it now DROPS a stub. Seeding an
  editor from one would put `undefined` under the seller's own slug and the next
  save would write that back — blanking a stored VIN the seller never touched and
  cannot see was blanked. A reopened composer belongs to the owner, whose read is
  unredacted, so a stub arriving there means something upstream already went
  wrong; it fails safe rather than taking the other twenty answers down with it.
  The new `featureValuesForDisplay` is the other half: same shape, opposite job,
  a separate function rather than a flag so the destructive default is not one
  forgotten argument away.

  The `@stapel/attributes-react` peer floor rises to `>=0.9.0`: the redaction
  predicates this release reads (`isRedactedValue` and friends) land there, and
  a range that still admitted 0.5.0 would resolve to a build without them.

  `<ListingDetailPane>` reads the spec table through `featureValuesForDisplay`,
  so a withheld row keeps its position and reads "Provided by the seller"; its
  title line filters redacted views before formatting. Both are belts — the
  server keeps hidden values out of `features_title` and `features_badges`
  entirely, and `formatFeatureValue` refuses a stub besides — but the title line
  is where a leaked identifier would be read out loud.

## 0.14.1

### Patch Changes

- The imported rule corpus and the vocabulary examples are source-neutral.

  `test/fixtures/rules-corpus/imported/` replaces the directory named after the
  external marketplace the corpus was imported from, and both files were
  regenerated upstream (stapel-attributes 0.7.1) with a synthetic option
  vocabulary and structural notes. The rewrite is injective per case, so the
  TypeScript evaluator is still measured against exactly the same 3890 rules at
  both polarities — 7780 frames, 15 730 feature-state expectations, the same
  effect mix and the same shape gate. `scripts/gen-rules-corpus.mjs` copies the
  `imported` set, and the `stapel-attributes` contract pin moves to v0.7.1.

  Examples and demo data drop the source's name too: the worked vocabulary is
  `phone-models` / `car-models` / `phone-catalog` across the attributes,
  vocabularies, search and listings pairs. Comments, READMEs and changelog prose
  say "an imported external catalogue" where they used to name the marketplace.
  No runtime behaviour, exported API or wire shape changes.

## 0.14.0

### Minor Changes

- The desktop result card is a list row, and it has the phone card's gallery

  Measured on a live 1440px result page in "list" view: **one offer per screen**
  — a 974×835 card of which the photograph was 974×731 — showing a SINGLE photo,
  with no carousel, and that photo inside the card's own link. The phone card,
  measured in the same run, was correct on every count: three photos per card,
  dots on all of them, a 17px peek, and the strip a sibling of the anchor.

  Two changes, both to `<ListingCard>`, and the second to `<ListingSerpCard>` as
  well.

  **The photos are a strip, outside the anchor.** `<ListingPhotoStrip>` is now
  the one gallery both card surfaces draw: a `SkinCarousel` over every stored
  photo, peeking and dotted above one photo, one slide for a listing with none.
  It sits BESIDE the anchor rather than inside it, because a swipeable strip is a
  control, a link may not contain one, and a horizontal swipe that ends inside an
  `<a>` is a swipe the browser may deliver as a click — the defect that made the
  desktop gallery unreachable. The "the card is the link" ruling is otherwise
  untouched: the price, the title, the badges and the place are still inside one
  real `<a href>` whose accessible name is the title.

  **The card lays out as a row when it is wide enough to be one.** Above
  `LISTING_CARD_ROW_MIN` (560px of the CARD's own inline size, asked with a
  `@container` query and never a viewport breakpoint) the strip moves beside the
  reading column at a fixed `LISTING_CARD_ROW_MEDIA` (260px), so several offers
  fit a screen. In a grid the column is never that wide, so nothing about a grid
  changes.

  New from `@stapel/listings-react/default`: `ListingPhotoStrip`,
  `LISTING_CARD_ROW_MIN` and `LISTING_CARD_ROW_MEDIA`. The frame's own class
  names (`CARD_QUERY_CLASS`, `CARD_FRAME_CLASS`, `CARD_MEDIA_CLASS`,
  `CARD_MAIN_CLASS`, `CARD_BLEED_CLASS`) stay on the module, beside
  `cardTargetCss`, where the other card surfaces read them.

  Demos photograph both cards at both widths — a 320px grid cell and a 960px list
  row — and the suite asserts the structure the layout acts on plus the rule text
  a browser applies.

## 0.13.0

### Minor Changes

- 5397813: The composer asks what is being sold before it asks about the parcel

  `<ListingComposerPage>` had two section orders chosen by the form's width, and
  the narrow one put the category's characteristics directly under the category
  picker. On a leaf with a handful of attributes that was an improvement; on an
  imported one it was a funnel with nothing left in it. Measured at 390x844 on a
  live classified deployment: 32 fields between the category and the title, so
  `Title` sat at y=5575, `Price` at y=5871 and `Photos` at y=6245 of a 7308px
  form — the seller was asked for the parcel's weight, its length and "what the
  goods are measured in" before being asked what the thing is or what it costs.

  There is now ONE order, at every width, and it belongs to the component:

      category → title → description → price → currency → where → photos →
      the category's characteristics → the listing's own options

  Measured on the showcase's own composer story at 390 (five attribute rows, not
  32): title moves 993 → 314, the first attribute row 412 → 1266, and the page
  shortens 2227 → 2071px.

  - `COMPOSER_STACKED_BELOW` is gone, and with it the width measurement that
    chose between the two orders. `COMPOSER_DETAILS_PLACEMENT` replaces it: a
    constant, exported because `data-placement` on the characteristics region is
    what an e2e suite reads to prove the order has not regressed.
  - The discoverability the narrow order was reaching for is kept by the two
    things that do not move the questions around — "take me to the first empty
    field", which now also OPENS whatever disclosure the field is folded inside,
    and a shorter region.
  - `<FeatureFields>` takes `groupCollapse` (`"none"` by default, unchanged for
    every existing host; `"auto"` in the composer). Under `"auto"` each named
    group is a native `<details>` that starts open when it asks something
    required or something already answered, and closed otherwise — so identity
    groups are open and the delivery dimensions and wholesale terms are one tap
    away under their own headings. The rule reads the SCHEMA and never a list of
    group names: groups are admin-authored text in the deployment's language.
  - The group order the catalogue emits is untouched.

## 0.12.0

### Minor Changes

- 0eab206: A published listing prints its option COPY wherever the copy exists, and the
  composer's characteristics step is reachable on a phone.

  **The copy.** A `select` DAO carries the chosen values and the display config,
  never the option table — the table lives on the CATEGORY, and not needing it
  is what lets a card draw a badge without a category read. A row written before
  the server started snapshotting labels therefore had nothing to resolve
  against, and the STORAGE SLUG reached the screen: a live classified deployment
  printed `b-u`, `bez-defektov` and `ne-rabotaet-vspyshka` on its spec rows.
  `featureFromDao(dao, { categoryFeatures })` adds the third and last source of
  copy, with the precedence written out: a row carrying its own `options` table
  is left alone, then the row's own `labels` snapshot, then the CATEGORY's
  option table, then the raw value. The snapshot wins over the category on
  purpose — it is what the listing was PUBLISHED with, and the whole reason the
  server takes one is that a category edited afterwards must not silently
  restate an old listing. A category def is used only when slug AND value type
  match, so a renamed feature is ignored rather than forced, and a value the
  catalogue no longer declares still prints itself rather than vanishing or
  being invented. `hierarchical_select` gets the same repair, its tree adopted
  whole because no positional snapshot can describe one. `<ListingDetailPane>`,
  `<ListingCard>`, `<ListingSerpCard>`, `<ListingDetail>` and `useListingDetail`
  take the optional `categoryFeatures`; a host that wires nothing is unchanged.

  **The composer.** On a 390px viewport the characteristics of the chosen
  category began about 1.8 viewports below the fold, under a 700px photo
  dropzone, with no step indicator and nothing saying they existed — while the
  footer counted ten unfilled required details, none of them on screen.

  - Below `COMPOSER_STACKED_BELOW` the characteristics render directly under the
    category choice and ABOVE the photos; at or above it they stay where they
    were. The threshold is measured on the FORM's own width via `useElementWidth`
    — a composer in a 400px panel on a desktop is a narrow composer — and an
    unmeasured element falls to the wide arm.
  - The placeholder said "loading the category's characteristics" when nothing
    was in flight and no category had been chosen. That is now its own fourth
    state with its own sentence, en/ru/es.
  - `ListingComposerBag.firstUnsatisfied` names the first refused field in the
    form's own order, and the closed gate renders a real button (accessible
    name, focus AND scroll) that takes the person to it. A count of ten with
    nothing on screen is a dead end.
  - A field showing a refusal now drops its hint instead of stacking on it: the
    refusal is the more specific statement and the one just earned.
  - The whole attribute region carried exactly one test id. `attributes-fields`,
    `attributes-group-<group>`, `attributes-group-<group>-heading` and
    `attributes-row-<slug>` (with `featureSectionTestId` / `featureRowTestId`
    exported) make it measurable, and the row id sits on the same element with
    or without a host `renderRow`.

- 9a123b9: A stored `select` prints its option copy, not the storage slug.

  A DAO carries the value and the display config, never the option table — the
  table lives on the category, and not needing it is what lets a card render a
  badge without a category read. `formatFeatureValue` resolves an option's copy
  out of `config.options`, so with no table it fell through to `String(value)`
  and the SLUG reached the screen: a live classified deployment printed
  "Condition: b-u" on its spec rows and a subtitle of three slugs on its cards.

  The identity table `featureFromDao` synthesized (`{value: v, label: v}`) only
  ever answered for a TRANSLATABLE catalogue, whose labels are its keys. The
  catalogues that produced those screens set `translatable_options: false` and
  carry literal copy on the category, so `t("b-u")` returned `"b-u"` and there
  was nothing else to fall back to.

  - `featureFromDao` now builds the option table from the DAO's write-time
    `labels` snapshot — the `string[]` positionally aligned with `value` that
    `ref_select` has always carried and that `select` carries from the
    stapel-attributes release which snapshots option copy. The copy a listing was
    published with is the copy it prints, whatever the category has become since.
  - A row written before that release carries no `labels` key and keeps the
    identity table exactly as it behaved: a translatable catalogue still reads
    out of the host's bundle, and a non-translatable one still shows the slug
    until the listing is re-projected. A visible slug gets fixed; an invented
    label ships wrong.
  - A snapshot whose length differs from `value` is dropped WHOLE rather than
    paired over its overlap, which is the engine's own rule: one option's copy
    printed against another option's value does not look wrong.
  - `ListingFeatureDao` declares `labels?: readonly string[]`.

  Minor rather than patch: the fix rides on a new optional wire field and changes
  what every listing surface renders. `ListingCard`, `ListingSerpCard`,
  `ListingDetailPane` and the `ListingDetail` headless bag all split their DAOs
  through this one function, so no surface needed its own patch — and a host
  snapshotting card or detail output will see the labels change.

- 8d1e20f: The phone dock stops truncating its labels, stops covering the footer, and the
  phone SERP gets a one-line toolbar instead of four stacked rows.

  **A compact label for a compact chrome.** `NavEntry.shortLabelKey` (core) is an
  optional second i18n key a manifest declares when its menu label cannot fit a
  dock cell. A five-item dock at 390px gives each destination about ten
  characters, and a label written for a menu row ellipsizes mid-word — a
  destination a person has to guess at, which is the one thing a dock must not
  produce. A key and not a length hint, because which words survive the cut is a
  translator's judgement: the useful short form of "Post a listing" is the verb,
  of "My listings" the noun, and no truncation rule finds either. `resolveNav`
  carries it through, `<NavDock>` prints it and keeps the LONG label as the
  link's accessible name; `listings-react` declares one for `compose` and `mine`.
  The dock also drops its inter-cell gap and one inset step — 24px given back to
  five labels — and `scripts/gen-nav-manifest.mjs` validates the new field.

  **The clearance belongs to the page, not the content.** The island is fixed
  over the last thing on the page, and the last thing is the footer. Reserving
  `DOCK_CLEARANCE` on `<Layout.Content>` cleared the final card and left the
  footer's legal links permanently under the island. `<PublicShell>` reserves it
  on the page column instead, and only when `dockRenders(nav)` says an island
  will actually be drawn — a one-entry nav used to get a strip of empty page
  under a dock nobody rendered.

  **A phone toolbar that is one row.** `<SearchResultsPane header="compact">`
  gives the toolbar its own line and puts the count directly above the cards as
  their caption, with the heading visually hidden but still in the document
  outline; the banner shape (heading | count + toolbar) is unchanged and
  remains the default. `<SortSelect compact>` drops the caption and the 200px
  floor so the control shares a row, and moves the blocked `distance` option's
  REASON into the option's own label — on a phone, where that refusal is most
  common, a separate reason row costs a band of viewport above the first result.
  `<FilterChips>` takes `geoChip={false}` for a surface that already states the
  location above it (the phone SERP mounts `<LocationSummaryLine>`, and the two
  together asked about one filter twice), and renders NOTHING when it would be a
  row of one button — a free-text query has no category, so the server returns no
  facet plan, and the row was a lone circle floating between two working filter
  affordances. `<LocationSummaryLine>` says "Filters", not "All filters": that
  end of the row shares 390px with a place name.

  **Tiles say which category they are.** `<CategoryTileGrid>` draws the
  category's own initial where art is missing, instead of a muted disc. A live
  catalogue put nine identical grey discs on one landing — every category there
  carries an empty `carousel_icon`, which is the state every catalogue is in
  until somebody uploads art — and a grid of them reads as nine images still
  loading. A letter cannot be mistaken for a pending image, and every tile
  differs from every other.

  **`visuallyHidden`** (tokens-antd `/skin`) is the fleet's one off-screen-but-
  announced style. It was written twice before, in `calendar-react` and
  `search-react`, and the two disagreed on `clip-path` versus the deprecated
  `clip`; both now import it.

### Patch Changes

- e738b83: Regenerated against the contracts the fleet actually installs.

  `contract-pins.json` moves stapel-search 0.4.0 → 0.7.0 and stapel-categories
  0.7.0 → 0.9.0 — the two pins the freshness gate reported as three and two
  minors behind, and the two versions a live classified deployment now runs. A
  pair regenerated from a stale pin is internally consistent and wrong about the
  wire, which is the whole reason the gate exists.

  What the regeneration brings in:

  - `search-react`'s `GET /suggest` grows `categories[]` — a destination per row
    with its full ancestor path, the number of LIVE listings behind it and a
    `category` string to pass verbatim to `/query`, ranked by that count. The
    answer is now public and conditional (`Cache-Control` + `ETag`), which is
    what makes a per-keystroke read reasonable.
  - `categories-react`'s feature-config union gains `group` — attributes v2's
    container type, whose config holds its children as raw dicts each
    discriminated by its own `type`, plus an optional `repeat`. The pair's
    discriminator contract test pins thirteen members instead of twelve; it
    checks in both directions on purpose, and this is the direction that was
    supposed to fire.
  - `calendar-react` and `search-react` raise their `@stapel/tokens-antd` peer
    floor to the release that first ships `visuallyHidden`, which both now
    import. The monorepo cannot catch that by building — in here every package
    compiles against the workspace peer, never against its own declared floor —
    so only a consumer installing at the floor would have found it, after the
    release.

## 0.11.0

### Minor Changes

- 5f9b005: A refused save is read on the control that caused it, not as a wall.

  `save-draft` and `create` answer a bad field with the ordinary error envelope
  carrying `params.field`, not with the publish batch — and only the batch had a
  door into the composer's per-control routing. So a draft refused for one
  over-precise coordinate painted two identical "Validation error" plaques over
  the footer (a publish saves first, so both failures were the same 400) and
  left all thirty-odd controls clean. The field name was in the response the
  whole time, and is often the only thing in it that says what went wrong: a DRF
  code the error registry does not know collapses to the generic
  `error.400.validation_error`, whose sentence is "Validation error" and nothing
  else.

  - New `envelopeFieldErrors(thrown)` maps an envelope's API field name onto the
    control that holds it — including both halves of the coordinate pair onto
    the one location field — and is exported for hosts that render their own
    composer.
  - `useListingComposer().fieldErrors` now carries save/create refusals as well
    as publish-batch ones.
  - `ListingComposerPage` banners only what has nowhere else to go: a refusal
    that reached a control is read there, once.

## 0.10.0

### Minor Changes

- c887a5a: **The pair gets its two phone card surfaces: `<ListingSerpCard>` for a one-column result page and `<ListingFeedCard>` + `<FeedGrid>` for a home feed.** Both on `/default`. `<ListingCard>` is untouched — the desktop grid card stays exactly what it was.

  **Three cards, not one with a `variant`.** They differ in READING ORDER and in what may live inside the card's anchor, not merely in size, and a mode switch would have produced one component nobody could photograph either arm of. What they DO share is shared for real: one `CardTarget` (the three-armed link/button/neither union, so the double-navigation defect has one place to come back in), one `<FavoriteHeart>` (one hook, one gate, one `aria-pressed`, one refusal), one `<ListingPhoto>`, one `<ListingPrice>`.

  **`<ListingSerpCard>` — the price is first, and the photo strip is outside the anchor.** On a one-column result the photo is already full-bleed above the text, so the first LINE is where the eye lands, and on a classified that line is the price: large and bold, title at regular weight under it, the host's muted spec line under that, then the stored badge projection. The photos are a `<SkinCarousel>` (peek and dots when there is more than one, neither when there is not) and it sits as a SIBLING of the card's anchor, never inside it — a `<SkinCarousel>` is a scroll container with its own tab stop, and a horizontal swipe that ends inside an `<a>` is a swipe the browser may deliver as a click. Putting the strip in the anchor would mean every attempt to look at photo two navigated to the listing.

  Two slots at the trailing edge and under the text: `actionsRail` (the container's call and chat controls, with the favourite heart added at its end) and `sellerSlot`. **The caveat `sellerSlot` ships with, stated rather than discovered:** `<RatingBadge>` FETCHES — one request per card, twenty requests for a decoration on a page of twenty results. A container drawing a list should render the seller's name plus a bare `<Rate>` from an aggregate the row already carries, and nothing at all when the row carries none. It is outside the anchor because a seller's name is usually a link, and a link inside a link is neither valid nor operable.

  **`priceTrend` is a seam over data that does not exist yet, and says so.** `{ oldPrice, direction }` renders the ref's struck previous price and a NAMED arrow (`role="img"`, not `aria-hidden` — the arrow is the whole message). The search projection carries no price history, so nothing on a live deployment fills it today: **wave gap G-2**, and the follow-up is on the stapel-listings/stapel-search projection. It ships anyway because the alternative is re-laying-out the card the day the field lands; the demos show it against fixture data and label it as fixture data.

  **`<ListingFeedCard>` — borderless, and the one surface where the heart floats.** No antd `Card`: the photo IS the card and the rhythm of the grid separates one from the next, because twenty bordered boxes on a 390px screen is twenty frames around the only thing anyone is looking at. Two lines of title then a clamp (as a real CSS rule — `-webkit-line-clamp` does not survive an inline style object, which is how a clamp goes missing unnoticed), bold price, muted place, and an optional `badgeOverlay` on the photo's leading corner.

  `<ListingCard>` argues at length that the heart belongs in a row UNDER the card and not on the photograph, because a blocked favourite states its reason as text. That argument is right, and this card does not repeat its conclusion for a reason it writes down instead of hiding: a 2-column feed tile has no line to spare, and a full row of "Sign in to save this" under each of twenty tiles is not twenty pieces of help — it is the feed. The fleet already has the mechanism, and it is not "hide the reason": **a container should wrap `<FeedGrid>` in a `<PaneGate>`**, whose `GateReasonScope` pools identical reasons and renders each once with every control's `aria-describedby` still pointing at that single copy. Unscoped, the reason still renders, visibly, over the photo.

  **`<FeedGrid>` is two columns and no masonry.** `repeat(columns, minmax(0, 1fr))` — not the results pane's `auto-fill, minmax(280px, 1fr)`, which collapses to ONE column on a 390px phone, exactly where the ref calls for two. No masonry polyfill and no CSS `columns`: every photo is drawn in the same 4:3 well so the tiles line up on their own, and multi-column would have walked a keyboard and a screen reader down the whole left column before the top of the right one. `columns` defaults to 2; a wider surface passes its own number, so desktop is not this wave's consumer and is not broken either.

  The `@stapel/tokens-antd` peer floor rises to `>=0.9.0` — the release that introduces `SkinCarousel`.

  New keys in en/ru/es: `listings.card.photos`, `listings.card.price_was`, `listings.card.price_dropped`, `listings.card.price_raised`.

## 0.9.1

### Patch Changes

- 417dc45: The composite `group` kind — a bordered, repeatable subform.

  stapel-attributes 0.6.0 registers a thirteenth builtin type: one feature
  holding a small TABLE. Its value is a list of rows keyed by child slug, and its
  `config.fields` are full feature definitions of the ordinary kinds — which is
  the shape 2 468 fields of the imported catalogue corpus carry (a discount ladder is
  "from N units, M % off", up to five steps) and that no other kind could hold.

  **attributes-react**

  - `GroupEditor` in `BUILTIN_VALUE_EDITORS`: one bordered box per row, the
    children as cells, add and remove controls honouring `repeat.min`/`max`. A
    cell is drawn by its child's OWN editor through the same resolution ladder a
    top-level row uses, so a host's registered editor is used inside a group too,
    and a kind that reaches the loud notice at the top level reaches it in a cell.
    `repeat: null` is a single-row group: no add, no remove, no row numbers.
    Phone and desktop come from the column's measured width (`useTouchFloor`),
    not a viewport query — the add/remove controls take the 44px floor in a
    narrow composer column on a full desktop.
  - `props.id` lands on the CONTAINER, as `role="group"`. A composite has no
    primary control, and putting the row's id on the first cell would give that
    one `int` two labels and make the row's label read as a question about it.
  - The mirror (`validateFeatureValue`) judges the row count against `repeat` and
    then every cell through its child's own rule. The refusal that comes back is
    the CHILD's own code — `above_maximum` for a discount over 30 % — because the
    engine adds no error vocabulary for a group and neither does the mirror.
  - `formatFeatureValue` reads a stored table: each cell through its child's type,
    cells joined by `", "` and rows by `"; "`, with the stored `name` winning over
    the config's and a cell the config no longer declares keeping its raw value.
  - `GroupConfig` / `GroupRepeat` are generated from the §68 canon
    (`docs/feature-def.schema.json`), not hand-written, and re-exported from the
    main entry. Three i18n keys (`attributes.group.row` / `.add_row` /
    `.remove_row`) in en, ru and es.
  - Nothing here recurses: a child of type `group` is a refused config upstream
    (nesting depth is 1) and simply resolves to the notice here, and a child
    carrying `rules` is refused upstream too — so there is no per-row rule pre-pass
    and no `narrowConfig` inside a cell.

  **listings-react**

  No composer code changed, which is the claim: the bag holds a value keyed by
  slug whatever its shape, `<FeatureFields>` resolves the editor, and the mirror
  judges the rows. `test/composerRules.test.tsx` now pins that — a composite draws
  with the builtins, an empty mandatory one blocks the publish, a cell outside its
  child's bounds blocks it, and the table reaches the wire under the group's own
  slug. The `@stapel/attributes-react` peer floor moves to `>=0.5.0`, the release
  that can draw one.

## 0.9.0

### Minor Changes

- 9708eb3: The composer reads the rules, the catalogue's defaults, and the vocabulary
  source.

  - **A category's defaults reach a blank draft.** `initialFeatureValues` is
    applied when the schema lands, only for slugs the draft has no answer for —
    a reopened listing outranks a default, because a default is a suggestion and
    an answer is not. It runs once per feature SET, so a default is not re-seeded
    over a field the person then cleared.
  - **The publish gate's required check is the RULE STATE.** A mandatory feature
    the rules hid no longer blocks a publish for an answer nobody can give, and a
    feature a `require` rule turned on blocks one though `mandatory` is false.
  - **A missing vocabulary source blocks through the "unsupported" channel.** The
    composer reads `useVocabularyClient()` and hands it to `unsupportedTypes`, so
    a `ref_select` with nothing to resolve it raises the same
    `listings.compose.blocked.unsupported_type` a type with no editor raises.
    One dead control, one reason, no second channel — wire
    `<VocabularyClientProvider>` around the composer and it goes away.

  `featureFromDao` narrows `translate` to the canon's closed vocabulary
  (`all` / `title` / `none`) instead of passing any string through.

  Requires @stapel/attributes-react >= 0.4.

### Patch Changes

- d1125bc: Regenerated against the attributes-v2 contract pins: stapel-categories 0.7.0,
  stapel-listings 0.10.0, stapel-search 0.3.1.

  What moves in the wire types: `FeatureCompact` and `ResolvedFeature` gain
  `rules`, `description`, `example`, `default`, `hints` and `group` — the form
  metadata an imported catalogue actually carries, which is what
  `<FeatureFields>` draws sections, help lines, placeholders and hints from
  instead of a host's hand-written table; `Category` gains `external_id`; the two
  vocabulary-backed value types (`ref_select`, `ref_hierarchical_select`) appear
  in the type enums; and the error registry gains
  `error.400.feature_invalid_rules`.

  search-react's regen is contract metadata only — the facet mapping for the two
  ref types (`term` / `path`, and no `closed_options` for any config carrying an
  `optionsRef`) is decided server-side in stapel-search 0.3.1 and reaches this
  pair as facet rows, not as a new surface.

## 0.8.1

### Patch Changes

- 41d2a78: The composer's `locationPicker` slot documentation now points at `@stapel/geo-react`'s `LocationField` rather than `LocationPickerField`, and says why the difference matters.

  No code changed: the slot contract (`{ value: { lat, lon, address? }, onChange }`) already fits both, which is what a slot is for. But the two components are not interchangeable from the person's side. `LocationPickerField` is a button — "Choose on the map" — that prints its answer underneath itself, so a form somebody has just filled in goes on looking empty, and the question names the mechanism instead of the thing being asked. `LocationField` is a field: it states the question while empty and holds the chosen place inside itself once it is not, and one tap runs the ladder behind it — the permission pre-prompt before the browser's one-shot prompt, the server's IP guess when that is refused, then the map.

  The adapter in the docblock is the copy-pasteable one for the new shape.

## 0.8.0

### Minor Changes

- 5c6126d: Auto-anonymous: a gated action can mint an identity instead of refusing.

  A marketplace visitor who has not registered could read the catalogue and do
  nothing with it. Saving a listing and writing to a seller are the two acts the
  product exists for, and both answered "sign in first". They no longer do: the
  press mints a guest account silently and then performs the act.

  - `@stapel/core` gains the elevation seam — `ElevationSource`,
    `<ElevationProvider>`, `useElevation(action)`. It is per-ACTION on purpose.
    The mandate axis is untouched by a mint, so a minted guest stays
    `"anonymous"` and every action a deployment did not name keeps its wall.
  - `@stapel/auth-react` gains `createAuthRuntime({ autoAnonymous: { actions } })`
    and `createAnonymousElevation`, implementing that seam over
    `POST /anonymous/`. It never mints on render, collapses concurrent presses
    onto one mint, and persists a `device_id` so a reload does not abandon the
    first guest along with what they saved.
  - `@stapel/listings-react` exports `LISTINGS_ELEVATION_ACTIONS` and
    `useElevatableMandateGate`; the favourite heart takes the named action.
    Publishing deliberately does not.
  - `@stapel/chat-react` exports `CHAT_ELEVATION_ACTIONS`; "message the seller"
    takes the named action.
  - `@stapel/reviews-react` exports `REVIEWS_ELEVATION_ACTIONS` and now refuses a
    mandate-less visitor BEFORE the click rather than after it. It also
    recognises `error.403.reviews_anonymous_not_allowed`: a signed-out visitor
    is refused with 401 and a minted guest with 403, and both mean "you need an
    account", so `isSignInRequired` reads both.

  `@stapel/auth-react` also gains `<AuthPanel showGuestEntry>`. With the axis
  open the backend advertises `registration.anonymous` and the panel would draw
  "Continue as a guest" — on a host that mints automatically that button mints a
  session and leaves the person on the sign-in screen, which is the silent
  control that got the capability switched off somewhere once already. The
  server's statement stays true; the host says whether it is obtained by
  pressing that.

  WHICH actions may mint is a host's list, not a library default. A host that
  wires nothing sees no change: every gated control refuses exactly as before.

- 62c70ac: The classified layout, in the default skins.

  Built where the doctrine says the product lives, so every future classified
  deployment gets it rather than rebuilding it.

  - `shell-react` — `NavDock`, a floating translucent island rather than a flat
    bar: inset from every edge, real border and shadow, safe-area aware. The
    glass is progressive enhancement, not the design — the opaque elevated fill
    is the base and the blur is swapped in only inside an `@supports` for
    `backdrop-filter`, so text contrast never depends on transparency being
    available. Destinations are the first five top-level nav entries in the
    order the manifest already declares, so there is no second selection axis.
    Real links, `aria-current`, and the badge count folded into each link's
    accessible name.
  - `search-react` — a phone gets a scrollable chip row instead of one
    "Filters" button, each chip opening its own `SkinDialog`, and chips carry
    the CHOICE rather than the group name. A desktop gets a sticky full-height
    rail. Both render through one `FacetGroupControl`, so the rail and the
    sheets cannot drift into two implementations — and a group's shape is
    derived from the schema keys the composer's editor already reads
    (`maxSelected: 1` → pills, `hierarchical_select` → indented children)
    rather than a new presentation flag. Plus a list/grid view switch, which is
    not URL state because it changes how an answer is drawn and never what it
    is.
  - `listings-react` — the whole card is one real anchor: photo, price, title
    and location inside it, the favourite heart a sibling button outside it so
    the link cannot swallow it. The separate "open" control is gone and its
    i18n key is retired. Middle-click, open-in-new-tab and crawlers still work,
    and the anchor's accessible name is the title alone.

  Parts of the reference layout that do not fit a generic contract are slots
  with a stated reason rather than invented content: "notify me about new ones"
  (a saved search has an owner, a schedule and a consent record this pair has
  none of), the breadcrumb (a walk up a tree search cannot see), and map view
  (a `SearchView` whose tiles belong to geo-react).

## 0.7.0

### Minor Changes

- 456b30a: The composer stops drawing labelled voids, and a price is money.

  **NC-ORPHANFIELD.** `SlotPlaceholder` is nothing in a production build — but
  the `Form.Item` around it still drew its label, so a production composer with
  unfilled slots rendered "Category", "Currency" and "Where it is" over empty
  space and a "Photos" heading over air. A label is a promise that a control
  follows it: the new `SlotField` renders the whole field or none of it, and the
  Photos section renders no heading when it has no body. `slotVisibility="visible"`
  pins the development view on, so a production-built showcase can still
  photograph the named placeholders (the `unwired` story does).

  The price row stops asking the currency question twice: the `RUB` addon inside
  Price now appears only when no `renderCurrencyPicker` is wired.

  **Money.** `<ListingPrice>` renders every price through
  `@stapel/currencies-react` — `formatMoney` when the host mounted no catalogue,
  `useMoney().format` when it did (which is how a rouble price gets `₽` in a
  locale that has no glyph for it). It was `` `${price} ${currency}` `` — an ISO
  code, no grouping, a forced `.00`, and the same string in every language. The
  dependency is an OPTIONAL peer: absent, only the pure arm ever mounts.

  **Gated noise, pagers and plurals.**

  - `my-listings` refuses as a PANE: a visitor got the blocked notice above a tab
    bar still advertising "Active 2 · Drafts 3". Now one state, no dashboard.
  - "This app has no screen for editing a listing yet" is a fact about the BUILD;
    it was printed once per row. Said once by the pane, and the button it refuses
    is not drawn.
  - The favourites pager rendered "Previous" twice — the keyset gates name the
    missing page with the button's OWN label key, so the blocked button printed
    the word and its "reason" printed it again. Each direction now renders only
    when its page exists, with a real page indicator (`pageNumber`, new on the
    bag) between them.
  - "**1** of your listings **were** taken down" goes through `tPlural`.
  - The publish gate said "Fix the highlighted fields first" while nothing was
    highlighted: the mirror reaches the fields only after a publish attempt. Before
    that it now says how many required details are still empty.
  - `listings.compose.blocked.unsupported_type` no longer interpolates the editor
    type: `size_grid` is this build's vocabulary and a seller can do nothing with
    it.

  The composer footer leads with its primary (`Publish`, large) and demotes
  "Save draft" to a text button; the dashboard and favourites gain measures so a
  1280px window stops stranding row actions across 560px of nothing.

## 0.6.0

### Minor Changes

- 80617e9: The composer stops improvising controls nobody can use, the detail page gets a primary action, and the skin moves onto the shared substrate.

  **Contract (stapel-listings 0.7.1).** `geohash_draft` is server-computed and `readOnly`: `Listing.save()` stamps it from `lat_draft`/`lon_draft` through `geo.geohash_encode`, and a value sent in the body is discarded. `schema.ts` regenerated, `draftPatchFromValues` no longer sends the field, and the two doc comments that asserted the opposite (`model/draft.ts`, `ListingComposerPage`) now state the contract.

  **Four named slots, no invented controls.** `renderCategoryPicker`, the new `renderCurrencyPicker`, the new `locationPicker` (`{ value: {lat, lon, address?}, onChange }` — the shape `@stapel/geo-react`'s `<LocationPickerField>` fills, adapter documented on the type) and `gallerySlot` each render `<SlotPlaceholder name=…/>` when unfilled. Gone with them: the text box asking for a numeric category id, the text box asking for a currency code, the two decimal boxes labelled Latitude and Longitude, and the "Photos" heading over nothing. `renderLocationPicker` stays for a picker that also resolves `location_id`. `categorySlot` (deprecated: a node cannot reach `setCategory`) is removed.

  **A primary action on the money screen.** `contactSlot` is the buyer's ("message the seller", from the container's chat pair); the OWNER gets Edit and Take down instead and no longer sees "save to favourites" on their own listing. `onEdit` is a real prop on both the detail pane and the dashboard, and its absence is a _gate_: the Edit button that was permanently enabled and inert now states that this app has no editing screen.

  **Delete asks first** — `<SkinConfirm>`, one per list, a bottom sheet on a phone. It used to fire on the first click.

  **Shared substrate.** `src/default/theme.tsx` and `src/default/ErrorAlert.tsx` are deleted; every surface wraps in `<SkinTheme>` (reactive `data-theme`, 44px controls on a phone) and errors/empties/gates come from `@stapel/tokens-antd/skin`. **Breaking:** `ListingsSkinTheme` and `ErrorAlert` are no longer exported from `/default` — import `SkinTheme` / `ErrorAlert` from `@stapel/tokens-antd/skin`. `ListingCardBlockedReason` loses its `"tooltip"` arm: a disabled antd button never fires the events a tooltip needs, so that setting hid the reason rather than quietening it.

  **Phone geometry.** The dashboard row is a thumbnail plus a `min-width: 0` column whose four actions wrap instead of clipping at 390px (and no longer split "Draft" mid-word); status has one treatment — a tag carrying the tone with the moderation sentence beneath it, not three kinds of full-bleed bar; galleries and grids are element-relative (`auto-fit`/`auto-fill`) instead of `width: 320`/`240`; forms and pages carry a measure.

  **Smaller things.** A visitor's favourites page shows one state with a sign-in door instead of a blocked notice over a spinner; pagers render only when there is a page to go to; the media placeholder is a themed aspect-ratio box with a camera glyph, not a `#d9d9d9` slab; `language` is seeded from the UI locale; `saveSoon()` makes a picker's "choosing IS the commit" save carry the value it just wrote; stored `select` values resolve through the host catalogue instead of printing `demo.condition.used` at people; and `registerListingsI18nRu/Es` now also register `@stapel/attributes-react`'s bundle, so the twelve refusals this pair deliberately does not author are no longer English on a translated page.

  Ten default-skin components, six demos, every one with a phone variant and seeded steps.

## 0.5.0

### Minor Changes

- d778c54: `<ListingComposerPage renderLocationPicker>` — ask a seller WHERE, not for
  their latitude.

  The composer asked for a location label and a raw `lat` / `lon` pair, which is
  a question no advert-poster on any marketplace can answer, and it is why
  `location` was empty on every listing on the client fleet that found it. The
  pair still cannot ask for an address — that needs a geocoder, a geocoder is the
  deployment's, and a library that picked one would pick it for every host — so
  the question is a slot, shaped like `renderCategoryPicker` beside it. It
  carries the whole `ListingLocation` composite including `geohash`, which only
  the resolver has and which this pair still refuses to compute. Unfilled,
  nothing changes: the label and the coordinates are exactly what shipped before.

  `<ListingCard blockedReason>` — how loudly a blocked favourite states itself is
  a decision about the SURFACE.

  `"text"` (default, unchanged) prints the reason and the sign-in door. `"line"`
  keeps the sentence and drops the repeated door; `"tooltip"` moves the reason
  onto the control it is about, where the existing `<span>` wrapper keeps it
  reachable by pointer and by keyboard. On one card the full version is help; on
  a grid of twenty-four it was the loudest thing on the landing page — twenty-four
  doors to the one place the header already links. Same argument, and same shape,
  as `<SearchResultsPane degradationNotice>`.

  `<ListingPhoto>` memoises the host resolver on the image reference instead of
  calling it in render.

## 0.4.0

### Minor Changes

- 8b96c58: **«Мои объявления» has rows.** The dashboard's biggest named hole, closed at both ends.

  `GET /listings/` answers `published()` and takes no owner parameter, so a seller's own DRAFTS were unreachable by any call the contract offered. This pair recorded the gap rather than papering over it — an injected `MyListingsSource`, and a NAMED failure when a host had not wired one, because "we cannot ask" and "you have no listings" are different sentences. **stapel-listings 0.7.0** answers it with `GET my/listings/`: the caller's own rows in every status, `?status=` for a set, the same `IDAnchorPagination` envelope the other two owner reads use. The pin moves `v0.6.1 → v0.7.0` and the generated surfaces with it (13 paths, 64 error codes).

  - **`ListingsApi.myListings(params)`** — one keyset page of the caller's own listings. `params.status` is a SET of lifecycle statuses (a dashboard tab is one), sent as a single comma-separated value; omit it for all nine.
  - **`defaultMyListingsSource(api)`** is what `useMyListings` runs on now, narrowed per tab from `MY_LISTINGS_TAB_STATUSES` — the SERVER's own groupings, so a tab's rows and its `my/counters` badge cannot describe different sets. `MyListingsSource` survives as a seam for a deployment that keeps its rows elsewhere.
  - **`MyListingCard` / `PaginatedMyListingCards`** — the owner's row: the public card plus `moderation_status` and the `*_draft` twins. The pane no longer passes `"approved"` as a stand-in for the second axis, so a LIVE listing whose edit is under review finally says so on the dashboard — the one combination 0.5.0 made possible and `status` alone cannot express.
  - **`model/mine.ts`** (`myListingTitle` / `myListingPrice` / `myListingImages` / `showsDraft`) — the published value when there is one, the draft twin otherwise, in one place. Without it the drafts tab is a column of blank rows: `title`/`price`/`images` are the PUBLISHED fields and stay empty until a publish promotes them. A row showing its draft says which it is showing.
  - **`MY_LISTINGS_UNTABBED_STATUSES`** and a takedown block above the tabs. `blocked` is counted by `my/counters` in no tab at all, so folding it into one would make a badge and its rows disagree and leaving it out would hide the listing whose owner most needs to know. The pane fetches it beside the tabs; "no takedowns" and "we could not check" are told apart.
  - **Per-tab empty states** — "no drafts" and "nothing sold yet" are different sentences.
  - Every status-moving write now invalidates the owner's ROWS as well as the counters (`listingsQueryKeys.allMine()`); invalidating one and not the other is the shape of the bug where the badge says 2 and the tab shows 3.

  **Breaking (0.x minor):** `MY_LISTINGS_SOURCE_MISSING` and the `listings.mine.source_missing` i18n key are **removed**. There is no failure state left to name — a missing source is no longer possible — and keeping the export would have been a comment about something that no longer happens. `useMyListings().rows` is likewise never `failed` for a wiring reason; `MyListingsBag` gains `blockedRows`.

  The 0.6.1 → 0.7.0 span also carries 0.6.2's two authorization fixes, which retire upstream asks 3 and 4: `PUT`/`PATCH` now pass `_get_own`, and `GET /{pk}/` resolves through `visible_to`, so a stranger's draft 404s instead of answering 200. The pair's `publiclyVisible` report stays — it is now addressed at the one reader who still reaches an unpublished listing there, its owner.

## 0.3.1

### Patch Changes

- 67793b0: The stock row printed `{count}` at a buyer, and the wiring snippet taught the
  banned idiom

  Two things the live storefront walk found, both of them the shape of a
  sentence rather than a bug in behaviour.

  **`<ListingDetailPane>`'s stock row.** `listings.detail.stock` was a whole
  sentence — `"В наличии: {count}"` — used as a `<Descriptions.Item>` LABEL, with
  the quantity in the value cell beside it. antd renders the label as written, so
  the page said `В наличии: {count}: 3`: a raw placeholder in front of a shopper,
  on the one row that tells them whether the thing is in stock. The row is now
  what a `<Descriptions>` row is — a label cell (`"In stock"` / `"В наличии"` /
  `"Disponibles"`, no placeholder; antd draws the colon) and a value cell holding
  the number, `data-testid="listings-detail-stock"`. A host that overrode this
  key must drop the `{count}` from its own copy.

  **MODULE.md §4.1.** The composer's wiring example handed features in as
  `features={features.data ?? []}` — the exact expression `stapel/
no-flattened-load-state` exists to refuse, published as the recommended way to
  mount the screen. It now reads `loadStateFromQuery` → `loadedRowsOrEmpty` +
  `isLoadLoading` / `isLoadFailed`, so "still loading", "this category asks
  nothing" and "the schema read failed" stay three answers where the publish gate
  can still tell them apart.

  **The peer floor states what the imports already require.** `LinkComponent`,
  `SignInCta` and `SignInCtaProp` first shipped in `@stapel/core@0.16.0`, and
  this package has imported them since; the declared floor still said
  `>=0.15.0`. It now reads `>=0.16.0 <1.0.0`.

## 0.3.0

### Minor Changes

- 88a8be4: The composer's category seam runs in both directions, so `/new` can be mounted

  A seam that only goes one way is not a seam. `ListingComposerPage.categorySlot`
  was a `ReactNode`, and the composer's category moves only through
  `bag.setCategory` — which a node handed in from outside cannot reach. There was
  no `onCategoryChange` either, so a container could neither set the category nor
  learn it, and `features` — the schema OF the chosen category, the entire reason
  the slot exists — was unreachable rather than withheld. The screen rendered and
  could not be used; the storefront named it a gap instead of shipping it (Wave
  D, G-1).

  Two ways in, and `categorySlot` keeps rendering (deprecated, nothing breaks):

  ```tsx
  <ListingComposerPage
    category={categoryId === null ? "" : String(categoryId)}
    onCategoryChange={(id) => setCategoryId(id === "" ? null : Number(id))}
    renderCategoryPicker={({ value, setCategory }) => (
      <CategoryPickerField
        value={value === "" ? null : Number(value)}
        onChange={(id) => setCategory(id === null ? "" : String(id))}
      />
    )}
    features={features.data ?? []}
    featuresLoading={features.isPending}
    featuresError={features.error ?? undefined}
  />
  ```

  `renderCategoryPicker({ value, setCategory })` is the render-prop shape
  `<CategoryPage renderListings>` already uses in the sibling pair. `category` /
  `onCategoryChange` make the hook controlled on that one field, for the
  container that holds the id anyway — it must, because
  `useCategoryFeatures(id)` is keyed by it. `onCategoryChange` fires either way:
  it is the wire the schema read is asked for on.

  `useListingComposer` takes the same two options, so a host with its own skin
  gets the same seam.

  The README's example is now the wiring that works, and
  `test/composerCategorySeam.test.tsx` gates it against the props declaration —
  this pair documented `<MediaGalleryField bag={…}>` for a whole release while
  the package had no such prop, and nothing in the suite could tell.

- 9230f5f: `<ListingCard>`: one click, one navigation — and a `<Link>` it can be handed

  `href` and `onOpen` were two optional props and the card rendered BOTH when
  both were given: the handler ran, the container routed, and the browser then
  followed the anchor still sitting on the button. Two navigations for one click.
  The storefront's workaround was `onOpen` alone, which cost the most linkable
  element in the app its anchor — no middle-click, no "open in new tab", nothing
  for a crawler to follow (Wave D, G-2).

  `ListingCardOpenProps` is now a union with three arms and no fourth:

  ```tsx
  <ListingCard listing={row} href={`/l/${row.id}`} />                       // an anchor
  <ListingCard listing={row} href={`/l/${row.id}`} linkComponent={Link} />  // the host's <Link>
  <ListingCard listing={row} onOpen={(id) => navigate(`/l/${id}`)} />       // a button
  <ListingCard listing={row} />                                            // no open control
  ```

  Passing `href` and `onOpen` together no longer typechecks, and neither does a
  `linkComponent` on the callback arm — `linkComponent` IS the link.

  `linkComponent` is `@stapel/core`'s `LinkComponent`, a component taking a plain
  `href`, so this pair stays router-agnostic and a container keeps a real anchor
  while the click stays inside the SPA:

  ```tsx
  const RouterLink: LinkComponent = ({ href, children, ...rest }) => (
    <Link to={href} {...rest}>
      {children}
    </Link>
  );
  ```

  `<FavoritesPane>` takes the same union one level up (`hrefFor` / `onOpen` /
  `linkComponent`), so a pane cannot re-introduce upstream what the card refuses.

  Breaking only for a caller that passed both props — which is the defect this
  release removes, and which had no correct behaviour to preserve.

- 3e2e2a3: A blocked control now carries the door, not just the reason: `signIn`

  `actionBlocked` ended the grey-rectangle incident by making every switched-off
  control state its reason. It did not end the next one. "Sign in to save this",
  "sign in to leave a review", "sign in to message the seller" are reasons whose
  next action is a LINK, and no pair took one — so the storefront had to put its
  own notice a screen away from each of the three controls it was about, and
  named it a gap rather than shipping it (Wave D, G-3).

  All three now take the same prop, core's `SignInCta`:

  ```tsx
  <ListingCard listing={row} signIn={{ href: `/login?next=${here}` }} />
  <ReviewsPanel target={target} signIn={{ href: `/login?next=${here}` }} />
  <StartChatButton sellerId={sellerId} signIn={{ onSignIn: () => openModal() }} />
  ```

  `{href}` **or** `{onSignIn}`, never both. Omit it and the reason renders alone,
  with no trailing whitespace where the link is not — a host with no sign-in
  route is a supported host.

  Two more things each pair had to fix to make the door reachable:

  - **listings**: the favourite's reason lived only in a `title` on a DISABLED
    button, which receives no pointer events in any browser — core's own
    `actionGate.ts` calls that "a reason nobody can read". It is now text beside
    the heart (`listings-card-favorite-blocked`), with the link inside it. The
    heart is still never hidden from a visitor.
  - **chat**: `StartDirectChat` had no mandate gate at all, so a visitor could
    press "message the seller" and collect a 401 — a refusal delivered at the one
    moment it is useless. The axis is now the first arm of its `firstBlock`, read
    through core's `MandateSource` seam. `member` may write; `guest`/`anonymous`
    are told to sign in; `asking` says we are still asking. `unavailable` stays
    AVAILABLE on purpose: that is what core answers outside a `<MandateProvider>`
    too, and a host that never wired the axis must not lose its button — "we
    could not ask" is not "you may not". This raises chat-react's `@stapel/core`
    floor to `>=0.15.0`, where `useMandate`/`matchMandate` shipped.

  The link's LABEL is each pair's own (`listings.card.sign_in`,
  `reviews.form.sign_in`, `chat.start.sign_in`), in all three locales — core
  floors `en` and `ru`, and these pairs also ship `es`.

## 0.2.0

### Minor Changes

- fcc9f1e: Two axes, both on screen — the storefront's long pole

  `@stapel/listings-react` is the pair for stapel-listings: the listing page, the
  submission flow, the seller's dashboard, and favourites.

  The module has two independent state axes and 0.5.0 made them genuinely
  diverge. `status` decides whether anyone can see a listing and nothing else
  does; `moderation_status` decides nothing about that. Editing a LIVE listing
  keeps `status: published` and moves only the moderation axis, so "published,
  and we are reviewing your changes" is a real state — one a dashboard that
  derived either field from the other could not say, because it would either
  hide a listing buyers are reading or never tell its owner their edit is being
  screened. `model/status.ts` produces both halves of the sentence from both
  fields, once; the 9 × 4 table is asserted.

  A publish refusal is per-field and arrives in an unusual envelope: an invalid
  draft comes back as a BARE `ValidationBatchResult`, while a promotion that
  fails afterwards comes back as the ordinary one. `publishRefusal` branches on
  the body rather than the status, and `featureErrorsBySlug` adds the `field`
  the fleet's routing convention reads — so "this box is wrong" never degrades
  into "something is wrong".

  Three contracts meet on the composer and none of them is an import. L2 pairs do
  not import each other, so the gallery arrives as a two-member structural bag
  (`@stapel/cdn-react`'s `refs` IS `images_draft`; its `settled` is the submit
  gate), the category schema as a plain `FeatureDef[]`, and a stored CDN
  reference through a host-supplied resolver — because no contract in this fleet
  resolves a stranger's reference, and inventing `${cdnBase}/${ref}` would be
  writing a contract nobody agreed to. `@stapel/attributes-react` is a real
  dependency; it is L0, and it owns the editors, the mirror and the formatter.

  Four things the pair says out loud rather than papering over:

  - **there is no owner-scoped list endpoint.** `GET /listings/` answers
    `published()` and takes no owner parameter, so a seller's drafts are
    unreachable. The counters are real and are shown; the rows come from an
    injected source, and with none the dashboard reports a NAMED failure instead
    of an empty grid;
  - **no read returns the `*_draft` twin**, so an abandoned draft reopens empty
    and the composer says so. Editing a live listing is unaffected — the
    published half IS the listing;
  - **`PUT`/`PATCH` skip the ownership check** that every other owner operation
    in the module performs, so they are absent from `ListingsApi`;
    `save-draft` does the same write with the check;
  - **`GET /{pk}/` has no `published()` filter**, so a draft answers 200 to
    anyone with the id. The pane reports it instead of dressing a draft up as a
    shop page.

  Also here: the card another pair renders (badges formatted from the stored DAO
  projection, so a grid of forty costs one query and no category read); a soft
  delete that reads as "this listing was removed" rather than as a typo, using
  the AllowAny status probe that still answers for it; favourites (owner verdict
  F7) with the heart blocked-and-explained for a visitor rather than hidden; and
  ru/es carrying the UI copy, not only the error keys, because the storefront is
  ru-first and a half-translated submission form is visible immediately.

  Generated against stapel-listings **0.6.1** — the release that fixed
  `FeatureDto`/`FeatureDao`'s `discriminator.mapping` from one bogus `"null"`
  entry to the ten type slugs, which is what makes the generated union usable as
  the wire type at all.
