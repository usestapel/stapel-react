---
"@stapel/eslint-plugin": minor
---

New rule `stapel/tailwind-token-classes`: Tailwind class strings (JSX
`className`/`class`/`*ClassName`/`classNames`, `cn`/`clsx`/`cx`/`classnames`/
`twMerge`/`twJoin`/`cva`/`tv` arguments, through conditionals, arrays, objects,
templates and same-file constants) are graded against the host's
`tokens.manifest.json`: stock palette colours, unknown roles, arbitrary colours,
undeclared variables and off-theme radius/font-size/shadow are errors, behind
any variant chain, `!` or `/alpha`. A missing or empty manifest is an error on
every file. New flat-config preset `configs.tailwind` (and
`tailwindConfig({ manifest })`): `strict` plus the new rule, `no-raw-colors`
handing class strings over, antd-only rules off.

`no-raw-colors`: arbitrary colours behind variant and `!` prefixes,
`oklch()`/`oklab()`/`lab()`/`lch()`/`hwb()`/`color()`, and colour-valued JSX
attributes (SVG `fill`/`stroke`/`stopColor`/`floodColor`, `*Color` props) in
every file outside the default skins. New options `classNames` and
`jsxColorAttributes`.

Stylelint `stapel/color-tokens-only` now reads the token manifest (option
`manifest`, default `src/stapel-tokens/tokens.manifest.json`; unusable manifest
= error): accepts the variables the generator declares (`--stapel-<role>`,
`--color-<role>`), grades `@apply`, sees inside `@theme`/`@utility`, covers the
Color 4 functions and named colours inside shorthands, exempts generated token
files by their marker, and its messages name a variable that exists
(`var(--stapel-<role>)`). One-line host config:
`export default { extends: ["@stapel/eslint-plugin/stylelint/preset"] }`.

Fix: the preset's raw-ramp carve-out no longer matches `*.json`, which made
ESLint parse a host's `stapel.theme.json` as JavaScript.

`stapel/tailwind-token-classes` grades the token theme's composites: unknown
`type-<x>` / `surface-<x>`, arbitrary or unknown `blur-*` / `backdrop-blur-*`,
and — once the theme defines type roles — arbitrary `tracking-[…]` /
`leading-[…]` / `font-[…]` and the stock tracking/leading steps. A scale is
graded only when the manifest defines it. Option `scales` also takes per-scale
switches `{ radius, fontSize, shadow, blur, type, surface }` (stylelint's
`color-tokens-only` too). In the `tailwind` preset `valid-token-name` reads the
host token manifest, so host roles in `var(--stapel-…)` are known names and a
typo of one is reported.

`no-hardcoded-theme-mode` messages name `useThemeMode` from `@stapel/core/dom`,
its home now (`@stapel/tokens-antd/skin` still re-exports it for antd skins).
