# `stapel/no-raw-colors`

> A colour is a token, never a literal (owner rule 1).

- **Type:** problem
- **Presets:** every preset (`error`); `tailwind` with `classNames: false`;
  `canon` with `anywhere: true`. Off in test files; in `canon` also off in
  stories, e2e and mock files (`**/fixtures/**`, `**/mocks/**`,
  `**/__mocks__/**`, `**/seed/**`, modules named `fixtures.*` / `mocks.*` / `seed.*`, `*.fixture.*`, `*.mock.*`) — NOT in
  resource files (`i18n/`, `locales/`, `scenarios/`) — and without `anywhere`
  in token sources (`**/theme/**`, `**/tokens/**`, `**/stapel-tokens/**`,
  `*.theme.*`).

## What it reports

Always: a hex / colour function / named colour in a colour context — style
objects, `css` / `styled` templates, colour-valued JSX attributes (`fill`,
`stroke`, `color`, `*Color`), Tailwind arbitrary colours in class strings
(option `classNames`), raw ramp references (`"gray.500"`).

Option `anywhere: true`: any string or template literal that IS a colour as a
whole — `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, `hsl()`,
`hsla()`, `oklch()`, `oklab()`, `lab()`, `lch()`, `color-mix()` (a template
`rgba(${r}, …)` counts) — in any position: canvas paint
(`ctx.fillStyle = "#1d1d1f"`), chart options, antd `theme={{ token }}`
overrides. Object keys, import sources and the values of `href`, `to`, `id`,
`key`, `src`, `name`, `htmlFor`, `data-*`, `aria-*` are not colours
(`href="#add"`). One defect is one report.

Also with `anywhere`: canvas paint is a colour context — an assignment to
`fillStyle`, `strokeStyle` or `shadowColor` is reported for a named colour
too (`ctx.strokeStyle = "red"`).

## Cannot see

- A colour computed from numbers, or read from data.
- A colour embedded inside a longer string outside the colour contexts
  (`"1px solid #000"` passed to a canvas API).
- Named colours outside colour contexts (`"red"` is a word everywhere else):
  `{ line: "white" }` in a chart options object passes.
- CSS files (the stylelint preset's job).
