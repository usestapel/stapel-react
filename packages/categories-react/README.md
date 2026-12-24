# @stapel/categories-react

The frontend pair for **stapel-categories**: the catalogue tree a storefront
navigates by, kept fresh with the module's own revision-delta protocol instead
of being refetched on every page.

The backend has **no tree endpoint** and **no slug lookup**, and it serves
category names as **translation keys**. This package is where each of those
three facts is handled once, in the open, rather than rediscovered by every
host.

Business + state in the main entry, zero visual opinion; the antd skin lives
behind `./default`. Built on `@stapel/core` (typed client + `StapelApiError`
envelope, `LoadState`, `createRepository`, i18n engine, TanStack Query) and
`@stapel/attributes-react` (the feature schema's value types).

## Install

```
pnpm add @stapel/categories-react @stapel/core @stapel/attributes-react @tanstack/react-query react
# for the default skin:
pnpm add antd @stapel/tokens-antd
```

## A catalogue, in six lines

**No session, no workspace id, no auth client** — every endpoint this pair
calls is a safe method under `ReadOnlyOrStaff`, so the catalogue renders for a
visitor who will never sign in:

```tsx
import { createCategoriesRuntime, CategoriesProvider } from "@stapel/categories-react";
import { CatalogPage } from "@stapel/categories-react/default";

const runtime = createCategoriesRuntime({ baseUrl: "/categories/api/v1/" });

export function CatalogRoute() {
  return (
    <CategoriesProvider runtime={runtime}>
      <CatalogPage />
    </CategoriesProvider>
  );
}
```

## The client builds the tree, because the server has none

`GET /categories/` returns **flat rows ordered by `revision`** — a sync feed,
not a menu. Ancestry rides along in django-treenode's columns, which are
**comma-joined primary-key strings**, not arrays:

```jsonc
{ "id": 4, "slug": "used-phones", "name": "category.used_phones",
  "tn_parent": 2, "tn_ancestors_pks": "1,2", "tn_children_pks": "" }
```

`buildCategoryTree(rows)` assembles the hierarchy, orders siblings by
`tn_priority` descending (ties by id, so a catalogue that never set priority
does not reshuffle between renders), and drops two kinds of row the endpoint
happily serves: soft-deleted ones, and **inactive** ones — `active` is filtered
server-side only by `/carousel/`.

A row whose parent is missing becomes a root rather than disappearing. Dropping
it would delete a live branch of the catalogue from the menu and give nobody a
reason.

## The catalogue is synced by delta, not refetched

The module documents the protocol on its own viewset: full GET → store
`revisions.global_max` → later `?min_revision=<stored>` → drop what comes back
`deleted: true`. This package implements it into an **app-scoped repository**
(`createRepository(..., { scope: "app" })` — the one sanctioned persistence
primitive), so a second page costs one small delta request instead of the whole
catalogue.

Two rules the documentation does not state are implemented anyway:

- **`revisions.deleted_ids` is the complete tombstone channel.** The
  `deleted: true` rows are paginated, so one can sit on a page a short walk
  never reached; `deleted_ids` is computed unpaginated over the whole table.
  Both are applied; the list is the one that is complete.
- **A multi-page walk pins `max_revision`.** Pages are ordered by revision and
  filtered at request time, so a write landing between page 1 and page 2 shifts
  every later boundary and the walk skips a row. The window is pinned to the
  `global_max` the first page reported, and the cursor never records reading
  past it.

A walk stopped by its page budget reports `truncated` and **rewinds its
cursor**: the rows are still shown, but the next sync redoes the walk rather
than sitting a delta on top of a catalogue that was never fully read.

## `/c/:slug` is resolved on the client

`CategoryViewSet` never overrides `lookup_field` and the list endpoint has no
slug filter, so `GET /categories/<slug>/` is a 404 and `?slug=` is ignored. The
storefront's `/c/:slug` resolves against the synced tree —
`resolveCategorySlug(index, slug)` — which is a second, independent reason the
tree is cached.

A slug is not "unknown" until the catalogue has actually loaded. Rendering
"there is no category here" during a sync shows a 404 for a page that exists.

## Names are translation KEYS

This is the fact most likely to be got wrong, so the package states it in the
types instead of in a comment.

`stapel-categories` stores keys and never owns a catalogue. Its
`DISPLAY_TRANSLATOR` seam is called from `Category.__str__` and the admin's
label cache — **no serializer calls it**. So a category arrives as
`{"name": "category.electronics"}` even on a deployment with a real translator
configured, there is no `?lang=`, and `GET /translation-keys/` is a
service-only extraction feed for translators, not a resolver.

Which strings are keys is declared per row, and the pair reads the flag rather
than guessing:

```tsx
categoryLabel(category)   // { kind: "key" | "literal", value }  ← `translatable`
featureLabel(feature)     // `translate: "none"` makes the name a literal
featureOptionsAreKeys(f)  // `translate: "all"` AND config.translatable_options
renderCategoryLabel(label, t)
```

The resolution goes through the **host's** i18n engine, and this package ships
no category names: a catalogue is a deployment's content, not a library's
chrome. When a key does not resolve, the key is shown — deliberately. A visible
`category.electronics` gets fixed; a prettified "Electronics" invented by the
library ships for a year in the wrong language.

## The feature schema, and where attributes-react takes over

`GET /categories/{id}/features/` resolves inheritance and order server-side and
returns the polymorphic attributes config **verbatim** — not through
`get_config_with_defaults()`, so an absent key means "the type's default", and
`@stapel/attributes-react` owns those defaults. `<CategoryFeatures>` hands the
rows over unmodified:

```tsx
<CategoryFeatures categoryId={id}>
  {(bag) => (
    <FeatureFields features={bag.features} values={values} onChange={set} />
  )}
</CategoryFeatures>
```

The same `bag.features` is what `@stapel/search-react`'s facet panel takes as
`categoryFeatures` to caption facet values.

### A `chips` parent with no features of its own: `effectiveFrom` and `divergent`

Since stapel-categories 0.20.1, a `chips` parent that declares no features
answers the **effective** schema instead of an empty one: the intersection of
its children's, so the parent — which renders the feed and the chip row for
all of them — has something to draw before a chip narrows the choice. The
response says which schema it sent with an `X-Effective-From` header, which
`StapelClient.get` cannot see; this pair reads it over a small `fetch`
carve-out (`api/featuresRaw.ts`, the one legal home of `fetch` per
`stapel/no-raw-fetch`) and hands it back as `bag.effectiveFrom`:

```tsx
<CategoryFeatures categoryId={id}>
  {(bag) => /* bag.effectiveFrom: "own" | "children" */}
</CategoryFeatures>
```

A feature only some children carry, or one whose config, `mandatory` or rules
disagree between them, carries `divergent: true` — its `config` is already the
widest the children accept. Drawing it before a chip is picked offers a
control that means something different depending which chip gets chosen, so
`visibleFeatures` hides it until then:

```tsx
import { visibleFeatures } from "@stapel/categories-react";

const shown = visibleFeatures(bag.features, { chipPicked: partitionChild !== null });
```

`chipPicked: true` is a no-op — pass it once the person has picked a
partition child, and every row (divergent or not) shows. `partitionChild`
comes from the cascade: see the commit-rule section below.

## Surface

| Export | What it is |
|---|---|
| `createCategoriesRuntime` / `CategoriesProvider` | wiring |
| `useCategoryCatalog` | the delta-synced tree, one hook, mounted once |
| `useCategoryChildren` / `useCategoryCarousel` / `useCategoriesRevision` | direct reads |
| `useCategoryFeatures(id)` | the category's schema: `UseQueryResult<CategoryFeaturesResult>`, an OBJECT `{ features, effectiveFrom }`, not an array — `mapLoad(loadStateFromQuery(q), (r) => r.features)` gives the rows as a `LoadState` |
| `useCategoryTree(depth = 3)` | the nested menu tree — one cached call, `GET /tree/?depth=N` |
| `browseStage(category)` | which page the category gets: `"tiles"` only for a root with children, `"feed"` otherwise |
| `childControl(category)` | the filter a feed page's own rail gets for this category's children: `"none"` \| `"segmented"` \| `"list"` |
| `buildCategoryTree` / `resolveCategorySlug` / `categoryBreadcrumbs` / `parseTreenodePks` | pure tree assembly |
| `applyCategoryPage` / `firstPageRequest` / `nextPageRequest` / `syncCatalog` | the delta protocol, testable without React |
| `categoryLabel` / `featureLabel` / `featureCommentLabel` / `renderCategoryLabel` | the translation-key answer |
| `<CategoryTree>` `<CategoryBreadcrumbs>` `<CategoryCarousel>` `<CategoryPicker>` `<CategoryFeatures>` | headless bags |
| `visibleFeatures(features, { chipPicked })` | hides a `divergent: true` row until a chip is picked |
| `useCategoryCascade` / `<CategoryCascade>` | the ladder of child selects the tile cap hands over to — one `children/` per rung, three commit rules |
| `/default`: `CatalogPage` `CategoryPage` `CategoryTreePane` `CategoryBreadcrumbsBar` `CategoryCarouselStrip` `CategoryTileGrid` `CategoryMegaMenu` `CategoryPickerField` `CategoryCascadeField` `CategoryFeatureList` | the antd skin |

Nav entries: `categories.catalog` → `/c`, `categories.category` → `/c/:slug`,
both `surface: "public"`. `/` is **not** claimed — the storefront's landing is
categories *plus* search, and a composed route belongs to the container that
composes it.

`<CategoryPage>` takes `renderListings` for the same reason: the results half of
`/c/:slug` belongs to another pair, handed in rather than imported across the
L2 layer. Leave it out and the page renders a NAMED placeholder in a
development build (`SlotPlaceholder`, `@stapel/core`) and nothing in
production — an unfilled composition slot that looks like a finished page is
the one defect nobody reports.

`<CatalogPage>` takes `renderIcon` and forwards it to the carousel. Carousel
icon references are opaque strings the backend refuses to resolve, so without
a resolver the tiles are text — by construction, not by accident, and never a
guessed CDN path that 404s on somebody else's deployment.

Theming is the shared substrate's: every surface wraps itself in `SkinTheme`
from `@stapel/tokens-antd/skin`, which reads the document's live `data-theme`,
paints its own background, and raises antd's `controlHeight` to 44px below the
tablet breakpoint. This package no longer exports a `CategoriesSkinTheme` or
its own `ErrorAlert` — import `SkinTheme` / `ErrorAlert` from
`@stapel/tokens-antd/skin` instead.

Below the tablet breakpoint `<CategoryPickerField>` is a trigger plus a bottom
sheet rather than an inline list: a drill-down is a journey, and a journey
rendered inline in a long compose form moves every field under it. Pass
`surface="inline" | "sheet"` to pin the shape for a host that is not the
viewport.

## Tiles are two levels: `browseStage` and `childControl`

**The stage answer changed** (2026-09-04, evening correction to the browse
contract): tiles are the home screen and a root's own page, full stop. Every
page below a root — no matter what its own children look like — is a FEED
over its whole subtree. `children_as` no longer decides the stage; it decides
the FILTER a feed page puts at the top of its rail.

```ts
browseStage(node)    // "tiles" | "feed"
// a ROOT with children → "tiles"   ·   everything else → "feed"

childControl(node)   // "none" | "segmented" | "list"
// childless → "none"
// children_as === "chips" → "segmented" (a single-select chip row — the
//   children are a PARTITION of one template, the same attribute set split by
//   a value their name expresses: new/used, buy/sell/rent, boys/girls)
// otherwise, with children → "list" (a single-select subcategory list with
//   counts — the drill-down the search answer already carries)
```

A `chips` row's children keep their ids, their paths and their URLs and stay
the placement target of a listing; only the presentation changes. Neither call
cares whether the row it is handed is a root or not by counting depth itself —
`browseStage` reads `tn_parent` / `tn_ancestors_pks` / a `CategoryTreeNode`'s
own `path` (whichever the row carries) to answer "is this a root", and both
calls read `children_pks` / `children_count` (stapel-categories 0.20.5 —
live children only), then `tn_children_pks` on an older server (a dev build
warns when this fallback fires — that column counts soft-deleted and retired
rows too), then `children_as`, before the nested `children` array to answer
"does it have any" — because a depth-capped tree read empties the `children`
array on its last level, and `children_as` survives that cut where the array
does not (the server sends it `null` **only** where a row truly has nothing
to present).

The superseded reading ("tiles end where the attribute schema begins", i.e.
`children_as: "tiles"` draws a grid at ANY depth) put tile pages six levels
deep on the imported tree, because schemas hang on the leaves. It is gone:
`browseStage` never looks at `children_as` at all.

The server sends the resolved `children_as`; `auto` is derived at import time
and never reaches the wire.

## A one-rung import wrapper is invisible: `isTransparentWrapper` / `browseChildren`

**Census addendum** to the browse-stages contract (2026-09-04): `/c/uslugi`
has one child (an import-only "offer" category) whose own children are the
real 34 groups — a level that exists only because the source catalogue
nested a real level under a placeholder one. Browsing skips it: a root's
tile page shows the wrapper's children directly, never a single tile
pointing at the wrapper.

```ts
isTransparentWrapper(children) // boolean
// true only for EXACTLY ONE child that itself has children — a leaf child,
// or two-or-more children, is never a wrapper

browseChildren(children, grandchildrenOf) // the rows a tile page should draw
// not a wrapper           → children, unchanged
// a wrapper, resolved      → grandchildrenOf(children[0])
// a wrapper, not resolved yet (grandchildrenOf returns undefined)
//                          → children — the ONE wrapper tile, until it lands
```

Both read the same fields `hasChildren`/`browseStage` already do — a flat
row's `children_pks`/`children_count` (falling back to `tn_children_pks` on
an older server), then `children_as` surviving a depth cut — so detecting a
wrapper never costs a request. Drawing its children does:
`grandchildrenOf` is the caller's accessor, `(child) => child.children` for a
nested `CategoryTreeNode`, or a small `useCategoryChildren` read gated on the
one candidate id for flat rows. `<CategoryPage subcategories="tiles">` wires
this itself (`TileSubcategories`); a host drawing its own tiles from
`useCategoryTree()` calls `browseChildren` the same way.

