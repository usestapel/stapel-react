# @stapel/profiles-react

## 0.27.3

### Patch Changes

- 8860038: Regenerated from stapel-profiles 0.24.0: new error code `error.403.delegation_scope`; the published backend contract range is now `>=0.24 <0.25`.

## 0.27.2

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.27.1

### Patch Changes

- Pin restamp to the GDPR-owner releases — stapel-docs 0.10.0 and
  stapel-profiles 0.22.0. Migrations and a core floor upstream; the contracts are
  byte-identical apart from the declared range, so the only change here is the
  manifest and `llms.txt` saying which backend range these pairs are built
  against.

## 0.27.0

### Minor Changes

- A public profile may have no avatar image and no creation time.

  stapel-profiles 0.21.1 types `ProfilePublic.avatar_image` and
  `ProfilePublicResponse.created_at` nullable. Neither is new behaviour — a
  profile with no avatar and a row with no creation time could always arrive —
  so this is the schema catching up with the answer, and a consumer that read
  either field as always-present was reading a type that was not true.
  `ProfilePublic.display_name` also widens from 35 to 80 characters, and the
  pair announces the 0.21 contract.

## 0.26.3

### Patch Changes

- 1e7e718: `<PersonRow>`'s name is allowed to give way, so its ellipsis can fire.

  A client storefront's listing page drew a shop's long display name straight
  through the seller panel's right edge, clipped by the panel border — no
  ellipsis, no wrap. The name already asked antd for an ellipsis, and antd's
  ellipsis span is `max-width: 100%` of its parent; the parent is a flex item —
  the anchor the row wraps the name in — whose default `min-width: auto` refuses
  to shrink below its content. "100%" was therefore 100% of a box that never
  gave way.

  The name text and the link around it now both carry `min-inline-size: 0` and
  `max-inline-size: 100%`, so neither end of the line is the rigid one. Nothing
  is lost to the cut: a CSS ellipsis truncates the paint, never the text, and
  the whole name stays in the DOM and in the accessibility tree.

## 0.26.2

### Patch Changes

- 6cdbd83: The tenure line says "since", in Russian too — the month is declined through `Intl`'s own data.

  `<MemberSince/>` rendered «Дата регистрации: сентябрь 2026 г.» — a label and a
  colon where every other locale gets a preposition. The recorded reason was that
  `Intl` writes a bare month-and-year in the NOMINATIVE case, that Russian "since
  <month>" governs the GENITIVE, and that a pair cannot hand-keep a twelve-word
  declension table for one caption.

  The table was never needed. `Intl` knows both cases already; it just does not
  offer the genitive for a month-and-year, because in THAT phrase the month is the
  subject. Ask the same formatter for a month-day-year and the month becomes a
  modifier, so the locale's own CLDR data declines it:

  ```
  {month:"long", year:"numeric"}                        -> "sentyabr 2026 g."  (nominative)
  {day:"numeric", month:"long", year:"numeric"}
    .formatToParts()               -> [… {month:"sentyabrya"} …]               (genitive)
  ```

  The day is requested ONLY to put the month in that grammatical position; it is
  never printed. So `profiles.public.member_since` is now «На сайте с {date}» in
  ru, and a translator writing any future locale can phrase the key the way the
  language actually phrases it rather than working around a nominative month.

  **It is a REBUILD of the locale's phrase, not a `{month} {year}` of our own,**
  and that distinction is the whole safety of it. Reading the two parts out and
  joining them with a space is the obvious version and it is wrong in most of the
  world: Spanish joins them with a word (`marzo de 2024`), Russian carries a
  trailing abbreviation for "year" behind a narrow no-break space, and Japanese
  puts the year first with no month NAME at all. What ships renders the NOMINATIVE
  phrase's own parts with only the `month` part swapped for the declined word, so
  every one of those patterns survives untouched. For a language with no
  nominative/genitive split the swap is a no-op by construction — English reads
  `September` in both shapes and gets back the identical string.

  The locale is the ENGINE's throughout, via `useFormat()`. `toLocaleDateString`
  and a bare `new Intl.DateTimeFormat(undefined, …)` read the BROWSER's
  preference, which is how a product whose user switched to `ru` in the app keeps
  rendering English months beside Russian sentences.

  A tag the runtime refuses (`en_US` — an underscore is a `RangeError` to `Intl`,
  and tags reach a host from config, a URL segment and a stored preference alike),
  or a shape whose parts carry no `month`, falls back to the whole nominative
  phrase this component rendered before — never a half sentence with the date
  missing out of it. An absent or unreadable `created_at` still renders nothing at
  all, and the `testId` contract is unchanged.

## 0.26.1

### Patch Changes

- c8a1302: The identity disc gets an edge, so it reads as a disc rather than as two letters floating beside a name.

  The disc is 1.04:1 against a pale page at its worst — a pale tint on a pale
  ground has almost no luminance contrast, which the module said out loud when it
  shipped and declined to paper over. The initials carry the identity at 8.4:1;
  what was missing is the boundary that makes the thing an avatar.

  `IdentityTint` now carries a third colour, `border` — the family's own
  {@link IDENTITY_TINT_EDGE_SHADE} (shade 4), between the disc (2) and the ink
  (10): a border darker than the letters reads as a ring somebody drew on
  purpose, and one lighter than the disc is invisible by construction.

  **It is a hairline, not a ring, and the measurement says why.** Against the
  page, worst family of thirteen, both algorithms: shade 4 is 1.13:1 light /
  1.42:1 dark, shade 5 is 1.21 / 1.76, shade 6 is 1.38 / 2.23, shade 7 is 2.08 /
  3.46. None is a 3:1 boundary — and that is the wrong bar rather than a failure
  here, because the design system's OWN hairlines measure 1.14 / 1.40
  (`colorBorderSecondary`) and 1.41 / 1.83 (`colorBorder`) against the same
  ground. Shade 4 is exactly the weight of a normal border in this system. Shade
  7 would clear 3:1 in the dark algorithm only, and draws an outlined badge.

  **It costs no geometry**, which is the other reason it is safe to add
  everywhere at once: antd's `<Avatar>` already reserves `border: 1px solid
