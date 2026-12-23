# @stapel/tokens

## 0.10.0

### Minor Changes

- 5858300: Curated brand palettes ship as `@stapel/tokens/palettes.standard.json`: twelve named brand ramps (`default`, `ocean`, `forest`, `crimson`, `graphite`, `amber`, `olive`, `teal`, `violet`, `purple`, `magenta`, `rose`), ten of them marked `random: true` for generators that pick one. Every role pair of the theme contract passes WCAG AA for every palette, in light and dark. A random palette also keeps its distance from the error and warning colours and from the other random palettes; `forest` stays close to `success` and `ocean` to `info`. Names are append-only. The default theme and the role dictionary are unchanged.

  What changed visually: nothing in this package.

## 0.9.0

### Minor Changes

- 62e2d9e: `tailwind@4` is now a token-clean Tailwind theme: it resets the stock palette
  (`--color-*: initial`; only `transparent`, `current`, `inherit` survive), binds
  `dark:` to the `data-theme="dark"` attribute instead of `prefers-color-scheme`,
  and emits radius, type (family, size + line-height, weight), shadow, blur and
  breakpoint scales under the theme's names with each stock namespace reset
  first (Tailwind's stock spacing is kept). Theme names that differ from the same
  stock Tailwind name are listed in the file header and the manifest.

  New theme sections for glass-style surfaces: `translucent` roles
  (`{ ref, alpha }` per mode, `--stapel-<role>`, `bg-<role>`), `gradients`
  (`--stapel-gradient-<name>`, `bg-gradient-<name>`) and `scales.blur`. Their
  contrast is measured over a declared opaque backdrop (`over`), or the role says
  why it cannot be (`unmeasured`) and the build prints NOT MEASURED — never a
  silent pass.

  New artifact `tokens.manifest.json` (written by `tailwind@4`, or alone with
  `--targets manifest`, drift-gated by `--check`): every utility-addressable token
  per namespace, the declared CSS variables, the runtime attributes, stock-name
  divergences and the unmeasured surfaces. Exported as
  `@stapel/tokens/tokens.manifest.json` for the default theme. Every generated
  stylesheet now starts with the `@stapel/tokens:generated` marker comment.

  The theme schema expresses a complete glass-style design system:

  - `"$replace"`: host sections that replace the default instead of merging
    (`core`, `translucent`, `gradients`, `elevation`, `surfaces`, `backdrops`,
    `typeBlocks`, `roleGroups`, `scales.<key>`).
  - Shadows as per-mode layer lists (`inset`, alpha ramp colours or a colour
    role) in `elevation`; blur, radius and the new `scales.dimensions`
    (`--stapel-dimension-<name>`) take a number or `{ light, dark }`.
  - Font families with their loaded `weights`; composite type roles
    (`scales.type`: family, size, line-height, weight, letter-spacing,
    text-transform, numeric) as one `@utility type-<name>` each; a weight the
    family does not load is a build error; with type roles defined the stock
    `tracking-*` / `leading-*` steps are reset.
  - Surface bundles (`surfaces`: fill + stroke + shadow + backdrop blur + radius,
    with a no-`backdrop-filter` fallback fill) as one `@utility surface-<name>`.
  - Radial gradients with `size` and `center`, per-mode geometry, role stops.
  - `typeBlocks` (host status families; a `-fg` sub-role moves the gate to
    `-fg` on `-bg`) and `roleGroups`; the manifest lists every role by family
    and the build warns about ungrouped ones.
  - Contrast over declared `backdrops` (candidate stacks of roles, gradients,
    single stops; worst wins) and host `contrastPairs` (fg over a composited
    stack, translucent foregrounds composited too); `over` takes backdrops and
    lists; `"use": "fg"`; the dictionary cross products composite translucent
    foregrounds; one `contrastExceptions` entry may cover both modes.
  - New manifest namespaces `type`, `surface`, `dimension`, plus `roles`,
    `ramps` and `coverage`; the bin names, per target, the roles it cannot
    express (`tailwind@3`: translucent, gradient, type, surface; the
    design-system bridges: roles outside the dictionary, and dictionary roles
    the theme no longer defines).

## 0.8.1

### Patch Changes

- ba0ab41: Contrast gate is a cross product, and dark chrome is legible.

  The gate checked a hand-picked list — `text`/`text-muted` on three surfaces, `link` and `focus-ring` on `surface` only, no `text-subtle`, and `border`/`border-subtle` exempted as "decorative". A live dark stand (video-react) measured what the list left out: tertiary text 4.11:1 and the input outline 1.70:1 / the divider 1.24:1 on `surface-raised`. Now every neutral text role (`text`, `text-muted`, `text-subtle`, `link`, `link-hover`) is checked at AA 4.5:1 on every fill text sits on (the four surfaces, `brand-subtle`, the four status tints), `focus-ring` at 3:1 on every surface, and `border`/`border-subtle` at the same 3:1 on every surface as kind `decorative` (WCAG 1.4.11 exempts a boundary something else carries — a failing pair still needs a documented exception whose reason names that fill or shadow), in both modes. `TEXT_ROLES`, `TEXT_FILL_ROLES`, `UI_ROLES`, `DECORATIVE_ROLES`, `UI_FILL_ROLES` are exported beside `CONTRAST_PAIRS`.

  Default theme. Dark: `text-subtle` gray.500 → new gray.450 `#959ca9` (4.11 → 5.7:1 on raised), `border` gray.700 → gray.500 `#7b828f` (1.70 → 4.1:1), `border-subtle` gray.800 → new gray.550 `#6b737f` (1.24 → 3.3:1). Light: `text-subtle` gray.500 → new gray.575 `#636b77` (3.9 → 5.4:1 on white, 3.4 → 4.8:1 on `brand-subtle`); `text-muted` stays above it. Three gray steps (450, 550, 575) join the standard ramps. Light `border`/`border-subtle` stay at the reference's light outlines by owner decision and are the only `contrastExceptions` left (each reason names what bounds the component instead).

## 0.8.0

### Minor Changes

- 9b489ef: `page-gutter` — the first scale role whose value changes with the viewport.

  How far a page's content sits from the edge of the window cannot be one
  number (24px on a 390px phone is a tenth of the screen spent on nothing) and
  must not be each component's own guess, which is what it was: a shell, a
  category page and a search page each picked a spacing step, and a page
  composed of the three had three different left edges down one window.

  The generator gains a `scales.responsive` section — roles authored as SPACING
  STEP names (so they stay on the scale a theme retunes in one place) with one
  value per breakpoint. It emits mobile-first: the narrowest value in the base
  `:root` block, then one `@media (min-width: …)` arm per wider breakpoint,
  outside the light/dark pair because a gutter is not a colour. `page-gutter`
  ships as phone `space-1` / tablet `space-2` / desktop `space-5`, reachable as
  `var(--stapel-page-gutter)`, `cssVar("page-gutter")` and the new `responsive`
  export.

  `@stapel/eslint-plugin`: `stapel/valid-token-name` reads the responsive roles
  off the token manifest instead of calling `cssVar("page-gutter")` an unknown
  colour role — a responsive role is the one scale namespace with no prefix on
  the wire, and the skip list stays data-driven rather than hardcoded.

## 0.7.0

### Minor Changes

- 3a1759b: Control SHAPE becomes a host token axis, read live like every colour role.

  Mechanism decision (checked against the schema first, per §68 "one
  dictionary"): the radius and type axes ALREADY exist — the generator emits
  `--stapel-radius-*` and `--stapel-font-size-*` from `scales`, and the bridge
  roles (`bridgeRadiusRole`/`bridgeFontSizeRole` = `md`) already name which
  step antd's seeds map to — so NO `--stapel-control-radius` /
  `--stapel-control-font-size` twins were minted: `toAntdTheme` now reads the
  existing `--stapel-radius-md` / `--stapel-font-size-md` LIVE off the
  document (fallback: the compiled-in 8 / 16, exactly as before). Control
  HEIGHT had no axis at all, so the dictionary grew one instead of the bridge
  inventing a private name: `@stapel/tokens` adds `scales.controls`
  (`height: 32`, `height-phone: 44`) to `theme.default.json`, the generator
  emits `--stapel-control-height` / `--stapel-control-height-phone` beside the
  other scales (tokens.ts exports `controls` + `ControlAxisName`; manifest
  lists the scale), and a host overrides control height the same way it
  overrides its brand — edit `stapel.theme.json`, regenerate.

  `@stapel/tokens-antd`: `toAntdTheme` sets `controlHeight` from the live
  `--stapel-control-height` (default 32 — antd's own seed, so an un-themed
  host renders byte-identically); `SkinTheme`'s phone touch floor reads
  `--stapel-control-height-phone` live (new export `livePhoneControlHeight`;
  `phoneTouchFloorCss` gains an optional height argument;
  `PHONE_CONTROL_HEIGHT` stays exported at the dictionary's 44 default). The
  live reads follow the existing mode-match discipline (`readLiveCssVar`):
  absent property, no DOM, or a document in the other mode → today's exact
  values.

## 0.6.0

### Minor Changes

- 042a088: `stapel-tokens --scope <brand-key>`: a second brand's tokens beside the first.

  Two brands on one build need two role dictionaries in one bundle, chosen at
  runtime. Emitting them as two default sets is not that — the second overwrites
  the first, in the output directory and again in the cascade.

  `--scope northgate` emits the same theme as an OVERLAY:

  - selectors become `:root[data-brand="northgate"]` and
    `:root[data-brand="northgate"][data-theme="dark"]`, which out-rank the unscoped
    pair by specificity, so both stylesheets can be imported in either order and
    the attribute decides;
  - every output filename gains a `.<key>` infix — `tokens.northgate.css`,
    `tailwind.northgate.css` — so a scoped run and the default run coexist in one
    `--out` directory instead of clobbering each other;
  - `--check`, the drift gate, reads the scoped filenames too;
  - the key must match `[a-z0-9-]+`: it lands in a selector and in a filename;
  - `--pkg` is refused alongside it — the self artifacts (`tokens.ts`, `raw.ts`,
    `manifest.json`, `llms.txt`) describe the package, not a brand.

  The `tailwind@3` RGB block is scoped with the core: an unscoped triplet
  emitted from a brand's theme would repaint the other brand's host, which is
  the one thing `--scope` exists to prevent. Unscoped output is byte-identical
  to before.

  `<html data-brand>` is written at runtime by `@stapel/core`'s
  `<SiteProvider>`, from the host's own `site/` document.

## 0.5.1

### Patch Changes

- f9d8b66: Token palette demo: every cell now prints and copies its value (literal hex for the raw ramps, the runtime-resolved colour for the neutral roles so it follows `data-theme`), the scales draw real specimens (a bar of that width, a box with that corner, a glyph at that size), and the grids stay multi-column at 390px — the phone page drops from 19,004px to 4,163px.

## 0.5.0

### Minor Changes

- a86ced9: §68 — colour tokens move to a neutral, design-system-agnostic role dictionary (`surface`/`surface-raised`/`surface-sunken`/`surface-overlay`, `text`/`text-muted`/`text-subtle`/`text-on-accent`, `border`/`border-subtle`/`focus-ring`, `brand`/`brand-hover`/`brand-active`/`brand-subtle`, `link`/`link-hover`, and `success`/`warning`/`error`/`info` × `{base, -bg, -border, -on}`). Breaking, shipped as minor per the postmortem versioning law (alpha, no stable consumers frozen on the old names yet):

  - **Old ad-hoc names are gone**: `accent`, `background-*-subtle`, `upperground-*`, `icon-*`, `text-invert`, `overlay`, and the whole L3 component-token tier (`button-primary-bg`, `card-bg`, `card-border`, `link-text`, ...) no longer exist. No compatibility alias layer — the dictionary is flat now: a role name IS the CSS var suffix (`--stapel-<role>`, no more `--stapel-color-<role>` + separate `--stapel-<component>`).
  - **The generator ships as a bin**: `@stapel/tokens` now exposes `stapel-tokens` (package.json `bin`), so a host runs it directly (`npx stapel-tokens --theme ./stapel.theme.json --out ./dir`) instead of vendoring/forking the engine. The engine itself moved from an unpublished `scripts/tokens-lib.mjs` into the published `src/gen/`.
  - **Merge-contract**: a host's `stapel.theme.json` deep-merges OVER `theme.default.json` (`mergeTheme`, unit-tested) — the host wins on every leaf it defines, everything else falls through to the default.
  - **Versioned Tailwind adapters** (owner follow-up, "Tailwind 5 won't break us"): the generator always emits a version-independent stable core (`tokens.css`, plain `--stapel-<role>` vars) plus addressable adapters — `tailwind@4` (default, `@theme`, no RGB) and `tailwind@3` (legacy, RGB triplets + a `theme.extend.colors` config snippet), both owned in the bin so a host never forks either. A future `tailwind@5` is one more adapter, additive.
  - **tokens-antd / tokens-mui** read the new roles directly (`colors["brand"]`, `colors["surface-raised"]`, ...) — the old `bridgeColorRoles` indirection table is gone since the neutral dictionary already speaks the bridges' vocabulary. `tokens-antd` keeps its live-CSS-var read (a host's brand colour flows through even to antd's seed-token derivation) and gains `colorTextTertiary`/`colorBgElevated` mappings (`text-subtle`, `surface-overlay`).

  Not published — versions bumped and changeset queued for the coordinator to publish after acceptance.

## 0.4.0

### Minor Changes

- 48188d9: Add the design-system **bridge role table** (`bridgeColorRoles`,
  `bridgeRadiusRole`, `bridgeFontSizeRole` + the `BridgeColorRole` type;
  frontend-guidelines §2.4). This is the SINGLE L2-core-token → neutral-role
  mapping that both `@stapel/tokens-antd` and `@stapel/tokens-mui` consume, so the
  two design-system theme bridges cannot drift. Hand-written (like the breakpoint
  helpers), not part of the generated surface; no token values change.

### Patch Changes

- 2c22f06: WCAG contrast check for the core-token grid — WARNING only, not a build gate
  (user decision Q10a, 2026-07-08): tighten to an error once ramps/host palettes
  stabilise; this v1 must never break `pnpm gen:tokens` or CI.

  - New `scripts/contrast.mjs`: pure WCAG relative-luminance / contrast-ratio
    calculator (`hexToRgb`, `relativeLuminance`, `contrastRatio`), plus an
    explicit, curated `CONTRAST_PAIRS` contract — the "intentional" fg/bg pairs
    implied by the L2 naming grid (background/upperground/text/icon/border ×
    role) that must stay legible: text-on-background pairs (AA normal text,
    4.5:1) and icon/border/focus-ring-on-background pairs (WCAG 1.4.11 non-text
    contrast, 3:1). `checkContrastPairs` skips any pair whose fg/bg token isn't
    defined on a given theme (custom/host themes needn't cover the whole grid)
    and any non-hex resolved value (e.g. the `scrim` ramp's rgba).
  - `tokens-lib.mjs`'s `validateTheme` now runs `checkContrastPairs` against both
    themes' resolved core tokens and appends any hits to its existing `warnings`
    array (same convention as the grid-conformance warning) —
    `⚠ contrast: <fg> на <bg> (<theme>) = X.X:1 < <threshold> (WCAG AA)`. No new
    error path; `gen:tokens`/`gen:tokens:check` stay green.
  - Fixed a latent crash in `resolveRef`: an unpaired/non-string core-token ref
    (already an `errors`-reported case) made it throw instead of resolving to
    `undefined`, which the new contrast pass would otherwise have hit for any
    theme with a structural error.
  - Against the shipped default palette (`theme.default.json`), this surfaces 6
    warnings (both themes counted): `text-negative`/`background-negative-subtle`
    (light, borderline ~4.49:1), `text-on-accent`/`accent` (dark, 2.3:1), and
    `border-primary`/`background-primary` + `border-secondary`/
    `background-secondary` in both themes (borders are intentionally subtle
    today — flagged for a future palette pass, not fixed here).
  - Tests: `test/contrast.test.ts` (calculator unit tests — white/black = 21:1,
    a colour against itself = 1:1, symmetry, non-hex → `null`, a known-failing
    pair, `checkContrastPairs` warn/no-warn/skip cases) and two new cases in
    `test/tokens-lib.test.ts` proving an intentionally-failing pair warns while
    `errors` stays empty (i.e. `gen:tokens` still exits 0).

## 0.2.0

### Minor Changes

- a6c34e2: Design-system showcase (frontend-guardrails §4, task G7): `defineDemo` + a
  generated viewer + the headless-coverage completeness gate.

  **New package `@stapel/showcase`** — the demo SOURCE format. `defineDemo({ id,
title, description, component, covers?, flow?, tokens?, decorator?, variants })`
  is a literal, statically-extractable registration (mirrors `defineEvent`), plus
  `renderDemoVariant`/`variantIds` for stories and smoke tests. Viewer-agnostic:
  one `defineDemo` feeds four projections that can't drift from the component.

  **Hybrid viewer** (user-approved deviation from the spec's self-rolled Vite
  shell): the format stays ours; the VIEWER is a commodity. `gen:demos` projects
  each demo into CSF, and a thin private **Ladle** app (`@stapel/showcase-viewer`,
  Vite) renders them — chosen over Storybook for a clean, light pnpm-monorepo fit.
  `pnpm showcase` serves the whole workspace; the theme toggle drives
  `data-theme`, so demos re-theme through the G1 tokens with no JS in the token
  layer. The viewer is introspection-only — not published, not in any prod bundle
  (§5).

  **`gen:demos` driver + drift gate + completeness gate.** From
  `demo/**/*.demo.tsx` it emits `demo/generated/demos.json` + CSF stories
  (byte-stable, `pnpm gen:demos:check`), and enforces §4.2: every headless
  component a pair exports must be covered by ≥1 demo, else CI is red. Demos embed
  into `manifest.demos` + `llms.txt` (canonical compiled/linted/rendered examples)
  via `gen:manifest`.

  **`@stapel/eslint-plugin`**: new rule `demo-literal-meta` (recommended preset) —
  keeps `defineDemo` meta literal so extraction stays possible, the analogue of
  `event-literal-meta`.

  **`@stapel/auth-react`**: 13 demos covering all 14 headless exports (OTP,
  passkey login/registration, QR are the rich pilots; the rest mount + show their
  bag state). Demos are first-class code — token-styled (`cssVar`), i18n labels,
  flow-instrumented clicks (`data-analytics="flow"`), typechecked, linted with the
  product ruleset, and smoke-rendered. The pair's completeness gate is green.

  **`@stapel/tokens`**: a `Token palette` auto-demo that enumerates the generated
  token surface (L1 ramps, L2 core live var-refs, L3 component, scales) — always
  reflects the catalog, never a hardcoded list.

- f23c7f3: Retrofit `@stapel/tokens` to the frontend-guardrails three-tier contract (§1).

  The source of truth is now **`theme.default.json`**, not TypeScript. A driver
  (`pnpm gen:tokens`, drift-gated by `pnpm gen:tokens:check`, same family as
  `gen:api`/`gen:flows`) resolves it into committed generated artifacts:
  `src/generated/tokens.css`, a typed `src/generated/tokens.ts` (name unions +
  typed `cssVar`), `src/generated/raw.ts` (the `@stapel/tokens/raw` subpath), and
  `src/generated/tailwind.css` (a Tailwind v4 `@theme` bridge), plus the package's
  `manifest.json`/`llms.txt`.

  Three levels, with the invariants enforced by construction:

  - **L1 raw ramps** carry hex and are **never emitted as CSS custom properties** —
    there is no `--stapel-raw-*` to reference (bypass closed by absence of API);
    hex is born only in ramps.
  - **L2 core tokens** are each **exactly a `{light,dark}` pair** of `<ramp>.<step>`
    refs — an unpaired token, a hex, or a dangling step is a **build error** with a
    teaching message. Emitted as `:root` + `[data-theme="dark"]`.
  - **L3 component tokens** are each **exactly one core-token ref**, emitted as a
    `var()` reference, so a theme-dependent component token is syntactically
    impossible (light/dark ends at L2).

  Public API (`colors`, `cssVar`, the scales, `breakpoints` + helpers) is
  preserved. Non-breaking for the only consumer (`@stapel/core` uses
  `breakpoints`). Internal-only additions/removals: adds typed unions
  (`CoreTokenName`, `ComponentTokenName`, `StapelVar`), `componentTokens`, and the
  `./raw` / `./tailwind.css` / `./theme.default.json` subpaths; removes the
  internal `generateTokensCss()` runtime helper (CSS is now a generated artifact).
