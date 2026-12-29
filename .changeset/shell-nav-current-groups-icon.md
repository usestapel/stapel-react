---
"@stapel/core": minor
"@stapel/shell-react": minor
---

Upgrade: every host is affected without a code edit, one with its own chrome over `/headless` included: an entry is current on the pages beneath it too (`/orders/123` lights Orders), so reference screenshots may change. The way back is `"exact": true` on an entry, in `stapel.nav.json` or in its manifest; it is per entry, there is no single switch, and a section with an index child needs it on both.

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
