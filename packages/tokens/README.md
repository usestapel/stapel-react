# @stapel/tokens

Neutral colour-role design tokens for the Stapel frontend pipeline (§68;
frontend-standard §1 + frontend-guardrails §1). **`theme.default.json` is the
single source of truth**; everything under `src/generated/` — CSS custom
properties, typed token names, the raw-ramp module, and the Tailwind
adapters — is emitted by the package's own `stapel-tokens` bin
(`pnpm gen:tokens`) and drift-gated (`pnpm gen:tokens:check`). **No components
live here.**

## The dictionary

```
L1  ramps (raw hex)   gray.50 … gray.950, brand.500   ← hex is born ONLY here
    └─ standard ramps baked into the package (ramps.standard.json);
       custom host ramps in the theme's `ramps` section. NOT emitted to CSS —
       there is no `--stapel-raw-*` to reference (bypass closed by absence).
role (semantic)       surface, text, brand, success-bg, border-subtle, …
    └─ each = EXACTLY a {light,dark} pair of `<ramp>.<step>` refs. Unpaired,
       or a hex, or a dangling step ⇒ BUILD ERROR (teaching message).
    └─ emitted as `--stapel-<role>`: `:root` (light) + `[data-theme="dark"]` (dark).
```

A role name IS the CSS var suffix — there is no separate component tier: a
design-system bridge (`@stapel/tokens-antd`, `@stapel/tokens-mui`) or a
Tailwind adapter translates roles straight into its own theme fields.

**Full dictionary** (§68 — `surface`/`surface-raised`/`surface-sunken`/
`surface-overlay`; `text`/`text-muted`/`text-subtle`/`text-on-accent`;
`border`/`border-subtle`/`focus-ring`; `brand`/`brand-hover`/`brand-active`/
`brand-subtle`; `link`/`link-hover`; and `success`/`warning`/`error`/`info`
× `{base, -bg, -border, -on}`) — extend by adding a new 4-role type block
(e.g. a project-specific `live`/`attention`) without touching any emitter.

## The generator ships AS the package — no forking

`@stapel/tokens` exposes its generator as a bin, `stapel-tokens`, so a host
never vendors or forks the engine:

```sh
npx stapel-tokens --theme ./stapel.theme.json --out ./src/stapel-tokens
```

The host's `stapel.theme.json` deep-merges OVER `theme.default.json` (the
host wins on every leaf it defines — touching only `ramps.brand` still gets
every other role from the default). The bin always emits the **stable core**
(`tokens.css` — plain `--stapel-<role>` vars, version-independent) plus
whichever adapters you ask for via `--targets` (default: `core,tailwind@4,tailwind@3`;
`manifest` is also accepted, and `tailwind@4` always writes `tokens.manifest.json`).

### `--scope <brand-key>` — two brands, one build

A product served under two domains cannot bake its brand into the image. Emit
the second brand as an **overlay** instead of a second build:

```sh
# the default set — :root / [data-theme="dark"], as always
npx stapel-tokens --theme ./stapel.theme.json --out ./src/stapel-tokens
# a second brand, into the SAME directory
npx stapel-tokens --theme ./stapel.theme.northgate.json --scope northgate \
                  --targets core --out ./src/stapel-tokens
```

Under `--scope`:

- the emitted selectors become `:root[data-brand="northgate"]` and
  `:root[data-brand="northgate"][data-theme="dark"]`, which out-rank the
  unscoped pair by specificity — so both stylesheets can be imported in
  either order;
- every output filename gains a `.<key>` infix (`tokens.northgate.css`,
  `tailwind.northgate.css`, …), so a scoped run never overwrites the default
  one and both can live in one `--out` directory;
- `--check` (the drift gate) reads the scoped filenames too;
- the key must match `[a-z0-9-]+` — it lands in a selector and in a filename;
- `--pkg` is refused: the self artifacts describe the package, not a brand.

Both stylesheets ship in one bundle and the choice is an attribute set at
runtime — `@stapel/core`'s `<SiteProvider>` writes `<html data-brand>` from
the host's own `site/` document, and `@stapel/tokens-antd` reads the live CSS
variables, so antd follows the switch with it.

