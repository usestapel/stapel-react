# @stapel/listings-react

The frontend pair for **stapel-listings**: the listing page, the submission
flow, and the seller's dashboard.

Two facts about this module shape the whole package, and both are easy to get
subtly wrong:

1. **A listing has two independent state axes.** `status` decides whether
   anyone can see it; `moderation_status` decides nothing about that. Since
   stapel-listings 0.5.0 an edit to a LIVE listing keeps `status: published`
   and moves only the moderation axis — so "published, and we are reviewing
   your changes" is a real state, and a screen that computed either field from
   the other would either hide a listing buyers are reading or never tell its
   owner their edit is being screened.
2. **A publish refusal is per-field, and it arrives in an unusual envelope.**
   `POST /{pk}/publish/` answers an invalid draft with a bare
   `ValidationBatchResult` — no `localizable_error` — while a promotion that
   fails afterwards answers the ordinary one. Two 400s, two meanings.

Business + state in the main entry, zero visual opinion; the antd skin lives
behind `./default`. Built on `@stapel/core` (typed client + `StapelApiError`
envelope, `LoadState`, `ActionAvailability`, the mandate seam, i18n engine,
TanStack Query), `@stapel/attributes-react` (the value editors, the client
mirror and the display formatter) and `@stapel/image` (the variant ladder).

## Install

```
pnpm add @stapel/listings-react @stapel/core @stapel/attributes-react @stapel/image @tanstack/react-query react
# for the default skin:
pnpm add antd @stapel/tokens-antd
```

## A listing page, in six lines

```tsx
import { createListingsRuntime, ListingsProvider } from "@stapel/listings-react";
import { ListingDetailPane } from "@stapel/listings-react/default";

const runtime = createListingsRuntime({
  baseUrl: "/listings/api/v1/",
  resolveImage: (ref) => myCdn.describe(ref), // see "Photos" below
});

export function ListingRoute({ id }: { id: number }) {
  return (
    <ListingsProvider runtime={runtime}>
      <ListingDetailPane id={id} />
    </ListingsProvider>
  );
}
```

### The page's geometry belongs to the page it is mounted in

Three seams, for a container that already has chrome of its own. All three are
default-unchanged, so an existing mount keeps its bytes.

```tsx
<ListingDetailPane
  id={id}
  layout="split"
  measure="none"                          // the frame already holds the site's measure
  buyTop="var(--stapel-header-height)"    // pin the buy column UNDER the sticky header
/>
```

- **`measure`** — the pane's own `max-width` (a length, or `"none"`). A page
  mounted inside a frame that already decided the measure was answering the
  question twice, and the lower answer won: measured at 1440, the content ended
  216px short of the frame's edge.
- **`buyTop`** — where the sticky buy column's top edge sits in `layout="split"`.
  It was an inline `top: 16px` — beatable by nothing short of `!important` — so
  under a 64px sticky header the top of the price lived behind the header at
  every scroll depth. Same seam and spelling as `<SearchPage railTop>`.

## The card is a slot, not an import

A marketplace's result grid goes through `@stapel/search-react`, because
`promoted` (DSA Art. 26) rides every search item under every sort and a card
list that carried the marking on some pages and not others would be worse than
one that never claimed it. The two pairs never import each other — the
container is the seam:

```tsx
<SearchPage renderCard={(item) => <ListingCard listing={item.card} href={`/l/${item.id}`} />} />
```

`<ListingCard>` renders its badges from `features_badges`, a stored projection
that carries each type's display config beside its value. A grid of forty
cards therefore costs one query and **no category read**.

### What the grid card looks like, and how to restyle it

In a grid the card is a tile: the photograph with rounded corners, and the text
on the page under it with no outline around the two. The price leads, then the
title, then the specs and the place. The photograph is square on a card under
240px wide (two across on a phone) and 4:3 on a wider one. From 560px the card
is a list row with a surface of its own, and nothing below applies to it.

Set any of these on `:root` or on any element around the cards:

| Custom property | Default |
|---|---|
| `--stapel-listing-card-price-size` | `20px` |
| `--stapel-listing-card-title-size` | `15px` |
| `--stapel-listing-card-meta-size` | `13px` |
| `--stapel-listing-card-photo-radius` | `var(--stapel-radius-xl)` |
| `--stapel-listing-card-photo-ratio` | `4 / 3`, and `1` under 240px |
| `--stapel-listing-card-photo-zoom` | `1.04` under a hovering pointer; `1` turns it off |

