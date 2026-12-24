---
"@stapel/search-react": patch
---

**Upgrade.** `toolbarSticky={false}` keeps the results toolbar in the flow also when `stickyToolbar` is set.

The results toolbar never cuts the result count. When the count and the controls
do not fit on one line, the controls take the next one, 8px below. The row holds
the room of a five-digit count while the results load, so the number landing
does not move the controls or change the row's height.

`toolbarSticky={false}` keeps the results toolbar in the flow in every case. A
`stickyToolbar` passed with it sets no pin, so the row does not stand over a
host's own bar at the same offset.

Known limits: not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own.
