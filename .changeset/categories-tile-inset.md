---
"@stapel/categories-react": minor
---

A tile has no backing, or a backing with an inset around what it draws. The default stays `tileSurface="flat"`, no backing, and `"card"` keeps its `brand-subtle` fill.

**What changes on screen**

Tiles without a backing are unchanged. With `tileSurface="card"`:

- **In the grid, a host `img` or `svg` from `renderIcon` that is larger than the picture box** (including one with no size of its own, or wrapped in another element) is scaled into the box. It no longer spills past the tile and gets cut off. A class of your own on it still decides `object-fit` and `border-radius`.
- **Images** have a 4px corner radius.
- **`density="compact"`** tiles are padded 8px on the sides instead of 4px. In the scrolling layout they are at least 104px wide and tall instead of 96px, so a two-row block is 16px taller. At the 128px column cap the picture is 56px wide instead of 60px.
- **`size="compact"`** rows are at least two caption lines plus padding tall (48.5px), all the same, and so are their loading skeletons. The fallback letter is smaller in rows under 200px wide, and a long "+N" widens its box.
- **The "All" tile's glyph** fits the same box as the pictures beside it, so on a backed tile it is about a third smaller on regular and dense tiles; compact rows are unchanged.
- **A card strip** pads its cards 12px whatever the host theme says.

**Upgrade note:** nothing to change in code. With `"card"`, check layouts that rely on the sizes above.
