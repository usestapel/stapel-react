# @stapel/shell-react

## 0.25.0

### Minor Changes

- 0e9b6dd: Upgrade: every host is affected without a code edit, one with its own chrome over `/headless` included: an entry is current on the pages beneath it too (`/orders/123` lights Orders), so reference screenshots may change. The way back is `"exact": true` on an entry, in `stapel.nav.json` or in its manifest; it is per entry, there is no single switch, and a section with an index child needs it on both.

  - **A chrome over `/headless`.** `active`, `activeId`, `open`, `openIds`, `findActive` and `activeSection` answer on nested pages. A host that writes `aria-current="page"` from `item.active` takes `item.ariaCurrent` instead: `page` on the item's own page, `true` beneath it. `matchesLocation` answers for the entry's own page only.
  - **`icon` may be absent** in `NavEntry`, `ResolvedNavEntry` and `NavModelItem`, so code that reads it needs a check. In this repository only `@stapel/shell-react` and `scripts/gen-nav-manifest.mjs` read it; the pairs' own manifests need no edit.
  - **A typed manifest** that declares `exact` or `placement.groupKey`, or leaves `icon` out, needs this version of `@stapel/core`.
  - **Which entry is current.** The longest address wins, by whole segments: `/orders` takes `/orders/123` and not `/orders-archive`, and `"/"` takes its own page only. A trailing slash changes nothing.
    - A top-level entry wins at its own address over a child of another section with the same path: `/app/notifications` lights a top-level `notifications`, not the `notifications` of Settings. A section wins on its own page over a child whose path repeats the section's last segments, unless the child is spelled exactly like the section or is its index.
    - A section without a page of its own (`ownPage: false`) can be current, on an unlisted page beneath it.
  - **Relative addresses** (`"settings"`) are read from the path of the route the chrome sits in. Outside it they match nothing: with a chrome mounted at `/app`, `/app/x/settings` does not light Settings but an absolute `/app` entry, if there is one. Where the router answers `"/"` or does not tell the path, an entry whose whole relative path ends the location stays current there, ahead of an absolute entry that only begins it. `useShellNav`, `buildNavModel`, `findActive` and `activeSection` take `mountPath`.
  - **The section row on more pages.** `<PublicShell phoneChrome="dock">` draws it on the pages beneath a section's pages too, where the content starts up to 60px lower; `sectionNav={false}` turns it off.
  - **The dock** lights no tab for a page that belongs to an entry outside the dock, even when an address in the dock matches it. `aria-current` in the dock and the section row is `page` on the exact page and `true` beneath it.
  - **Titled groups.** `placement.groupKey` in a manifest and `groupKey` in the override file (`null` clears it) list a top-level entry under a title, an i18n key the host registers. The labelled menus of both chromes draw the titles, the glyph rail draws rules between the blocks, the top bar and the dock do not change. `NavModel.groups` has the same blocks for a hand-written chrome. Without a group nothing is drawn differently.
  - **No icon.** A labelled menu draws the label alone; the rail and the dock draw its first letter, `LetterGlyph` from `/headless`. `resolveNavIcon(undefined)` is `null`.

## 0.24.1

### Patch Changes

- fa6d75b: `<PublicShell/>`: the crowded header settles whatever transitions a host's links have.

  Upgrade: nothing to change, and no header that fits is drawn differently. `--stapel-header-search-min` is the width of the whole `searchSlot`, including a button or a menu in it, and the README says so. If the text input itself is too narrow, raise the property by the width of what stands beside it.

  - A host rule on `[data-crowded="true"]` that changes widths through a CSS transition is measured at its end value. Measured midway, it made the header alternate between its two forms without end.
  - A header that changes form while the window is resized raises no "ResizeObserver loop completed with undelivered notifications" error.

  Known limits: measured in desktop Chrome only, on a page outside this repository; the package has no browser test. Safari, Firefox, server rendering and real devices are not verified. A host transition declared `!important` with a stronger selector, and a width run by a CSS animation, are measured as they stand. A width that changes with `[data-crowded]` is drawn at its end value at once, without its transition. A change of `--stapel-header-search-min` alone is picked up at the next render or resize.

## 0.24.0

### Minor Changes

- 285dd54: `PublicShell`: a header with more in it than fits keeps the brand whole and the
  search field at a usable width, and never runs past the window. What gives way:
  the header says `data-crowded="true"`, so a host's sheet can put secondary
  header links away; then the search field takes a second line, with
  `--stapel-header-height` following it; then an account area wider than the
  window scrolls inside itself. `--stapel-header-search-min` (180px, 120px on the
  phone chrome) sets how narrow the search field gets first, and
  `--stapel-header-brand-max` (240px) the least that is kept of a longer brand,
  which ends in an ellipsis.

  The row is measured before paint. A header whose contents fit renders as it
  does without this change, and a host whose own sheet fixes the header's height
  keeps one row.

  `SiteBrand`: a name longer than its box ends in an ellipsis instead of running
  under the next control.

  Known limits: not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own. Server-rendered markup is always one
  row, and the browser measures it on hydration. When the row changes
  its shape on a resize or a late font, Chrome may report "ResizeObserver loop
  completed with undelivered notifications" once; the header is settled by then.

## 0.23.0

### Minor Changes

- a6df1b7: Back lands where the reader left the page, and the scrolled chip row does not move the content.

  - **`scrollRestoration` / `useRouteScrollReset`.** The offset of a page is read while its own content is on screen. A shorter page that follows it, or a scroll whose event has not been dispatched yet, does not change it. A page that comes back shorter than its offset (a feed that fetches) follows its own growth for up to 5 seconds. The wait ends, and the page is left where it is, at a wheel, a touch that moves, a key (browser shortcuts aside), the focus of a field, or any other move of the page, the page's own scroll to an item included. While it lasts, the root element carries an inline `overflow-anchor: none`. No API change.
  - **`scrolledChipRow` (`<PublicShell/>`).** The strip fades in over the page and takes no room in it. Content does not shift when the strip appears or hides, when its chips arrive late, or on a route without one. The hidden strip occupies nothing, so content under the header starts 17px higher with the default padding, where it stands without a strip. The strip's own position, size and look are the same.
  - **What the strip covers.** While it shows near the top of the page it lies over the first lines of the content: with 32px chips on a 390px phone, up to 49px where the strip is pinned under the header and up to 33px where it scrolls with the page (`phoneChrome="drawer"`, `headerSticky={false}`). They are readable again at the top of the page, where the strip hides.
  - **DOM.** `[data-testid="public-shell-chip-row"]` is wrapped in `[data-testid="public-shell-chip-anchor"]`, a box with no height that carries the pin and the `z-index`. The row keeps its class, test id and data attributes.

  ### Upgrade

  A host that takes the chip row out of the flow itself can delete these declarations from its rule on `[data-testid="public-shell-chip-row"]`: `position: fixed`, `inset-block-start: var(--stapel-header-height)`, `inset-inline: 0`, `grid-template-rows: 1fr`, and a `transition` that leaves the height out. Left in place, they give the same picture and no gap. A `z-index` for the strip belongs on `[data-testid="public-shell-chip-anchor"]`; on the row it only orders the strip inside its own anchor. Rules for the row's paint (background, border, radius, shadow, inline margin) stay as they are.