The rule fires **once**: a wrapper whose only child is itself a wrapper is
not chased further — the addendum names one substitution, not a walk to the
first branching descendant, and nothing on the imported tree has needed more
than one hop. `<CategoryCascadeField>` applies the same one-hop merge to
whichever rung a wrapper lands on, so a ladder never shows a one-option
"click to continue" select for an import level nobody may act on — the
wrapper's own children appear at that rung instead, fetched eagerly the
moment the wrapper is detected rather than only after a (pointless) click.

The breadcrumb trail applies the same rule to itself: a wrapper's crumb
(`Услуги → «Предложение услуг» → group`) prints as plain text — same
typography, no anchor, `aria-current` untouched on the real current crumb —
because the browse rule treats it as skipped over, not as a page a visitor
should land on. `<CategoryBreadcrumbsBar>` detects it automatically from the
trail's own rows (`isWrapperAncestor`, no extra request); an `unlink` prop —
also `<CategoryPage breadcrumbs={{ unlink }}>` — lets a host say so instead,
which REPLACES the automatic check rather than adding to it.

### An AUTHORED transparent node: `children_as: "transparent"`

stapel-categories 0.20.4 adds a second, independent way a level goes
invisible. The wrapper above is *inferred* from shape — one child, itself with
children — because the catalogue never marked it. A `"transparent"` node is
*authored*: the reference collapses this level on purpose, whether it has one
sibling or several. "Browsing skips this node: its children appear where it
would, its own page is its parent's."

