---
"@stapel/cdn-react": minor
---

Follow stapel-cdn 0.35.0 (pin moves from 0.33.1; contract range becomes `>=0.35 <0.36`).

- New error keys with generated en texts and authored ru/es texts: `error.400.image_not_sanitizable` and `error.400.image_too_many_pixels` (params `width`, `height`, `max`) are terminal for that file (`fix_input`); `error.503.image_sanitizer_busy` is `retry` (the server sends `Retry-After`). `CDN_I18N_KEYS` gains `errorImageNotSanitizable`, `errorImageTooManyPixels` and `errorImageSanitizerBusy`. `error.503.image_decoder_unavailable` is now also answered when the sanitiser times out, with `Retry-After: 5`.
- The image intake mirror accepts `.hif` beside `.heic` and `.heif`.
- Behaviour change you will see from the backend: stored originals larger than 24 MP are downscaled, so `original_width` / `original_height` on an upload answer can be smaller than the uploaded file's.