## 0.22.1

### Patch Changes

- 8f5a478: The return path uses the shared check; legal links with other schemes are shown as text. Requires `@stapel/core` 0.39.0 or newer.

## 0.22.0

### Minor Changes

- 8bbca31: Closes several dead ends in the navigation: a guest's phone with no menu at all, sections whose own page had no link, submenu pages missing from the dock chrome, and a sign-in button that forgot where the visitor was.

  **What changes on screen without code changes**

  - **`phoneChrome="dock"` with exactly one top-level entry** gets the drawer chrome (burger, brand, search on a second line) instead of a header with no navigation. An empty nav, a dock that renders and `dock={false}` keep their header. `phoneChrome="dock" dock={false}` is the previous header.
  - **Every menu lists a section's own page as the first row inside the section, labelled "Overview"** (`shell.section.overview`, en/ru/es; the section's own label in a locale without the key), and the `<AppShell/>` rail unfolds the section on that page. There is no switch, because the section's title only opens the section and the page has no other link in the menu; `"ownPage": false` in `stapel.nav.json` removes the row for a section that has no page, and a child mounted at the same address replaces it.
  - **`phoneChrome="dock"` draws a row with the active section's pages above the content.** The row is 48px high with a 12px gap: the page moves down by 48px where its heading's top margin collapses with the gap, by up to 60px otherwise. `sectionNav={false}` turns it off, a node replaces it. If the section's own page already lists its sub-pages, turn the row off with `sectionNav={false}`.
  - **A dock tab stays lit on its section's child pages**, with `aria-current="true"` there and `"page"` on the page it links to. Selection state only, no switch.
  - **The dock tab of a section with no page of its own opens the section's first child.** This applies to the admin section `resolveNav` adds by itself; if you mount a page at `/admin`, set `"admin.root": { "ownPage": true }`.
  - **The default sign-in button links to `/login?next=<current address>`** so signing in returns a visitor to the page they left. `signIn={{ href: "/login" }}` is the previous link. `next` includes the router's basename. Under a hash router the link stays `#/login`.
  - **A section no longer unfolds over the page on load** at a child's address, in the top menu and in the tablet glyph rail. No switch: hover, touch and the keyboard open it as before, and Space now does too. So does a `click` event with no pointer over the title (assistive technology, voice control), except after the title has been touched (the tap itself opens it) and while a pointer rests on a title whose popup was closed.

  **Known limit:** the dock holds five tabs, and the dock chrome has no other menu, so a sixth top-level entry has no link on a phone.

  **New:** `submenuTrigger="click"` on `<PublicShell/>` and `<AppShell/>` for sections that open on click only (default `"hover"`); `signIn` (core's `SignInCta`) and `sectionNav` on `<PublicShell/>`; `ownPage` on resolved nav entries and overrides; in `/headless`, `sectionPages`, `landingEntry`, `activeSection`, `holdsActive` and `NavModelItem.landingPath`, the address to give a dock tab. `NavModel.openIds` and `NavModelItem.open` now include the section on its own page as well as on a child's, so a hand-written menu on `useShellNav` unfolds it there. The search field is no longer remounted when the phone header changes shape.

### Patch Changes

- Updated dependencies [5858300]
  - @stapel/tokens@0.10.0

## 0.21.0

### Minor Changes

- c98dc6e: New entry `@stapel/shell-react/headless`: everything a hand-written chrome needs in any CSS paradigm, with no antd: `resolveNav` and friends, the nav model (`buildNavModel`, `useShellNav`, `findActive`, `matchesLocation`, `flatten`, `staffNavGate`, `openNavGate`, `dockEntries`, `dockRenders`, `DOCK_MAX_DESTINATIONS`, `DOCK_MIN_DESTINATIONS`, types `NavModel`, `NavModelItem`, `NavGate`, `NavBadges`), `useShellChrome` (wide arm + phone sheet state), `useWiderThan`, `DEFAULT_CHROME_FROM`, `useRouteScrollReset`, the nav glyphs (`resolveNavIcon`, `NAV_ICON_NAMES`, `isNavIcon`, `MenuGlyph`, `CloseGlyph`, `HomeGlyph`, `LockGlyph`), `SHELL_I18N_KEYS`, `SHELL_TEMPLATES` and the `ShellSlotId` type. `/default` is built on these (moved, not copied) and keeps every export it had.

  `/theme` no longer imports `@stapel/tokens-antd`: its mode reader is `@stapel/core/dom`'s, so it builds and runs with antd absent. `ShellThemeControl` is now also exported from `/theme`. `@stapel/tokens` becomes a dependency (breakpoints); the `@stapel/core` peer floor rises to `>=0.32.0`.

### Patch Changes

- Updated dependencies [62e2d9e]
  - @stapel/tokens@0.9.0

## 0.20.1

### Patch Changes

- 03d2364: The nav icon registry gains `ShoppingCartOutlined`, used by the orders pair's cart
  and checkout entries.

## 0.20.0

### Minor Changes

- 253a0d9: `<AppShell/>` and `<PublicShell/>` take a `slots` prop keyed by `@stapel/core`'s `ShellSlotId`. `AppShell` renders `topbar.start`, `topbar.center`, `topbar.end`, `sidenav.head`, `sidenav.foot` and `sheet.foot`, each in a `data-testid="app-shell-slot-<id>"` region that exists only when filled. On `PublicShell` the slots fill `brand`, `searchSlot`, `accountSlot`, `categorySlot` and `footer`; an explicit prop still wins, so no existing host changes, and `bottombar` is reserved. New root export `SHELL_TEMPLATES` (with `ShellTemplateId`) and the published `./shell-templates.json` name the three shell templates and the slots each renders.

  The `@stapel/core` peer floor rises to `>=0.30.0`, the release that ships the slot types this package now imports.

## 0.19.2

### Patch Changes

- 02bd0b8: The default skin's nav icon registry now resolves `FolderOutlined` and `SettingOutlined` to real glyphs instead of the fallback square.

## 0.19.1

### Patch Changes

- 3f86293: The settings theme control fits its three named segments on one row on a 360px phone: segment side padding 0.75rem -> 0.4375rem, glyph gap 0.4375rem -> 0.25rem (measured 347 of 352px at 360). The track still wraps on narrower mounts.

## 0.19.0

### Minor Changes

- a4d53ee: Both chromes change arms at the TABLET rung, and a host can name its own edge.

  `<PublicShell/>` and `<AppShell/>` decided their whole geometry with
  `useBreakpoint() === "desktop"`, which collapsed the three breakpoints
  `@stapel/tokens` ships (`phone: 0`, `tablet: 768`, `desktop: 1200`) to two: every
  width from **768 to 1199 drew the PHONE page**. On a 1024px tablet the storefront
  floated its bottom dock over the content, drew the one-row phone header, hid the
  browse bar and put the nav behind a hamburger; the app cabinet hid every
  destination behind a hamburger and drew no `Sider` at all. A tablet rendered a
  phone, on every route in the fleet.

  **The edge is now `chromeFrom`**, a new optional prop on both components,
  defaulting to `breakpoints.tablet` (768). Below it: the phone shell, byte for
  byte what it was. From it up: the wide shell — no dock, the browse bar, the
  horizontal menu, the 64px header row and the theme switch in it. The layout
  stays FLUID above the edge: `contentMaxWidth` is a max and binds only where the
  window is wider than it, so nothing jumps to the desktop measure at 768.

  `<AppShell/>` gets a real THIRD arm rather than either neighbour's: from
  `chromeFrom` to `breakpoints.desktop` the `Sider` is collapsed to a glyph rail
  (`collapsedWidth` 64), so a tablet keeps its destinations on screen without
  spending 200px of a 768px window on labels; the full labelled rail returns at
  `breakpoints.desktop`, unchanged.

  **`publicShellCss()` moves with the render.** It takes the edge as its first
  argument (default unchanged) and writes its `--stapel-header-height` rung and
  its chip-row pin at that width instead of at `breakpoints.desktop`. A sheet whose
  rung sits at a different width than the header it describes publishes a height
  that is wrong for the whole band between them, and two pairs pin against that
  number (`<SearchPage railTop>`, `<SearchResultsPane stickyToolbar>`) — the D449
  defect exactly. New `publicShellStyleHref(chromeFrom)`: React 19 dedupes a
  hoisted `<style href>` by its href, so two shells at two edges on one page would
  otherwise share one sheet and one of them would publish the other's geometry.

  **Why a prop and not a new token rung.** A deployment's composition may not land
  on one of the three rungs. The fleet's storefront puts its filter rail at 1024
  (the owner's tablet rule — at 768 the 280px rail leaves the results one card
  across where 767 gave two), so its chrome has to change arms at 1024 or the two
  rules draw a hybrid: a desktop filter rail with the phone's bottom dock under it.
  Moving `desktop` to 1024 in `@stapel/tokens` would re-compose every other app on
  the ladder. So the deployment names its own width once, here — the same shape and
  the same reasoning as `<SearchPage railFrom>` (`@stapel/search-react` 0.32.7).

  Also exported: `DEFAULT_CHROME_FROM`, and `useWiderThan(edge)` — the one live
  viewport read both chromes make — so a host arranging its own chrome around an
  `<Outlet/>` changes arms at the same edge instead of writing a second reading of
  the window.

  **Migration.** Nothing renames and nothing is removed; every existing prop keeps
  its name and its type.

  - A deployment that wants the previous geometry passes
    `chromeFrom={breakpoints.desktop}` to both components — but read the defect
    above first: that geometry is a phone page on every tablet.
  - `headerSticky="desktop"` / `"phone"` still mean "the wide arm" / "the phone
    arm". They are the same two sides of the same one edge, which now sits at the
    `tablet` rung by default rather than at `desktop`.
  - A host that reads `--stapel-header-height` gets `64px` from 768 up instead of
    from 1200 up. That is the fix: it now describes the header actually on screen.
  - A host that restated the old edge in its own stylesheet (`@media (min-width:
1200px)`) should move that rule to its `chromeFrom`, or read the published
    property instead.

## 0.18.1

### Patch Changes

- `<PublicShell>`'s scroll sentinel says its negative margin is deliberate.

  The sentinel is `blockSize: H` with `marginBlockEnd: -H` by design: the box has
  to have height to be reported as intersecting anything, and it gives every
  pixel of that back to the page, so it occupies no net block space. That is also
  exactly the shape a tidiness sweep hunts for, and a probe reading a live page
  cannot tell this from an accidental overhang. It now carries
  `data-by-design="zero-net-block"` — `byDesign` is the word the fleet's
  `p52-tidiness` probe already reports its own exemptions under — so a deliberate
  `-H` stops standing in the list of defects beside the real ones.

## 0.18.0

### Minor Changes

- eef0b6b: The storefront header is pinned by default, and a strip of the host's chips can
  ride under it once the page has moved.

  Two rows of the closing-wave comparison inventory, both on `<PublicShell/>`.

  **`headerSticky` now defaults to `true`.** It used to default to "sticky in
  `phoneChrome="dock"` and nowhere else", which was an inconsistency inside one
  app before it was a gap against anything else: the same storefront pinned on a
  phone and `static` on a desktop. Measured against the reference classified
  (§24, Surface 3, ranked first), whose header is pinned on both — and the
  consequence is not cosmetic, because on this chrome the header IS the search
  field. A desktop header that scrolls away turns "search again" into "scroll
  back to the top first" from anywhere down a feed, and the only way a host could
  settle that was a sheet rule over `[data-testid="public-shell-header"]`, i.e. a
  geometry decision taken outside the component that owns the geometry. Default
  skins are the product (§83).

  Nothing moves when it pins: `position: sticky` leaves the box in flow, so the
  header still occupies the row it occupied — which is what makes this a default
  change rather than a layout change, and it is asserted rather than asserted
  about (the pinned header is measured against the unpinned one, and
  `--stapel-header-height` is still published from the same two rungs). `false`,
  `"desktop"` and `"phone"` are all unchanged for a host that named a side.

  **`scrolledChipRow` — the strip under the header.** The reference's phone home
  keeps a horizontal category row pinned under its search bar from the moment a
  reader scrolls; ours had none. On a storefront whose phone chrome is one row
  that is not decoration: the browse bar lives in a drawer or in the dock, so a
  thumb halfway down a feed had no way to change category without scrolling back
  to the top first — exactly the move a pinned header exists to spare it.

  A SLOT, because which chips and where they lead is product knowledge, the same
  rule `categorySlot` follows one bar up. What the shell owns is when the row is
  on screen and where it sits:

  - WHEN: the same scroll fact `headerScrollFlag` publishes, from the same single
    `IntersectionObserver` sentinel — never a `scroll` listener, which runs on
    every frame of a feed of photographs. Passing the slot turns that observer on
    by itself, with the two-edge default thresholds, so a rubber-band at the top
    of the page cannot make the strip flicker; a host that named its own edges
    keeps them for both readers, because there is one fact here and two sets of
    thresholds would be two answers to "has the page moved".
  - WHERE: below the header and never inside it — a strip in the header would
    make the published `--stapel-header-height` a lie, and two pairs pin against
    that number — pinned under it wherever the shell publishes a height, through
    the same two cascade rungs that declare one (D449's order, unchanged).

  It collapses rather than unmounting: a grid row from `0fr` to the content's own
  height, which is how a collapse animates to a height nobody measured, 160ms,
  and none at all under `prefers-reduced-motion: reduce`. A collapsed strip is
  `visibility: hidden`, so it is out of the tab order and off a screen reader
  instead of being focusable content at zero height. And it is drawn for COARSE
  pointers only — a desk already carries the same destinations in the browse bar,
  permanently, and a second row of them appearing on scroll is chrome competing
  with chrome; the rule is `@media (pointer: fine)` rather than a width test,
  because the device this is for is a thumb and a 1280px tablet is one.

  `PUBLIC_CHIPS_CLASS` is exported beside the other geometry constants, for a
  host writing a rule of its own against the strip.

  Size, measured on a clean dist with dependencies held constant: `default`
  8.96 → 9.15 KB against a 12 KB ceiling; `index` and `theme` unmoved. No ceiling
  raised.

## 0.17.0

### Minor Changes

- 9d21fc9: Both chromes place the route they render: the top on a PUSH, where you left it
  on a POP.

  A single-page app changes the address without loading a document, so nothing
  moves the viewport — and neither shell did either. The measured symptom on a
  storefront: a card tapped two thousand pixels down a feed opened a listing page
  already scrolled past its own photographs, which a reader reports as "the page
  opens at the bottom". The other half of the same complaint is the way back: the
  browser's own restoration fires against a document the app has not finished
  rendering, so Back landed a feed anywhere but the reader's place in it.

  The chromes own the `<Outlet/>`, so the chromes own this. `<AppShell/>` and
  `<PublicShell/>` both call the new `useRouteScrollReset`, which states four
  rules and argues each one:

  - a PUSH to another **page** lands at the top;
  - a POP restores the offset that history entry was left at;
  - a **hash** target wins — nothing is reset over it;
  - the **same page under a different query** — a chip, a tab, `?step=` — does
    not move at all.

  That last one is why this is not react-router's `<ScrollRestoration/>`: that
  component resets on every PUSH unless each individual `<Link>` and `navigate()`
  opts out with `preventScrollReset`, so one forgotten call site throws a
  filtering reader back to the top of the results. Here the rule is read off the
  address instead, and there is nothing per call site to forget. A REPLACE is
  deliberately inert: it is an address being corrected under a screen that is
  already standing (`/new` becoming `/new/<draft id>` on the first save), and a
  composer that jumped to the top on its own autosave would be the worse defect.

  `scrollRestoration={false}` on either shell hands the viewport back whole,
  including `history.scrollRestoration` — which this otherwise takes for as long
  as it is mounted. That is the opt-out for a host that mounts react-router's own
  component, and the two must not both run. Default `true`, because a chrome that
  owns the `<Outlet/>` and does not place what it renders has left undone the one
  job only it can do.

  `useRouteScrollReset` is exported from `/default` so a host arranging its own
  chrome states the same rule rather than a fifth version of it. It reads and
  writes `window`: both shells scroll the document (a `minHeight`, never a
  `height` with an `overflow`), and a chrome that grew an inner scrollport would
  have to move the hook onto that element in the same change. It is also the one
  place in this package that registers a `scroll` listener — passive, its whole
  body one assignment to a ref — because the offset a POP has to restore is the
  outgoing page's offset at the moment the navigation started, and by the time
  any effect runs the browser has already clamped `scrollY` against the incoming
  document. No observer reports an offset; the header's flag, which asks a
  threshold, keeps its `IntersectionObserver` and its own test says so.

## 0.16.0

### Minor Changes

- 723b1bb: shell: the pinned header paints its own seam, and holds its own layer (D458)

  At a fractional scroll offset a **one-pixel row of the page showed above the
  pinned header** — reproduced by the owner. It is not a layout fault: the
  stand's frame-synced scan says the header does not move (`top` 0 and a constant
  height at every integer step from 0 to 300, at 1570 and at 390). The sticky box
  and the content under it snap to device pixels _independently_, so at 0.5px
  there is a device row belonging to neither.

  Both halves of the answer are paint, and paint belongs with the declaration
  that causes it. `publicShellCss()` now carries them, gated on
  `[data-sticky="true"]` — a new attribute the header writes for the width it is
  actually drawn at, beside `data-phone-chrome`:

  - a `::before` at `inset-block-start: -1px`, `block-size: 1px`,
    `background: inherit` — the header's own resolved background, so there is no
    second colour to go wrong on the day a skin changes, on either theme or
    brand. Absolutely positioned and out of flow, so it is not a flex item of the
    header's row and costs `--stapel-header-height` nothing (a filter rail, a
    results toolbar, a chip row and a condensed top bar all pin against that
    number);
  - `transition: box-shadow 120ms ease-out`, with `transition: none` under
    `prefers-reduced-motion: reduce`. The shadow itself is still the host's — this
    transitions whatever a brand hung on `data-scrolled` and declares none.

  **The compositing layer is a new prop, `headerLayer`, and it is OFF.**
  `will-change: transform` is the other half of the textbook answer — it asks the
  engine to pin the header at integer device pixels rather than re-rasterise it
  against a fractional offset — and on the owner's own Chrome (headed, dark theme,
  a listing page) a screenshot at ~30px of scroll shows the header **visually
  absent** while the DOM says `top: 0`, height 56, opaque, `z-index: 1000`.
  Reproduced three times; no headless probe ever saw it. A sticky element handed
  its own layer, composited wrong by that build, is the suspect — and a header
  that is not there is a worse defect than a hairline. The strip closes the seam
  on its own; `headerLayer` writes `data-layer="true"` for a deployment that has
  looked at it on the browsers it actually serves. `will-change` appears in the
  sheet exactly once, behind that attribute.

  The rules hang on `PUBLIC_HEADER_CLASS` (`stapel-public-shell-header`, exported
  and now written on the header), not on the `data-testid` a host had to reach
  for. The test id is unchanged.

  **A host carrying these rules in its own sheet can delete them** — the `::before`
  strip, the `transition` and its reduced-motion arm, and the `will-change`, which
  a host should delete rather than move to the prop until it has a browser it can
  reproduce the seam on and not the vanishing header.
  `[data-testid="public-shell-header"][data-scrolled="true"] { box-shadow: … }`
  stays: which edge a pinned header draws is still a brand decision.

