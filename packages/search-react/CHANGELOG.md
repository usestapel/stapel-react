# @stapel/search-react

## 0.55.1

### Patch Changes

- d2902e7: The size note in `package.json` and a comment in `ViewSwitch` describe the results toolbar as it is, without hover hints; no behaviour changes.

## 0.55.0

### Minor Changes

- 02627be: Upgrade: in the wide results toolbar of `<SearchResultsPane/>`, a row that does not fit on one line now hides the visible "Sort" caption before it draws the views as glyphs, and does either only where that makes the row lower. The select keeps the word as its accessible name. A test or a style that reads the caption or the view names in the toolbar should allow for either being absent.

  A row that stands as high without them keeps the caption and the view names. The decision is measured again when the language or the set of views changes. The glyphs and the captionless select have no hover hint.

  Known limits: the glyphs and the captionless select have no hover hint. Heights are measured with a test page in desktop Chrome on macOS and in Chromium on Linux: two and three views, with and without the page-size select and `resultsAction`, at every viewport width from 1024 to 1300px. Safari, Firefox, real devices, right-to-left, a web font arriving late and a live host are not verified. A toolbar control that changes width with no render of the pane and no resize of the row's own boxes is picked up at the next one.

## 0.54.0

### Minor Changes

- 2a1f1a6: Upgrade: nothing to change in code. Where the count, the controls and `toolbarLead` do not fit on one line with the view names, the wide results toolbar of `<SearchResultsPane/>` draws each view as its `icon`, with its name as the option's `aria-label`; a test or a style that reads the visible names in the toolbar should allow for that.

  `<SearchResultsPane/>`: the wide results toolbar draws the view switch as glyphs before it takes a second line. A row too wide even then wraps, and the count is shown in full.

  Known limits: measured in desktop Chrome only, on a page outside this repository; the package has no browser test. Safari, Firefox, server rendering and real devices are not verified. A toolbar control that changes width with no render of the pane and no resize of the row's own boxes is picked up at the next one. When the language or the views change while the glyphs are drawn, the fit still uses the width of the previous names until a web font loads or the toolbar mounts again.

## 0.53.2

### Patch Changes

- 5c0517b: **Upgrade.** `toolbarSticky={false}` keeps the results toolbar in the flow also when `stickyToolbar` is set.

  The results toolbar never cuts the result count. When the count and the controls
  do not fit on one line, the controls take the next one, 8px below. The row holds
  the room of a five-digit count while the results load, so the number landing
  does not move the controls or change the row's height.

  `toolbarSticky={false}` keeps the results toolbar in the flow in every case. A
  `stickyToolbar` passed with it sets no pin, so the row does not stand over a
  host's own bar at the same offset.

  Known limits: not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own.

## 0.53.1

### Patch Changes

- 4ce15c4: `@stapel/listings-react`: when the "find more" rail arrow that holds focus
  reaches the edge and leaves, focus moves to the opposite arrow, or to the rail
  itself when neither arrow has anywhere to go. The rail is a `group` named by its
  heading, focusable by script (`tabIndex={-1}`).

  README examples in both packages are complete modules that
  `check:doc-snippets` can lint.

## 0.53.0

### Minor Changes

- 73b8a9b: The default look of the results pane changes in two states, loading and empty. The error state, the loaded results and a refetch over rows already on screen are unchanged.

  **Loading.** `<SearchResultsPane>` and `<SearchPage>` draw placeholders in the results' own grid or list, with the same columns and gaps. Their number is `limit` when it is set, at most 20, and 20 otherwise. In a grid the built-in placeholder has the generic card's shape. In a list it is a compact row, a photo beside three lines, and is shorter than the generic card on wide screens. The region is one busy status, the placeholders are inert and hidden from assistive technology, and they pulse only without `prefers-reduced-motion`. The compact header reserves the count's line while the first answer loads. Under forced colours the placeholders are outlined.

  New slot `renderCardSkeleton?: (layout: "grid" | "list") => ReactNode` on both components: the placeholder for a host's own `renderCard`, called once per cell. A host that passes `renderCard` should pass it too, for example `<ListingCardSkeleton>` from `@stapel/listings-react/default`. Under `renderResults` the slot is ignored and the pane loads as text bars.

  **Empty.** A line drawing, the headline, one line of advice and the exits that apply, centred, the first as the accent button: clear all filters (or drop the only one), widen the radius, search anywhere, go up a level, search the whole catalogue, clear the query, then each filter by name when there are several. The catalogue and query exits are new. "Clear all filters (N)" appears when two or more filters are applied, and N counts filter values and ranges only: the button keeps the query, the place and the category. A long filter name wraps inside its button. Pressing an exit moves focus to the results heading.

  `useSearchState()` gains `canClearText` and `canClearCategory`. They are false where `defaultQ` or `defaultCategory` supplies the value, and the matching exit is not drawn there. Code that builds a `SearchStateBag` by hand, such as a typed test mock, must add both fields.

  `<SearchPage renderEmptyExits>` renders the host's node in the empty state, between the advice and the built-in exits.

  New slot `renderEmpty?: (context: { exits: ReactNode; query: string }) => ReactNode` on both components replaces the whole built-in empty state, and `renderEmptyExits` is ignored beside it.

  **Column map.** A map of columns per breakpoint, such as `columns={{ phone: 1, tablet: 2, desktop: 3 }}`, now takes effect. Before, the pane declared the query container on the grid itself, which a container query cannot match, so `tablet` and `desktop` were compared with the nearest query container above the pane and did nothing where there was none. They are now compared with the width of a new wrapper around the grid (class `RESULTS_COLUMNS_BOX_CLASS`): a host that already passes a map can see its column counts change. A host selector that expects the grid as a direct child of its former parent needs checking. A host that applies `resultsColumnsCss` of a map to its own grid must put `RESULTS_COLUMNS_BOX_CLASS` on an element around that grid. With a number or without `columns` there is no wrapper.

## 0.52.4

### Patch Changes

- df25d4b: Links with other schemes are shown as text. Requires `@stapel/core` 0.39.0 or newer.

## 0.52.3

### Patch Changes

- c8547ec: Pinned contract follows stapel-search 0.18.6 (was 0.18.4): contract pin and error catalogue updated.

  - New error code `error.403.delegation_scope` (en/ru/es strings included).

## 0.52.2

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.52.1

### Patch Changes

- Pin to stapel-search 0.18.1: `/suggest` gains the `category_listing_ids`
  degradation — goods-driven rows whose indexed path leaf is not a category id
  are dropped rather than sent with something else in the declared integer `id`,
  so the rows may simply be absent.

  Contract text only, no type change. `degraded[]` is `string[]` on the wire and
  `SearchDegradationKind` is the set of degradations this pair has WORDING for,
  not a mirror of the vocabulary: like its sibling `category_listing_suggestions`,
  the new literal falls to the generic `unknown` arm, which shows the sentence
  with the literal beside it instead of silence.

## 0.52.0

### Minor Changes

