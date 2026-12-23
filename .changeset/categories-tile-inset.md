---
"@stapel/categories-react": minor
---

A tile has no backing, or a backing with an inset around what it draws. The default stays `tileSurface="flat"`, no backing, and `"card"` keeps its `brand-subtle` fill.

**What changes on screen**

- **A picture from `renderIcon` with no size of its own, or one larger than its box,** is scaled into the tile's picture box, with either surface. It no longer spills past the tile and gets cut off at the edge.
- **`"card"` tiles:** images have a 4px corner radius. `density="compact"` tiles are padded 8px on the sides instead of 4px, and their scrolling columns are at least 104px wide instead of 96px. A card strip pads its cards 12px whatever the host theme says.
- **`size="compact"` rows too narrow for their content,** with either surface, grow by a few pixels instead of running it into the padding, and the fallback letter is smaller below 200px of width.
- **The "All" tile's glyph** fits the same box as the pictures beside it, so it is smaller on wide regular tiles.

**Upgrade note:** nothing to change. With `"card"`, the picture sits inside an inset and dense tiles have 8px less content width per tile than their column. With the default, only the cases above that name either surface differ.
