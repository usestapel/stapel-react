# @stapel/cdn-react

## 0.11.4

### Patch Changes

- 2d2a3ef: Upgrade: `CdnErrorCode` gains two members, so a host's own exhaustive `Record<CdnErrorCode, …>` needs entries for them. Nothing else to change.

  The pair declares stapel-cdn `>=0.35 <0.39`. The requests it makes are the same from 0.35 to 0.38. The error catalog adds `error.503.video_not_processed` (the upload can be repeated) and `error.503.video_tool_unavailable` (the server cannot take videos), with English, Russian and Spanish texts.

  With stapel-cdn 0.38 a new video is private until a holder shows it: its links are signed and expire, so read them again instead of storing them.

- c0112ea: A video recording passed without a name is now named after what its container
  can hold. `video/webm` with H.264 or HEVC in its codecs, and `video/x-matroska`,
  are named `upload.mkv`: stapel-cdn 0.38.0 answers 400 to those codecs in a
  `.webm`. `video/webm` with VP8, VP9, AV1 or no codecs stays `upload.webm`.

  `video/quicktime` and `video/3gpp` blobs are now named `upload.mov` and
  `upload.3gp`; before, they got no extension and were refused.

## 0.11.3

### Patch Changes

- 95d24c8: Voice messages recorded in the browser are AAC in an MP4 file (`.m4a`) where the
  browser can write it, so they play on an iPhone and in other Apple players.
  Before, such a browser recorded WebM, which those players do not open. Messages
  already sent do not change.

  For a host: `RECORDING_CANDIDATES` now starts with
  `audio/mp4;codecs=mp4a.40.2`, and `pickRecordingType` returns it where the
  browser admits it, or where the browser cannot be asked. The uploaded file is
  named `.m4a` and typed `audio/mp4`, which the audio intake accepts. A host that
  reads that list gets the new order; a host that passes a list of accepted upload
  extensions of its own must have `.m4a` on it, or the recording is refused.

  Known limit: a browser with no AAC encoder, Firefox and some Chromium builds
  among them, still records WebM or Ogg, which Apple's players do not open.

## 0.11.2

### Patch Changes

- 90a8137: Upgrade: `CdnErrorCode` gains two members, so a host's own exhaustive `Record<CdnErrorCode, …>` needs entries for them. Nothing else to change.

  The pair declares stapel-cdn `>=0.35 <0.37`. Between 0.35 and 0.36 the endpoints and their bodies are the same; the error catalog adds `error.400.expected_account_invalid` and `error.409.account_mismatch`, with English, Russian and Spanish texts.

## 0.11.1

### Patch Changes

- 8f5a478: Links with other schemes are shown as text. Requires `@stapel/core` 0.39.0 or newer.

## 0.11.0

### Minor Changes

- c41a87b: Follow stapel-cdn 0.35.0 (pin moves from 0.33.1; contract range becomes `>=0.35 <0.36`).

  - New error keys with generated en texts and authored ru/es texts: `error.400.image_not_sanitizable` and `error.400.image_too_many_pixels` (params `width`, `height`, `max`) are terminal for that file (`fix_input`); `error.503.image_sanitizer_busy` is `retry` (the server sends `Retry-After`). `CDN_I18N_KEYS` gains `errorImageNotSanitizable`, `errorImageTooManyPixels` and `errorImageSanitizerBusy`. `error.503.image_decoder_unavailable` is now also answered when the sanitiser times out, with `Retry-After: 5`.
  - The image intake mirror accepts `.hif` beside `.heic` and `.heif`.
  - Behaviour change you will see from the backend: stored originals larger than 24 MP are downscaled, so `original_width` / `original_height` on an upload answer can be smaller than the uploaded file's.

## 0.10.0

### Minor Changes

- 40ddd65: `useUploadPreview` no longer hands every tile the lowest rung of the ladder. `thumbnailUrl` (and `url` when there is no local pick) is now the smallest variant that covers the tile at the device pixel ratio: `useUploadPreview(item, { tile, dpr })`, with `tile` defaulting to the 96 px grid cell and `dpr` to the window's. The preview also carries `image`, the uploaded row as a `StapelImage`, so a custom skin can draw `@stapel/image`'s `<Image>` sized to its own slot, as the bundled skins do through `<CdnThumbnail>`. New export `variantForTile(image, widthPx, heightPx)`. `smallestVariantUrl` is unchanged and stays the cheapest-byte answer.