## Usage — the one right way

```html
<!-- Tailwind v4 (default adapter, vanilla static utilities). Import once: -->
<!-- app.css:  @import "tailwindcss"; @import "@stapel/tokens/tokens.css"; @import "@stapel/tokens/tailwind.css"; -->
<div class="bg-surface text-text border-border">
  <button class="bg-brand text-text-on-accent">Buy</button>
</div>
```

```ts
import "@stapel/tokens/tokens.css"; // the CSS custom properties (stable core)
import { cssVar, breakpoints } from "@stapel/tokens";

cssVar("brand"); // "var(--stapel-brand)" — typed; typos fail to compile
breakpoints.tablet; // 768
```

Dark theme: set `data-theme="dark"` on `<html>` (or any subtree root). Theme
switching never touches the JS runtime.

### Tailwind v4: a token-clean theme (`tailwind@4`)

```sh
npx stapel-tokens --theme ./stapel.theme.json --targets core,tailwind@4 --out ./src/stapel-tokens
```

```css
/* src/index.css */
@import "tailwindcss";
@import "./stapel-tokens/tokens.css";
@import "./stapel-tokens/tailwind.css";
```

The generated `tailwind.css` is a whole theme, not an add-on:

- **Palette reset.** `--color-*: initial` first, so `bg-blue-500`,
  `text-white`, `bg-black` compile to nothing; only the static keywords
  `transparent`, `current`, `inherit` survive. Every colour role (core and
  translucent) is `--color-<role>: var(--stapel-<role>)`, so light/dark and
  brand overlays switch at runtime. White and black are roles when a design
  needs them.
- **`dark:` follows `data-theme="dark"`** (`@custom-variant dark`), the
  attribute the runtime stamps — not `prefers-color-scheme`.
- **Scales under the theme's names**: radius (`rounded-md`), type
  (`font-sans`, `text-md` with its line-height, `font-semibold`), shadow
  (`shadow-low` … from `elevation`), blur (`blur-md`, `backdrop-blur-md`),
  breakpoints (`tablet:`, `desktop:`). Each namespace is reset first, so a
  stock name the theme does not define (`rounded-2xl`, `text-base`, `md:`)
  generates nothing. A theme name that means something else in stock Tailwind
  (`rounded-md` 8px vs stock 6px) is listed in the file header and in the
  manifest's `stockDivergence` — never silently redefined.
- **Spacing stays Tailwind's stock linear scale** (design-tool dev mode emits
  it).
- **Gradients** are static utilities `bg-gradient-<name>`.
- Under `--scope <brand>` the file is additive (no resets, no `dark`
  variant) and adds a `brand-<key>:` variant.

Beside it, **`tokens.manifest.json`** — the lint catalog (`tailwind@4` always
writes it; `--targets manifest` writes it alone):

```json
{
  "$schema": "@stapel/tokens/tokens-manifest@1",
  "scope": null,
  "attributes": { "theme": "data-theme", "themeDark": "dark", "brand": "data-brand" },
  "namespaces": {
    "color": ["border", "brand", "glass", "…"], "gradient": ["sheen"],
    "radius": ["full", "lg", "md", "none", "sm", "xl"], "text": ["2xl", "…", "xs"],
    "font": ["mono", "sans"], "font-weight": ["bold", "…"], "shadow": ["high", "low", "medium", "none"],
    "blur": ["lg", "md", "sm", "xl"], "breakpoint": ["desktop", "tablet"]
  },
  "colorKeywords": ["current", "inherit", "transparent"],
  "cssVars": ["--color-brand", "--stapel-brand", "…"],
  "stockDivergence": { "radius": { "md": { "stock": 6, "theme": 8 } } },
  "contrast": { "unmeasured": [{ "token": "glass-edge", "kind": "translucent", "reason": "…" }] }
}
```

`@stapel/eslint-plugin`'s `stapel/tailwind-token-classes` and its stylelint
preset read it. `--check` covers it like every other artifact.

