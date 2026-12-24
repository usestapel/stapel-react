---
"@stapel/categories-react": minor
---

Default skin: on a window narrower than 768px the breadcrumb bar is one line
that scrolls sideways, opens at the current category and gives every crumb link
a 44px tap target; the catalogue page has three type steps (title 28px, group
heading 22px, item 16px).

- Trail: `--stapel-categories-crumbs-tap` (44px), `-row` (the bar's height in
  the layout, 32px), `-gap` (space under it, 8px; inside a block rhythm the
  page's gap applies) and `-fade` (24px, `0px` turns the edge fade off).
- Type: `--stapel-categories-title-size`, `-group-size`, `-item-size`,
  `-title-line`, `-group-line`. They apply inside `<CatalogPage>`; heading
  levels are as they are.
- At every width the trail's `<nav>` is named (`categories.breadcrumbs.label`)
  and the current crumb carries `aria-current="page"`.

A host that makes this trail one line with its own CSS can drop those rules.

Known limits: not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own. Without `--stapel-text` or `mask-image` the trail scrolls without the faded edge.