## 0.9.1

### Patch Changes

- 53ed77d: Regenerated against stapel-cdn 0.32.0 (contract `>=0.32 <0.33`): the error catalog gains `error.403.delegation_scope` in en/ru/es, and `CDN_DEFAULT_LIMITS.video.extensions` mirrors the new `.3gp` and `.m4v` defaults, so a phone-camera clip is no longer refused before upload. Documents now download under their original name through the server's `Content-Disposition: attachment`; the attachment tile's download control sets no filename of its own.

## 0.9.0

### Minor Changes

- c98dc6e: `PHASE_KEYS` (upload phase → i18n key) is exported from the root for any skin; the default skin re-exports and reads it.

## 0.8.3

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.8.2

### Patch Changes

- 5992470: Docs teach code that lints and type-checks. listings-react README/MODULE.md: the composer's features wiring is `mapLoad(loadStateFromQuery(useCategoryFeatures(id)), (r) => r.features)` with `featuresError` spread only on failure (it was `features.data?.features ?? []`, which `stapel/no-flattened-load-state` rejects, and a MODULE.md snippet that did not type-check); MODULE.md states that `useCategoryFeatures` answers `CategoryFeaturesResult` (an object), not an array. categories-react README says the same. llms.txt (all three): query hooks carry their return type, and a new "Other hooks" section states each exported hook's call shape with its REQUIRED options (`useUploadQueue(...) — required { max; target }`).

## 0.8.1

### Patch Changes

- 1847758: listings-react: `@stapel/currencies-react` is now a required peer. The `/default` entry imports it statically, so declaring it optional let a host without it fail `vite build`. cdn-react / listings-react docs: `useUploadQueue` examples pass the required `target`, and the composer example reads `useCategoryFeatures(...).data?.features`.

## 0.8.0

### Minor Changes

- 3152054: cdn-react: an image upload target names its asset type (`{ kind: "image", assetType }`), and every upload hook and component takes its target explicitly. The generic intake used to store an untyped image under whatever type came first, so gallery photos could land as avatars and miss the per-type policies (sizes, watermark). Contract moves to stapel-cdn >=0.28, which refuses an untyped image with `error.400.image_type_required` (localized in ru/es).

  chat-react: `useCdnAttachmentUpload({ imageAssetType })` stores pictures and GIFs as `chat` by default (`DEFAULT_CHAT_IMAGE_ASSET_TYPE`); the type must be in the deployment's `ASSET_TYPES`. Requires @stapel/cdn-react >=0.8.0.

## 0.7.1

### Patch Changes

- 844bf32: Regenerated against stapel-cdn 0.27.0 (contract `>=0.27 <0.28`): the wire gains the original-image and signed-media paths and `error.404.media_not_found`. Additive; no public type changes shape.

## 0.7.0

### Minor Changes

- A video's renditions are null until they exist.

  stapel-cdn 0.25.0 makes the seven flat `variant_<n>p_url` fields and
  `poster_url` on a video row nullable. They used to be computed paths emitted
  whether or not the transcode had run, so reading one early gave a URL that
  404s — a broken player, which reads to the person as a rejected upload.

  `CdnVideo` widens accordingly. The pair itself takes a video's picture from
  `render_meta` and never from these fields, so nothing here changes behaviour;
  a host that reads them directly must coalesce.

## 0.6.1

### Patch Changes

- Regenerated against stapel-cdn 0.23.1 (pin moved from 0.21.0).

  Description text only. `docs/errors.json` and `docs/flows.json` are byte-identical
  across the span, and in `docs/schema.json` no path, status code, schema, field or
  required set moves — three operations restate what the deployment's settings decide:
  `random_image` and `upload_typed_image` now say the accepted types are whatever
  `STAPEL_CDN["ASSET_TYPES"]` holds (the zero-infra default is `("avatar",)`) rather
  than naming `product` and `avatar` as if they were fixed, and `upload_image` says
  the stored type is `STAPEL_CDN["DEFAULT_UPLOAD_TYPE"]`, or the first entry of
  `ASSET_TYPES` when a deployment names none, instead of the literal `"product"` that
  a deployment without that type would have been refused for.

  No public type changes shape; the pair's runtime is untouched.

## 0.6.0

### Minor Changes

