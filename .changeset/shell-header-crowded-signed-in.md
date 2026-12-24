---
"@stapel/shell-react": patch
---

`<PublicShell/>`: the crowded header settles whatever transitions a host's links have.

Upgrade: nothing to change, and no header that fits is drawn differently. `--stapel-header-search-min` is the width of the whole `searchSlot`, including a button or a menu in it, and the README says so. If the text input itself is too narrow, raise the property by the width of what stands beside it.

- A host rule on `[data-crowded="true"]` that changes widths through a CSS transition is measured at its end value. Measured midway, it made the header alternate between its two forms without end.
- A header that changes form while the window is resized raises no "ResizeObserver loop completed with undelivered notifications" error.

Known limits: measured in desktop Chrome only, on a page outside this repository; the package has no browser test. Safari, Firefox, server rendering and real devices are not verified. A host transition declared `!important` with a stronger selector, and a width run by a CSS animation, are measured as they stand. A width that changes with `[data-crowded]` is drawn at its end value at once, without its transition. A change of `--stapel-header-search-min` alone is picked up at the next render or resize.
