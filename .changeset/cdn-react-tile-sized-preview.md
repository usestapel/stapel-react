---
"@stapel/cdn-react": minor
---

`useUploadPreview` no longer hands every tile the lowest rung of the ladder. `thumbnailUrl` (and `url` when there is no local pick) is now the smallest variant that covers the tile at the device pixel ratio: `useUploadPreview(item, { tile, dpr })`, with `tile` defaulting to the 96 px grid cell and `dpr` to the window's. The preview also carries `image`, the uploaded row as a `StapelImage`, so a custom skin can draw `@stapel/image`'s `<Image>` sized to its own slot, as the bundled skins do through `<CdnThumbnail>`. New export `variantForTile(image, widthPx, heightPx)`. `smallestVariantUrl` is unchanged and stays the cheapest-byte answer.