`--stapel-listing-card-photo-ratio` has to be a valid `aspect-ratio`: CSS has no
fallback for a value that is set and invalid, and the photo is left with no
height.

The card, the similar-listings rail and the listing page's gallery are stacking
contexts, so their hearts, counters and arrows never rise above the host's own
bars.

While a page loads, `<ListingBoardPane>` and `<FavoritesPane>` draw the same grid
filled with `<ListingCardSkeleton>`s, which are the card's own boxes with nothing
in them. A container that lays out its own grid can put them there itself.

### How a card opens: one of three, never two

```tsx
<ListingCard listing={row} href={`/l/${row.id}`} />                       // an anchor
<ListingCard listing={row} href={`/l/${row.id}`} linkComponent={Link} />  // the host's <Link>
<ListingCard listing={row} onOpen={(id) => navigate(`/l/${id}`)} />       // a button
<ListingCard listing={row} />                                            // no open control
```

`href` and `onOpen` are arms of a union, not two optional props, because a card
that had both navigated **twice** for one click — the handler ran and the
browser then followed the anchor. Passing both is now a type error.

`linkComponent` is `@stapel/core`'s `LinkComponent`: a component taking a plain
`href`, so the pair stays router-agnostic and a container keeps a real anchor
(middle-click, "open in new tab", a crawler) while the click stays inside the
SPA:

```tsx
const RouterLink: LinkComponent = ({ href, children, ...rest }) => (
  <Link to={href} {...rest}>{children}</Link>
);
```

`<FavoritesPane>` takes the same union (`hrefFor` / `onOpen` / `linkComponent`),
so a pane cannot re-introduce upstream what the card no longer allows.
`hrefFor` receives the row itself as a second argument — `(id, row) =>
\`/l/${id}-${slugify(row.title)}\`` — for a host whose routes carry a slug and
would otherwise have no way to build one from an id alone; `(id) => ...`
still works unchanged for a host that does not need it.

### The heart a visitor can see, read, and act on

```tsx
<ListingCard listing={row} href={`/l/${row.id}`} signIn={{ href: `/login?next=${here}` }} />
```

The favourite control is never hidden from a visitor — it is switched off, the
reason is printed as TEXT beside it (a tooltip on a disabled button is a reason
nobody can read), and `signIn` is the door. `SignInCta` is core's, `{href}`
**or** `{onSignIn}`, the same prop `@stapel/chat-react` and
`@stapel/reviews-react` take. Omit it and the reason renders alone.

The heart itself sits **on the photograph**, in its trailing top corner, on
every card surface — the corner a thumb is already near, and the one corner of
the strip that is free (the dots own the bottom centre, the "3 of 16" counter
the bottom trailing). It is outside every anchor, because a link may not
contain a control, and it stops a press from reaching the card behind it. Only
the blocked visitor's REASON stayed in a row under the card, where there is a
line for it to live on.

## Save it, or send it to somebody

The two verbs a reader has. Before 0.26 this pair had one of them, and the
storefront had **no share control at all** — the only way to send somebody a
listing was the address bar.

```tsx
<ListingDetailPane
  id={id}
  shareUrl={`/l/${id}`}                      // the canonical route, not location.href
  onShared={(channel) => track("share", { channel })}
  actionsPlacement="header"                  // default; "gallery" pins them over the photos
/>
```

`<ListingActions>` is the cluster: the heart and `<ShareAction>` side by side,
icon-only, each with a 44px hit target, at the trailing edge of the title row
(or pinned over the gallery with `actionsPlacement="gallery"`). A card's heart
uses the smaller 36px tier with a cursor and the same 44px with a thumb — both
stated once, as a class contract, in `actionRow.ts`.

**Sharing has two arms and the POINTER picks.** On a device driven with a thumb
a press opens the PLATFORM sheet with `{title, text, url}`: the person's own
apps, in their own order. Everywhere else it opens a menu: copy the link,
Telegram, WhatsApp, VK. Every outbound link is `target="_blank"` with
`rel="noopener noreferrer"`, and every field is `encodeURIComponent`-encoded,
because a seller's title contains `&` and `#` in the wild and a raw one
truncates the link the recipient receives.

