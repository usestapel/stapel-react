---
"@stapel/image": patch
---

`<ImageCarousel>` and `useImageCarousel`: `onIndexChange`, the counter and `active` do not step back during quick flicks. A mouse drag that starts while the strip is settling from the one before reports nothing until its release, and then the picture the strip settles on. Three flicks 10 ms apart report 1, 2, 3; they reported 1, 2, 1, 3. A cancelled drag of that kind reports nothing, because the strip goes on to the picture already reported. A drag that starts at rest reports the pictures it passes, as before. Where the strip lands is unchanged.

Known limits: during a drag that caught the strip while it was settling, the counter keeps that settling's target until the release, however far the strip is pulled; the optional dots (`selector`) follow the strip itself. Not verified: Safari, Firefox and a real touch device.
