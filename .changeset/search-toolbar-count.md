---
"@stapel/search-react": patch
---

The results toolbar never cuts the result count. When the count and the controls
do not fit on one line, the controls take the next one, 8px below. The row holds
the room of a five-digit count while the results load, so the number landing
does not move the controls or change the row's height.
