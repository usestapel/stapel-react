# @stapel/search-react — module guide

The human companion to the generated `llms.txt` (agent context) and
`manifest.json` (machine catalog). `README.md` is the how-to; this is the
why-it-is-shaped-this-way.

Built against **stapel-search 0.1.0** (contract pin
`352cce979cee11936a8c822212fe87e377dd08cf`).

## Layers

- **api/** — `createSearchApi(client)`, one method per endpoint a storefront may
  call (`query`, `suggest`, `ranking`), over the generated
  `components["schemas"]` from this pair's own package-local
  `api/generated/schema.ts` (`pnpm gen:api` ← stapel-search `docs/schema.json`).
  `searchQueryParams(state)` is exported from here because it is *also* what the
  query key is built from — see "the key is the request" below.
- **state/** — the pure layer, and the biggest one: the URL codec
  (`urlState.ts`), the `degraded[]` parser, and the facet model. No React, no
  router, no fetch, which is what makes the round trip testable in both
  directions without a DOM.
- **model/** — `searchQueryKeys` (one factory, `["search"]` namespace),
  `createSearchRuntime`, context/hooks, and the two read hooks.
- **headless/** — `SearchProvider`, `SearchStateProvider`, `SearchResults`,
  `FacetPanel`, `RankingDisclosure`.
- **i18n/** — the en floor + generated backend error bundles; `ru`/`es` as their
  own subpaths. `ru` is the storefront's default language (storefront spec verdict F1).
- **default/** — the antd skin, a separate entry point.
- **router/** — the react-router binding, a third entry point (see below).
- **nav/** — two public entries: `/s` and `/ranking-disclosure`.

There is **no `flows/` layer**: stapel-search annotates no `@flow_step`, and a
search is not a multi-step flow (spec §8.1 — `flows/` only where one exists).

## Why the URL codec is the centre of the package

A search that cannot be shared is not a search — the acceptance criteria the
spec sets (§4.2) are all about a link: copy it into another tab and get the same
page, press Back and lose exactly the last filter, reload and lose nothing.

Every one of those follows from a single decision: **the query string is the
only copy of the state.** No component holds a duplicate, so there is nothing to
keep in sync. `SearchStateProvider` parses on every render from the adapter's
`URLSearchParams` and writes back through `writeSearchState`; the components
below it read a bag and call mutators.

Two consequences worth stating because they are easy to get wrong:

1. **The parameter names are the backend's**, not a prettier set of our own. A
   browser URL is then the API query string — a support ticket that pastes a
   link is a request anyone can replay with curl — and there is no translation
   table to drift.
2. **Push vs replace is deliberate.** A filter change PUSHES (that is what makes
   Back remove exactly one filter); typing in the search box and changing the
   page size REPLACE (one history entry per keystroke would make Back useless).
   The adapter forwards the flag; an adapter that ignores it breaks the Back
   button, which is why the seam has it rather than hiding it.

### The cursor is dropped by every change that is not a page move

`anchor` is `{v, k, o}` base64url-encoded — a position inside ONE ordered
candidate set, over the active sort. Carried across a filter or sort change the
server either refuses it (`error.400.search_bad_cursor`) or honours it against a
different set and answers page 4 of something nobody asked for.

So `patchSearchState` drops `anchor`/`direction` unless the patch itself sets
them, and every mutator in the provider goes through it. "Changing a filter
returns you to the first page" is a property of the state machine, not a rule
each call site remembers.

## Why `@stapel/core` gained repeatable query parameters

`f.<slug>` is read with `getlist` server-side: repeating the key is the OR
within a slug (`stapel-search/query.py`). Core's client built its query string
with `URLSearchParams.set`, which cannot express that — a second value silently
replaced the first, and the only alternative was for this pair to hand-build its
own URL. That would have been a second query encoder sitting next to core's,
outside its escaping and outside `stapel/no-string-paths`.

Core 0.15.0 therefore accepts an ARRAY value and `append`s it, in order; an
empty array contributes nothing, exactly like `undefined` ("no filter" and "a
filter with no values" must not produce different URLs). This pair's peer floor
is `>=0.15.0` for that reason and no other — the symbol set is unchanged, so
`check:peer-floors` could not have caught an understated floor here.

## The key is the request

`searchQueryKeys.query()` is keyed on the very object `searchQueryParams()`
hands the client. A key built from a hand-picked subset is how a parameter comes
to change the request but not the key — new filter, cached rows. TanStack hashes
with sorted-key JSON, so equal states hash equal regardless of construction
order, and each cursor's page stays cached under its own key, which is what
makes Back instant.

## `keepPreviousData`, and why it is a correctness choice here

Facets are drill-down: the point of the panel is that choosing a value leaves
its siblings showing what you would get by switching to them. A panel that
blanks to a spinner between clicks cannot show that — the numbers vanish and
reappear, which reads exactly like the naive facets this contract avoids. So the
previous answer stays on screen while the next is in flight, with `isFetching`
for a skin that wants to dim it.

The load discipline is intact: the first load has nothing to keep and is
`loading`, and a failure still lands as `failed` rather than leaving stale rows
pretending to be current.

## The slot seams

L2 pairs do not import each other, so what a storefront must supply are props,
not dependencies (spec §6.2 items 1–2):

- **`renderCard`** — `<ListingCard>` from `@stapel/listings-react/default`. The
  generic card here is a working default over a documented set of conventional
  `card` fields (`title`, `price`, `currency`, `location`, `images`, `image`,
  `url`), because `SearchItem.card` is deliberately free-form: "stored row
  fields, so a result page costs one query". `images` is the whole gallery in
  seller order (stapel-classified 0.7.0) and `image` is `images[0]`; both hold
  opaque `<type>/<hash>` CDN references, so the card draws them through the
  runtime's `resolveImage` seam — the same seam `@stapel/listings-react`
  states, and the same function a container passes to both.
- **`renderCardSkeleton`** — that card's placeholder while the first answer is
  in flight, `<ListingCardSkeleton>` for the card above. The pane supplies the
  cells, their number and the busy status; the slot fills one cell and is told
  whether it is a grid column or a list row. Without it the pane draws a photo
  and three lines: the generic card's shape in a grid; in a list, a compact row
  that is shorter than the generic card on wide screens. A host with its own row
  card passes this slot.
- **`renderEmpty`** — the host's own empty state in place of the built-in one,
  given the built-in `exits` and the `query` text; `renderEmptyExits` (a node
  between the advice and the exits) is ignored beside it.
- **`categoryFeatures`** — the category's feature schema, from
  `categories-react`. The server sends `{value: count}` and no labels; the
  captions are translation keys in that schema.

Facet values are rendered through `@stapel/attributes-react`'s
`formatFeatureValue` — the same formatter a card and a spec table use, so a
value cannot read one way in the filter and another way in the result. The wire
carries facet values as index TERMS (strings), so `facetOptionLabel` coerces
back into the shape each type's formatter expects: `select` is a list even for
one value, `date` is a Unix timestamp integer, `int`/`float` are numbers.

## The search box reaches the catalogue

Until stapel-search 0.7.0 `/suggest` answered title prefixes only, so typing a
word that names a SECTION answered listing titles and nothing else — the search
field could not reach a category at all. 0.7.0 makes the answer two-part and
`categories` is the primary half:

| field | what it is |
|---|---|
| `path` | display names root→leaf — the only thing telling three same-named leaves apart |
| `category` | the ancestry as ids joined with `/`, to pass VERBATIM as the `category` parameter |
| `count` | live listings under it, descendants included — the number the SERP reports |
| `id` / `slug` / `name` / `depth` / `match` | identity, and how the name matched (informational; ranking is by `count`) |

`useSearchBox` surfaces them as `categories`, and `<SearchBox>` draws them as
their own labelled group ABOVE the terms, each row printing the path and the
count (a plural family — Russian needs four endings). Selecting one calls
`chooseCategory`, which writes `{ q: "", category: entry.category }` in ONE
patch: the server's own joined string, never a path the client reassembled, and
the text goes with it because the row quoted the section's count and the
destination has to show that count rather than the section intersected with a
title search.

Three honesty rules ride along:

- **absent key ⇒ today's behaviour.** Every member of `SuggestAnswer` but
  `backend` is optional. The generated `SuggestResponse` declares 0.7.0's five
  new fields required, which is true of one server and false of the others a
  storefront is deployed against.
- **`degraded: ["category_suggestions"]` ⇒ no group at all.** An empty group
  under a heading is the box claiming the catalogue has no such section — a
  claim the answer never made. Not a banner either: the reader is mid-word and
  a missing provider is the operator's business.
- **`degraded: ["category_rollup"]` ⇒ rows without numbers.** Every count reads
  `0` because the ancestry never arrived, so the counts are dropped and the
  destinations kept. Outside that case a `count: 0` row is filtered out: the
  server really does return empty sections, and following one is a dead end
  dressed as a destination.

## Which counted slugs are filters, and who names their values

The facet plan is derived from the leaf category's feature defs and the counter
counts what is indexed, so a real classified answer carries `imei` and
`video_file_url` beside `condition` and `vendor`. Neither is a filter: an
identifier is unique per document and a URL is free text, and a chip offering
one IMEI with a count of one crowds a 390px row.

`FACETABLE_FEATURE_TYPES` is the verdict, read by value TYPE from the same
`categoryFeatures` schema everything else here reads — the select family, the
vocabulary-backed family (`VOCABULARY_BACKED_TYPES`, imported rather than
retyped) and `bool`. Two rules keep it honest:

- a slug with **no feature def** is KEPT. `categoryFeatures` is optional, a
  feature can be retired after the write that indexed it, and answering "not
  facetable" for silence would empty the row for every host that never threaded
  the schema through;
- a slug the **URL already filters on** is KEPT whatever the schema now says,
  or a link narrows the search with nothing on screen to widen it.

Captions have four sources, in this order, and none of them invents one:

1. the answer's `facet_labels` (stapel-search 0.4.0+) — the server saw the
   write-time snapshot;
2. the feature def's inline `options` table;
3. **`resolveFacetLabels`** — a host seam, `(slug, feature, values[]) →
   Promise<{value: caption}>`, batched per group, cached, given the query's own
   `AbortSignal`. It exists because a `ref_select` config carries a POINTER to a
   vocabulary (`optionsRef`) and no options, and reading that vocabulary is the
   host's business, not a search package's;
4. the raw value — a value nobody names keeps printing itself rather than
   disappearing, because a chip that silently drops an option is worse than one
   showing a slug.

Set on `<SearchPage>`, it reaches both filter surfaces: the desktop panel and
the phone chip row read one `useFacetPanel`, so they cannot print two words for
one value.

**The gap the seam does not close: EXISTENCE.** `resolveFacetLabels` names
values; it does not enumerate them. A `ref_select` group the server did not
count has no options from either side — the answer counted nothing, the schema
holds a pointer. Since 0.26 that is no longer a reason to take a
vocabulary-backed axis off the page: its control is a searchable field, the
field works over a dictionary the answer never enumerated, and a leaf holding
three cars is a fact about the stand rather than about the make axis. The rule
does not ask `mandatory` — the live laptops leaf marks none of vendor, model
and screen size required, and gating on it would have deleted the vendor
picker to save the make one. What the
client still cannot do is fill the list — so the fix on the other side stands
(the facet plan must count a required vocabulary axis, and stapel-search 0.14.5
now spends `MAX_FACET_FIELDS` in schema order, required first), and a host that
wants values in that field before the plan counts them wires
`resolveFacetLabels` to its vocabulary.

Every OTHER axis with no evidence is dropped: an authored option set the answer
zero-filled, or one the budget skipped, is a set of checkboxes each guaranteed
to return nothing (a live laptops leaf drew six of those and no filter). The
drop is reported: one `console.warn` per slug in development — never in
production, where the guard now asks "is this a dev build" rather than "is this
not production", because a browser bundle with no `process` shim answered the
second one wrong and shipped the warning to buyers.

### And a dead VALUE inside a live axis is dropped too

Since 0.43 the same reasoning reaches one level down. A facet option counted at
zero is not rendered: reviewers walking a live stand at 1024 and 1440 found a
colour axis offering six values at `0` and a condition axis offering its "new"
bucket at `0`, each a pressable control whose only outcome is an empty feed.
`facetOptionIsOfferable` is the predicate and it keeps exactly two things — a
value the reader has already chosen (a filter must keep the control that
removes it, and a chosen value the counter never returned is built at `0`), and
a `null`, which says nobody counted rather than none exist, so a deployment
that publishes no counts keeps its whole list. A group left with nothing
offerable draws no heading either (`facetGroupIsEmptyHeading`), except the
vocabulary-backed one, whose control is a field over a dictionary.

The rule is the OPTION LIST's. Count-bearing controls a host composes itself —
partition chips, a vocabulary band — print whatever the host rules they print.

### And an axis the catalogue disowns is not drawn at all

`config.facet: false` is the catalogue's own buyer-facet opt-out (D74): the
parcel's weight, length, height and width, the wholesale block, the packing
quantity — commerce metadata the seller states about the SALE rather than an
axis anybody shops along. No library can infer it from the type, because the
very same `int` is `mileage` one category over, so the catalogue says it in one
key and `stapel-search` reads it (`_is_facetable`) off the feature and then off
its config, defaulting to true.

Since 0.44 this pair reads it the same way, in `featureAllowsFaceting`. The
discrete half never needed it — those groups are built from the ANSWER, which
the engine has already filtered — but the RANGE half is built from the raw
category schema, and it pushed every numeric feature as a from/to row without
ever asking. On the live laptops leaf that was six of the seven rows a buyer of
second-hand laptops was offered, and on the committed catalogue it is 15,121
seller-only numeric occurrences across 2,642 leaves. Two exemptions: a slug
THIS ANSWER measured (`facet_meta.ranges` — the server publishing bounds is the
server saying it counted it), and a slug the URL constrains, which keeps the
row that clears it. The flag is honoured on the discrete half too, where it is
the belt against a stale index rather than the fix.

## The chip row's order is the row's product

At 390px about four chips fit before the fold. On a live phone category the
first seven were battery health, four parcel dimensions and two wholesale
counts — numeric attributes the category happens to declare, drawn ahead of the
price, the condition and the vendor.

That is an ordering defect in the part that survives, and it is fixed as one —
`orderChipFilters` re-ranks and deletes nothing:

1. the category chip, then the location chip — the two host-slot filters;
2. everything APPLIED, in band order — a constraint you set must be reachable
   without a flick;
3. then, unapplied: **core range axes** (`facet_meta.core_ranges`, the server
   declaring an axis that exists for every document), **counted facet groups**
   (the server counted them for this search and each carries its remaining
   counts), then **the category's numeric attributes**, which nothing ranks.

The sort is stable, so an authored option order survives to the row. Deleting
band 3 was considered and rejected: the only server signal that names a slug is
`facet_meta.skipped`, and that means the counter hit `MAX_FACET_FIELDS` — not
that a person cannot filter by it. `r.<slug>` still answers for a skipped slug.

## The chip row's leading chip is the category

There is no category facet on the server and no read path for one, so nothing
here synthesizes counts. What the SERP offers instead is a narrowing: the host's
`renderCategoryFilter` — the same slot the panel takes — becomes the FIRST chip
of the phone row, opening in the same sheet as every other chip, labelled with
`categoryLabel` (or the path's last segment) when the search is narrowed and
with the filter's own name when it is not. A host that fills no such slot gets
the row exactly as it was.

## Honesty flags are not decoration

Four independent signals, all surfaced:

| Signal | Where it comes from | What must not happen |
|---|---|---|
| `count` / `count_is_lower_bound` / `exact_total` | envelope | rendering a floor, or an unknown, as a total |
| `facet_meta.approximate` | candidate set over `FACET_CANDIDATE_CAP` | a precise-looking number |
| `facet_meta.skipped` | plan slugs dropped at `MAX_FACET_FIELDS` | a `0` where nothing was counted |
| `degraded[]` | `_degradations` + backend + facet counter | silence |

`degraded[]` is de-duplicated on parse, because the backend concatenates three
contributions without de-duplicating them (`services.py`) and the same literal
can arrive twice. An unrecognised literal is kept with `kind: "unknown"` and
shown with its raw text — a build that predates a new limitation should say so.

### The count has three states, and one of them prints nothing

stapel-search 0.2.0 replaced "a number, possibly approximate" with three
distinct answers, because the two-state version had to spell "we do not know"
as `0` — and the live storefront printed «Примерно 0 объявлений» over four
visible cards.

| envelope | `page.countKind` | rendered |
|---|---|---|
| `count: 25`, `count_is_lower_bound: false` | `"exact"` | «25 объявлений» |
| `count: 1200`, `count_is_lower_bound: true` | `"at_least"` | «1200+ объявлений» |
| `count: null` | `"unknown"` | nothing at all |

`countKind()` is the whole decision in one call, and it is deliberately
conservative: a bare `exact_total: false` (a server that predates
`count_is_lower_bound`) reads as a floor, never as a total, because "at least
N" is the one claim the visible page cannot contradict. `page.countIsEstimate`
survives as a deprecated alias; it cannot see `count: null`.

### An `exact_total`-only degradation raises no banner

The rule, and the reasoning, live in `isCountNuanceOnly()` and
`<DegradationNotice>`: `exact_total` is a count NUANCE, not a failed search.
The rows are the right rows, and its single consequence — the total is a floor
— is already spoken by the count as "N+". A warning box over an otherwise
perfect page teaches the reader that the page is broken, and a banner that
cries wolf on every landing page is a banner nobody reads on the day
`category_rollup` appears in it. Beside ANY other degradation it renders
normally, because the list is then describing an answer that really is
degraded.

Volume is the container's choice, not the library's: `<SearchResultsPane>` (and
`<SearchPage>`) take `degradationNotice?: "banner" | "inline" | "off"`,
defaulting to `"banner"`. A catalogue keeps the box; a landing page with six
cards under a hero passes `"inline"` (the same sentences, quiet secondary text)
or `"off"`. Nothing about `"off"` silences a degradation for other surfaces —
it is one surface saying "not here".

## Where the refusals go

`error.400.search_window_exceeded` gets its own branch in the results pane.
Everything about it looks like an empty page — a 400, no rows — and it means the
opposite: there are more results, they are just past `MAX_RESULT_WINDOW`. The
sentence is "narrow the search".

The views turn EVERY backend exception into `503
error.503.search_backend_unavailable`, so a client never has to distinguish a
500 from an outage: a dead engine is always "we could not ask", never "there is
nothing here".

## Notes on the contract, recorded rather than worked around

1. **`docs/flows.json` is `{}`.** Every other module ships `[]`. The monorepo's
   `gen-flows.mjs` requires an array and throws on an object, so this pair is
   not wired into `gen:flows` at all — which costs nothing, because there are no
   flows to generate. Upstream ask: emit `[]` for uniformity.
2. **The schema declares no `enum`s.** `sort`, `direction` and `facets` have
   their vocabularies in prose and in Python (`SORTS` is a setting a deployment
   may extend). So `sort` is typed as `string`, `SEARCH_SORTS` is the shipped
   list a control offers, and an unknown value is passed through for the server
   to refuse by name — a client that reset it would rewrite a shared link's
   meaning on load.
3. **`info.title` is empty and `info.version` is `0.0.0`** in the schema. The
   manifest's `backend.contract` comes from `pyproject.toml`, as everywhere else
   in this repo; nothing reads the schema's version.
4. **`prev_anchor` is absent when the previous page is the first one.** The
   cursor's absence is what "page 1" means under keyset paging, so walking back
   clears `anchor` rather than inventing one.
5. **`minLon > maxLon` in a bbox is legal** — the box crosses the antimeridian.
   The codec does not normalize it.

## Tests

103, in 12 files. The ones that exist for a named reason:

- `urlState.test.ts` — the round trip in both directions, the repeated `f.`
  key, the antimeridian bbox, unknown parameters preserved, and the cursor
  dropped by every non-paging change.
- `urlSync.test.tsx` — the same properties through the real provider and skin:
  a facet click lands in the URL and in the next request, the history gains one
  entry per filter (so Back removes one), a shared link reproduces the request.
- `facets.test.tsx` — drill-down siblings keep their counts, closed sets keep
  their declared order, a skipped slug says "not counted", labels resolve
  through the category schema.
- `results.test.tsx` — the four load outcomes, the window refusal as its own
  sentence, the three count states (`N`, `N+`, and no line at all), and
  `promoted` under every one of the five sorts.
- `pagination.test.tsx` — cursor forward and back with `direction`, both
  controls blocked WITH a reason, and the panel not blanking between clicks.
- `degraded.test.tsx` — every literal parsed, duplicates collapsed, unknown
  kept, an `exact_total`-only degradation raising no banner (and raising one
  again beside a real degradation), and the `off`/`inline` variants.
- `contract.test.ts` — every operation lands on a path the backend declares,
  every query parameter is one it declares, and `f.<slug>` is repeated rather
  than comma-joined.
- `pair.test.ts` — nav ids unique and namespaced, `surface` explicit, every
  component the manifest names actually exported, every `labelKey` in the
  bundle.
