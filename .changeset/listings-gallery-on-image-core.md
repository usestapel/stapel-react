---
"@stapel/listings-react": patch
---

Upgrade: needs `@stapel/image` 0.7.0 or newer. Nothing else to change.

The card's and the listing page's photo gestures are the hooks of `@stapel/image/gallery/core`. The markup, classes, test ids, custom properties and behaviour are the same, and every exported name stays (`swipeStep`, `segmentIndex`, `nearestPhotoIndex`, the `SWIPE_*` numbers, `useCardGallery`, `useGalleryPosition`, `CardGallery`, `GalleryPosition`).

Known limits: compared with the previous version in Chrome only.
