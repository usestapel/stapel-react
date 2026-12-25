---
"@stapel/image": minor
---

Upgrade: nothing to do; the `index` and `editor` entries are unchanged. The two new entries are opt-in, and `@stapel/image/gallery` needs `antd` and `@stapel/tokens-antd`, which stay optional peers.

**Several pictures in one box.** `@stapel/image/gallery` adds two components over `<Image>`:

- `<ImagePager>`: one picture fills the box. A mouse turns them by crossing equal zones and leaving puts the first one back (`hoverScrub`), a finger swipes, the dots are on by default (`selector`).
- `<ImageCarousel>`: the edge of the next picture shows (`peek`, 14%). A finger scrolls it natively; a mouse drag turns one picture at its release and the strip settles on it (`mouseDrag`).

Both take `images`, `alt`, `label`, and optionally `selector`, `counter`, `aspectRatio`, `fit`, `renderError`, `renderSlide`, `index` and `onIndexChange`. The slides' corner is `--stapel-image-gallery-radius`.

`@stapel/image/gallery/core` carries the same behaviour without a component library: the gesture rules with their numbers, `useImagePager`, `useImageCarousel`, `useStripPosition` and `useDragStep`.

Known limits: a mouse drag does not move the picture while the button is held, only at the release, and a release outside the box is not read; while a pager animates across several pictures, `onIndexChange` and the counter can briefly name the ones passed. Not verified: Safari, Firefox and a real touch device.