```ts
isTransparentNode(node) // boolean — a pure field read: children_as === "transparent"
// true even for a flagged LEAF; a leaf cannot really be transparent, so every
// CALLER that acts on the flag (browseChildren, browseStage, the cascade)
// treats a flagged leaf as an ordinary leaf and warns in development
```

`browseChildren` now splices out **every** transparent child it finds among a
node's `children` — not only a lone one — replacing each with its own
children, in place, order kept:

```ts
browseChildren([before, transparentChild, after], grandchildrenOf)
// → [before, ...grandchildrenOf(transparentChild), after]
```

The structural lone-wrapper case is unchanged (it is just one more way a
single child can qualify), and the rule is still **one hop**: a spliced-in row
that is itself transparent is not chased further.

`browseStage` takes an optional second argument for this: a transparent
node's own page IS its parent's, so `browseStage(transparent, parent)`
returns exactly `browseStage(parent)` — a host that lands on a transparent
node's URL reads this as its cue to redirect to the parent instead of
rendering a page. Without `parent`, the answer is `"feed"`, never `"tiles"`,
for a node that is not itself a real destination. `childControl` returns
`"none"` for a transparent node for the same reason: it is never a
destination a filter rail belongs to.

`<CategoryCascadeField>` collapses a transparent rung the same way it always
collapsed a structural wrapper — whether or not the transparent child is the
only option on that rung — and `<CategoryPage subcategories="tiles">` /
`useCategoryTree()` callers get the same splice through `browseChildren`,
unchanged at the call site.

