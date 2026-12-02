---
"@stapel/tokens": minor
---

`tailwind@4` is now a token-clean Tailwind theme: it resets the stock palette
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
