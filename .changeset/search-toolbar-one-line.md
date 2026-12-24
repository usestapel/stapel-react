---
"@stapel/search-react": minor
---

Upgrade: nothing to change in code. Where the count, the controls and `toolbarLead` do not fit on one line with the view names, the wide results toolbar of `<SearchResultsPane/>` draws each view as its `icon`, with its name as the option's `aria-label`; a test or a style that reads the visible names in the toolbar should allow for that.

`<SearchResultsPane/>`: the wide results toolbar draws the view switch as glyphs before it takes a second line. A row too wide even then wraps, and the count is shown in full.

Known limits: measured in desktop Chrome only. Safari, Firefox and real devices are not verified. A toolbar control that changes width with no render of the pane and no resize of the row's own boxes is picked up at the next one.