## A child is not always a row: pointers and values

Since **stapel-categories 0.22.0** `GET /{id}/children/` — and every
`CategoryTreeNode` — can carry three kinds of entry. `CategoryChild` is the
union, and `isRowChild` / `isLinkedChild` / `isVirtualChild` are the three
questions you can ask of one.

| kind | what it is | what a reader does with it |
| --- | --- | --- |
| a **row** | a real subcategory | unchanged |
| a **pointer** (`linked: true`) | another branch, drawn here | renders and navigates exactly like a row — every key is the TARGET's, `id` and `slug` included, so following it lands on the target's own page |
| a **value** (`virtual: true`) | one option of the parent's `children_expand_by` feature | no `id`, no `slug`: it carries `name`, `value` and a `filter` pair, and only the host knows what URL that pair becomes |

The server inserts a pointer at the `order` its operator gave it, **among**
the real children, so nothing on this side re-sorts a level. `browseChildren`
passes both new kinds through untouched and in place — a pointer is never
read as a one-rung wrapper (the level it names was drawn on purpose), and a
value has no children for a splice to reveal.

A value's address is yours to spell:

```tsx
const entries = categoryChildTileEntries(children, "/c", (filter) =>
  `/c/${parent.slug}?${new URLSearchParams(filter).toString()}`
);
<CategoryTileGrid entries={entries} allTile={false} />
```

`categoryChildTileEntries(children, basePath, hrefForVirtual?)` maps a whole
level in one pass, keeping the server's order; rows and pointers become the
usual `CarouselEntry`, values become a `VirtualTileEntry` whose caption is the
value's own (translation-key) name and whose art is the caption's monogram.
Omit `hrefForVirtual` and a value is **dropped**, with a development-build
warning — the pair will not guess a filter route, for the same reason it will
not guess a CDN base out of an opaque icon reference.

`<CategoryPage hrefForVirtual={…}>` threads the same callback into the page's
`"tiles"` arm.

Two fields travel beside them. `children_axis_label` is the axis's
**translation key** — the caption over a chip row — and `children_axis_tag`
(0.22.0) is the SOURCE CATALOGUE's own identifier for the same question
(`operation_type`), never shown, and the way a client recognises that this
level and an ordinary feature elsewhere in the tree ask the same thing.

## The desktop mega-menu: one call, three levels

`useCategoryTree(depth)` is `GET /tree/?depth=N` — active nodes, ordered,
nested, with `id`, `slug`, `name`, `path`, `catalog_icon`, `children_as` and
`children` per node. One request, cached on the server against the tree's own
revision. The alternatives it replaces are one request per branch (roots plus
a `children` read each) or the whole catalogue table before the first name can
be drawn.

```tsx
<CategoryMegaMenu linkComponent={RouterLink} onClose={close} />
```

Roots on the left with their `catalog_icon`, the chosen root's second-level
headers on the right, five third-level links under each and `Ещё N` pointing
at the header when there are more. Hover, focus and the arrow keys all select
a root; `ArrowRight` steps into the pane and `ArrowLeft` comes back; Escape
and a click outside call `onClose` — the panel never hides itself, because a
closed panel and a trigger that still reads "open" are two answers to one
question.

`minWidth` (default `breakpoints.desktop`, 1200) is a **guard, not a policy**:
the storefront decides when to mount the panel, and below that width it renders
nothing and asks for nothing. A phone's door into the catalogue is the tile
grid, with no drawer.

The default is the tokens' own rung rather than a number chosen here. It was a
hard-coded `1024` — on no rung of the ladder, and equal to one deployment's
private edge — so every host that named nothing inherited one storefront's
composition. A deployment whose catalogue button opens earlier passes its own
width, and passes the same one it hands every other pair (`<SearchPage
railFrom>`, `<PublicShell chromeFrom>`).

The panel is an **overlay in its own right**. It is its own scroll container —
`maxHeight` (default `MEGA_MENU_MAX_HEIGHT`, `calc(100dvh - 32px)`) with
`overflow-y: auto` and `overscroll-behavior: contain`, so a wheel over it never
moves the page, whether or not it is tall enough to scroll. A host standing it
under a measured header passes the room actually left
(`maxHeight={\`calc(100dvh - ${top}px - 16px)\`}`) and puts NO scroll box of
its own around it: two nested scroll containers give the wheel to whichever
has the taller content, which is the outer one exactly when the panel fits.
While mounted on a wide viewport it holds the document still (`lockScroll`,
default `true` — a mounted panel is an open panel; a host drawing it inline as
a page region passes `false`). The rail is `minmax(railWidth, 1fr)` beside
`MEGA_MENU_PANE_FRACTION` fr — `MEGA_MENU_RAIL_WIDTH` (360px) at the floor,
two sevenths of the panel above it. A root row's rest, hover, focus and
disclosed fills are one hoisted sheet (`megaMenuCss()`, `MEGA_MENU_ROOT_CLASS`,
`MEGA_MENU_ROOT_ACTIVE_CLASS`) painting the neutral `surface-sunken` role, so
a host restyling the rail overrides a class rather than fighting an inline
style.