- 5225414: The audio intake — a recording finally has somewhere to go.

  `@stapel/cdn-react` could RECORD (`useMediaRecorder`, `<VoiceRecordButton>`) and
  could not store what it recorded: `CdnUploadTarget` had no `audio` arm,
  `useMediaUpload` measured a voice note against the image ceiling, and the
  string `upload/audio/` did not exist in the bundle. stapel-cdn 0.21.0 mounts
  `POST /cdn/api/v1/upload/audio/`, so the contract pin moves 0.17.1 → 0.21.0
  (the hold it sat under is answered in `contract-pins.json`: the storing module
  claims what it stores, and `refs/sync/` is unreachable from a browser by
  construction) and the generated client, manifest and llms.txt regenerate from
  it — `upload_audio`, `Audio`, `AudioUploadResponse`, contract `>=0.21 <0.22`.

  What lands, from the wire up:

  - `CdnApi.uploadAudio` — `POST /upload/audio/`, multipart `file`, the same
    200/201 envelope rule as every other intake.
  - `CdnUploadTarget` gains `{ kind: "audio" }`; `targetAssetType` /
    `targetFileKind` answer `audio`, the flow unwraps the `{audio}` envelope, and
    `file/exists/`'s new `type: "audio"` branch short-circuits a dedup hit the
    way the other three do. A recording is born SETTLED: there is no ladder, and
    the duration/waveform pass runs afterwards on its own clock — waiting on it
    would hold a chat message hostage to ffprobe.
  - `CdnLimits.audio` — `MAX_AUDIO_SIZE` 50 MB and `ALLOWED_AUDIO_EXTENSIONS`
    (`.webm .ogg .opus .m4a .mp3 .wav .flac .aac`), read from `conf.py` at the
    pinned release, with NO MIME list because the view gates on the extension and
    a byte sniff, never on the declared Content-Type. `limitsForTarget` reads it
    for the audio target. In the same re-verification the image list catches up
    with 0.17.1 (`.avif` in, `.bmp` out) — the pair's mirror had been refusing a
    format the server accepted and offering one it refused.
  - An AAC take is named `.m4a`, not `.mp4` — in `RECORDING_CANDIDATES` and in
    the nameless-blob fallback — because that is what the AUDIO allowlist spells
    it; `.mp4` is on the video list only, and a WebKit voice note under the old
    name was a 400.
  - `useVoiceUpload` — a `RecordedClip` in, `audio/<hash>` out, with
    `durationMs` stated honestly: the server's measurement when the row already
    carried one, else the clip's own clock, and `measured` saying which. The clip
    is named from ITS container (`voiceFileName`), which is the extension the
    intake reads.
  - `<VoiceRecordButton onUploaded>` — record → store → reference in one
    control. Two components under one switch rather than one with a conditional
    hook, so the record-only arm still needs no `<CdnProvider>`; the control is
    off while the previous take is being stored (a second take would abort the
    first upload) and names the step; a refused upload is the pair's inline error
    surface under the control, never a take silently dropped.

  Tests drive the real flow over a mocked wire: the request that leaves is a
  `POST` to `/upload/audio/` whose `file` part carries the recorded blob's own
  MIME, the reference that comes back is `audio/<hash>`, a dedup hit of type
  `audio` sends nothing, the same bytes stored as a document are NOT a hit, and
  the skinned control hands `onUploaded` the reference after two presses of a
  fake engine. `test/audioUpload.test.tsx`; 250 tests in the package.

## 0.5.0

### Minor Changes

