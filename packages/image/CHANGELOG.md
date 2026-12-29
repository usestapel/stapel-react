# @stapel/image

## 0.8.0

### Minor Changes

- 8d570cc: Upgrade: an avatar made from a picture with transparency is a **PNG** and keeps it; it was a JPEG on white. It can be several times larger than the JPEG was; the limits hold: the side is at most `size` (512 px by default) and the file at most `maxBytes` (300 KB by default), which a PNG meets by getting smaller. If your upload names the file `.jpg` or accepts only `image/jpeg`, name it by `blob.type`, or pass `avatar={{ background: "#ffffff" }}` (`renderAvatar(source, edit, { background: "#ffffff" })`) to get the JPEG on white. Opaque pictures and JPEG sources give a JPEG as before. If you translate the editor into a language of your own, add `image.editor.loadFailed.unsupported`, `image.editor.loadFailed.damaged`, `image.editor.pickAnother` and `image.editor.useOriginal`; until then they show in English.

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

### Patch Changes

- 1e7f6a1: `<ImagePager>` and `useImagePager`: a mouse that crosses two zones in two consecutive frames shows the picture of the zone it is over. The strip measures itself a frame after it moves; its report of the zone before could land together with the mouse's next move and win, and the pager stayed a zone behind until the mouse moved again. A report made before the last move was asked for is ignored. Everything else about hover, swipe, `index` and `onIndexChange` is unchanged. Not verified: Safari, Firefox and a real device.

## 0.7.1

### Patch Changes

- e8e1205: `<ImageCarousel>` and `useImageCarousel`: `onIndexChange`, the counter and `active` do not step back during quick flicks. A mouse drag that starts while the strip is settling from the one before reports nothing until its release, and then the picture the strip settles on. Three flicks 10 ms apart report 1, 2, 3; they reported 1, 2, 1, 3. A cancelled drag of that kind reports nothing, because the strip goes on to the picture already reported. A drag that starts at rest reports the pictures it passes, as before. Where the strip lands is unchanged.

  Known limits: during a drag that caught the strip while it was settling, the counter keeps that settling's target until the release, however far the strip is pulled; the optional dots (`selector`) follow the strip itself. Not verified: Safari, Firefox and a real touch device.

## 0.7.0

### Minor Changes

- d5ee22f: Upgrade: nothing to do; the `index` and `editor` entries are unchanged. The two new entries are opt-in, and `@stapel/image/gallery` needs `antd` and `@stapel/tokens-antd`, which stay optional peers.

  **Several pictures in one box.** `@stapel/image/gallery` adds two components over `<Image>`:

  - `<ImagePager>`: one picture fills the box. A mouse turns them by crossing equal zones and leaving puts the first one back (`hoverScrub`), a finger swipes, the dots are on by default (`selector`).
  - `<ImageCarousel>`: the edge of the next picture shows (`peek`, 14%). A finger scrolls it natively; a pressed mouse drags the strip one to one, and at the release it settles on the nearest picture, or on the next one after a flick (`mouseDrag`).

  Both take `images`, `alt`, `label`, and optionally `selector`, `counter`, `aspectRatio`, `fit`, `renderError`, `renderSlide`, `index` and `onIndexChange`. The slides' corner is `--stapel-image-gallery-radius`.

  `@stapel/image/gallery/core` carries the same behaviour without a component library: the gesture rules with their numbers, `useImagePager`, `useImageCarousel`, `useStripPosition`, and `useDragStep` for a strip that turns one picture at the release instead of following the mouse.

  Known limits: a pen is left to the browser, so a pen on a platform that does not pan with it cannot drag the carousel. The pager's scroll by a native swipe reports each picture it passes. Not verified: Safari, Firefox and a real touch device.

## 0.6.3

### Patch Changes

