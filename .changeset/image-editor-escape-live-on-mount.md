---
"@stapel/image": patch
---

`<ImageEditor>` keyboard shortcuts (Escape, undo and redo) are live in the commit that shows the editor. The listener was attached in a passive effect, so a key pressed in the turn right after the editor appeared (a fast user, a loaded machine) was ignored; it is now attached in a layout effect.