The reading is `(pointer: coarse)` and not `navigator.share` alone: desktop
Chrome on macOS has the API, so a capability-only decision sent every desktop
share to the OS sheet and left the menu — built for exactly that platform —
unreachable. A host overrules it in either direction:

```tsx
import { ListingDetailPane, ShareAction } from "@stapel/listings-react/default";

// This pair's menu on every device.
export function MenuEverywhere({ id }: { id: number }) {
  return <ListingDetailPane id={id} sharePrefer="menu" />;
}

// The sheet wherever the API exists.
export function SheetWhereItExists() {
  return <ShareAction prefer="native" />;
}
```

`"auto"` is the default; a missing `navigator.share` is the menu in all three.

**The URL is yours.** `shareUrl` is used verbatim (a path is resolved against
the document base); `window.location.href` is consulted only when a host
supplies nothing, because the address a visitor is standing on carries the SERP
query they arrived from and whatever tracking parameters came with them.

**The same cluster can be in two places, and is one thing.** A phone reads the
listing page over four screens, so past the first one a classified draws a
condensed bar: back, the title, the two verbs. `actionsPlacement` takes a LIST
for that, and `renderActionsBar` is handed the cluster's MOUNT POINT — not a
copy of the cluster:

```tsx
const [inFold, setInFold] = useState(true);

<ListingDetailPane
  id={id}
  actionsPlacement={["header", "bar"]}   // home, plus the place it may travel to
  onTitleVisible={setInFold}             // an IntersectionObserver on the pane's own <h1>
  renderActionsBar={(cluster) =>
    inFold ? null : <div className="topbar">{back}{title}{cluster}</div>
  }
/>
```

`<ListingActions>` is rendered ONCE, through a portal, and the portal's
container is moved between the two mount points as a DOM node. So the cluster
mounts once, holds one `useFavoriteToggle`, and is literally the same element
in both placements — a favourite in flight survives the move, and a probe
counting `listings-detail-reader-actions` still finds exactly one. Return
`null` from `renderActionsBar` and the cluster goes home; ask for `"bar"`
without the render prop and nothing changes at all. `onTitleVisible` fires on
each crossing and never on a scroll frame, and is not called at all in an
environment with no `IntersectionObserver` — "this page cannot tell" is an
answer and `true` would not be.

**The photographs take the shape the host names.** `galleryLayout="grid"`
(default) is the element-width grid this pane has always drawn;
`galleryLayout="strip"` is a snap-scrolling horizontal strip, one photograph
visible with the next peeking. On a 390px phone the grid resolves to one
column, and a listing with three pictures pushes its own title and price nearly
three screens down. The host names it, like `layout` and for the same reason —
the side that knows the viewport it granted decides. And the pane no longer
writes `display` inline: it is on `LISTINGS_GALLERY_CLASS` with a
`data-gallery-layout` attribute (`detailGalleryCss()` is exported), so a host
that wants a third shape at its own breakpoints writes a selector rather than
an `!important` over a pair's geometry.

**In one column the title and the price are on the first screen.** The `"hero"`
photo is capped at 45% of the screen's height and never under 15rem, and is
cropped to that box; the lightbox behind it shows it whole. The box is reserved
before the photo loads. In `layout="split"` the title and the price are beside
the photo and it keeps its 4:3 box. The price is the largest text under the
photo in both layouts, whatever `headingLevel` says. Set any of these on `:root`
or on any element around the pane:

| Custom property | Default |
|---|---|
| `--stapel-listing-detail-hero-max` | `max(15rem, 45svh)`; `none` gives the one-column photo its whole 4:3 box |
| `--stapel-listing-detail-price-size` | `clamp(28px, 22px + 1.5vw, 34px)` |
| `--stapel-listing-detail-title-size` | `24px` |

**Confirmations are said twice.** "Link copied" stands inside the open menu AND
goes out as a two-second toast; the heart's fill is the state and
"Added to favourites" is the acknowledgement. The toast seam is antd's own —
`App.useApp().message` where the host mounted `<App>`, antd's static `message`
otherwise — so there is no new dependency and no host wiring.

**A host switches either action off**, and the old node slot is untouched:

```tsx
import type { ReactNode } from "react";
import { ListingDetailPane } from "@stapel/listings-react/default";

// No share button.
export function WithoutShare({ id }: { id: number }) {
  return <ListingDetailPane id={id} actions={{ share: false }} />;
}

// Extra chrome, as before: a node of the host's own, a report button say.
export function WithReport({ id, report }: { id: number; report: ReactNode }) {
  return <ListingDetailPane id={id} actions={report} />;
}
```