- **If your resolver returns different URLs on every call (per-request signatures, `meta.url` included), memoise it on the reference.** Such a `meta` now reads as a new picture each time: the placeholder shows and the image loads again, and if the parent re-renders faster than the load finishes, it never appears. Before, a same-tier URL change was ignored. The same reload happens once when refetched data re-signs every URL of the picture on screen.

  A mounted `<Image>` handed another picture now loads it, with no `key` needed. It used to keep the previous photo when the new one's pick was the same tier or smaller, and carried one picture's error state over to the next. The new picture's placeholder shows at once. The upgrade-only (no downgrade) rule now applies within one picture, recognised by an unchanged `meta.url` or a painted file that `meta` still lists.

## 0.6.2

### Patch Changes

- 6e95340: `<ImageEditor>` keyboard shortcuts (Escape, undo and redo) are live in the commit that shows the editor. The listener was attached in a passive effect, so a key pressed in the turn right after the editor appeared (a fast user, a loaded machine) was ignored; it is now attached in a layout effect.

## 0.6.1

### Patch Changes

- 21b2c92: `<Image>` picks the variant by its real size. When the variants carry width and height, `chooseVariant` needs `(slot width × dpr, slot height × dpr)` and takes the smallest-area variant, across both branches, that the fit draws at no more than ×1.1: `cover` needs both sides to reach, `contain` one. The tier is no longer read as pixels along one branch: a slot that keeps the image aspect tied the limiting axis to `w`, so a 4:3 photo in a 320×240 box loaded the 480w rung (2.25× the pixels) where 240h fills it exactly, and portrait photos never used the `h` branch. A rung capped by the no-upscale rule is judged by what it is (a `1080h` rung of a 1200×900 photo is 1200×900). A ladder without dimensions keeps the tier math. The upgrade-only rule compares real area too, and never swaps to a variant with no more pixels on either side.

## 0.6.0

### Minor Changes

- 9573b81: Avatar mode of the image editor. `<ImageEditor avatar>` locks a square crop drawn as a circle, adds a zoom slider and wheel zoom on the stage (the crop keeps its centre), keeps turns, flips, undo and redo, drops the drawing marks, and returns a square JPEG of `size` px (default 512, under 300 KiB) that is always re-encoded, never the source. The headless core exports the same pieces for hosts with their own skin: `avatarEditorOptions`, `avatarPolicy`, `renderAvatar`, `MIN_AVATAR_SIZE`, `cropAtZoom`, `cropZoom`, `MAX_CROP_ZOOM`, the `setZoom` action and the `shape` and `zoom` options of the editor state. New i18n key `image.editor.zoom` (en, ru, es).

  - Zoom is opt-in per editor: the new `zoom` option (default `false`, turned on by `avatarEditorOptions`) shows the slider and enables the wheel. A host that only sets `options.aspect` sees no new control on this minor bump; it can pass `zoom: true` to get zoom on any fixed-aspect crop.
  - Consecutive `setZoom` actions are one undo step (a slider drag, a wheel burst), so zooming never flushes the 50-step history; `newStep: true` starts a new step. Wheel zoom calls `preventDefault` only when it changes the zoom.
  - `renderAvatar` validates `size`, `quality` (in (0, 1]) and `maxBytes` and throws a `RangeError` otherwise. The result is under `maxBytes`: quality steps down to 0.5, then the picture shrinks by a fifth per step down to 16 px; only a cap a 16 px picture cannot meet returns the smallest try.

## 0.5.0

### Minor Changes

- 354852a: Image editor: `@stapel/image/editor` ships `<ImageEditor source onDone onCancel/>` (crop free or at a fixed aspect, quarter turns, flips, pencil / arrow / line / frame / text in the shared six-colour palette, undo/redo, reset; pointer and keyboard; phone and desktop; token-driven chrome, en/ru/es copy, an analytics event on every control), and `@stapel/image/editor/core` the headless model, reducer, `stapel.image-edit` v1 reader/writer and canvas `renderEdit(source, edit)`. The format is the one the stapel-kmp editor writes; its fixtures are replayed in tests. `antd`, `@stapel/core` and `@stapel/tokens-antd` become optional peers used only by the editor entry; the main entry is unchanged.

