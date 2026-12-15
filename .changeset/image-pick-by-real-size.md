---
"@stapel/image": patch
---

`<Image>` picks the variant by its real size. When the variants carry width and height, `chooseVariant` needs `(slot width × dpr, slot height × dpr)` and takes the smallest-area variant, across both branches, that the fit draws at no more than ×1.1: `cover` needs both sides to reach, `contain` one. The tier is no longer read as pixels along one branch: a slot that keeps the image aspect tied the limiting axis to `w`, so a 4:3 photo in a 320×240 box loaded the 480w rung (2.25× the pixels) where 240h fills it exactly, and portrait photos never used the `h` branch. A rung capped by the no-upscale rule is judged by what it is (a `1080h` rung of a 1200×900 photo is 1200×900). A ladder without dimensions keeps the tier math. The upgrade-only rule compares real area too, and never swaps to a variant with no more pixels on either side.