### Composite surfaces: translucent and gradient roles

Glass-style designs are made of translucent fills, sheens, hairline highlights
and backdrop blur. They are theme entries, so none of them is a raw value in
project code:

```json
{
  "translucent": {
    "glass": {
      "light": { "ref": "gray.25", "alpha": 0.72 },
      "dark":  { "ref": "gray.900", "alpha": 0.6 },
      "over": "surface"
    },
    "glass-edge": {
      "light": { "ref": "gray.25", "alpha": 0.5 },
      "dark":  { "ref": "gray.25", "alpha": 0.12 },
      "use": "line",
      "unmeasured": "a hairline highlight over whatever scrolls behind the sheet"
    }
  },
  "gradients": {
    "sheen": {
      "type": "linear", "angle": 180,
      "light": [{ "ref": "gray.25", "alpha": 0.6, "at": 0 }, { "ref": "gray.25", "alpha": 0, "at": 100 }],
      "dark":  [{ "ref": "gray.900", "alpha": 0.6, "at": 0 }, { "ref": "gray.900", "alpha": 0, "at": 100 }],
      "over": "surface"
    }
  },
  "scales": { "blur": { "sm": 8, "md": 12, "lg": 16, "xl": 24 } }
}
```

- A translucent role is a colour role: `--stapel-glass`, `bg-glass`,
  `border-glass-edge`, `bg-glass/50`. A gradient is `--stapel-gradient-sheen`
  and `bg-gradient-sheen`. Colours are ramp refs, never raw.
- **Contrast is honest.** A translucent colour has no contrast of its own, so
  every translucent role (and every gradient with a translucent stop) either
  names the opaque core role it sits on — `"over"`, then it is composited per
  mode and every text role (or the roles in `"fg"`) is checked at 4.5:1 on it,
  every stop of a gradient, worst stop wins; a `"use": "line"` role is checked
  at 3:1 against its backdrop — or states why no backdrop is knowable in
  `"unmeasured"`. Neither is a build error; `unmeasured` prints
  `NOT MEASURED` on every run and is listed in the manifest. Failures take the
  usual `contrastExceptions` entry (`bg` = the role or gradient name).

- `"over"` may name a core role **or a backdrop**, or a list of them; every
  candidate is measured and the worst wins. A `"use": "fg"` role is a
  translucent foreground (disabled text): it is measured where a
  `contrastPairs` entry names it, and reported `NOT MEASURED` otherwise. A
  role may be opaque in one mode (`alpha` 1 or omitted) and translucent in the
  other. A gradient stop may be a role (`{ "role": "glass", "at": 0 }`), and a
  radial gradient takes `"shape"`, `"size"` (a length — for a circle, its
  radius — or an extent keyword) and `"center": [x%, y%]`; any geometry key
  can be overridden per mode with `"light": { "stops": [...], "center": [...] }`.

### Backdrops and declared contrast pairs

What a translucent surface is measured over is declared, not assumed:

```json
{
  "backdrops": {
    "stage": [["page"], ["page@0", "halo-color"], ["page@2", "mist-color"]],
    "card":  [["stage", "glass"]]
  },
  "contrastPairs": [
    { "fg": "text-muted", "bg": ["card", "brand-subtle"], "min": 4.5, "label": "secondary text on a selected row" },
    { "fg": "focus-ring", "bg": "stage", "min": 3 }
  ]
}
```

A backdrop is a list of candidate stacks (bottom → top). A layer is a core or
translucent role, a gradient (each stop is a candidate) or `"<gradient>@<i>"`
(one stop); a backdrop name may start a stack. Translucent layers are
composited per mode in sRGB; a translucent foreground is composited over the
result; the worst candidate decides. A translucent layer with nothing opaque
beneath it is a build error. A failing pair takes a `contrastExceptions` entry
with `bg` = the stack joined by `>` (`"card>brand-subtle"`); `"mode"` may be
`["light", "dark"]`. The dictionary's own cross products (text on fills,
borders on surfaces) composite a translucent foreground the same way.

### Shadows, per-mode scales, type roles, surface bundles