Headless hosts get the same answers without antd: `useShare({ url, title, text })`
returns the resolved absolute url, whether the platform sheet exists, the three
encoded hrefs, and the clipboard write with its `copied`/`copyFailed` states —
plus `shareLinks()` as a pure function of `{url, title}`.

## Submitting a listing

Four contracts meet on the composer, and three of them arrive as seams rather
than dependencies:

| what | how it arrives | why |
|---|---|---|
| the category's schema | `features: FeatureDef[]` | `@stapel/categories-react` is an L2 pair; L2 pairs do not import each other |
| the photos | `images` — two members of `@stapel/cdn-react`'s upload bag | same rule; `bag.refs` IS `images_draft` and `bag.settled` is the submit gate |
| the value editors | `@stapel/attributes-react` | L0, so a direct dependency |

```tsx
const [categoryId, setCategoryId] = useState<number | null>(null);
// @stapel/cdn-react — `target` and `max` are both required.
const gallery = useUploadQueue({ target: { kind: "image", assetType: "product" }, max: 10 });
// @stapel/categories-react answers `{ features, effectiveFrom }`; @stapel/core's
// mapLoad + loadStateFromQuery keep loading / failed / loaded apart.
const features = mapLoad(
  loadStateFromQuery(useCategoryFeatures(categoryId)),
  (result) => result.features,
);

<ListingComposerPage
  features={loadedRowsOrEmpty(features)}
  featuresLoading={features.status === "loading"}
  {...(features.status === "failed" ? { featuresError: features.error } : {})}
  images={gallery}
  category={categoryId === null ? "" : String(categoryId)}
  onCategoryChange={(id) => setCategoryId(id === "" ? null : Number(id))}
  renderCategoryPicker={({ value, setCategory }) => (
    <CategoryPickerField
      value={value === "" ? null : Number(value)}
      onChange={(id) => setCategory(id === null ? "" : String(id))}
    />
  )}
  gallerySlot={<MediaGalleryField bag={gallery} />}
/>
```

The category is a **render prop**, not a node, because the composer's category
moves only through `setCategory` — a node rendered into a slot cannot reach it,
and a picker that cannot report what was chosen means `features` (the whole
point of the slot) is never read. `category` / `onCategoryChange` are there
because the container holds the id anyway: `useCategoryFeatures(id)` is keyed
by it.

The gallery is a node, but the BAG is the same object the composer got — that
is what makes `bag.refs` the value of `images_draft` and `bag.settled` the
publish gate. Two queues means the gate talks about photos it cannot see.

The schema arrives as three props, not one, so an empty list is never mistaken
for "this category asks nothing": `featuresLoading` and `featuresError` each
block the publish with their own sentence, and only a settled, empty schema
prints "no extra details for this category".

The flow is `create draft → save into it → publish`. The composer always saves
before it publishes, because `publish` promotes the STORED draft: publishing
without saving would promote whatever was there before the last keystroke.