- a50d068: A microphone, and one file in / one CDN key out.

  `useMediaUpload` is the general single-pick hook the rest of the fleet needed and
  did not have: `useUploadImage` is the avatar slot and narrows its bag to an image
  row, `useUploadQueue` is the gallery, and neither is what a chat composer wants —
  one control over four intakes, handing back the opaque `<type>/<hash>` key AND the
  render snapshot that came back inline on the upload response, so the caller never
  spends a `describe` round trip on a reference it just created. It takes a `Blob`
  as well as a `File` and names an unnamed one from its own MIME, because the
  intake gate is written over `File.name` and a `MediaRecorder` produces neither a
  name nor an extension.

  `useMediaRecorder` is the capture, and it gets right the four things a naive
  version does not. The microphone is RELEASED — `MediaRecorder.stop()` does not
  stop the tracks, so the recording indicator stays lit until every one of them is
  stopped explicitly, and cancel, unmount and stop all go through one teardown.
  `stop()` resolves WITH the bytes — the last chunk arrives after `stop()` returns
  (`dataavailable`, then `stop`), so a caller that read the buffer synchronously
  would get a truncated clip. A refusal is a STATE and not an exception — six
  named reasons with four different next actions, because "open the https page",
  "use another browser", "allow the microphone" and "plug one in" are not one grey
  button. And the level meter is real or it is absent: where the page has no
  `AudioContext` the bag says `levelAvailable: false` rather than animating a
  number nobody measured, which is the same rule this pair's upload flow already
  applies to the byte-percentage it refuses to invent.

  The container is CHOSEN rather than assumed — Opus in webm or ogg, AAC in mp4 on
  WebKit, asked of the engine's own `isTypeSupported` — because that string decides
  the file extension and the extension is what the CDN's allowlist reads. The clip
  carries a wall-clock `durationMs` and says so: the authoritative duration is the
  one ffprobe reports on the stored asset.

  `<VoiceRecordButton/>` is the default surface. `toggle` is the interaction that
  works with no pointer at all; `hold` is the phone idiom layered ON TOP of it, so a
  keyboard activation still toggles — a hold-only control is a record button no
  keyboard can press. Four notices below it, not one: the gesture hint, the
  refusal, a take that produced no bytes, and a take that ended at the ceiling.

  233 tests (was 214).

## 0.4.7

### Patch Changes

- cdfb9b9: The picture fills its square cell, whatever shape the photograph is.

  `@stapel/image` puts the metadata's own `aspect-ratio` on the box a caller
  styles, for layout-shift protection, and a `height: 100%` does not beat it:
  against a parent whose height is itself an `aspect-ratio`, the percentage is
  indefinite and the metadata ratio wins. A portrait photo therefore drew a
  tall narrow strip inside the grid's square cell. The gallery's box is pinned
  to the cell (`position: absolute; inset: 0`) with the reservation cancelled
  (`aspect-ratio: auto`), which is a definite box in both axes for
  `object-fit: cover` to crop into.

## 0.4.6

### Patch Changes

- 4daa427: The add tile is actually square, and the overlay chrome fits the tile.

  Three things the first grid build got wrong on a 390px phone, where a cell is
  about 120px: the gate's own wrapper stands between the cell and the picker and
  did not pass the height through, so the add tile collapsed to a wide 28px
  strip; the overlay controls were filled rectangles, which over a photograph
  read as holes punched in it, and are circles on the raised surface now; and a
  one-photo gallery drew two permanently dimmed move arrows over the only
  picture on the composer's first screen. The arrows appear from two tiles up,
  where there is an order to change — and there both are always drawn, the one
  that cannot move dimmed rather than removed.

## 0.4.5

### Patch Changes

- 6b0e157: The photo gallery is a grid of square tiles.

  It was a 96px thumbnail floating in a full-width dashed rectangle with three
  stacked word buttons under it. Now: square cells filling their columns
  (`object-fit: cover`, 96px as the floor), the column count read from the
  CONTAINER's width through `useElementWidth` (three under 480, four under 768,
  six above), the picker as one more cell of the same size carrying the only
  dashed border, the whole grid as the drop target, and every badge and control
  overlaid inside the picture — cover mark top-start, remove top-end, the move
  arrows bottom-start, retry/cancel and the phase tag bottom-end. The controls
  are icon-only with the existing labels on `aria-label`, always visible (a
  phone has no hover) and still at the skin's 44px touch size; a switched-off
  arrow is dimmed rather than removed. An item's error sentence joins the
  dedupe note under the grid, where there is a line to put it on.

## 0.4.4

### Patch Changes

- 9fd92b2: The uploaded photo tile carries badges, not paragraphs.

  At 390px a settled tile printed its phase, its cover label and the dedupe
  note as one unseparated run-on blob wrapped into a 96px column. They are
  three different kinds of thing: the phase is now a small `StatusTag` in one
  corner of the picture, the cover label the primary badge in the opposite
  corner, and every outcome that is a sentence (the dedupe note, the variants
  ladder) moved out of the tile into the grid's one-line `aria-live` notice,
  beside the slot `settled` already owns. The tile holds no free text at all.

## 0.4.3

### Patch Changes