transparent` and sizes itself `box-sizing: border-box`. Measured in headless
  Chromium over 26 rendered discs in both themes, every box is still exactly
  40x40 or 72x72, the border computes to 1px, and the initials still fit and sit
  centred on both axes in all 26 — with the ink-on-disc ratio unchanged at 9.27:1
  light and 10.44:1 dark for those keys.

  Both surfaces that draw a person read the same third colour, so the seller
  line, the seller page, the listing page's seller block and the chat inbox grow
  the same edge in one release.

## 0.26.0

### Minor Changes

- 97232e6: A person with no photograph gets their initials on a deterministic tinted disc, legible in both themes.

  Every avatar on the live stand was a gradient blob with no face and no letters.
  That was NOT this package's defect and the investigation is worth recording:
  each seeded profile carried a real `avatar_image` pointing at a flat gradient
  PNG on the CDN, so `<PersonAvatar>` was drawing the photograph it was given,
  correctly. With that seed cleared, the no-photo arm is what a visitor actually
  sees — and what it drew was antd's untinted default: white on `rgba(0,0,0,0.25)`,
  which composited against a light page is **1.84:1**, a contrast failure rather
  than merely a plain disc.

  It now draws the fleet's own `useIdentityTint` (`@stapel/tokens-antd/skin`), so
  the seller line on a card, the seller page and the listing page's seller block
  all come right at once and agree with the chat inbox about what colour a given
  person is. The key is the profile's `user_id`, so a rename does not repaint
  somebody; `tintKey` is there for a surface holding a better key than the profile
  read has answered with yet. A profile that HAS a photograph is untouched.

  **Both colours are written on the avatar node, out of one call.** antd's
  `<Avatar>` paints its own background and its own text colour from its component
  tokens, so a disc that stated only the background would be a chosen colour
  against a derived one — which is how a 4.5:1 claim renders at 3.6:1.

  Measured in headless Chromium on the rendered DOM, both operands read as
  COMPUTED styles off the live nodes — `backgroundColor` from the `.ant-avatar`
  element and `color` from the separate `.ant-avatar-string` element inside it,
  never from a token — over 13 people × 2 sizes (40px and 72px) × both themes:
  **worst 8.40:1 in light, 10.33:1 in dark**, every disc opaque so nothing had to
  be composited, and the initials fitting and centred on both axes at both sizes
  in all 26 cases.

## 0.25.1

### Patch Changes

- df257aa: `<PersonRow trailing>`: the qualifier slot may SHRINK.

  The trailing slot was `flex-shrink: 0`, so whatever a host put in it kept its
  widest measure and the ROW grew instead. A rating badge that wraps its own
  stars, score and count was therefore never handed a width narrow enough to
  wrap in: a six-width walk of a client storefront measured the seller line at
  575 CSS px inside a 360px viewport, and a review count cut mid-word at 768.

  The slot is now `flex: 0 1 auto` with `min-inline-size: 0` — it asks for its
  content's width and gives it back under pressure, down to zero, with the lead
  beside it keeping its own `min-width: 0`. What happens inside is the trailing
  node's own business (wrap, ellipsis, clip), and it can only choose once it is
  told how much room there is.

## 0.25.0

### Minor Changes

- `<RevealPhoneButton>`: the container says how loud it is, and the revealed
  number keeps one line.

  **`emphasis`** — `"primary"` (the default, so nothing moves for a host that
  never asks) or `"secondary"`, mapped onto the pair's `GatedButton` as antd's
  own `type="primary"` against its own `color="default" variant="filled"` pair.
  This control stands beside "message the seller" on nearly every surface that
  mounts it, and a row with two filled primaries is one decision drawn twice —
  but WHICH of the two carries the brand's fill is the container's call, not the
  pair's. Until now a host had exactly one way to say it: registering a `Button`
  in `@stapel/tokens-antd`'s component registry around this control alone, which
  is a skin registration made for a prop that did not exist (a client fleet's
  storefront carried that workaround and asked for this). The tinted arm is
  antd's answer at the same control height, radius and brand swap, so it is not
  a fill of
  anybody's invention. The pair renders no door of its own — `renderDoor()` is
  the host's — so a host draws its door in the emphasis it asked this control
  for.

  **The revealed row is one line.** The number replaces the button IN the
  button's own box, and that box is routinely a phone's contact dock or a ~300px
  buy column on a 1440px desktop. A label, a number and a worded copy button do
  not fit such a box, so the row used to wrap and the dock grew taller the moment
  the number arrived — the page moving under the person who had just pressed the
  button. Now: the row never wraps, the copy control is icon-only (the words are
  its `aria-label`), and the number's LABEL is dropped from the visible line
  below the new, exported `CONTACT_REVEAL_LABEL_MIN_WIDTH` (416 — 26rem), where
  it survives on the `tel:` link's `aria-label` and `title`. The width is the
  ROW's own, measured, never the viewport's: the desktop's buy column is narrower
  than the phone's dock, which is exactly the case a media query gets wrong.

## 0.24.0

### Minor Changes

- ae52969: A seller's phone number: managed by its owner, handed over on purpose.

  stapel-profiles 0.20 gave this pair a `contacts` submodule, and it is two
  audiences rather than one feature.

  **The owner** — `useContacts()` and `<ContactsManager/>`: add a number, prove
  it by SMS, say who may be handed it (`members` / `verified` / `nobody`), switch
  it off without deleting it, delete it, and read the hand-over counters (ever /
  24h / 7d). Three things in that screen are deliberate. A number is MASKED to
  its last two digits until its owner asks to see it — a contacts screen is
  opened in public and read over a shoulder, and the last two digits are enough
  to tell two of your own numbers apart. An unverified number SAYS so, because
  nothing else on the row does and a number that silently reaches nobody is the
  defect the line exists to prevent. And the policy picker is built from the
  `policies` vocabulary `GET /contacts` sends, not from three hardcoded strings:
  a deployment that narrowed `STAPEL_PROFILES["CONTACTS"]["POLICIES"]` would
  otherwise offer options its own API refuses.

  **The viewer** — `useRevealContacts()` and `<RevealPhoneButton/>`: one button,
  one POST, and on a 200 the button IS the numbers, in place, as `tel:` links
  with a copy control each. The answer lives on the mutation object and nowhere
  else: no query key, `gcTime: 0`, nothing in storage, nothing in the URL. That
  is not caution for its own sake — every reveal is journalled for the owner and
  counted against the viewer's hourly budget, so a cached copy would be a
  hand-over nobody recorded, and a persisted QueryClient would carry a stranger's
  phone number to disk. A caller with no account (signed out OR a guest) gets 403
  `contacts_registration_required` and the host's `renderDoor()` is rendered
  beside the sentence — full registration, not a sign-in link, because the
  backend refuses guest sessions too. Over the budget, 429 `retry_after` arrives
  in seconds and is spoken in minutes.

  `hasPhone(profile)` reads the one bit a public profile carries — the bit a
  storefront draws the button from. It is viewer-independent by the backend's
  design and it is NOT a promise that a number will arrive; the policy on each
  number is applied by the reveal endpoint, whose answer may still be an empty
  list. `maskPhoneNumber(value)` is the mask the owner's screen uses, exported
  for a host that draws its own row.

  There is exactly ONE refusal branch for "you have no account", because the
  backend now has one: stapel-profiles 0.20.2 puts
  `error.403.contacts_registration_required` at the top level of the envelope for
  a guest session and a signed-out caller alike, and removes the seven 401
  declarations the contacts routes used to carry. A 401 arm here would be an arm
  that can never run, so there is none — and a test reads the generated schema to
  keep it that way.

  Copy in en/ru/es, demos for both halves (including the guest door and the
  budget sentence), a `profiles.contacts` nav entry (visible by default, because
  `<ProfileSettings/>` deliberately does not compose this screen), and the pin
  bumped to stapel-profiles v0.20.2 with the projections regenerated against it.

## 0.23.0

### Minor Changes

- 2de3357: The seller page is a person with sections, not one filtered list.

  `<SellerPage>` (`/default`) plus the router's half of it — `SELLER_TAB`,
  `SELLER_TABS`, `SELLER_DEFAULT_TAB`, `resolveSellerTab`, `sellerTabPath` — in
  the main entry.

  The closing-wave comparison inventory read `/u/<id>` as "functionally a
  pre-filtered search results page scoped to one seller": the inventory, and
  nothing else. No way to read what other buyers said, and nowhere for a seller
  to say anything about themselves. The reference classified's seller page is
  three sections. `<PublicProfilePage>` closed the identity half of that gap a
  wave ago; this is the frame the three sections hang in.

  **What the component owns, and what it refuses to.** The identity above, the
  section bar, the section bodies. Every body is a `ReactNode` the host hands
  in, because the three sections belong to three different pairs — the inventory
  is `@stapel/search-react` or `@stapel/listings-react`, the reviews are
  `@stapel/reviews-react`'s `<ReviewsPanel>`, the introduction is whatever the
  deployment has to say. A tab strip is not a reason for this pair to depend on
  three others. `identity` is a node for the same reason: a real storefront's
  seller header is a composite of this pair's profile read, reviews-react's
  owner roll-up and the host's own listing count.

  **The URL is the host's.** `activeTab` / `onTabChange`, the same contract
  `<PublicProfilePage userId>` uses — this pair carries no router. Uncontrolled
  is a real mode rather than a fallback: a host with no router passes no
  `activeTab` and the component keeps the section itself, while a host with one
  sees a tab that does not move if it forgets to write the address, instead of a
  page whose URL lies about what is on screen.

  **`resolveSellerTab` is why an address cannot produce an empty page.** Every
  value a router can hand in — `undefined` for the bare `/u/<id>`, `null`, `""`,
  a stale segment, a typo — resolves onto a section the page actually has, and
  onto the page's own first section when it does not have the fleet default. An
  unguarded `activeKey` draws three tabs over nothing, which is the failure this
  exists to make unreachable.

  **`sellerTabPath` keeps one address per document.** The default section is the
  inventory (somebody who arrives from a listing came to see the rest of what
  this person sells) and it gets NO segment: `/u/<id>` stays the canonical seller
  page, `/u/<id>/reviews` and `/u/<id>/overview` are the other two. A tab bar
  that rewrote the bare address to `/u/<id>/listings` on first click would split
  the page's history, its analytics and its share links in half; a host that
  still wants to accept `/u/<id>/listings` from an old link routes it and
  `resolveSellerTab` reads it as the same section.

  Three section names in en/ru/es, the Russian ones the reference's own. antd's
  `Tabs` carries the ARIA tab pattern; `test/sellerPage.test.tsx` asserts the
  arrow-key walk and `Home`+`Enter` rather than trusting the library, and 7 of
  its 17 assertions go red with the resolver and the default-section rule
  removed. `/default` 13 of 16 KB, main entry 7.1 of 12 — no budget change.

## 0.22.0

### Minor Changes

- 7187a61: Tenure on the public read, a face outside the row, and a name that is a heading.

  The contract pin moves to stapel-profiles v0.19.2, which puts `created_at` on
  both `ProfileResponse` and `ProfilePublicResponse` — the moment the PROFILE row
  was created, which is the tenure a seller page renders as "on the site since
  March 2024" and, until now, a second lookup away. Three gaps a storefront hit
  building on the pair close with it:

  - **`<PersonRow headingLevel={1|2|3|4}>`** — on a seller page the person's name
    is the subject of the document and this component drew it as a `<span>`, so a
    screen reader's heading list skipped straight past it. The prop changes the
    ELEMENT and nothing else: the heading inherits the row's font, carries no
    margin, and wraps the name's own link rather than sitting inside it. Omitted,
    the row is exactly what it was.
  - **`<PersonAvatar>`** is exported (it was private) with `PersonAvatarProps` —
    the backend's descriptor through `<Image>` when there is one, a monogram when
    there is not, never a broken `<img>`. Every host drawing a face outside a row
    (a chat gutter, a table cell, a facepile) was rewriting that decision.
  - **`profileAvatarImage(profile)`** narrows `avatar_image` to `@stapel/image`'s
    `StapelImage`, repairing the three places the generated DTO is wider than what
    `<Image>` consumes: a bare-string `source`, an OPTIONAL `variants`, and a
    bare-string `variants[].branch`. Call sites used to write `as StapelImage`,
    which asserts all three away without checking any; the two inside this package
    now go through the narrowing instead.
  - **`<MemberSince created_at>`** renders the tenure as one quiet line — a month
    and a year at the app's locale through core's `useFormat`, never the raw ISO
    instant and never a day — and renders nothing at all when the deployment's
    profile carries no creation time. `<PublicProfilePage/>` shows it beside the
    counts. The Russian string states the fact rather than saying "since": `Intl`
    writes the month in the nominative case and a Russian "since <month>" governs
    the genitive, so the phrasing moves rather than the formatter.

## 0.21.4

### Patch Changes

- ab0e7a7: profiles: a person's name as a page heading, with the heading's height reserved while the read is in flight (D453)

  Measured on the stand: a seller page held a plain 24px line of muted loading
  text above the results, and when the profile landed — 537ms after first paint —
  that line was replaced by an `h4` with antd's heading margins, **86px in the same
  slot**. The 46px difference pushed the line under it and the whole results grid
  down the page. CLS **0.0281** at 1440 and **0.0396** at 1280: the only one of
  four measured surfaces above 0.01, and one shift rather than many.

  Neither state was wrong on its own. What was missing is that they are the SAME
  SLOT, and only one side of the app knows how tall a heading is — this one. A
  host cannot reserve a height it would have to compute out of antd's heading
  tokens by hand, and a host that guessed would be back the next time the type
  scale moved.

  `<ProfileNameHeading name loading level>` is that slot. Loading does not render
  a different element: it renders the same `<Typography.Title>` at the same level
  holding a placeholder bar, so antd's margins apply identically and the line box
  is one line in both states. The floor is stated as well — `profileNameCss()`
  puts `min-block-size` on `PROFILE_NAME_CLASS`, read from a per-instance custom
  property (`PROFILE_NAME_LINE_VAR`) that the component fills from the LEVEL's own
  antd tokens, so a placeholder that shrank or a skin that retuned the heading
  cannot quietly stop matching what it is reserving for. While it waits the
  heading carries `aria-busy` and the pair's "loading the profile" sentence as its
  accessible name, and the bar is `aria-hidden`; an empty `display_name` — routine
  since stapel-profiles 0.15.0 provisions a row at registration — draws the pair's
  word for a nameless profile rather than blank space. `data-state` publishes which
  of the two is on screen.

  Additive: no existing component changes, and `headingLineHeight()` is exported
  for a host laying out beside the slot.

## 0.21.3

### Patch Changes

- 2b6c93d: **`gutter` on the settings sections, so a shell's page edge is not paid twice.** Every section here is an antd `Card` — `paddingLG` (24) plus a 1px border — which is the page's own frame on a bare route and a second one inside a shell that already pads its content box with `--stapel-page-gutter`: on a phone the rows sat ~29px in under a header sitting at 4.

  `<ProfileSettings gutter="shell">` drops the inline padding and the border and keeps every vertical measure (the rhythm between sections is this screen's own business), and hands the same word to the two sections it composes. `<LanguageSettings>` and `<NotificationPreferences>` take it on their own too, since both are also routes. Default `"own"` — byte-compatible.

## 0.21.2

### Patch Changes

- ad32b78: `<PersonRow size="compact">` — the same identity in the space of a caption

  Both existing shapes are list furniture: a 40px row with a second line under
  the name, and a 72px page header. Neither fits the one line under a listing
  card that says who is selling, so a storefront wrote its own — its own anchor,
  its own avatar, its own fallback for an unnamed profile — which is how a user
  id gets back onto the glass. The compact arm is a 20px avatar
  (`PERSON_COMPACT_AVATAR`), the name (a real link when `href` says so), the
  second line inline rather than stacked, and a new `trailing` slot for what
  qualifies the name — a rating, a mark — in every arm. The four batch states
  stay four.

## 0.21.1

### Patch Changes

- aaf675f: `<PersonRow>` takes `href` and `linkComponent`: a person's name can be a real
  link.

  The row's only activation was `onOpen`, a click handler on a `role="button"`
  div — navigation a browser cannot see: no middle click, no "open in new tab",
  no "copy link address", no status bar, nothing for a crawler. A seller's name
  under "message the seller" is exactly where a reader reaches for all four.

  `href` makes the NAME an anchor; `linkComponent` swaps that anchor for the
  host router's `<Link>` (core's seam — this pair still ships no router). With
  `href` the row does not also become a button: one destination, one activatable
  element, and no `role="button"` wrapped around a link. `onOpen` still fires on
  the click, additively, and never cancels the navigation. Neither prop given,
  the row is exactly what it was.

## 0.21.0

### Minor Changes

- 35dde9f: `seller_type` on the public profile — regenerated against stapel-profiles 0.19.0.

  `GET /{user_id}` and `POST /batch` now carry the self-declared trading
  capacity, so a storefront can tell a private seller from a shop off the read
  that already answers who they are, instead of a second lookup into the
  comm-layer projection. `PublicProfile` (and every profile in `ProfileBatch`)
  exposes it.

  - `sellerTypeLabelKey` / `sellerTypeLabel` (new, exported from `/default`) turn
    the wire value into a word: `private` → «Частное лицо», `business` →
    «Компания», in every locale this package carries (en/ru/es). A capacity a
    deployment registered itself gets no key and its own value stays on screen —
    a made-up caption would be worse than an identifier. `null` — which the wire
    uses for BOTH "this deployment's profile model has no such field" and
    "nobody declared one", deliberately indistinguishable — says nothing at all.
  - `<PublicProfilePage>` draws it under the location.
  - **`rating` is gone from the schema, and from this page.** It named no live
    field: the migration that added it was reverted inside stapel-profiles' first
    release and neither public serializer ever listed it, so `profile.rating > 0`
    has been `undefined > 0` on every profile this pair has ever drawn. The
    `PUBLIC_RATING_MAX` export and the `profiles.public.rating*` keys go with it.

## 0.20.0

### Minor Changes

- 57bd738: Visual pass 3: delete the legacy harness stories, and fix the defects the new skins shipped with.

  **The six `state.step` demos are gone.** `my-profile`, `connection-list`,
  `notification-preferences`, `relationship`, `initial-setup` and
  `profiles-provider` rendered a debug card — a component class name, a step chip
  and a row of naked buttons — beside the real skin of the same component, so the
  showcase told two stories about every screen and one of them was the render
  bench (§54 / VC-A1). The headless components they stood for are covered by the
  screens that USE them (`covers:` on the skin demos), which is what the
  completeness gate was always asking for. The demo harness is now the provider
  frame and nothing else.

  **Connections.** The `list-and-row` story mounted a loose `PersonRow` flush
  under a three-row list, so it read as a fourth follower under a heading that
  said three; the two specimens are now separately captioned sections.
  `<ConnectionList/>`'s row control is no longer a solid primary per row — a
  roster line gets a quiet one (`emphasis="row"`) — and on the Followers list the
  offer is "Follow back", because everybody in that list already follows you.

  **Public profile.** The following count was the caller's own-list copy ("31
  people you follow") rendered on somebody else's profile, stating a fact about
  the visitor that was not true; third-person copy (`profiles.public.count.