**The row comes before the category.** The first save creates the draft whether
or not a category has been chosen — `category_id` is nullable on the draft half
(stapel-listings 0.21.4) and the create body is simply `{}` — so anything
addressed BY the draft id (a background analysis, an upload filed against it, a
link back into an unfinished submission) has an id to be addressed by from the
first save on. The category is a field written by whichever save follows the
pick, and it is mandatory only to PUBLISH, which is where the gate and the
server's own `publish_validation_failed` both keep it. `bag.stage ===
"choosing_category"` therefore says nothing about whether the row exists; read
`bag.listingId` for that.

**A body claims what it names, and `save-draft` REPLACES the rest.** That makes
`features_draft` the one field a caller can destroy by accident: the map is
built from the CATEGORY SCHEMA, so a save that leaves before the schema has
arrived would spell `{}` and delete the row's stored answers while the form on
screen still shows them. It does not: `draftPatchFromValues` OMITS the key when
there is no schema, because `{}` is a claim ("this listing has no
characteristics") and a caller with no schema cannot make it. A container
writing its own bodies has the general form of the same rule:

```tsx
// the photo settled; nothing else on the form is being claimed
api.saveDraft(id, draftPatchFromValues(values, features, { fields: ["images_draft"] }));
```

**Reopening a listing reads the draft twin.** `listingId` seeds the form from
`GET /{pk}/draft/` (stapel-listings 0.21.1) — what was actually last typed,
published or not. A twin field that comes back empty shows the published value,
because the wire spells "never written" and "cleared" the same way; a field the
person emptied on purpose is named in `draft_meta.composer_cleared_fields` by
the save that emptied it and stays empty. When the read 404s (the backend
predates the route) the whole form is seeded from the published half. Until the
listing has reached the form, and for as long as either read has failed, save
and publish are blocked, so an early blur cannot write over the row.

**Editing a listing: start the upload queue with its photos.** `useUploadQueue`
reads `initialRefs` once, on mount, so mount the composer and its queue after
`useListing(id)` and `useListingDraft(id)` have settled, and pass the draft's
`images_draft` when it is not empty, otherwise the published `images` (or
nothing, when `composer_cleared_fields` names `images`). A queue that has never
held a reference is taken as not filled: the listing's photos are kept and sent
back, not deleted, but the person cannot see or remove them.

**Answers this page cannot draw are kept.** A row without a type, or of a type
no editor draws, is shown with its name and a sentence, and its stored answer goes
back exactly as it came on every save. `draftValuesFromWire` and
`draftValuesFromDetail` carry the stored payload in `values.storedFeatures`, so a
host with its own skin gets this from `draftPatchFromValues(values, features)`
without an edit, as long as it spreads the values and does not rebuild them. The
rule is the one drawable rows follow: hidden by a rule or a blank parent, the
answer stays in the form and out of the body; on a category change it is kept
when the new category asks the same slug, otherwise it is named in
`droppedOnCategoryChange` and comes back with a category that asks for it. An
answer changed and saved here is kept too: `values.storedFeatures` takes in what
was saved on the next answer or category change, and a save alone leaves
`bag.values` the same object, so a host may save in an effect on it. A change not
saved by the time the category changes, a save in flight included, cannot be sent
by a row without a type, and is named and brought back the same way. A unit
without a number is no answer. Such
a row stops the publish only when it is required and has no answer
(`bag.undrawableBlocking`).

**A photo value is a CDN reference**, `<type>/<id>` (`isListingImageRef`), or
something the listing already holds. Anything else (a URL, a `blob:` preview, an
object) is not sent, and neither is the rest of the gallery, so the row keeps the
photos it has while the other fields are saved. The photos field and the publish
button say so, and the host gets the values through `onInvalidImages` and
`bag.invalidImages`. Whether a refused photo is on screen is up to the host's
gallery, so the page offers "Continue without these photos" itself; a host with
its own skin calls `bag.discardInvalidImages()`. Only the refused values
are left out: a photo that left the bag was removed and does not come back, and
the listing's own photos stay when the bag has never held any. Without a bag the
values go from `values.images`. No photo is judged before the listing is in the
form.

### Every switched-off publish button says which of eight reasons it is

sign in · the listing is still loading · choose a category · we could not load what this category asks for ·
a required detail cannot be filled in here · some photos could not be attached ·
wait for the photos · fix the
highlighted fields. They are ordered the way a person would be told, and the
reason is rendered beside the button.

## Photos need a resolver, and the pair says so

`Listing.images` is a list of opaque CDN references (`<type>/<hash>`), and
**no contract in this fleet resolves a stranger's reference**: there is no
public read-by-reference in stapel-listings, and stapel-cdn's `file/exists/`
is owner-scoped. So the runtime takes a `resolveImage` from the deployment,
which knows where its CDN serves from, and a pane without one says "photos
cannot be shown here" instead of drawing a broken `<img>`. Inventing
`${cdnBase}/${ref}` would be writing a contract nobody agreed to.

## A card's photos answer a hover and a swipe

A card with six photographs used to show one, and the other five needed a
navigation. `<ListingPhotoStrip>` — the one gallery `<ListingCard>` and
`<ListingSerpCard>` both draw — now adds the two gestures a classified is
expected to have:

- **hover scrub.** The media box is divided into as many equal segments as
  there are photographs; the segment the cursor is over is the photograph on
  screen, and the pointer leaving puts the first one back. Gated on
  `(hover: hover) and (pointer: fine)` **and** on a `mouse` pointer type — a
  touch laptop answers the media query and still delivers finger events.
- **swipe.** A finger scrolls the strip natively: the photograph follows it,
  a flick moves on one (`scroll-snap-stop: always`) and a slow drag settles on
  the nearer slide. The strip declares `touch-action: manipulation`, so a
  vertical thumb scrolls the page and two fingers zoom it. A card with nothing
  left to scroll passes the sideways pan to the rail around it. A pointer that
  drags without scrolling (a pen on a platform that does not pan with it)
  turns one photograph past 30% of a slide, or on a flick.

The listing page's `galleryLayout="strip"` behaves the same way, and a mouse
drag turns one photograph on it. The desktop lightbox's stage scrolls nothing
sideways, so it reads the swipe itself and declares `touch-action: pan-y
pinch-zoom`. A host needs no gesture code and no `touch-action` override.

The rules and hooks behind both come from `@stapel/image/gallery/core`; the names
exported here (`swipeStep`, `useCardGallery`, `useGalleryPosition`, …) are the
same functions. The page's strip turns one photograph at the release of a mouse
drag; `<ImageCarousel>` follows the mouse. For photographs outside a listing (a post, a banner) use the
ready components:

```tsx
import { ImageCarousel, ImagePager } from "@stapel/image/gallery";
```

## A host overlay over the skin needs a positive `z-index`

The default skin never raises a layer above page level: every part that
layers its own children is isolated in a stacking context of its own, so
`z-index: 1` on a host's sticky or fixed overlay is enough. `z-index: auto` is
not: the skin's positioned blocks come later in the document and paint over
it. The exceptions are page-level surfaces: the listing page's condensed
header bar (`position: fixed; z-index: 20`, class
`stapel-listings-condensed-bar`), and dialogs, popovers and toasts, which sit
at the theme's popup levels.

Neither gesture replaces the strip: both work by scrolling the same
`<SkinCarousel>`, so it stays a focusable scroll container the arrow keys
move, the slides stay in the document for a screen reader, the dots keep
reporting the position — and the card stays ONE link with one accessible
name, the heart outside it.

## Characteristics read as sentences, with units

The listing page's spec list is `<ListingSpecList>` (`<ListingSpecColumns>`
for the two-column arm of `layout="split"`), and a row is a paragraph: a
muted inline label, then the value in the same text flow. It was a two-column
table, where a long answer wrapped inside a narrow value cell and stacked
under itself. The split layout still puts two columns side by side — but they
are columns of whole ROWS, cut by row count so the category's declaration
order reads top-to-bottom, left column first.

Values are typeset rather than stringified: the unit is appended and the
digits are grouped by the reader's locale, so a mileage reads `20 000 km` and
not `20000`, and an engine volume reads `2,0 l` in Russian. **There is no
`unit` key on a feature definition anywhere in this fleet** — the unit of an
`int`/`float` IS its `postfix` — so `formatSpecValue` reads that, from the
stored row first and from `categoryFeatures` second. The second rung is what
repairs a listing published before its category declared a unit; where
nothing declares one, the bare number stands. No unit is invented.

Grouping follows the unit, because a number without one is usually not a
quantity: a year printed as `2 024` is the wrong reading, and so is a floor or
a count of doors. A value is grouped when its feature carries a unit
(`prefix`/`postfix`/`postfix1000`) or when it is at least 10 000 — a threshold
no year or room count reaches, which is why no "does this slug look like a
year" heuristic is needed. A unitless float still gets the reader's decimal
mark; only the separator is switched off.

## Card badges say what they mean

`features_badges` used to print its values and nothing else: a live card read
`Brick · 3 · 9`. stapel-listings 0.21.3 adds `label`, `unit`, `name` and
`presentation` to each element, and `presentation` is the server's decision —
`value`, `value_unit`, `name_value` or `name` (the last for a true boolean,
whose name IS the badge; a false one prints nothing). All three card surfaces
render it through one function, `cardBadgeText`.

An element that declares no `presentation` comes from a server older than
0.21.3, and the whole projection then renders exactly as it did before —
through `@stapel/attributes-react`'s `<FeatureBadges>`, off the stored DAO's
own config. Nothing about the contract is required for a card to draw.

## The seller's dashboard

**Your own listings, in every status.** `GET my/listings/` (stapel-listings
0.7.0) is the owner-scoped read `GET /listings/` cannot be: `list` answers
`published()` and takes no owner parameter, so before 0.7.0 a seller's own
drafts were unreachable by any call the contract offered and this pane named
the absence instead of drawing an empty grid. Three counted tabs, each
narrowed with `?status=` to the SERVER's own groupings, so a tab's rows and
its `my/counters` badge always describe the same set. `MyListingsSource` is
still a seam for a deployment that keeps its rows elsewhere, and it is typed
for those three.

**The takedown gets a fourth tab, and a count (D407).** `blocked` is counted
by `my/counters` in no tab at all, so a cabinet holding a listing a moderator
had pulled read "Active 0 · Drafts 0 · Archived 0" over it — the row was on
the page, in no tab, in no number. It is now the `removed` tab: fetched off
the same route (`?status=blocked`, unpaged, whichever tab is open) and counted
by `MyCountersResponse.blocked`, the fourth integer stapel-listings 0.22.4
added beside the other three. The rows were the count until that release and
are still the count for a deployment whose server predates it — never a `0`,
which is the one answer that would put the defect back. The
tab is drawn only where there is something in it or `?tab=removed` asks for
it, and a one-line warning above the tab strip says how many there are without
waiting for a click. Not folded into `archived`: that tab reads the server's
`archived` number, which does not include takedowns, so the count would go on
being wrong for everyone not looking at it.

**A draft renders off its twin.** `title` / `price` / `images` are the
PUBLISHED fields and are empty until a publish promotes them, so the owner
card carries `title_draft` / `price_draft` / `images_draft` too and
`model/mine.ts` holds the one rule: the published value when there is one, the
draft otherwise — and the row says which it is showing.

**A row links to its own page.** `listingHref` builds it: `(id) =>
\`/l/${id}\`` for a storefront that only needs the id, or `(id, row) =>
\`/l/${id}-${slugify(row.title)}\`` for one whose routes carry a slug — `row`
is the same `MyListingCard` the row renders from, `title` guaranteed present
(a never-submitted row draws no link at all, so `listingHref` is never called
for one). Absent, the title and thumbnail stay plain text and a picture.

