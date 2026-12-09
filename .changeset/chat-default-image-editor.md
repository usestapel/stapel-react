---
"@stapel/chat-react": minor
---

The default skin fills the picture preview's edit seam with `@stapel/image/editor`'s `<ImageEditor>`, imported lazily so the editor is fetched the first time Edit is pressed and stays out of the chat bundle until then; an unchanged result hands back the source. `renderImageEditor={null}` takes the Edit button away, a host's own slot replaces the default. New export from `/default`: `defaultImageEditor`. The `@stapel/image` peer floor rises to `>=0.5.0` (the release that ships `/editor`). The size budgets move with measured figures (see `size-limit`).
