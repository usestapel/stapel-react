---
"@stapel/image": minor
---

Avatar mode of the image editor. `<ImageEditor avatar>` locks a square crop drawn as a circle, adds a zoom slider (the crop keeps its centre), keeps turns, flips, undo and redo, drops the drawing marks, and returns a square JPEG of `size` px (default 512, under 300 KiB) that is always re-encoded, never the source. The headless core exports the same pieces for hosts with their own skin: `avatarEditorOptions`, `avatarPolicy`, `renderAvatar`, `cropAtZoom`, `cropZoom`, `MAX_CROP_ZOOM`, the `setZoom` action and the `shape` option (`"rect" | "circle"`) of the editor state. New i18n key `image.editor.zoom` (en, ru, es).
