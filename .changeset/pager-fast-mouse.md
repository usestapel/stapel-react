---
"@stapel/image": patch
---

`<ImagePager>` and `useImagePager`: a mouse that crosses two zones in two consecutive frames shows the picture of the zone it is over. The strip measures itself a frame after it moves; its report of the zone before could land together with the mouse's next move and win, and the pager stayed a zone behind until the mouse moved again. A report made before the last move was asked for is ignored. Everything else about hover, swipe, `index` and `onIndexChange` is unchanged. Not verified: Safari, Firefox and a real device.
