---
"@stapel/shell-react": minor
---

`PublicShell`: a header with more in it than fits keeps the brand whole and the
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