- 30f3208: The upload queue stops writing state into a control that has gone away.

  `useUploadQueue` aborts everything still in flight when it unmounts — a person
  who navigates off mid-upload should not leave requests running against a
  component that can no longer report what happened to them. But an abort REJECTS
  the upload's promise, and that rejection's handler is the code that patches
  `phase: "canceled"` in. The tidy-up was reliably scheduling the write it exists
  to prevent, one microtask after the tree was gone.

  In a browser that write is a pointless update to nothing. In CI it landed after
  the test environment was torn down and surfaced as `ReferenceError: window is
not defined` out of React's `resolveUpdatePriority` — every cdn-react test file
  green and the run failed anyway, which blocked a release train.

  `patch` is the single door every one of those writes goes through, so an `alive`
  ref is checked there and cleared BEFORE the aborts fire. Re-mounting opens it
  again, so StrictMode's double-invoked effects and a control that comes back are
  unaffected. Nothing about the queue's behaviour on screen changes.

## 0.4.2

### Patch Changes

- 8fb45d7: Fix: a reopened draft's photos painted as empty frames. `useUploadQueue`
  seeded a restored item (`initialRefs`) with `row: null` and never resolved
  it, so `CdnThumbnail` had nothing to draw — count, order, removal and the
  publish gate were all correct, only the picture was missing.

  Restored items now resolve their row through the same owner-scoped
  `file/exists/` read `useCdnRef` wraps, sharing its cache (a hash already
  resolved elsewhere on the page, or by a sibling restored item, is never
  asked for twice) and batched per queue via `useQueries`. `CdnThumbnail`
  gained `resolving`/`broken` states: a skeleton while the lookup is in
  flight, a broken-image glyph once it settles on nothing, and the real
  thumbnail once the row arrives — the same paint a fresh upload gets.

## 0.4.1

### Patch Changes

- f952306: Visual pass VISUAL3: the attachment card fits the phone, the document arm stops
  saying "PDF" twice, and the legacy queue chip-dump demo is gone.

  **M-4, the 8-pixel overflow, was a box-sizing bug in the shared frame.** Every
  arm of `MediaAttachment` draws inside one `frameStyle` that sets `width: 100%`
  plus a `maxWidth`, and the document arm adds padding — measured content-box that
  made the card 32px wider than the column it sits in, so the phone shot of the
  document variant was a 398px document on a 390px viewport. The frame now
  declares `boxSizing: "border-box"`: an element that owns its own width owns its
  own padding.

  **M-4 again, 664px this time.** The `thumbnail-tier` demo drew three fixed boxes
  of 96 / 240 / 640 CSS pixels side by side, and the 640 one alone is wider than a
  phone. Each frame is now `min(Npx, 100%)` with the image at `100%` of it. That
  is not a compromise on the claim the demo exists to make — it is the claim:
  `<Image>` measures THIS element, so on a phone the large frame requests the tier
  that fits the width it actually got.

  **M-4 copy:** the document badge and its label both spelled the extension, so
  every PDF read `PDF  PDF document`. The badge keeps the extension; the label
  names the medium (`Document` / `Документ` / `Documento`).

  **N-4:** `cdn.gallery` — the headless `MediaUploader` drawn as three `state.step`
  chip dumps — is deleted. `cdn.gallery-field` is the same queue with the shipped
  skin on it and now carries the `MediaUploader` + `CdnProvider` coverage, so the
  completeness gate is unchanged at 3 headless / 5-of-5 skin. That also removes
  the one story in this package that rendered a raw i18n key (`cdn.gallery.count`)
  as user-facing text.

## 0.4.0

### Minor Changes

