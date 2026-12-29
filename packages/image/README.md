# @stapel/image

Image rendering over the stapel-cdn variant ladder: pure tier/branch math,
a slot-measurement hook, and a blur-up `<Image>` component.

Pairs with the stapel-cdn render-metadata snapshot (`cdn.describe(ref)` /
`stapel_core.media.describe(ref)`): an immutable `{mime, bytes, width, height,
aspect, preview_b64, square, variants[]}` object produced on ingest.

## The ladder

Default tiers `16, 32, 64, 120, 160, 240, 480, 560, 720, 1080`:

- **16 (micro)** — inlined as `preview_b64`, the blur-up placeholder;
- **32/64/120 (thumbnail)** — min-side resize, no w/h branches (`branch: null`),
  for fixed square-ish slots (avatars, grids);
- **160–1080 (preview)** — two branches per tier: `{T}w` (width == T) and
  `{T}h` (height == T), so the limiting axis of any slot is served without
  upscaling. Square images store one branch and set `square: true`.

## Pure math (`no DOM, no React`)

```ts
import { pickTier, limitingAxis, chooseVariant } from "@stapel/image";

pickTier(792, [560, 720, 1080]); // 720  — smallest T with needed ≤ T×1.1
pickTier(793, [560, 720, 1080]); // 1080
pickTier(616, [560, 720, 1080]); // 560

limitingAxis(0.75, 16 / 9, "cover"); // "w" — portrait in a wide slot

chooseVariant(
  { slotWidthCss: 640, slotHeightCss: 360, dpr: 2, imgAspect: meta.aspect, fit: "cover" },
  meta
); // → VariantMeta (falls back to "original" past the top of the ladder)
```

`neededPx` always includes DPR: a 400px CSS slot on a dpr=2 screen shops for
800 physical pixels.

## `useImageSlot()`

ResizeObserver measurement of the rendered slot. SSR-safe (`size` is
`undefined` until mounted). The reported size is a per-axis high-water mark —
it only grows, so resize jitter or a transient shrink never re-picks a
smaller, already-loaded tier.

## `<Image>`

```tsx
import { Image } from "@stapel/image";

<Image meta={attachment.render_meta} alt={attachment.name} fit="cover" />
```

1. `aspect-ratio` from metadata lands on the container before any measurement
   — zero layout shift, zero network.
2. The 16px `preview_b64` renders instantly underneath (blur-up).
3. The measured slot picks `(branch, tier)` via `chooseVariant`.
4. Upgrades only: a bigger pick loads off-DOM and swaps after `decode()`;
   an equal-or-smaller pick is ignored — never a blank frame, never a
   visual downgrade.
   The rule holds within one picture, recognised by `meta.url` or by a file
   `meta` still lists. Handed another one, a mounted `<Image>` starts over from
   that picture's placeholder — no `key` needed. A resolver whose URLs change
   on every call (per-request signatures) reads as a new picture each time, so
   memoise it on the reference.
5. The decoded image fades in over the blur — an ENHANCEMENT, never a gate.
   Where there are no frames to spend (a backgrounded or occluded tab, a
   prerender, a screenshot runner) it is shown at once and without the
   transition, so a loaded image is never invisible for want of a frame
   callback.

`fit` defaults to `"cover"`; `alt` is required.

### When the variant will not load

A dead CDN url, a pruned variant, an expired signature — the load fails, and
that is not a load. `<Image>` renders a neutral placeholder instead: a sunken
box (token roles, so it follows the host's theme), a broken-image glyph and the
`alt` text, announced as `role="img"` with `aria-label={alt}`. Never a broken
`<img>`, whose native rendering is the browser's own torn-page icon, and never
an empty slot, which reads as "there is nothing here" for something that IS
there and could not be fetched.

```tsx
<Image
  meta={attachment.render_meta}
  alt={attachment.name}
  renderError={({ alt, url }) => <MissingPhoto label={alt} src={url} />}
/>
```

A failed UPGRADE is not an error state: the tier already on screen stays, and
the next successful pick clears the placeholder.

## Several pictures in one box (`@stapel/image/gallery`)

Two variations over `<Image>`. Both take a list of `StapelImage`; both are a
native scroll-snap strip (`SkinCarousel` of `@stapel/tokens-antd/skin`), so a
finger scrolls them with the platform's own momentum and the arrow keys move
the focused strip.

```tsx
import { ImageCarousel, ImagePager } from "@stapel/image/gallery";

// A card: one picture fills the box, dots over its bottom edge.
<ImagePager
  images={post.photos}
  alt={({ number, total }) => t("post.photo", { number, total })}
  label={t("post.photos")}
/>;

// A post or a detail page: the edge of the next picture shows.
<ImageCarousel
  images={post.photos}
  alt={({ number, total }) => t("post.photo", { number, total })}
  label={t("post.photos")}
  counter={({ number, total }) => t("post.photo_of", { number, total })}
  onIndexChange={(index) => setShown(index)}
/>;
```

- **`<ImagePager>`**: the box is divided into as many equal zones as there are
  pictures, and a mouse shows the picture of the zone it is over; leaving puts
  the first one back. Only under `(hover: hover) and (pointer: fine)` and only
  for a `mouse` pointer; `hoverScrub={false}` turns it off.
- **`<ImageCarousel>`**: `peek` (default `"14%"`, any CSS length, or `false`) is
  what the neighbour keeps. A pressed mouse drags the strip one to one, up to
  its ends, and a release outside the box counts. The strip then settles on the
  nearest picture, or on the next one in the direction of a flick; the settling
  is a smooth scroll, or a jump under `prefers-reduced-motion`. A press that
  moved less than 5px is a click and opens a link in the slide; the click that
  ends a drag does not. `mouseDrag={false}` turns the drag off. `onIndexChange`
  and the counter follow a drag live; a settling is reported once, with the
  picture it goes to, and a drag that catches the strip while it settles reports
  only where it settles in turn. Three quick flicks report 1, 2, 3.

| Prop | Default | |
|---|---|---|
| `images`, `alt`, `label` | required | `alt` is a function of `{ number, total }`; `label` names the strip for a screen reader |
| `selector` | pager `true`, carousel `false` | the dots: an indicator, hidden from a screen reader |
| `counter` | `false` | `true` writes `3 / 16`; a function writes your words |
| `aspectRatio` | `"4 / 3"` | of the box |
| `fit`, `renderError` | `"cover"`, the placeholder | as on `<Image>` |
| `renderSlide` | the picture | `(picture, { image, alt, number, total })`: wrap the ready picture in a link, or draw your own slide |
| `index`, `onIndexChange` | uncontrolled | a CHANGE of `index` moves the strip (0-based); the person can move it on, and `onIndexChange` says where to |

One picture gets no dots, no counter, no neighbour and no gesture; an empty list
renders nothing. The slides' corner is `--stapel-image-gallery-radius` (default
`12px`). In a right-to-left box the first zone is the right one and a drag to
the right goes forward.