- f53eff4: A facet group whose codes are a sibling's children is STAGED behind that
  sibling, and the server decides which groups those are.

  `OptionsRef.parentFeature` says a model group's codes are the children of the
  make group's chosen term. This pair has read that off the category schema
  since `resolveFacetParents` shipped, and a leaf page with a threaded schema is
  the only place that read works: a branch page and a text query carry no leaf
  schema at all, and the server decides staging on the SETTLED query — text
  extraction can supply the parent's value, which no client can reproduce.

  stapel-search 0.18.0 says it on the wire instead. `facet_labels[<slug>]`
  gains `depends_on` (the parent's slug, `null` for an independent axis), `gated`
  (this answer is holding the group shut: no options, and no aggregation was
  paid for) and `parent_missing` (the deep-link case — the request filters the
  CHILD and carries no value for the parent; the filter stays applied), and
  `facet_meta.dependent_facets` reports `staged` or `flat` under both values.
  The pin moves to v0.18.0 and the panel follows the server: `staged` means the
  answer's `gated` decides per group, `flat` means nothing is gated and the
  schema-derived rule is not applied on top, and a server that states neither —
  a pre-0.18 one — keeps exactly the behaviour it had.

  New: `useDependentFacets(groups, values, meta)` publishes
  `{dependsOn, gated, parentMissing, parentLabel}` per group, the parents a
  `parent_missing` child asks to be drawn open, and `onParentChange` — the rule
  that a parent's change takes its dependents' selections with it. It is applied
  inside `useFacetPanel`, so the rail, the phone drawer and both chip rows
  cascade through the seam they already write through: changing, adding to or
  clearing a parent removes the child's filter in the SAME commit — one history
  entry, one request. Committing them separately puts the new make and the old
  model on the wire together, and that request has an honest answer nobody asked
  for.

  In the default skin a gated group renders collapsed and inert — disabled
  header, no focus stop, no options, no count — with the hint that names its
  parent (`search.facets.parent_first`, already in every locale this package
  ships) drawn whether the group is open or not; its opener chip is disabled
  rather than opening an empty sheet; and it remounts when it un-gates, so the
  axis the reader has just unlocked comes back open. A `parent_missing` group
  keeps its selection and forces its parent group open beside it. Order is the
  server's: the answer already places a dependent below the group that opens it.

## 0.51.1

### Patch Changes

- f937f8c: `FacetLabels.level` is nullable, like the `vocabulary` it belongs to.

  The union case — a group fed by several dictionaries — nulls `vocabulary`
  AND `level` in the same answer, and the generated member declares `level`
  optional but not nullable. A fixture captured from that wire did not compile,
  which is the type telling the truth about a shape the server does send.
  Re-declared beside the other documented corrections; this pair reads no
  `level` from here (only `vocabularies[].level` names one it can resolve
  against), so nothing downstream changes.

## 0.51.0

### Minor Changes

- d419615: A facet group fed by SEVERAL dictionaries is still a dictionary.

  `facet_labels[slug].vocabulary` names the one dictionary a group's codes come
  from, and the server nulls it in two different situations: an inline `select`
  with no vocabulary at all, and a group fed by several, where there is
  genuinely no single address. stapel-search 0.17.2 adds `vocabularies` — every
  contributing dictionary, in the order the captions were resolved from — so the
  two nulls can finally be told apart.

  They could not be before, and it showed. `facetGroupIsVocabularyBacked` asks
  the schema first and falls back to the answer when there is none — and a
  parent page has no schema by construction. So the union case nulled the
  singular field, the fallback concluded "not a dictionary", and the panel drew
  a checkbox per value where the searchable sheet belongs — on exactly the pages
  whose lists are longest. The measured shape is a pets root over a cat-breed
  level and a dog-breed level.

  `FacetGroup.vocabularies` carries the contributors whole rather than
  collapsing to the first: "no single address" is a true and useful fact, and a
  client that fetched from a first-of-many address would be reading one
  catalogue for a group drawn from several. What it is enough for is the only
  question the panel asks — which control to draw — and that does not depend on
  how many.

## 0.50.1

### Patch Changes

- ba76c1d: The location line's label outranks antd instead of tying it.

  `LocationSummaryLine`'s label span sets `text-overflow` and `white-space` at
  (0,1,0), and the span lives inside an antd `Button` — whose per-theme class
  carries that same ladder and is injected into `<head>` at runtime, so an equal
  specificity loses on order. antd 6 styles `> span` only inside `Button.Group`,
  so nothing contests it today.

  Doubled anyway. "Nothing contests it today" is what shipped the card type
  scale and two gallery counters inert in this same wave, and a doubled selector
  is behaviour-identical where there is no competitor. Found by
  `stapel/no-inert-typography-override`.

## 0.50.0

### Minor Changes

- f36e9d3: The filter rail builds its choice groups before its ranges, so a counted axis
  it cannot draw keeps its from/to row.

  `buildRangeGroups` removes a range whose slug already has a bucket list on the
  rail — one axis, one control. It was told which slugs those were by the
  server's `facet_meta.counted`, which is not the same set as the one the rail
  draws. On a live flats leaf `square` was counted with thirty-odd bare integers
  behind it, `buildFacetGroups` built no group for it (an `int` is not in
  `FACETABLE_FEATURE_TYPES` — a number is narrowed with two bounds, not a
  checkbox per value), and the rule then dropped its range row in favour of a
  bucket list nothing renders. The total-area filter existed in neither column,
  and an independent walk of the rail's eighteen sections confirmed it.

  Fixed as an ordering change rather than a heuristic. `FacetPanelPane` computed
  `drawable` after the ranges were built; it now computes it first and passes
  those slugs as `countedFacets`. Two heuristics were tried inside
  `buildRangeGroups` and both were wrong — nothing in a feature definition
  separates `square` from an imported `year`, which is a raw int whose bucket
  list IS wanted. Only the rail knows which groups it drew.

  `buildRangeGroups` itself is unchanged and a caller that keeps passing the
  server's list keeps the old behaviour; the field's contract note now says
  which set it wants.

## 0.49.2

### Patch Changes

- 7343edb: A range row is dropped when nothing in the answer carries the field

  `withheldSlugs` is axis-discriminated on purpose — a `year` withheld as a
  GROUP is still a slider — and that rule stands. Zero COVERAGE is a narrower
  fact that cuts across it: no candidate in the result set carries the field at
  all, so a from/to over it can only ever return nothing.

  Measured on a live flats leaf: `living_space` came back `coverage: 0/34` and
  was drawn as a from/to anyway. A row the reader has actually constrained is
  still kept, because a constraint with no control to remove it is worse than a
  dead control.

  Also documents a KNOWN GAP found in the same read and deliberately not
  patched here: `countedFacets` is specified as "the axes that already have a
  bucket list on the rail" and is fed the SERVER's counted list, which is not
  the same set. On that leaf `square` is counted with 30-odd bare integers, no
  group is drawn for it, and the counted-wins rule then drops its range row too
  — so the total-area filter exists in neither column. The fix is to pass the
  DRAWN set, which `buildRangeGroups` cannot compute because it never sees the
  groups. Two feature-level heuristics were tried and both were wrong; the
  second was rejected by this package's own `year` fixture, which is a raw int
  with no vocabulary exactly like `square` and whose bucket list IS wanted.

## 0.49.1

### Patch Changes

- 0e49218: A popular value's count sits inline after the label, not at the column edge

  The row was a flex with the count as a sibling, so a label that WRAPS filled
  its column and pushed the number to the far right, level with the label's
  first line — a three-line entry with an orphan count floating against the
  column edge, nowhere near where the words end. Invisible while every value
  was one word; the wrap fix that let long values fold is what made it appear.

  The reference sets them inline ("Ford 33 008"), and inline is also the only
  arrangement in which the number can follow the last word of a wrapped label:
  a sibling box can only ever sit after the label's whole box, which for a
  wrapped label is the full column width. So the count moves INSIDE the value,
  in the design system's secondary ink read off the live token.

  Pressing the number applies the same value as pressing the word, which is
  what a reader expects of one entry.

## 0.49.0

### Minor Changes

- 3deb721: `<SearchPage openFacetGroups>` — a host can name which facet groups open

  The pane opens the first `FACET_OPEN_GROUPS` groups the server counted,
  which is a guess from the evidence it has. The reference opens a different
  set per section and it is not the busiest axes: a flats leaf opens rooms,
  price and area — what somebody narrowing a flat reaches for, rather than
  what the corpus happens to divide on.

  Absent, and every existing caller, is unchanged. Named, exactly that set
  opens. Slugs the answer does not carry are ignored rather than an error — a
  per-leaf map is written against a catalogue that moves, and a page whose
  schema lost an axis should open one fewer group, not fail to render its
  rail. An empty array is an answer (open nothing), not a fallback to the
  default.

  A group the person has already ticked, and every group while the panel
  search is filtering, still opens regardless: those are facts about the
  session and they outrank any default.

## 0.48.1

### Patch Changes

- 3d97df8: A popular value wraps inside its column instead of over the next one

  `column-width` is a MINIMUM, so the browser hands each row of the popular
  band whatever width the box divides into. antd's `.ant-btn` carries
  `white-space: nowrap`, so a value longer than its column kept its natural
  width and painted OVER the next column.

  Measured on a jobs root at 1440: columns pitched 187px, with a 357px value
  sitting at the same baseline as the value 187px to its right — two labels on
  top of each other, unreadable. Makes never showed it because "Ford" is short;
  the defect was in the block from the start and only a long vocabulary
  revealed it.

  The value now wraps (`white-space: normal`), starts its lines at the column's
  edge rather than centring them the way a button does, and both the row and
  the value carry `min-inline-size: 0` — a flex item's automatic minimum size
  is its CONTENT, which is the other half of how the row escaped its column.

## 0.48.0

### Minor Changes

- f6e5f43: The popular-values band's heading is a pair of TABS, and both of them stay on screen.

  The band drew a caption naming the axis with an «all of it» link beside it.
  Pressing the link swapped the block for the full list and took the caption AND
  the link away with it, so there was no way back to the busiest dozen at all —
  the founder's read of the live site on 2026-09-13, against a reference that
  draws the same control as two tabs which both stay visible.

  `<PopularValuesTabs>` is that control: two tabs on one line, the selected one in
  the page's own text colour and the other in the brand colour, both from the
  design system's roles. `<PopularValues popularLabel>` turns the band's own
  heading into it; `activeTab` says which half is on screen and `onShowPopular` is
  the way back, beside the `onShowAll` this component already had. The component is
  exported on its own because the SWAP belongs to the HOST — the expanded list is
  frequently the host's own block — and tabs that stand over only one of the two
  halves are the same defect on the other one.

  **The roles are not decoration.** Two buttons that recolour each other are, to a
  screen reader, two unrelated buttons: nothing says they are alternatives and
  nothing says which one is in force. So it is a real `role="tablist"` — one tab
  stop, a roving `tabIndex`, `aria-selected` as the state, `ArrowLeft`/`ArrowRight`
  /`Home`/`End` with the selection following focus, and the values box named as the
  `tabpanel` the selected tab controls.

  **The first tab's label is a PROP and that is a boundary rather than a
  preference.** The sentence needs the section noun in a grammatical form nothing
  in the catalogue declares: a category carries a `name` and no plural, no case and
  no gender, and on this fleet's own tree those names include bare imperatives
  ("I will buy", "I will rent") and bare adjectives with no noun at all. A pair
  that glued a word in front of them would be writing another language's grammar in
  TypeScript. The host routed the visitor to this leaf and knows what it is called
  — the same boundary, and the same shape, as the listing pane's `questionTopic`.

  A host that passes no `popularLabel` gets exactly the caption-and-link row it has
  today.

## 0.47.1

### Patch Changes

- f0aa7ca: The rail's open dictionary declares the box it actually draws.

  0.47.0 made `"inline"` the column layout's default dictionary face and left
  `facetGroupReservedHeight` stating one field's height for every dictionary —
  which was true of the closed face and ~280px under the open one. A floor that
  low is not a hole (a low floor is a no-op the moment content exists), but it is
  no protection either, and protecting the FIRST MOUNT is the only reason that
  function exists: on a category leaf the schema is a second read, so the rail
  draws once from the answer and again when the schema lands, and every group
  under a dictionary moved by the difference.

  `facetGroupReservedHeight` now takes the dictionary's face and reserves the box
  plus its rows plus its fold for the inline one — 308px for a heading, eight
  rows and a "Show all", against 310 measured in headless Chromium on the real
  component in a 280px column. The closed faces reserve the field alone and no
  longer add a fold link they never draw (84 → 58px).

  The rows it counts are the BODY's own capped list rather than the outer fold's
  slice, which for a dictionary is every option the answer carried.

## 0.47.0

### Minor Changes

- 116d12c: The rail FINDS a value instead of opening a dropdown, a chained axis waits for the rung above it and says so, and the makes block's «all of it» link rides with its caption.

  Three things the founder read on the live site on 2026-09-13, all of them on a
  cars leaf and none of them about cars.

  **The rail's dictionary axis is the box and its values.** `<SearchPage>`'s
  per-layout default for the column layout was `dictionaryMode="field"`: a
  select-shaped button reading _Any_ with a chevron, which had to be pressed
  before anything could be typed. That is one press between a reader and every
  dictionary axis on the page, and the reference classified puts none there — its
  make axis is a box captioned _enter a name_ with the popular values listed
  under it, open from the first frame. The default is now `"inline"`. The
  objection the field was introduced for — a 418-value vocabulary held open is
  the whole of a 280px rail — is answered by the fold the inline body already
  has: measured in headless Chromium in a 280px column, the axis is 310px tall,
  eight rows and a _Show all_, with nothing overflowing the rail. `"field"` is
  still there for a host that asks for it by name, so this is not a deletion.

  **The chain is strictly sequential.** A catalogue may scope one axis by another
  (`config.optionsRef.parentFeature`): a model level enumerates the models of one
  make, and with no make chosen the level is every model of every make. The
  composer has refused to draw such a field since `dependencyParentOf` shipped;
  the search side had no rule at all, so a model could be picked with no make and
  the press led to an empty feed. `buildFacetGroups` now stamps
  `FacetGroup.awaitingParent` — the parent's slug and its heading — on any axis
  whose parent carries no value, and every surface that draws facets reads it:
  the desktop rail, the phone filter sheet and `<PopularValues>`. The rule lives
  in the MODEL for that reason; a rule applied in one control is a rule the other
  two disagree with.

  A gated axis is NOT unmounted, which is where this differs from the composer's
  answer to the same pointer: a filter rail is a map of the axes a category has,
  and one that vanishes and reappears as you choose is a rail that moves under the
  reader. It keeps its heading, its box is `disabled`, its option rows are drawn
  and switched off, and a line under it NAMES the axis to answer first
  (`search.facets.parent_first`, in all three locales). Nothing about makes or
  models is hard-coded: a catalogue that chains four levels gets four rungs, one
  that chains none gets none, and a pointer naming an axis this page does not have
  gates nothing — a control switched off by a slug nobody can answer is switched
  off forever.

  New in the headless entry: `facetParentSlug`, `resolveFacetParents`,
  `FacetParentGate`, and `FacetGroup.awaitingParent`.

  **`<PopularValues>`' «all of it» link moved into the caption's row.** It was
  under the columns at the start edge, which on a four-column block of twelve
  makes is three rows and a gap below the only words that say what the block is;
  two reviewers walking the storefront missed it, and the reference puts it
  immediately after the caption on the caption's own baseline. Measured in
  headless Chromium at 390, 768 and 1440: the link now sits 12px after the
  caption, on its line, above the values, in the brand colour.

## 0.46.0

### Minor Changes

- 1b8595c: `toolbarLead` — a host node inside the results toolbar row, at its start.

  Nothing could put a control in that row. `<SearchPage>` forwards `toolbarSticky`
  and `toolbarTop` and nothing else about it, and each existing candidate costs a
  row of its own plus the column's gap — about 50px of a page head:

  - `resultsHeader` spans BOTH columns by contract, so it would stand the control
    over the filter rail as well as over the list;
  - `resultsLead` is inside the results column, which is closer, but it renders
    ABOVE the heading row and the toolbar;
  - the pane's own `toolbar` is not forwardable from `<SearchPage>` at all,
    because the page BUILDS that value — the view switch, the sort select, the
    page size and `resultsAction`, in two shapes for phone and desktop. A host
    handed that prop would be REPLACING the pair's controls rather than adding to
    them: it would have to re-implement the row to add one item, and would lose
    the phone/desktop split on the way. That is why this is a lead slot and not a
    passthrough.

  So `toolbarLead` is the mirror of `resultsAction`, which is the same row's
  trailing end. It is taken by `<SearchResultsPane>` and forwarded by
  `<SearchPage>`, and it renders in both shapes of the header: in `"banner"` as
  the first item of the controls row, before the count's own half; in `"compact"`
  as the first item of the toolbar row between the heading and the count. Nothing
  is rendered when a host passes nothing — no box, no gap.

  It is placed AHEAD of the count's half rather than inside it. That half is a
  reservation with a zero flex basis (D466) whose job is to absorb the row's
  slack so the controls do not travel when the number arrives one render later; a
  second elastic item sharing it would split the slack and bring the travel back.
  The new box is sized like the trailing group instead — it keeps the width it
  needs and gives some back below that, with `min-inline-size: 0` so the host's
  own node decides how.

  Measured in Chromium with the styles the row emits, a realistic control beside
  the count and the controls: the row stays **40px and the controls stay flush to
  the trailing edge** at 1088, 840 and 600. On the 390px compact arm the row wraps
  and grows 40px to 52px — a 12px cost on a phone, against ~50px for a row of its
  own.

## 0.45.0

### Minor Changes

- 26b513c: The popular-values band uses the width it is given.

  Measured on the live storefront's `/c/transport` at 1440 (headless Chromium):
  the results column is 1088px and the band's columns box drew **377px** of it —
  three columns of a make and its count — leaving 711px of white and stacking
  twelve values four rows deep.

  Two causes, compounding:

  - `inline-size: fit-content` sized the box to its WORDS, so the pane's width
    was never used;
  - the container-query ladder asked for `breakpoints.desktop` (1200px) before
    granting a fourth column, and this block is the window less a 280px rail less
    the gap — 1088px at 1440. **The top rung could never fire.** The rungs were
    window-scale numbers measuring a container that is never window-sized, which
    is the exact mistake the module's own doc argued a media query would make.

  `columns="responsive"` is now native multicol over a column MEASURE — the same
  mechanism the expanded band next door already uses. The element answers "how
  many columns" from its own width, with no container query, no rungs and no
  hoisted sheet.

  `POPULAR_VALUE_COLUMN_WIDTH` is 150 (was 200), swept in a real browser over the
  live twelve makes and a worst case of the longest make with a four-digit count:
  200/170/160 all give 4 columns and 3 rows in that pane; 150 gives 6 and 2. The
  used column is 155px there and never below 152px at any width swept, so nothing
  wraps — the old claim that a value wraps under its own number below 200 does not
  hold at the default type step.

  Before and after, with the literal styles the component emits:

  | pane   | before                      | after                        |
  | ------ | --------------------------- | ---------------------------- |
  | 1088px | 3 cols, 4 rows, 666px white | **6 cols, 2 rows, no white** |
  | 840px  | 3 cols, 4 rows, 418px white | 4 cols, 3 rows, no white     |
  | 600px  | 3 cols, 4 rows, 178px white | 3 cols, 4 rows, no white     |
  | 380px  | 3 cols, 5 rows (cramped)    | 2 cols, 6 rows               |

  The columns box halves, 68px to 34px.

  The numeric arm is untouched: a host that names a count still gets that many
  words-wide columns, still clamped by `POPULAR_VALUES_MAX_COLUMNS`. That ceiling
  now governs the numeric arm only — the responsive arm has no count to cap and
  needs none, because the measure is the ceiling: no pane, however wide, can
  produce a column narrower than a value and its count.

  REMOVED, and nothing outside this package imported them: `popularValuesLadderCss`,
  `POPULAR_VALUES_CLASS`, `POPULAR_VALUES_LADDER`, `POPULAR_VALUES_STYLE_HREF`.
  ADDED: `POPULAR_VALUES_COLUMN_GAP`, half of the arithmetic that decides how many
  columns a pane buys, so a host sizing a reservation for this block need not
  re-measure it.

## 0.44.0

### Minor Changes

- 77c61cd: `config.facet: false` is honoured on the numeric half of the rail.

  Reviewers on a leaf selling thirteen second-hand laptops were offered a filter
  rail of the parcel's weight, length, height and width, the packing quantity and
  the minimum order — six from/to rows of the seller's own shipping and wholesale
  paperwork, with the one real numeric axis (the battery) among them.

  It was never a data defect. Every one of those slugs carries `facet: false` in
  the catalogue — in both fixture catalogues and on the live stand — and
  `stapel-search` honours it (`_is_facetable`, read off the feature and then off
  its config, defaulting to true): the answer for that leaf counts twenty-four
  facets and none of the six.

  The client threw the flag away on exactly one path. The DISCRETE half is built
  from the answer, which the engine has already filtered; the NUMERIC half walks
  `categoryFeatures` — the raw category schema — and pushed every numeric feature
  as a from/to row without ever asking. So the opt-out worked on every axis the
  server enumerates and on none of the axes it cannot.

  `featureAllowsFaceting` (new, exported) reads the flag the way the engine does,
  off the feature and then off its `config`, defaulting to true so a catalogue
  that says nothing is unchanged. `buildRangeGroups` now consults it. Counted
  from the committed catalogue, 15,121 seller-only numeric occurrences across
  2,642 leaves stop being offered as filters.

  Two exemptions, both already load-bearing elsewhere in this module: a slug THIS
  ANSWER measured (`facet_meta.ranges` — the server publishing bounds for it is
  the server saying it counted it), and a slug the URL constrains, which keeps
  the row that clears it. `isFacetableFeature` reads the same flag, where it is
  the belt against a stale index rather than the fix; an applied filter outranks
  it there exactly as it outranks the type table.

## 0.43.0

### Minor Changes

- A facet option counted at zero is not offered.

  Reviewers walking a live classified at 1024 and 1440 found filter rails printing
  values nothing can match: on a text search the colour axis offered six values
  with a `0` beside them, and on a laptops leaf the condition axis offered its
  "new" bucket at `0`. Each is a pressable checkbox whose only outcome is an empty
  feed. The drill-down facet is reporting what swapping to that value would get
  you, and the shape it reports in is an offer.

  `facetOptionIsOfferable` (new, exported) is now the one predicate for it and
  `FacetGroupControl` applies it once, at the top, so all four shapes obey it — the
  checkbox list, the single-choice pills, the desktop dictionary field and the
  phone dictionary sheet. It keeps exactly two things:

  - a value the reader has ALREADY CHOSEN, whatever its count. Counts come back
    with the slug's own filter removed, but a chosen value the counter never
    returned is built at `0` by `buildFacetGroups`, and hiding it would strand a
    person inside a constraint with no control to clear it;
  - `null`, which is not `0`. "Nobody counted this" and "there are none" are
    different sentences, so a deployment that publishes no counts keeps its whole
    option list and its rail.

  A group left with nothing offerable leaves no titled, openable accordion behind
  either: `facetGroupIsEmptyHeading` now asks the question of the offerable
  options. Its one exemption is unchanged — a vocabulary-backed axis draws a field
  over a dictionary the answer never enumerated, so it works with no live buckets
  at all. The panel's own search matches over the options a group will actually
  draw, for the same reason.

  The rule is the FACET OPTION LIST's alone. Count-bearing controls a host
  composes — partition chips, a vocabulary band — are the host's and print
  whatever the host rules they print.

## 0.42.2

### Patch Changes

- The pinned results toolbar paints OVER the cards that scroll under it

  Measured on a live classified stand at 1440, on a category page scrolled 900px:
  the toolbar (`[data-testid="search-results-toolbar"]`, `position: sticky`,
  `top: 64`, opaque) stood at `z-index: 1`, while a feed card's favourite overlay
  is `z-index: 2` and its photo counter is `z-index: 1`. So the card's heart
  painted on top of the pinned bar and the counter pill tied with it and won on
  document order — reviewers read the same thing at 390, 768 and 1440 in both
  themes, with the card underneath sliced mid-price and, at 390, a word of the
  bar covered mid-glyph.

  The card's own layers are right relative to their card and belong to
  `@stapel/listings-react`; what was wrong is the band. A sticky piece of CHROME
  has to outrank the content that scrolls beneath it, so both pins — the host's
  inline `stickyToolbar` and the default `toolbarSticky` rule set — now read one
  published number, `RESULTS_TOOLBAR_Z_INDEX` (20), the layer
  `@stapel/listings-react` already pins its condensed bar at: above a page's own
  content and well below the range a modal layer uses. The bar still passes UNDER
  the host's header (`<PublicShell>`: 1000) and under antd's popups, so the sort
  select keeps opening over its own row.

  `@stapel/tokens` carries no z-index vocabulary — colour roles, spacing, radii,
  breakpoints and type, and no layering scale — so the number is published from
  this package rather than written twice as a literal.

## 0.42.1

### Patch Changes

- The dictionary facet's values box is a scroll port, and it now looks like one.

  Three things an owner read as broken on a client storefront's cars leaf:

  - **The bar was painted over the count.** The values list («418 makes») caps
    its height and scrolls, and it was getting the platform's scrollbar — on the
    live page the thumb stood on top of the row's last column, so a row counted 5
    and showed a grey strip. The rail's own scrollbar rule set moves to
    `./scrollbar.ts` (same class, same `href`, same CSS text, re-exported from
    `<SearchPage>` unchanged) and the values box mounts it too:
    `scrollbar-gutter: stable` plus the 6px token hairline. The row's count
    carries the gutter's own width as `padding-inline-end` as well, for the
    engines that ignore `scrollbar-gutter` and overlay the thumb anyway. The list
    also opens one step of the scale below the box that filters it, where its
    first value used to read as clipped by the input.
  - **The fold control kept a red ring after a mouse click.** New
    `./focusRing.ts`: a facet control stamps `data-pointer-focus` on itself on a
    pointer press and clears it on the first key it sees or on blur; one hoisted
    rule turns the ring off while that stamp is on. `:focus-visible` was already
    the only thing drawing the ring — it is a heuristic, not a statement about the
    input device, and it fires for a click on a control whose own list has just
    changed under it, which is what a disclosure toggle does. Tab to the control
    and the ring is there; click it and it is not.
  - **`<PopularValues>` spread its columns across the whole pane.** Multi-column
    layout divides the container, so three columns of a block handed a 1100px
    results pane printed a make, 300px of nothing, and the next make. The columns
    box is now `inline-size: fit-content` (capped at `100%`), the column gap is a
    step of the scale, and `columns` is clamped at
    `POPULAR_VALUES_MAX_COLUMNS` (4) — the ladder's own ceiling, now stated for
    the numeric arm too.

  New exports: `RAIL_SCROLLBAR_WIDTH`, `SCROLL_GUTTER_INLINE_END`,
  `SCROLL_LIST_INSET_BLOCK_START`, `POINTER_FOCUS`, `POINTER_FOCUS_ATTR`,
  `POINTER_FOCUS_CLASS`, `POINTER_FOCUS_NO_RING`, `POINTER_FOCUS_STYLE_HREF`,
  `pointerFocus`, `pointerFocusCss`, `POPULAR_VALUES_MAX_COLUMNS`.

## 0.42.0

### Minor Changes

- 51a0d1d: `<SearchPage railScroll>` — the filter rail can scroll with the PAGE.

  The rail has been its own scroll container since it became sticky, and for the
  surface that asked for it that is the right answer. It is not the only one: a
  client storefront's owner reads a second scrollbar standing beside the results
  as a second page, and wants the filter column to travel with the feed in one
  gesture. `railScroll="page"` is that arm — no `overflow-y`, no height cap, no
  `scrollbar-gutter`, no `overscroll-behavior`, and no bar to dress a port that
  is not there. The default is `"internal"`, so no existing deployment changes
  behaviour by upgrading.

  `"page"` is not "sticky off". A rail SHORTER than the room under the host's
  chrome still pins at `railTop`; only a rail taller than the window stands in
  flow, because a stuck box that tall is cut off at the foot of the screen and
  the page scroll — now the only scroll on the surface — cannot reach its last
  controls. Which of the two a leaf gets is MEASURED rather than read off a
  breakpoint (`useRailFits`: the rail's own height against `window.innerHeight`
  minus the offset it carries as `scroll-margin-top`, a `ResizeObserver` for the
  element and a `resize` listener for the window, with zero refused as a
  measurement), because the same catalogue draws four facet groups on one section
  and twenty on the next.

  The rail keeps its own element across a facet change in both arms: the panel
  re-renders inside the box and the box is never replaced, so ticking a filter
  scrolls nothing.

## 0.41.2

### Patch Changes

- chat-react: an inbox row's clock says what distinguishes it, not a full stamp

  The row's clock was `dateStyle: "short", timeStyle: "short"` — seventeen
  characters in Russian — and the cell it lives in is `flex: 0 0 auto`, so every
  one of them came off the counterparty's name beside it. On a 300px row a
  three-word trading name rendered as two letters and an ellipsis, to say a year
  the reader already knows.

  It is now the conventional inbox clock: today → the time alone, this year →
  day and short month, older → the short date. Each arm is still `Intl`, so it is
  the host locale's own order, separators and month names. `formatTime` on
  `<ConversationListPanel>` (forwarded by `<ConversationSplitPanel>`) hands a
  deployment the stamp, the locale and the moment, for an inbox that wants
  "2 hours ago" instead; `inboxClock` is exported so a host can build on the
  default rather than replace it.

  search-react: the phone toolbar's view switch is glyphs, and the pair folds as
  one unit

  At 390px the switch shared a line with the sort select, which holds a floor
  (the width of its own longest label) — so the switch was what gave, and its
  trailing option was cut mid-word behind the select's leading edge, with nothing
  on screen to say a control had been cut. Below the pane's phone breakpoint each
  option is now its glyph, named through `aria-label` from the same i18n keys the
  wide form prints; the compact sort select states its floor as a floor
  (`flex: 0 0 auto`, `min-inline-size: max-content`) instead of shrinking into
  its neighbour; and the two controls wrap as one group, so a short line breaks
  between them rather than through one of them.

## 0.41.1

### Patch Changes

- df257aa: `<SearchResultsPane>`: the results toolbar takes a SECOND line instead of
  leaving the viewport, and the count holds its own.

  Two readings from a six-width walk of a client storefront. At 768 the count
  rendered one GLYPH per line: it sits in the elastic half of the toolbar, was
  handed less width than one of its own words, and wrapped like prose. It is now
  `white-space: nowrap` with an ellipsis — a short phrase holds its line.

  At 360 the sort select ran off the right edge of the screen and was cut
  mid-word: the row was `flex-wrap: nowrap` with a scroll port, and a scroll port
  with nothing on screen to advertise it is not an affordance. The row wraps now,
  with the controls group taking the trailing edge of whichever line it lands on
  (`margin-inline-start: auto`) and folding its own controls rather than being
  cut. The pinned bar's height is still a constant: the leading half has a ZERO
  basis, so the count arriving one render later cannot break the line — only the
  controls group can, and it is on the glass from the first frame. `overflow-x`
  stays as the last resort under a group too wide even to fold.

## 0.41.0

### Minor Changes

- e0a91d0: A colour facet draws the colour the CATALOGUE knows.

  The swatch has been on the rail since 0.38.0 and the live phones leaf never
  drew one. `swatchColor(code)` resolves a design-system colour role, a CSS
  keyword or a hex code, and a catalogue's colour code is none of those: the
  leaf answers `chernyy`, `belyy`, `siniy` — its own transliteration — so the
  axis was recognised, eleven values were captioned, and not one dot appeared.
  That was the right answer for this package, because the hue was data it did
  not have. The gap was in the wire, not in the control.

  It is now in the wire. A vocabulary term has always carried the source
  catalogue's own bag (`Term.extra`, `{"hue": "#1a1a1a"}` on a colour level);
  stapel-vocabularies 0.4.1 exposed it through `terms_with_extra` on both
  resolvers, and stapel-search 0.16.5 ships it on the search answer as
  `facet_labels[<slug>].extras[<code>]`, beside the caption the panel already
  reads.

  **What this pair does with it.** `facetSwatch` asks the catalogue first —
  `termHue(group, code)`, new and exported — and falls through to
  `swatchColor(code)` exactly as before. The order is the whole design: the bag
  is the only source that can ever be right about a transliteration, and the
  name-resolving arms are the only ones that answer on a deployment where no bag
  arrives. Both of those are ordinary — an older server, a resolver without the
  wider read, a level whose terms carry nothing — and all three are
  indistinguishable on the wire, which is correct, because none of them is
  actionable.

  `isColorAxis` gains a third source under the two guesses it already made: an
  axis ANY of whose values carries a hue is a colour axis whatever its slug is
  spelled. That is what reaches a catalogue mapping its colour to `tsvet` and
  publishing it under a key neither `color` nor `colour` matches — the values
  say what the slug does not.

  **A bag is data, not a stylesheet.** Whatever a term carries goes through the
  same `swatchColor` vocabulary a value code does before it can reach a CSS
  property, so a `hue` of `url(javascript:alert(1))`, of `17`, or of anything
  else this package would not accept from a value code resolves to `null` and
  draws nothing. Every other key in the bag is the source catalogue's own and is
  ignored.

  `FacetGroup` carries the group's bags (`extras`, optional, absent when the
  answer sends none or sends an empty map) so the rail, the chip row and the
  popular-values block draw one value the same way without each re-deriving what
  it looks like; `buildFacetGroups` fills it from the answer.

  Regenerated against stapel-search v0.16.5 — `docs/schema.json` gains the
  optional `extras` key on `FacetLabels`, and nothing existing moves. No new
  prop, no new slot, no size raise: `default` measures 33.66 KB against the
  34 KB line.

## 0.40.0

### Minor Changes

