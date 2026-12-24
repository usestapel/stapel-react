---
"@stapel/shell-react": patch
---

Back lands where the reader left the page, and the scrolled chip row does not move the content.

- **`scrollRestoration` / `useRouteScrollReset`.** The offset of a page is read while its own content is on screen. A shorter page that follows it, or a scroll whose event has not been dispatched yet, does not change it. A page that comes back shorter than its offset (a feed that fetches) follows its own growth for up to 5 seconds. A wheel, a touch or any other move of the page ends the wait. No API change.
- **`scrolledChipRow` (`<PublicShell/>`).** The strip fades in over the page and takes no room in it. Content does not shift when the strip appears or hides, when its chips arrive late, or on a route without one. The hidden strip occupies nothing, so content under the header starts 17px higher with the default padding, where it stands without a strip. The strip's own position, size and look are the same.
- **DOM.** `[data-testid="public-shell-chip-row"]` is wrapped in `[data-testid="public-shell-chip-anchor"]`, a box with no height that carries the pin and the `z-index`. The row keeps its class, test id and data attributes.

### Upgrade

A host can drop its own rules that take the chip row out of the flow (`position: fixed`, `grid-template-rows: 1fr`, a transition without the height, a fixed height). Left in place, they give the same picture and no gap. A `z-index` set on the row goes on the anchor.