## 0.4.2

### Patch Changes

- db67604: A loaded image is never invisible for want of a frame callback.

  `<Image>` rendered the decoded `<img>` at `opacity: 0` and flipped it to 1
  inside a `requestAnimationFrame` callback — one frame at zero, so the blur-up →
  sharp transition has something to transition from. That reasoning holds only in
  a tab somebody is looking at. A browser **suspends rAF in a backgrounded or
  occluded tab**, so the callback never ran, and every image on the page sat at
  `opacity: 0`: fetched, decoded, correct, invisible. It healed the instant the
  tab was focused, which is what made it expensive — it is not reproducible while
  you are watching, and it is the ONLY state a prerender, link preview,
  thumbnailer or screenshot runner ever sees. It cost two agents a wrong
  conclusion in one night ("photos do not load") before it was caught.

  The fade is now an enhancement instead of a gate. The reveal has three states —
  `pending` (the one frame at zero a CSS transition needs), `fade`, and `instant`
  — and it reaches a visible one by three routes: the frame callback (a live tab,
  unchanged: 200ms opacity transition after one painted frame at zero), an
  immediate flip when there is no frame loop to ride at all (`document.hidden`,
  or no `requestAnimationFrame`), and a 100ms timer for the frame that never
  comes — a tab backgrounded between the paint and the next frame, a throttled
  headless runner. A reveal that did not come from a frame callback also drops
  the transition, so a runner that never paints cannot capture a half-faded
  image.

  `useImageSlot` carried the same defect on its `settleMs: 0` path: the
  ResizeObserver burst was coalesced with `requestAnimationFrame`, so in a hidden
  tab no size was ever committed, no variant was ever chosen and nothing rendered
  at all. It coalesces on a zero-delay timer now — same collapse of the burst, no
  dependency on a frame.

## 0.4.1

### Patch Changes

- f9d8b66: Cap the element-width demo at the viewport — every container on the path to a frame now carries a definite width, so a percentage cap actually binds and a 640px rung no longer opens a 390px page to 664px — label the box width and the variant served in place with a legend above them, and give the reserved preview box a per-medium glyph instead of a blank rectangle.

## 0.4.0

### Minor Changes

- 80617e9: `StapelImage` can carry what the CDN measured, and the placeholder stops being one thing.

  stapel-cdn 0.16 produces a render-metadata snapshot in the same pass that stores
  the bytes — `kind`, `preview_kind`, `duration_ms`, `poster_url`, `meta_status`,
  `meta_reason` — and this package could express none of it. Five packages import
  this type, so the gap was fleet-wide by construction: `cdn-react` hardcoded
  `preview_b64: null` at the fleet's one boundary into `<Image>` because there was
  nowhere for the rest of the snapshot to go, and chat attachments had no
  renderer.

  The six fields are added as OPTIONAL, so every existing producer — a host's
  `resolveImage`, a `"link"` to somebody else's URL — keeps typechecking without
  writing `null` six times to say "I do not know".

  What reading them changes:

  - **The placeholder is branched on what it IS.** `filter: blur(12px)` used to be
    applied to whatever `preview_b64` held. For a `poster` that smears the one
    frame somebody chose; for a `waveform` it produces noise. Now `"blur"` blurs,
    `"poster"` is drawn sharp, and `"waveform"` is drawn whole (`contain`) —
    cropping an amplitude strip to fill a box removes the amplitudes.
  - **The box is reserved before the preview exists.** `preview_kind` is known
    while `preview_b64` is still `null`, which is the entire reason the contract
    separates them: a voice note carries no width and no height ever, so without a
    shape it collapsed to nothing and shoved the page down when its strip arrived.
    `PREVIEW_KIND_ASPECT` (new export) fixes a shape for `poster` and `waveform`
    and deliberately guesses nothing for `blur` — a still photograph can be any
    shape, and a wrong box has to jump twice.
  - **A time-based medium never loads its own bytes.** `<img src="clip.mp4">` is a
    broken image, not a video. With `kind`, a video shows its `poster_url` and an
    audio row shows its waveform; neither reaches for `url`.
  - **`preview_b64` is a stated trust boundary.** It goes straight into a `src`
    and `meta` is host-built as often as server-sent, so anything that is not a
    `data:image/` URI is refused rather than rendered.
  - **`loading="lazy"` by default** on the loaded variant, overridable through
    `imgProps` — the package that decides WHICH bytes an element needs now has an
    opinion on whether it needs them yet.

  BREAKING (pre-1.0, so minor): `RenderMetadata` is **removed**. It was a
  hand-written second spelling of a wire shape — unused by `<Image>`, stale since
  0.16, and disagreeing with `VariantMeta` about whether a tier is a string. The
  wire shape belongs to the pair that generates its types from the backend's own
  schema; this package declares only the renderer's contract.

  Also: the package finally has a **story**. `demo/Image.demo.tsx` draws six
  variants — element-width, fluid resize, the three preview kinds, the reserved
  box, a dead URL and a no-ladder link — and every rung of the demo ladder is a
  picture of its own tier, so the number visible in the frame is the file that was
  fetched. The subtlest runtime behaviour in the fleet was, until now, the only
  thing a visual review had nothing to open.

