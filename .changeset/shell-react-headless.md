---
"@stapel/shell-react": minor
---

New entry `@stapel/shell-react/headless`: everything a hand-written chrome needs in any CSS paradigm, with no antd: `resolveNav` and friends, the nav model (`buildNavModel`, `useShellNav`, `findActive`, `matchesLocation`, `flatten`, `staffNavGate`, `openNavGate`, `dockEntries`, `dockRenders`, `DOCK_MAX_DESTINATIONS`, `DOCK_MIN_DESTINATIONS`, types `NavModel`, `NavModelItem`, `NavGate`, `NavBadges`), `useShellChrome` (wide arm + phone sheet state), `useWiderThan`, `DEFAULT_CHROME_FROM`, `useRouteScrollReset`, the nav glyphs (`resolveNavIcon`, `NAV_ICON_NAMES`, `isNavIcon`, `MenuGlyph`, `CloseGlyph`, `HomeGlyph`, `LockGlyph`), `SHELL_I18N_KEYS`, `SHELL_TEMPLATES` and the `ShellSlotId` type. `/default` is built on these (moved, not copied) and keeps every export it had.

`/theme` no longer imports `@stapel/tokens-antd`: its mode reader is `@stapel/core/dom`'s, so it builds and runs with antd absent. `ShellThemeControl` is now also exported from `/theme`. `@stapel/tokens` becomes a dependency (breakpoints); the `@stapel/core` peer floor rises to `>=0.32.0`.