- 0552467: The feed pins its sort row, a colour facet shows the colour, and the rail stops
  drawing boxes the page had already decided.

  Five rows of the closing-wave comparison inventory, all on the results feed
  and the filter rail. Two of them are code; three are verdicts, and two of
  those say the gap is in the DATA rather than in this package.

  **The results toolbar pins itself.** `<SearchPage toolbarSticky>`, default
  `true`. The reference pins its sort bar to the top of the window once a reader
  has scrolled into the results (REPORT §24, Surface 2); this pair already had
  the mechanism — `stickyToolbar`, shipped a release ago — and not one
  deployment had turned it on, which is a feature nobody has. The default pins
  at `railTop`: the filter rail's sticky top edge and the toolbar's are the same
  edge (the foot of whatever chrome the host pinned above the page), so there is
  one number and no second one to keep in step. It is a hoisted
  `@media (pointer: fine)` rule set (`toolbarStickyCss`, the offset arriving per
  instance through `--stapel-search-toolbar-top`) rather than an inline style,
  for the one reason a sheet is ever right here: the pin has to be gated on a
  pointer and a media query cannot be written in a `style` attribute. A phone
  therefore keeps its toolbar in flow — a bar standing over a 390px viewport
  spends the fold on chrome the reader did not ask for. The row now also states
  its own box from the first frame (`toolbarRowMinHeight(token.controlHeight)`,
  the discipline `chipRowMinHeight` is written under), so nothing in the feed can
  move when the rule engages. `stickyToolbar` still wins where a host passes it —
  it pins on every pointer, at its own offset — so one row can never carry two
  pins; `toolbarSticky={false}` leaves it exactly where it stood.

  **A colour facet draws the colour.** The reference's colour group shows a
  filled dot beside every value and ours showed the word alone
  (deep/elektronika-telefony.md §3) — on the one attribute whose label is
  strictly worse than the thing itself. Two questions, each answered
  conservatively, because both mistakes are visible on a shopper's screen.
  `isColorAxis` recognises the axis from the slug's HEAD segment with the
  control-type tail stripped (the live phones leaf maps its colour to
  `color_ref_select` and publishes it as `color`; `colorado_region` is a place),
  from the address key beside it, and from `axis_role` the day the canon grows a
  colour one. `swatchColor` paints a value only where its code IS a colour by a
  name that resolves — a design-system colour role first (§68: one neutral
  vocabulary of roles, resolved at paint time, so it follows the brand and the
  dark side), then CSS's own colour keywords, then a hex code a catalogue spelled
  out itself — and returns nothing otherwise, in which case the row draws no dot
  at all. A grey placeholder beside a value nobody named a colour for would say
  "this one is grey".

  **Three verdicts, recorded rather than patched.**

  _The condition scale is the catalogue's, not this pair's._ The census reads a
  5-point condition scale on the reference's phones and a binary on ours. There
  is no collapse in this package to undo: nothing here caps a closed select, and
  the rail draws every counted bucket. The live answer for the phones leaf
  carries exactly two (`novoe` 13, `b-u` 31 over 46 candidates) and the
  category's own `condition` feature declares exactly two options with
  `maxSelected: 1`. Its description says the finer grades are DERIVED from the
  condition blocks and shown on the listing, so the 5-point scale is a display
  value upstream and was never a filterable axis. A rail cannot offer values the
  schema does not have.

  _The label suffix is an importer defect._ The pair reads the heading the wire
  provides (`facet_labels[<slug>].label`), falls back to the feature's own
  `name`, and composes nothing — so a technical suffix in a visible label is a
  feature name, which is data. The specific instance the census caught is no
  longer in the registry; what remains of the class is one orphaned feature
  (`bathroom_multi`, named with a `(multiple)` suffix, referenced by no
  category) and two `(ND)` names under `novostroyka`. Nothing to fix here.

  _The two empty-rail sentences are already one._ The census found the rail
  explaining one cause two ways; `search.facets.withheld` and its plural family
  were deleted in the wave before this one and the withheld case now says
  nothing at all. What was missing is the guard: both of the pair's layouts — the
  desktop column and the phone sheet — now have a test asserting they print the
  same string for the same answer, that it comes from `search.facets.empty`, and
  that no bundle in en/ru/es carries a second sentence for the case to drift back
  into.

  **Three fills, from the owner's tidiness probe on the stand (dark theme).** All
  three are the same mistake in three places — this pair painting something its
  page had already decided.

  `<SearchPage railSurface>` / `<FacetPanelPane railSurface>`, default `"flat"`.
  The filter panel's body painted the raised container ground, and the probe read
  it as a **270 x 1539** filled slab with no radius and no border, standing on
  the page ground for the whole height of the feed: a card shape with none of a
  card's edges. `"flat"` is the substrate's `bare` surface plus the one property
  a bare surface does not set (`color: var(--stapel-text)`) — the same answer
  `categories-react` gave for its grid, its strip and its breadcrumbs. `"panel"`
  restores the old arm whole, for a page whose ground is an image or a layout
  that genuinely wants the filters on their own sheet.

  **The rail's footer bar chooses no colour.** It painted antd's
  `colorBgContainer` in BOTH arms — a second opinion about a colour its parent
  had already taken, and, once the body went flat, a lighter strip across the
  foot of the rail. It now paints the panel's OWN token (`var(--stapel-surface)`,
  or `--stapel-surface-raised` under `railSurface="panel"`) and only in the
  PINNED arm, which is the one with a scroll port under it; a transparent floor
  there would let the options read through the bar. The static arm paints
  nothing and keeps its hairline — the finding is the fill, not the edge.

  **`resultsHeader` takes a box only when it fills one.** The slot is a node, and
  a node that renders nothing cannot be told from one that renders something
  until React has run it — so the wrapper was mounted on the PROP and stood in
  the block-rhythm column as a `1392 x 0` element whenever a host's header had
  nothing to say. An empty child is not free there: the column's gap is charged
  on both sides of it, so two real blocks measured **64px** apart where 32 is
  declared, on every feed page. The wrapper is `display: contents` now — no box
  with nothing inside, exactly one gap with something inside — and the
  `data-testid` survives either way, so a consumer stylesheet carrying
  `[data-testid="search-results-header"]:empty { display: none }` as a stand-in
  can delete it.

## 0.39.0

### Minor Changes

- 97c14d9: A pointer is not a section of this template.

  From the owner's read of 0.38.0 on the stand: the storefront's car page drew
  `All | New 0 | Used 3 | Car rental 0`. Two of those zeroes were a section's
  real emptiness. The third was a count of a wholly different branch of the
  catalogue, under a chip that would have filtered this page by an id path into
  that branch.

  A partition is one template split by a value its children's names express —
  new / used / for rent. A POINTER (`CategoryChild.linked`, stapel-categories
  0.22.0) is another category an operator drew among these children so a person
  can reach it from here. It does not narrow this feed and it has no count of its
  own.

  `PartitionChild` gains `linked?: boolean` and `href?: string`, and
  `<PartitionChips>` splits its items ONCE, above everything that reads them: the
  cells, the roving stop, the value lookup and the arrow keys see only the
  SECTIONS. So a linked child can never be a radio, never draws a count (even
  when a host maps its rows mechanically and hands one over), and never matches
  `value` — a stale address naming a pointer leaves the row on its parent chip
  instead of lighting a pointer up as the chosen section.

  `<PartitionChips linkedChildren>` decides what happens to the pointer itself:

  - `"chip"` (default) draws it AFTER the partitions, in its own row outside the
    radiogroup — a `role="radiogroup"` containing a link announces a choice with
    an option nobody can choose. It is an outlined pill (a hairline, no fill: it
    is a way out of this page, not one of the choices on it) carrying the
    target's name and a trailing arrow, and it is a real `<a href>`, so a
    middle-click or a ctrl/cmd-click opens the target in a new tab and nothing on
    this page changes. A linked entry with no `href` is not drawn at all — a link
    with no address is not a link — and is still out of the partition either way.
  - `"none"` omits it here, for a page whose TILE STAGE already shows the same
    destination as a tile: one destination offered twice, a row apart, is a
    person wondering what the difference is.

  A row with no pointers renders exactly what it rendered before, with no extra
  box around it.

  The `default` size budget goes 32.75 → 33.25 KB, measured and written into the
  entry's own note (32539 → 32779 B, dependencies held constant): 29 B over the
  old line, and a ceiling that fails on 29 B of a shipped defect fix is a gate
  proving nothing.

## 0.38.0

### Minor Changes

- 552cca2: The rail's scrollbar is the skin's, and one token spaces every block on the page.

  Two findings from a walk of a live storefront's category page in the dark
  theme, both of them a decision nobody had taken.

  **`<SearchPage railScrollbar>`** — default `"styled"`. The rail stays its own
  scroll container: filters that stay put while the results move under them are
  the whole point of it, and a page that scrolled for the rail would send a person
  back up to the controls after every tick. What was never decided is the BAR. An
  `overflow-y: auto` box gets the platform's, and the platform's is a grey chrome
  strip standing beside the filters. `"styled"` replaces it with the skin's own,
  from the tokens, in both themes: a 6px track, no arrows, no track fill, and a
  thumb that is transparent at rest and arrives on `:hover` of the rail (a pointer
  scrolling inside it) and on `:focus-within` (a keyboard doing the same), with
  `scrollbar-gutter: stable` so the panel's right edge does not move when it
  appears. Both vendor forms, because they are not alternatives — Firefox reads
  `scrollbar-width`/`scrollbar-color`, WebKit reads the `::-webkit-scrollbar`
  pseudo-elements — and under `(pointer: coarse)`, where neither hover nor focus
  ever fires, the thumb stands. `railScrollbar="system"` hands the port back to the
  platform untouched and mounts no rule set at all. `RAIL_SCROLLBAR_CLASS` and
  `railScrollbarCss()` are exported for a host that mounts the panel itself.

  **`<SearchPage blockRhythm>`** — default `"token"`. The distance between two
  blocks on this page was `spacing[4]` written inline on the root `<Flex>`: 16px
  is a form's field spacing, not a page's section spacing, and the blocks read as
  one column with no seams. Every gap now comes from ONE pair of custom
  properties, declared as a usage and not as a definition —
  `var(--stapel-block-gap, 32px)`, and `var(--stapel-block-gap-compact, 24px)` on a
  coarse pointer or under the tablet edge — so a host, a container or a brand sets
  the property once, anywhere above the page, and every block moves together. Each
  direct block's outer margin is reset in the same rule set, because a block with a
  margin of its own is a second opinion about a distance the gap already states.
  `@stapel/categories-react` declares the same two property names, so one
  declaration tunes both halves of a category screen. `blockRhythm="legacy"`
  restores the flat inline gap for a host whose layout was measured against it.

  Both defaults are the NEW behaviour on purpose: neither the system scrollbar nor
  the 16px gap was a design anybody chose — they are what a scroll port and a
  vertical `<Flex>` do when nobody says otherwise.

## 0.37.0

### Minor Changes

- dc87cc0: **Three boxes this pair was letting a storefront hold.** All three were measured on a live stand, and all three are the same defect: a control whose size arrives with the answer instead of with the first frame.

  **The phone chip row reserved 44 where it renders 32.** `CHIP_ROW_MIN_HEIGHT` was a constant, `44 + spacing[1] * 2` — the phone touch floor plus the row's focus-ring bands. But the shared skin raises `controlHeight` to 44 only BELOW the tablet breakpoint: at 768–1023 the chips are 32px buttons and the row renders 40. So from 768px up the reservation stood 12px taller than the row it stood in for, and the results pane ROSE by exactly those 12px the moment the row landed — the shift the reservation exists to prevent, pointing the other way. Measured on a category leaf: 0.00016 CLS at 390 and 0.0725 at 768. It is now `chipRowMinHeight(token.controlHeight)`, read out of the theme the chips are drawn in — the discipline the APPLIED row next to it was already written under. `CHIP_ROW_MIN_HEIGHT` is replaced by `chipRowMinHeight()`: a host laying out around the row asks for the height at the band it is drawing in, because there is no one number that is right at both.

  **The compact sort control grew by 115px when the answer landed.** `<SortSelect compact>` draws the sort the SERVER applied, which for an address naming no `sort` is only known a round trip after the first paint — so the control painted as a bare caret and then grew by the width of its label, the caret's own box moving from x=22 to x=137. The floor was `minWidth: 0` written INLINE, so no consumer stylesheet could hold the box either. It now reserves the width of the longest label it can be asked to show, measured by the browser at the font it will show it in: an `aria-hidden` sizer stacked with the select in one grid cell. Not the desktop arm's 200px — that number wraps a two-control toolbar onto two rows at 390px — and not a pixel guess, which would be wrong in every locale but the one it was written in (`longestSortLabel` and `SORT_SELECT_CHROME` are exported for a surface that lays out its own toolbar).

  **The results pane had no handle.** Its root carried no id, class or test id, so the only hold a consumer had on it was its position among its siblings — the height of the feed was being reserved through `#search-page > :last-child`, a selector that silently starts addressing something else the day the page grows another child. The root now carries `data-testid="search-results-pane"`, and the reservation it was standing in for is a prop: `<SearchResultsPane reserve>` (forwarded as `<SearchPage resultsReserve>`) holds a block-size floor while the FIRST answer is in flight and drops it when the rows land — a floor left standing under a short page would hold a gap open under it for the rest of the session.

  The `default` size budget goes 32.5 → 32.75 KB: measured with dependencies held constant, this package's src before and after is 32.10 → 32.25 KB — 150 B, against a hand-guessed height, a sibling-count selector and two stylesheet rules a consuming storefront can now delete.

## 0.36.1

### Patch Changes

- 3a7321e: search: two things stop moving when the answer lands late (D465, D466), and two levers a host could not reach

  Both defects were measured by a desktop walker on a live stand, and both are the
  same shape — chrome drawn from the ANSWER while the row or column around it is
  still drawn from a HOLD, committed in one place and relocated when the hold ends.

  - **D465, the rail's footer bar.** On 9 of 12 loads the answer arrives before the
    category schema. The panel holds its whole group list while the schema is in
    flight, but the footer bar reads the count and the active filters — which come
    from the answer — so it mounted under the loading box at
    `data-facets-schema="pending"` and travelled down the rail when the groups
    replaced it (CLS 0.0056 at 1280, 0.0018 at 1920, 0.0076 at 1100; schema-first
    loads drew the rail in one commit and shifted nothing). The bar is part of the
    settled rail, so it now waits for it: nothing mounts in the hold that the
    settled rail will move.
  - **D466, the results toolbar.** The count renders nothing until the answer
    lands, so a row spaced by `space-between` held ONE item in the first frame and
    two in the second — moving the sort/view control from the leading edge to the
    trailing one as the number arrived (x 328→459 at 1280, 564→863 at 1920,
    312→796 at 1100, and the same jump on a seller's page). The row now always
    carries a leading box for the count, and it is the only half that grows: the
    control's trailing edge is the row's in every frame, whatever the count says
    or whether it says anything at all. A host reserving the count's width locally
    to work around this can delete that.

  Two additions, because neither was reachable from outside the pair:

  - **`<SearchPage footerBar>`** — the footer bar writes its own `display` inline,
    so a consumer stylesheet could only suppress it with an `!important`, and the
    page hard-coded `"static"` for the column and forwarded nothing. The per-layout
    defaults are unchanged (`"static"` in the column, none in the sheet); a host can
    now pass `false` to draw its own count under the rail, or `"sticky"` to pin it.
  - **`PartitionChild.count`** — the chip draws a section's total itself, in the
    muted weight every other counted control on the page uses. A host with the
    number had exactly one string to put it in (`name`), so the count rendered in
    the same weight as the word beside it. Optional and additive: an absent count
    draws nothing, because an absent count is not a zero.

  Size budget for the skin raised 32.25 → 32.5 KB by measurement (32.01 → 32.10 KB,
  90 B for the two levers; the D465/D466 fixes are themselves a net 30 B smaller).

## 0.36.0

### Minor Changes

- 83f8d89: `<SearchPage>`: the filters sheet is controllable, and its header can close it.

  The page owned `sheetOpen` and published only `defaultFiltersOpen` — an INITIAL
  value. A storefront that renders a partition or axis row in `filtersHeader` and
  NAVIGATES on a chip press therefore had nothing to close the sheet with: the
  route changed under a drawer that was still standing, and the new page opened
  behind it.

  Two seams, and a host takes whichever it needs:

  - `filtersOpen` + `onFiltersOpenChange(open, reason)` — React's usual
    controlled/uncontrolled contract. Pass `filtersOpen` and the page keeps no
    copy of the state; leave it out and nothing changes. The callback fires in
    both modes, so a container that only wants to WATCH the sheet does not have
    to own it, and `reason` says which move it was: `"open"`, `"apply"` (the
    footer committed), `"dismiss"` (the X, the scrim, Escape) or `"consumer"`.
  - `filtersHeader` may now be a function handed `{ closeFilters, open }` —
    the close without lifting any state, for the header whose own control ends
    the search it sits inside. The node form is untouched.

  The uncontrolled page behaves exactly as before. New exported types:
  `SearchFiltersOpenReason`, `SearchFiltersHeader`,
  `SearchFiltersHeaderSlotProps`.

## 0.35.0

### Minor Changes

- 7a46d91: search: the rail is drawn ONCE, in the shape the schema gives it (p41)

  A plain cold load of `/c/transport-avtomobili` at 1440 read **0.0586 CLS** with
  `facet-group-make` moving 152px and `facet-group-model` 76px, `search-results`
  among the sources, on four storefront heads across 0.33.1 and 0.34.0. Every
  other route is ≤0.006 and a partition press is 0.005 — which is the reading
  0.34.0 was cut for, and it is why nothing in 0.34.0 touches this one:
  `FacetPanelBag.refreshing` is never `true` on a first load, so the floor each
  group stands on while an answer is in flight **does not exist in the one pass a
  cold load is made of**.

  **What moves the rail is not a late answer, it is a late SCHEMA.** On a
  category page the feature list is a separate read from the search — a different
  service, a different arrival time — and `categoryFeatures: undefined` says two
  different things: "this category hangs no schema" and "the read has not
  answered yet". The panel cannot tell them apart, so it draws the rail the
  moment the answer lands, with no schema, and draws it AGAIN when the schema
  arrives. Both halves of a group's geometry are functions of that schema.
  Measured here against the live cars answer, same envelope, schema on and off:

  | axis                | no schema        | schema                     |
  | ------------------- | ---------------- | -------------------------- |
  | `make_ref_select`   | checkbox, 3 rows | **dictionary** — one field |
  | `model`             | checkbox, 3 rows | **dictionary** — one field |
  | `accident`, `color` | checkbox rows    | **segmented** pills        |
  | the order           | evidence         | schema-required first      |

  Three shapes and two orders, one frame apart, on every cold load. Three parts
  close it, and the first is the one the reading is about:

  - **`<SearchPage categoryFeaturesPending>` / `<FacetPanelPane
categoryFeaturesPending>`** — the third state `categoryFeatures` never had. A
    host passes its schema query's own pending flag; the panel then keeps the box
    it _already_ reserves for a load in flight (`data-facets-schema="pending"` on
    the rail) instead of drawing a rail it is about to re-shape and re-order.
    Default `false`: a surface that never had a schema to wait for is byte-for-byte
    unchanged.
  - **every group stands on a DECLARED box from the frame it mounts in** —
    `facetGroupReservedHeight` states a height per SHAPE (a dictionary's closed
    face is one field however many values the vocabulary holds; a checkbox group
    is one line per shown row; a segmented group is a wrapping row of pills), and
    it is deliberately a shade under what the skin draws, because the reservation
    is a `min-block-size` floor: under is invisible, over is a hole nothing fills.
    The measured height 0.34.0 introduced is still preferred, and still only
    while an answer is in flight — `data-reserved-source` says which of the two a
    box is standing on.
  - **`<SearchPage filtersHeaderReserve>`** — the host's own band above the rail,
    in flow from the first frame. A category page's partition row is two chained
    catalogue reads behind the search answer, so it used to drop in over groups
    that were already drawn; with a declared height the row lands INTO its box.
    The pair never guesses the number: the height of a control it does not own is
    not the pair's to know.

  A storefront closes p41 by passing the flag it already has — its features
  query's `isPending` — beside the `categoryFeatures` it already passes.

## 0.34.0

### Minor Changes

- 723b1bb: search: the rail holds its ground while the next facet answer lands (p43)

  **CLS 0.0586 on a partition press.** The rail itself survives — the pair has run
  `placeholderData: keepPreviousData` for three releases, so nothing unmounts —
  and what the reading measured is the window after it: `facet-group-make` and
  `facet-group-model` changing size as the new axis's facets arrive, each taking
  every group under it along.

  The panel could not tell a skin that the answer in hand was the previous one, so
  nothing could hold still. Now it can:

  - `useFacetPanel` reads its envelope with
    `loadStateFromQuery(query, { keepPrevious: true })` (`@stapel/core` 0.26.0),
    and `FacetPanelBag` carries **`refreshing`** — `true` exactly while a newer
    answer is in flight over an older one, never on a first load;
  - `<FacetPanelPane>` declares **`data-facets-refreshing`** on the rail
    (`search-facets`), always `"true"` or `"false"` so a host's rule has one
    attribute to hang on instead of racing the pair's queries to work it out;
  - every facet group **stands on the height it was last settled at** while that
    is on: its own last measurement, taken in an effect and held in a ref, applied
    as a `min-block-size` floor and published as `data-reserved`. A floor and never
    a cap — a group that needs more room still takes it — and it is released with
    the answer, so no group is permanently stuck at the tallest it has ever been.
    Nothing is measured, and nothing reserved, while refreshing: a reserved box
    would otherwise remember its own reservation and the floor could only ratchet
    up.

  `<FacetGroupControl>` takes the same `refreshing` prop, defaulted off, so a host
  mounting one directly is unchanged.

  The `@stapel/core` peer floor moves to `>=0.26.0` for the `keepPrevious` option.

  Measured with dependencies held constant, this package's src before and after:
  `dist/default` 31.43 → 31.51 KB (80 B), limit 31.5 → 31.75 KB.

## 0.33.1

### Patch Changes

- 182a3b4: search: what pins on a results page is one row of controls, and the partition's arrow keys work more than once (D452, D454)

  **D452 — the heading is out of the pinned block, and has the column to itself.**
  Measured on the stand: the pinned results block on `/s` was **100px** at 1440
  and **150px** at 1280. Both numbers are one `<h1>` wrapped to two lines. In the
  wide header shape the heading was the leading flex item of the very block that
  pins, the `nowrap` controls row beside it (count, sort, page size, view switch)
  took the width it needed, and the heading was left a **415px** sub-column of a
  1200px measure — so the page pinned a third of a laptop's fold under the header
  while the feed scrolled past it.

  The heading is now a row of its own at the column's full width
  (`search-results-heading-row`, `inline-size: 100%`), and
  `search-results-toolbar` — the element `stickyToolbar` acts on — is the
  controls' line alone, which is what `header="compact"` already did. Nothing
  about a heading belongs in a pinned bar: it is read once, and its length is the
  HOST's (`resultsHeading` carries a surface's own sentence), so it is the one
  element on the page whose height this pair cannot bound.

  Visible change for a wide-shape host: the heading and the controls are two rows
  rather than one line, separated by the results column's own gap. `resultsHeading`,
  `resultsHeadingLevel`, `resultsHeadingVisible`, `RESULTS_TOOLBAR_CLASS` and
  `stickyToolbar` are unchanged; a host reaching _into_ the toolbar for the
  heading with a descendant selector must aim at `search-results-heading` instead.

  **D454 — the segmented partition keeps the focus across the choice it just
  made.** Measured on the stand: the first `ArrowRight` moved the rail from "all"
  to "new" and navigated — correct, the choice IS a `category` in the URL — and
  after the navigation `document.activeElement` was `BODY`. Every further arrow
  press then did nothing, so a keyboard user got exactly one move per Tab into the
  row.

  Choosing re-renders the surface and, while the new category's children are
  resolved, takes the rail down and puts a new one up: new `input`s, a new antd
  `useId()` name, and the focus left on `<body>`. `<PartitionChips>` now restores
  it to the chosen cell after an arrow press — in both variants, on a re-render
  and across a remount — and only after an arrow press, so a page that was loaded,
  clicked or scrolled is never grabbed. Within one mount it also brings the focus
  and the selection back together, which is what makes the control's own focus
  ring (painted on the checked cell) agree with where the keyboard actually is.

