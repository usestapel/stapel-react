---
"@stapel/categories-react": patch
---

Upgrade: below 768px the default of `--stapel-categories-crumbs-row` is one text
line (`1lh`). A host that relies on a 32px bar sets the property to `32px`.

`<CategoryBreadcrumbsBar>` below 768px is one text line tall. The 44px crumb
targets overhang the bar without adding to its height; they overhang above it by
more than below. The `<ol>` inside the `<nav>` is the element that scrolls. The
loading placeholder is as tall as the trail, and the faded edge does not depend
on the token sheet.

Known limits: measured in Chrome only. Safari, Firefox, server
rendering and real phones are not verified. The `lh` unit needs Chrome 109,
Safari 16.4 or Firefox 120; without it the bar is as tall as a target (44px).
The strip above the bar takes taps along its whole width, beside the crumbs too:
a control closer than 12px above it (default sizes, a 24px line) loses taps on
its bottom edge. Leave that gap or set `--stapel-categories-crumbs-row`.
