---
"@stapel/cdn-react": patch
---

A video recording passed without a name is now named after what its container
can hold. `video/webm` with H.264 or HEVC in its codecs, and `video/x-matroska`,
are named `upload.mkv`: stapel-cdn 0.38.0 answers 400 to those codecs in a
`.webm`. `video/webm` with VP8, VP9, AV1 or no codecs stays `upload.webm`.

`video/quicktime` and `video/3gpp` blobs are now named `upload.mov` and
`upload.3gp`; before, they got no extension and were refused.
