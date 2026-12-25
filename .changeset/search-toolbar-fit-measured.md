---
"@stapel/search-react": minor
---

Upgrade: in the wide results toolbar of `<SearchResultsPane/>`, a row that does not fit on one line now hides the visible "Sort" caption before it draws the views as glyphs, and does either only where that makes the row lower. The select keeps the word as its accessible name. A test or a style that reads the caption or the view names in the toolbar should allow for either being absent.

A row that stands as high without them keeps the caption and the view names. The decision is measured again when the language or the set of views changes. The glyphs and the captionless select have no hover hint.

Known limits: the glyphs and the captionless select have no hover hint. Heights are measured with a test page in desktop Chrome on macOS and in Chromium on Linux: two and three views, with and without the page-size select and `resultsAction`, at every viewport width from 1024 to 1300px. Safari, Firefox, real devices, right-to-left, a web font arriving late and a live host are not verified. A toolbar control that changes width with no render of the pane and no resize of the row's own boxes is picked up at the next one.