- 723b1bb: shell: `headerScrollFlag` is a HYSTERESIS — two edges, not one (D459)

  The flag flipped off a single 1px sentinel, which is a threshold and not a
  hysteresis. A trackpad's rubber-band around the top of a page crosses 0–3px
  repeatedly inside **one gesture**, so `data-scrolled` strobed and took whatever
  a brand hung on it with it. The fleet's storefront was fading its hairline over
  120ms so that a crossing would at least read as a crossing — a paint covering
  for a fact that was wrong.

  `headerScrollFlag` now takes `boolean | HeaderScrollThresholds`:

  ```tsx
  <PublicShell headerScrollFlag />                        // { on: 8, off: 0 }
  <PublicShell headerScrollFlag={{ on: 24, off: 4 }} />
  <PublicShell headerScrollFlag={{ on: 0, off: 0 }} />    // the old single edge
  ```

  The flag comes **on** once the page has scrolled at least `on` px and goes
  **off** only when it is back at `off` px or fewer. Between the edges nothing
  happens at all, which is what a rubber band lives in.

  Still no `scroll` listener: it is one sentinel and two `IntersectionObserver`s,
  the OFF one with its root's top edge moved to `height - off - 1` so that it
  reports the sentinel as intersecting exactly while the page is at `off` px or
  less. The sentinel's height is now the ON edge instead of one pixel — taken and
  given straight back, as before, so it still costs the document no room — and it
  carries `data-scroll-on` / `data-scroll-off` so a stand can read the edges off
  the page.

  `true` therefore changes behaviour: the flag no longer flips at 1px. New
  exports: `HeaderScrollThresholds`, `DEFAULT_HEADER_SCROLL_THRESHOLDS`
  (`{ on: 8, off: 0 }`) and `headerScrollThresholds()`, the normaliser — `off` is
  never negative, `on` is never under `off`, and both are whole pixels.