`node.path` is `"141/151/166"` — the exact form the search query's `category`
parameter takes, so a host that routes categories through its feed passes its
own `href` builder and hands the path straight over.

## The tile's surface: `tileSurface`

A tile has no backing, or a backing with an inset around what it draws.

| value | at rest | on hover and keyboard focus |
|---|---|---|
| `"flat"` (default) | no fill, no border | the neutral `surface-sunken` fill |
| `"card"` | the `brand-subtle` fill; an antd `Card` on the strip | unchanged |

`<CategoryTileGrid tileSurface>`, `<CategoryCarouselStrip tileSurface>` and
`<CategoryPage subcategoryTileSurface>` take the same two words.

| filled tile | padding | picture radius |
|---|---|---|
| regular | 12px (`spacing[3]`) | 4px (`radii.sm`) |
| `size="compact"` | 8px (`spacing[2]`) | 4px |
| `density="compact"` | 8px | 4px |
| strip card | 12px | 4px |

In a `"card"` tile of the **grid**, an `img` or `svg` from `renderIcon`, wrapped
or not, is scaled into the tile's picture box when it is larger than the box.
Your own class on it still decides `object-fit` and `border-radius`. Text (an
emoji, a letter) is not scaled. A `"flat"` tile has no edge and draws the
picture at the size it asks for, and so does the strip.

`test:browser` measures the insets in Chrome and holds flat tiles to
`test/browser/flat-baseline.json`; `test/browser/record-flat.mjs` rewrites it
when a flat tile is meant to move.

## Tiles draw `catalog_icon` when it is already an address

A tile's art has three arms, in this order, and **every one of them may
decline**: the host's `renderIcon` (a storefront with its own root glyphs keeps
them), then an address — `resolveIconSrc` if the host supplies one, else
`catalog_icon` when the row already carries a URL — and then the category's
initial as a monogram. The library still never BUILDS a URL out of an opaque
reference like `catalog/electronics`, which is what `categoryIconSrc` decides
and what keeps a broken image off every deployment that resolves its CDN
differently.

Declining is the part to know. `renderIcon` returning `null` means *not this
row*, not *no art anywhere*: a host with glyphs for its five roots hands back
`null` for the rest and the remaining arms answer them.

```tsx
<CategoryTileGrid
  // an opaque CDN ref (`product/<sha256>`) → a URL, without projecting rows
  resolveIconSrc={(category) => cdn.get(category.catalog_icon)}
/>
```

`resolveIconSrc` takes the CATEGORY, so a host keyed by row answers from its
own store instead of copying the catalogue into a new `entries` array per
render, and it keeps the library's `<img>` — lazy, 3:2, `contain`, alt text
from the tile's own label. What it returns still goes through
`categoryIconSrc`, so a resolver that hands back a reference or a `data:` URI
draws the monogram rather than a broken image. `undefined` declines.

## Tiles that wrap instead of scrolling

`layout="wrap"` is the same tiles with no scroll port: as many per line as the
container allows, wrapping onto as many lines as it takes, so nothing is off
screen. `minTileWidth` (default 240) is the narrowest a tile may be before the
grid drops a column — `repeat(auto-fill, minmax(min(240px, 100%), 1fr))`, and
the `min(…, 100%)` is what stops a container narrower than one tile from
scrolling sideways.

```tsx
<CategoryTileGrid layout="wrap" minTileWidth={160} />
```

The default is unchanged: `layout="scroll"`, the reference two-row sideways
row with the peeking third column. A wrapped grid is a different geometry
rather than a wider one, which is why it is a layout and not a breakpoint.

`<CategoryPage subcategoryLayout>` reaches the same switch from the `"tiles"`
arm, with `subcategoryMinTileWidth` alongside it: a category with a handful of
children (five, say, in a wide desktop column) reads as an empty corner under
the scroller and needs `"wrap"` to fill the row the way the reference design
does. Both default unchanged, so no existing host changes shape.

```tsx
<CategoryPage
  categoryId={id}
  subcategories="tiles"
  subcategoryLayout="wrap"
  subcategoryMinTileWidth={280}
/>
```

## The reference's second-level tile: `size`, and the «All categories» overflow

The root landing's tile (label top-left, art bottom-right) is not the same
tile the reference design draws one level down — the owner's ruling
(2026-09-04): a category page shows a denser, HORIZONTAL row (name on the
left, a small picture on the right, about half the root tile's height for the
same width), capped at a handful of rows with an «All categories» tile/button
opening every remaining child in a dialog.

```tsx
<CategoryTileGrid size="compact" maxVisible={10} overflow="modal" />
```

