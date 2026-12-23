---
"@stapel/shell-react": minor
---

Closes several dead ends in the navigation: a guest's phone with no menu at all, sections whose own page had no link, submenu pages missing from the dock chrome, and a sign-in button that forgot where the visitor was.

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
