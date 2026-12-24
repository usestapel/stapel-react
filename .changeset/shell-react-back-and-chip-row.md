---
"@stapel/shell-react": minor
---

Back lands where the reader left the page, and the scrolled chip row does not move the content.

- **`scrollRestoration` / `useRouteScrollReset`.** The offset of a page is read while its own content is on screen. A shorter page that follows it, or a scroll whose event has not been dispatched yet, does not change it. A page that comes back shorter than its offset (a feed that fetches) follows its own growth for up to 5 seconds. The wait ends, and the page is left where it is, at a wheel, a touch that moves, a key (browser shortcuts aside), the focus of a field, or any other move of the page, the page's own scroll to an item included. While it lasts, the root element carries an inline `overflow-anchor: none`. No API change.
- **`scrolledChipRow` (`<PublicShell/>`).** The strip fades in over the page and takes no room in it. Content does not shift when the strip appears or hides, when its chips arrive late, or on a route without one. The hidden strip occupies nothing, so content under the header starts 17px higher with the default padding, where it stands without a strip. The strip's own position, size and look are the same.
- **What the strip covers.** While it shows near the top of the page it lies over the first lines of the content: with 32px chips on a 390px phone, up to 49px where the strip is pinned under the header and up to 33px where it scrolls with the page (`phoneChrome="drawer"`, `headerSticky={false}`). They are readable again at the top of the page, where the strip hides.
- **DOM.** `[data-testid="public-shell-chip-row"]` is wrapped in `[data-testid="public-shell-chip-anchor"]`, a box with no height that carries the pin and the `z-index`. The row keeps its class, test id and data attributes.

### Upgrade

A host that takes the chip row out of the flow itself can delete these declarations from its rule on `[data-testid="public-shell-chip-row"]`: `position: fixed`, `inset-block-start: var(--stapel-header-height)`, `inset-inline: 0`, `grid-template-rows: 1fr`, and a `transition` that leaves the height out. Left in place, they give the same picture and no gap. A `z-index` for the strip belongs on `[data-testid="public-shell-chip-anchor"]`; on the row it only orders the strip inside its own anchor. Rules for the row's paint (background, border, radius, shadow, inline margin) stay as they are.