## 0.33.0

### Minor Changes

- 1cdb4eb: search: the rail and the results toolbar can both be told where the page's chrome ends

  Both columns of `<SearchPage>` pin something, and a deployment with a fixed
  header could state neither of them without reaching around the pair.

  - **`<SearchPage railTop>`** — where the filter rail's sticky top edge sits. The
    rail is `position: sticky; top: 0` written INLINE, and an inline declaration is
    beaten by nothing but `!important`, so the fleet's storefront carried that
    `!important` as the only rule in its repo aimed at a pair's own geometry —
    which meant the first 56-64px of the rail (its heading and its first control)
    sat behind the header everywhere else. A number is pixels; a string is taken as
    written, so `railTop="var(--stapel-header-height)"` reads the height
    `@stapel/shell-react`'s `<PublicShell>` now publishes rather than restating it.
    The rail's internal height cap moves WITH the offset — a rail pushed 64px down
    the window whose cap is still `100dvh` ends 64px past the foot of the screen
    and its last control is unreachable. `railStyle(top)` is exported for a host
    laying out its own column.
  - **The results toolbar has an element of its own, in BOTH header shapes.**
    `data-testid="search-results-toolbar"` and the class `RESULTS_TOOLBAR_CLASS`
    (`"stapel-search-results-toolbar"`) are on the row that carries the sort, the
    view switch, the page size and the count: in `"banner"` that is the wide header
    block (heading at one end, controls at the other, one line, already a direct
    child of the results column), in `"compact"` the toolbar row alone. It had no
    class, no test id and, in the compact header, no parent but a ~112px stack, so
    a host that wanted it pinned needed a `:has()` on the heading beside it, a
    `display: contents` and this pair's own rail breakpoint restated in a media
    query — three rules aimed at a shape the pane could change under them.
  - **`<SearchResultsPane stickyToolbar={{ top }}>`**, passed through from
    `<SearchPage stickyToolbar>`. It pins the row the pane ACTUALLY drew, which is
    why it is a prop and not a stylesheet: the pane knows which shape it is in and
    a sheet has to guess. Net-zero in flow — `position`, a layer and the `surface`
    background, and not one pixel of padding, because a bar that grows room to
    breathe has to give it back and which spacing that is belongs to the host. And
    no second sort control: there is exactly one on a results page and this pins it
    where it stands.
  - **The toolbar row is one line that cannot become two** — `flex-wrap: nowrap`,
    `min-inline-size: 0`, `overflow-x: auto` and a thin scrollbar, in both shapes. The count arrives
    with the answer, one render after the toolbar is on screen; a row that wraps
    grows a second line at exactly that moment, and a bar that grows while pinned
    pushes the first cards of the feed down under the reader's eye.

  **One visual change, and only on the phone**: the compact header's stack now
  draws no box of its own (`display: contents`), so its heading, toolbar and count
  are items of the results COLUMN — which is what a sticky row needs, since
  `position: sticky` travels inside its parent and a toolbar nested in a 112px
  stack can move 112px and no further. The gap between those three is therefore
  the column's rather than the stack's. Everything else is unchanged for a host
  that passes neither new prop.

  Size: `dist/default/index.js` 31.05 → 31.2 KB measured with dependencies held
  constant (150 B); the ceiling moves 31.25 → 31.5 KB.

## 0.32.8

### Patch Changes

- e4797ce: `<PartitionChips variant="segmented">` renders the control it declares.

  The row carried `data-variant="segmented"` and `role="radiogroup"`, and inside it the walker counted `.ant-segmented` **0** and `input[type=radio]` **0** over plain `ant-btn` cells — on both axes of two categories (D304). The ARIA was real (`role="radio"`, `aria-checked`, a roving tabindex, arrow keys), but the control named in the DOM did not exist, and ~30 lines of this file re-decided joined-row geometry the design system already owns.

  The segmented arm is antd's `Segmented` now: `.ant-segmented`, one real `input[type=radio]` per cell under a shared `name`, and with it the browser's own single Tab stop and arrow keys. The declaration is unchanged (`data-variant="segmented"`, `role="radiogroup"`, the group's `aria-label` still the axis's own name) and so is the contract — `value: string | null`, `onChange` reporting `null` for the parent, controlled, nothing kept here.

  What moves for anything reading the DOM: the chosen cell is the radio's **`checked`** rather than `aria-checked` on a button (`aria-checked` is how a button fakes what a radio has), and it carries `.ant-segmented-item-selected`. The per-cell test ids (`partition-chip-<path>`, `partition-chip-all`) stay where they were, on the cell's own label, now with `data-checked` beside them so a probe reading a snapshot still has the chosen cell without asking the accessibility tree. A keydown belongs to the cell's input.

  The `chips` variant — the phone's wrapping pill row — is untouched: same buttons, same `role="radio"`, same `aria-checked`, same roving tabindex.

  Ceiling raised 31 -> 31.25 KB. Measured with dependencies held constant, this package's src before and after: 30.95 -> 31.05 KB.

## 0.32.7

### Patch Changes

- 8355421: **The column count a host asked for was inert in a browser.** `<SearchResultsPane columns>` / `<SearchPage resultsColumns>` emitted a real sheet — a fixed `repeat(N, minmax(0, 1fr))` rule, or a base rung plus `@container` rungs for a map — and hung it on a class on the results grid. The pane also wrote `grid-template-columns: repeat(auto-fill, minmax(260px, 1fr))` as an INLINE style on that same node, and an inline declaration beats a stylesheet at any specificity. A stand set `{ phone: 1, tablet: 2 }` and measured pure auto-fill: two columns at 759px, one at 448, two at 900, three at 1199. Every unit test on the emitted CSS string stayed green, because none of them read the rendered node.

  The pane no longer writes the auto-fill default when the host has an opinion: a fixed count is written INLINE (one number, no cascade to run) and a map leaves the property unset inline so its own rungs are the only ones in play. Because there is then nothing inline to inherit from, the map's sheet always states its base rung — the `phone` count, or the auto-fill default when `phone` is left out, so "a key left out inherits the rung below it" still holds. `data-columns` and the class are unchanged, and the tests now read `style.gridTemplateColumns` off the rendered grid rather than the string the generator returned. `RESULTS_AUTO_FILL_COLUMNS` is exported for a host that wants to state the same default itself.

  **`<SearchPage railFrom>` — where the filter rail takes over from the sheet.** The changeover was `useDialogSurface()`, i.e. the token `tablet` edge, because that is where a DIALOG stops being a bottom sheet. For this layout that is often the wrong number: at 768px the 280px rail leaves the results a 470px column, one card wide, and worse than the sheet it replaced. `railFrom={1024}` moves the threshold to where a deployment's cards actually fit beside the rail; below it the filters are the sheet. It is read live off the viewport through one `matchMedia` handle in a `useSyncExternalStore` — the shape `useDialogSurface` uses — so the first client render already has the answer and rotating a tablet across the threshold swaps the surface without a reload.

  **`<SearchPage filtersLayout>` is a real prop.** Its documentation called itself a test override; it is the PINNED answer, for a page rendered inside a phone-width container that is not the viewport (a preview frame, an embedded panel, a split view) or a surface that is a column by product decision at every width. It still wins over `railFrom`.

## 0.32.6

### Patch Changes

- The phone's results caption stops being clipped when the host wrote it.

  `<SearchResultsPane header="compact">` — the arm `<SearchPage>` picks below the sheet breakpoint — hid the results heading unconditionally. For the pair's own word that is right: "Results" over a list of results, on a screen whose fold holds four things, says nothing the person did not just do, and clipping it keeps it in the document for a screen reader. A caption the HOST supplied is the opposite — it is the page's own name, passed with `resultsHeadingLevel={1}` because on a results screen it IS the page's heading — and the phone rendered it into a 4×4 pixel box.

  So the default is now the honest one: a host-supplied `heading` is drawn in the compact arm, the pair's own is not. `<SearchResultsPane headingVisible>` (and `<SearchPage resultsHeadingVisible>`) overrides either way, for a host whose app bar already carries the title or one that wants the pair's word on screen. The banner arm is untouched — it never hid anything.

## 0.32.5

### Patch Changes

- `<SearchResultsPane columns>` (and `<SearchPage resultsColumns>`) — the results grid's column count, said out loud.

  The grid is `repeat(auto-fill, minmax(260px, 1fr))`: as many readable cards as fit, no breakpoint table to maintain, one column on a phone by the same declaration. That is the right answer for the default card and the wrong one for a deployment whose cards are taller or wider than it — and such a host had exactly one way to say so, an `!important` rule on this pane's grid from outside, against a declaration it could not read back.

  `columns` takes a number (that many tracks at every width, `minmax(0, 1fr)` so one long unbroken title cannot widen the row) or a map keyed by the token breakpoints — `{ phone: 1, tablet: 2 }` is the two-cards-per-row tablet SERP this exists for. The map is emitted as a hoisted `@container` sheet and measured against the **block**, not the window: the results column is the window minus a 280px filter rail, so a media query would hand it a desktop count at a width the cards never have (the same rung ladder `<PopularValues columns="responsive">` already climbs). `layout="list"` ignores it, because one row per result IS one column, and `renderResults` still replaces the arrangement entirely.

  It is on `<SearchPage>` as well, as `resultsColumns`: the page is what a storefront mounts on `/s` and `/c/:slug`, and a prop that exists only on the component nobody mounts is a prop nobody has.

  Ceiling raised deliberately: the `default` bundle 30.40 → 30.65 KB, measured with dependencies held constant, 30.5 → 31 KB.

## 0.32.4

### Patch Changes

- Two reserved boxes that now hold the height of what actually lands in them.

  **The applied chip row reserves its own box.** `<FilterChips mode="applied">` cannot NAME a slug before the answer arrives (a caption that changes under the reader is worse than one that arrives), so it drew nothing at all and then appeared — the results dropping by a row on every address that carries a filter. It now holds one chip's height while the answer is in flight AND the address names constraints (`f.*`/`r.*`), and nothing at all otherwise: a settled answer with no chips renders nothing, exactly as before, and a search with no filters reserves nothing, because for that search "no row" is the honest answer. The height is measured out of the theme the chips are drawn in — antd's `controlHeightSM`, 24px on a desktop and 44px under the fleet's phone touch floor, plus the row's two bands of focus-ring room — so it is right on both surfaces instead of right on the one it was written against. `appliedRowMinHeight()` is exported for a host that lays out around it.

  **The other-sections slot measures the line it stands in for.** `<OtherCategoriesLine>`'s reserved band was one text row on every surface. On a phone the line is two: the label is most of a 390px row on its own, so the first entry lands on the second row, and the collapsed line is clamped at two — one row reserved for a two-row line is a shift of exactly the row nobody reserved, which the measured storefront paid for by holding a second row it had to guess the height of. `otherCategoriesSlotHeight({ entries, phone })` computes it from what the line already knows (the surface, how many entries it will print, its own clamp) and BOTH the band and the drawn line are measured with it, so they cannot drift apart. A slot with no entries yet stays one row — that is the label alone.

  Measured with dependencies held constant: the `default` bundle 30.31 → 30.4 KB, inside its 30.5 KB ceiling.

## 0.32.3

### Patch Changes

- 4b057ff: "Search in other categories" no longer mounts late, or grows a row at a time

  The line's rows come from the answer that drew the cards, but the NAMES are the
  host's, and a host whose catalogue is a read of its own answers `undefined` for
  every path until its request lands. A row nothing can name is dropped, so the
  line was empty, then partly full, then full: 0.054 CLS for the late mount on a
  phone SERP, and 0.148 where the names arrived one at a time and the line grew
  onto a second row.

  Two changes close it. The height of one line is reserved from the frame the
  SECTIONS are known — not the frame the names are — whenever a line is actually
  expected, and the drawn line carries the same floor, so the band and its
  content are the same height by construction. And `categoryNamesPending`
  (threaded through `<SearchPage>` and `<SearchResultsPane>`) lets the host say
  its reads are still landing: while it is `true` the line draws nothing into the
  reserved band, and when it turns `false` the line is drawn once, whole. Rows
  nothing will ever name still reserve nothing.

## 0.32.2

### Patch Changes

- `pinnedFacets` on `<SearchPage>` reaches the panel.

  The prop was declared and documented on `SearchPageProps` — "slugs pinned
  above every other group" — and never forwarded past the page: `SearchPage`
  did not destructure it, `SearchPageBody` had no slot for it, and the
  `<FacetPanelPane>` call it renders never received it. A host pinning a facet
  through `<SearchPage>` (rather than mounting `<FacetPanelPane>` directly) got
  the plan's own order back, silently.

  `pinnedFacets` now travels `SearchPage` → `SearchPageBody` → `<FacetPanelPane>`.
  Both places the page draws the panel — the desktop rail and the phone
  sheet — render the same element, so the one prop reaches both without a
  separate seam for either.

## 0.32.1

### Patch Changes

- c792fd1: The filter rail draws ONE control per axis.

  A slug can be a choice and a measurement at once — an imported `year` is a
  vocabulary in the catalogue and a measured range in the plan — and the panel
  drew both: a checkbox group of years and, further down the same rail, a
  from/to picker over the same field. Two controls writing one filter, neither
  showing what the other did.

  `buildRangeGroups` now takes `countedFacets` (the answer's own counted slugs,
  `FacetPanelBag.counted`) and drops a range row for an axis that already has a
  bucket list. The counted half wins because it is the one with evidence in it:
  a number per value, not two ends. `<FacetPanelPane>` and `<FilterChips>` pass
  it, so the desktop rail and the phone chip row cannot disagree; both take
  `bothAxes` for a surface that genuinely wants the two. A CORE axis (price) is
  exempt — the server reserves that slug — and a range the URL constrains keeps
  its control whatever else is on the rail.

## 0.32.0

### Minor Changes

