---
"@stapel/listings-react": patch
---

Photo strips on cards and on the listing page (`galleryLayout="strip"`) are
scrolled by the browser under a finger: the photograph follows it, a vertical
swipe scrolls the page and two fingers zoom it (`touch-action: manipulation`).
A slow drag settles on the nearer photograph; a flick moves one. A card strip
with nothing left to scroll passes the sideways pan to the rail around it, and
the lightbox stage allows pinch-zoom (`pan-y pinch-zoom`). A host needs no
`touch-action` override and no code that keeps touch events from the gallery.

The default skin raises no layer above page level, so a host overlay needs only
`z-index: 1`. The exceptions are the listing page's condensed header bar
(`z-index: 20`) and dialogs, popovers and toasts. A host `z-index` set only to
outbid the skin's photographs or rails can be `1`.