- 308e3d6: feat: the read side ships — `MediaAttachment`, video/document intake, and a skin that looks like an upload control

  Wave D on top of the describe keystone. The pair could already ASK what a
  reference was; nothing could draw the answer, and two shipped endpoints still
  had no widget.

  **`<MediaAttachment/>` — the surface chat and listings mount.** One reference,
  drawn by its `render_meta.kind`: a photo picks its tier from its own element, a
  video renders `poster_url` with the clip's length over it (an `<img>` cannot
  load an mp4), an audio row renders the waveform that IS its render, and a
  document renders its extension and size because no pixels for it exist. A
  snapshot handed in (`meta={…}`) makes NO request — a thread resolves thirty refs
  with one `useDescribe` and hands each bubble its answer. A reference that
  resolves to nothing says "this attachment is no longer available" (data, with a
  200 behind it); a reference we could not ASK about says something different and
  carries a retry. `preview_kind` reserves the box in the right shape before
  `preview_b64` exists, so the only movement left is the describe round trip
  itself, which holds a reserved slot rather than collapsing.

  **`<MediaUploadField kind="video" | "file">`.** `POST /upload/video/` and
  `POST /upload/file/` have been typed and callable since this package was
  written, documented in its own source as endpoints with "no hook and no widget
  over it". They have both now. The ceilings, the `accept` string and the result
  renderer are all data, so it is one component with two arms rather than the same
  file twice with a different noun — and this is where `duration_ms`,
  `poster_url` and the waveform half of §83.2 finally have a producer.

  **The upload controls are upload controls.** Both fields now stand on a real
  drop target: a bordered region that takes a drag, a `<label htmlFor>` that makes
  the whole rectangle open the picker (and gives the hidden input the association
  it never had), and a focusable button beside it, because a `<label>` is not
  focusable and a `display: none` input is out of the tab order. The picked or
  stored image is drawn inside the frame. The phase is announced
  (`aria-live="polite"`) instead of only painted, and it no longer says "Waiting
  its turn" under a control nothing was ever queued on.

  **`variants_status` is read, and shown.** Every `variant_<n>_url` is a derived
  path present in the 201 that creates the row, before any file exists behind it;
  the contract says to read `variants_status` before rendering one. The flow read
  `is_processed` — equivalent today by derivation, and the field whose meaning the
  release notes moved. `variantsStatusOf` / `variantsReadyAtOf` are exported, the
  outcome, the queue item and the image bag carry it, and the skins show the
  server's own word for "the previews are still being made".

  **Counting, and the substrate.** `cdn.gallery.count` is a plural family rendered
  with `tPlural` — it read "1 of 1 photos" in three languages — and the full-gallery
  refusal is worded without a counted noun, because `useActionGate` resolves a
  block's code with `t`, which cannot select a form. The local
  `src/default/ErrorAlert.tsx` is deleted in favour of the shared skin's, the
  gallery's empty state is an `EmptyState`, the add control is a `GatedButton`, and
  every surface is wrapped in `SkinTheme` (so a phone gets 44px controls — the tile
  buttons lost `size="small"`, which had opted every one of them out of that rule
  on the surface it is for). `CdnThumbnail`'s empty frame takes the border role
  instead of inheriting text colour.

  Breaking, pre-1.0 (minor): `UploadOutcome` gains `variantsStatus` /
  `variantsReadyAt`, `UploadItem` and `UploadImageBag` gain `variantsStatus`, and
  `ImageUploadField` / `MediaGalleryField` accept `mode`. The gallery's internal
  test ids moved under the drop zone (`cdn-gallery-drop-*`).

  New: `MediaAttachment`, `MediaUploadField`, `formatBytes`, `formatDurationMs`,
  `variantsStatusOf`, `variantsReadyAtOf`, `CdnVariantsStatus`,
  `ATTACHMENT_MAX_WIDTH_PX`, `RESERVED_ASPECT`. Peer floors raised to
  `@stapel/core >=0.18.0` and `@stapel/tokens-antd >=0.6.0`.

  Fixed alongside: the batching describe loader could hang every waiter in a batch
  if the injected client threw synchronously — the call is now raised inside a
  promise chain, so a failure that reaches nobody is impossible.

  Tests 104 → 175, including dedicated suites for the describe loader/hook and for
  the `render_meta` read. Five default-skin demos, every one with a phone variant
  and a seeded step; `cdn.single`'s two byte-identical variants are one.