## 0.15.1

### Patch Changes

- 182a3b4: shell: `--stapel-header-height` is 64px on a desktop again, whatever chrome the phone wears (D449)

  Measured on the stand at 1440 and at 1280: the property resolved to **56px**
  while the header box was **64px**. Both pinned things on the page read it, so
  `search-results-toolbar` and the desktop filter rail pinned at `top: 56px` and
  scrolled **8px under the header** — `hiddenPx: 8` on `/s` and on `/c`, both
  widths, in a storefront running `phoneChrome="dock"`.

  The arithmetic was never wrong; the cascade was. A media query adds no
  specificity, so `.stapel-public-shell[data-phone-chrome="dock"]` (0,2,0) beat
  `.stapel-public-shell` (0,1,0) inside `@media (min-width:1200px)` at _every_
  width — the desktop rung was unreachable on any page that asked for the dock.

  `publicShellCss()` now writes the dock arm as
  `.stapel-public-shell:where([data-phone-chrome="dock"])`. `:where()` weighs
  nothing, so both rungs are (0,1,0) and ORDER decides: the desktop arm is
  declared last and applies above the breakpoint on `dock` and `drawer` alike. No
  `!important`, no restated selector, and the phone rung is untouched below the
  edge.

  The order is now load-bearing, so `headerGeometry.test.tsx` holds it directly —
  the two rules' selectors, their weight with `:where()` contents removed, and
  which of them the sheet declares last. jsdom resolves neither media queries nor
  custom properties, so a computed `getPropertyValue` there would have read `""`
  at both widths and passed on the sheet that shipped this.

  A host that restated 56/64 in its own sheet to work around this can delete it.