following`) replaces it. "Rating 4.8" now carries its scale — read-only stars
  plus "4.8 out of 5" — instead of a number that could be out of anything.

  **`<Relationship/>` carries its own theme.** Mounted standalone (a chat header,
  a review byline) it fell back to antd's stock palette and drew Follow in iOS
  blue beside the same component rendering brand indigo one story over. It now
  establishes a `bare` `SkinTheme`, so one accent everywhere.

  **First run stops clipping.** The action row moved out of the sheet's scrolling
  body into `SkinDialog`'s `footer`, which antd pins outside it: at 390px the
  sheet used to cut off at "App language" with Continue below an invisible fold.

  **Settings.** One label anatomy across the screen (`SettingRow`, extracted to
  `src/default/parts.tsx` — dark and muted labels alternated inside one card);
  the display-name edit affordance is a full-height row button named "Edit
  Display name" instead of a 14px pencil named after the field; the `Segmented`
  track is painted from `surface-sunken` so the control has the same anatomy in
  light as in dark; the notification matrix puts each switch against its own
  label instead of ~250px away across a grid cell; and the settings, connections
  and public-profile columns are centred, so a wide canvas is no longer 65% dead
  space beside a left-pinned card.

  New i18n keys (en + ru + es): `profiles.relationship.follow_back`,
  `profiles.public.count.following` (plural family), `profiles.public.
