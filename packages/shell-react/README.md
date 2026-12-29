# @stapel/shell-react

Scripted-fullstack navigation shell (Phase 1 lib-side core, owner directive: from
OSS libs, one scripted command with **no LLM** produces a working navigated
fullstack).

## `resolveNav` (root export — pure, no React)

```ts
import { resolveNav } from "@stapel/shell-react";
import navManifest from "../nav-manifest.json"; // pnpm gen:nav's root aggregate

const nav = resolveNav(navManifest.packages, projectOverrides);
```

Merges every installed `@stapel/<pair>-react`'s nav-manifest, applies a
project's per-entry overrides, sorts, nests `placement.level: "submenu"`
entries under their `parentId`, and filters to only the entries that resolve
visible. Runs identically at scaffold codegen time (baking a default
`stapel.nav.json`) and at runtime in the shipped app (re-applying the
project's live override file) — see the module doc in
`src/headless/resolveNav.ts` for the exact algorithm.

### The override file (`stapel.nav.json`)

```jsonc
{
  "overrides": {
    "listings.favorites": { "order": 20, "surface": "public", "requiresAuth": false },
    "chat.conversations": { "order": 40, "surface": "public", "requiresAuth": false }
  }
}
```

The fields are those a **container** legitimately re-decides: `menuVisible`,
`order`, `surface`, `requiresAuth`, and `ownPage`, `groupKey` and `exact`
(below). A module declares who its screen is for in the abstract; the container knows
what it actually mounted around that screen. A classified storefront puts
Favourites and Messages in its phone dock for an anonymous visitor because it
mounted a guest wall in front of those routes, and the module that declared
them `member` could not know that.

Both axes are overridable and both remain **independent** — `resolveNav`
applies both gates, exactly as before. They are both exposed because
overriding one alone is, for that case, a setting that does nothing: a
`member` + `requiresAuth` entry moved to `"public"` is still dropped by the
session gate. An override cannot exempt an entry from the gates; it can only
restate what the entry **is**, and the restatement travels to the resolved
entry, so the menu row and the route a host mounts from the same tree agree.

`ownPage` is about a **section** (a top-level entry with submenu children).
`false` says nothing is mounted at the section's own address: menus add no row
for it, and its dock tab opens the first child. The
`admin.root` section `resolveNav` adds when no package declares one is marked
`false` already; a project that mounts a page at `/admin` says so:

```jsonc
{ "overrides": { "admin.root": { "ownPage": true } } }
```

### The current entry

The entry whose address is the longest beginning of the page's, by whole
segments, is current: `/orders` takes `/orders` and `/orders/123`, not
`/orders-archive`, and gives `/orders/returns/9` up to an entry at
`/orders/returns`. `"/"` takes its own page only. A child wins over its section
at the same address, a trailing slash changes nothing, and a page of a hidden
entry goes to the nearest listed one.

`exact` keeps an entry to its own page, which suits an app's home at `/app`. A
manifest declares it (`exact: true` on the `NavEntry`) and the override file sets
or lifts it:

```jsonc
{ "overrides": { "dashboard.home": { "exact": true } } }
```

It is per entry: a section and its index child share an address, so both need it.

A **relative** address (`"settings"`, `"workspaces/settings"`) says nothing about
where it is mounted, and "contains this word" is not "is beneath this page". So
the mount path decides:

| The mount path is | A relative entry is current on |
|---|---|
| known: `mountPath`, or the path of the route the chrome sits in | its page under that path and everything beneath it, and nowhere else |
| not known | a page whose address ends with the whole relative path, and nothing beneath it |

Both chromes and `useShellNav` read the mount path off the router. It cannot tell
in two places: under a `/*` route, and at `"/"`, which is also its answer outside
any route. There an entry whose page this is, read from the root, wins; then one
whose whole relative path the address ends with; then the longest prefix. So
beside an absolute `/app`, `"settings"` takes `/app/settings` with no `mountPath`;
it takes `/drive/5/settings` too, unless the host passes one. A child's address is
read beneath its section first, then on its own; a child spelled with its
section's path is the section's page.

### Titled groups

A top-level entry names its group by the i18n key of the title. The entries stay
visible under it; a title is not a link, and nothing folds.

```ts
const orders: NavEntry = {
  ...ordersEntry,
  placement: { level: "top", groupKey: "app.nav.group.sales" },
};
```

```jsonc
{
  "overrides": {
    "orders.returns": { "groupKey": "app.nav.group.sales" }, // set or change
    "catalog.stock": { "groupKey": null }                    // clear
  }
}
```

A group stands where its first entry stands in nav order and gathers the later
ones, so `order` moves groups too; entries outside every group keep their places.
The host registers the titles, in the i18n bundle that has its other labels.

| Chrome | What it draws |
|---|---|
| labelled `Sider`, nav sheet | the title over its entries, and a rule before entries that follow a group and belong to none |
| glyph rail | the same blocks with a rule between them, no titles |
| top bar, dock | nav order; groups change nothing |

### Entries without an icon

`icon` is optional. A labelled menu then draws the label alone; the glyph rail and
the dock, where the glyph is the control, draw the label's first letter. Two
entries with one first letter look alike on a rail, so give rail entries icons.

### `resolvePublicNav` / `resolveMemberNav` — the audience in the name

```ts
import { resolvePublicNav, resolveMemberNav } from "@stapel/shell-react";

const publicNav = resolvePublicNav(navManifest.packages, projectOverrides);
const memberNav = resolveMemberNav(navManifest.packages, projectOverrides);
```

`resolveNav`'s `audience` option is optional and its default does **not**
protect: omit it and nothing is filtered by surface, so a public container
that forgot the option mounts every `member` screen and every one of them
answers 403. The default has to stay permissive (scaffold codegen bakes every
route a project could mount), so the fix is not a changed default but a call
you cannot make wrong — these two wrappers put the audience in the name.

## `/headless` subpath — a chrome in any CSS paradigm, no antd

Everything `/default` is built on, without a component library, for a chrome
written by hand (Tailwind, a design system of its own). The markup — header,
rail, sheet, dock — is the project's; the rules are these:

```tsx
import {
  resolveNav,
  useShellNav,
  useShellChrome,
  useRouteScrollReset,
  resolveNavIcon,
} from "@stapel/shell-react/headless";

const model = useShellNav(nav, { staff, badges }); // the router's location
const chrome = useShellChrome();                   // wide arm + phone sheet
useRouteScrollReset(true);

model.items;    // [{ id, path, landingPath, labelKey, shortLabelKey, icon?, active, ariaCurrent?,
                //    open, availability, badge, inheritsBlock, children, entry }]
model.groups;   // the same items as titled blocks: [{ titleKey?, items }]
model.activeId; // the entry the location is on, or beneath (children win over a parent)
model.openIds;  // the section the location is in, on its own page or a child's
model.dock;     // the first ≤5 top-level items, [] when a dock would not render;
                // link a tab to `landingPath`: a section may have no page of its own
```

A menu with groups, current item and optional icons:

```tsx
const menu = model.groups?.map((group, i) => (
  <section key={group.titleKey ?? i}>
    {group.titleKey !== undefined && <h2>{t(group.titleKey)}</h2>}
    {group.items.map((item) => (
      <Link key={item.id} to={item.path} aria-current={item.ariaCurrent}>
        {resolveNavIcon(item.icon)}
        {t(item.labelKey)}
      </Link>
    ))}
  </section>
));
```

`ariaCurrent` is `"page"` on the item's own page and `"true"` beneath it. A
section whose child is current is `open`, not `active`: a tab that stands for the
whole section takes `item.ariaCurrent ?? (item.open ? "true" : undefined)`. A
chrome drawn outside the routes it links to passes
`useShellNav(nav, { mountPath: "/app" })`.

| Export | What |
|---|---|
| `buildNavModel(nav, pathname, { staff, gate, badges, dockMax, mountPath })` | the pure model (no router) |
| `useShellNav(nav, options)` | the model for react-router's location |
| `findActive(nav, pathname, { mountPath }?)`, `flatten` | the current entry, as `/default` picks it |
| `matchesLocation(entry, pathname)` | is this the entry's own page; not the pages beneath it |
| `activeSection(nav, pathname, { mountPath }?)`, `sectionPages(entry)`, `landingEntry(entry)`, `holdsActive(entry, active)` | the section the location is in; its pages, own page first; where a dock tab points; is a tab lit |
| `staffNavGate(nav, staff)`, `openNavGate`, `NavGate`, `NavBadges` | the admin section listed and switched off, with its reason, for non-staff |
| `dockEntries`, `dockRenders`, `DOCK_MAX_DESTINATIONS`, `DOCK_MIN_DESTINATIONS` | the phone dock's cut |
| `useShellChrome(chromeFrom?)` | `{ wide, sheetOpen, openSheet, closeSheet, toggleSheet }`; the sheet closes on navigation and when the chrome widens |
| `useWiderThan(edge)`, `DEFAULT_CHROME_FROM` | the one width read both chromes make |
| `useRouteScrollReset(enabled)` | where a route lands (top on PUSH, restored on POP) |
| `resolveNavIcon`, `NAV_ICON_NAMES`, `isNavIcon`, `MenuGlyph`, `CloseGlyph`, `HomeGlyph`, `LockGlyph` | the nav glyphs (inline SVG, `currentColor`); `resolveNavIcon(undefined)` is `null` |
| `LetterGlyph` | the first letter of a label, where a glyph is the whole control and the entry has none |
| `resolveNav` & co, `SHELL_I18N_KEYS`, `SHELL_TEMPLATES`, `ShellSlotId` | the same as the root |

Session state is `@stapel/core`'s (`useSessionReady`, `useActiveSessionStatus`),
the workspace switcher's is the workspaces pair's root
(`WorkspaceSelectionProvider`): the shell depends on no module. react-router is
needed by the hooks only; the pure functions run anywhere. The theme switch is
`/theme`, which is plain DOM too.

## `<AppShell/>` (`/default` subpath — antd + react-router)

```tsx
import { AppShell } from "@stapel/shell-react/default";

<Route element={<AppShell nav={nav} mode="light" />}>
  {/* the consumer's own nested <Route>s render into AppShell's <Outlet/> */}
</Route>;
```

A responsive antd `Layout` with **three** arms at two edges: the hamburger
`Drawer` below `chromeFrom` (default `breakpoints.tablet`, 768), the `Sider`
collapsed to a glyph rail from there, and the full labelled `Sider` + `Menu`
from `breakpoints.desktop`. Theme comes
from `toAntdThemeConfig(mode)` (`@stapel/tokens-antd`) — the same call
`@stapel/auth-react`'s `AuthPanel` makes. The shell does not own the router:
`nav` is already-resolved data, and the consumer wires its own route tree
around `<AppShell/>`.

## `<PublicShell/>` (`/default` subpath — the public storefront chrome)

```tsx
import { resolvePublicNav } from "@stapel/shell-react";
import { PublicShell } from "@stapel/shell-react/default";

<Route
  element={
    <PublicShell
      nav={resolvePublicNav(navManifest.packages, projectOverrides)}
      mode="light"
      brand={<Link to="/"><Logo /></Link>}
      searchSlot={<SearchField />}
      categorySlot={<TopCategories />}
      accountSlot={mandate === "member" ? <AccountMenu /> : undefined}
      footer={<RankingDisclosureLink />}
    />
  }
>
  {/* public routes render into PublicShell's <Outlet/> */}
</Route>;
```

A **sibling** of `<AppShell/>`, not a mode of it. `AppShell` reads no session
and no workspace either — what separates a marketplace from an app cabinet is
the shape of the chrome, and a `public` flag would branch the whole render
tree. The two share everything genuinely shared (`resolveNav`, the icon table,
the nav `Menu`, `toAntdThemeConfig`, `useBreakpoint`) and no geometry:

| | `<AppShell/>` | `<PublicShell/>` |
|---|---|---|
| Nav chrome | `Layout.Sider`, labelled (≥1200) or a glyph rail (≥`chromeFrom`) / `Drawer` (below it) | top bar + browse bar (≥`chromeFrom`) / `Drawer` or dock (below it — `phoneChrome`) |
| Where the arm changes | `chromeFrom` — default `breakpoints.tablet` (**768**), a width a host can name | same |
| Slots | `logo`, `headerExtra` | `brand`, `searchSlot`, `categorySlot`, `accountSlot`, `sectionNav`, `footer` |
| Sign-in | host's business | **default CTA when `accountSlot` is omitted** |
| Content width | full width of the content column | `contentMaxWidth` (default **1280**, centred; `false` = edge to edge) |

Three properties it is tested against rather than trusted on:

1. **No `Sider`, ever.** On phone the browse bar (nav menu + category strip)
   collapses into a `Drawer` — or, with `phoneChrome="dock"`, into the bottom
   dock; the header's search box stays either way.
2. **`accountSlot` is a CTA, never emptiness.** Omit it and a sign-in link to
   `auth.login`'s own route (`/login`, see `signIn`) renders anyway. A hidden control
   teaches nothing: the missing sign-in button on a public storefront is not
   "clean", it is a dead end for the one person the page exists to convert.
3. **It reads no session.** The mandate belongs to the container
   (`@stapel/core`'s `MandateProvider` + `matchMandate`), which is also what
   picks `resolvePublicNav` vs `resolveMemberNav`. A shell that read it too
   would be a second home for the access rule.

### `signIn` — where the default sign-in button leads

The default is `/login?next=<current path, query and hash>`, with the router's
basename, so a visitor who signs in returns to the page they left
(`@stapel/auth-react`'s panel follows a same-origin `next`). On `/login` and the
pages under it nothing is added; a `next` already in the address is kept if it
resolves to a path of this origin. `next` includes the router's basename, because
it is meant for a full-page navigation; a host that feeds it to `navigate()` must
strip the basename first. Under a hash router the link is a bare `#/login`: its
query would sit inside the hash, where a page reading `location.search` does not
see it.

```tsx
// `href` is used as written; `onSignIn` is for a host that opens a modal.
const byAddress = <PublicShell nav={nav} signIn={{ href: "/enter" }} />;
const byModal = <PublicShell nav={nav} signIn={{ onSignIn: openSignInModal }} />;
```

The shape is `@stapel/core`'s `SignInCta`, as in every pair with a sign-in door.
`accountSlot` replaces the whole control, and `signIn` is then ignored.

### Sections — a top-level entry with children

A section of the top menu, or of `<AppShell/>`'s glyph rail, opens on hover,
touch, Enter, Space and the arrow keys. A `click` event with no pointer over the
title, as assistive technology and voice control may send, opens it too, except
after the title has been touched (the tap itself opens it) and while a pointer
rests on a title whose popup was closed. `submenuTrigger="click"` on either chrome
turns hover off. It never opens by itself on load.

In every menu of both chromes the first row inside a section is the section's own
page, labelled `shell.section.overview` ("Overview"; the section's own label in a
locale without that key), because the section's title
only opens the section. There is no such row when a child is mounted at the same
address, or when the section has no page (`ownPage: false`, above).

### `contentMaxWidth`

The routed content is centred at **1280px** by default — a 12-column catalogue
grid of ~280px cards plus gutters, and prose that keeps a readable line length
on a monitor wider than the layout. A page that draws its own full-bleed
sections (a landing page, a map) passes `contentMaxWidth={false}`; a text-heavy
storefront passes its own number.

```tsx
<PublicShell nav={nav} mode="light" contentMaxWidth={960} />
<PublicShell nav={nav} mode="light" contentMaxWidth={false} />
```

The chrome above it stays full-bleed on purpose: a top bar that stops short of
the window edges reads as a broken page, not as a measure.

### `phoneChrome` — two phone frames, one desktop

```tsx
<PublicShell nav={nav} phoneChrome="dock" searchSlot={<HeaderSearch />} />
```

Below the desktop breakpoint only; desktop is untouched either way.

| | `"drawer"` (default) | `"dock"` |
|---|---|---|
| Header | two lines — hamburger + brand + account, then search | **one sticky row** — search stretched, account at its end |
| Brand | drawn | not drawn (identity lives in the dock) |
| Nav | hamburger → `Drawer` (menu + categories) + dock | **dock** (the first five top-level entries), plus the active section's pages above the content |
| Footer | drawn | drawn |

`"dock"` is the reference phone chrome for a classified storefront: the search field is
what a phone header is for, and the destinations a hamburger hid are already
under the thumb.

**Known limit: five tabs.** The dock holds five destinations and this chrome has
no other menu, so a sixth top-level entry has no link on a phone. Order the nav so
that the first five are the ones that matter, or use `"drawer"`.

**One entry, no dock.** `<NavDock/>` draws nothing for a single top-level entry,
and then `"dock"` falls back to the `"drawer"` column: the burger and the brand
are the navigation. An empty nav keeps the dock column, so a host that passes `[]`
while its session loads does not change the header's shape. `dock={false}` keeps it
too: a host that switched the island off owns that edge.

**`sectionNav`.** The dock holds top-level destinations and there is no sheet, so
on a section (`Settings` with `Security` and `Contacts` under it) the shell draws
one row of links above the page: "Overview" for the section's own page, then its
children, `aria-current` on the current one (`page`, or `true` on a page beneath
it). The row is there on every page of the section, `/settings/security/devices`
included. The row never wraps; it scrolls
inside itself and fades at an edge with more behind it. It is 48px high with a 12px
gap below: the page moves down by 48px where its heading's top margin collapses
with the gap, by up to 60px otherwise. If the section's own page already
lists its sub-pages, turn the row off with `sectionNav={false}`;
`sectionNav={<MyTabs />}` is drawn in its place, on the same pages.

One thing `"dock"` gives up, stated rather than discovered: the phone theme
switch lives in the foot of the nav sheet, so removing the sheet removes it.
That is accepted. A pre-paint boot script following `system` already puts an
anonymous visitor on the right side of the theme, and the choice itself belongs
on the account/profile surface a host owns — `<ShellThemeControl variant="settings"/>`
is one import away. What is not acceptable is a three-target appearance control
on the one row a storefront's search field lives on; a single 36px icon button
(the 0.14.0 default) is a different question, and one a host answers with
`themeControl`.

### `headerSticky` — a pinned header, and the height everything else reads

```tsx
<PublicShell nav={nav} headerSticky="desktop" headerScrollFlag />
```

The shell used to pin its header in `phoneChrome="dock"` and nowhere else, so a
storefront was pinned on a phone and `static` on a desktop — an inconsistency
inside one app before it is a gap against anything else — and the only way to
settle it was a host sheet rule over `[data-testid="public-shell-header"]`, i.e.
a geometry decision taken outside the component that owns the geometry.

| `headerSticky` | Desktop (≥ `breakpoints.desktop`) | Below it |
|---|---|---|
| omitted (default) | as before — not pinned | pinned in `"dock"`, not in `"drawer"` |
| `"desktop"` | pinned | not pinned |
| `"phone"` | not pinned | pinned |
| `true` / `false` | pinned / not | pinned / not |

Pinning brings its own two declarations with it: the header's `background` is
the theme's container token (so content passing under it is covered on both
sides of the theme) and its layer is `zIndexPopupBase` — the one `<NavDock/>`
floats on, and one antd's own popups sit above, so a `<Select>` inside
`searchSlot` still opens over the header.

**The height is published, in both currencies.** Everything a storefront pins
under a fixed header — a filter rail, a sort bar, a "back to top" button, a
category strip — offsets itself by the header's height:

| Export / property | Value | For |
|---|---|---|
| `HEADER_HEIGHT_DESKTOP` | `number` (px) | TypeScript: the desktop row |
| `HEADER_HEIGHT_PHONE` | `number` (px) | TypeScript: the one-row phone header (`"dock"`) |
| `--stapel-header-height` (`HEADER_HEIGHT_VAR`) | a length | CSS: declared on the shell's root, switched at `breakpoints.desktop` by a media query |
| `PUBLIC_SHELL_CLASS` | `"stapel-public-shell"` | the class the sheet is hung on |
| `publicShellCss()` | `string` | the sheet itself, for a host that renders its own `<style>` |

```css
/* under the header, and never a number typed twice */
.my-filter-rail { position: sticky; top: var(--stapel-header-height, 56px); }
```

The property is a **media query**, not a render: an inline value computed at
render means a window dragged across the edge moves the header before it moves
whatever pinned under it. The rung sits at **`chromeFrom`** — the same number
the render changes arms at, so the published height always describes the arm
actually on screen. It is declared on the shell's own root rather than on
`:root`, so two shells on one page cannot fight over one name — and below the
edge it is declared for `"dock"` ONLY,
because in `"drawer"` the phone header wraps to a second line for the search
field and has no fixed height at all. Keep a fallback in the `var()` for that
case; being told nothing is better than being told 56px.

The dock rung is written `.stapel-public-shell:where([data-phone-chrome="dock"])`
and the wide rung is declared LAST, so above the edge the wide answer wins
whatever chrome the phone wears. Without the `:where()` the dock
selector is (0,2,0) against the wide rule's (0,1,0), a media query adds no
specificity, and a `"dock"` storefront read 56px under a 64px header at every
width — everything pinned to the variable then sat 8px behind the header (D449).

**A header with too much in it.** The row is measured, so what counts is whether
the brand, the search field and the account area FIT, not how wide the window
is. While they do, nothing here applies. When they do not, the brand stays whole
and things give way in this order:

1. The header carries `data-crowded="true"`. Put away what the account area can
   spare; the shell measures again with your rule applied, and one row that then
   fits stays one row:

   ```css
   [data-testid="public-shell-header"][data-crowded="true"] .my-header-links {
     display: none;
   }
   ```

   Hide only what has another door on the page: the shell cannot tell a link
   from a control in a slot you fill.
2. The search field takes a second line, and `--stapel-header-height` says 120px
   (112px on a docked phone). A header whose height your own sheet sets keeps its
   one row, with a narrower field.
3. An account area wider than the window on its own scrolls inside itself.

| Property | Default | What it sets |
|---|---|---|
| `--stapel-header-search-min` | `180px`, `120px` below `chromeFrom` | the width under which the search slot stops giving way |
| `--stapel-header-brand-max` | `240px`, at most half the window | the least a crowded row keeps of a longer brand, which ends in an ellipsis |

Set them on the header or anywhere above it. The minimum is of the whole
`searchSlot`, not of the text input in it: a button, a clear mark or a category
menu you draw there counts. For 240px to type in beside a 106px button, ask for
`346px`.

A `[data-crowded]` rule may change widths through a transition: the row is
measured with the transitions of what is in the header at their end.

**`headerScrollFlag`** puts `data-scrolled="true" | "false"` on the header once
the page has moved, and nothing else — a hairline, a shadow or a blur is a
brand decision, so the pair owns the fact and not the paint:

```css
[data-testid="public-shell-header"][data-scrolled="true"] {
  box-shadow: var(--stapel-elevation-low);
}
```

The fact comes from ONE `IntersectionObserver` on a 1px sentinel the shell
renders above its own header — never a `scroll` listener, which runs on every
frame of a feed of photographs. The sentinel takes a pixel and gives it straight
back (`margin-block-end: -1px`), so it is a position in the page and never a
change to it. Off, the attribute is absent entirely rather than `"false"`: a
host that did not ask for the observer should not be able to write a rule that
silently never fires. (The one `scroll` listener this package does register is
`scrollRestoration`'s, below, and it answers a different kind of question — an
offset, which no observer reports.)

**`scrolledChipRow`** is a strip of the host's own chips that appears under the
header off the same fact, on coarse pointers only. It lies over the page and
takes no room in it: the content stands where it would with no strip at all,
whether the strip appears, hides, is filled late, or is absent on a route. There
is nothing for a host to reserve. Near the top of the page the strip covers the
first lines of the content, which are readable again at the top, where it hides.
A `z-index` for it belongs on `[data-testid="public-shell-chip-anchor"]`.

### `scrollRestoration` — where a route lands (both shells, ON by default)

```tsx
<PublicShell nav={nav} />                          {/* the top on a PUSH, your place back on a POP */}
<PublicShell nav={nav} scrollRestoration={false} /> {/* the host places its own pages */}
```

A single-page app changes the address without loading a document, so nothing
moves the viewport. Left alone, a card tapped two thousand pixels down a feed
opens a listing page already scrolled past its own photographs — reported as
"the page opens at the bottom" — and the way back is no better, because the
browser's own restoration fires against a document the app has not finished
rendering. The chromes own the `<Outlet/>`, so the chromes own this:

| Navigation | What the shell does |
|---|---|
| PUSH to another **path** | lands at the top |
| POP (Back/Forward) | restores the offset that history entry was left at |
| a **hash** (`#terms`) | scrolls to the target; nothing is reset over it |
| the same path, a different **query** (a chip, a tab, `?step=`) | nothing moves |
| REPLACE | nothing moves — an address corrected under a standing screen |

The query row is why this is not react-router's `<ScrollRestoration/>`: that
component resets on every PUSH unless each individual `<Link>` and `navigate()`
passes `preventScrollReset`, so one forgotten call site throws a filtering
reader back to the top of the results. Here the rule is read off the address,
and there is nothing per call site to forget.

A page that comes back shorter than its offset (a feed that fetches comes back
as a skeleton) is put as far down as it goes and follows its own growth for up
to 5 seconds. A wheel, a touch that moves, a key, the focus of a field, or any
other move of the page ends the wait, and the page is left where it is. Offsets
live in memory, so a reload starts at the top.

`scrollRestoration={false}` hands the viewport back whole, including
`history.scrollRestoration` — which the shell otherwise takes for as long as it
is mounted. That is the opt-out for a host mounting react-router's own
component; the two must not both run. A host arranging its own chrome around an
`<Outlet/>` can state the same rule instead of inventing a fifth version of it:

```tsx
import { useRouteScrollReset } from "@stapel/shell-react/default";
function MyChrome() {
  useRouteScrollReset(true);
  return <Outlet />;
}
```

It reads and writes `window`, because both shells scroll the document (a
`minHeight`, never a `height` with an `overflow`). A chrome with an inner
scrollport would have to move the hook onto that element.

### Dock geometry — aligning a host's own sticky chrome

```tsx
import { DOCK_CLEARANCE, dockRenders } from "@stapel/shell-react/default";

const floats = dockRenders(nav); // same predicate <NavDock> renders against
<div style={floats ? { paddingBottom: DOCK_CLEARANCE } : undefined}>
  {/* a host's own sticky bar, aligned to the island's own inset */}
</div>;
```

`<PublicShell/>`/`<AppShell/>` already reserve `DOCK_CLEARANCE` at the foot of
the page for you (`phoneChrome="dock"`) — these exports are for a host that
draws a SECOND sticky surface (a checkout bar, a "call" CTA) that has to sit
above the floating island rather than under it, and needs to ask the same
question the shell already answers internally:

| Export | Signature | Answers |
|---|---|---|
| `DOCK_HEIGHT` | `number` | the island's own height in px, before insets |
| `DOCK_CLEARANCE` | `string` (a `calc()`) | the island's height + insets + `env(safe-area-inset-bottom)` — what to reserve under the last row |
| `dockEntries(nav, max?)` | `(nav: ResolvedNavEntry[], max?: number) => ResolvedNavEntry[]` | which entries the dock would draw |
| `dockRenders(nav, max?)` | `(nav: ResolvedNavEntry[], max?: number) => boolean` | will `<NavDock>` draw an island at all for this nav — `false` below two destinations |

`dockRenders` is the exact predicate `<NavDock>` renders against (an island
holding one link is a button that has been given a bar to sit in, not
navigation) — it used to be internal, which meant a host aligning a sticky bar
with the island had to assume the island exists. A one-entry manifest proved
otherwise: nothing floats, so nothing should be reserved for it either. Call
`dockRenders` with the same `nav`/`max` a `<NavDock>` or `<PublicShell dock>`
nearby is given, and the two will always agree.

### `navBadges` — counts on nav destinations (both shells)

```tsx
<PublicShell nav={nav} navBadges={{ "chat.conversations": unreadTotal }} />
<AppShell    nav={nav} navBadges={{ "chat.conversations": unreadTotal }} />
```

A `Record<navEntryId, number>` rendered **wherever that entry renders** — the
dock's item, the `Sider`/sheet's `Menu` row, the storefront top bar's tab —
with the number on a badge for the eye and folded into the row's accessible
name (`"Messages, 3 unread"`) for a screen reader. Absent or `0` draws nothing:
a zero badge is a mark that says nothing is happening.

It is the runtime channel over the static manifest. A manifest is baked at
build time and says which destinations exist; how many of anything is waiting
behind one is a fact only the module owning that thing can answer, and a shell
that fetched it would be reading state for modules it must not depend on — so
it arrives as data addressed by the id the manifest already gave the entry.

`<PublicShell/>`'s older `dockBadges` still works and is still dock-only; where
both name the same entry the narrower input wins for the dock. New code passes
`navBadges`.

### `slots` — named regions both chromes render

```tsx
<AppShell nav={nav} slots={{ "topbar.end": <NotificationBell onOpen={openFeed} /> }} />
<PublicShell nav={nav} slots={{ "topbar.center": <SearchBox />, footer: <Legal /> }} />
```

A `Partial<Record<ShellSlotId, ReactNode>>`, keyed by `@stapel/core`'s
`SHELL_SLOT_IDS` — the same vocabulary a pair's `navEmbeds` declare against,
so a scaffold can fill a chrome straight from the installed pairs' manifests.

`<AppShell/>` renders `topbar.start` (after the brand), `topbar.center` (the
middle of the bar), `topbar.end` (before `headerExtra`), `sidenav.head` (above
the menu in the `Sider`), `sidenav.foot` (above the theme switch in the
`Sider`) and `sheet.foot` (above the theme switch in the phone sheet). Each
filled slot gets a `data-testid="app-shell-slot-<slotId>"` wrapper; an
unfilled slot renders nothing.

`<PublicShell/>` maps slots onto its existing props: `topbar.start` → `brand`,
`topbar.center` → `searchSlot`, `topbar.end` → `accountSlot`, `browsebar` →
`categorySlot`, `footer` → `footer`. The explicit prop wins when both are
given. `bottombar` is reserved for the dock and not rendered yet.

The template table — which chrome renders which slots — is the root export
`SHELL_TEMPLATES` (pure data) and the published
`@stapel/shell-react/shell-templates.json`; a test holds the two equal.

| Template | Chrome | Slots | Exclusive (capacity one) | Status |
|---|---|---|---|---|
| `topbar-sidenav` | `AppShell` | `topbar.start`, `topbar.center`, `topbar.end`, `sidenav.head`, `sidenav.foot`, `sheet.foot` | `topbar.center` | shipped |
| `topbar-only` | `PublicShell` | `topbar.start`, `topbar.center`, `topbar.end`, `browsebar`, `footer`, `bottombar` | `topbar.center`, `browsebar`, `footer` | shipped |
| `sidenav-only` | — | `sidenav.head`, `sidenav.foot`, `sheet.foot`, `page.actions` | — | queued |

## `<ThemeModeControl/>` (`/theme` subpath — plain DOM, no antd, no CSS file)

```tsx
import { ThemeModeControl, useThemePreference } from "@stapel/shell-react/theme";

// `preference` is whatever the host treats as the source of truth — a
// profile field, a store, local state.
useThemePreference(preference);

// The default: one 36px icon button for a header, cycling light → dark →
// system on click.
<ThemeModeControl value={preference} onChange={save} />;

// The three-label segmented control, for an appearance screen.
<ThemeModeControl variant="settings" value={preference} onChange={save} />;
```

Three states, not two: **light**, **dark**, and **follow the system** (sun /
moon / half-disc, the Django-admin idiom). `system` is a rule, not a colour —
it resolves to one of the other two and keeps resolving — so the choice stays
tellable apart from the colour it lands on, and the half-disc's accessible name
names that resolution (`"Match system (Dark)"`). Buttons and inline
`currentColor` SVG, coloured through `--stapel-*` custom properties with
fallbacks, so a Tailwind host with no antd and no `tokens.css` renders it
correctly too.

### `variant` — `"compact"` (default) or `"settings"`

| | `compact` (default) | `settings` |
| --- | --- | --- |
| Shape | one icon button, 36px | segmented track, three 44px named segments |
| Interaction | click cycles light → dark → system | ARIA radio group: one tab stop, arrow keys move the choice |
| Reads its value from | its accessible name | the marked, filled segment |
| For | a header | an appearance screen |

`compact`'s accessible name is its whole readout, so it carries **both** where
the choice stands and where the next press lands — `"Appearance: Dark. Switch
to Match system"` — composed from `labels.cycle`, a template over `{current}`
and `{next}` that a translator writes in their own word order (`shell.theme.cycle`
in the `en`/`ru`/`es` catalogues this package ships). It is a plain `<button>`,
not `role="switch"`: a switch promises two states and this cycles three. Neither
variant renders a tooltip; `tooltip` opts one in for a pointer-only host.

**This was the default's shape as of 0.14.0, and it changed a look.** Before it,
the default was the segmented control — which the shells mount in their header
chrome, so a ~310px three-label appearance SETTING stood in the first row of
every desktop page and hosts answered by switching the chrome's switch off and
rebuilding a home for it. Pass `variant="settings"` wherever you want the old
control back; the placements the shells use have not moved.

`applyThemePreference()` is the single writer: it stamps `data-theme` (the
canon `@stapel/tokens-antd`'s `resolveThemeMode()` reads), the Tailwind `dark`
class (`darkClasses: []` opts out) and `color-scheme` in one call, so a host
cannot end up half themed. It never touches the backend — persisting the
choice is the host's, through whatever profile client it already owns.
`THEME_PREFERENCE_STORAGE_KEY` is published for the host's pre-paint boot
script, which runs before any bundle and so cannot import this module.

## `<ShellThemeControl/>` (`/theme` and `/default` subpaths — the switch as chrome)

```tsx
import { ShellThemeControl } from "@stapel/shell-react/theme"; // or /default — same component

// Nothing to wire: it reads the cached preference, applies it, follows the
// OS while the choice is "match system", and writes the choice back.
<ShellThemeControl />;
```

`ThemeModeControl` above is prop-driven on purpose — a host that keeps the
preference in a profile field owns the value. That contract is wrong for
CHROME, which cannot ask its host for a value the host has no reason to hold,
so this wrapper owns the state and takes its labels from the `shell.theme.*`
keys through core's `useT()` (it therefore needs an `<I18nProvider>`; the bare
control does not).

**`<AppShell/>` and `<PublicShell/>` render it by default** — foot of the
`Sider` and end of the header's account area on a desktop, foot of the nav
sheet on a phone, and since 0.14.0 in its **compact** shape (the slots are
unchanged; `<ShellThemeControl variant="settings"/>` is a single import for a
host's own appearance screen) — because a mechanism with no place is a
mechanism nobody has:
every token file in the fleet compiles a `[data-theme="dark"]` block and no
deployment could reach it. `themeControl={false}` opts out, for a host whose own
settings screen owns the choice. It is not a substitute for the pre-paint boot
script: the wrapper applies nothing until its (async) cached read resolves, so
the first paint is still the boot script's to get right.