## What this pair cannot do, and why

**Write through `PUT` / `PATCH`.** They are on the contract and absent from
`ListingsApi`. That began as a safety decision — until 0.6.2 both were the
plain `ModelViewSet` writes under `IsAuthenticatedOrReadOnly` over
`Listing.objects.all()`, so any authenticated caller could write any listing's
draft fields. 0.6.2 put `views._get_own` in front of both; the absence is now
a plain scope decision, because `POST /{pk}/save-draft/` performs the same
write and one write path is enough.

## Layers

```
src/api/       listingsApi.ts · types.ts · generated/schema.ts
src/model/     status · transitions · draft · features · validation · mineSource
               runtime · context · queryKeys · queries · mutations
src/flows/     registry.ts (zero-flow shim — the module annotates none)
src/headless/  ListingsProvider · ListingDetail · ListingComposer · MyListings
               Favorites · ListingActions · useMandateGate
src/default/   the antd skin, `./default` subpath
src/i18n/      keys · ru · es · errorsMap + generated/
src/nav/       manifest.ts
```

`model/` is pure apart from the hooks: the status table, the draft
conversions, the mirror and the publish-400 split are all plain functions, so
the parts worth getting right are tested without a DOM.

## Locales

English is inline. `./i18n/ru` and `./i18n/es` are opt-in subpaths carrying
the UI copy — the storefront is ru-first (owner verdict F1), and a
half-translated submission form is visible immediately.

The seventeen `stapel_listings` error keys are no longer among them.
stapel-listings 0.22.8 ships `translations/errors.{ru,es}.json`, so they arrive
generated, from the module, and the seventeen strings this pair used to author
are deleted: one string, one source, and the drift gate owns it. Nothing is
overridden by hand any more either — the single survivor,
`error.409.invalid_listing_transition`, was overridden because upstream
interpolated the raw wire status into translated prose, and stapel-listings
0.22.10 dropped that placeholder in every language.

The thirteen `stapel_attributes` keys are deliberately NOT here either:
`@stapel/attributes-react` owns and translates them, and one refusal must not
have two sentences.

## Documentation

- `MODULE.md` — the module guide: the two axes in full, the contract deltas,
  the upstream asks.
- `manifest.json` / `llms.txt` — generated self-description, drift-gated.
- `nav-manifest.json` — the four routes this pair contributes.