## 0.15.0

### Minor Changes

- 1cdb4eb: shell: `<PublicShell>`'s header geometry is PUBLISHED, and pinning it is a prop

  Three additions, one defect: everything a storefront pins under a fixed header
  had to restate a number this component owned privately, and the desktop half of
  "is the header pinned" had no answer at all.

  - **`HEADER_HEIGHT_DESKTOP` / `HEADER_HEIGHT_PHONE`** are exported from
    `@stapel/shell-react/default`, and the same two numbers are published as the
    custom property **`--stapel-header-height`** (`HEADER_HEIGHT_VAR`) on the
    shell's own root — a hoisted sheet (`publicShellCss()`, hung on
    `PUBLIC_SHELL_CLASS`) that switches at `breakpoints.desktop` with a MEDIA
    QUERY rather than at a render, so a window dragged across 1200px moves the
    header and whatever pinned under it together. On the shell's root and not on
    `:root`: two shells on one page must not fight over one name. Below the
    desktop edge the property is declared for `phoneChrome="dock"` only — in
    `"drawer"` the phone header wraps to a second line for the search field and
    has no fixed height, and being told nothing there is better than being told
    56px, so keep a fallback in the `var()`.
  - **`headerSticky?: boolean | "desktop" | "phone"`**. Omitted, the shell does
    exactly what it did before: sticky in the dock chrome and nowhere else, which
    left a storefront pinned on a phone and `static` on a desktop with no prop for
    the second half. `"desktop"` pins at and above the desktop breakpoint,
    `"phone"` below it, `true` both, `false` neither. Sticky brings its own
    `background` (the theme's container token) and layer (`zIndexPopupBase`, the
    one the dock floats on and antd's popups sit above) with it.
  - **`headerScrollFlag?: boolean`** puts `data-scrolled="true" | "false"` on the
    header once the page has moved — a HOOK and no paint, because a hairline
    versus a shadow versus a blur is a brand decision. It is driven by one
    `IntersectionObserver` on a 1px sentinel the shell renders above its own
    header (`SCROLL_SENTINEL_HEIGHT`), never a `scroll` listener running on every
    frame of a feed of photographs; the sentinel takes a pixel and gives it
    straight back, so it is a position in the page and not a change to it. Off,
    the attribute is absent rather than `"false"` — a host that did not ask for
    the observer must not be able to write a rule that silently never fires.

  What this replaces, in one deployment: a restated `56`/`64` in the host's own
  sheet, a unit test that read the installed `dist` as TEXT to hold them there
  (the geometry was private, so the source was the only place it could be
  checked), a `@media (min-width: 1200px)` block making the desktop header sticky,
  and a container-owned `IntersectionObserver` for the shadow.

  Nothing changes for a host that passes none of the three: the default arms are
  the previous behaviour, and the root gains a class, a `data-phone-chrome`
  attribute (the prop as DECLARED — the sheet's media query decides where it
  applies) and one hoisted `<style>`.

## 0.14.3

### Patch Changes

- 9f71da3: `dockRenders` is now exported from `@stapel/shell-react/default`.

  `<PublicShell>` already asked this predicate before reserving `DOCK_CLEARANCE`
  under the last row of the page (a one-entry nav floats no island, so nothing
  should be reserved for it either), but the predicate itself stayed internal.
  A host aligning its own sticky surface — a checkout bar, a "call" CTA — with
  the floating dock had no way to ask the same question `<NavDock>` answers
  when it decides whether to render at all; it had to assume the island always
  exists. `dockRenders(nav, max?)` is the exact function `<NavDock>` renders
  against, exported alongside `dockEntries`, `DOCK_HEIGHT` and `DOCK_CLEARANCE`
  and documented next to them in the README.

## 0.14.2

### Patch Changes

- 9b489ef: One left edge. The header, the content and the footer each hardcoded
  `spacing[4]` for their side padding, so a page mounted inside the shell added
  its own on top and a composed screen had a header at 16px, a page body at 40
  and a footer at 16 — three left edges down one window. All three now read
  `var(--stapel-page-gutter, 16px)`, the responsive token role
  (`@stapel/tokens`): 4px on a phone, 8px on a tablet, 24px on a desktop, with
  its own media arms, so it also reflows on resize instead of being recomputed
  at the shell's next render. The fallback is the value the three boxes used
  before, so a host that loads no stylesheet does not move. Block padding is
  unchanged — how tall the chrome is remains the chrome's business.

## 0.14.1

### Patch Changes

- cf69ee4: `<ThemeModeControl/>` (both the compact header button and the settings variant's segments) now draws the shell's own `:focus-visible` ring (`--stapel-focus-ring`, 2px, `outline-offset:2px`) instead of the engine's default outline — it was the one header stop still showing Chromium's default blue ring while every other control in the chrome drew the token one. A single hoisted stylesheet (React 19's `<style href precedence>` dedup, the same mechanism `NavDock` already uses) carries the rule so an inline `style` object can still express everything else; a host's own `className` rides alongside it rather than replacing it. No visual change on a mouse click — the rule gates on `:focus-visible` only.

## 0.14.0

### Minor Changes

- ae1c8c5: shell: the theme switch's DEFAULT is now a compact icon toggle — `variant="settings"` brings the three-label control back

  **This changes a default look.** `<ThemeModeControl/>` and `<ShellThemeControl/>`
  render one 36px icon button by default, cycling light → dark → system on click.
  The three-label segmented control they used to render is now
  `variant="settings"` — pass it wherever you want the old control, on your own
  appearance screen or anywhere else you had it. Nothing else moved: `<AppShell/>`
  and `<PublicShell/>` mount the switch in exactly the slots they always did (foot
  of the `Sider` and end of the header's account area on a desktop, foot of the
  nav sheet on a phone), and `themeControl={false}` still opts out entirely.

  The old default was a settings control mounted as chrome. The shells put the
  switch in their header, and a ~310px track spelling out "Light / Dark / Match
  system" in words stood in the first row of every desktop page — an appearance
  SETTING wearing navigation's clothes. Hosts answered the only way they could:
  switch the chrome's switch off and rebuild a home for it (the fleet's storefront
  moved it to its footer and its account page). A default that every serious host
  turns off is not a default, it is a shape nobody wanted, and the fix belongs in
  the library rather than in each host's workaround.

  What one icon button has to carry, it carries in its accessible name, which is
  now its whole readout: both where the choice stands and where the next press
  lands — `"Appearance: Dark. Switch to Match system"`. That sentence is a new
  key, `shell.theme.cycle`, shipped in all three catalogues (`en`/`ru`/`es`) as a
  TEMPLATE over `{current}` and `{next}`, so a translator keeps their own word
  order instead of receiving two nouns glued to an English frame. `system` stays
  tellable apart from the colour it resolves to, exactly as in the settings
  variant: the name appends the resolution (`"Match system (Dark)"`). It is a
  plain `<button>`, not `role="switch"` — a switch promises two states and this
  cycles three — so Enter and Space work with no key handling of ours.

  Also: `tooltip` (off by default, both variants) mirrors the accessible name into
  a `title` for a pointer-only host; `ThemeModeLabels.cycle` is optional, so labels
  written before this variant existed keep type-checking and fall back to the
  English sentence. Both variants stay plain DOM and inline `currentColor` SVG
  through `--stapel-*` custom properties with fallbacks — no CSS file, no antd,
  and the `/theme` entry point is still under its 4 KB budget (2.24 KB).

## 0.13.0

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

## 0.11.0

### Minor Changes

- 5df0d68: The phone storefront gets the chrome the reference marketplaces ship, nav
  counts become a first-class channel on both shells, and a project's nav-override
  file can restate who a destination is for.

  - **`<PublicShell phoneChrome="drawer" | "dock"/>`** (default `"drawer"`, which
    is byte-identical to 0.10.0). Below the desktop breakpoint `"dock"` draws no
    hamburger, no sheet, no browse bar and no second header line: the header is
    ONE sticky row — the search field stretched, the account control at its end —
    and the `<NavDock/>` is the whole navigation. The brand is not drawn on a
    phone in that mode; identity and destinations both live in the dock, and a
    390px row that carries a wordmark cannot also carry a search field worth
    typing into. The footer stays in both modes, because a storefront's legal
    links are not clutter. Desktop is untouched either way.

    One thing `"dock"` gives up, documented on the prop rather than discovered in
    production: the phone theme switch lives in the foot of the nav sheet, so
    removing the sheet removes it. A pre-paint boot script following `system`
    already puts an anonymous visitor on the right side of the theme, and the
    choice belongs on the account surface a host owns, where
    `<ShellThemeControl/>` is one import away. A three-target appearance control
    does not belong on the one row a storefront's search field lives on.

  - **`navBadges?: Record<navEntryId, number>` on `<PublicShell/>` AND
    `<AppShell/>`** — the canonical badge channel, rendered wherever the entry
    renders: the dock's item, the `Sider`/nav-sheet `Menu` row, the storefront top
    bar's tab. The number is on an `aria-hidden` badge for the eye and folded into
    the row's accessible name (`"Messages, 3 unread"`, the `shell.dock.unread`
    key the dock already used) for a screen reader; absent or `0` draws nothing.
    It is the runtime channel over a static manifest — a manifest says which
    destinations exist, and how many of anything is waiting behind one is a fact
    only the owning module can answer, so it arrives as data keyed by the id the
    manifest already gave the entry.

    `<PublicShell/>`'s `dockBadges` keeps working unchanged and stays dock-only;
    where both name the same entry the narrower input wins for the dock.

  - **`stapel.nav.json` may override `surface` and `requiresAuth`.** WHO a
    destination is for is a container decision as often as a module one: a
    classified storefront puts Favourites and Messages in its phone dock for an
    anonymous visitor because it mounted a guest wall in front of those routes,
    and the module that declared them `member` could not know that. Both axes are
    exposed because overriding one alone is a setting that does nothing — a
    `member` + `requiresAuth` entry moved to `"public"` is still dropped by the
    session gate. The two axes stay independent and both gates still apply: an
    override cannot exempt an entry, only restate what it IS, and the restatement
    travels to `ResolvedNavEntry` so the menu row and the route a host mounts
    from the same tree agree.

## 0.10.0

### Minor Changes

- 97185d1: `ShellThemeControl`: a self-managing theme switch, rendered by default in the
  `AppShell`/`PublicShell` chrome (`themeControl` opts out).

  The mechanism has been complete for two waves — `ThemeModeControl`,
  `useThemePreference`, `applyThemePreference`, `readStoredThemePreference` — and
  every token file in the fleet compiles a `[data-theme="dark"]` block. No
  deployment could reach it, because nothing in the default chrome rendered a
  control: a mechanism with no place is a mechanism nobody has. Default skins ARE
  the product (§83), so the place ships with the skin.

  - New `/default` export `<ShellThemeControl size? className? data-testid?/>`.
    It owns the three things the bare `ThemeModeControl` deliberately does not:
    the cached preference it starts from (`readStoredThemePreference`), applying
    it and following the OS while it says `system` (`useThemePreference`), and
    writing the choice back (`applyThemePreference`). Labels come from the
    `shell.theme.*` keys through core's `useT()`; the bare control stays
    prop-driven for hosts that translate elsewhere.
    It applies NOTHING until the cached read resolves, so it never re-stamps the
    document a frame after a pre-paint boot script stamped it correctly; until
    then it marks the mode the page is already in.
  - `<AppShell/>` and `<PublicShell/>` render it by default: at the foot of the
    `Sider` and at the end of the header's account area on a desktop, in the foot
    of the nav sheet on a phone (the 390px header line already carries a
    hamburger, a brand and an account control). New prop on both:
    `themeControl?: boolean`, default `true`, for a host whose own settings
    screen owns the choice. The `mode` prop is unchanged — it still PINS a side
    for a demo or a test.
  - `ThemeModeControl`'s track now wraps instead of clipping. Three named
    segments are ~310px wide and the chrome mounts it in places narrower than
    that; the segment that would have been cut off is the half-disc, whose whole
    purpose is to say the choice is a rule and not a colour.

## 0.9.0

### Minor Changes

- 042a088: `<PublicShell/>` draws the host's own brand and legal line.

  Two new `/default` components, and two defaults that use them:

  - `<SiteBrand linkComponent? homeHref?/>` — the logo (`alt=""`, because the
    name is rendered as text beside it) and the name from `useSite()`, wrapped
    in a link home. A brand with no logo is a text wordmark rather than a hole
    in the header. `linkComponent` takes core's router-agnostic `LinkComponent`;
    omitted, the react-router `<Link>` this entry point already depends on is
    used.
  - `<SiteLegalFooter>{children}</SiteLegalFooter>` — the operating company, a
    `mailto:` for the support mailbox, and the privacy/terms links THIS host is
    bound by, which on a second domain is a different company from the first.
    It renders the four keys the fleet ships and ignores any others rather than
    guessing a label for a key it has never seen; `children` is where a host
    puts its own footer nodes beside them.

  `<PublicShell/>` now fills `brand` with `<SiteBrand/>` and `footer` with
  `<SiteLegalFooter/>` when the host passes neither — but ONLY below a
  `<SiteProvider>`. It reads the seam through core's `useOptionalSite()`, so a
  host that mounts no provider gets exactly the previous behaviour instead of a
  crash: a brand slot is the last thing that should be able to take a storefront
  down.

  Three new chrome strings in en/ru/es: `shell.legal.privacy`,
  `shell.legal.terms`, `shell.legal.support`. The sentences on that line are the
  deployment's and arrive on the wire; only the link words are the shell's.

  The `@stapel/core` peer floor rises to `>=0.20.0` — `useOptionalSite` ships
  there.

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

## 0.7.2

### Patch Changes

- 5c4c17e: `matchesLocation` matches a multi-segment relative `linkPath` (e.g. `workspaces/settings`) as a whole instead of on its last segment only, so such menu rows now highlight as active.

## 0.7.1

### Patch Changes

- f9d8b66: Draw both shells as one real app frame — a full-width top bar carrying brand and account above sider and content, a 56px phone header, a nav sheet with a sensible width plus a labelled close control, nav rows with an icon gap and a selected-row background, a closed admin section rendered as a group so its reason is visible rather than clipped, a labelled three-segment theme control with ≥44px targets, and demos whose slots hold a real brand, search field, category strip, account control, footer and routed screens instead of dev slot outlines.

## 0.7.0

### Minor Changes

- 80617e9: The shell reads every field the nav contract emits, wears the shared skin, and speaks three languages.

  **One theme reader.** `useDocumentThemeMode` is now an alias of `useThemeMode`
  from `@stapel/tokens-antd/skin`. Two subscriptions to one `data-theme`
  attribute in one layer could not disagree today and would the first time one of
  them was fixed; the shell's control and every pair's skin now flip on the same
  store. `subscribeThemeStamp` is still exported for a non-React consumer.

  **Both chromes on `SkinTheme`.** `AppShell` and `PublicShell` no longer build a
  local `ConfigProvider` from a `mode` prop a host had to guess: they follow the
  document's live `data-theme`, paint the page surface, and inherit the 44px
  phone control height. `mode` is now **optional** on both — pass it to pin a
  side, omit it and the chrome moves with the theme. The phone drawer no longer
  flashes on a desktop for one frame (core's `useBreakpoint` is first-render
  correct), and there is a first-commit probe in the suite that fails if it comes
  back. The `☰` text glyph is a real inline-SVG icon button with an `aria-label`.

  **`resolveNav` honours the whole contract.**

  - `requiresAuth` was emitted and read by nobody. New `ResolveNavOptions.authenticated`:
    `false` drops every session-only entry, independently of `surface`, so a
    public-surface screen that still needs a session (`auth.qr_confirm`) stops
    appearing in an anonymous visitor's menu as a door onto the sign-in redirect.
    `resolvePublicNav` passes `false`, `resolveMemberNav` `true`; a bare
    `resolveNav` still filters nothing, for the scaffold-codegen call site.
  - `route.index` was a dead field. `ResolvedNavEntry` gains `index: boolean`
    (always present) and `linkPath` — the address a renderer links to and matches
    the location against, which for an index entry nested in a section is the
    **section's** path, because that is where an index route mounts. The menu
    reads it, and a new `findActive` prefers a child over the parent it shares an
    address with.
  - **`admin.root` was declared by nobody**, so `resolveNav`'s orphan-drop
    removed gdpr's DSAR queue and video's usage table from every host, silently.
    The section is synthesised when something hangs from it — `ADMIN_ROOT_ID` /
    `ADMIN_ROOT_ENTRY`, byte-identical to the generated container's own root — and
    steps aside for a host that declares its own.

  **The staff gate states a reason; it does not hide.** `<AppShell staff>` (from
  `@stapel/auth-react`'s `user.is_staff`, which the shell never reads itself)
  defaults to `false`, and `false` leaves the admin section **listed** and
  switched off with the reason as visible text beside it. An entry that vanishes
  teaches nobody the screen exists, and a person who cannot see it cannot ask for
  access to it. `NavMenu` gained `gate?: (entry) => ActionAvailability` for it;
  `adminNavIds` names the section from an already-resolved tree.

  **Chrome i18n.** `./i18n/ru` and `./i18n/es` subpaths (opt-in, en floor
  unchanged) — the hamburger's name, the sign-in call, the theme states and the
  new `shell.nav.admin` / `shell.nav.admin_staff_only`. The shell was the frame
  every translated screen sat inside, in English.

  **`ThemeModeControl` is the radio group it claimed to be.** Roving tabindex
  (one tab stop), arrow keys move and choose, Home/End jump to the ends, focus
  follows the choice. The `title` tooltip is gone: hover does not exist on touch
  and it only duplicated the accessible name.

  Also: `NAV_ICON_NAMES` / `isNavIcon` exported so `gen:nav` can validate a
  manifest's icons against the registry that renders them, `demo/` with skin
  demos for `AppShell` (desktop sider + phone drawer), `PublicShell` and
  `ThemeModeControl`, and the seven hardcoded `16`s replaced with `spacing[4]`.

- 234f91a: The nav menu draws icons instead of empty squares, and stops reserving a
  column for a menu that is not there.

  `NavEntry.icon` is a name the registry in `default/icons.tsx` resolves to a
  glyph, the registry knew four names, and the pairs in this monorepo declare
  sixteen — so twelve of them fell to the generic square. On a public storefront
  whose only public menu entry is the catalogue, the top navigation rendered a
  literal "□" beside the word. The twelve missing glyphs are drawn (still inline
  SVG, still no `@ant-design/icons` dependency), and a test derives the required
  list from the generated nav manifest, so a pair adding a name the registry has
  never heard of is now a failing test rather than a square on somebody's
  navigation bar. The fallback stays for a name from outside this monorepo, where
  it is the honest answer.

  `<PublicShell>`'s browse row no longer lays out the menu's flex spacer when
  there is no menu. A host can legitimately have a `categorySlot` and no nav tabs
  — a storefront whose every menu entry duplicated a link in the strip beside it,
  say — and the greedy `flex: 1 1 auto` on an empty div then ate the whole row
  and shoved the categories against the right edge, under a header whose brand
  sits at the left.

## 0.6.0

### Minor Changes

- 40cc6d1: `<PublicShell/>`: a nav menu that shows its tabs, and a measure for the content

  Two findings from a walk over the live storefront, both of them geometry.

  **The nav collapsed to "…" on a 1440px window.** The horizontal `<Menu>` was a
  bare child of the browse row's `<Flex>`, and a flex item with no basis is sized
  by its content — which rc-overflow measures before it has any, lands on ~0, and
  answers by hiding every tab behind an overflow trigger. The whole public nav
  was therefore reachable only through a "…" in an otherwise empty row. The menu
  now sits in a `flex: 1 1 auto` / `minWidth: 0` box that takes the row's
  leftover width, with the category strip pinned at `flex: 0 0 auto` so it cannot
  take that width back.

  **`contentMaxWidth`** (default `1280`, `false` for edge-to-edge). `Layout
.Content` was `padding: 16` and nothing else, so a listing's description ran
  the full width of whatever monitor it was opened on — a line length nobody
  reads, and a catalogue grid stretched into a shape no card was designed for.
  The routed content is now centred at a measure the host can set:

  ```tsx
  <PublicShell nav={nav} mode="light" contentMaxWidth={960} />
  <PublicShell nav={nav} mode="light" contentMaxWidth={false} />
  ```

  1280 is a 12-column grid of ~280px cards plus gutters — the same floor
  `@stapel/search-react`'s results grid uses, so the two agree about what a
  column is. The chrome above stays full-bleed on purpose: a top bar that stops
  short of the window edges reads as a broken page, not as a measure.

  `<AppShell/>` is deliberately untouched: its content column already sits beside
  a `Sider`, and the tables an app cabinet renders there want the width.

## 0.5.0

### Minor Changes

- 845a36c: `<PublicShell/>` — a second chrome for the public surface, a sibling of
  `<AppShell/>` rather than a flag on it.

  `AppShell` never read a session or a workspace; what stood between the fleet
  and a public storefront was the shape of its chrome (a `Sider`, always). The
  new component is the marketplace geometry: a top bar (`brand`, `searchSlot`,
  `accountSlot`), an optional browse bar (the nav `Menu` + `categorySlot`) that
  collapses into a `Drawer` on phone while the header stays, `<Outlet/>`, and an
  optional `footer`. Omitting `accountSlot` renders a sign-in CTA rather than
  nothing — a public storefront with no visible way in is a dead end, not a
  clean design. Like `AppShell`, it reads no session: the mandate stays with the
  container.

  `resolvePublicNav` / `resolveMemberNav` join `resolveNav` on the root entry.
  `resolveNav`'s `audience` is optional and its default filters nothing — which
  is correct for scaffold codegen and a trap for a public container, since a
  forgotten option mounts every `member` screen. The audience now has a spelling
  that cannot be forgotten.

  `AppShell`'s own rendering is unchanged; the nav `Menu` it shares with
  `PublicShell` moved to an internal module so the two chromes cannot drift on
  route matching.

## 0.4.0

### Minor Changes

- e25e9a6: `useMandateState()`, and a `resolveNav` that consumes the surface axis.

  `is_guest` has ridden the workspace-list response since stapel-workspaces
  0.19 and had **zero readers**. `useMandateState()` is the first one: the
  single point of truth for "does this person hold a mandate anywhere",
  computed from two answers that already existed — the active session's status
  (which settles anonymous and no-session without asking anyone) and the
  server's own `is_guest` predicate. No new endpoint, and no extra request:
  it reads the same `useWorkspaces()` a screen is already running.

  The server evaluates the predicate; the hook does not re-derive it. A caller
  can hold membership rows that grant no mandate, so `workspaces.length` is not
  the question — it is consulted only against a backend too old to answer.

  The unresolved case is the reason the hook is shaped the way it is. A list in
  flight and a list that 502'd both resolve to `unresolved` with a reason, and
  neither ever resolves to `guest`. The one-liner this forecloses —
  `data?.is_guest ?? true` — turns every backend hiccup into "you are a guest",
  locks members out of their own product, and explains nothing; there is no
  expression of that shape available, because the pending and failed states
  carry no principal to read. Render it with `matchMandate`: a wait, or the
  outage stated out loud.

  `resolveNav` now takes an optional `{ audience }` and every `ResolvedNavEntry`
  carries its resolved `surface`. Omit the audience and nothing changes — the
  scaffold-codegen call site keeps baking every route, and so does every
  existing runtime caller. Pass one and a screen closed to that principal is
  dropped, menu entry and route together, which is the fix: the tree a host
  mounts from is the tree the axis filtered. A project's override file can flip
  `menuVisible` and `order`; it deliberately cannot flip this, because a
  per-project preference must not put a screen that will refuse the caller back
  in front of them.

  `audience` is a `MandatePrincipal`, so `"unresolved"` cannot be passed. A host
  whose mandate has not settled has to render the wait or the error rather than
  resolve a nav for it — the alternative is a menu that quietly empties itself
  whenever the backend hiccups, which is "we could not ask" rendered as "you
  may not".

## 0.3.0

### Minor Changes

- 2d22564: New `/theme` subpath: `<ThemeModeControl/>`, the three-state theme switch every
  app in the fleet was about to write for itself.

  Light / dark / follow-the-system, in the Django-admin idiom (sun, moon,
  half-disc). `system` is a rule, not a colour: the mark stays on the half-disc
  whatever it resolves to, and the half-disc's accessible name carries the
  resolution (`"Match system (Dark)"`), so "following the system, currently dark"
  never reads the same as "pinned to dark".

  Plain DOM and inline `currentColor` SVG — no antd, no react-router, no CSS file
  to import — because the two hosts that need it render nothing alike (one is
  Tailwind + radix with no antd at all). 1.6 kB, isolated from the package root,
  which stays pure for scaffold-time `resolveNav`.

  `applyThemePreference()` is the single writer: `data-theme` (the canon
  `@stapel/tokens-antd`'s `resolveThemeMode()` reads), the Tailwind `dark` class
  and `color-scheme` in one call, so a host cannot end up half themed. It
  persists nothing to a backend — the host keeps owning its profile field —
  but does cache the choice under the published
  `THEME_PREFERENCE_STORAGE_KEY` for a pre-paint boot script.

## 0.2.1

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

## 0.2.0

### Minor Changes

- b97fdef: New package: the scripted-fullstack navigation shell (Ф1 lib-side core). Root export `resolveNav(installed, overridesFile)` is pure (no React, no antd, no react-router) — it merges installed pairs' nav-manifests, applies a project's `menuVisible`/`order` overrides, sorts, nests `submenu` entries under their `parentId` (dropping an orphaned parent gracefully, never throwing), and filters to visible entries. The same function runs at scaffold codegen time and at shipped-app runtime. The `/default` subpath ships `<AppShell/>`: a responsive antd `Layout` (`Sider`+`Menu` at desktop, hamburger `Drawer` at phone/tablet, via `@stapel/core`'s `useBreakpoint`) around a `react-router` `<Outlet/>` — the shell renders the resolved nav but does not own the router. Themed via `toAntdThemeConfig` (`@stapel/tokens-antd`), same call `AuthPanel` makes.
