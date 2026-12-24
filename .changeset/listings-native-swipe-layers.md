---
"@stapel/listings-react": minor
---

### Upgrade

1. The roots of `<ListingComposerPage/>` and `<MyListingsPane/>` are stacking contexts of their own (`isolation: isolate`). A host dropdown, popover or bar rendered inline inside either root is confined to that root's layer: its `z-index` no longer lifts it over what the host draws outside. Render it through a portal, or put the layer on an element around the page. The skin's own dialogs, popovers, dropdowns and toasts are portalled to the body and are not affected.
2. Under touch a slow drag settles on the nearest photograph, about half a slide, instead of turning at 30%; a flick still turns one. The 30% or flick threshold remains for a mouse drag, for a pen that does not scroll the strip, and in the full-screen viewer.
3. The listing page's `galleryLayout="strip"` no longer shows a scrollbar, on any device, and keeps an over-scroll to itself (`overscroll-behavior-x: contain`).

A host that overrode `touch-action` on these strips, or kept touch events from the gallery, can remove that code.

### What is new

Photo strips on cards and on the listing page (`galleryLayout="strip"`) are scrolled by the browser under a finger: the photograph follows it, a vertical swipe scrolls the page and two fingers zoom it (`touch-action: manipulation`). A card strip with nothing left to scroll passes the sideways pan to the rail around it, so a card inside a horizontal carousel no longer holds the gesture. The full-screen viewer's stage allows pinch-zoom (`pan-y pinch-zoom`).

The default skin raises no layer above page level, so a host overlay needs only `z-index: 1`. The exceptions are the listing page's condensed header bar (`z-index: 20`) and dialogs, popovers and toasts. A host `z-index` set only to outbid the skin's photographs or rails can be `1`.

### Known limits

- Verified in Chrome with touch emulation only, not on real iOS Safari or Android devices.
- Not verified: whether an over-scroll past a card's last photograph, with no rail around it, becomes the browser's "back" gesture.