- 80617e9: The pair stops throwing away the metadata the backend went to the trouble of producing, and a browser can finally describe a reference it did not upload.

  **`toStapelImage` reads `render_meta`.** This function is the fleet's one boundary
  into `<Image>`, and it hardcoded `preview_b64: null` under a comment stating that
  stapel-cdn generates no inline placeholder — false since 0.16, which is why the
  blur-up path was dead code fleet-wide. It also recomputed `aspect` from the row's
  own width and height, producing a second answer to a question the server had
  already answered and rounded differently. Now the snapshot wins: `preview_b64`,
  `aspect`, `mime`, `square` are read, and `kind` / `preview_kind` / `duration_ms` /
  `meta_status` / `meta_reason` are carried through to `@stapel/image`'s widened
  `StapelImage`. Local arithmetic survives only as the fallback for a host still on
  an older stapel-cdn. The ladder is taken from `render_meta.variants`, which is the
  only list carrying the `original` rung — the one a hero needs.

  **Contract pin 0.12 → 0.17** with the schema, the manifest and the error bundles
  regenerated: 54 error keys now, including `error.400.too_many_refs`, authored in
  en/ru/es because stapel-cdn ships English only. The limits mirror was re-verified
  line by line against `conf.py` at 0.17 and is still byte-accurate.

  **`describe` is reachable** (stapel-cdn 0.17.0's new `POST /describe/`):

  - `CdnApi.describe(refs)` + `CDN_DESCRIBE_MAX_REFS`, and the `CdnRenderMeta` /
    `CdnDescribeResponse` types — with `variants[]` widened out of the generated
    `Record<string, never>[]`, which describes nothing.
  - `useDescribe(refs)` / `useDescribeRef(ref)` over a batching loader. Callers ask
    per ref; requests raised in the same tick coalesce into as few POSTs as the
    50-ref ceiling allows, and the CACHE UNIT IS THE REF — so thirty attachments
    sharing references cost one request, and a thirty-first does not re-fetch the
    thirty already in hand. Neither of the obvious shapes would do: one request per
    ref walks into the rate limit while a page draws itself, and one query keyed on
    "the list this component happens to hold" caches an overlapping copy per
    component.
  - **Missing is data.** A ref that was deleted, never stored or is malformed
    resolves to `null` with a 200 behind it, never a rejection — one dead
    attachment must not cost a page its other thirty-nine. A transport failure
    stays a failure, because "this attachment is gone" and "we could not ask" are
    different sentences.
  - Rate limiting is re-asked on the server's own `retry_after` (clamped);
    everything else is a settled answer a retry would only repeat.
  - `renderMetaToStapelImage(meta)` converts a snapshot for `<Image>`, which is
    what makes an attachment renderer expressible at all.

  **Video and document intake are one flow with images, at the model layer.**
  `CdnUploadTarget` gains `{kind:"video"}` and `{kind:"file"}`; `runUpload` returns
  `{row, kind}` for all three models. The dedup pre-check now matches on KIND as
  well as asset type (the same bytes stored earlier as a document are not the image
  this POST would return), the variant wait polls the right kind, a document is born
  settled because it has no derived work to wait for, and a queue validates against
  the ceilings for ITS intake instead of always the image ones. `refOf(row, kind)`
  reads `render_meta.ref` — the backend's own `media_ref()` — before falling back to
  `prefix`, and only builds `<kind>/<hash>` for the video row, the one serializer
  that publishes neither. Video references were unreachable before.

  BREAKING (pre-1.0, so minor): `UploadOutcome.image` → `{row, kind}`;
  `UploadItem.image` → `{row, kind}` with the new `imageRowOf(item)` narrowing
  helper. `UploadImageBag.image` is unchanged — that bag is the image slot and stays
  narrowed. `refOf` takes the row and its kind.

  Also: the `cdn.thumbnail-tier` `fluid` story rendered a blank white page — its
  `useT()` sat one level ABOVE the `<I18nProvider>` its own harness renders, so the
  hook threw. Moved into a child, where the working variant already had it. Both
  variants now declare their viewport and seeded step, and the tile geometry and the
  two reorder buttons carry their reasons in code rather than as bare numbers and
  bare booleans — the package is at zero doctrine-lint warnings.

- 95e8eec: An upload tile asks for the tier its own box needs, not for the smallest file
  on the ladder.

  Both upload skins rendered a raw `<img>` into a hardcoded 96x96 frame with
  `smallestVariantUrl(image)` as its source — the bottom rung, chosen with no
  reference to the frame at all. On a 2x or 3x phone that frame wants 192-288
  device pixels, so the smallest tier is guaranteed to be under-resolution, and
  every thumbnail in the fleet's upload grids was soft on exactly the screens
  that show it most.

  The new `<CdnThumbnail>` (exported from `/default`) routes the CDN case through
  `@stapel/image`'s `<Image>`, which measures the element's own rendered box,
  multiplies by the live device pixel ratio and picks the smallest tier that does
  not upscale. The local pick stays a plain `<img>`: an object URL has no ladder,
  and the whole point of it is that it paints before any request is made.
  `smallestVariantUrl` remains exported — it is still the right answer for a
  caller that genuinely wants the cheapest byte — it is just no longer what a
  rendered tile uses.

## 0.3.0

### Minor Changes

- 88a8be4: `<MediaGalleryField bag={…}>` — the prop the README documented and the package did not have

  The field always built its own `useUploadQueue`, so a composer beside it had
  two queues: its own, permanently empty, and the one on screen. `bag.settled` —
  the publish gate — then talked about photos it could not see, and
  `images_draft` went out empty while ten tiles sat there uploading. The
  documented wiring (`<MediaGalleryField bag={gallery} />`, in this pair's README
  and in `@stapel/listings-react`'s) simply did not compile.

  Props are now a union: `{ bag }` **or** `{ max, target, initialRefs,
onRefsChange }`. Passing both is a type error rather than a runtime decision
  about which queue wins.

  ```tsx
  const gallery = useUploadQueue({ max: 10 });
  <ListingComposerPage images={gallery} gallerySlot={<MediaGalleryField bag={gallery} />} … />
  ```

  `test/galleryBag.test.tsx` proves the two halves see ONE queue — a pick through
  the tiles reaches the caller's `refs` and moves the caller's `settled` — and
  gates the README against the props declaration, because the defect was
  documented for a whole release and nothing in the suite could tell.

## 0.2.0

### Minor Changes

- 234a091: New pair: `@stapel/cdn-react` — the React half of `stapel-cdn`, and the end of
  `profiles-react/src/api/cdnAvatarApi.ts`'s stated reason to exist.

  The storefront spec's verdict was that the three upload implementations in this
  fleet are three DIFFERENT contracts, not three copies of one algorithm, and this
  package holds to it: it implements cdn's contract (multipart POST to an
  authenticated origin), while the two genuinely contract-free bones the OTHER two
  share stayed in `@stapel/core` (`putToForeignOrigin`, `useObjectUrlPreview`).
  Only the second appears here — there is no foreign origin in this contract to
  PUT to, and inventing a use for the first would have been the fourth copy in a
  different disguise.

  What cdn's contract has that the others do not is a content-addressed store with
  a public "do you already have these bytes?" question, so the flow leads with it:

  ```
  validate ─┬─ refuse (client-side mirror of the deployment's own ceilings)
            └─ hash ── file/exists/ ─┬─ HIT  → done, ZERO bytes sent
                                     └─ MISS → multipart POST → wait for variants
  ```

  The hit leg is asserted by **counting requests**, which is the only assertion a
  flow that merely looks right cannot pass. And a hit is checked three ways, not
  one: `exists` alone answers about any object with those bytes, so the same file
  stored earlier as a video — or as an avatar rather than a listing photo — is not
  the row the POST would return, and short-circuiting on it would hand a composer
  a reference to the wrong thing.

  Surface:

  - `useUploadQueue` / `<MediaUploader max={N}>` — the bag a listing composer
    consumes. `refs` is the ordered `<type>/<hash>` list to store, `reorder` is the
    only way that order moves, and `canAdd` / `settled` are `ActionAvailability`
    so a switched-off Add and a switched-off Save each say which of the reasons
    they are. Per-item cancel (including of an item still waiting for a
    concurrency slot), retry, remove; a reopened draft starts from stored
    references and makes no requests.
  - `useUploadImage` / `<ImageUpload>` — the one-slot shape, built for
    `profiles-react`'s `useSetAvatar` to sit on.
  - `/default` — antd `<MediaGalleryField>` (grid, drag-reorder AND move buttons,
    because drag reaches neither a keyboard nor a phone) and `<ImageUploadField>`.
  - `toStapelImage` — the single place that knows stapel-cdn spells `tier` as an
    int while `@stapel/image` spells it as a string.
  - en inline, `./i18n/ru` and `./i18n/es` opt-in; the 11 error keys stapel-cdn
    owns are authored here because upstream ships no `translations/` at all.

  Two decisions recorded rather than papered over:

  **No progress percentage.** `fetch` cannot observe request-body progress through
  the injected client and `SubtleCrypto.digest` reports nothing mid-digest. A bar
  would have meant forking onto `XMLHttpRequest` — a second transport with its own
  auth, refresh and error handling — or animating a number nobody measured. The
  bag names the PHASE instead.

  **The pre-check is an optimisation and never fails the upload.** `file/exists/`
  is `IsAuthenticated` while the upload endpoints take `IsNotAnonymousUser`, so a
  guest reaches a 401 there and must still be able to post a photo; a page served
  over plain `http://` has no `crypto.subtle` at all. Both fall through to the
  POST and report `dedupSkipped` so a skin can explain it.
