---
"@stapel/image": minor
---

Avatar mode of the image editor. `<ImageEditor avatar>` locks a square crop drawn as a circle, adds a zoom slider and wheel zoom on the stage (the crop keeps its centre), keeps turns, flips, undo and redo, drops the drawing marks, and returns a square JPEG of `size` px (default 512, under 300 KiB) that is always re-encoded, never the source. The headless core exports the same pieces for hosts with their own skin: `avatarEditorOptions`, `avatarPolicy`, `renderAvatar`, `MIN_AVATAR_SIZE`, `cropAtZoom`, `cropZoom`, `MAX_CROP_ZOOM`, the `setZoom` action and the `shape` and `zoom` options of the editor state. New i18n key `image.editor.zoom` (en, ru, es).

- Zoom is opt-in per editor: the new `zoom` option (default `false`, turned on by `avatarEditorOptions`) shows the slider and enables the wheel. A host that only sets `options.aspect` sees no new control on this minor bump; it can pass `zoom: true` to get zoom on any fixed-aspect crop.
- Consecutive `setZoom` actions are one undo step (a slider drag, a wheel burst), so zooming never flushes the 50-step history; `newStep: true` starts a new step. Wheel zoom calls `preventDefault` only when it changes the zoom.
- `renderAvatar` validates `size`, `quality` (in (0, 1]) and `maxBytes` and throws a `RangeError` otherwise. The result is under `maxBytes`: quality steps down to 0.5, then the picture shrinks by a fifth per step down to 16 px; only a cap a 16 px picture cannot meet returns the smallest try.