- 95e8eec: A small image asks for a small file. The slot is measured, not remembered.

  `useImageSlot` reported a per-axis HIGH-WATER MARK: the size only ever grew.
  The intent was right — never re-fetch a smaller variant for an image already
  on screen — but it was enforced one layer too early, and it cost three things.

  It stopped being a measurement: a page that lays out wide and settles narrow (a
  card grid before its container query resolves, a flex row before it wraps, a
  phone that starts in landscape) was measured WIDE once and frozen there, so a
  96px thumbnail asked for the tier a hero needs. The two axes were maxed
  independently, so `size` could describe a box that never existed — the widest
  width the element ever had beside the tallest height — and `chooseVariant`
  derives the limiting AXIS from that pair. And "never downgrade" is a statement
  about the NETWORK, true only once a larger variant is actually loaded and
  painted; before that, re-picking smaller is exactly right.

  So the rule moved to where it belongs — `<Image>`'s load effect, which knows
  what is on screen — and the hook now answers the question it is named for: how
  big is this element, right now. It stays cheap by coalescing a resize burst
  into one trailing measurement (`settleMs`, default 120, exposed as
  `<Image slotSettleMs>`), so a window-edge drag is one tier decision rather than
  forty. A zero-sided box is ignored rather than pinning an axis at 0 — the guard
  used `&&`, so a `200 x 0` pre-layout box got through.

  The load-layer guard compares TIERS, not pixel areas: `width`/`height` are
  `null` on every variant of a ladder whose resolver cannot read them, and an
  area comparison of `0 <= 0` is the bug 0.3.1 had to work around. An equal tier
  on a DIFFERENT branch is now allowed through — that is the slot's limiting axis
  having changed, not a downgrade.

  New: `useDevicePixelRatio()`, re-read when it changes. DPR is not a constant —
  browser zoom moves it, and so does dragging a window from a 1x monitor to a
  Retina one; read once at mount, the image stays visibly soft after the move.

## 0.3.1

### Patch Changes

- d778c54: An image no longer disappears when its caller re-renders while it loads.

  The load effect was keyed on the chosen variant OBJECT. `meta` is a value the
  host builds — `resolveImage: (ref) => ({ … })`, called in render, is the
  documented shape — so it had a new identity on every render, the effect
  restarted, and its cleanup cancelled the `decode()` already in flight. On any
  screen that re-renders while a photo loads (a listing page settling four
  queries) every attempt was cancelled by the next and nothing was ever
  committed: no image, no error box, an empty slot indefinitely. The load is now
  keyed on the variant URL, which is what the browser is actually fetching.

  Second fix in the same effect: the upgrade-only guard compared variant AREAS,
  and a resolver that honestly reports `width: null` on every variant made both
  sides `0`, so `0 <= 0` refused every upgrade for the component's whole life.
  Areas are now compared only when both are known.