```json
{
  "elevation": {
    "raised": {
      "light": [
        { "x": 0, "y": 2, "blur": 12, "color": { "ref": "gray.900", "alpha": 0.06 } },
        { "x": 0, "y": 1, "blur": 0, "inset": true, "color": { "ref": "gray.25", "alpha": 0.85 } }
      ],
      "dark": [{ "x": 0, "y": 4, "blur": 16, "spread": -2, "color": { "role": "glass-edge" } }]
    }
  },
  "scales": {
    "radii": { "tile": 20, "pill": 999 },
    "blur": { "frost": { "light": 8, "dark": 12 } },
    "dimensions": { "ring-width": 2, "ring-offset": { "light": 2, "dark": 3 } },
    "fontFamily": { "display": { "stack": "'Display Sans', system-ui, sans-serif", "weights": [600, 700] } },
    "type": {
      "eyebrow": { "family": "display", "size": 11, "lineHeight": 14, "weight": 600,
                   "letterSpacing": 1, "textTransform": "uppercase", "numeric": "tabular-nums" }
    }
  },
  "surfaces": {
    "panel": { "fill": "glass", "stroke": "glass-edge", "strokeWidth": 1, "shadow": "raised",
               "backdropBlur": "frost", "radius": "tile", "fallbackAlpha": 0.1 }
  },
  "typeBlocks": ["notice"],
  "roleGroups": { "rail": "the navigation rail and its labels" },
  "$replace": ["scales.radii"]
}
```

| Token | CSS variable(s) | Tailwind |
|---|---|---|
| layered shadow (`elevation`, string or layer list; `inset`, alpha or role colours) | `--stapel-elevation-<n>` per mode | `shadow-<n>` |
| blur, radius, dimension — a number or `{ light, dark }` | `--stapel-blur-<n>` / `-radius-<n>` / `-dimension-<n>` | `blur-<n>`, `backdrop-blur-<n>`, `rounded-<n>`; dimensions via `outline-(length:--stapel-dimension-<n>)` |
| font family with loaded `weights` | `--stapel-font-family-<n>` | `font-<n>` |
| type role (family + size + line-height + weight + letter-spacing + transform) | `--stapel-type-<n>-{size,line-height,weight,tracking}` | `type-<n>` (one `@utility`) |
| surface bundle (fill + stroke + shadow + backdrop blur + radius, no-`backdrop-filter` fallback fill) | `--stapel-surface-<n>-fallback` | `surface-<n>` (one `@utility`; the shadow composes with `ring-*`) |

- A type weight the family does not list in `weights` is a build error (the
  browser would synthesise it). With any type role defined, the stock
  `tracking-*` / `leading-*` steps are reset too.
- `typeBlocks` adds status families beside success / warning / error / info;
  each needs `<t>`, `<t>-bg`, `<t>-on`. With a `-fg` sub-role the gate
  measures `<t>-fg` on `<t>-bg` (else `<t>` on `<t>-bg`), and `<t>-on` on `<t>`.
- `roleGroups` names host colour families outside the dictionary; the
  manifest lists every role under `roles.dictionary` / `typeBlocks` /
  `groups` / `ungrouped`, and the build warns once about ungrouped roles.
- `$replace` lists sections the host owns outright (`core`, `translucent`,
  `gradients`, `elevation`, `surfaces`, `backdrops`, `typeBlocks`,
  `roleGroups`, `scales.<key>`): the default's roles or steps do not leak in.
- **Targets that cannot carry a token say so.** The bin prints, and the
  manifest's `coverage` records, what each target skipped: `tailwind@3`
  (translucent, gradient, type and surface roles), the design-system bridges
  (roles outside the default dictionary and composites; dictionary roles the
  theme no longer defines are listed as `missing`). `core` carries every token
  as variables, type roles and surfaces as their parts.

### Tailwind v3 (legacy)

Still on Tailwind 3? Import the legacy adapter instead of `tailwind.css`:

```js
// tailwind.config.js
const stapelColors = require("@stapel/tokens/tailwind-v3.config.cjs").colors;
module.exports = { theme: { extend: { colors: stapelColors } } };
```

