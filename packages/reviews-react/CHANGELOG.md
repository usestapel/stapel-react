# @stapel/reviews-react

## 0.9.2

### Patch Changes

- ef81c72: Star rows keep their own spacing inside antd Typography. `<RatingBadge>`, the
  review list, the review form and the moderation queue take back the list margin,
  padding and marker that Typography gives every `<ul>` and `<li>` under it, so a
  rating in a caption or in a person's second line draws as it does anywhere else.
  The gap between stars stays the theme's, and a star row outside Typography is
  not affected. A host rule that zeroes the margin and padding of
  `.ant-rate-star` for this reason can be removed.

  Known limits: not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own.

## 0.9.1

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.9.0

### Minor Changes

- 90f23b5: Contract pin to stapel-reviews 0.8.0. The reply composer reads the reply door's own refusal, `error.403.reviews_cannot_respond` (the target type's `can_respond` callback, or the stamped owner), as "not the owner" (`isRespondForbidden`); `canRespond` now mirrors that callback. A self-review refusal (`error.403.reviews_self_review`) is a named gate reason on the review form (`selfReview`, `isSelfReview`). Both codes arrive translated in en, ru and es from the backend catalogue.

## 0.8.4

### Patch Changes

- 1e7e718: `<RatingBadge>`'s stars round to the nearest half, never down.

  A 4.8 rating drew four and a half stars: antd's `<Rate allowHalf>` floors to
  the half beneath the value, so the fifth star was half filled under a number
  that said 4.8. The badge was handing `<Rate>` the raw display average.

  `starBreakdown` has always stated this module's own rule — a remainder of a
  quarter or more is a half star, three quarters or more a whole one — and the
  badge now quantises through it before antd sees the value. The number beside
  the glyphs and the line a screen reader speaks are unchanged: the glyphs are
  the approximation, never the number.

## 0.8.3

### Patch Changes

- 4b2323b: The rating badge reads number-first, like the reference

  0.8.2 drew the glyphs before the number at every rung. The reference writes
  "4.3 \*", and the owner ruled for that form: score, stars, dot, count — and the
  same order at every rung, so a card that resizes never reshuffles the badge
  under the eye. Only the glyph count and the length of the words change as the
  column narrows.

## 0.8.2

### Patch Changes

