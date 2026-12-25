---
"@stapel/image": minor
---

Upgrade: nothing to do; the `index` and `editor` entries are unchanged. The two new entries are opt-in, and `@stapel/image/gallery` needs `antd` and `@stapel/tokens-antd`, which stay optional peers.

**Several pictures in one box.** `@stapel/image/gallery` adds two components over `<Image>`:

- `<ImagePager>`: one picture fills the box. A mouse turns them by crossing equal zones and leaving puts the first one back (`hoverScrub`), a finger swipes, the dots are on by default (`selector`).
- `<ImageCarousel>`: the edge of the next picture shows (`peek`, 14%). A finger scrolls it natively; a pressed mouse drags the strip one to one, and at the release it settles on the nearest picture, or on the next one after a flick (`mouseDrag`).

Both take `images`, `alt`, `label`, and optionally `selector`, `counter`, `aspectRatio`, `fit`, `renderError`, `renderSlide`, `index` and `onIndexChange`. The slides' corner is `--stapel-image-gallery-radius`.

`@stapel/image/gallery/core` carries the same behaviour without a component library: the gesture rules with their numbers, `useImagePager`, `useImageCarousel`, `useStripPosition`, and `useDragStep` for a strip that turns one picture at the release instead of following the mouse.

Known limits: a pen is left to the browser, so a pen on a platform that does not pan with it cannot drag the carousel. The pager's scroll by a native swipe reports each picture it passes. Not verified: Safari, Firefox and a real touch device.
