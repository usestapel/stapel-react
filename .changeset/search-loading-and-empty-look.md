---
"@stapel/search-react": minor
---

The default look of the results pane changes in two states, loading and empty. The error state, the loaded results and a refetch over rows already on screen look as they did.

**Loading.** `<SearchResultsPane>` and `<SearchPage>` draw placeholders in the results' own grid or list, with the same columns and gaps, instead of a column of text bars. The number is the page size when `limit` is known, at most 20. The built-in placeholder has the generic card's shape: a photo and three lines, side by side in a list. The region is one busy status, the placeholders are inert and hidden from assistive technology, and their pulse runs only without `prefers-reduced-motion`. The compact header keeps the count's line while the count is on its way.

New slot `renderCardSkeleton?: (layout: "grid" | "list") => ReactNode` on both components: the placeholder for a host's own `renderCard`, called once per cell. A host that passes `renderCard` should pass it too, for example `<ListingCardSkeleton>` from `@stapel/listings-react/default`. A pane under `renderResults` still loads as text bars.

**Empty.** A line drawing, the headline, one line of advice and the exits that apply, centred, with the first as the accent button: clear all filters (or drop the only one), widen the radius, search anywhere, up a level, search the whole catalogue, clear the query, then each filter by name. The catalogue and query exits are new. "Clear all filters" appears from two filters up and counts filters only; it used to count the place and the category, which it does not clear.

`useSearchState()` gains `canClearText` and `canClearCategory`, false where `defaultQ` or `defaultCategory` would bring the value straight back; the two new exits are not drawn there.

`<SearchPage renderEmptyExits>` now reaches the results pane. The page accepted the prop and dropped it.