```css
@import "@stapel/tokens/tailwind-v3.css"; /* the RGB-triplet vars the config reads */
```

## Never

- **hex/rgb/hsl literals in components** — hex is born only in ramps.
- **raw ramps in components** (`gray.500`, `@stapel/tokens/raw`) — that subpath
  is for theme-config + the design-system showcase only (lint-guarded, G2).
- **Tailwind arbitrary values with interpolation** (`` `bg-[${x}]` ``) — the JIT
  cannot see them ("works in dev, breaks in prod"). Use a token utility.

## Curated palettes (`palettes.standard.json`)

`@stapel/tokens/palettes.standard.json` is the set of ready brand palettes:

```json
{ "palettes": [{ "name": "ocean", "random": true, "ramps": { "brand": { "100": "#e6f2fb", "…": "…" } } }] }
```

To use one, copy its `ramps` into your `stapel.theme.json` and run
`stapel-tokens`. Roles do not change: `ramps.brand` carries exactly the steps
of the default theme's ramp (100, 300, 400, 500, 700, 900), and `default`
equals that ramp.

- **Names are append-only.** A published name is never renamed or removed, and
  new entries go to the end of the list.
- **The file is vendored byte-for-byte** by generators: two-space JSON, fixed
  key order, trailing newline, no reference to any other file.
- **`random: true`** marks the pool a generator may pick from. Palettes that
  collide with the error or warning colour (`crimson`, `amber`) stay available
  by name only. `success` and `info` are not checked: `forest` is close to
  `success` and `ocean` to `info` (ΔE OK under 0.03), and both are in the pool.

Every palette is gated in light and dark (`src/gen/palettes.mjs`,
`test/palettes.test.ts`): the full theme contract, plus text on `brand` /
`brand-hover` / `brand-active` and `brand` / `brand-hover` text on
`brand-subtle` at 4.5:1, and `focus-ring` on every surface and on
`brand-subtle` at 3:1. These extra pairs apply to this set only, never to a
host's own theme. The random pool also holds:

- accents at least 25° of OKLCH hue away from `error` and `warning` (an accent
  with chroma under 0.05 is a grey and is exempt);
- accents at least ΔE OK 0.05 apart in each mode, from each other and from
  `error` and `warning`: 2.5 times the just-noticeable difference.

These role-level distances are checked in this package. antd dims the accent in
dark, so the same distances as painted, and what antd derives from a palette,
are checked in `@stapel/tokens-antd`: after a ramp edit run both suites.

## Package surface

- `@stapel/tokens` — `cssVar`, `colors`, the scales (`spacing`/`radii`/
  `elevation`/`fontSize`/…), `breakpoints` + helpers, and the typed name union
  (`CoreTokenName`/`TokenName`/`StapelVar`).
- `@stapel/tokens/tokens.css` — the generated stable-core stylesheet.
- `@stapel/tokens/tailwind.css` — the Tailwind v4 `@theme` adapter (default).
- `@stapel/tokens/tokens.manifest.json` — the lint catalog for the default theme.
- `@stapel/tokens/tailwind-v3.css` + `@stapel/tokens/tailwind-v3.config.cjs` —
  the legacy Tailwind v3 adapter (RGB triplets + JS config).
- `@stapel/tokens/raw` — L1 ramps (theme-config / showcase only).
- `@stapel/tokens/theme.default.json` — the source, for hosts to copy + edit.
- `@stapel/tokens/palettes.standard.json` — the curated brand palettes.
- `bin/stapel-tokens.mjs` (`stapel-tokens` on PATH once installed) — the generator.
- `manifest.json` / `llms.txt` — machine- and LLM-readable self-description.

## Notes

- Standalone-buildable; the npm tarball ships `src/` + `bin/` + the generated
  artifacts (frontend-standard §7). `build` is just `tsc` (the bin/generator
  are plain ESM, not compiled) — generated files are committed.
- Regenerate after editing `theme.default.json`: `pnpm gen:tokens`
  (drift gate: `pnpm gen:tokens:check`).