- bbb8454: `RatingBadge` never truncates a word — it drops whole facts instead

  0.8.1 made the badge one line by letting the review count shrink with a
  `text-overflow: ellipsis`. On a narrow card that produced a count cut in the
  middle of a word ("6 revi…"), which reads as a rendering failure rather than as
  a shorter sentence.

  The count no longer shrinks and carries no ellipsis. The badge measures its own
  box (`useElementWidth`, the fleet's one element-width measurement) and walks a
  stated order of sacrifice, each rung a form somebody would write by hand:

  1. `full` — `***** 4.3 out of 5 · 6 reviews`
  2. `no-scale` — drops "out of 5"; a five-star row already says what the scale is
  3. `one-star` — collapses the row to the single glyph that means "this is a rating"
  4. `short-count` — a real abbreviation from the dictionary (`reviews.rating.count_short`, "6 rev.")
  5. `score-only` — the number, which is the last fact to go

  New i18n: `reviews.rating.value_bare` (the score without its scale, so a locale
  owns its decimal mark) and the `reviews.rating.count_short` plural family, in
  en/ru/es.

  Every fact the ladder takes off the screen stays in the accessibility tree: the
  visible parts are `aria-hidden` and the row carries one visually-hidden sentence
  with both numbers in full, so a collapsed badge never announces "1 star".

  `pickRatingFit`, `estimateRatingWidth`, `ratingFitShape`, `RATING_FIT_LADDER`
  and `RATING_FIT_METRICS` are exported from `/default` for hosts that compose
  their own rating line and want it to degrade the same way.

## 0.8.1

### Patch Changes

- `<RatingBadge>` is one line, and the stars are not what gives way.

  The badge was a `wrap`ping row of three equal children, which is a layout with
  no opinion: whatever ran out of room first broke. On a client storefront's feed
  card at 390 CSS px that was the stars — the row folded into three rows of
  glyphs with the score and the count on lines of their own, and one rating stood
  196px tall; at 320px it was 356px.

  The row now states its priority. The stars never shrink and never wrap
  (`flex: 0 0 auto`), and they are drawn at the dictionary's icon step
  (`fontSize.md`, 16px) rather than at whatever the phone theme's touch pitch
  gives a control nobody can tick. The score («4 of 5») is rigid too. The review
  count is the only item that gives way — `flex: 0 1 auto`, `min-inline-size: 0`
  and an ellipsis — and a middot separates it from the score so the three facts
  read as one sentence. The row and its wrapper can be narrower than their
  content, so the badge can no longer push a card open.

  New test ids on the drawn arm: `reviews-rating-line`, `reviews-rating-score`,
  `reviews-rating-dot`, `reviews-rating-count`.

## 0.8.0

### Minor Changes

- cdb9f24: A seller's reviews, not only their number — and the module's own words for its
  refusals. Pinned to stapel-reviews **v0.7.0**.

  **The list has a second addressing.** `GET /reviews` takes `owner_key`
  INSTEAD of the `(target_type, target_key)` pair: every review of everything one
  owner owns, newest first, over the same `-created_at` anchor pagination and the
  same rows. `useOwnerReviews(ownerKey, { targetType? })` is the hook,
  `<ReviewListPanel owner={{ownerKey, targetType?}}>` and
  `<ReviewsPanel owner={…}>` the skins, `<ReviewOwnerList>` the headless half.
  The seller page's reviews tab is therefore one request per page — until now a
  seller-wide RATING could be read (`useOwnerAggregates`, 0.6.0) and the reviews
  it was computed from could not, so the only way to show them was one
  target-addressed list per listing, an N+1 this pair refused to ship.

  **Exactly one addressing, enforced by the compiler.** Naming both axes is the
  new `error.400.reviews_ambiguous_addressing`, so `owner` and `target` are a
  union whose unused arm is typed `never` (`ReviewListParams.ownerKey`,
  `ReviewOwnerListParams.targetKey`): `<ReviewListPanel owner={…} target={…}>`
  does not compile, and a refusal a host could earn by writing one extra prop
  stays unreachable from a typed caller. `targetType` inside `owner` NARROWS the
  list to one kind of target; it does not address anything.
  `isAmbiguousAddressing` / `REVIEWS_ERROR_AMBIGUOUS_ADDRESSING` name the refusal
  for the hand-built-request case that remains.

  **One row renderer, both addressings.** Each row carries its own
  `target_type`/`target_key`, so the reply composer under a row is addressed from
  the ROW rather than from the pane — which is what lets the owner axis be a prop
  instead of a second panel. `<ReviewsPanel owner={…}>` is the list and nothing
  else: no rating line (that endpoint takes one target), no write form (a review
  is written about a target and this address names none), no moderation queue
  (`can_moderate` answers about one target). `reviews.list.empty_owner` is its
  own sentence in all three locales, not the target arm's reworded — "be the
  first to say how it went" is an invitation nobody can accept here, and an owner
  nobody has reviewed is indistinguishable on the wire from a deployment that
  registers no `owner_key_for` resolver, so the empty state claims nothing about
  the cause.

  **The refusals come from their owner.** stapel-reviews 0.7.0 ships
  `translations/errors.ru.json` and `errors.es.json` for all twelve codes it
  owns — codes that had no upstream text in any language. `gen:errors` reads the
  module's own catalogue instead of standing stapel-core's in for it,
  `stapel_reviews` leaves `ERRORS_LOCALE_EXEMPT_OWNERS`, both locale bundles
  become complete `Record`s rather than `Partial`s, and the eleven hand-authored
  duplicates in `src/i18n/{ru,es}.ts` are DELETED rather than kept beside the
  generated ones: a key with two sources drifts and neither file could say which
  of the two a screen had shown. `test/i18n.test.ts` gates the deletion over the
  FILE, because a key-set check stays green with a duplicate back in place. (The
  stapel-listings / stapel-categories precedent.)

## 0.7.2

### Patch Changes

- `<ReviewsPanel emptyState>` — the empty-arm slot reaches the component hosts actually mount.

  `<ReviewListPanel>` has taken `emptyState` (a node replaces the pair's "no reviews yet" state, `null` draws nothing at all) since the storefront's seller card ended up saying the same sentence twice. A listing page mounts `<ReviewsPanel>`, not the list panel inside it, so the slot was out of reach there and the host went back to hiding `reviews-list-empty` with a CSS rule — a pair rendering something its host cannot decline, which is the defect the slot exists to end. The prop is now declared on the panel and forwarded verbatim, with the three cases intact: absent keeps the pair's own state, a node replaces it, `null` renders nothing.

## 0.7.1

### Patch Changes

- 94ded40: `<ReviewListPanel emptyState>` — the empty arm is a slot, and `null` is one of its answers

  "No reviews yet" is right for a reviews page and wrong inside a card that has
  already said the same thing in its own words. Measured on a live storefront:
  two empty states forty pixels apart, hidden by a host stylesheet rule aimed at
  our test id. `emptyState` now takes a node, or an explicit `null` to render
  nothing; absent keeps the pair's own state, so nothing changes for existing
  hosts. The three cases are distinguished by identity rather than truthiness —
  a nullish slot would have fallen back to the substrate's default.

## 0.7.0

### Minor Changes

- ddaaed6: New hook `useOwnerAggregates(ownerKeys, { targetType? })`, backed by
  stapel-reviews 0.6.0's `POST /reviews/aggregates/by-owner`: batch-reads the
  rating of up to 100 sellers (or whatever a deployment's `owner_key_for`
  resolver names) in one cached, transparently-chunked request. The query key
  is the distinct, sorted set of owner keys — reordering or duplicating the
  input never refetches — and an empty key set makes no request at all.

  This is a real, if partial, answer to the gap this pair's own docs used to
  record as unfillable without a host composite: where a deployment resolves
  `owner_key_for` for a target type, a page can now fetch every visible
  seller's roll-up in one call and feed each entry straight into
  `<ReviewAggregate aggregate={…}>` — same two field names, same
  `source: "supplied"`, no per-card request. The composite path
  (`shop.listing_review_summary`) still exists and is still needed for any
  deployment that has not wired the resolver.

  New error `error.400.reviews_too_many_owner_keys` (`isTooManyOwnerKeys`,
  `{max}`) — unreachable through the hook itself, since it chunks at the
  backend's own ceiling, but reachable by a direct `ReviewsApi.aggregatesByOwner`
  caller that builds its own request.

  Regenerated against stapel-reviews 0.6.1 (a same-day docs-only fix on top of
  0.6.0 — the endpoint's path follows the module's own URL style).

## 0.6.0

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

## 0.5.0

### Minor Changes

- 456b30a: The one interaction becomes a control, and a refused pane says so once.

  **NC-GATEDNOISE.** `moderation-queue--not-a-moderator` rendered the full
  moderation UI to a non-moderator: a live Reason input per row, two disabled
  verdicts per row, and the same refusal sentence six times in three rows. The
  queue is now wrapped in the substrate's `PaneGate`: not being a moderator is a
  fact about the VIEWER, so it is stated once and nothing that invites an act the
  viewer may not perform is drawn at all. When the pane IS available, identical
  per-control reasons pool into one footnote the controls point at.

  The reply composer gets the same treatment through a new `canWrite` gate on the
  `ReviewResponseForm` bag — everything about the viewer and the review, with the
  "you have not typed anything yet" check left to `canSubmit`. `seller-s-reply--
not-the-owner` was a live-looking textarea over a switched-off Send with the
  refusal as a 12px caption; it is one sentence now, with the sign-in door beside
  it when that is the reason.

  **The star row.** The package's single interaction shipped at ~22px glyph on a
  ~33px pitch. The substrate's phone branch now gives `Rate` the touch floor; this
  pair adds the measure that makes a 1–10 scale wrap 5 + 5 instead of a ragged
  8 + 2, and a caption that says what the ends of the scale mean — a row of stars
  alone says neither.

  **NC-THEMESCOPE.** `SignInLink` shipped no `SkinTheme` of its own, so the only
  door on three screens kept antd's LIGHT tokens under `data-theme="dark"` and
  rendered dark grey on near-black. It self-themes now, and gains
  `variant="primary"`: on a blocked review form, signing in is the only thing left
  to do, and it was a 24px text link trailing a sentence with no punctuation
  between them.

  Also: one `StatusTag` family per moderation state instead of four chip
  treatments; `reviews.status.unknown` stops printing the server's own token
  ("Unknown state: quarantined") at a moderator; the scope notice loses three
  lines of spec prose; "Show more" and "That is all of them" no longer render
  under an empty list; and a moderation row's Reason field is one line instead of
  a label, an input and a hint repeated per row.

## 0.4.0

### Minor Changes

- 80617e9: The moderation queue and the seller's reply exist on a screen. The default
  skins are the product, so they are now in the showcase.

  stapel-reviews has shipped `POST {id}/moderate` and `POST {id}/response` since
  0.1 — a hide/publish verdict with an emitted fact, and the target owner's
  single reply. This pair documented their absence as a scoped boundary ("they
  belong to consoles this pair does not ship"), and the fleet consequence was
  that no user anywhere could reach either: the backend shipped, the console did
  not. Both are wired now, and the argument for omitting them turns out to be the
  argument for including them — the `can_moderate` callback is **fail-closed**, so
  the server is the authority and a mis-offered control costs a 403, not a leak.
  What the client owes is the other half: the control is never offered blindly,
  and where the host has not armed it, it renders switched off **with its reason
  beside it** rather than removed. A seller whose ownership callback is mis-wired
  now sees a bug report instead of a page that quietly has no reply button.

  - **`ReviewModerationPanel`** — the queue. Every row badged with the state it is
    in, both verdicts gated on where that row stands (re-applying a state is an
    upstream no-op that answers 200, so "Already hidden" is said _before_ the
    click instead of a button that appears to do nothing), a moderation reason
    that rides into the fact and is shown to nobody, and a confirmation on hide
    because hiding also removes the review from the rating — a bottom sheet on a
    phone via `SkinConfirm`, never a `Popconfirm`.
  - **`ReviewResponseComposer`** — the reply, shown and written by the same
    component, because on the page they are one thing. The one-shot rule is
    stated while the box is still empty: the module stores at most one `Response`
    and ships no endpoint that edits or deletes it, so a composer that discovered
    that afterwards would be a text box that silently turns out to have been the
    last word. An empty reply is blocked client-side — `RespondRequest.body`
    defaults to `""`, so the server would store a blank reply and then refuse
    forever to replace it.
  - **`include: "all"` stops lying by omission.** The view narrows a
    non-moderator's request to published-only with no error and no marker in the
    body, so a host that passed the prop to the wrong viewer got a quietly
    incomplete list. `ReviewListBag.scope` now separates what was _requested_
    from what can be _vouched for_ — `granted: "all"` only when a non-published
    row is actually on screen, which is proof — and the skin prints the sentence
    when nothing proves the grant.
  - **Reviews have dates.** `renderDate` was a slot, and the result was a review
    list with no dates in it anywhere the host had not written a formatter. The
    pair ships a short absolute date in the reader's locale
    (`formatReviewDate` / `useReviewDateFormat`); the slot survives on top for a
    host that wants relative time.
  - **The count is a plural.** `reviews.rating.count` was one flat string, so
    English said "1 reviews" and Russian dodged it by putting the numeral last.
    It is a CLDR family now (`REVIEWS_I18N_PLURALS`, through core's `tPlural`),
    with the paucal Russian actually needs.
  - **On the shared substrate.** The pair's own `theme.tsx` and `ErrorAlert.tsx`
    are deleted in favour of `@stapel/tokens-antd/skin`'s `SkinTheme`,
    `ErrorAlert`, `EmptyState`, `LoadList`/`LoadBoundary`, `GatedButton` and
    `SkinConfirm` — so the reactive-mode fix, the 44px phone control height and
    the designed empty state arrive here instead of being re-decided. Zero
    hardcoded dimensions; every gate reason is visible text with the control's
    `aria-describedby` pointing at it, never a tooltip on a control that cannot
    fire one.
  - **The showcase renders the product.** All seven `/default` exports have a
    skin demo at phone _and_ desktop with distinct seeded states; the debug
    harness (`DemoCard`, `StepBadge`) that rendered a state dump in place of
    every screen is deleted, and demo fixtures carry prose instead of i18n keys
    that used to print as the text of a review.

  **Breaking (pre-1.0 minor):** `ReviewsSkinTheme` and this pair's `ErrorAlert`
  are no longer exported from `./default` — import `SkinTheme` / `ErrorAlert`
  from `@stapel/tokens-antd/skin`. `REVIEWS_I18N_KEYS.ratingCount` moved to
  `REVIEWS_I18N_PLURALS.ratingCount` and is resolved with `tPlural`, not `t`.
  Peer floors rise to `@stapel/core >=0.18.0` and `@stapel/tokens-antd >=0.6.0`.

## 0.3.2

### Patch Changes

- d778c54: The rating's absence and the review list's absence are no longer the same
  sentence.

  `reviews.rating.none` and `reviews.list.empty` both read "No reviews yet" in
  every catalogue, and both render on any page that mounts the aggregate above
  the list — a client storefront's listing page printed the identical words
  twice, forty pixels apart, which reads as a rendering bug rather than as two
  facts. The aggregate now says "No rating yet" / «Оценок пока нет» /
  "Todavía no hay valoración".

## 0.3.1

### Patch Changes

- The floor states what the imports already require: `@stapel/core >=0.16.0`

  `SignInCta` and `SignInCtaProp` first shipped in `@stapel/core@0.16.0`, and
  this package has imported them since. The declared peer floor still said
  `>=0.15.0`, which npm would have honoured — installing a core with no such
  exports, and failing the host's typecheck on symbols this package's own
  `.d.ts` references.

## 0.3.0

### Minor Changes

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

- 23eeaff: New pair: `@stapel/reviews-react` — ratings and reviews of an opaque
  `(target_type, target_key)`, with the four lies the contract makes easy
  refused once, here, instead of being rediscovered per host.

  - **A zero average is not a zero rating.** `GET /reviews/aggregate` answers
    `{"avg": 0.0, "count": 0}` for a target nobody has rated, and its own schema
    says so. `ratingSummary()` reports `rated: false` there — and has no `avg` on
    that branch of the type — so a star row cannot be drawn from it. Same class
    as `data ?? []`: a number that was never measured, displayed as if it had
    been measured and found to be the worst possible score.
  - **"You have already reviewed this" is a 400.** It is
    `error.400.reviews_duplicate_review`, while the module's ONLY 409
    (`error.409.reviews_already_responded`) is about the seller's reply — so a
    form branching on the status misses the first and mishandles the second.
    Every refusal here is read by CODE. The optimistic pre-check
    (`findOwnReview`) exists and its hole is written down: the list is
    published-only, so under pre-moderation the author's own pending review is
    invisible to its author and the server is the one that says no.
  - **A guest reads the reviews; only the write asks them to sign in.** Both
    reads are anonymous (`IsAuthenticatedOrReadOnly` on the list class — GET
    open, POST still needs an author to attribute the review to — and `AllowAny`
    on the aggregate, both throttled from the module's own settings). So
    `signInRequired` lives on the form bag alone, where a 401 is still the honest
    answer, and an empty list means what it says to everybody. Nothing new became
    visible to a guest: both endpoints were already published-only for a
    non-moderator.
  - **A review that is not published says so.** `pending` / `hidden` rows carry a
    badge, a status this build does not know is named rather than rendered as an
    ordinary review, and the submit outcome reports the created row's status so a
    pre-moderating deployment can say "it will appear once checked".

  The list envelope comes from codegen. `GET /reviews` returns core's
  `AnchorPagination` envelope and always did, but `ReviewListCreateView`
  instantiates its paginator inside `get()` instead of declaring a
  `pagination_class`, so drf-spectacular used to render the response as a bare
  array and its `anchor`/`limit`/`direction` parameters not at all.
  stapel-reviews 0.3.0 declares both (`components/ReviewPage`, and `direction`
  with an enum), so `ReviewPage`, `ReviewListParams` and `ReviewAnchorDirection`
  are projections of the generated schema rather than copies this package
  maintains.

  The seller-level rating is a DISPLAY, not a fetch: reviews target the seller
  for a specific listing, so a seller's rating is a roll-up the module cannot
  compute (one `(target_type, target_key)` per call) and the shop composite can
  (`shop.listing_review_summary` → `{avg, count}`, the owner's field names on
  purpose). `<RatingBadge aggregate={…}>` renders those two numbers with no
  request; publishing them over HTTP is the composite's job and is recorded as an
  open gap rather than faked with an N+1 loop.

  Surface: `createReviewsRuntime`/`ReviewsProvider`, three read/write hooks, the
  pure `rating`/`list`/`refusals` readers, three headless bags, and an opt-in
  `./default` antd skin (`ReviewsPanel`, `ReviewListPanel`, `ReviewFormCard`,
  `RatingBadge`). en/ru/es, with the 9 module-owned error keys authored by the
  pair because stapel-reviews ships no `translations/`. Pinned to stapel-reviews
  0.3.0 (`>=0.3 <0.4`).

  Not in scope, and not by omission: `POST {id}/moderate` and
  `POST {id}/response` are both gated on the fail-closed `can_moderate` callback
  and belong to a moderator console and a seller console; the reply is displayed
  and the button to write one does not exist rather than existing switched off.
  No nav manifest either — the pair renders inside somebody else's route.
  `manifest.json` still lists the whole contract.