rating_value`, `profiles.settings.field.edit`.

## 0.19.0

### Minor Changes

- 80617e9: The social half of the pair ships: default skins, routes, and an identity layer.

  Nine of stapel-profiles' sixteen operations — every follow, block, relationship
  and connection-list endpoint — reached no rendered control at all. A host
  installing this pair got a settings page and nothing else. New in `/default`:

  - **`PersonRow`** — the pair's one identity primitive (avatar or monogram,
    display name, quiet second line). It carries the batch's four-state answer
    through instead of flattening it, so "no profile row yet" is a placeholder
    and "not resolved yet" is a skeleton. A user id never reaches the glass.
  - **`ConnectionList` / `ConnectionsPage`** (`profiles.connections`) — the
    followers / following / blocked lists, joined to `POST /batch` for the
    identities, with a per-list designed empty state and a relationship control
    per row whose status the batch already answered.
  - **`Relationship`** — follow / unfollow / block / unblock. One primary; block
    is a quiet danger link behind `SkinConfirm`; a switched-off control states
    its reason as text beside it via `GatedButton`. `self` renders as a sentence
    with no controls instead of contradicting live buttons.
  - **`PublicProfilePage`** (`/u/:userId`) — "look at somebody", including the
    empty-but-renderable profile stapel-profiles 0.15.0 introduced, drawn as a
    person rather than as an error card.

  `LanguageSettings` and `NotificationPreferences` were finished screens with no
  route and no parent: `ProfileSettings` now composes them (the way auth-react's
  `SecuritySettings` composes its widgets), and both also gained submenu routes.

  **Breaking (pre-1.0, hence minor):**

  - `src/api/cdnAvatarApi.ts` is deleted. `useAvatarUpload` calls
    `@stapel/cdn-react`'s generated client, which is a new **required peer**
    (`>=0.3.0`). Avatar upload paths are now relative to the CDN base, so a host
    wiring `clients={{ cdn }}` must base that client at the CDN root
    (`/cdn/api/v1/`) rather than at the origin; a mounted `<CdnProvider>` is
    used as-is and needs no change.
  - `ProfileSettings` renders the two composed sections by default
    (`showLanguage` / `showNotifications` turn them off).

  Also: contract regenerated against stapel-profiles 0.16.0 (`>=0.16 <0.17`) —
  `error.400.avatar_url_scheme` / `avatar_url_host` / `avatar_gravatar_hash` had
  no frontend text, so every avatar-validation refusal rendered as "something
  went wrong"; the Spanish bundle now covers every pair-owned UI key instead of
  backend errors only; counts go through ICU plurals; the notification matrix
  reflows on its own container width and every switch has an accessible name;
  the local `theme`/`ErrorAlert` copies are gone in favour of
  `@stapel/tokens-antd/skin`. Doctrine lint for this package: 77 warnings → 0.

- 95e8eec: Both dialogs are bottom sheets on a phone, an unchanged field cannot fire a
  write, and a failed preferences read no longer renders live switches.

  `InitialSetupModal` and `ProfileSettings`' field editor render through
  `@stapel/tokens-antd/skin`'s `SkinDialog`; the hand-rolled
  `isPhone ? <Drawer> : <Modal>` branch is gone. Blocking first-run mode passes
  `dismissible={false}`, so it draws no way out at all rather than a ✕ that is
  offered and inert.

  `EditableTextRow`'s Save was enabled when the draft equalled the stored value —
  a PATCH that changes nothing — and the dialog's dismissal was keyed on that same
  equality, which is already true the instant it opens and which also closed this
  row's dialog when a SIBLING row saved. Save is disabled on an unchanged draft,
  and dismissal now waits for this row's own write to land.

  `NotificationPreferences` rendered its switch matrix out of a defaults-shaped
  read, so a FAILED read drew four live switches at defaults and flipping one
  wrote a preference derived from state nobody could read. The failed arm renders
  the failure and a retry, and no switch. The headless bag gained `state` and
  `refetch` to make that possible — the previous `isError` folded read and write
  together, so a failed toggle would have blanked a screen that is still usable.

## 0.18.2

### Patch Changes

- Raise the peer floors that understated what these packages import.

  `docs-react` and `profiles-react` both call `resolveThemeMode`, which
  `@stapel/tokens-antd` did not export until 0.5.0, while declaring `>=0.2.0`;
  `profiles-react` also imports `Image` and `StapelImage` from `@stapel/image`,
  which first shipped them in 0.2.0, while declaring `>=0.1.0`. A consumer
  installing at the declared floor got an unresolvable import.

  `check:peer-floors` now checks every `@stapel/*` peer instead of only
  `@stapel/core`, and refuses to run against a checkout with no tags — where it
  previously answered "unknown" for every symbol and passed each package
  unchecked.

## 0.18.1

### Patch Changes

- a8bd3f4: Raise the `@stapel/core` peer floor to the version that actually exports what each package imports.

  `@stapel/workspaces-react` 0.15.0 shipped declaring `>=0.12.0` while importing
  `LoadState`, which core did not export until 0.13.0. npm installed it happily;
  the host's typecheck then failed on a type the package's own `.d.ts` referenced
  and the host could not resolve. Nine packages were wrong the same way — most by
  a wider margin (`recordings-react` allowed 0.3.0).

  Nothing here could have caught it by building: in this monorepo every package
  compiles against the workspace core, always the newest one, so a declared floor
  is never the version anything is compiled against. `pnpm check:peer-floors` now
  reads each package's imports from `@stapel/core`, asks core's own tagged history
  which release first exported each name, and fails when the floor is older —
  wired into CI **and** the publishing path, since a gate only on the merge path
  does not stop a release.

  Also invalidates the workspace audit query after an invite, a role change and a
  removal: the history sits beside the roster and an admin who acts on one expects
  to see it in the other. Its key is its own root, so the members invalidation did
  not reach it.

## 0.18.0

### Minor Changes

- 400f9e6: A read that failed no longer renders as a read that came back empty: `ConnectionList`'s bag hands out `state: LoadState<readonly string[]>` (plus a `count` that is `undefined` until the read lands) instead of a pre-flattened `ids`/`isLoading`/`isError`/`error`, and the `LanguageSettings`, `ProfileSettings` and `InitialSetupModal` skins render their catalogue/field-manifest lists through `matchList` — a failed language catalogue now shows the failure and a retry instead of degrading the picker to a single raw language code and deleting the "languages you understand" block.

  `InitialSetupModal`'s Save no longer greys out without saying why: the blank-display-name case states its reason as visible text through `useActionGate` (new key `profiles.initialSetup.blocked.name_required`), while the in-flight save keeps its plain spinner-disable.

## 0.17.0

### Minor Changes

- a5b8faa: Spanish ships as a locale of the pairs: the `./i18n/es` subpath

  Each of these five pairs gains a generated Spanish error bundle
  (`src/i18n/generated/errors.es.gen.ts`) and the `@stapel/<pair>/i18n/es` subpath
  that makes it reachable — `registerXI18nEs(engine)`, mirroring the existing `ru`
  contour. Key counts, complete over each backend's error registry by
  construction: auth 127, workspaces 67, profiles 53, billing 53,
  notifications 43.

  **Declared coverage — read this before adopting.** The `es` bundle translates
  the BACKEND ERROR CODES only. The pairs' own UI copy (`AUTH_I18N_KEYS` and its
  siblings) has no hand-written Spanish yet, and `registerXI18nEs` deliberately
  registers the en floor UNDERNEATH the Spanish texts, so those keys resolve to
  their English text — never to a raw key. A Spanish-speaking user therefore reads
  Spanish error messages and English UI copy. That boundary is asserted in each
  pair's `test/i18nEs.test.ts`, not left to be discovered. Hand-written Spanish UI
  copy lands later, additively: the subpath and the `xI18nBundleEs` export keep
  their names and shapes when it does.

  The locale stays out of the main entry (size-limit budget per subpath + a
  module-graph purity test), so hosts that never register it carry none of it.

  Regenerated against bumped contract pins — auth v0.20.1, notifications v0.7.1,
  billing v0.6.1, workspaces v0.22.1 (profiles was already pinned at v0.12.0,
  which already carried its catalogue). Besides the catalogues, those pins bring:

  - **auth** — two new error codes, `error.403.privileged_account` and
    `error.403.registration_closed`; and the OTP `code` field's documented length
    goes 4 → 8 digits across the password/TOTP/disable-otp request bodies. In the
    emitted TypeScript this is a doc-comment change only (`maxLength` is a runtime
    validation, not a TS type), so no generated type moved.
  - **workspaces** — one new error code, `error.503.profiles_not_configured`: the
    deployment-has-no-profiles-service half of the member-rename 503, distinct
    from `error.503.profiles_unavailable` (the call was made and failed).
  - **notifications** — the push-token register/unregister permission is restated
    as `IsNotAnonymousUser`; OpenAPI description prose only.
  - **billing** — nothing but the catalogue and the backend-version pin.

  No path, method, field or type was added, removed or retyped in any pair's
  generated `schema.ts`. `calendar-react` and `recordings-react` are deliberately
  untouched: `stapel-calendar` and `stapel-recordings` ship no locale catalogues at
  all (they have no Russian either), and a fabricated empty Spanish file would only
  make the set look uniform.

## 0.16.0

### Minor Changes

- c5c0a11: Default skins render the error surface through core's split copy: the human
  sentence as the alert's message, and the technical detail (`HTTP 500`) as a
  muted, small description beside it instead of a protocol number spliced into
  the sentence. Requires `@stapel/core >= 0.12.0`.

## 0.15.0

### Minor Changes

- e2e932d: fix(profiles-react): an uploaded avatar carries its own provenance

  `useAvatarUpload().upload()` resolved a bare ref string, and that destroyed the
  provenance at the exact instant the system knew it for certain. The CDN upload
  endpoint returns — this IS a CDN ref, there is no doubt anywhere in the call
  stack — and the hook handed back a `string`. The caller then had to remember,
  out of band, to also write `avatar_source: "cdn"`; the profile model's default
  is `file`, so forgetting was silent.

  Nobody remembered. On a client sandbox **2 of 2** profiles that ever had
  an avatar were stored as a CDN ref tagged `file` — a 100% failure rate of the
  manual upload path, reproduced independently on two people. Serializing such a
  row opened the CDN variant DIRECTORY as a plain file and raised, so
  `/profiles/api/v1/me` 500'd; the frontend then read no `display_name`, concluded
  the account was unnamed, blocked the meeting door with an "enter your name"
  dialog, and that dialog's PATCH 500'd on the same avatar. A cosmetic reference
  locked two people out of the product.

  An obligation between two libraries that lives in prose is an obligation a
  caller is required to remember, and one day does not. So:

  - **`upload()` now resolves `AvatarRef` — `{ref, source}`** (breaking for a
    caller that used the return value directly; pre-1.0, no shim).
  - **`useSetAvatar()` (new)** makes setting an avatar ONE library operation:
    upload, then store both halves together. There is no intermediate state in
    which a ref exists without the tag that explains it. `<ProfileSettings/>`
    uses it.
  - `useAvatarUpload` no longer throws at render when the subtree has no
    `<StapelConfigProvider>` — that blanked whole tabs over an avatar picker.
    The missing wiring surfaces from `upload()` as an ordinary error.

  Requires `stapel-profiles >= 0.12`, which also derives the source server-side
  from the reference shape. That is the net; this is the mechanism.

### Patch Changes

- 3ac8297: fix: the error surface a 500 puts on screen — readable, and in the user's language

  Two defects an owner hit behind a backend 500 on a live sandbox, both fixed at
  their root rather than at the one alert that showed them.

  **The alert was unreadable on a dark deployment.** `@stapel/tokens-antd`'s
  `readLiveCssVar` served the host's LIVE `--stapel-*` custom properties for
  whatever mode the caller asked for — but those properties resolve through the
  document's active `data-theme`, so they are the DOCUMENT's mode, not the
  caller's. A default skin defaulting `mode` to `"light"` inside
  `<html data-theme="dark">` therefore got antd's LIGHT algorithm (deriving
  `--ant-color-error-bg: #fff2f0`, near-white) welded to a LIVE DARK
  `--ant-color-text: #f4f5f7` — measured 1.00:1 contrast.

  - `resolveThemeMode()` (new export) reads the same `data-theme` attribute
    `@stapel/tokens`' `tokens.css` keys its dark block on. `mode` is now optional
    on `toAntdTheme`/`toAntdThemeConfig` and defaults to it.
  - `readLiveCssVar` serves a live value only when the document is in the mode
    being asked for; otherwise the compiled-in default for the REQUESTED mode.
    The bridge can no longer emit a blended theme.
  - Every `@stapel/profiles-react` default skin defaults `mode` to
    `resolveThemeMode()` instead of `"light"`, so it self-themes with no host
    wiring. Pass `mode` explicitly to pin a side.

  **The alert showed `Request failed with status 500`.** That is
  `parseErrorEnvelope`'s own diagnostic for a response with no error envelope (a
  Django 500 under `DEBUG=False` returns HTML) — the HTTP client's internals, in
  English, on a Russian UI. The one-dialect machinery existed but had no rung a
  query/mutation-driven skin could reach, and no catalogue behind the codes core
  itself mints.

  - `@stapel/core` now ships an error FLOOR (`stapel.http.*`,
    `stapel.transport.failed`, `stapel.error.unknown`) in en and ru, seeded by
    `createI18n` under every locale before any caller bundle — a host wires
    nothing, and any pair or host bundle registered later still wins the key.
  - `useErrorText()` (new export) folds ANY thrown value into that dialect in one
    call, which is what a skin holding `error: unknown` needed.
  - `formatFlowError` exposes the error's HTTP `{status}` to templates and widens
    core's OWN `stapel.http.<status>` codes to a class-wide `stapel.http.5xx`
    entry. Real backend codes are never widened — two different 404s stay two
    different states.
  - Default skins across profiles-react, auth-react, notifications-react and
    workspaces-react now render `useErrorText(...)` instead of `error.message`.

## 0.14.0

### Minor Changes

- f9c04aa: Ручки вчерашних релизов бэкенда стали вызываемыми с фронта.

  `@stapel/workspaces-react` (контракт stapel-workspaces `>=0.14 <0.15`):

  - `useInvitations` / `useInfiniteInvitations` — админская таблица приглашений
    (`GET /{ws}/invitations`) с фильтрами `status` (`pending` / `never_accepted`
    / `all`) и `search`. Пагинация **якорная**, как у `useMembers`: страница
    адресуется непрозрачным `next_anchor` предыдущей, номера страницы нет —
    оффсет поехал бы ровно в тот момент, когда приглашение отзывают у админа
    под руками.
  - `useRevokeInvitation` / `useResendInvitation` — отзыв и повторная отправка;
    обе возвращают обновлённый DTO. Ресенд ротирует токен и перезапускает TTL,
    поэтому таблица инвалидируется: старый `expires_at` на экране врал бы про
    живую креденцию.
  - `useResetMemberPassword` — админский сброс пароля участнику.
    `generated_password` приходит ровно один раз и **не попадает в кэш
    запросов** (ничего не пишется через `setQueryData`, `gcTime: 0`): рантайм
    ядра персистит весь пользовательский query-кэш в localStorage, так что
    запись туда означала бы живой пароль на диске и в девтулзах.
  - `useCapabilityGate` + порт `BUILTIN_CAPABILITY_LEVELS` — уровень `high` и
    скоуп `sensitive` известны **до** кнопки, а не после 403.
    `readVerificationEnrollment` отличает конверт «заведи фактор» (его ядро не
    перехватывает — перехватывать нечего) от обычного челленджа.
  - `useUpdateSecuritySettings` — `provisioned_user_policies` теперь список
    независимых требований (#90), пустой список отправляется явно. Мердж
    делается на клиенте: бэкенд присваивает `settings` целиком, и голый
    `{security: …}` стёр бы остальные ключи.

  `@stapel/profiles-react` (контракт stapel-profiles `>=0.9 <0.10`):

  - `useProfilesBatch` — `POST /profiles/api/v1/batch`, один запрос вместо N.
    `profileBatchEntry` отвечает четырьмя состояниями (`found` / `missing` /
    `not_requested` / `unknown`): «профиля нет» — нормальное состояние и
    плейсхолдер, «не спрашивали» — другое дело, и схлопывать их в `undefined`
    значило бы вернуть тот самый дефект, ради которого батч и делался.
    Найденные профили засеваются в кэш `useProfile`; для `missing` не
    выдумывается ничего.

## 0.13.0

### Minor Changes

- 75f5d5f: `useAvatarUpload` no longer lies about its error. `catch (e) { setError(e as
StapelApiError) }` typed EVERY failure as a Stapel error — a network fault, an
  origin answering HTML, a transport rethrowing the raw envelope all landed in
  `error` with `undefined` for `.code`/`.status` at runtime, so a consumer's
  `error.code`-driven message silently rendered nothing. It now folds through
  `toStapelApiError(e)`, so `error` is always a real `StapelApiError`: a genuine
  backend envelope keeps its code/status, and a transport fault gets
  `stapel.transport.failed` + status `0` instead of a fabricated shape. The
  `AvatarUploadBag.error` type (`StapelApiError | null`) is unchanged.

  Requires the fold, so the `@stapel/core` peer floor moves to `>=0.9.0 <1.0.0`.

## 0.12.0

### Minor Changes

- d947262: `/default` skin (`InitialSetupModal`, `ProfileSettings`, `LanguageSettings`, `NotificationPreferences`) now self-themes: each takes a `mode?: "light" | "dark"` prop and wraps its output in `<ConfigProvider theme={toAntdThemeConfig(mode)}>`, the same contract `AuthPanel` already ships — a host importing this pair's default skin no longer needs its own `ConfigProvider`/`toAntdThemeConfig` wrapper to get an on-brand result; it was rendering raw antd defaults before. Adds `@stapel/tokens-antd` as an optional peer dependency.

## 0.11.0

### Minor Changes

- f2654cf: InitialSetupPrompt canon (workspaces-org-program §B5) — a client onboarding modal ported into the pair as the display-name/first-run prompt every host reuses:

  - Headless `InitialSetupPrompt`: render-prop bag over the pair's existing `useMyProfile`/`useUpdateMyProfile` — first-run fields `displayName`/`theme`/`language` (each `{enabled, value, set, save}`, host-selectable via `fields`, default all three), `submit(extra?)` PATCHes `{display_name, theme, app_language, initial_setup_passed: true}` in one request through `ProfileUpdate`'s open envelope, `skip()` records "maybe later" (no PATCH).
  - `useInitialSetupGate({ mode: "always" | "daily", require: "displayName" | "initialSetup" })` → `{shouldShow, dismiss}`: `displayName` fires on a blank display name (a client's blocking join-a-call case, ex-`GuestNameModal`), `initialSetup` on `initial_setup_passed !== true`; `daily` rate-limits to once per 24h via the canonical stamp `stapel.profiles.initialSetup.lastPromptAt` persisted through `@stapel/core`'s `createRepository` (scope `app`, localStorage), stamped at show-time; `always` never rate-limits. Built on the session-ready-gated `useMyProfile`, so the gate can't fire pre-session.
  - Default skin `InitialSetupModal` (`/default`, antd): display-name input, the exact `<ProfileSettings/>` theme Segmented row (same i18n keys), app-language select from `useLanguages`; `skippable` (default true) — `false` is the blocking mode (no Skip, no ✕/Esc/mask).
  - i18n: new `profiles.initialSetup.*` keys (title/subtitle/name_placeholder/save/saving/skip), en + ru, texts ported from a client app.

## 0.10.0

### Minor Changes

- 5c33c23: `<ProfileSettings/>`: render the hard-core `display_name` + `theme` rows itself (stapel-profiles ≥0.7.0 moved them back into `ProfileCore`, so they never appear in `GET /field-manifest`). Both rows follow the settings-interaction canon (editable-text dialog for the name, reactive `Segmented` for the theme) with new pair-owned i18n keys (`profiles.settings.field.*`, `profiles.settings.theme.*`, en+ru). Owner canon "даже в дефолт скине должна быть возможность их кастомизировать или отключить": new props `showDisplayName`/`showTheme` (default `true`) turn a row off, `displayNameRow`/`themeRow` replace it with a host node. Manifest entries named `display_name`/`theme` from a pre-0.7.0 backend are deduped so a stale registry never renders a second row.

## 0.9.0

### Minor Changes

- 2ab4091: Avatar now renders through `<Image>` from `@stapel/image`, driven by the backend's `avatar_image` descriptor.

  `ProfileSettings` reads the source-agnostic `StapelImage` that stapel-profiles ≥0.6.0 denormalizes onto `/me` (`avatar_image`), and renders it with `<Image>` — the right ladder tier picked from the measured slot × DPR × aspect, plus blur-up — for a CDN / plain-file / external-link avatar alike. A fresh upload still shows its local preview immediately; the `avatarUrlFor` host hook stays as a deprecated fallback for hosts that haven't upgraded the backend. Adds `@stapel/image` as a peer dependency. Pin bumped to stapel-profiles v0.6.0 with the API client regenerated in the same change.

## 0.8.0

### Minor Changes

- cff85d2: `useMyProfile` is now cache-first / stale-while-revalidate: `staleTime: 0` makes it unconditionally revalidate on every mount via TanStack Query's default `refetchOnMount`, regardless of how fresh a hydrated snapshot looks. Pair it with `@stapel/core`'s new `createMeCachePersister` — wire `<StapelProvider meCacheQueryKeys={[profilesQueryKeys.me()]}>` — and a cold load paints the last-known profile instantly from `localStorage`, then updates once the network responds. No wiring, no persister: behavior is unchanged (a normal fetch-on-mount query).

## 0.7.0

### Minor Changes

- c88b66c: Add this pair's nav-manifest entry (`src/nav/manifest.ts`, `profiles.settings` — the top-level entry other pairs' submenu entries nest under, e.g. auth-react's `auth.security`) for the scripted-fullstack navigation contract. New i18n key `profiles.nav.settings` (en + ru).

## 0.6.0

### Minor Changes

- 784cb9f: **BREAKING (default skin only):** `<ProfileSettings/>` (`@stapel/profiles-react/default`) is now data-driven, per `stapel-profiles` 0.5.0's field-constructor cut (`docs/pending/profile-fields.md`, "Дополнение владельца" §1 — the two-tier front-pair answer). The hardcoded display-name/currency/theme/units fields are gone; the skin now renders one row per entry of the new `GET /field-manifest` endpoint, widget picked by `entry.kind`:

  - `text` (and `geohash`) → read-only + pencil → Modal (desktop) / Drawer (phone) to edit, same interaction canon as before.
  - `bool` → a reactive `Switch`.
  - `enum` → a reactive `Segmented` for ≤4 choices, else a `Select`.
  - `model_ref` → a reactive `Select`; `currency_code` is the only field with a built-in options source today (`stapel-currencies` is a live catalog, not a fixed enum) — an unrecognized `model_ref` falls back to a text edit rather than disappearing.
  - `geohash` is hidden unless the new `showGeohash` prop opts in.

  The `showUnits` prop is REMOVED (measurement units left the hard `Profile` model entirely in stapel-profiles 0.5.0 — it's a `STANDARD_FIELDS` pick now, reflected automatically if a project's manifest selects it).

  New surface: `useProfileFieldManifest()` (GET `/field-manifest`, public — no session gate), plus the `ProfileFieldManifestEntry`/`ProfileFieldKind` types and `ProfilesApi.getFieldManifest()`. `MyProfile`/`ProfileUpdate` are now OPEN envelopes (`& Record<string, unknown>`) — a project's swapped Profile model can carry identity/standard/custom fields this pair's own generated schema never declares, and the data-driven skin (or any host code) can read/write them by name with no cast.

  Regenerated `api/generated/schema.ts` from stapel-profiles 0.5.0's `docs/schema.json` (the field-manifest response shape + the core `Profile` cut).

## 0.5.0

### Minor Changes

- 6ef6c44: Owner UX audit of the default settings skins (2026-07-17):

  - **Interaction canon** (codified in `docs/pending/frontend-guidelines.md`
    §8 "Интеракции настроек"): `ProfileSettings`/`LanguageSettings` no longer
    have a single "Save changes" button batching several fields into one PATCH.
    Every picker (currency/theme/language/units) applies REACTIVELY on
    `onChange` — `useUpdateMyProfile` is now itself optimistic (the cache
    updates before the round trip lands, via a new `onMutate`/`onError` pair)
    and rolls back visibly on failure. Display name is now a read-only row with
    an edit (pencil) affordance that opens a `Modal` (desktop) / bottom
    `Drawer` (phone) to edit + save, instead of a bare inline `Input`.
  - **Units removed from the default render** (`ProfileSettings`): measurement
    units only matter to convertible catalog attributes, not a personal
    profile screen. The field stays fully supported in the backend contract
    (`measurement_units` via `useMyProfile`/`useUpdateMyProfile`); pass the new
    `showUnits` prop to opt back into rendering it here.
  - **Language picker**: "Auto" is now the FIRST item of the app-language
    `Select` itself (picking it PATCHes `use_device_language: true`) instead of
    a separate switch next to the picker — and the picker's option list truly
    reflects whatever `GET /languages/` returns (see `stapel-profiles`'s own
    release for the backend half of this fix).
  - Fixed a developer-facing string: the language-settings subtitle no longer
    mentions `stapel-translate` by name (now reads as plain user copy in both
    `en` and `ru`).

## 0.4.0

### Minor Changes

- f15c6be: Add the pair's first `/default` settings skin: `ProfileSettings` (display name, avatar, currency/units/theme), `LanguageSettings` (app language, use-device-language, understood languages), and `NotificationPreferences` (a category × channel matrix over the caller's `email_messages`/`email_system`/`push_messages`/`push_system` fields — modeled headlessly as a 2×2 matrix rather than four flat booleans, so a future backend category is one more row, not a new component).

  Also ships a documented avatar-upload stopgap (`useAvatarUpload`, headless) that calls stapel-cdn's `POST /upload/avatar/` directly through core's client-injection seam (`useStapelClient("cdn")`) — no `@stapel/cdn-react` pair exists yet to own that contract; delete this hook once one ships.

## 0.3.2

### Patch Changes

- ae57230: v1 canon sweep §60 (api-versioning.md §2, §6): regenerated schema.ts /
  flows / manifest / llms.txt against the backends' `/…/api/v1/` contracts;
  gen scripts and manifest tag prefixes repointed to `/api/v1/`; documented
  `baseUrl` examples and the auth QR same-origin guard now use
  `/<mod>/api/v1/`. Public TS types unchanged — only the fetch base / path
  literals carry the new version segment. Mount your runtimes at
  `/<mod>/api/v1/`.

## 0.3.1

### Patch Changes

- 2fa025a: §17 arch-contract-pipeline Wave 2 + Wave 3 — the five original pairs are now
  self-contained per-module contracts, aligned to their backend minor.

  **Wave 2 (contract isolation).** Each pair generates its typed surface from its
  backend module's OWN committed `docs/{schema,flows}.json` (byte-identical to the
  former monolith slice) instead of the unified monolith aggregate:

  - `gen:api` emits a package-LOCAL `src/api/generated/schema.ts` per pair (via the
    `API_SCHEMA`/`API_OUT` knobs — the calendar/recordings §17-native shape);
    `api/types.ts` aliases `components` from `./generated/schema.js`, no longer from
    `@stapel/core`. `@stapel/core` stays a RUNTIME peer (client / react-query),
    not the type source.
  - `gen:flows` reads `../stapel-<mod>/docs/flows.json`; `gen:manifest` reads the
    per-module `docs/schema.json`. Public types are unchanged — the repoint is a
    zero-diff source-swap (byte-identity proven), so no consumer breaks.

  **Wave 3 (version scheme B).** Each pair's minor now tracks its backend minor:
  `auth-react → 0.5.0` (stapel-auth 0.5.x), `notifications-react → 0.3.0`,
  `profiles-react → 0.3.0`, `billing-react → 0.4.0`, `workspaces-react → 0.3.0`.
  `manifest.backend.contract` records the one-minor compatibility window
  (`>=0.5 <0.6` etc.), auto-derived from the backend `pyproject.toml`.

- 4e6f442: Internal plumbing swap (slim wave §21/S2) — the pair's stamped
  `model/runtime.ts` / `model/context.tsx` / `headless/<Mod>Provider.tsx`
  boilerplate (byte-identical across the six standard pairs) now binds
  `@stapel/core`'s `createModuleRuntime` / `createModuleContext` factories
  instead of carrying its own copy. Public API preserved exactly: same exported
  names and signatures (`create<Mod>Runtime`, `<Mod>Runtime`,
  `Create<Mod>RuntimeOptions`, `<Mod>RuntimeContext`, `use<Mod>Runtime`,
  `use<Mod>Api`, `use<Mod>Analytics`, `<Mod>Provider>`), same guard-hook error
  messages. No behavior change.
- c3482e7: README wave (slim wave §21/S4): every pair now documents its setup — a new
  Install + "Wire the app once" section built on core's `<StapelProvider>`
  (previously only auth-react's README showed any wiring, as a 5-level provider
  nest). auth-react's wiring example moves to the one-provider shape with the
  `queryRuntime`/`i18n` escape hatches spelled out.
- d3232a9: Zero-flow scaffolding removed (slim wave §21/S3). These six backends annotate
  no `@flow_step`, so `gen:flows` now skips emission for them and the pair's
  `src/flows/generated/` files are gone. The public flow surface is preserved
  exactly by a tiny hand-written shim (`src/flows/registry.ts`): `<MOD>_FLOWS`
  (still `{}`), `<Mod>FlowId`/`<Mod>FlowSpec` (still `never`), `FlowEndpoint`,
  and `flowEndpoints` keep their names, types, and behavior. `toFlowError` and
  the core flow-machine re-exports are untouched. No public-surface delta; the
  generated registry returns automatically once the backend documents its first
  flow.

## 0.1.0

### Minor Changes

- eb94408: Russian locale as an opt-in `@stapel/profiles-react/i18n/ru` subpath
  (i18n-shipping wave 2, following the auth-react etalon — wave 1).

  - `errors.ru.gen.ts` — generated per-locale error bundle, auto-discovered by
    the shared `gen-errors.mjs` driver from stapel-profiles's
    `translations/errors.ru.json` catalog. `pnpm gen:errors:check` remains the
    drift gate; existing en outputs are byte-identical.
  - `@stapel/profiles-react/i18n/ru` — `profilesI18nBundleRu` (generated
    backend ru + hand-written ru UI copy) and `registerProfilesI18nRu(engine)`,
    which registers the en floor UNDER the ru texts so a missing key degrades
    to English, never to a raw key. Host bundles registered after the pair's
    win (merge-priority convention, now documented on `registerProfilesI18n`).
  - Tree-shake purity is gated twice: the main-entry size-limit budget is
    unchanged (the ru locale is not in its graph; the ru subpath is its own
    chunk with its own budget) and `test/i18nRu.test.ts` walks the compiled
    `dist/index.js` module graph asserting the ru modules never appear.

- a70c561: New pair: **`@stapel/profiles-react`** — the headless React pair for
  stapel-profiles, the second pipeline pair scaffolded from the re-etalon
  (`stapel-new-react-lib`, G1–G8) after notifications.

  - **API layer** — typed operations over the injected `StapelClient`
    (`getMyProfile` / `updateMyProfile`, `getProfile`, `getRelationship`,
    `follow` / `unfollow` / `block` / `unblock`, `getMyFollowers` /
    `getMyFollowing` / `getMyBlocked`, `listLanguages`) with schema aliases from
    the unified OpenAPI (`ProfileResponse`, `ProfilePublicResponse`,
    `PatchedProfileUpdateRequest`, `RelationshipResponse`, …) and two documented
    corrections: `RelationshipStatus` narrowed from the schema's bare `string` to
    `"neutral" | "following" | "blocked" | "self"` (backend `RelationshipStatus`
    choices + the public serializer's `self`), and `Blocked` typed as a `user_id`
    list where drf-spectacular emits a bare `array`. The token-based
    `/notifications/unsubscribe` email surface is deliberately omitted.
  - **Model hooks** — reads `useMyProfile`, `useProfile`, `useRelationship`,
    `useMyFollowers` / `useMyFollowing` / `useMyBlocked` (each `enabled`-gated),
    `useLanguages`; writes `useUpdateMyProfile` and the four relationship actions,
    each invalidating exactly the server state it moves. Query keys come from the
    namespaced `profilesQueryKeys` factory.
  - **Headless components** — `MyProfile` (view + partial-update),
    `Relationship` (status + follow/unfollow/block/unblock for a target), and
    `ConnectionList` (followers/following/blocked, one active list fetched at a
    time), plus the scaffold's `ProfilesProvider`. Every headless export is
    covered by a demo (completeness gate green).
  - **i18n** — English fallback bundle for the pair's UI keys plus the generated
    backend error bundle (51 keys from stapel-profiles `docs/errors.json`, each
    with a `remediation` hint; `error.404.profile_not_found` is canonically
    `fix_input`, overriding the heuristic's retry-for-404). 0 flows — profiles
    annotates no `@flow_step`, which the zero-flow codegen handles as a valid
    empty registry.
  - **Tests** — happy-path hook + headless render tests (my-profile view/save,
    relationship follow-flips-status, connection-list render, and a
    localizable-error path over msw), the generated errors-bundle and demo-smoke
    families, and the prod-bundle-purity gate.

## 0.0.0

- Scaffolded by `stapel-new-react-lib` from the auth-react etalon
  (frontend-standard §9, frontend-core-architecture §4 checklist). Layers
  api → model → flows → headless → i18n; drift-gated generated surfaces
  (flows registry, backend error map, manifest + llms.txt) via the shared
  monorepo `gen:*` drivers.