- a24aa38: One panel, and every axis in it has a name — regenerated against stapel-search 0.16.0.

  **The contract.** `facet_meta.ranges` is no longer two numbers per slug: each
  entry is a `RangeAxis` carrying `label` + `label_translatable` (resolved from
  the same feature definition a group heading comes from, or this library's own
  key for a core axis), an optional `unit` (the definition's `postfix`, or a
  convertible family's BASE unit — the one a client cannot derive), and `order`.
  `facet_meta.withheld[]` is a `WithheldAxis`: every row now names `axis`
  (`group`/`range`) and `reason` (`coverage`/`unlabelled`). `facet_labels[<slug>]`
  gains `order` on the SAME scale, which is what makes a single panel order
  possible at all.

  - `buildRangeGroups` captions a row from the answer first, the schema second,
    and **never from the slug**: an axis nobody named is dropped rather than
    drawn as `doors` or `kilometrage` over a from/to picker — the exact chip row
    a live board shipped. The one exemption is a slug the URL constrains, which
    always keeps the control that removes it. It also takes `withheld` and does
    not resurrect from the category schema an axis the answer declined to offer.
    `RangeGroup` gains `order` and `named`.
  - **Groups and ranges are drawn as one sequence** (`orderPanelItems`, new).
    Pinned slugs first — `pinnedFacets` now reaches both halves, so a host's
    `partition → make → price → year` holds — then everything the plan numbered,
    then the band order the rail always had (core ranges, groups, measurements)
    for anything nobody numbered. `FacetGroup` gains `order`.
  - **An empty facet group draws nothing**, not a heading over an empty box
    (`facetGroupIsEmptyHeading`, new). A dictionary axis is the exemption: its
    control is a field over a vocabulary the answer never enumerated.
  - **One «Apply» per panel**, not one per row. `RangeFilterRow` takes `onDraft`
    and `onCommit` and reports its draft instead of owning a button; the panel
    collects and commits them in ONE state change through the new
    `SearchStateBag.setRanges` / `FacetPanelBag.setRanges` (`setRange` twice in a
    tick applied the second axis and silently dropped the first).
  - `<SearchPage categoryFilter={false}>` (and `<FacetPanelPane categoryFilter>`)
    removes the «Category» pane entirely — no cascade, no placeholder, and no
    raw-id fallback printing `32/149/163` at a shopper on a page whose category
    the reader walked a tree to reach.
  - `<SearchPage resultsLead>` / `<SearchResultsPane lead>`: a slot inside the
    RESULTS column, above the toolbar. `resultsHeader` spans both columns and
    put a category's own words over the filter rail too.
  - `<PopularValues columns="responsive">`: a CSS container query climbs a
    1/2/3/4 column ladder by the width of the BLOCK rather than of the window —
    the block sits in the results column, i.e. the window minus a 280px rail.
  - `<SortSelect>` annotates a blocked option **at every width**. The reason was
    on the row in the compact arm only; elsewhere it was a line beside the closed
    control, which the open dropdown covers.
  - **The loading arm covers the whole pane.** The numeric band and its
    reservation were siblings of it, rendered at positions nothing had decided
    and then travelled to their real places when the plan landed — 0.34 CLS on a
    live host. Nothing renders after the skeleton until there is an order to
    render in.

### Patch Changes

- 11ae585: The chip row holds its own box open, so the results do not drop 68px when it
  settles.

  Measured on the host's phone SERP (`after-avtomobili-390-light`, 2026-09-05):
  an intermittent 0.045 CLS on a leaf. `<FilterChips>` rendered nothing until the
  answer landed — which is the right thing to render for a search that will have
  no chips — and then appeared and pushed the first card down the page under the
  reader's eye.

  It now reserves the row's block-size while the answer is IN FLIGHT **and** a row
  is predictable: the surface was handed a category schema, or the address names a
  category. Both mean the plan will come back with axes. A bare text query with no
  category reserves nothing, because for that search the honest answer really is
  "no row" and a box that opened and closed would be the same shift pointing the
  other way. A settled answer with no chips renders nothing, exactly as before.

  The reservation is `aria-hidden` scaffolding — new `CHIP_ROW_MIN_HEIGHT`
  (exported), the 44px phone control floor the chips are sized to plus the row's
  two bands of focus-ring room — and the real row takes the box over rather than
  stacking on top of it.

  Also regenerates the demo manifest for the `search.page → catalogue-leaf` and
  `search.popular-values → responsive` variants that shipped with the one-panel
  work.

## 0.31.0

### Minor Changes

- Every search hit now carries `owner_key` — the seller's opaque id, the same
  key `owner=` filters on, `""` when the source indexed no owner. It rides
  straight through the generated `SearchItem` (and the package's public
  `SearchItem` export, which is that same type): not a facet, not a ranking
  input, nothing else about the seller exposed. A result page can now collect
  the ids off its own answer and batch-read the seller profiles by id instead
  of costing one request per card.

  Regenerated against stapel-search 0.15.0 (`schema.ts` moves; `docs/errors.json`
  is unchanged, so no ru/es bundle shifts).

## 0.30.1

### Patch Changes

- 117f6ef: Two storefront-integrator gaps, closed.

  A typed range bound now commits on **blur**, not only on Enter or Apply — the
  picker path (`BoundPicker`) already committed on blur, and a typed price or
  mileage field doing nothing until a second click was the odd one out.
  `<RangeFilterRow>` tracks what it last sent, so Enter followed by the blur it
  triggers never double-commits, and a blur that changed nothing sends nothing.

  A schemaless group of 2-3 counted buckets (a branch category whose
  `/features/` answered `[]`) now draws as segmented pills when its slug reads
  as a condition or a boolean (`condition`, `state`, `is_*`, `has_*`) rather
  than always falling back to checkboxes — the shape `facetGroupShape` already
  gives a schema-declared `maxSelected: 1` axis. There is no `facet_meta` hint
  for single-valuedness today, so this is a documented guess keyed on the
  slug alone (see `looksSingleChoiceByEvidence` in `FacetGroupControl.tsx`),
  and the first thing to replace once the plan sends a real one.

## 0.30.0

### Minor Changes

- acb84d1: The ends of a from/to come from the answer that measured them.

  stapel-search 0.14.7 reports `facet_meta.ranges = {slug: {min, max}}` for
  every axis a page has numbers behind — core columns and attribute axes in one
  map, measured with the range filters removed and uncapped by
  `MAX_FACET_FIELDS`. Until now the rail could only ask the CATEGORY SCHEMA,
  which knows what a year could ever be (`1900..2027`) and not what this page
  has (`1990..2024`), and which types a vocabulary-backed `year`, a `floor`, a
  `doors` as CHOICES — so a buyer got a checkbox wall where a from/to belongs,
  or nothing at all.

  `buildRangeGroups` now takes `ranges` and reads two facts off it. **The
  ends**: measured bounds win over declared ones, `RangeGroup.measured` says
  which of the two a row was drawn from, and the schema stays the fallback for
  a server that predates the report. **Which axes exist**: every reported axis
  gets a row whatever the schema calls it — a picker when its integer span is
  at most `RANGE_PICKER_MAX_VALUES` (a year), two inputs otherwise (a mileage),
  and labelled by slug when the schema names no such feature. `facets=year`
  keeps its buckets; an axis can be both. The core price row is unchanged: its
  ends move with every other filter, and a field that refuses the number a
  person meant to type is worse than an unbounded one.

  An engine with no `ranges` verb lists `facet_ranges` in `degraded[]`
  (`FACET_RANGES`, exposed as `useFacetPanel().rangesDegraded`). Its empty map
  is an engine fact, not a corpus fact: the rail falls back to the schema's
  bounds and remembers nothing from it.

  And the reservation (D361) learns the same lesson. A leaf whose schema
  declares two numeric attributes can ANSWER with four, which is the 53px jump
  again, one answer later. `<SearchStateProvider>` now remembers the measured
  axis list **per category** (`usePublishRangeAxes` / `useRememberedRangeAxes`,
  published from the facet bag as `reservedRangeAxes`), and `<FacetPanelPane>`
  reserves that count once a category has reported one — the schema's count
  only until then. Memory, never a control: it sizes a placeholder and never
  draws a row, so a stale entry costs pixels and nothing else.

## 0.29.1

### Patch Changes

- 0288214: The rail's attribute-range block reserves its box before the answer fills it.

  Desktop pass 13 measured a category feed page at 1536px: the last layout
  shift on the page (CLS 0.054, over the 0.05 target) was a 53px jump inside
  the rail the instant `search-ranges-attributes` — the schema's own numeric
  axes, year, mileage, whatever the category declares — arrived, because
  nothing had reserved its height beforehand.

  `<FacetPanelPane>` now reserves that box from the first paint: with the
  category schema already in hand it draws one skeleton row
  (`<RangeRowSkeleton>`, `RangeFilterRow.tsx`) per range axis the schema
  declares, each `RANGE_ROW_MIN_HEIGHT` tall like the real `<RangeFilterRow>`
  it becomes once the query answer lands, so swapping skeleton for real rows
  costs no further height; without the schema yet (`categoryFeatures` itself
  unresolved) it reserves one row's floor as
  `search-ranges-attributes-reserve`, a guess rather than nothing.

## 0.29.0

### Minor Changes

- ddcf500: On a phone the buyer's dictionary filter is a sheet, the same gesture the
  seller's vocabulary picker already was.

  Mobile pass 12 measured both halves of one product on one screen: the
  composer's `ref_select` editor is a trigger row that opens a sheet with a
  search box, a recommended band and «All values» — zero checkboxes — while the
  filter panel drew the SAME axis as a wall of 8 → 38 checkboxes over a "Find a
  value" box, with no way to say "any". One dictionary, two gestures, depending
  on which half of the product you were in.

  `<FacetGroupControl dictionaryMode="sheet">` is the third mode, and
  `<SearchPage>`/`<FacetPanelPane>` make it the default for the phone filter
  sheet (the desktop `"field"` is unchanged; `"inline"` stays for a surface
  already devoted to one group, such as the per-chip sheet). The closed row
  reads _Any_ or the chosen values with their count; it opens the shared
  `SkinPickerSheet` — the very component the composer's picker draws, so the
  search box, the checkmarks, the commit above the home indicator and the
  swipe/Esc/back dismissal are inherited rather than re-derived — holding a
  **Recommended** band (the busiest values by count, capped at
  `FACET_VISIBLE_OPTIONS`, with anything chosen in front of it, so a cold
  chosen value is never out of reach of its own off-switch), **All values** (the
  rest alphabetically, `FACET_SHEET_PAGE` = 50 at a time as the list is
  scrolled) and one **Done** that writes the whole draft. The box filters
  locally and across alphabets (`translitPrefixMatch`, the desktop field's own
  matcher); typing collapses the two bands into one, because a _Recommended_
  heading over rows that answer a query is a lie about which rows those are.

  The commit needed a bulk write: `toggle` reads the state it flips, so a draft
  of several ticks applied through it would collapse into the last tick.
  `useFacetPanel` gains `setValues(slug, values)` — one URL write per commit —
  and `<FacetGroupControl onSetValues>` is the seam that carries it; without one
  the sheet mode falls back to the desktop field rather than committing
  something it cannot apply.

  New i18n keys in every catalogue (en/ru/es):
  `search.facets.dictionary_recommended`, `search.facets.dictionary_all_values`,
  `search.facets.dictionary_done`.

## 0.28.0

### Minor Changes

- 27637d0: Three fixes from the desktop reference walk, pass 12 (D343, D344, D346).

  **A value equal to its default no longer rides along in the address.** The
  codec wrote `type`, `sort` and `limit` unconditionally whenever the state
  carried them, so `?type=listing` sat on every single link a catalogue with
  one doc type ever produced. `writeSearchState` now takes an optional fourth
  argument, `{ defaultType, defaultSort, defaultLimit }`, and omits each
  parameter that equals its default; `SearchStateProvider` passes its own
  parse options through automatically. Reading is unaffected — the same
  default fills the gap whether or not the parameter is there — so the round
  trip stays exact and a caller that never passes the new argument sees no
  change.

  **Back now unwinds a filter, a range and a partition one press at a time.**
  `goToAnchor` pushed a history entry for a keyset page move, so Back paged
  backwards through the results forever instead of leaving them where the
  visitor actually started paging. The push/replace choice on every mutator
  is now stated once, as a table (`DEFAULT_HISTORY_MODE`, exported with its
  `SearchHistoryKind`/`HistoryMode` types): a facet value, a range, a
  partition/category and geo push; the search box, a page-size change and a
  keyset page move replace. `goToAnchor` follows it like everything else, so
  paging no longer pushes.

  **`<OtherCategoriesLine>` rows can be real links.** Every entry was a
  `<button>` with no `href` — no address to hover, no "open in a new tab",
  nothing a crawler could follow. The new `categoryHref?: (category: string)
=> string | undefined` prop (threaded through `<SearchResultsPane>` and
  `<SearchPage>`) resolves an id path to a host address; a row it names
  becomes a real `<a href>` whose plain click still narrows the search in
  place (a full navigation would answer a different query than the one the
  count was counted for) while a modified click is left to the browser. A row
  `categoryHref` returns nothing for keeps today's in-app-only button, and
  whether a row is drawn at all still depends only on `categoryName`, exactly
  as before.

## 0.27.0

### Minor Changes

- 07446e9: Two fixes from the reference census (2026-09-04): the rail no longer picks
  between two different "no filters" sentences, and it inlines twice as many
  groups before folding.

  **One empty state, and only when the rail truly has nothing.** The facet
  panel used to say "This search offers no filters" when the group list was
  empty, and a SECOND sentence — "N filters apply to too few of these
  results" — when the server had counted groups and withheld them for
  covering too little of the result set (D175). A reference catalogue checked
  against the same shape says neither: it leaves the filters visible with low
  counts and explains nothing. `search.facets.withheld` and its plural
  catalogue entries are gone from every locale; `FacetsEmptyArm` now says
  nothing at all when groups were withheld or skipped, or when the rail is
  already drawing a price row, an applied location, or the partition slot
  (`hasOtherDrawable`) — `search.facets.empty` is the one sentence left, for
  the one case none of that is true. A host that still wants the withheld
  count for its own copy reads `data-withheld` off the (otherwise empty) arm.

  **`visibleGroups` defaults to 16 in the desktop column, 8 in the phone
  sheet.** The reference inlines roughly two dozen groups in its rail before
  anything folds behind "all filters"; this pair folded at eight everywhere,
  which on a wide rail was the make, the price and little else. `<SearchPage>`
  now defaults `visibleGroups` per layout — 16 in the column
  (`FACET_VISIBLE_GROUPS`, also `<FacetPanelPane>`'s own bare default), 8 in
  the sheet, where a person has already paid one tap to get there and folding
  its tail again saves less than folding a column's does. Both stay overridable
  through the same prop.

## 0.26.0

### Minor Changes

- d88077a: Short feature keys in the address, a vocabulary axis that is always a field, and an axis with no evidence that is no longer drawn.

  **`f.make=toyota`, not `f.make_ref_select=toyota`.** The importer's type suffix carries nothing a reader can act on. stapel-search 0.14.4+ states the readable half per group (`facet_labels[slug].url_key` — the slug minus its suffix where that stays unambiguous among the features of the category in scope, the slug itself otherwise) and accepts both forms inside that scope. The codec now **writes** `url_key` and **reads either**: `parseSearchState(params, {facetKeys})`, `writeSearchState(state, base, facetKeys)`, `buildFacetKeyMap` / `facetKeyMapFromLabels` to make a map, and the server's own collision rules applied again on the client — a short form that is another slug of the same answer, or that two slugs claim, keeps the slug on both sides. The map rides the answer: `useSearchQuery` publishes it to `SearchStateProvider` (`usePublishFacetKeys` / `useFacetKeys`), which re-parses the URL with it and writes every later address through it. Nothing is renamed and nothing is stored — the request this pair sends still carries the slug — so a link written before this release, and a link written against a server that states no `url_key`, both keep working. `buildFacetGroups` matches a filter by either spelling, so the rail, the chip row, the popular-values block and the applied chips all round-trip through one key.

  **A vocabulary-backed axis is always the field.** `isDictionaryFacet` counted evidence buckets, so on a leaf holding three cars the make drew three checkboxes over a vocabulary of four hundred makes. Where the values LIVE decides the control now: `ref_select`/`ref_hierarchical_select` — or a group with no def whose answer names a `vocabulary` — is a dictionary however many buckets came back, and the searchable field is the only control that can reach values the answer never enumerated. An inline `select` keeps its checkboxes or pills whatever its length. `facetGroupIsVocabularyBacked` is exported; `FacetGroup` carries `urlKey` and `vocabulary`.

  **A group with zero evidence and nothing selected is not drawn.** A live laptops leaf drew six of six groups as accordions a person could open and narrow nothing by: every counted bucket zero, and the axes the facet budget skipped standing on their authored option tables with `count: null` on every row. `facetGroupIsDrawable` now asks for evidence — at least one value some candidate carries — with two exemptions: an axis the reader has already filtered on, and any vocabulary-backed axis, whose field searches its dictionary with no buckets at all (`make` on a cars leaf holding three cars, `vendor` on a laptops leaf holding one — both now KEPT where they used to be dropped, while the zero-filled inline tables beside them go). `mandatory` is not part of the rule: the live laptops leaf marks none of vendor/model/screen size required, so gating on it would have deleted the vendor picker to save the make one. Consequence worth stating: an axis the plan cut at `MAX_FACET_FIELDS` is no longer drawn from its schema table alone — raising that budget is the fix, and stapel-search 0.14.5 spends it in schema order, required first.

  **Three things a storefront could not do from `<SearchPage>`.**

  - `dictionaryMode` reaches the page at last, defaulted per layout: `"field"` in the column (the select-style «Any» that opens the searchable list) and `"inline"` in the phone sheet, which is already a disclosure.
  - `footerBar` takes `"sticky" | "static"` (`true` still means sticky). The column layout passes `"static"`: pinned to the rail's scroll port the opaque bar sat over the last two groups, and a storefront was reaching for `!important` to lift it off. A sheet, whose port is the sheet, still pins it.
  - The undrawable-axis warning is DEV-ONLY for real. The guard asked "is this not production", a browser bundle with no `process` shim answered wrong, and `facet group "complectation" has no values to draw` reached buyers' consoles once per page load. It now asks "is this a dev build".

## 0.25.0

### Minor Changes

- 6441f84: search: the sections a query reached are ONE line, drawn from the answer that drew the cards

  A storefront's results page carried a block titled "Categories for «auto»":
  one full-width row per section, fourteen of them under the results — and it
  appeared a beat AFTER the results, because it came from a second request to
  `/suggest`. So the page a person had already started reading moved under them,
  for information that was not new. `/query` had answered with
  `facet_meta.categories` — `{path, count}` for every section the candidate set
  contains, the same list the block was printing — and the type-ahead had shown
  the same sections a keystroke earlier.

  **`<SearchPage otherCategories categoryName={...}>`** (and the same two props
  on `<SearchResultsPane>`) draws it as a line above the results:

  > Search in other categories: **Cars 12** · **Buses 3** · **Motorhomes 1** · 5 more

  - **the rows come from the SEARCH response**, so the line is in the document in
    the same commit as the first card. With results on screen this feature makes
    no request at all — the test asserts zero `/suggest` calls on the wire, not
    merely that nothing is drawn twice;
  - **the one exception is an empty result**, which by definition has no
    candidates and is the screen where the sections are worth the most. There
    `/suggest` is asked, into a slot whose height is reserved from the first
    frame, so the answer lands without moving anything — filled or empty;
  - **the counts are the answer's own** and the line is capped at 8 with the tail
    folded behind "N more"; on the phone surface the cap halves to 4 and the
    collapsed line is clamped to two rows besides, because it is name LENGTH and
    not entry count that turns a line back into a block;
  - **pressing an entry narrows the search on screen and keeps the query.** The
    count beside a name is the count for THIS query in that section; a link to
    the bare category feed would show a different, larger number one click later,
    so the caption would be a lie. Each entry is a real `<button>` whose
    accessible name says what it does.

  Naming an id path stays the host's, the same seam `categoryLabel` fills for the
  category chip: `categoryName` is tried first, then the server's own name (a
  `/suggest` answer already in the query cache names the rows for free), then the
  path's last segment when it is a slug. A row none of the three can name is
  dropped rather than printed as `163`.

  New: `useOtherCategories`, `OTHER_CATEGORIES_LIMIT`, `OTHER_CATEGORIES_PHONE_LIMIT`,
  `otherCategoryLeaf` from the main entry; `<OtherCategoriesLine>`,
  `otherCategoriesCss()`, `OTHER_CATEGORIES_CLASS`, `OTHER_CATEGORIES_STYLE_HREF`,
  `OTHER_CATEGORIES_PHONE_ROWS`, `OTHER_CATEGORIES_SLOT_MIN_HEIGHT` from
  `./default`. Opt-in: a page that passes neither prop is byte-for-byte what it
  was.

  Size limits raised with their reasons in the entry names: index 12.5 → 13 KB
  (the headless read), default 26.25 → 27 KB (the line — a net deletion on the
  page that mounts it), i18n/es 3.5 → 3.75 KB (three strings).

## 0.24.0

### Minor Changes

- 01edcd1: search: the chip row gains an APPLIED mode — one chip per constraint, each beside the control that drops it

  A storefront integrator built this row by hand and asked for it back. On a
  desktop the filters are a rail two thousand pixels tall, and picking two values
  left NOTHING between the page header and the first card: the only trace of a
  choice was a pressed button somewhere inside the column and one "clear all (2)"
  beside it. Dropping ONE of the two meant scrolling the rail until the same
  button came back. A constraint on screen must keep the control that removes it,
  and on that surface neither half was true — the constraint was not on screen
  and its control was not beside it.

  `<FilterChips>` could not be the answer as it stood. It is a row of OPENERS —
  one chip per axis, applied or not, each opening its own `SkinDialog` — which is
  the right shape where the panel is behind a tap and the wrong one where the
  panel is already drawn: beside an open rail it prints the whole panel twice and
  still removes nothing without a modal over the results.

  **`mode?: "openers" | "applied"`**, default `openers`, which is byte-for-byte
  the row that shipped. In `applied`:

  - **one chip per applied VALUE and per applied numeric range**, never one per
    axis — three chosen brands are three chips and three removals, where an
    axis-shaped chip would drop all three with one press;
  - **every caption names the axis AND the value** — "Brand: Bosch", "Price: from
    100 to 500" — because beside a dozen axes a bare value names nothing. A core
    money axis prints as money in the currency the answer's own cards carry; an
    attribute prints its schema unit; the bounds themselves print exactly as the
    URL carries them, since the wire never promised a number and reformatting one
    would rewrite the link;
  - **every chip is a real `<button>`** whose press removes exactly that
    constraint and whose accessible name says so. Not an antd `Tag closable`,
    whose close icon is a `<span>` with no tab stop — a constraint a keyboard can
    read and cannot drop — and not a modal detour;
  - **the rail's own clear-all**, beside the chips instead of a column-height
    down the page;
  - **the same label path as the rail**, stamped on the markup:
    `data-label-source` for the axis and `data-value-label-source` for the value,
    each `server | schema | host | none`. A raw index term reaching this row is
    something a storefront's test can fail on rather than eyeball;
  - **nothing at all when nothing is applied** — an empty band above the results
    is furniture — and nothing before the answer lands: both halves of a caption
    are named by the envelope (`facet_labels`, `facet_meta.core_ranges`), so a row
    that drew early would caption a chip with a slug and rename it a moment
    later.

  Both modes read the SAME bag the rail reads (`useFacetPanel`, `buildRangeGroups`
  over the page's own state), so no two surfaces can disagree about what is
  applied or about what a value is called.

  **`<SearchPage appliedChips="desktop">`** mounts the row in the results header
  with one prop. `"desktop"` is the case this exists for — where the rail is on
  screen; on the phone the opener row below already states every applied filter on
  its own chip, and a second row would say it twice. `true` draws it in both
  layouts; omitted, nothing changes.

  `buildAppliedChips`, `rangeChipText`, `rangeLabelSource` and
  `appliedChipTestId` are exported for a host composing its own row, along with
  `FilterChipsMode` and the split prop types (`FilterChipsOpenerProps` /
  `FilterChipsAppliedProps`, unioned as `FilterChipsProps`) — the applied mode
  takes no `onOpenAll` because it opens nothing.

## 0.23.0

### Minor Changes

- e8d7744: search: the rail is the category's own form, and the axes a seller had to fill are the ones a buyer sees first

  A walk of a live classified's desktop cars page reported three things in one
  breath, and they turned out to be four faults with one shape: the panel was
  answering questions the _answer_ had asked, not the ones the _category_ asks.

  **The rail is in SCHEMA order, required first.** It ranked by evidence — the
  sum of an axis's counts — which is the right question for a phone chip row
  with room for four and the wrong one for the column a person narrows a
  catalogue in. On three listings the busiest axis is whichever three values
  happen to be counted, so the rail opened on condition and colour while the
  make, the model and the year — the three fields the category marks `mandatory`,
  i.e. the three every seller had to fill — sat below them. `orderFacetGroupsBySchema`
  puts pinned slugs first, then the required features in the schema's own order,
  then the rest in schema order, then what the schema does not name at all in
  evidence order, because with no schema there is no other order to have. Stable
  under a click, which a rail that reshuffles as you tick is not. Past
  `visibleGroups` (default 8) the tail folds under one **All filters (K)**
  control — never a group you have already chosen a value in, because the control
  that removes a filter is the one you came back for. `<SearchPage>` gains
  `partition` (drawn above the price: which half of one template a page is about
  is not a filter among filters) and `pinnedFacets`.

  **Why the make could vanish.** `facetGroupIsDrawable` is now the one predicate
  the rail and the chip row share, and it says what the old duplicated
  `options.length > 0` said without saying WHY: a group with nothing under it is
  a heading over nothing. The catalogue's `make`, `model`, `generation` and
  `body_type` are `ref_select` features whose config is a bare `optionsRef`
  pointer — no option table in the schema and there never will be — so the moment
  the server's plan does not count one, there is nothing on either side to
  enumerate and the group leaves the page, while every `select`-typed comfort
  option (steering side, power steering, heating) draws its own schema table and
  stays. That is the exact set the walker saw and did not see. The drop is still
  right — a dead heading helps nobody — and it is no longer SILENT: outside
  production one `console.warn` names the axis, says which side is missing
  (uncounted, or a schema that does not define it), and says when the schema
  calls the axis **required**. Both owners of that wiring fault can now see it
  from the page. The regression is pinned against the live answer itself, saved
  as a fixture (`test/liveCars.ts`, captured 2026-09-04): an axis with evidence
  buckets survives the parent node's EMPTY feature list and a def that names it
  without typing it.

  **A dictionary outranks the pills, and on desktop it is a FIELD.** The live
  make axis is `maxSelected: 1` over a 418-value vocabulary, so "pick one" won
  the shape contest and the control it produced was four hundred pills in a 280px
  rail — a wall with a different border radius. `facetGroupShape` now asks
  "dictionary?" before "single-choice?". And on the rail
  (`dictionaryMode="field"`, which `<SearchPage>` sets for the column layout) a
  dictionary closes into a select-style field reading its chosen values or _Any_,
  which opens the searchable list you already had: a real `role="combobox"`
  button, ArrowDown to open, Escape to close. The phone sheet keeps the list
  inline — the sheet is already the disclosure.

  **A bounded integer is a picker, not a bare number.** The year was two empty
  number fields; it is `int` with `min: 1900, max: 2027`, which is 128 values and
  therefore a list. `RangeGroup.picker` carries it (newest first — a year picker
  that opens on 1900 is a picker nobody uses) for any `int` feature whose schema
  declares both bounds and spans at most `RANGE_PICKER_MAX_VALUES` (300), and
  `<RangeFilterRow>` draws two from/to selects. Typing still works and carries
  the bounds: a valid in-range number narrows the list, anything else brings the
  whole list back with the bounds said in words, because a year below the
  catalogue's floor otherwise does nothing at all, silently. A mileage
  (`1..1000000`) and the core price stay two typed fields.

  **The rail's scrollbar is in the gutter, not on the filters.**
  `scrollbar-width: thin` and `scrollbar-gutter: stable` are the standard half
  and they are not enough: on every overlay-scrollbar platform — a Mac by
  default, every iOS browser — the bar is painted OVER the content and the gutter
  reserves nothing, which is why it lay across the checkbox labels. The rail now
  also declares a classic bar through the WebKit pseudo-elements, with a real
  width so it displaces rather than overlaps, and every colour a `--stapel-*`
  custom property so it is the panel's own hairline in both themes rather than a
  grey that glows in the dark one. `railScrollbarCss()` and `RAIL_CLASS` are
  exported for a host that lays out its own column.

  **`<PartitionChips variant="segmented">`** is the desktop rail's shape of the
  same choice: one joined control under its own label instead of a wrapping pill
  row, which in a 280px column is two ragged lines. The SEMANTICS do not vary
  with the variant — the same `radiogroup`, the same roving tabindex, the same
  arrow keys — because a segmented look is a border-radius decision, and swapping
  in a component that draws joined cells by giving up "exactly one of these is
  true" would trade the accessible half of the control for the visible half.

  Also: `FacetLabels.label_translatable` is typed. The live answer sends it
  beside every group label and the pinned `schema.json` does not describe it, so
  a fixture captured from the wire was a type error.

## 0.22.0

### Minor Changes

- 65e0c9f: search: headings come from the server, a vocabulary becomes a dictionary, and two browse surfaces for a category page

  **A heading is named, or it is marked.** Group headings and option captions now
  resolve in one stated order — `facet_labels` from the answer, then the category
  feature definition, then the raw slug. The slug arm is not a fallback anyone may
  ship: it renders, because a heading a person cannot read still beats options
  with no heading at all, and it renders MARKED — `labelSource: "none"` on the
  group and the option, `data-label-source` on the drawn control, and one
  `console.warn` per slug outside production, so a storefront's own test fails on
  it. Measured on a live classified's cars branch the page passed an empty feature
  list and the whole rail was raw index slugs: the make group was on screen,
  unlabelled, and the complaint that came back was "I cannot pick a make".
  `FacetGroup` and `FacetOption` both carry `labelSource`
  (`"server" | "schema" | "host" | "none"`) — "did anybody actually name this?" is
  a question two surfaces have to answer and neither can answer by reading the
  string.

  **A vocabulary level is a DICTIONARY.** Past eight counted buckets a
  `ref_select` group — or an untyped group that long, which is the live case where
  no schema was threaded through — stops being eight checkboxes plus a
  `Show all (418)` and becomes the busiest values, a search box over the rest, and
  the chosen values pinned above it where a filter cannot go invisible. The box
  matches ACROSS ALPHABETS: `тойота` finds `Toyota`, `тимберленд` finds
  `Timberland`, `ровер` finds `Land Rover`. That is a prefix rule over two keys
  per word — a transliteration, and its consonant skeleton, because the two
  scripts disagree exactly on the vowels of a borrowed name (`timberlend` vs
  `timberland`, both `tmbrlnd`). Table-driven and dependency-free, and local: the
  buckets are already in the answer, so nothing is requested per keystroke.
  `facetGroupShape` gains a `"dictionary"` arm beside `segmented`/`nested`/
  `checkbox`, and the threshold counts EVIDENCE buckets — a zero-filled option
  table or a schema-only tail is still a list a person can read.

  **`<PopularValues>`** prints the busiest values of one group as a multi-column
  `Toyota 802` block that applies the filter on click — a table of contents for a
  category, drawn from the same drill-down counts the panel shows, so a value
  cannot read `802` in one place and `93` in the other. `hidden` is a PROP rather
  than a media query inside: whether a 390px screen has room for forty links is a
  fact about the page, and the page is the storefront's.

  **`<PartitionChips>`** is the single-select row a `chips` category draws instead
  of a tile grid: `Все | child…` from `{id, path, name}`, controlled — the choice
  is a `category` in the URL, not state in a chip row. It is a real `radiogroup`
  with roving tabindex and arrow keys, because exactly one of them is true at a
  time and a row of `aria-pressed` toggles announces the opposite: independent
  switches, with no reason why pressing one released another.

## 0.21.0

### Minor Changes

- 3059411: The location control is one control, it says how the search got there, and a radius in the URL means something

  Three measurements on a live results page, and each one is a different way of
  the same line not saying what is true.

  - **Two red links at opposite ends of a 992px strip.** "Searching everywhere"
    sat at x=370 and "Near me · Within 25 km" at x=776, both in the brand colour,
    with 400px of air between them and nothing saying they were about the same
    thing. They now share one bordered box at the leading edge, split by a
    hairline; the place half is ordinary type because it is a STATEMENT, and the
    offer keeps the colour because it is the action. The offer states its radius
    compactly (`search.geo.radius_km_short`) — at 390px the long form made the
    control 272px wide against 231px of room, so it was cut by the group's own
    clip and the filters door overlapped it by 52px.
  - **"A chosen place on the map", said to somebody who pressed a button.**
    `SearchStateBag.geoIsOffer` is the provider reporting PROVENANCE — the one
    fact a summary line cannot infer, because every way of arriving at a centre
    produces the same three numbers.
  - **`?radius_km=300` with no place.** The search that ran was the honest one (a
    radius with no centre narrows nothing) and the control went on advertising
    its own 25, with nothing on screen saying which number the page had used —
    and pressing the offer then wrote 25 over the 300 the person had typed, the
    one place the URL was rewritten behind a visitor. The codec now reports
    `radius_without_place` through the same notice every other unreadable
    parameter goes through, and the offer CARRIES that radius: what the link
    asked for, what the button says, and what pressing it does are one number.

  The `index` and `default` size caps move to 11.5 KB and 22.5 KB, and the
  measurement is the reason rather than the aftermath. Re-measured on a clean
  tree, this package's own `src` reverted to the previous commit with every
  dependency held constant: `index` 10.70 -> 11.14 KB, `default` 21.64 -> 22.27
  KB. Both were already through the old 11/22 caps before the caps were touched.

  The ~250 B of new i18n sentences is not what did it. Collapsing all six new
  English strings to a single character — the floor of what shrinking the copy
  could ever buy — leaves `index` at 11.04 and `default` at 22.14, both still
  over. The copy is worth ~100 B and ~130 B brotlied; the rest is the facet plan
  reading `facet_meta`, the location control's one-box rewrite and the widened
  response types. So the caps move, and the sentences keep their words.

### Patch Changes

- 5604f1a: A facet group nothing in the result set carries is not drawn

  Measured on the deployed phones leaf: `sim_config`, `device_history` and `set`
  are authored `select` features that no listing in the leaf fills. All three
  were drawn as full groups — a heading in the rail, a chip on a 390px row, and
  between them seven checkboxes each guaranteed to return nothing. A buyer can
  tap every one of them.

  They are not a counting bug. The server's `fill_zero_options` creates the slug
  and zero-fills every authored option on purpose, and the coverage floor that
  would have withheld them (`FACET_MIN_COVERAGE`) governs only the slugs an
  evidence plan BORROWED from sibling leaves — a slug the queried category
  authored is exempt, because "a closed option set answering with its zeros is a
  shipped decision". That is right about an OPTION and wrong about a GROUP: a
  size chart showing `XL — 0` beside `M — 12` is telling the truth about a shape
  worth seeing whole, while a group whose every option is 0 is not a shape at
  all. Nothing on the wire separates the two — the client has to sum the buckets
  itself, which is what `facetCoverage` already does for the chip row's order
  and the rail's disclosures.

  So `buildFacetGroups` now drops a group that is COUNTED and sums to zero, by
  that same measure — the module already refuses to emit an empty group, on the
  stated grounds that an empty group is still a heading and still a chip, and
  this is the same defect with checkboxes in it. Three exemptions, each with a
  test:

  - an UNCOUNTED group sums to zero for the opposite reason — its options carry
    `count: null`, nobody looked, and `/query` accepts `f.<slug>` regardless.
    Dropping on that is the regression the `MAX_FACET_FIELDS` branch exists to
    prevent (a live cars leaf: 26 facetable features declared, 12 counted).
  - a group the reader has already filtered on, whatever its counts say, or the
    URL narrows the search with no control left to widen it.
  - a zero option beside a live one, which is drill-down working as designed.

  A counted group that came back with no buckets at all (`video_file_url: {}` on
  that same leaf) is dropped by the same rule rather than by each skin filtering
  the model's output again downstream.

  This does not fix the catalogue. A leaf declaring three features that nothing
  in it fills is a category-authoring defect; this stops it reaching a buyer as
  a dead control, on every leaf and every host, and it needs no server release.

## 0.20.0

### Minor Changes

- 8279cb6: **A place is not a filter, and no place is applied unless the person asks for one.** `defaultGeo` becomes `geoOffer`, the location gets one control of its own, and `lat`/`lon` leave the filter list entirely.

  The old prop applied the host's guess about where a visitor is standing — under four careful rules about not overruling anybody: only into a URL with no location, only once, never after a clear, and late arrivals still count. Every rule held. Measured on a live classified with the browser's geolocation granted, against the same board with it denied:

  | leaf                                       | located | not located |
  | ------------------------------------------ | ------: | ----------: |
  | a phones category                          |      15 |          46 |
  | a used-cars category                       |   **0** |           2 |
  | a tyres category                           |   **0** |           1 |
  | a text query for a published, live listing |   **0** |           3 |

  One permission, granted once for a map on some other page, became a permanent 25 km wall around every category leaf and every query in the deployment. The owner's own words for what that looked like from his chair: _"the landing turns itself into a search with 0 listings after two seconds, with two active filters I can't even look at"_ — and clearing them bought two more seconds before it happened again. The rules were not the defect; applying at all was, and counting a coordinate as a filter is what made the cause unnameable.

  **Nothing is applied on this pair's initiative.**

  - `<SearchStateProvider geoOffer>` / `<SearchPage geoOffer>` take the same value and commit nothing. The bag exposes `geoOffer` (retired once the search carries a place of its own) and `acceptGeoOffer()`.
  - Two defects fall out with it. The URL is **never rewritten behind the visitor**, so a hand-typed `radius_km` is their word and survives verbatim. And the results are fetched **once** instead of being fetched and immediately superseded — the permanent `ERR_ABORTED` in every network log. `test/geo.test.tsx` asserts the request count, and asserts that a page left alone for twenty settles does not move its own URL, history or results.

  **A latitude is not a filter.**

  - `activeFilterCount` counts facet values and ranges. Nothing else. A count that named nothing was worse than no count: it told a person something was hiding their results and gave them nothing to press.
  - `clearFilters` leaves the place alone for the same reason — it is not one of the things that control counts, and widening a price range is not a request to be moved back to the whole country.
  - The geo chip is gone from `<FilterChips>`, and the "Location" group is gone from `<FacetPanelPane>` (with its `renderGeoFilter` and `geoLabel` props).

  **One location control, on every results surface.**

  - `<SearchPage>` mounts `<LocationSummaryLine>` itself — a place on the left, its radius beside it, the sheet behind both — instead of leaving it a slot each host had to remember to fill. One of them did not: a category results page had no way to say where it was looking while `/s` had one.
  - The radius moved into that sheet, beside the place it is a radius **of**. It exists only once a place is set, and clearing the place clears it too.
  - With no place set and an offer standing, the row reads **"Near me · within N km"**. It states its own radius: nobody should accept a number they cannot see. Pressed, it pushes, so Back is the way off.
  - `filtersDoor={false}` drops the trailing "Filters (N)" where the panel is already on screen.

  **Migration:** `defaultGeo` → `geoOffer` on `<SearchPage>`/`<SearchStateProvider>`. `renderGeoFilter`/`geoLabel` stay on `<SearchPage>` and are removed from `<FacetPanelPane>`/`<FilterChips>`; the page routes them to the location control. A host that mounted `<LocationSummaryLine>` in `resultsHeader` should stop — the page draws one.

## 0.19.0

### Minor Changes

- 9c8ee74: search: the filter rail ranks by evidence like the chip row already did, and a host can scope the results the pane drew

  **The rail was ordered by the catalogue importer.** The rail redesign gave it disclosures, an evidence-ranked set of OPEN groups, a panel search and a sticky footer. It never touched the SEQUENCE, which stayed whatever `buildFacetGroups` and `buildRangeGroups` emitted. On the deployed mobile-phones leaf that read: Category, Where to look, Price, then battery health, parcel weight, parcel length, parcel height, parcel width, minimum order count and packing count — 908px of parcel logistics — and only then brand, model and colour.

  The rail is sticky, viewport-tall and scrolls internally, so what that order costs is not a longer page. At 1440x900 the brand facet sat at y about 1500 and entered the viewport at no page scroll at all: a buyer on the phones leaf was offered seven ways to filter by shipping weight and no way to filter by brand (walker D120/D121 on the desktop, D74 on the phone). The filters themselves were fine — a programmatic click still narrowed correctly — which is why the pass reported it as a layout fault. It is an ordering fault.

  The chip row has ranked exactly this since D16. Its comparator now lives in `state/facets.ts` as `compareFacetsByEvidence` / `orderFacetGroups`, and both surfaces use the one definition: answered axes first, then coverage — the answer's own evidence of which axes this corpus actually fills — with ties keeping the authored order. The panel additionally splits its numeric rows the way `CHIP_BAND_ORDER` already states: the CORE ranges the server declares for every document (the price) render above the facets, and the category's own numeric attributes render below them, in `search-ranges-attributes`. Nothing is deleted — a buyer who wants a shipping-weight bound still has one, in the place the evidence puts it.

  **`wrapResults`, the slot around the results.** A container that needs to publish something over the rows the pane just drew — a per-reader overlay, an observer, an analytics boundary — needs the rows AND the pane's grid, and `renderResults` only offered the first at the price of the second. The measured cost: a storefront that dims already-seen listings could open its engagement scope on its own landing feed and not on `/s` or `/c/:slug`, which reach the pane through `SearchPage` and its internal `SearchStateProvider` — so the feature worked on one of the three screens a buyer scrolls and silently did nothing on the other two (walker D105). `wrapResults(rows, results)` is on `SearchResultsPane` and forwarded by `SearchPage`; it is called on the loaded arm only, so the pane keeps all four of its load sentences.

## 0.18.1

### Patch Changes

- f79bdc3: tokens-antd: a gated control is semantically off and interactively ALIVE — it can be tapped, focused, and can say why it will not do the thing

  `GatedControl` handed callers `bind.disabled` and its own JSDoc told them to spread it straight onto the control. That produced an html-`disabled` element, which fires no events in any browser: it cannot be clicked, cannot take focus, cannot be described to a screen reader that never reaches it, and cannot carry the one gesture that mattered — the tap that should open the sign-in door standing behind the gate. Every gated control across the ~20 pairs using it was inert, and the wrong instruction was half the defect: the docs taught the shape that broke it.

  Measured on a live deployment: an anonymous visitor taps the favourite heart and nothing happens at all — no sentence, no tooltip, no door (walker defects D45/D72).

  **The corrected contract.** While the gate is shut a control is now `aria-disabled="true"` and NOT html-disabled, so it stays focusable and keeps receiving events. The ACTION is suppressed by `GatedControl` itself, in a capture-phase wrapper (`display: contents`, so no pair's layout moves by a pixel): the caller's `onClick`, keyboard activation, typing, IME input, paste and drop are swallowed before the control sees them. Callers write their handlers exactly as if the gate did not exist. The activation comes back as the new `onBlockedActivate`, which is where a pair opens its door. The reason stays where it was — visible text wired by `aria-describedby` — and where a `PaneGate` pools it into one footnote, the gesture now brings a `role="status"` copy of the sentence back to the control it belongs to. A blocked `GatedButton` keeps antd's exact disabled paint (its own `-disabled` class, which sets no `pointer-events`), so nothing about any screen looks different.

  `GatedControlProps.whenBlocked` holds the two deliberate opt-outs, neither of them the default:

  - `"inert"` — html `disabled`, for the rare control that must be switched off at the browser level. `attributes-react`'s catalogue lock is the one place in the fleet that asks for it, and now says so.
  - `"annotate"` — the control stays fully usable and only gains the sentence, for a gate that judges the VALUE rather than refusing the person: `calendar-react`'s slot-length field must stay editable, because editing it is how the reason goes away, and `search-react`'s sort must still pick the options that are not the blocked one.

  `useBlockedButtonClassName()` is exported for render-prop call sites that paint their own button and want the same unavailable look rather than a second grey.

  **⚠️ The readiness-signal hazard, and its cure.** `element.disabled` is now permanently `false` on every gated control in the fleet. Any test using it as a readiness signal — `await waitFor(() => expect(save.disabled).toBe(false))`, meaning "wait until this is allowed" — returns instantly and mis-times SILENTLY: every assertion after it reads an unseeded component, and the failure looks like broken product logic rather than a gate that had not opened. One pair's suite went green → 21 failures across unrelated files on exactly this. Wait on the stamp instead, which is what such a wait was always asking:

  ```ts
  await waitFor(() =>
    expect(
      screen.getByTestId("save-gate").getAttribute("data-stapel-gated")
    ).toBe("available")
  );
  ```

  `data-stapel-gated="available" | "blocked"` is on the wrapper of every gated control in all three modes (`GatedButton` names it `<testId>-gate`). For a point assertion on one element, read `aria-disabled`. Never `disabled`.

  **ChoiceChips** carried the same defect on its own chips and is fixed the same way: a chip at the cap is `aria-disabled` and focusable, and the tap is refused in the handler, so the row's sentence reaches a keyboard.

  **The consumers.** Every `GatedButton` call site (64 imports across 20 pairs) is fixed with no code change — the correction is in the substrate. The render-prop call sites that consumed the binding field-by-field now spread it whole: `billing-react`'s auto-recharge switch, `calendar-react`'s RSVP buttons, `moderation-react`'s sanction checkbox, `notifications-react`'s push switch, `attributes-react`'s at-max add button. `tasks-react`'s assignee picker is a host slot rendering its own control out of reach of the suppression, so it is handed a plain verdict on purpose. `workspaces-react` had two hand-rolled gates that never went through `GatedControl` at all — a row-action column and the create button on a failed roster read — and both now use the same anatomy.

## 0.18.0

### Minor Changes

- 309890a: The desktop filter rail redesigned around what the walker measured on a live
  classified deployment's cars leaf at 1440×900: the 280px rail carried 5717px
  of content — 40 facet groups, 118 checkboxes, 66 fields — as one flat column
  inside an invisible inner scroll whose tail was physically unreachable, with
  the engineering phrase "not counted" printed 100+ times down the default view.

  - **Facet groups are disclosures.** `<FacetGroupControl>` gains
    `collapsible?: boolean` and `defaultOpen?: boolean` (both default to
    today's always-open group, so no existing host changes): the label becomes
    a real `<button aria-expanded>` with a chevron and the count of the
    group's CHOSEN values; closed, the options are not in the DOM at all — a
    hundred hidden checkboxes are still a hundred stops for a screen reader.
  - **Which groups open is the answer's own evidence.** In `<FacetPanelPane>`
    — rail AND sheet, a six-screen sheet being the same disease — a group with
    any chosen value is always open; otherwise the top `FACET_OPEN_GROUPS`
    (5) counted groups by coverage open, ranked by the new
    `facetCoverage` (exported from the facet model; the chip row now sorts
    its counted band by the same function instead of its own copy). Everything
    else starts as a header, one click from whole. The three group shapes
    (segmented / nested / checkbox) are untouched inside an open group.
  - **Uncounted options are the fold's tail.** Options with `count: null` and
    nothing chosen sort after every counted one and live behind the existing
    "Show all (N)" fold — still reachable, still labelled honestly, no longer
    the group's face. A schema-only group (ALL options uncounted) keeps its
    options visible as before, and chosen options are always visible.
  - **Search within the filters.** From `FACET_SEARCH_THRESHOLD` (6) groups
    up, an `allowClear` input above the groups narrows them client-side by
    group or option label, case-insensitively; matches render open, a miss
    says so in the panel's empty-state idiom. Presentation only — the URL
    never hears about the query. New keys `search.facets.search` /
    `search.facets.search_empty` (en/ru/es).
  - **The rail's scroll is visible and its floor answers back.** The RAIL
    style gains `scrollbarWidth: "thin"` + `scrollbarGutter: "stable"` — on
    overlay-scrollbar platforms an invisible inner scroll is indistinguishable
    from a rail that ends at the fold. `<FacetPanelPane>` gains
    `footerBar?: boolean` (default `false`; `<SearchPage>` turns it on for the
    column layout only): a sticky bar on the theme's container ground with a
    `colorSplit` hairline, stating the live result count as strong text (new
    plural family `search.facets.match_count`, "N listings match", full
    one/few/many/other forms in ru) with the clear-all control beside it when
    filters are active. Desktop filters apply instantly — the bar is feedback
    plus the way out, not an apply button, which is why the phone sheet (which
    has its own apply footer) never draws it.
  - **Denser results grid, and a measure that lets it breathe.**
    `RESULTS_GRID`'s floor drops from `minmax(280px, 1fr)` to
    `minmax(260px, 1fr)`, and `RESULTS_MAX_WIDTH` rises 1120 → 1400: the old
    cap quietly overrode the floor (a 1440px desktop drew three 363px cards
    inside a 1392px content column), and a card grid is not prose — its
    measure is the fleet's widest content column. Five columns open, four
    beside the rail; the 2560px pane the cap was written against is still
    capped. A host that pinned `maxWidth` on the pane keeps its pin.

  The `default` entry's size budget moves 21 → 22 KB (measured 21.6 KB): the
  disclosure header, the panel search and the footer bar are shipped surface,
  not drift.

## 0.17.0

### Minor Changes

- 6bf6f2d: The chip row is capped behind a "more" door, and the counted-facet band leads
  with coverage.

  Ordering alone did not survive a grown catalogue: an imported schema gave a
  phones leaf option tables for its wholesale plumbing (so they came back as
  facet groups) and a cars leaf declares enough axes for 44 chips in one row at
  390px. Two mechanisms close it:

  - Within the counted-facet band, groups rank by **coverage** — the sum of a
    group's counts, the answer's own evidence of which axes this corpus fills.
    A brand every document carries outranks a flaw eleven carry and an
    uncounted schema guess with no evidence at all; ties keep the authored
    order (the sort stays stable). Bands, applied-first, and the barren rule
    are unchanged.
  - The row draws at most `CHIP_ROW_CAP` (8) banded chips and stands a
    "More · N" chip (`search-chips-overflow`) in for the tail, opening the same
    full panel the leading circle does. Nothing is deleted, and an APPLIED
    filter is never behind the door. `FilterChipsProps.maxRowChips` moves the
    budget; `null` restores the uncapped row. `capChipRow` is exported beside
    `orderChipFilters` because the cap, like the order, is the product.

  New i18n key: `search.filters.chips_overflow` (en/ru/es shipped).

## 0.16.0

### Minor Changes

- d7677eb: A phone can reach any leaf, filter by anything the category declares, and get home.

  **`categories-react` — the rootless cascade stops reading the whole catalogue.**
  With no `rootId` and no host-supplied `roots`, the top rung was the category
  LIST endpoint, which has no roots filter: on a live catalogue of 3583 rows that
  was 36 requests, 1.4 MB, and 19.9 seconds before the composer's first select
  existed. Every rung below it costs one `children/` call and a third of a
  second, so the whole cost of the control was that one question. It is now
  answered by `GET /categories/carousel/` — one cached request — projected to the
  rows with no ancestors, which is what a root is. A deployment whose carousel
  names no roots falls through to the catalogue sync, unchanged.

  **`search-react` — an uncounted facet is still a filter.**
  A facet's options came only from the counted buckets, so a slug in
  `facet_meta.skipped` had none, and every surface drops a group with no options.
  On a live cars leaf that meant 26 facetable features declared, 12 counted, and
  14 filters a person could read about in a warning and not use — while `/query`
  accepts `f.<slug>` for every one of them. `buildFacetGroups` now builds an
  uncounted facet's options from the category schema (`config.options`, or the
  answer's own captions), with `count: null` beside each — "nobody counted this"
  is still said, and it no longer decides whether the filter exists. An applied
  value always renders. A `ref_select` whose config is a bare vocabulary pointer
  still has no options here and is still not invented.

  **`search-react` — the skipped-slug notice is opt-in.**
  `FacetPanelPane`/`SearchPage` take `skippedNotice` (default `false`). The
  sentence is the engine's own note about its facet plan; on the live cars leaf
  it rendered as a yellow warning naming forty-two of the category's fields above
  the filters. Same class as the synonym-expansion notice this pair removed
  earlier. `skippedNotice` puts it back for a developer.

  **`shell-react` — a phone has a way home.**
  `phoneChrome="dock"` draws no wordmark (a 390px row cannot hold one and a
  search field), and that left `/` reachable from nowhere: the header's leading
  control is the host's history back arrow, and the dock's tabs are wherever the
  nav manifest points. The header now carries a home MARK — the brand's logo at
  glyph size, or a house where there is none — always a link to `/`, at the head
  of the row. `home={false}` for a host whose own chrome owns that corner.
  `HomeOutlined` joins the nav-icon registry, so a manifest may declare a home
  destination without drawing the fallback square.

## 0.15.0

### Minor Changes

- d20cb9b: The SERP stops being a dead end: empty sections are offered, an empty result has exits, and a category chip never prints a database id.

  Four defects, all measured on a live board at full catalogue scale (3583 categories, 3036 leaves, ~100 listings), all of them the same shape — a surface deleting or degrading the thing a person came for, at exactly the moment the catalogue was thinnest.

  **`offerableCategories` no longer drops a zero-count category.** The reasoning it was written on — an empty section is a dead end dressed as a destination — holds for a stocked board and inverts on a young one. With 2924 of 2924 leaves empty, the filter deleted the answer: typing a word with six real sections behind it produced NO PANEL AT ALL, and so did two other everyday words. The type-ahead was telling a person that sections of the catalogue do not exist, about sections that do. The server already ranks stocked destinations above empty ones (`stapel-search` 0.8: stock, then match quality, then count) and every row carries its own count, so an empty section now appears, below the stocked ones, saying honestly that it holds nothing. This side keeps the server's order and no longer re-sorts.

  **A category chip never prints a raw id.** `categoryLeaf` returns `undefined` for a path segment that is a bare number, and the chip falls back to the filter's own name. A board whose `category=` carries database ids drew a green pill reading «165», then «163», then «1142», permanently, on every SERP. A slug is a half-answer worth printing; an id names nothing a person could have typed. A host that resolves the real name still passes `categoryLabel` and always wins.

  **A barren result no longer leaves the feed's own fields as the whole filter row.** When the server counted a plan (`facet_meta.counted`) over a candidate set of zero (`facet_meta.candidates`), every counted facet is empty and drops out on its own — and the only chips left standing are the ones that never needed a count: the category's numeric attributes, drawn from the schema alone. On a cars leaf inside a radius that held no cars, that row read "Price / Colour / Availability / Steering side / Year / VIN / Dealer offer ×9": the make and the model gone because they had nothing to count, a body number and nine dealer promotions in their place. An unapplied numeric axis over an empty set narrows nothing that is not already nothing, so it is dropped; an APPLIED one always stays, because a constraint keeps the control that removes it.

  **`<EmptyExits>`: an empty result now has a way out.** "Nothing matches this search" was the terminal state of the whole catalogue — no way up, no siblings, no wider radius, no way to drop the constraint that caused it. Rendered inside the empty state of `<SearchResultsPane>` (and so of `<SearchPage>`), it offers only exits it can DERIVE from state the pair already owns, each removing exactly one constraint: go up a level (drop the last segment of `category=`), widen the radius ×4, search anywhere, drop one named applied filter or range, clear everything. A search with nothing to widen renders no exits at all rather than a row of buttons that change nothing.

  Sibling sections with their counts — the exit a buyer most wants — is a SLOT (`renderEmptyExits` on `<SearchPage>` and `<SearchResultsPane>`), for the reason `breadcrumb` is one: walking the tree belongs to `categories-react`. `<SearchResultsPane>` also takes `categoryFeatures` now, used only to name an applied filter in an exit the way its own chip names it.

  New i18n keys in all three bundles: `search.empty.exits_title`, `search.empty.up_a_level`, `search.empty.widen_radius`, `search.empty.anywhere`, `search.empty.drop_filter`.

## 0.14.2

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

## 0.14.1

### Patch Changes

- The desktop filter rail stops laying its own heading out down a column

  Measured on a live 1440px result page: the box holding the word "Filters" was
  43px wide and 78px tall — three lines, one syllable each — down the left edge
  of the results. It is the first thing a shopper sees beside what they searched
  for, and it read as a broken page.

  Two causes in one row. The heading shared a `space-between` line with "Clear
  all filters (2)", and both halves were ordinary flex items, so in a 280px rail
  the sentence took the width it wanted and the heading got the 43px left over.
  antd's `.ant-typography` then ships `word-break: break-word`, which is why the
  remains were a word broken between its letters rather than a truncated one.

  - the row WRAPS: the long sentence drops to its own line instead of squeezing
    the word;
  - the heading never shrinks below its own content and never breaks inside a
    word (`flex: 0 0 auto`, `min-inline-size: max-content`, `word-break: normal`);
  - the button is the half that gives, and may wrap its sentence over two lines;
  - the rail states a `min-width` as well as a `max-width`, so the column the
    panel lives in is 280px rather than a share of whatever it was dropped into.

  Both contradicted rules are inline styles rather than a class: a class of ours
  against `.ant-typography` or `.ant-btn` is decided by whichever stylesheet was
  injected last, which is not a decision.

  A new demo variant photographs the panel at the rail's own width — the only
  width at which the row is under any pressure — and a layout suite asserts the
  computed style of the rendered elements.

## 0.14.0

### Minor Changes

- 396e32e: The phone SERP's location row is one compact line again, and stops overlapping itself.

  Measured on a live 390×844 SERP, in both themes, on every result page — the
  category listing, the text search and every filter slice:

  ```
  {"kind":"clipped-left","t":"A chosen place on the map","x":-4}
  {"kind":"overlap","a":"· Within 25 km","b":"Filters","px":43}
  ```

  On screen that read as "…hosen place on the map · Within 25 kmlters", with the
  red active-filter plaque floating in the top-right corner of the page attached
  to nothing. At 1440 it was clean, which is why nothing before this caught it.

  **Three causes, none of them the flex row itself.**

  1. An antd `<Button>` CENTRES its content. `minWidth: 0` let the left half
     shrink and nothing clipped what was inside it, so the label overflowed its
     box symmetrically — off the left edge of the screen at `x = -4` and 43px
     across the word "Filters" at the other end. A shrunk box with no `overflow`
     is not a truncation, it is an overlap.
  2. Nothing declared which end may shrink. Both were `1 1 auto`, so a long place
     name took width from a word that must never lose any.
  3. The count was an antd `<Badge count>` — an absolutely positioned `sup` hung
     off the top-right CORNER of what it wraps. At the trailing edge of a
     full-width row that puts it outside the row entirely.

  **Now:** `place · radius` left, `Filters` right, on one line. The left half is
  the only one that grows or shrinks and it truncates with an ellipsis (`display:
block` on the label is load-bearing — `text-overflow` does nothing on a flex
  box, which is how the first attempt cut the name mid-glyph); the right half is
  `flex: 0 0 auto`; the count is a pill IN the flow beside the word it counts
  for. The place and the radius now share ONE truncating label, so the radius can
  no longer travel past the label's end on its own.

  The rules that had to reach inside the button ship as a hoisted stylesheet
  (`locationLineCss`, the pattern `<ListingCard>` and `<SkinCarousel>` use),
  since a descendant rule is not expressible as an inline style.

  `search-location-filters-badge` is now the trailing group rather than an antd
  `<Badge>`; the count carries `data-testid="search-location-filters-count"`, and
  the truncating label `data-testid="search-location-label"`.

  A new skin demo variant, `long-place`, photographs the measured case: a place
  name a geocoder really returns, at 390px, with a radius and a count on the same
  line.

## 0.13.0

### Minor Changes

- e76ab28: The default SERP card draws the photos — the whole gallery, not one, and not none.

  `<SearchResultCard>` read `card.image` as an object with a `url` key and fell
  back to `card.image_url`. Neither is a shape this fleet emits, so **every
  consumer that did not pass its own `renderCard` got a card with no photo at
  all**:

  - `image_url` is a convention nothing in the fleet writes. It was declared in
    `GENERIC_CARD_FIELDS`, drawn in the demos from a data URI, and never once
    served by a backend.
  - `card.image` IS emitted — `stapel-classified`'s search projection stores it —
    and it is a plain `<type>/<hash>` CDN reference **string**, not an object.
  - the one rich shape that exists (chat's subject card, which serves the same
    CDN render descriptor its attachments carry) has `ref` + `variants[]` and no
    top-level `url`, so the `"url" in rich` guard rejected it too.

  **What the card reads now** (`default/cardPhotos.ts`, unit-tested as data):
  `images[]` first — the whole seller-ordered gallery `stapel-classified` 0.7.0
  projects, capped by its `CARD_IMAGES_LIMIT` — with the singular `image` as the
  fallback for a doc type that never grew a list. Never both: `image` IS
  `images[0]`, so reading the singular after the list would draw the first photo
  twice. Each entry may be a CDN reference, a URL the doc type stored itself (a
  reference is `<type>/<hash>`: no scheme, no leading slash, so the two are told
  apart by shape and never by a guess), or a render descriptor, whose whole
  variant ladder survives so `<Image>` still has tiers to choose between.

  **How a reference becomes a picture: a new `resolveImage` seam** on
  `createSearchRuntime`, the same seam `@stapel/listings-react` states and the
  same function a container passes to both. No contract in this fleet resolves a
  stranger's reference — stapel-cdn's `file/exists/` is owner-scoped — so the
  deployment hands its own knowledge in once rather than having a library invent
  a URL convention nobody agreed to.

  **A gallery is a strip.** Two or more photos render as a `<SkinCarousel>` with
  the peek and the position indicator (one photo gets neither: a sliver of a next
  slide is an affordance for something that is not there). The strip is a
  **sibling** of the card's anchor, never a child — a horizontal swipe that ends
  inside an `<a>` can be delivered as a click, which is the defect that makes
  phone galleries unusable.

  **Three honest answers about a photo, drawn as three different things.** A card
  with no photo field reserves nothing (a text corpus is not a gallery with holes
  in it); a card whose references nothing resolved draws the well and _says_ the
  photo is unavailable — that is what an unwired `resolveImage` looks like, and a
  sentence gets it fixed where an empty grey box does not; anything else is the
  strip.

  BREAKING for a host that stored `card.image_url`: that field is no longer read
  (nothing in the fleet wrote it). Store the URL in `image`/`images` instead — a
  stored URL still needs no resolver.

  New i18n keys in all three bundles: `search.results.photos`,
  `search.results.photo_alt`, `search.results.photo_unavailable`.

## 0.12.0

### Minor Changes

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

- aa79a97: The result list gets a chip row a person can use, chips that print copy, a
  category narrowing, and a search box that can reach a category.

  **A facet a person cannot filter by is not a chip.** `FACETABLE_FEATURE_TYPES`
  / `isFacetableFeature` decide from the category's own schema — the select
  family, `bool`, and `attributes-react`'s own `VOCABULARY_BACKED_TYPES`,
  imported rather than retyped. `imei` and `video_file_url` leave both the chip
  row and the panel. Two edges are held on purpose: a group with NO feature def
  is KEPT (the schema slot is optional, and treating silence as "not facetable"
  would empty the row for every host that never threaded it), and a slug the URL
  already filters on is kept whatever its type, or a shared link would narrow a
  search with nothing on screen to widen it again.

  **The row's leading edge is the filters people use.** `orderChipFilters` sorts
  applied-first, then by band: core ranges (`facet_meta.core_ranges`), then
  counted facet groups, then the category's numeric attributes. A live
  classified deployment led with battery health and four delivery dimensions;
  it now leads with category, price, condition and brand. Nothing is deleted —
  `facet_meta.skipped` means the counter hit its field cap, not that the axis
  is unfilterable, and `r.<slug>` still answers for a skipped slug, so removing
  one on that signal would delete a working filter on a capacity report.

  **A chip prints copy, not a storage slug.** Precedence, now answer-first:
  `facet_labels` (the server saw the write-time snapshot) → the def's inline
  `options` → the host's `resolveFacetLabels` → the raw value. The host seam is
  batched per group through `useQueries`, cached, deduplicated across the three
  components that read the panel, and given the query's own `AbortSignal`; it is
  asked only about values nothing else named and cannot overwrite one that was.
  A value nothing resolves keeps printing itself — a chip that silently drops an
  option is worse than one showing a slug.

  **A category narrowing on the row.** `renderCategoryFilter` and the new
  `categoryLabel` reach `<FilterChips>` as the LEADING chip, opening the same
  sheet every other chip does. There is no category facet on any server and the
  index has no read path for one, so nothing here synthesizes counts. `hasChips`
  now renders a row holding only the category chip and still renders nothing for
  a row holding only the sliders circle.

  **The search box offers CATEGORIES.** stapel-search 0.7.0's `/suggest` answers
  a destination per row — the full ancestor path, the live count behind it, and
  a `category` string to pass verbatim to `/query`. `useSearchBox` surfaces
  `categories`, `categoriesUnavailable`, `categoryCountsUnknown` and
  `chooseCategory`, and `<SearchBox>` draws them as a labelled group above the
  term suggestions, each row printing the whole trail (which is what tells three
  same-named leaves apart) and its counted sentence. Choosing one clears the
  query text: keeping it would land the person on that section intersected with
  a title search for the word that found it, which is fewer results than the
  number they just tapped. A zero-count row is dropped — an empty section is a
  dead end dressed as a destination — except under `category_rollup`, where the
  zeroes mean the ancestry never arrived and it is the NUMBERS that are omitted.
  `SuggestAnswer` deliberately widens the generated response type, whose fields
  are all required: a pair typed against it would compile while reading
  `undefined` from a field the compiler swore was there. An older server that
  sends no `categories` key, and one that reports `category_suggestions` in
  `degraded`, both draw no group at all — never an empty one, and nothing
  anywhere says the catalogue has no matches.

  **Nav labels.** `search.results` stopped borrowing `search.results.title` from
  the results heading: one key was carrying the name of a DESTINATION and the
  name of a LIST, and they diverge the moment the destination is a tab.
  `search.nav.results` / `search.nav.ranking` are the nav's own, and the
  disclosure entry declares a `shortLabelKey` for a phone dock.

## 0.11.0

### Minor Changes

- The three things a buyer's SERP owes them, measured missing on a live classified board.

  **A price filter.** The panel offered seven numeric ranges — parcel weight, length,
  height, width, packing quantity, minimum-order quantity, battery condition — and no
  price, because a range row was only ever drawn for a CATEGORY FEATURE and price is a
  column of the listing. `buildRangeGroups` now takes `coreRanges` from the answer's
  `facet_meta.core_ranges` (stapel-search 0.4.0) and draws those axes FIRST, marked
  `core: true`. It comes from the server on purpose: hardcoding `"price"` would have
  fixed that board and broken the next one, where `r.price` still answers zero. The
  row reads as money — the corpus currency is read off the cards of the same answer,
  so no host wires anything — and the unit now shows in the row heading, where until
  now it existed only in an `aria-label`.

  **Captions, not storage slugs.** `buildFacetGroups` takes `facetLabels` from the
  answer (`{slug: {translatable, values}}`) as the FLOOR under `categoryFeatures`. The
  schema still wins where it resolves — the client fetched it with its own
  `Accept-Language` — but the schema slot is OPTIONAL, a live board never filled it,
  and its buyers read "Condition: b-u", "Listing kind: prodayu-svoe", "Screen
  condition: bez-defektov" on the SERP and in the filter chips. A caption that arrives
  with the counts cannot be forgotten by a host. `translatable` says whether the
  caption is a key or literal text, because the reader cannot tell by looking.

  **No engine diagnostics in a buyer's face.** Every query, for every buyer, raised a
  full-screen yellow "What this search could not do: synonyms were not substituted —
  the search engine in use cannot do this" between the sort control and the first
  card. New `degradationAudience` / `readerFacing` split `degraded[]` by who it is
  addressed to: `typo_tolerance`, `phrase_synonyms` and `exact_total` describe the
  ENGINE somebody licensed and no longer reach a reader; `category_rollup`,
  `exact_facet_counts`, `scorer:` and unknown literals change what the page MEANS and
  still do. Note what the fix is not — the string was not deleted and the kind was not
  special-cased; the audience got a name, so the next engine-capability literal is
  filtered by the same rule. `<DegradationNotice variant="debug">` shows everything,
  for a status page.

  Contract re-pinned to stapel-search 0.4.0 (`>=0.4 <0.5`).

## 0.10.0

### Minor Changes

- c887a5a: **The SERP gets the row that says where it is looking: `<LocationSummaryLine>` on `/default`, and a `resultsHeader` slot on `<SearchPage>` to put it in.**

  **Why location gets a line of its own when it is already a chip.** The chip row SCROLLS: the geo chip is one of eight and it is off screen the moment somebody has scrolled to "Year". Location is the one constraint on a classified that changes what a result MEANS rather than narrowing a set — "1 200 €" is a different offer in the next city — so it is the one that has to be readable without scrolling anything. Left: a pin, the place, and the radius. Right: the filter affordance with a COUNT.

  **The count, not a dot, and it is the same count.** `<FilterChips>`'s leading chip is a 32px circle, so it shows a dot — a number inside it is a number nobody reads. This is a full-width row with a word on it, so the badge says HOW MANY constraints are applied, which is the difference between "something is filtered" and "four things are, and that is why there are three results". Both read `activeFilters` off the URL state; there is no second counter.

  **Still never a coordinate.** This pair holds a `lat` and a `lon` and no geocoder, so the line prints the name it was HANDED (`geoLabel`), or says a place is chosen, and adds the radius — which IS a number this pair owns (`radius_km`). With nothing applied it says the search is looking everywhere, which is both the truth and the invitation to narrow it. `test/locationSummary.test.tsx` repeats `geo.test.tsx`'s negative assertion for the new surface: no digit of the point reaches the DOM.

  **One location sheet, two doors.** The geo chip's bottom sheet moved into `geoSheet.tsx` and both surfaces mount it, because on the ref both rows carry a location control and a person tapping either must land in the same place. Two copies of a sheet is two places for "clear the location" to drift. `<FilterChips>` keeps its existing test ids; the summary line has its own, so a page holding both rows never hands a test two elements under one name.

  **`resultsHeader` is a NEW slot, and the four existing ones were each checked first.** `filtersHeader` is inside the filter panel — on a phone that is behind the sheet, which is precisely where a location summary must not be. `breadcrumb` renders in the right position but names a walk up the CATEGORY tree, so a host wanting a trail AND a location row would have had to choose. `resultsHeading` and the pane's `toolbar` are inside the results pane, below the chips. Nothing sat between the search box and the filters, and that gap is exactly where the ref puts this row. It renders in the page's vertical stack, so it spans the full width in both layouts — above the chip row on a phone, above the two columns on a desktop — because what it states describes the whole page, not the results column of it.

  **Saved search is still not here.** The "notify me about new ones" control remains the host's, in the existing `resultsAction` slot, and remains a STUB there: there is no saved-search backend, no subscription, no schedule and no consent record, and this release does not pretend otherwise.

  New key in en/ru/es: `search.geo.everywhere` — deliberately not a reuse of `search.geo.clear`, which is the label on a BUTTON that widens the search. The two are the same word in English and diverge the moment a translator reads one as an imperative.

- 835526f: **"How many results would this give me?" is a hook now — and it says out loud that the backend has no way to answer it cheaply.** `useSearchCount(state)`, headless, from the package root.

  A quick-search panel's button ("Show 128 listings") has to know the total for a state that is not on screen and not in the URL: the person is still composing it. `<SearchResults>` cannot answer that — it reads the committed URL state — and `useAppliedCount` deliberately reads the page already in cache rather than issuing a search of its own. So this is a read over a state the caller hands in, and it returns the fleet's shape for one: `LoadState<{ count: number | null; kind: SearchCountKind }>`.

  **There is no count-only endpoint, and this hook rides the full query on purpose.** `SearchApi` is `query`, `suggest` and `ranking`; nothing answers "how many" without also assembling a page. So the request is the ordinary `/query` with `limit=1` and `facets=off`, and the total comes out of the envelope. That has a real cost — the engine still ranks the candidate set — and it is written into the hook's doc comment rather than hidden behind a name that sounds cheap. **Follow-up for stapel-search:** a `GET /count` verb answering the three count fields plus `degraded[]` and nothing else. When it lands, this hook's body changes and its signature does not.

  **What is dropped from the state is the interesting half.** `anchor`/`direction` go, because a cursor asks about a PAGE and a count is about the whole set (keeping one would also cache the same total once per page somebody walked through). `sort` goes, because the total does not depend on the order and keeping it would miss the cache on every sort change. `facets` goes to `"off"`, because counting facets is the expensive half of a request that draws no facet panel. Everything that changes the ANSWER — `q`, `category`, `owner`, filters, ranges, geo, `lang` — is sent exactly as a real search would send it. `countQueryState()` is exported so this is readable rather than inferred.

  **The debounce is the mitigation the endpoint gap forces.** The FIRST state is asked about immediately — a panel that opens should not wait a quarter second to say its number — and every change after that is coalesced onto the LAST one (`SEARCH_COUNT_DEBOUNCE_MS`, 250ms; `0` disables it). Typing "hond" then "honda" asks once, about "honda", never about "hond" late. `enabled: false` holds the hook at `loading` for a panel still resolving its category.

  **The kind travels with the number.** `"exact"` is a total, `"at_least"` is a floor, `"unknown"` is the engine declining to say — and `count: null` under `"unknown"` is never rendered as `0`. That is the same contract `state/degradations.ts` states for the results page, reused rather than restated, so a counted button cannot drift from a counted heading.

  Also exported: `SEARCH_COUNT_PAGE_SIZE`, `SEARCH_COUNT_DEBOUNCE_MS`.

## 0.9.1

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

## 0.9.0

### Minor Changes

- e1b1d9b: **A location is now said in words, and a search can open where the visitor is.** `geoLabel` and `defaultGeo` on `<SearchPage>`; `geoLabel` on `<FacetPanelPane>` and `<FilterChips>`; `defaultGeo` on `<SearchStateProvider>`.

  **The panel printed coordinates.** Under the "Location" heading, on the desktop rail and on the phone's location chip, a person who had chosen a place on a map read `Around 55.756, 37.617`. That is the pair's own storage leaking onto the screen: `lat`/`lon`/`radius_km` are URL parameters because the URL is the state, and none of that is a display concern. Two numbers to three decimals cannot be checked by the one reader who could have checked an address — so a point that landed in the wrong suburb looked exactly as authoritative as the right one, and the right one looked like machinery. It is the same defect class this pair is careful about everywhere else: a value rendered as if it were an answer, when nobody can tell whether it is.

  **`geoLabel`** is what the constraint is CALLED. Whoever turned an address into that point still has the address — the geocoder's own answer, the city an IP guess named, the text on the map pin — and hands it back: `geoLabel="Tverskaya, Moscow"`. Set it once on `<SearchPage>` and both filter surfaces take it, so the chip row and the rail cannot drift into describing the same URL two different ways. Without one the line reads **"A chosen place on the map"** (`search.geo.chosen_place`, en/ru/es) — an honest sentence about a place this package genuinely cannot name, because naming it needs a geocoder and a search package must not grow one to fix a bad line. `search.geo.center` (`"Around {lat}, {lon}"`) is **removed** from the key registry and from all three bundles; the bbox sentence is unchanged, since an area on the screen was always describable without measuring it.

  **`defaultGeo` — the search opens where the visitor is.** A storefront that knows roughly where somebody is standing should not make them type it: a granted browser prompt, or the server's IP guess when there was none. The host resolves it — `usePermission("geolocation")` and a geocoder both live outside this pair — and passes the two numbers in. The page still does not know what a map is.

  Everything hard about the feature is about not overruling anybody, and the URL is what makes the rules statable:

  - **Only into a URL that carries no geo at all.** A link with `lat`/`lon` or `bbox` already means a place, and it must mean the same place for everyone who opens it. A default that overwrote it would turn one address bar into two different searches.
  - **Once, and never again after a clear.** Tracked as "has anyone spoken about location yet" in a ref, not by comparing the default against the current value — a cleared location and an unapplied default are identical in the state, and only the record of who spoke tells them apart. `setGeo` marks the question answered, including when the answer is "anywhere".
  - **Late is fine.** A permission prompt and an IP round trip both resolve after the first paint, so `undefined` on mount and a value three renders later still applies — provided the URL is still empty of geo at that moment. The prop is typed `SearchGeo | undefined` for exactly this, so a host passes what it has without a conditional spread.
  - **It replaces the history entry rather than pushing one.** The visitor did not perform this change; Back should leave the page, not undo a centring they never asked for. The adapter seam has carried `{ replace: true }` since it was written, and the react-router binding honours it.

  Tests cover all four rules plus the wire the centred search actually goes out on, and assert the coordinate's own digits appear nowhere in the rendered page — on either surface, in a chip, a heading or an aria-label — because a future sentence that quietly reintroduces them under a different key is the same defect.

## 0.8.0

### Minor Changes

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

- 9545a2f: Search: the five blank stories, the phone filter path, money, and the dark scope

  **Five stories rendered nothing.** `results-pane--*` and `filter-panel--*` crashed on
  `data.items.filter` / `data.facet_meta.skipped` — 15 blank shots, including the designed
  empty state. The seeded demos wrote the answer into the query cache and `useSearchQuery`
  sets no `staleTime` (drill-down facets must never serve a stale page), so TanStack
  refetched on mount and the demo `fetch`, which had no handler for a variant that seeded
  instead of mocking, replaced the page with `{}`. A seed now mounts as a handler too, and
  an UNMOCKED path answers 503 rather than an empty 200, so a forgotten handler renders the
  pane's "we could not run this search" arm instead of a white screen.

  **The phone filter sheet had no visual evidence at all** — the only filter path a phone
  has, reachable only by a tap. `<SearchPage defaultFiltersOpen>` opens it on mount (for a
  container that deep-links into the filters), and `search.filter-sheet` photographs it.
  Its commit button now says **"Show 25+ results"** (`useAppliedCount`, cache-only — no
  second request), the sheet no longer prints "Filters" twice (`FacetPanelPane heading`),
  and the opener drops the "(0)" until something is applied.

  **Money.** `3200 RUB` → `₽3,200`, through core's `useFormat().number` with
  `style: "currency"` — the same `Intl` path `@stapel/currencies-react`'s `formatMoney`
  takes. Non-numeric prices pass through; an unusable code falls back to a grouped number.

  **Contrast, touch targets, orphans.** The DSA "Promoted" tag was `warning-on` (white)
  over `warning-bg` (cream) — the one legally mandated string in the package, at ~1.2:1;
  it is `warning` now, in both themes. Degradation banner lines drop `type="secondary"`
  (grey on the warning tint failed AA). `size="small"` is gone from the range Apply/Clear,
  the category/geo/clear-all buttons, so the shared skin's 44px phone control height
  applies. The range Apply is primary when there is something to apply, not before. An
  unfilled `renderGeoFilter` no longer leaves a "Location" heading over empty space in a
  production build, and a facet group with no options draws no heading.

  **Copy.** Scorer slugs are named from the ranking disclosure the pair already fetches
  (`geo_decay` → "Distance"); skipped facet slugs from the category schema (`power_w` →
  "Power"); `applies_to_sorts` through the sort control's own labels; the weight tag is
  labelled; the unreadable-link notice says "price", not `r.price`, and no longer explains
  `from..to` or `lat`/`lon`. New keys `search.filters.show_count{,_at_least}` (plural
  families) and `search.limit.from_link`, in en/ru/es.

  **Layout.** The desktop filter rail is a fixed 280px instead of `Col md={7}` (measured at
  45% of a 1280px page). Result cards carry the photo well filled (`fit` needs a box when
  the snapshot has no aspect) and the whole row is one link when the doc type stores
  `card.url`. The three superseded headless debug-dump demos are gone; their components are
  covered by the skin demos that supersede them.

## 0.6.0

### Minor Changes

- 80617e9: The search page can start a search.

  `setText` had zero callers in the entire repository: the codec carried `q`, the state
  machine could set it, the request sent it, and no screen could type one. Six of the nine
  state setters had no control at all. This release is the missing half of the pair.

  - **`<SearchBox>`** — the query box, debounced (350ms, `replace: true`, so ten letters are
    one history entry), capped at the server's own `MAX_QUERY_CHARS`, with a typeahead over
    `GET /suggest` — an endpoint that had been typed and unreachable since 0.1. `useSearchBox`
    is the headless half; `useSuggest` the hook. Exported, so a container's header can mount
    the same box the page does (`searchBox={false}` then keeps exactly one on screen).
  - **Range filters** — `r.<slug>=from..to` finally has a control. `state/ranges.ts` decides
    which rows exist (numeric features of the category schema, plus any slug the URL already
    constrains); `<RangeFilterRow>` commits on Apply and refuses a backwards range with the
    reason beside the button instead of returning an empty page.
  - **Category, location, language and page size** — `renderCategoryFilter` and
    `renderGeoFilter` are named slots the categories/geo pairs fill, with `SlotPlaceholder`
    where they are not; either way a constraint that arrived in a shared link now has a control
    that widens it again (clear the category, adjust or clear the radius). `<LanguageSelect>`
    and `<PageSizeSelect>` bind `setLanguage` and `setLimit`.
  - **No reason lives in a hover any more.** The pager, the distance sort and the DSA Art. 26
    `promoted` explanation were all `title=`/`<Tooltip>` — invisible on every phone and on
    every disabled button. They are visible text now (`GatedButton`/`GatedControl`, and plain
    copy under the marking). The pager is absent, not dead, when there is nothing to page.
  - **The generic card draws `image_url`** through `@stapel/image` (new optional peer), in an
    aspect box, with the promoted tag on a `--stapel-*` role instead of antd's `gold` preset.
  - **On a phone the filters are a bottom sheet** behind a "Filters (N)" button, through the
    shared `SkinDialog`, instead of a full-width panel stacked above the first result.
  - **The pair's `theme.tsx` and `ErrorAlert.tsx` are deleted** in favour of
    `@stapel/tokens-antd/skin`'s `SkinTheme` / `ErrorAlert` / `EmptyState` / `LoadList`.
    `SearchSkinTheme` is no longer exported (pre-1.0 breaking = minor): import `SkinTheme`
    from the substrate — same props, and a runtime `data-theme` flip repaints it.

  Peers: `@stapel/core >=0.18.0`, `@stapel/tokens-antd >=0.6.0`, `@stapel/image >=0.3.0`
  (optional — only the `/default` skin needs it). The `/default` size budget moves 13 KB → 16 KB.

### Patch Changes

- 308e3d6: Every `/default` surface is drawn, seeded and photographed.

  The skin shipped in the last release with one demo out of twelve names: the pair could
  be read in source and not LOOKED at, which is the state §54's gate exists to end. All
  twelve are covered now, and covered in the state each one is named for.

  - **Eleven new skin demos** — the results pane (found / phone / a search that ran and
    matched nothing), the filter panel (open, and narrowed by a shared link so every
    constraint's door-out is visible), the ranking disclosure, the result card (promoted
    with a photo, and plain), the query box, the sort gate (blocked and open), the page-size
    ladder, the language filter, the numeric range row, the degradation notice (banner and
    inline) and the unreadable-link notice. Each imports from `src/default`, each has a
    `viewport: "phone"` variant, each variant declares the `step` it is seeded at.
  - **Demos are SEEDED, not fetched** (`DemoSeed` in the demo harness): the answer is written
    into the query cache under the key the pair's own codec derives, so a variant opens in its
    state on the first frame instead of photographing the same skeleton under three names.
    `assertVariantsRenderDistinctly` is wired into the demo suite and enforces it.
  - **Dedicated suites** for `useSearchBox` (debounce, one history entry per word, the URL
    winning whenever it moves on its own, the `MAX_QUERY_CHARS` cap), `useSuggest` (the
    three-character floor, the clamped limit, a refusal that leaves the box typeable, a menu
    that stays shut on an empty answer) and the range model (which slugs get a row, what the
    row refuses, and that the reason stands beside the button).
  - **A render matrix per surface** — each of the four surfaces in phone and desktop, light
    and dark, asserting the mode is the DOCUMENT's rather than a default baked into the skin,
    plus the filter surface following the viewport. `setViewport` / `setDocumentTheme` are the
    test harness helpers the setup file has been pointing at.

  No public API change: `src/` is untouched. The demo registry, manifest and `llms.txt` are
  regenerated.

## 0.5.0

### Minor Changes

- d778c54: `<SearchPage>` stops laying out a column for filters that do not exist, and
  stops printing a second heading over the list.

  - The filter column was unconditional. On a deployment whose search plan
    declares no facets that spent a quarter of `/s`, of every category page and
    of every seller page on an illustration saying "no filters for this search" —
    three screens with a hole in them. The page now asks the facet bag what it
    has and gives the results the whole width when the answer is a LOADED zero.
    `loading` and `failed` keep the column: a panel that has not answered yet is
    not a panel with nothing in it, and a layout that reflowed mid-load would be
    worse than the hole. An active filter keeps it too.
  - `resultsHeading` / `<SearchResultsPane heading>`: what this surface calls its
    list. "Results" is only right when the person performed a search — a
    landing's newest-first strip, a seller's page and a category page each wrote
    their own caption above the pane and got "Results" underneath it a moment
    later. The name now goes INTO the heading row that already exists.
  - `filtersHeader`: a slot at the top of the filter column, for a filter this
    pair cannot ship. `SearchQueryState` has carried `geo` since 0.2 and
    `<SortSelect>` already disables "by distance" with the reason "no centre
    set", but nothing here could ever SET one — turning an address into a
    coordinate needs a geocoder, and a geocoder is the deployment's. Whatever a
    host renders here reads and writes the same URL state as the facets beside
    it.
  - `useFacetPanel()` is exported: the same bag as `<FacetPanel>`, for a caller
    that must know what the panel will render before it renders it. A render prop
    cannot answer a question asked one level up.

## 0.4.0

### Minor Changes

- 2d93b52: The count stops lying, and the banner stops crying wolf.

  The pair now reads stapel-search 0.2.0's count contract (pin `v0.2.0`): `count`
  is nullable, `count_is_lower_bound` marks a floor, and `exact_total` describes
  the answer rather than the engine. `page.countKind` turns the three wire fields
  into one decision — `"exact"` renders «25 объявлений», `"at_least"` renders
  «1200+ объявлений» through `tPlural` (a new `search.results.count_at_least`
  family in en/ru/es), and `"unknown"` renders **no count line at all**. The
  state this replaces printed «Примерно 0 объявлений» over four visible cards on
  the live storefront: 0.1.0 had no way to say "we do not know" except `0`.

  `<DegradationNotice>` no longer raises a warning banner for a `degraded[]` that
  contains ONLY `exact_total`. It is a count nuance, not a failed search — the
  rows are right and the consequence is already spoken by the count as "N+" —
  and a banner that cries wolf on every landing page is one nobody reads on the
  day `category_rollup` shows up in it. Beside any other degradation it renders
  as before. Volume is now the container's call: `<SearchResultsPane>` and
  `<SearchPage>` take `degradationNotice?: "banner" | "inline" | "off"`
  (default `"banner"`), so a landing page can pass `"inline"` or `"off"`.

  New exports: `countKind`, `isCountNuanceOnly`, `SearchCountKind`,
  `DegradationNoticeVariant`. `SearchPageInfo.count` is now `number | null` and
  gains `countIsLowerBound` / `countKind`; `countIsEstimate` (both the helper and
  the bag field) is deprecated — it cannot see `count: null`.

## 0.3.1

### Patch Changes

- **Peer floor raised to `@stapel/core >=0.17.0`.** `SearchResultsPane` calls `useTPlural`, which first shipped in core 0.17.0, while the declared floor still said `>=0.15.0`. Inside the monorepo every package compiles against the workspace peer and never against its own floor, so nothing here could have caught it — only a consumer installing at the floor would have, after the release, with a runtime `undefined is not a function` on the results heading. `check:peer-floors` reads each peer's release tags and now sees it; this is the fix, not a suppression.

## 0.3.0

### Minor Changes

- 5246040: A result page that reads like one: plural counts, a grid, and one of each label

  Three findings from a walk over the live storefront, all of them in the pane a
  visitor spends the whole session looking at.

  **The count is counted copy.** `"Примерно {count} объявлений"` was one Russian
  string for every number — right for 5–20, wrong for 1, 2, 3, 4 and 21, which is
  most of the pages a catalogue actually serves. Both count families are now
  CLDR plural families (`.one` / `.other` in en and es, `.one` / `.few` / `.many`
  / `.other` in ru) rendered through core's `tPlural`, and the parity test asks
  `Intl.PluralRules` which forms each locale can land on instead of checking a
  hand-written list. `SEARCH_I18N_PLURAL_KEYS` names the families for a host
  overriding the copy: **a host bundle that overrides
  `search.results.count_exact` / `…count_approximate` should move to per-category
  keys** — the flat key still renders (core falls back to it) but with one ending
  for every number, which is the defect.

  **The results are a grid.** `<Flex vertical>` made every page a one-column
  full-bleed stack; a 1400px catalogue drew two enormous cards and a screenful of
  white. The default is now `repeat(auto-fill, minmax(280px, 1fr))` — as many
  columns as fit, each at least a readable card, one column on a phone, no
  breakpoints to maintain. `renderResults(items)` is the new layout slot above
  `renderCard`: a container that wants a table, a masonry wall or a list beside a
  map replaces the grid entirely, and the pane keeps its four load arms, so
  "nothing matches this search" is never the slot's problem.

  **One heading and one sort control.** `<SearchPage>` captioned its toolbar
  "Results" and then mounted a pane whose own heading says "Results"; the sort
  control printed its label and then repeated it as the select's placeholder,
  with no value showing. The pane now owns the heading row and takes a `toolbar`
  slot beside the count (that is where `<SortSelect/>` goes), the placeholder is
  gone, and `useAppliedSort()` — a new headless hook — reads the sort the SERVER
  reported for the page already in cache, so a URL with no `sort` shows what the
  results are actually ordered by. It subscribes with `enabled: false`: the same
  query key the pane fills, never a request of its own.

## 0.2.0

### Minor Changes

- 6356af8: New package: `@stapel/search-react` — the frontend pair for stapel-search, and
  the one surface a storefront's catalogue, category and search pages all come
  from.

  ```tsx
  const runtime = createSearchRuntime({ baseUrl: "/search/api/v1/" });
  <SearchProvider runtime={runtime}>
    <SearchPage adapter={useRouterSearchParams()} defaultType="listing" />
  </SearchProvider>;
  ```

  No session, no workspace id, no auth client: every endpoint it calls is
  `AllowAny`, so a catalogue renders for a visitor who will never sign in.

  **The URL is the state.** Text, category, facet filters, ranges, geo, sort, page
  size and the keyset cursor all live in the query string, under the backend's own
  parameter names, and no component keeps a second copy. Copying the address into
  another tab reproduces the page, Back removes exactly the last filter, and a
  reload loses nothing — by construction rather than by discipline. Changing any
  of them drops the keyset cursor, because `anchor` is a position inside one
  ordered candidate set and carrying it across a filter change answers page 4 of
  a different search. The router is a two-member seam (`SearchParamsAdapter`);
  `./router` binds react-router's `useSearchParams`, and a Next.js app or a plain
  `URLSearchParams` satisfies the same shape.

  **Facets are drill-down, and the panel shows it.** Each is counted with its own
  filter removed, so picking a value leaves its siblings with the counts you would
  get by switching to them; closed sets keep their authored order, zeros included.
  The server sends no option labels — they are keys in the category's feature
  schema — so `categoryFeatures` is an explicit input and the captions resolve
  through `@stapel/attributes-react`'s `formatFeatureValue`, the same formatter a
  card uses.

  **What the server admits, the screen repeats.** `exact_total: false` renders as
  "about N", `facet_meta.approximate` says the counts are a sample, a skipped slug
  shows "not counted" rather than `0`, and every `degraded[]` literal becomes a
  line in a banner — including one this build has no wording for, which arrives
  with its raw text. A failed search says "we could not run this search" with a
  retry, and `error.400.search_window_exceeded` says "narrow the search"; neither
  is ever spelled "nothing found".

  `promoted` (DSA Art. 26) rides every item under every sort and reaches the card
  slot whole, so a storefront's own `<ListingCard>` can still mark it; the P2B
  Art. 5 ranking disclosure ships as a headless bag and a page, listing even the
  parameters the configured engine cannot evaluate.

  `./default` is the antd skin (`SearchPage`, `SearchResultsPane`,
  `FacetPanelPane`, `RankingDisclosurePane`); the main entry carries no antd and
  no router.
