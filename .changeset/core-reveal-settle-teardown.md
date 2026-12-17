---
"@stapel/core": patch
---

`revealField` no longer fires its settle check after the row has left the document. The 900 ms fallback timer and the follow-up check now stop when the revealed row is no longer connected (unmount, route change, test teardown), so nothing late reaches a scroller that is gone (`scroller.removeEventListener is not a function` after jsdom teardown). A row still in the page is corrected exactly as before.
