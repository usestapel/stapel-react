---
"@stapel/image": minor
---

Upgrade: an avatar made from a picture with transparency is a **PNG** and keeps it; it was a JPEG on white. If your upload names the file `.jpg` or accepts only `image/jpeg`, name it by `blob.type`, or pass `avatar={{ background: "#ffffff" }}` (`renderAvatar(source, edit, { background: "#ffffff" })`) to get the JPEG on white. Opaque pictures and JPEG sources give a JPEG as before. If you translate the editor into a language of your own, add `image.editor.loadFailed.unsupported`, `image.editor.loadFailed.damaged`, `image.editor.pickAnother` and `image.editor.useOriginal`; until then they show in English.

**What comes out of the core.**

- `renderAvatar`: a PNG when the crop has transparency. A PNG meets `maxBytes` by getting smaller, so a detailed one can come out under `size`. New option `background`: a CSS colour under the picture, and always a JPEG.
- `renderEdit`: transparency is judged by the pixels and not by the file's declared type. A transparent picture with a missing or wrong type (`application/octet-stream`, `image/jpeg`) comes out as a PNG; it was a JPEG with black in place of the transparency. In both functions a JPEG is recognised by its first bytes. A test of yours that feeds the editor a made-up "JPEG" under a mocked canvas needs real JPEG bytes at the start (`FF D8 FF`).
- Both functions, and the editor's canvas: a picture fills its output to the last row and column. One over 2048px whose sides do not scale to whole pixels left an edge row covered in part: a darker line in a JPEG (on white in an avatar), and in an opaque PNG or WebP a transparent one, which made the result a PNG of any size. Such a picture comes out as a JPEG within `keepUnderBytes`, without the line. The picture is stretched by less than a pixel for it. `pictureToOutput` has a scale for each side accordingly.
- `decodePicture`, `renderEdit` and `renderAvatar` reject with an `ImageDecodeError` for a source that does not decode: `reason` is `"unsupported"` with the `format` (`"HEIC"`, `"AVIF"`, `"TIFF"`, `"JPEG XL"`, `"JPEG 2000"`, `"PSD"`), or `"damaged"` (cut short, too large for the browser, or no picture). The browser's own error is its `cause`. A file that cannot be read (moved, changed, a cloud file out of reach) rejects with the browser's `NotReadableError` itself.

**What changes on screen in `<ImageEditor>`.**

- A picture that does not open: the message says whether the browser cannot show this format or the file is damaged, too large or not a picture; for a file that cannot be read it stays the general one. The optional `onPickAnother(file)` adds "Choose another picture" with a file picker (give the picked file as `source` and drop your `initialEdit`; the focus goes to the editor, unless the person has moved it elsewhere), the optional `onUseOriginal(source)` adds "Use without editing". Without them the only button is Cancel, as before.
- An editor up to 480px wide: the bars' side padding is 4px (was 12) and the options of the aspect and mode switches have 8px at the sides. Up to 360px the words of Cancel, Done and the mode switch stand without their icons and with less padding. The toolbars fit from 320px in English, Russian and Spanish; a longer translation is cut inside its option.
- Under a coarse pointer every control is at least 44px, tablets included, and the zoom slider takes a finger 22px above and below its rail.
- In a parent that takes its width from the editor (a flex row with no width of its own) the editor is 390px wide, or as wide as the parent offers, but asks for no less than 320px or, on a narrower screen, the screen less 32px; it was as wide as its longest toolbar, about 350px in English.
- With a mouse in an editor over 480px wide nothing changes.

New analytics names: `image_editor.source.another_picked` and `image_editor.source.original_used`.
