---
"@stapel/listings-react": minor
---

The listing page's one-column layout (`<ListingDetailPane layout="column"
galleryLayout="hero">`) shows the title and the price on the first screen. A
host sees two differences on a tablet or a small laptop:

- the large photo is at most 45% of the screen's height, never under 15rem, and
  is cropped to that box. Phones, the photo strip, the grid and
  `layout="split"` draw their photos as they are;
- the price is the largest text under the photo in both layouts, 28px on a phone
  to 34px on a desktop, with tabular figures. The title is 24px whatever
  `headingLevel` says, so a page that passes `headingLevel={1}` gets a smaller
  title.

Three custom properties tune it, set on `:root` or on any element around the
pane:

| Custom property | Default |
|---|---|
| `--stapel-listing-detail-hero-max` | `max(15rem, 45svh)`; `none` gives the whole 4:3 box |
| `--stapel-listing-detail-price-size` | `clamp(28px, 22px + 1.5vw, 34px)` |
| `--stapel-listing-detail-title-size` | `24px` |

The lightbox shows a photo whole at any proportions and inside the dialog, with
nothing to scroll. `<ListingPhoto>` takes
`fit="contain"` for that, and `<ListingHeroGallery>` takes `fitScreen` for the
cap. Both are optional.
