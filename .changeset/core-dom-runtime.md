---
"@stapel/core": minor
---

New entry `@stapel/core/dom`: the document runtime every UI paradigm shares, moved here from `@stapel/tokens-antd` so a project without antd can use it. `THEME_ATTRIBUTE`, `BRAND_ATTRIBUTE`, `ThemeMode`, `resolveThemeMode`, `hostBrandScope`, `hostBrandFingerprint`, `liveTokenScope` (new: the live `--stapel-*` scope for a mode, `null` when the document is in the other mode), `useThemeMode`, `subscribeThemeMode`, `useHostBrand`, `subscribeHostBrand`, `useDialogSurface`, `MODAL_MEDIA_QUERY`, `DialogSurface`, `lockPageScroll`, `pageScrollLockCount`, `useElementWidth` (+ `ElementWidthOptions`, `ElementWidthReading`) and `visuallyHidden`. One implementation: `@stapel/tokens-antd` re-exports the same functions, so an antd skin and a hand-written chrome share one observer and one scroll-lock counter.