`size` (default `"regular"`) is a THIRD tile anatomy, orthogonal to `density`
(which packs the phone SCROLLER's columns) and to `layout` (scroll vs wrap):
`"compact"` is the reference's second-level tile, and it also tightens the
`layout="wrap"` grid's default `minTileWidth` to 220px (down from 240) and its
gap, unless a host passes its own `minTileWidth`.

`maxVisible` caps the grid at that many rows — the "All" tile is not counted
against it — and is meaningful only under `overflow="modal"` (default
`"none"`, which ignores `maxVisible` entirely and draws every row, so setting
one alone changes nothing). Past the cap, one more tile — «All categories» —
opens a `SkinDialog` (a bottom sheet on a phone, a centred modal on
tablet/desktop, the same primitive `<CategoryPickerField>` uses) listing
EVERY child, not only the hidden ones: compact rows, each a real link, with a
search box once there are more than 20.

`<CategoryPage>`'s `"tiles"` arm takes the same three knobs as
`subcategoryTileSize`, `subcategoryMaxVisible` and `subcategoryOverflow`:

```tsx
<CategoryPage
  categoryId={id}
  subcategories="tiles"
  subcategoryTileSize="compact"
  subcategoryMaxVisible={10}
  subcategoryOverflow="modal"
/>
```

A root landing (the home page) keeps `size="regular"` and `overflow="none"` —
both default unchanged, so no existing host changes shape. A storefront wires
`size="compact" maxVisible={10} overflow="modal"` on every tile page below it.

## How many lines a tile label may take: `labelLines`

A tile's label is clamped, and each anatomy has its own measured count: three
lines on the regular tile, two on both compact ones — a ~80px square and a
half-height horizontal row have no third line to spend without pushing the art
out of the tile. Those numbers were measured against the catalogue they were
drawn for, and the clamp is the one part of the label that depends on the
catalogue's WORDS rather than on the tile: a deployment whose longest root name
is longer needs the extra line, and nothing else about the label changes with
it.

```tsx
<CategoryTileGrid density="compact" labelLines={3} />
```

Default: the anatomy's own count, so no existing host changes shape.
`labelLines` moves the clamp and only the clamp — the type size, the alignment
and the `hyphens: manual` / `overflow-wrap: anywhere` pair that keep a long
caption readable stay the skin's.

`<CategoryPage>`'s `"tiles"` arm reaches the same number as
`subcategoryLabelLines`, alongside `subcategoryTileSize`:

```tsx
<CategoryPage
  categoryId={id}
  subcategories="tiles"
  subcategoryTileSize="compact"
  subcategoryLabelLines={3}
/>
```

Reaching this from outside is worse than it looks, which is why the prop
exists. The clamp is an INLINE style, so a host stylesheet needs `!important`
to touch it at all; the rule then aims at a `<span>` by position, and the
compact density draws its ART first, so a rule written against
`span:first-child` on the regular tile becomes a silent no-op the day a host
passes `density="compact"` — a stylesheet that reads as coverage and clamps
nothing. A prop is a number the host can read back, and it lands on the label
in every anatomy, including the "All" tile and the `overflow="modal"` tile.

## The caption has a name: `CATEGORY_TILE_LABEL_TESTID`

Every ordinary tile's caption carries `data-testid="categories-tile-label"`,
and the constant is exported so a host does not retype the string:

```tsx
import { CATEGORY_TILE_LABEL_TESTID } from "@stapel/categories-react/default";

const clamp = (el: HTMLElement) =>
  getComputedStyle(el).getPropertyValue("-webkit-line-clamp");
document.querySelectorAll(`[data-testid="${CATEGORY_TILE_LABEL_TESTID}"]`);
```

It is on the same `<span>` the clamp is on, in all three anatomies. That is
the whole point: the caption is FIRST inside the tile link on the regular and
`size="compact"` tiles and SECOND on `density="compact"`, whose art leads, so
anything reaching for it by position aims at the label on one surface and at
the art on the next — and reports a number either way. A deployment's
`span:first-child` `!important` clamp had been a silent no-op on the phone
landing for exactly that reason, and a stand probe that read
`-webkit-line-clamp` off the tile LINK found `none` on a page where the clamp
was working perfectly, then counted the art box and the monogram among the
caption's "lines".

The two special tiles keep the names they already had on that same span —
`categories-tile-grid-all` on the "All" tile, `categories-tile-grid-more` on
the `overflow="modal"` one — because a test reading the clamp off those
already points at the right element.

## A parameter change must not swap the page for a skeleton: `keepPrevious`

`<CategoryPage>` holds the page that is on the glass while the NEXT
category's two reads are in flight, and only then swaps. Default `true`.

```tsx
<CategoryPage categoryId={id} renderListings={(c) => <SearchPage … />} />
// …and to go back to the old behaviour:
<CategoryPage categoryId={id} keepPrevious={false} renderListings={…} />
```

The defect it closes (D454) is a mount, not a flicker. A partition press
navigates to a SIBLING — same page, same rail, same segmented control,
different rows — and it changed `categoryId`, sent `GET {id}/` and
`GET {id}/children/` pending, and the page's `LoadBoundary` swapped its
subtree for a four-row skeleton. A different element at the same position is
an unmount: everything a host had rendered into `renderListings` — the filter
rail, the facet panel, the control the person had just pressed, its focus and
its scroll position — was rebuilt, twice, out and back. A storefront worked
around it by mounting these very hooks in its own container and withholding
the id from this page until both had landed, which is 47 lines to tell the
page something the page already knew.

What is held is the WHOLE frame — the row, the level under it and its depth
travel together inside the load state — so the heading, the sub-category
chrome and the listings slot can never disagree about which category is on
screen. While the next frame is in flight the ready arm carries
`data-stapel-load-refreshing="true"` (`<LoadBoundary>`, `@stapel/tokens-antd`),
so a host can dim or announce the wait without owning the state.

A REFUSAL is never held: the error arm and its retry replace the page, because
a dead category wearing the last live one is a dead link that looks alive. And
a category this page has never shown still loads with the skeleton — there is
genuinely nothing behind it.

**The trail is held with it.** `<CategoryBreadcrumbsBar>` sits ABOVE that
boundary, so it was the one row a sibling press could still blank: handed the
raw `categoryId` it started the new category's reads while everything under it
stood, and drew a lone `ant-skeleton-input-sm` where root → current had been.
The page now hands it the row the FRAME holds, and passes `keepPrevious` down,
so the trail refreshes IN PLACE — marked `data-stapel-load-refreshing="true"`
while the newer rows land, never replaced by a skeleton.

A bar mounted ALONE — in a header, away from any page — is unchanged:
`<CategoryBreadcrumbsBar keepPrevious>` (and the headless
`<CategoryBreadcrumbs keepPrevious>`) default to `false`, and a surface that
wants the same behaviour asks for it.

```tsx
<CategoryBreadcrumbsBar categoryId={id} keepPrevious />
```

## The first row does not wait for a scrollbar: `eagerCount`

Every tile image used to be `loading="lazy"`, including a whole first row that
is above the fold on the day it renders — the browser is never told any of
them are urgent, so the row's real height (and everything a page stacks below
it) can settle a frame late. `eagerCount` (default 8) marks that many of the
LEADING tiles `loading="eager"` with `fetchPriority="high"`; the "All" tile
never counts against it, because it never carries a picture. Every tile past
the count stays `loading="lazy"`, which still matters for a `layout="wrap"`
landing or a mega-menu drawing dozens of these below the fold.