## 0.3.0

### Minor Changes

- fca3942: A failed image load is not a successful one: `renderError` and an honest default

  `loader.onerror = commit`. One line, and it meant the component treated a load
  that never arrived exactly like a load that did: state flipped to "displayed",
  an `<img src>` went into the DOM pointed at a url the browser had already
  refused, and the page drew the native broken-image rendering — a torn-page
  glyph sized to the slot, the alt string in the browser's own font, inside a
  container the design system otherwise controls completely. There was no error
  arm at all, so a caller could not say anything else either.

  A failed variant now lands in an error state:

  - **the default** is a neutral placeholder — a sunken box using token roles
    (`--stapel-surface-sunken` / `--stapel-text-muted`, referenced as CSS
    variables so the package keeps its zero runtime dependencies), an inline
    broken-image glyph in `currentColor`, and the `alt` text the caller already
    wrote, announced as `role="img"` with `aria-label={alt}`;
  - **`renderError({ alt, meta, url })`** replaces it wholesale for a host with
    its own missing-media treatment.

  Two rules the tests pin, because both are ways this could have been wrong:

  1. **A failed UPGRADE is not an error.** If a tier is already on screen and a
     bigger one fails, the person keeps looking at the image — the error state is
     only for a slot that has nothing in it.
  2. **A later success clears it.** A re-measure that picks a variant which does
     load replaces the placeholder with the image.

  `decode()`'s rejection is now treated as the failure it reports (an
  `EncodingError`, or the load failure itself) rather than being swallowed into
  the success path; the no-`decode` branch uses `onload` / `onerror` the same way.

## 0.2.0

### Minor Changes

- 991d00e: `<Image>` now consumes a source-agnostic `StapelImage` (`stapel_core.media`) and degrades gracefully.

  - New `StapelImage` type: a superset of `RenderMetadata` with a `source` tag (`cdn`/`file`/`link`) and an always-present top-level `url`. `<Image meta={...}>` renders the variant ladder when present, and **degrades to the single `url` + `aspect` + blur-up** when there is no ladder (a `"link"` / external OAuth avatar / unprocessed file) — so the same component renders ANY image whether or not a CDN is wired.
  - `VariantMeta.tier` is now a **string** on the wire (a decimal px string like `"320"`, or `"original"`), matching the backend's dataclass-declared contract; `numericTier()` is exported for parsing. Tier-picking math is unchanged.
  - `chooseVariant` accepts any `{ variants, square? }`, so both `RenderMetadata` and `StapelImage` feed it.

  Pairs with the `avatar_image` denormalization landing in stapel-profiles / stapel-core (`media.image(source, ref)`), which routes a cdn ref to the CDN provider regardless of the deployment's default media backend — the fix for the empty-ladder gap where a pil-default deployment described cdn-uploaded avatars with the wrong provider.

## 0.1.0

### Minor Changes

- 3a8846a: New package: image rendering over the stapel-cdn variant ladder (§61,
  docs/pending/images-and-cdn.md). Pure tier/branch math — `pickTier` (smallest
  tier with needed ≤ T×1.1), `limitingAxis` (cover/contain limiting side from
  image×slot aspect), `chooseVariant` (+DPR, original fallback past the
  ladder); `useImageSlot` (ResizeObserver, per-axis high-water mark, SSR-safe);
  `<Image>` with aspect-ratio from metadata, blur-up from `preview_b64`, and
  upgrade-only tier fetching with swap-after-decode. Types `RenderMetadata` /
  `VariantMeta` mirror the cdn.describe snapshot.
