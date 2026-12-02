---
"@stapel/core": minor
---

`@stapel/core/dom` exports `themeBootstrapScript(options)` and `THEME_PREFERENCE_STORAGE_KEY`: the pre-paint inline `<head>` script that stamps `data-theme`, the dark classes and `color-scheme` from the stored theme preference (the key `@stapel/shell-react/theme`'s `applyThemePreference` persists), resolving `system` through `prefers-color-scheme`. It never throws, is safe inside a `<script>` element, and is deterministic for a CSP hash. Options: `storageKey`, `defaultPreference`, `darkClasses`, `brand`.