```tsx
<CategoryTileGrid eagerCount={5} />
```

The art corner itself reserves its shape independently of `eagerCount`: the
box around a tile's picture (or its monogram, when there is no picture) is a
fixed percentage of the tile at a fixed aspect ratio, so a tile's own height —
already fixed by its 4:3 aspect ratio against a definite grid column — never
grows or shrinks as an image decodes. A `layout="wrap"` row's height is the
grid's own arithmetic from the start, with nothing in it waiting on an asset.

## The cascade's commit rule: `any`, `leaf`, `stage`

`useCategoryCascade` / `<CategoryCascadeField>` is the ladder of child selects
the tile cap hands over to — one small `GET {id}/children/` per rung, never the
catalogue. `commit` says what it reports to its host:

| `commit` | reports | for |
|---|---|---|
| `"any"` (default) | every choice, leaf or not | the FILTER — "everything under Cars" is a prefix match the index already answers |
| `"leaf"` | only a category nothing lives under | the composer, as the TREE alone states it |
| `"stage"` | the category `childControl` would put no LIST filter under — `childControl(node) !== "list"`, i.e. a leaf (`"none"`) **or** a `chips` parent (`"segmented"`) | the composer, as the BROWSE CONTRACT states it |

The difference between the last two is a partition. Under `"leaf"` a `chips`
parent (`Cars`, with `New` and `Used` under it) is refused and the cascade goes
on offering a rung of `New` / `Used` — which presents a FILTER as a level of
the tree, and the browsing half and the posting half of the site then disagree
about what a category is. Under `"stage"` the cascade commits `Cars` and stops:
it offers no rung below a `chips` parent and fires no request for one. The
partition child is then a required select the host draws beside the cascade,
out of the same rows, where it reads as the choice it is.

The intermediate steps still show as answered in every mode — they are the
cursor, not a value. `blockedReason` says why no value came back:
`"nothing_selected"`, `"not_a_leaf"` (the `"leaf"` refusal) or
`"has_subcategories"` (the `"stage"` one). Keyboard and aria are the same
control in all three.

The partition child itself is the host's own select, drawn beside the cascade
out of the stopped category's own children — the cascade never fetches or
chooses it. Pass the host's current pick as `partitionChild` and the bag
echoes it straight back, so one bag (not two pieces of state kept in step by
hand) tells the rest of the screen whether a chip is picked:

```tsx
const { partitionChild, ...cascade } = useCategoryCascade({ commit: "stage", partitionChild: chip });
const shown = visibleFeatures(features, { chipPicked: partitionChild !== null });
```

## The mega-menu's `onSelect`

`<CategoryMegaMenu onSelect={(node, kind) => …}>` fires on click (and on
Enter — a link and the rail's own buttons both dispatch a native `click` for
that) of any item in the panel: `kind` is `"root"` for a rail entry, `"child"`
for a column's own header link (the tail `N more` link included — it leads to
the same node), and `"grandchild"` for one of its third-level links. It is
additive: the row still navigates through `href` / `linkComponent` exactly as
before, and closing the panel is still the host's job (`onClose`). Before this
the only way to learn which row was pressed was reading `data-category-id`
back off the DOM through a delegated listener.

## The category page's title: `heading`

`<CategoryPage>` renders the category's own translated name as its heading.
`heading` replaces that CONTENT — a node, or a function of
`{ category, count }` — and never the heading element, so a storefront that
needs «Купить автомобиль в Сочи · 54 364» gets it without drawing a second
title above the page's and leaving two headings in one outline.

```tsx
<CategoryPage
  slug={slug}
  // `resultCount` is the host's own state — the listings pair counted it
  heading={({ category }) => <>{t(`buy.${category.slug}`)} · {resultCount}</>}
/>
```

