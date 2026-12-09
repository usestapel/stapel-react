---
"@stapel/image": minor
---

Image editor: `@stapel/image/editor` ships `<ImageEditor source onDone onCancel/>` (crop free or at a fixed aspect, quarter turns, flips, pencil / arrow / line / frame / text in the shared six-colour palette, undo/redo, reset; pointer and keyboard; phone and desktop; token-driven chrome, en/ru/es copy, an analytics event on every control), and `@stapel/image/editor/core` the headless model, reducer, `stapel.image-edit` v1 reader/writer and canvas `renderEdit(source, edit)`. The format is the one the stapel-kmp editor writes; its fixtures are replayed in tests. `antd`, `@stapel/core` and `@stapel/tokens-antd` become optional peers used only by the editor entry; the main entry is unchanged.