`@stapel/image/gallery/core` is the same behaviour without antd, for a host with
its own markup: the rules (`swipeStep`, `settleIndex`, `segmentIndex`, `nearestPhotoIndex` and
the `SWIPE_*` numbers) and the hooks (`useImagePager`, `useImageCarousel`,
`useStripPosition`, `useDragStep`). `useDragStep` is the drag of a strip that does
not follow the mouse: one picture at the release. `@stapel/tokens-antd` and `antd` are optional
peers, needed only by `@stapel/image/gallery` and `@stapel/image/editor`.

## The image editor (`@stapel/image/editor`)

Crop, quarter turns, flips and markup (pencil, arrow, line, frame, text) over
a pristine picture. The result is one `stapel.image-edit` v1 document plus the
picture rendered from it; the mobile editor in stapel-kmp reads and writes the
same document, and this package's tests replay its fixtures.

```tsx
import { ImageEditor, encodeImageEdit } from "@stapel/image/editor";

<ImageEditor
  source={file}
  initialEdit={previous}            // re-open: starts from the source, never a flattened copy
  options={{ aspect: 1, tools: [] }} // e.g. an avatar: fixed square, no drawing
  onDone={({ edit, blob, changed }) => upload(blob, encodeImageEdit(edit))}
  onCancel={close}
/>
```

- `@stapel/image/editor`: `<ImageEditor>` (antd skin; `antd`, `@stapel/core`
  and `@stapel/tokens-antd` are optional peers needed only here) plus the
  whole headless core, the copy keys and the analytics names.
- `@stapel/image/editor/core`: no React, no antd. The model and reducer with
  undo/redo, `encodeImageEdit` / `decodeImageEdit`, geometry, and
  `renderEdit(source, edit) -> Promise<Blob>` on a canvas (EXIF orientation
  honoured; 2048 px working copy; fitted to 1920 x 1080; JPEG 0.8 stepping
  down to stay under 1 MiB, PNG when the picture has transparency; an empty
  edit returns the source itself).
- Avatar: `<ImageEditor avatar>`, or `renderAvatar(source, edit)` without the
  skin, gives a square of 512 px under 300 KiB: a **PNG** when the crop has
  transparency, otherwise a JPEG, so name the file by `blob.type`.
  `avatar={{ background: "#fff" }}` puts a colour under the picture and always
  gives a JPEG.
- A source that does not decode: `decodePicture`, `renderEdit` and
  `renderAvatar` reject with an `ImageDecodeError`, whose `reason` is
  `"unsupported"` (with `format`: `"HEIC"`, `"AVIF"`, `"TIFF"` and a few more,
  told by the file's first bytes) or `"damaged"` (cut short, too large, or no
  picture). A file that cannot be read rejects with the browser's own error.
  `<ImageEditor>` says so in
  words and offers Cancel. Two optional props add a way on:
  `onPickAnother={(file) => { setSource(file); setPrevious(null); }}` shows a
  file picker (`previous` is the `initialEdit` of the picture that did not
  open and does not fit another one), and
  `onUseOriginal={(source) => upload(source)}` takes the file as it is; pass
  the second one only where your server accepts such a file.
- Phones: the toolbars fit from 320 px, and every control is at least 44 px for
  a coarse pointer.
- Copy: `registerImageEditorI18n(engine)` (English); `@stapel/image/i18n/ru`
  and `@stapel/image/i18n/es` for the other bundles. Without an engine the
  English floor is used.
- Analytics: every control emits an `image_editor.*` event through the
  `AnalyticsContext` of `@stapel/core`; silent without a provider.
- Keyboard: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo, Escape cancels.

The `index` entry imports neither the editor nor the gallery.