`count` is the number of SUB-CATEGORIES the page has in hand — the only count
this pair owns. A results count belongs to the listings pair and is already in
the host's state, which is why the slot takes a node rather than a template.

The page's content column defaults to `CATEGORY_MEASURE` (`64rem`) wide; pass
`measure` (anything CSS `max-width` takes — `"72rem"`, `960`, `"100%"`) for a
host that wants a different one, instead of overriding it from outside with
`!important` against a value it could not read back.

`measure="none"` is the answer for a page mounted inside a shell whose own
content column already holds the measure every page of the site shares. A
second, lower cap there is not a narrower page — it is a second answer to a
question already answered, and the lower one wins, so the host's column
silently stops applying to this one page. Removing the cap is what says the
measure is not this page's, the same sentence `gutter={false}` makes about the
indent:

```tsx
<CategoryPage slug={slug} measure="none" gutter={false} />
```

## The trail on a narrow window, and the catalogue's type

Below 768px `<CategoryBreadcrumbsBar>` is one line that scrolls sideways and
opens at the current category; the crumbs before it are a swipe away, under a
faded edge. The bar is one text line tall. Each crumb link is a 44px tap target
that overhangs the bar: below it by no more than the gap, the rest above, where
it takes taps over the bottom of whatever is there (12px with the defaults and a
24px line). A vertical swipe that starts on the trail scrolls the page.

| Property | Default | What |
|---|---|---|
| `--stapel-categories-crumbs-tap` | `44px` | a crumb link's height |
| `--stapel-categories-crumbs-row` | `1lh` | the bar's height in the layout |
| `--stapel-categories-crumbs-gap` | `8px` | space under it (a block rhythm's gap applies instead) |
| `--stapel-categories-crumbs-fade` | `24px` | the faded edge over hidden crumbs; `0px` turns it off |
| `--stapel-categories-title-size`, `-title-line` | `28px`, `1.3` | the catalogue page's title |
| `--stapel-categories-group-size`, `-group-line` | `22px`, `1.35` | group headings on the catalogue page |
| `--stapel-categories-item-size` | `16px` | items on the catalogue page |

The size defaults are read through the `--stapel-font-size-*` scale.

## Category chrome inside a SPA: `linkComponent`

Breadcrumbs, the tree and the carousel are nothing but links, and by default
they are anchors — which in a router app means a full page load per click: the
whole application thrown away and rebuilt to move between two categories whose
rows are already in memory, which is the entire point of the delta-synced
catalogue above.

This pair still carries no router (there are several, and a library that picks
one picks it for every host). It takes core's `LinkComponent` instead — a
component over a plain `href` — and every skin here spells the prop the same:

```tsx
const RouterLink: LinkComponent = ({ href, children, ...rest }) => (
  <Link to={href} {...rest}>{children}</Link>
);

<CatalogPage linkComponent={RouterLink} />
<CategoryPage slug={slug} linkComponent={RouterLink} renderListings={…} />
<CategoryTreePane linkComponent={RouterLink} />
<CategoryBreadcrumbsBar slug={slug} linkComponent={RouterLink} />
<CategoryCarouselStrip linkComponent={RouterLink} />
```

`<CatalogPage>` and `<CategoryPage>` pass it down to everything they compose.
Omit it and anchors render exactly as before: a host with no router keeps
working, and it is the same prop `@stapel/listings-react`'s `<ListingCard>`
takes.

## Registering the locales

```tsx
import { registerCategoriesI18nRu } from "@stapel/categories-react/i18n/ru";
import { registerAttributesI18nRu } from "@stapel/attributes-react/i18n/ru";

registerCategoriesI18nRu(i18n);
registerAttributesI18nRu(i18n);   // ← not optional if you render features
```

**A ru/es host must register `@stapel/attributes-react/i18n/{ru,es}` as well.**
`stapel-categories` embeds `stapel_attributes`, which owns thirteen of the
sixty-four error codes in the registry (`error.400.feature_below_minimum`,
`…feature_mandatory_missing`, `…description_too_long`, …), and those sentences
live in the pair that draws and validates those values. This package
deliberately does **not** carry them: two pairs giving one refusal two
sentences is exactly what that rule exists to prevent. Skip the attributes
bundle and thirteen feature-validation refusals render in English in the middle
of a translated form. `test/i18n.test.ts` asserts over the union of the two
bundles, not over this one, so the arrangement cannot silently rot.

The nine `stapel_categories` codes went the other way in 0.21.5: the module
ships `translations/errors.{ru,es}.json` now, so this pair generates them and
authors none of them.

## Not in this version

The catalogue **admin** — create/update/delete, `bulk_add`, `bulk-commands`,
`undelete`, `convert-type` and the four feature-editor operations — is not on
this pair's surface. Every one of them is `IsStaffUser`, and the storefront
wave leaves them to Django admin. `POST {id}/validate-dto/` is absent for the
same reason: DRF treats it as a write, so it answers 403 to exactly the
visitors who would want it; the compose form uses attributes-react's
client-side mirror plus the server's verdict on publish. `GET
/translation-keys/` is `IsServiceRequest`. `GET /data.json` is a second sync
protocol and one tested protocol beats two half-tested ones.

Nothing is hidden: `manifest.json` lists the whole contract.

## More

- [`MODULE.md`](./MODULE.md) — the module guide: layers, and every contract
  note recorded rather than worked around.
- [`llms.txt`](./llms.txt) — the generated surface slice for a coding harness.
- [`manifest.json`](./manifest.json) — the machine-readable self-description.
