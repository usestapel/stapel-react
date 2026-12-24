---
"@stapel/listings-react": minor
---

The default look of the grid card changes. `<ListingCard>` below 560px of its own width has no outline and no fill: the photograph has rounded corners on all four sides and the text sits on the page under it. The price leads at 20px with figures of one width, the title is 15px, the specs and the place are 13px. The photograph is square on a card under 240px wide and 4:3 on a wider one; it grows slightly under a hovering pointer, the focus ring goes round the whole card, and the heart pops when a press fills it. All of that movement is off under `prefers-reduced-motion`. The card's list-row arrangement and `<ListingSerpCard>` look as they did.

A host restyles the tile with custom properties on any ancestor, no `!important` needed: `--stapel-listing-card-price-size`, `--stapel-listing-card-title-size`, `--stapel-listing-card-meta-size`, `--stapel-listing-card-photo-radius`, `--stapel-listing-card-photo-ratio`, `--stapel-listing-card-photo-zoom`. A host stylesheet that reached for the card's outline or its text padding should be checked against the new look. The `.stapel-listing-card-q` wrapper is the card's outer element, around `[data-testid="listings-card"]`; a host selector that looks for it inside the card needs the same check.

`<ListingBoardPane>` and `<FavoritesPane>` draw card-shaped placeholders in the cards' own columns while they load, announced once as one busy status. `ListingCardSkeleton` is exported for a container that lays out its own grid.
