---
"@stapel/search-react": minor
---

The default look of the results pane changes in two states, loading and empty. The error state, the loaded results and a refetch over rows already on screen are unchanged.

**Loading.** `<SearchResultsPane>` and `<SearchPage>` draw placeholders in the results' own grid or list, with the same columns and gaps. Their number is `limit` when it is set, at most 20, and 20 otherwise. In a grid the built-in placeholder has the generic card's shape. In a list it is a compact row, a photo beside three lines, and is shorter than the generic card on wide screens. The region is one busy status, the placeholders are inert and hidden from assistive technology, and they pulse only without `prefers-reduced-motion`. The compact header reserves the count's line while the first answer loads. Under forced colours the placeholders are outlined.

New slot `renderCardSkeleton?: (layout: "grid" | "list") => ReactNode` on both components: the placeholder for a host's own `renderCard`, called once per cell. A host that passes `renderCard` should pass it too, for example `<ListingCardSkeleton>` from `@stapel/listings-react/default`. Under `renderResults` the slot is ignored and the pane loads as text bars.

**Empty.** A line drawing, the headline, one line of advice and the exits that apply, centred, the first as the accent button: clear all filters (or drop the only one), widen the radius, search anywhere, go up a level, search the whole catalogue, clear the query, then each filter by name when there are several. The catalogue and query exits are new. "Clear all filters (N)" appears when two or more filters are applied, and N counts filter values and ranges only: the button keeps the query, the place and the category. A long filter name wraps inside its button. Pressing an exit moves focus to the results heading.

`useSearchState()` gains `canClearText` and `canClearCategory`. They are false where `defaultQ` or `defaultCategory` supplies the value, and the matching exit is not drawn there. Code that builds a `SearchStateBag` by hand, such as a typed test mock, must add both fields.

`<SearchPage renderEmptyExits>` renders the host's node in the empty state, between the advice and the built-in exits.

New slot `renderEmpty?: (context: { exits: ReactNode; query: string }) => ReactNode` on both components replaces the whole built-in empty state, and `renderEmptyExits` is ignored beside it.

**Column map.** A map of columns per breakpoint, such as `columns={{ phone: 1, tablet: 2, desktop: 3 }}`, now takes effect. Before, the pane declared the query container on the grid itself, which a container query cannot match, so `tablet` and `desktop` were compared with the nearest query container above the pane and did nothing where there was none. They are now compared with the width of a new wrapper around the grid (class `RESULTS_COLUMNS_BOX_CLASS`): a host that already passes a map can see its column counts change. A host selector that expects the grid as a direct child of its former parent needs checking. A host that applies `resultsColumnsCss` of a map to its own grid must put `RESULTS_COLUMNS_BOX_CLASS` on an element around that grid. With a number or without `columns` there is no wrapper.
