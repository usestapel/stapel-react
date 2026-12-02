// Pure, side-effect-free token engine for @stapel/tokens (§68 — neutral
// colour-role dictionary; frontend-guardrails §1). The `stapel-tokens` bin
// (../../bin/stapel-tokens.mjs) is a thin CLI wrapper around this; the
// package's own tests import THESE functions directly to assert validator
// errors, so the dictionary invariants are unit-covered without shelling out.
//
// Lives under `src/gen/` — inside the PUBLISHED package (§68 Phase 1 gate: "a host
// does not need to vendor/fork the generator"). A host installs
// `@stapel/tokens`, runs the `stapel-tokens` bin over its own
// `stapel.theme.json`, and gets the same artifacts this repo commits for its
// own default theme.
//
// ONE LEVEL of colour token: a "role" (§68 dictionary — surface/text/border/
// brand/link families + success/warning/error/info types). Each role is
// EXACTLY a {light,dark} pair of `<ramp>.<step>` refs, resolved to hex and
// emitted as `--stapel-<role>`. There is no component (L3) indirection —
// design-system bridges (tokens-antd, tokens-mui) translate roles straight
// into their own theme fields, and Tailwind's `@theme` aliases a Tailwind
// colour per role to the same CSS var. Hex is born ONLY in `ramps` (L1),
// never in `core`.
//
// VERSIONING (§68 "emitter versioning"): the stable core (`renderCss`)
// is emitted unconditionally — a version-independent CSS substrate. Tailwind
// gets two addressable, coexisting adapters on top of it: `tailwind@4`
// (default; `@theme`, no RGB) and `tailwind@3` (legacy; RGB triplets + a JS
// config snippet for `rgb(var(..)/<alpha>)`). A future `tailwind@5` is one
// more adapter, additive — never a rewrite of the core.
//
// Everything is deterministic + byte-stable: keys are sorted, numbers
// canonicalised, no timestamps — same input, same bytes.

import { checkContrastPairs, contrastExceptionKey, contrastPairsFor, hexToRgb } from "./contrast.mjs";
import { validateSurfaces, resolveSurfaces, checkSurfaceContrast } from "./surfaces.mjs";
import {
  applyReplace,
  classifyRoles,
  familyStack,
  isModed,
  modeValues,
  MODED_SCALES,
  resolveBundles,
  resolveType,
  shadowCss,
  surfaceUtilities,
  typeUtilities,
  typeVarLines,
  validateComposites,
} from "./composites.mjs";

export const PREFIX = "--stapel";

/**
 * The attribute the dark half of every emitted stylesheet is keyed on, and
 * its dark value. The runtime (`@stapel/shell-react/theme`'s
 * `applyThemePreference`, `@stapel/tokens-antd`'s `THEME_ATTRIBUTE`) stamps
 * exactly this on the document; the Tailwind `dark:` variant follows it.
 */
export const THEME_ATTRIBUTE = "data-theme";
export const THEME_DARK_VALUE = "dark";
/** The attribute a `--scope` brand overlay is keyed on (`<SiteProvider>`). */
export const BRAND_ATTRIBUTE = "data-brand";

/**
 * First-comment marker of every stylesheet this generator writes. The
 * stylelint preset exempts a file from the raw-colour rule by this marker —
 * generated token files are where hex is born — never by its path.
 */
export const GENERATED_MARKER = "@stapel/tokens:generated";

const RAMP_STEP_RE = /^[a-z][a-z0-9]*\.[a-z0-9]+$/i;
const COLORish_RE = /#|rgba?\(|hsla?\(/i;

function kebab(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function sortedEntries(record) {
  return Object.entries(record).sort(([a], [b]) => (a < b ? -1 : b < a ? 1 : 0));
}

function px(value) {
  return value === 0 ? "0" : `${String(value)}px`;
}

/** Merge a host theme's custom ramps on top of the built-in standard ramps. */
export function mergeRamps(standardRamps, themeRamps) {
  const merged = {};
  for (const [name, steps] of sortedEntries({ ...standardRamps, ...themeRamps })) {
    if (name.startsWith("_")) continue; // drop `_comment`
    merged[name] = { ...steps };
  }
  return merged;
}

/**
 * Deep-merge a host `stapel.theme.json` OVER `theme.default.json` (§68 Phase 1
 * merge-contract): the host wins on every LEAF it defines; anything it
 * doesn't touch falls through to the default. Ramps are merged via
 * {@link mergeRamps} (same rule — host ramp names/steps win); every other
 * top-level section (`core`, `scales`, `elevation`) merges key-by-key,
 * recursing into plain objects and replacing (not concatenating) arrays and
 * scalars. `_comment` keys are carried through untouched (dropped later by
 * `mergeRamps`/render, never by this function).
 */
export function mergeTheme(defaultTheme, hostTheme) {
  if (!hostTheme || Object.keys(hostTheme).length === 0) return defaultTheme;
  const out = { ...defaultTheme };
  for (const [key, value] of Object.entries(hostTheme)) {
    if (key === "ramps") {
      out.ramps = mergeRamps(defaultTheme.ramps ?? {}, value ?? {});
      continue;
    }
    const base = defaultTheme[key];
    out[key] = deepMergeLeaves(base, value);
  }
  // `$replace`: sections the host owns outright (its role set is complete and
  // the default's extra roles/steps must not leak into it).
  return applyReplace(out, hostTheme);
}

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function deepMergeLeaves(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) return override;
  const out = { ...base };
  for (const [k, v] of Object.entries(override)) {
    out[k] = deepMergeLeaves(base[k], v);
  }
  return out;
}

/** Resolve a `<ramp>.<step>` reference to a raw hex/colour value. */
function resolveRef(ramps, ref) {
  if (typeof ref !== "string") return undefined;
  const dot = ref.indexOf(".");
  if (dot === -1) return undefined;
  const ramp = ref.slice(0, dot);
  const step = ref.slice(dot + 1);
  return ramps[ramp]?.[step];
}

/**
 * Validate the role dictionary. Returns { errors, warnings } (arrays of
 * strings). A non-empty `errors` means the build must fail (bin exits
 * non-zero). Messages are teaching messages — localised to match the spec's
 * examples.
 */
export function validateTheme(theme, ramps) {
  const errors = [];
  const warnings = [];
  const core = theme.core ?? {};

  const rampStepList = (ramp) =>
    ramps[ramp] ? Object.keys(ramps[ramp]).join(", ") : "";

  // ── every role is EXACTLY a {light,dark} pair of ramp refs ────────────────
  for (const [name, def] of sortedEntries(core)) {
    if (name.startsWith("_")) continue;
    for (const mode of ["light", "dark"]) {
      const ref = def?.[mode];
      if (ref === undefined || ref === null || ref === "") {
        errors.push(
          `tokens: role "${name}" — missing value for "${mode}" (a role must be a ` +
            `{light,dark} pair)`
        );
        continue;
      }
      if (COLORish_RE.test(ref)) {
        errors.push(
          `tokens: role "${name}".${mode} → "${ref}" — refs must be ` +
            `<ramp>.<step>; raw hex is forbidden in the core section (add a step ` +
            `to the ramp instead)`
        );
        continue;
      }
      if (!RAMP_STEP_RE.test(ref)) {
        errors.push(
          `tokens: role "${name}".${mode} → "${ref}" — expected a <ramp>.<step> ` +
            `reference`
        );
        continue;
      }
      const dot = ref.indexOf(".");
      const ramp = ref.slice(0, dot);
      const step = ref.slice(dot + 1);
      if (!ramps[ramp]) {
        errors.push(
          `tokens: role "${name}".${mode} → "${ref}" — no such ramp "${ramp}"`
        );
        continue;
      }
      if (ramps[ramp][step] === undefined) {
        errors.push(
          `tokens: role "${name}".${mode} → "${ref}" — no such step in ramp ` +
            `"${ramp}" (available: ${rampStepList(ramp)})`
        );
      }
    }
  }

  // ── Contrast contract — a real GATE (§68 Phase 6, 2026-07-18; supersedes the
  // v1 "warning only" of user decision Q10a now that the palettes have
  // stabilised): a failing pair is a build ERROR, unless the theme carries a
  // documented exception for that exact pairing in `contrastExceptions`.
  // Resolved independently of the structural errors above — a pair with an
  // invalid ref just resolves to undefined and is skipped by
  // checkContrastPairs, so a structural error is never double-reported as a
  // contrast failure.
  const resolvedForContrast = {};
  for (const [name, def] of sortedEntries(core)) {
    if (name.startsWith("_")) continue;
    resolvedForContrast[name] = {
      light: resolveRef(ramps, def?.light),
      dark: resolveRef(ramps, def?.dark),
    };
  }

  // `contrastExceptions`: an explicit, per-pairing escape hatch (documented
  // author override — frontend-guardrails "the gate must not be a
  // straitjacket for a genuinely-intentional exception"). Each entry is
  // `{ fg, bg, mode, reason }` — `reason` is REQUIRED and non-empty, so an
  // exception can never be silent; it shows up verbatim in the (still
  // surfaced, non-fatal) warning. An exception that doesn't match any actual
  // failure, or is missing its reason, is itself a validation error — it
  // must not be possible to accumulate dead/unreasoned entries.
  const exceptions = Array.isArray(theme.contrastExceptions) ? theme.contrastExceptions : [];
  const exceptionByKey = new Map();
  for (const exc of exceptions) {
    const { fg, bg, mode } = exc ?? {};
    if (!fg || !bg || !mode) {
      errors.push(
        `tokens: contrastExceptions entry ${JSON.stringify(exc)} — requires ` +
          `"fg", "bg", "mode"`
      );
      continue;
    }
    if (typeof exc.reason !== "string" || exc.reason.trim() === "") {
      errors.push(
        `tokens: contrastExceptions "${fg}:${bg}:${mode}" — requires a non-empty ` +
          `"reason" field (a documented exception, not a silent one)`
      );
      continue;
    }
    const modes = Array.isArray(mode) ? mode : [mode];
    if (modes.some((m) => m !== "light" && m !== "dark")) {
      errors.push(`tokens: contrastExceptions "${fg}:${bg}" — "mode" is "light", "dark" or both as an array`);
      continue;
    }
    for (const m of modes) exceptionByKey.set(contrastExceptionKey(fg, bg, m), exc.reason);
  }

  // Composite surfaces (translucent roles, gradients): structure first; the
  // contrast of a surface is only computed when its structure is sound.
  const surfaceErrors = validateSurfaces(theme, ramps);
  errors.push(...surfaceErrors);
  const composite = validateComposites(theme, ramps, theme);
  errors.push(...composite.errors);
  warnings.push(...composite.warnings);
  const surfaceContrast =
    surfaceErrors.length === 0
      ? checkSurfaceContrast(theme, ramps)
      : { failures: [], unmeasured: [] };
  for (const u of surfaceContrast.unmeasured) {
    warnings.push(
      `contrast: NOT MEASURED — ${u.kind} "${u.token}" declares no backdrop ` +
        `(reason: ${u.reason}). Text on it is unchecked by this gate.`
    );
  }

  // The dictionary's cross products and type-block pairs; a translucent
  // foreground (an outline at 10% in one mode) is composited over the fill.
  const translucentFg = {};
  if (surfaceErrors.length === 0) {
    for (const [name, t] of Object.entries(resolveSurfaces(theme, ramps).translucent)) {
      translucentFg[name] = { light: { hex: t.light.hex, alpha: t.light.alpha }, dark: { hex: t.dark.hex, alpha: t.dark.alpha } };
    }
  }
  const roleNames = new Set([...Object.keys(resolvedForContrast), ...Object.keys(translucentFg)]);
  const pairs = contrastPairsFor(roleNames, Array.isArray(theme.typeBlocks) ? theme.typeBlocks : []);
  const contrastFailures = [
    ...checkContrastPairs(resolvedForContrast, pairs, translucentFg),
    ...surfaceContrast.failures,
  ];
  const usedExceptionKeys = new Set();
  for (const failure of contrastFailures) {
    const reason = exceptionByKey.get(failure.key);
    if (reason !== undefined) {
      usedExceptionKeys.add(failure.key);
      warnings.push(`${failure.message} — documented exception: ${reason}`);
    } else {
      errors.push(failure.message);
    }
  }
  // A stale exception (nothing currently fails that pairing) is a validation
  // error too — the escape hatch must track real, live exceptions only.
  for (const [key, reason] of exceptionByKey) {
    if (!usedExceptionKeys.has(key)) {
      errors.push(
        `tokens: contrastExceptions "${key}" (reason: "${reason}") — this pair ` +
          `now passes contrast; the exception is stale (remove it)`
      );
    }
  }

  // ── responsive roles point at a real spacing step and a real breakpoint ──
  const scales = theme.scales ?? {};
  for (const [role, byBreakpoint] of sortedEntries(scales.responsive ?? {})) {
    if (role.startsWith("_")) continue;
    for (const [breakpoint, step] of sortedEntries(byBreakpoint ?? {})) {
      if (scales.breakpoints?.[breakpoint] === undefined) {
        errors.push(
          `tokens: responsive role "${role}" names breakpoint "${breakpoint}", ` +
            `which scales.breakpoints does not define`
        );
      }
      if (scales.spacing?.[step] === undefined) {
        errors.push(
          `tokens: responsive role "${role}".${breakpoint} → "${step}" — a ` +
            `responsive role's value is a SPACING STEP name, so the role stays ` +
            `on the scale a theme retunes in one place`
        );
      }
    }
  }

  return { errors, warnings };
}

/**
 * Resolve the theme into the shape the renderers consume. Throws (via the
 * bin) never — callers should run validateTheme first.
 */
export function resolveTheme(theme, ramps) {
  const core = {};
  for (const [name, def] of sortedEntries(theme.core ?? {})) {
    if (name.startsWith("_")) continue;
    core[name] = {
      light: resolveRef(ramps, def.light),
      dark: resolveRef(ramps, def.dark),
      lightRef: def.light,
      darkRef: def.dark,
    };
  }
  const scales = theme.scales ?? {};
  const { translucent, gradients } = resolveSurfaces(theme, ramps);
  const rolePaint = (role, mode) =>
    translucent[role]
      ? { hex: translucent[role][mode].hex, alpha: translucent[role][mode].alpha }
      : { hex: core[role]?.[mode], alpha: 1 };
  const elevation = {};
  for (const [name, def] of sortedEntries(theme.elevation ?? {})) {
    if (name.startsWith("_")) continue;
    elevation[name] = {
      light: shadowCss(def.light, ramps, rolePaint, "light"),
      dark: shadowCss(def.dark, ramps, rolePaint, "dark"),
    };
  }
  return {
    core,
    elevation,
    scales,
    responsive: resolveResponsive(scales),
    translucent,
    gradients,
    type: resolveType(scales),
    surfaces: resolveBundles(theme, translucent),
    roles: classifyRoles(theme),
    typeBlocks: Array.isArray(theme.typeBlocks) ? [...theme.typeBlocks].sort() : [],
    rampNames: Object.keys(ramps).filter((k) => !k.startsWith("_")).sort(),
  };
}

/**
 * `scales.responsive` — a role whose value is a SPACING STEP that changes with
 * the viewport, resolved to `{breakpoint: px}`.
 *
 * The one such role today is `page-gutter`: how far a page's content sits from
 * the edge of the window. It cannot be one number — 24px of margin on a 390px
 * phone is 12% of the screen spent on nothing — and it cannot be each
 * component's own guess either, which is what it was: a shell, a category page
 * and a search page each picked a spacing step, and a page composed of the
 * three had three different left edges down one screen.
 *
 * Authored as STEP NAMES, never pixels, so the role stays on the scale a theme
 * can retune in one place (`scales.spacing`).
 */
function resolveResponsive(scales) {
  const out = {};
  for (const [role, byBreakpoint] of sortedEntries(scales.responsive ?? {})) {
    if (role.startsWith("_")) continue;
    const resolved = {};
    for (const [breakpoint, step] of sortedEntries(byBreakpoint)) {
      resolved[breakpoint] = scales.spacing?.[step];
    }
    out[role] = resolved;
  }
  return out;
}

function scaleLines(scales) {
  const lines = [];
  for (const [name, value] of sortedEntries(scales.fontFamily ?? {})) {
    lines.push(`${PREFIX}-font-family-${kebab(name)}: ${familyStack(value)};`);
  }
  for (const [name, step] of sortedEntries(scales.fontSize ?? {})) {
    lines.push(`${PREFIX}-font-size-${kebab(name)}: ${px(step.fontSize)};`);
    lines.push(`${PREFIX}-line-height-${kebab(name)}: ${px(step.lineHeight)};`);
  }
  for (const [name, value] of sortedEntries(scales.fontWeight ?? {})) {
    lines.push(`${PREFIX}-font-weight-${kebab(name)}: ${String(value)};`);
  }
  for (const [name, value] of sortedEntries(scales.spacing ?? {})) {
    lines.push(`${PREFIX}-space-${kebab(name)}: ${px(value)};`);
  }
  for (const [name, value] of sortedEntries(scales.radii ?? {})) {
    if (isModed(value)) continue;
    lines.push(`${PREFIX}-radius-${kebab(name)}: ${px(modeValues(value).light)};`);
  }
  for (const [name, value] of sortedEntries(scales.controls ?? {})) {
    lines.push(`${PREFIX}-control-${kebab(name)}: ${px(value)};`);
  }
  for (const [name, value] of sortedEntries(scales.breakpoints ?? {})) {
    lines.push(`${PREFIX}-breakpoint-${kebab(name)}: ${px(value)};`);
  }
  for (const [name, value] of sortedEntries(scales.blur ?? {})) {
    if (name.startsWith("_") || isModed(value)) continue;
    lines.push(`${PREFIX}-blur-${kebab(name)}: ${px(modeValues(value).light)};`);
  }
  for (const [name, value] of sortedEntries(scales.dimensions ?? {})) {
    if (name.startsWith("_") || isModed(value)) continue;
    lines.push(`${PREFIX}-dimension-${kebab(name)}: ${px(modeValues(value).light)};`);
  }
  return lines;
}

const MODED_VAR = { radii: "radius", blur: "blur", dimensions: "dimension" };

/** Scale values that differ per mode, for the themed block of `mode`. */
function modedScaleLines(scales, mode) {
  const lines = [];
  for (const key of MODED_SCALES) {
    for (const [name, value] of sortedEntries(scales[key] ?? {})) {
      if (name.startsWith("_") || !isModed(value)) continue;
      lines.push(`${PREFIX}-${MODED_VAR[key]}-${kebab(name)}: ${px(value[mode])};`);
    }
  }
  return lines;
}

/**
 * The base arm of every responsive role — the NARROWEST breakpoint's value.
 *
 * Mobile first, and not as a slogan: a var declared once at the desktop value
 * and overridden downwards would put 24px of margin on a 390px phone for every
 * host that loads the stylesheet and forgets the media query. The base is the
 * phone; the arms below only ever widen it.
 */
function responsiveBaseLines(scales, responsive) {
  const order = breakpointOrder(scales);
  const first = order[0];
  const lines = [];
  if (first === undefined) return lines;
  for (const [role, byBreakpoint] of sortedEntries(responsive)) {
    const value = byBreakpoint[first];
    if (value === undefined) continue;
    lines.push(`${PREFIX}-${kebab(role)}: ${px(value)};`);
  }
  return lines;
}

/** The theme's breakpoints, narrowest first — the order the arms are written
 * in, so the widest matching one wins by ordinary cascade order. */
function breakpointOrder(scales) {
  return Object.entries(scales.breakpoints ?? {})
    .sort((a, b) => a[1] - b[1])
    .map(([name]) => name);
}

/**
 * One `@media (min-width: …)` block per breakpoint past the first, holding
 * every responsive role that names it.
 *
 * The arms live OUTSIDE the themed selectors on purpose: a page gutter is not
 * a colour and does not change with light/dark, so repeating it under
 * `[data-theme="dark"]` would be two declarations to keep in step for no
 * reason. Scoped selectors still apply — `sel.light` carries the brand
 * qualifier when there is one — so a brand can retune the gutter like anything
 * else.
 */
function responsiveArms(scales, responsive, sel) {
  const order = breakpointOrder(scales);
  const blocks = [];
  for (const breakpoint of order.slice(1)) {
    const width = scales.breakpoints[breakpoint];
    const lines = [];
    for (const [role, byBreakpoint] of sortedEntries(responsive)) {
      const value = byBreakpoint[breakpoint];
      if (value === undefined) continue;
      lines.push(`    ${PREFIX}-${kebab(role)}: ${px(value)};`);
    }
    if (lines.length === 0) continue;
    blocks.push(
      `@media (min-width: ${px(width)}) {\n  ${sel.light} {\n${lines.join("\n")}\n  }\n}`
    );
  }
  return blocks;
}

/** A brand key is an ADDRESS in a selector and a filename — keep it boring. */
export const SCOPE_KEY_RE = /^[a-z0-9-]+$/;

/**
 * The two selectors an emitted stylesheet writes its light and dark halves
 * under.
 *
 * Unscoped, they are exactly what this package has always emitted — `:root`
 * and `[data-theme="dark"]`. SCOPED (`--scope northgate`) they gain a
 * `[data-brand="…"]` qualifier, which does two things at once: it addresses
 * the brand, and it OUTRANKS the unscoped set by specificity, so a host can
 * load `tokens.css` and `tokens.northgate.css` in either order and still get the
 * right answer when `<html data-brand="northgate">` is set. (`:root` is repeated
 * on the dark selector for that reason — without it the scoped dark block
 * would tie with the scoped light one and lose on document order.)
 *
 * This is what makes ONE build serve two brands: both stylesheets ship in the
 * same bundle and the choice is an attribute, set at runtime by
 * `@stapel/core`'s `<SiteProvider>` from the host's own `site/` document.
 */
export function scopeSelectors(scope) {
  if (scope == null || scope === "") {
    return { light: ":root", dark: `[${THEME_ATTRIBUTE}="${THEME_DARK_VALUE}"]` };
  }
  if (!SCOPE_KEY_RE.test(scope)) {
    throw new Error(
      `stapel-tokens: invalid --scope "${scope}" — a brand key is [a-z0-9-]+`
    );
  }
  return {
    light: `:root[${BRAND_ATTRIBUTE}="${scope}"]`,
    dark: `:root[${BRAND_ATTRIBUTE}="${scope}"][${THEME_ATTRIBUTE}="${THEME_DARK_VALUE}"]`,
  };
}

/**
 * Render the STABLE CORE (§68 "emitter versioning"): plain
 * `--stapel-<role>` CSS custom properties (:root = light, [data-theme="dark"]
 * = dark) plus elevation + the non-colour scales. Version-independent —
 * works in any browser, any Tailwind version (or none at all) forever. This
 * is the ONE file every consumer (antd bridge, mui bridge, Tailwind adapters,
 * plain CSS) ultimately reads at runtime.
 *
 * `options.scope` emits the SAME substrate under a brand-qualified selector
 * pair (see {@link scopeSelectors}) — a second brand's role dictionary
 * beside the default one rather than instead of it.
 */
export function renderCss(resolved, options = {}) {
  const sel = scopeSelectors(options.scope);
  const { core, elevation, scales, responsive = {}, translucent = {}, gradients = {}, type = {}, surfaces = {} } = resolved;
  const rootColor = [];
  const darkColor = [];
  const rootElev = [];
  const darkElev = [];

  for (const [name, t] of sortedEntries(core)) {
    rootColor.push(`${PREFIX}-${name}: ${t.light}; /* ${t.lightRef} */`);
    darkColor.push(`${PREFIX}-${name}: ${t.dark}; /* ${t.darkRef} */`);
  }
  for (const [name, t] of sortedEntries(translucent)) {
    rootColor.push(`${PREFIX}-${name}: ${t.light.css}; /* ${t.light.ref} @ ${t.light.alpha} */`);
    darkColor.push(`${PREFIX}-${name}: ${t.dark.css}; /* ${t.dark.ref} @ ${t.dark.alpha} */`);
  }
  for (const [name, g] of sortedEntries(gradients)) {
    rootColor.push(`${PREFIX}-gradient-${name}: ${g.light.css};`);
    darkColor.push(`${PREFIX}-gradient-${name}: ${g.dark.css};`);
  }
  for (const [name, s] of sortedEntries(surfaces)) {
    if (!s.fallback) continue;
    rootColor.push(`${PREFIX}-surface-${name}-fallback: ${s.fallback.light};`);
    darkColor.push(`${PREFIX}-surface-${name}-fallback: ${s.fallback.dark};`);
  }
  for (const [name, t] of sortedEntries(elevation)) {
    rootElev.push(`${PREFIX}-elevation-${name}: ${t.light};`);
    darkElev.push(`${PREFIX}-elevation-${name}: ${t.dark};`);
  }
  rootElev.push(...modedScaleLines(scales, "light"));
  darkElev.push(...modedScaleLines(scales, "dark"));
  const rootScale = [
    ...scaleLines(scales),
    ...typeVarLines(PREFIX, type),
    ...responsiveBaseLines(scales, responsive),
  ];
  const arms = responsiveArms(scales, responsive, sel);

  const indent = (lines) => lines.map((l) => `  ${l}`).join("\n");

  return [
    `/* ${GENERATED_MARKER} — by @stapel/tokens (\`stapel-tokens\` bin / pnpm gen:tokens) —`,
    "   do not edit. Source: theme.default.json (or a host's stapel.theme.json)",
    "   + ramps.standard.json. Drift gate: pnpm gen:tokens:check.",
    "   STABLE CORE (§68): version-independent substrate — every design-system",
    "   bridge and every Tailwind adapter reads these vars, never regenerated",
    "   differently per Tailwind version. */",
    `${sel.light} {`,
    "  /* roles — light */",
    indent(rootColor),
    "",
    "  /* elevation and per-mode scales — light */",
    indent(rootElev),
    "",
    "  /* scales (non-themed) */",
    indent(rootScale),
    "}",
    "",
    `${sel.dark} {`,
    "  /* roles — dark */",
    indent(darkColor),
    "",
    "  /* elevation and per-mode scales — dark */",
    indent(darkElev),
    "}",
    "",
    // Responsive scale roles — a page gutter is not a colour, so the arms sit
    // outside the light/dark pair rather than being written twice.
    ...(arms.length > 0
      ? ["/* responsive scales (mobile-first; the base is in the block above) */", ...arms, ""]
      : []),
  ].join("\n");
}

/**
 * Tailwind v4's stock theme values for the namespaces this adapter resets
 * and re-emits under the theme's own names, in px. Used only to REPORT where
 * a theme name means something different from the same word in Tailwind's
 * docs (and in design-tool dev-mode output that assumes them) — e.g. a theme
 * `md` radius of 8px against stock `rounded-md` at 6px. The stock values are
 * reset either way; this table makes the divergence visible instead of
 * silent: in the emitted CSS and in the token manifest.
 */
const TAILWIND4_STOCK = {
  radius: { xs: 2, sm: 4, md: 6, lg: 8, xl: 12, "2xl": 16, "3xl": 24, "4xl": 32 },
  text: { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24, "3xl": 30, "4xl": 36, "5xl": 48, "6xl": 60, "7xl": 72, "8xl": 96, "9xl": 128 },
  blur: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, "2xl": 40, "3xl": 64 },
  "font-weight": { thin: 100, extralight: 200, light: 300, normal: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 },
  breakpoint: { sm: 640, md: 768, lg: 1024, xl: 1280, "2xl": 1536 },
};

/** Theme names that exist in Tailwind's stock theme with a different value. */
export function stockDivergence(resolved) {
  const { scales } = resolved;
  const theme = {
    radius: Object.fromEntries(Object.entries(scales.radii ?? {}).map(([k, v]) => [k, modeValues(v).light])),
    text: Object.fromEntries(Object.entries(scales.fontSize ?? {}).map(([k, v]) => [k, v.fontSize])),
    blur: Object.fromEntries(Object.entries(scales.blur ?? {}).map(([k, v]) => [k, modeValues(v).light])),
    "font-weight": scales.fontWeight ?? {},
    breakpoint: scales.breakpoints ?? {},
  };
  const out = {};
  for (const [ns, stock] of Object.entries(TAILWIND4_STOCK)) {
    for (const [name, value] of sortedEntries(theme[ns])) {
      if (name.startsWith("_")) continue;
      if (stock[name] !== undefined && stock[name] !== value) {
        (out[ns] ??= {})[name] = { stock: stock[name], theme: value };
      }
    }
  }
  return out;
}

/** Every utility-addressable token name, per Tailwind namespace. */
export function tailwindNamespaces(resolved) {
  const { core, elevation, scales, translucent = {}, gradients = {}, type = {}, surfaces = {} } = resolved;
  const keys = (o) => Object.keys(o ?? {}).filter((k) => !k.startsWith("_")).sort();
  return {
    // Composite utilities: `type-<name>` (family + size + leading + weight +
    // tracking + transform) and `surface-<name>` (fill + stroke + shadow +
    // backdrop blur).
    type: keys(type),
    surface: keys(surfaces),
    // Dimension tokens have no Tailwind namespace: `--stapel-dimension-<name>`,
    // used as `outline-(length:--stapel-dimension-<name>)`.
    dimension: keys(scales.dimensions),
    color: [...keys(core), ...keys(translucent)].sort(),
    gradient: keys(gradients),
    radius: keys(scales.radii),
    text: keys(scales.fontSize),
    font: keys(scales.fontFamily),
    "font-weight": keys(scales.fontWeight),
    shadow: keys(elevation),
    blur: keys(scales.blur),
    // A zero-width breakpoint is the base, not a variant.
    breakpoint: keys(scales.breakpoints).filter((k) => scales.breakpoints[k] > 0),
  };
}

/**
 * Render the `tailwind@4` adapter (default; §68): a token-clean Tailwind
 * theme.
 *
 *  - `--color-*: initial` first: Tailwind's whole stock palette (`blue-500`,
 *    `white`, `black`) generates NOTHING; only the static keywords
 *    `transparent`, `current` and `inherit` survive. Every colour role
 *    (core + translucent) is `--color-<role>: var(--stapel-<role>)`, so light
 *    / dark / brand overlays switch at runtime through the stable core.
 *  - `dark:` is re-bound to the `data-theme="dark"` attribute the runtime
 *    stamps, not to `prefers-color-scheme`.
 *  - radius / type (family, size + line-height, weight) / shadow / blur /
 *    breakpoint namespaces are reset and re-emitted under the theme's names;
 *    a stock name the theme does not define generates nothing, and a theme
 *    name that means something else in stock Tailwind is listed in a comment.
 *    Spacing stays Tailwind's stock linear scale (design-tool dev mode emits
 *    it). Inset/drop/text shadows are reset too: their stock values are raw
 *    colours.
 *  - each gradient role is a static utility `bg-gradient-<name>`.
 *
 * `options.scope` (a brand overlay) emits the SAME names with no resets and
 * no `dark` variant — a second `--color-*: initial` in a later file would
 * wipe the default set — plus a `brand-<key>:` variant.
 */
export function renderTailwind4(resolved, options = {}) {
  const scope = options.scope ?? null;
  const { scales } = resolved;
  const ns = tailwindNamespaces(resolved);
  const L = [];
  const reset = (name) => {
    if (scope === null) L.push(`  --${name}-*: initial;`);
  };
  reset("color");
  for (const name of ns.color) L.push(`  --color-${name}: var(${PREFIX}-${name});`);
  reset("radius");
  for (const name of ns.radius) L.push(`  --radius-${kebab(name)}: var(${PREFIX}-radius-${kebab(name)});`);
  reset("font");
  reset("font-weight");
  for (const name of ns.font) L.push(`  --font-${kebab(name)}: var(${PREFIX}-font-family-${kebab(name)});`);
  for (const name of ns["font-weight"]) L.push(`  --font-weight-${kebab(name)}: var(${PREFIX}-font-weight-${kebab(name)});`);
  reset("text");
  for (const name of ns.text) {
    L.push(`  --text-${kebab(name)}: var(${PREFIX}-font-size-${kebab(name)});`);
    L.push(`  --text-${kebab(name)}--line-height: var(${PREFIX}-line-height-${kebab(name)});`);
  }
  reset("shadow");
  reset("inset-shadow");
  reset("drop-shadow");
  reset("text-shadow");
  for (const name of ns.shadow) L.push(`  --shadow-${kebab(name)}: var(${PREFIX}-elevation-${kebab(name)});`);
  reset("blur");
  for (const name of ns.blur) L.push(`  --blur-${kebab(name)}: var(${PREFIX}-blur-${kebab(name)});`);
  // Composite type roles own letter-spacing and line-height: with any
  // defined, the stock named steps (tracking-wide, leading-tight) go too.
  if (ns.type.length > 0) {
    reset("tracking");
    reset("leading");
  }
  reset("breakpoint");
  // Literal px: a media query cannot read a custom property.
  for (const name of ns.breakpoint) L.push(`  --breakpoint-${kebab(name)}: ${px(scales.breakpoints[name])};`);

  const divergence = stockDivergence(resolved);
  const divLines = [];
  for (const [space, names] of sortedEntries(divergence)) {
    for (const [name, { stock, theme }] of sortedEntries(names)) {
      divLines.push(`     ${space}-${name}: theme ${theme}px, stock Tailwind ${stock}px`);
    }
  }

  const utilities = [...typeUtilities(PREFIX, resolved.type ?? {}), ...surfaceUtilities(PREFIX, resolved.surfaces ?? {})];
  for (const name of ns.gradient) {
    utilities.push(`@utility bg-gradient-${name} {\n  background-image: var(${PREFIX}-gradient-${name});\n}`);
  }

  const dark = `[${THEME_ATTRIBUTE}="${THEME_DARK_VALUE}"]`;
  const variant =
    scope === null
      ? `@custom-variant dark (&:where(${dark}, ${dark} *));`
      : `@custom-variant brand-${scope} (&:where([${BRAND_ATTRIBUTE}="${scope}"], [${BRAND_ATTRIBUTE}="${scope}"] *));`;

  return [
    `/* ${GENERATED_MARKER} — by @stapel/tokens (\`stapel-tokens\` bin) — do not edit.`,
    '   Tailwind v4 adapter ("tailwind@4", default): `@import "tailwindcss";',
    '   @import "<out>/tokens.css"; @import "<out>/tailwind.css";` Then use',
    "   static token utilities — bg-surface, text-text-muted, border-border-subtle,",
    "   rounded-md, text-md, shadow-low, type-<role>, surface-<name>. Alpha via",
    "   native color-mix (bg-brand/50).",
    "   Stock palette (bg-blue-500, text-white) and stock scale names the theme",
    "   does not define generate NOTHING here. Never interpolate arbitrary values",
    "   (bg-[${x}]) — JIT cannot see them. Lint catalog: tokens.manifest.json.",
    ...(scope === null ? [] : [`   Brand overlay "${scope}": additive, no resets; variant brand-${scope}:.`]),
    ...(divLines.length > 0
      ? ["   Theme names that differ from the same stock Tailwind name:", ...divLines]
      : []),
    "*/",
    variant,
    "",
    "@theme {",
    ...L,
    "}",
    "",
    ...(utilities.length > 0 ? [...utilities, ""] : []),
  ].join("\n");
}

/**
 * What each emitter can and cannot carry for this theme — so a target that
 * cannot express a token type says which roles it skipped instead of
 * dropping them silently. `dictionary` is the default theme's core role list
 * (what the design-system bridges map by name at runtime).
 *
 *   core        every token as a CSS variable; type roles and surface bundles
 *               as their parts (one class per bundle exists only in tailwind@4)
 *   tailwind@4  everything
 *   tailwind@3  opaque core colour roles only (RGB triplets); scales were
 *               never its job, the colour-shaped composites are reported
 *   bridges     `@stapel/tokens-antd` / `-mui` read the dictionary roles by
 *               name; host roles outside it and composites are invisible to
 *               them, and a dictionary role the host dropped reads unset
 */
export function targetCoverage(resolved, dictionary = null) {
  const keys = (o) => Object.keys(o ?? {}).filter((k) => !k.startsWith("_")).sort();
  const core = keys(resolved.core);
  const dict = dictionary ?? core;
  const composites = {
    translucent: keys(resolved.translucent),
    gradient: keys(resolved.gradients),
    shadow: keys(resolved.elevation),
    blur: keys(resolved.scales?.blur),
    radius: keys(resolved.scales?.radii),
    dimension: keys(resolved.scales?.dimensions),
    type: keys(resolved.type),
    surface: keys(resolved.surfaces),
  };
  const colorRoles = [...core, ...composites.translucent].sort();
  const nonEmpty = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v.length > 0));
  return {
    core: { skipped: {}, partsOnly: nonEmpty({ type: composites.type, surface: composites.surface }) },
    "tailwind@4": { skipped: {} },
    // Scales (radius, shadow, blur) were never this adapter's job — a v3
    // host keeps Tailwind's own; the colour-shaped and composite roles are.
    "tailwind@3": {
      skipped: nonEmpty({
        translucent: composites.translucent,
        gradient: composites.gradient,
        type: composites.type,
        surface: composites.surface,
      }),
    },
    bridges: {
      skipped: nonEmpty({
        color: colorRoles.filter((r) => !dict.includes(r)),
        gradient: composites.gradient,
        type: composites.type,
        surface: composites.surface,
      }),
      missing: dict.filter((r) => !colorRoles.includes(r)),
    },
  };
}

/** One line per target that skipped something, for the bin's stderr. */
export function coverageLines(coverage) {
  const lines = [];
  for (const [target, c] of Object.entries(coverage)) {
    const skipped = Object.entries(c.skipped ?? {});
    if (skipped.length > 0) {
      const n = skipped.reduce((a, [, v]) => a + v.length, 0);
      lines.push(`target ${target}: skipped ${n} token(s) it cannot express — ${skipped.map(([k, v]) => `${k}: ${v.join(", ")}`).join("; ")}`);
    }
    if (c.missing?.length) {
      lines.push(`target ${target}: ${c.missing.length} dictionary role(s) the bridges read are not defined by this theme (they resolve unset) — ${c.missing.join(", ")}`);
    }
  }
  return lines;
}

/** Every custom property a rendered stylesheet declares (no `-*` resets). */
function declaredVars(css) {
  const out = new Set();
  for (const m of css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) out.add(m[1]);
  return out;
}

/**
 * The host token manifest (`tokens.manifest.json`) — the machine-readable
 * catalog the lint reads: every utility-addressable token name per Tailwind
 * namespace, the static colour keywords that survive the reset, every custom
 * property the generated stylesheets declare (so `[var(--x)]` and
 * `var(--color-x)` can be checked), the attributes the runtime switches on,
 * the stock-name divergences, and every surface the contrast gate did NOT
 * measure. Deterministic; no versions or timestamps.
 */
export function renderTokenManifest(resolved, options = {}) {
  const scope = options.scope ?? null;
  const vars = new Set([
    ...declaredVars(renderCss(resolved, { scope })),
    ...declaredVars(renderTailwind4(resolved, { scope })),
  ]);
  const unmeasured = [];
  for (const [name, t] of sortedEntries(resolved.translucent ?? {})) {
    if (t.unmeasured) unmeasured.push({ token: name, kind: "translucent", reason: t.unmeasured });
  }
  for (const [name, g] of sortedEntries(resolved.gradients ?? {})) {
    if (g.unmeasured) unmeasured.push({ token: `gradient-${name}`, kind: "gradient", reason: g.unmeasured });
  }
  const manifest = {
    $generated: `${GENERATED_MARKER} — by @stapel/tokens' \`stapel-tokens\` bin; do not edit (drift-gated with --check)`,
    $schema: "@stapel/tokens/tokens-manifest@1",
    scope,
    attributes: {
      theme: THEME_ATTRIBUTE,
      themeDark: THEME_DARK_VALUE,
      brand: BRAND_ATTRIBUTE,
    },
    namespaces: tailwindNamespaces(resolved),
    // Colour roles by family: the dictionary's, the type blocks (built-in and
    // host), the host's declared role groups, and anything unclaimed.
    roles: resolved.roles ?? { dictionary: {}, typeBlocks: {}, groups: {}, ungrouped: [] },
    colorKeywords: ["current", "inherit", "transparent"],
    // L1 ramp names — not CSS, listed so a lint can recognise `gray.500` in code.
    ramps: resolved.rampNames ?? [],
    cssVars: [...vars].sort(),
    stockDivergence: stockDivergence(resolved),
    contrast: { unmeasured },
    coverage: targetCoverage(resolved, options.dictionary ?? null),
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Render the `tailwind@3` adapter (legacy, §68 "emitter versioning" —
 * kept as an OWNED adapter in the central bin, never a host fork). Tailwind
 * v3's JIT can't alpha-blend a `var()` colour directly, so v3 configs
 * conventionally split each colour into an RGB triplet CSS var and reference
 * it as `rgb(var(--x-rgb) / <alpha-value>)` from `tailwind.config.js`. This
 * emits ONLY the triplet vars — {@link renderTailwind3Config} emits the
 * matching JS config snippet. Non-hex role values (e.g. a custom host role
 * resolved to an rgba()) are skipped, not fatal — v3's RGB trick only ever
 * applied to solid colours anyway.
 */
export function renderTailwind3Css(resolved, options = {}) {
  const sel = scopeSelectors(options.scope);
  const { core } = resolved;
  const rootLines = [];
  const darkLines = [];
  for (const [name, t] of sortedEntries(core)) {
    const light = hexToRgb(t.light);
    const dark = hexToRgb(t.dark);
    if (light) rootLines.push(`${PREFIX}-${name}-rgb: ${light.join(" ")};`);
    if (dark) darkLines.push(`${PREFIX}-${name}-rgb: ${dark.join(" ")};`);
  }
  const indent = (lines) => lines.map((l) => `  ${l}`).join("\n");
  return [
    `/* ${GENERATED_MARKER} — by @stapel/tokens (\`stapel-tokens\` bin) — do not edit.`,
    '   Tailwind v3 adapter ("tailwind@3", legacy — kept for projects still on',
    "   Tailwind 3; v4 needs none of this). RGB triplets alongside the stable",
    "   core so tailwind.config.js can alpha-blend: rgb(var(--stapel-<role>-rgb)",
    "   / <alpha-value>). Pair with the config snippet from",
    "   renderTailwind3Config / tailwind@3.config.cjs. */",
    // Scoped alongside the stable core: an unscoped RGB block emitted from a
    // BRAND's theme would override the default brand's triplets on every
    // host, which is the one thing --scope exists to prevent.
    `${sel.light} {`,
    indent(rootLines),
    "}",
    "",
    `${sel.dark} {`,
    indent(darkLines),
    "}",
    "",
  ].join("\n");
}

/**
 * Render the `tailwind@3` JS config snippet: a `theme.extend.colors` object
 * using the `rgb(var(..)/<alpha-value>)` pattern, one entry per role, to
 * `module.exports.merge` (or spread) into a host's `tailwind.config.js`.
 * CommonJS (`.cjs`) because Tailwind v3 configs are conventionally CJS.
 */
export function renderTailwind3Config(resolved) {
  const { core } = resolved;
  const lines = [];
  for (const [name] of sortedEntries(core)) {
    lines.push(
      `    "${name}": "rgb(var(${PREFIX}-${name}-rgb) / <alpha-value>)",`
    );
  }
  return [
    "// Generated by @stapel/tokens (`stapel-tokens` bin) — do not edit.",
    '// Tailwind v3 adapter ("tailwind@3", legacy): spread `colors` into your',
    "// tailwind.config.js's theme.extend.colors. Requires tailwind@3.css",
    "// (the RGB-triplet vars this config's rgb(var(..)/<alpha>) reads).",
    "module.exports = {",
    "  colors: {",
    ...lines,
    "  },",
    "};",
    "",
  ].join("\n");
}

function tsUnion(names) {
  if (names.length === 0) return "never";
  return names.map((n) => JSON.stringify(n)).join("\n  | ");
}

/** Render the typed generated tokens.ts (role union + typed cssVar + colors). */
export function renderTokensTs(resolved) {
  const { core, elevation, scales, responsive = {} } = resolved;
  const coreNames = Object.keys(core).sort();

  // Back-compat resolved colours object (public API `colors`, §1.4).
  const colorsObj = {};
  for (const name of coreNames) {
    colorsObj[name] = { light: core[name].light, dark: core[name].dark };
  }

  const scaleVarNames = [];
  for (const n of Object.keys(scales.fontFamily ?? {})) scaleVarNames.push(`font-family-${kebab(n)}`);
  for (const n of Object.keys(scales.fontSize ?? {})) {
    scaleVarNames.push(`font-size-${kebab(n)}`);
    scaleVarNames.push(`line-height-${kebab(n)}`);
  }
  for (const n of Object.keys(scales.fontWeight ?? {})) scaleVarNames.push(`font-weight-${kebab(n)}`);
  for (const n of Object.keys(scales.spacing ?? {})) scaleVarNames.push(`space-${kebab(n)}`);
  for (const n of Object.keys(scales.radii ?? {})) scaleVarNames.push(`radius-${kebab(n)}`);
  for (const n of Object.keys(scales.controls ?? {})) scaleVarNames.push(`control-${kebab(n)}`);
  for (const n of Object.keys(scales.breakpoints ?? {})) scaleVarNames.push(`breakpoint-${kebab(n)}`);
  for (const n of Object.keys(scales.blur ?? {})) scaleVarNames.push(`blur-${kebab(n)}`);
  for (const n of Object.keys(resolved.translucent ?? {})) scaleVarNames.push(n);
  for (const n of Object.keys(resolved.gradients ?? {})) scaleVarNames.push(`gradient-${n}`);
  for (const n of Object.keys(scales.dimensions ?? {})) scaleVarNames.push(`dimension-${kebab(n)}`);
  for (const n of Object.keys(resolved.type ?? {})) {
    for (const part of ["size", "line-height", "weight", "tracking"]) scaleVarNames.push(`type-${n}-${part}`);
  }
  for (const [n, sf] of Object.entries(resolved.surfaces ?? {})) if (sf.fallback) scaleVarNames.push(`surface-${n}-fallback`);
  for (const n of Object.keys(responsive)) scaleVarNames.push(kebab(n));
  for (const n of Object.keys(elevation)) scaleVarNames.push(`elevation-${kebab(n)}`);
  scaleVarNames.sort();

  const lit = (v) => JSON.stringify(v, null, 2);

  return `// AUTO-GENERATED by @stapel/tokens' \`stapel-tokens\` bin — do not edit by hand.
// Source: theme.default.json + ramps.standard.json.
// Regenerate: pnpm gen:tokens   ·   Drift gate: pnpm gen:tokens:check

/** Neutral colour-ROLE names (§68 dictionary) — a {light,dark} pair each. */
export type CoreTokenName =
  | ${tsUnion(coreNames)};

export type TokenName = CoreTokenName;

/**
 * Every legal CSS custom-property suffix under \`--stapel-*\`. \`cssVar\` accepts
 * only these, so a typo in a role name does not compile (frontend-guardrails §1.2).
 */
export type StapelVar =
  | CoreTokenName
  | ${tsUnion(scaleVarNames)};

/** \`cssVar("brand")\` → \`var(--stapel-brand)\`. Typed: unknown names fail to compile. */
export function cssVar(name: StapelVar): string {
  return \`var(${PREFIX}-\${name})\`;
}

export interface ColorToken {
  readonly light: string;
  readonly dark: string;
}

/**
 * Resolved (hex) light/dark values per role — the back-compat public
 * \`colors\` surface (§1.4). Prefer CSS vars / Tailwind utilities in components;
 * this object exists for tooling (showcase, contrast checks, design-system
 * bridges). Themes still switch via \`data-theme\`, not by reading these
 * strings at runtime.
 */
export const colors = ${lit(colorsObj)} as const;

export type ColorTokenName = keyof typeof colors;

/** Elevation (box-shadow) levels — light/dark pairs like colours. */
export const elevation = ${lit(elevation)} as const;

export type ElevationToken = ColorToken;
export type ElevationName = keyof typeof elevation;

export const fontFamily = ${lit(scales.fontFamily ?? {})} as const;
export const fontSize = ${lit(scales.fontSize ?? {})} as const;
export const fontWeight = ${lit(scales.fontWeight ?? {})} as const;
export const spacing = ${lit(scales.spacing ?? {})} as const;
export const radii = ${lit(scales.radii ?? {})} as const;
export const controls = ${lit(scales.controls ?? {})} as const;
export const breakpoints = ${lit(scales.breakpoints ?? {})} as const;

/**
 * Scale roles whose value changes with the VIEWPORT, in px per breakpoint.
 *
 * \`page-gutter\` is the one that ships: how far a page's content sits from the
 * edge of the window. It cannot be a single number — 24px on a 390px phone is
 * a tenth of the screen spent on nothing — and it must not be each
 * component's own guess, which is what it was: a shell, a category page and a
 * search page each picked a spacing step, and a page composed of the three had
 * three different left edges down one screen.
 *
 * Read it in CSS as \`var(--stapel-page-gutter)\`, which the emitted
 * stylesheet declares mobile-first with one \`@media (min-width: …)\` arm per
 * wider breakpoint. This object is the same numbers for anything that has to
 * compute rather than declare.
 */
export const responsive = ${lit(responsive)} as const;

export type ResponsiveRoleName = keyof typeof responsive;

export interface TypeStep {
  readonly fontSize: number;
  readonly lineHeight: number;
}
export type FontSizeName = keyof typeof fontSize;
export type FontWeightName = keyof typeof fontWeight;
export type SpacingStep = keyof typeof spacing;
export type RadiusName = keyof typeof radii;
export type ControlAxisName = keyof typeof controls;
export type Breakpoint = keyof typeof breakpoints;
`;
}

/** Render the raw-ramp module for the `@stapel/tokens/raw` subpath. */
export function renderRawTs(ramps) {
  const lit = JSON.stringify(ramps, null, 2);
  return `// AUTO-GENERATED by @stapel/tokens' \`stapel-tokens\` bin — do not edit by hand.
// Source: ramps.standard.json + theme.default.json \`ramps\`.
// Regenerate: pnpm gen:tokens   ·   Drift gate: pnpm gen:tokens:check
//
// L1 raw ramps — the ONLY place hex lives. Reachable via \`@stapel/tokens/raw\`
// for theme-config + the design-system showcase ONLY (lint-guarded elsewhere,
// frontend-guardrails §2.2). These are NOT emitted as CSS custom properties:
// there is no \`--stapel-raw-*\` to reference (bypass closed by absence of API).

export const ramps = ${lit} as const;

export type RampName = keyof typeof ramps;
`;
}

/** Render the tokens package manifest (§6 — self-description, phase-1 pattern). */
export function renderManifest(pkg, resolved, ramps) {
  const { core, elevation, scales, responsive = {} } = resolved;
  return {
    $generated:
      "by @stapel/tokens' `stapel-tokens` bin — do not edit; drift-gated (pnpm gen:tokens:check)",
    package: pkg.name,
    version: pkg.version,
    tokens: {
      core: Object.keys(core).sort(),
      elevation: Object.keys(elevation).sort(),
      // Composite surfaces: translucent colour roles (`--stapel-<role>`) and
      // gradient roles (`--stapel-gradient-<name>`).
      translucent: Object.keys(resolved.translucent ?? {}).sort(),
      gradients: Object.keys(resolved.gradients ?? {}).sort(),
      surfaces: Object.keys(resolved.surfaces ?? {}).sort(),
      scales: {
        fontFamily: Object.keys(scales.fontFamily ?? {}).sort(),
        fontSize: Object.keys(scales.fontSize ?? {}).sort(),
        fontWeight: Object.keys(scales.fontWeight ?? {}).sort(),
        spacing: Object.keys(scales.spacing ?? {}).sort(),
        radii: Object.keys(scales.radii ?? {}).sort(),
        controls: Object.keys(scales.controls ?? {}).sort(),
        breakpoints: Object.keys(scales.breakpoints ?? {}).sort(),
        blur: Object.keys(scales.blur ?? {}).sort(),
        dimensions: Object.keys(scales.dimensions ?? {}).sort(),
        type: Object.keys(resolved.type ?? {}).sort(),
        // Scale roles that change with the viewport. Listed here because they
        // are the one scale namespace with NO prefix on the wire
        // (`--stapel-page-gutter`), so a lint rule policing colour roles has
        // to be told they are scales — data, not a hardcoded skip list.
        responsive: Object.keys(responsive).sort(),
      },
    },
    ramps: {
      $note:
        "L1 raw ramps — hex source of truth; NOT a CSS API (no --stapel-raw-*). Reachable only via @stapel/tokens/raw.",
      names: Object.keys(ramps).sort(),
    },
    usage: {
      tailwind4:
        "bg-brand / text-text-muted / border-border-subtle / bg-success-bg / rounded-md / text-md / shadow-low (static utilities; import tokens.css + tailwind.css; stock palette and undefined stock scale names are reset) — default adapter; lint catalog: tokens.manifest.json",
      tailwind3:
        "legacy adapter: @stapel/tokens/tailwind-v3.css (RGB triplets) + @stapel/tokens/tailwind-v3.config.cjs (rgb(var(..)/<alpha>) colors)",
      css: "var(--stapel-<role>)",
      ts: 'cssVar("brand")',
      forbidden: [
        "hex/rgb/hsl literals in component code (hex is born only in ramps)",
        "raw ramps in components (@stapel/tokens/raw is theme-config/showcase only)",
        "Tailwind arbitrary values with interpolation (bg-[${x}]) — JIT-invisible",
      ],
    },
  };
}

/** Render the tokens package llms.txt (§6 — canonical usage + explicit forbidden). */
export function renderLlms(pkg, resolved) {
  const { core, scales } = resolved;
  const L = [];
  L.push(`# ${pkg.name} ${pkg.version}`);
  L.push("");
  L.push(
    "Neutral colour-role dictionary (§68; frontend-guardrails §1). Generated from"
  );
  L.push(
    "theme.default.json (or a host's stapel.theme.json); code is never hand-edited."
  );
  L.push(
    "Theme switches via a `data-theme` attribute on the root — never a JS re-render,"
  );
  L.push("never reading hex at runtime.");
  L.push("");
  L.push("## The one right way (do this; anything else is a lint/review smell)");
  L.push(
    "- Tailwind v4 (default adapter, static utilities — import `@stapel/tokens/tailwind.css`):"
  );
  L.push(
    "    <div class=\"bg-surface text-text border-border rounded p-4\">"
  );
  L.push('    <button class="bg-brand text-text-on-accent">Buy</button>');
  L.push("- Plain CSS: `color: var(--stapel-text)` · `background: var(--stapel-brand)`");
  L.push('- TS: `cssVar("brand")` → `var(--stapel-brand)` (typed; typos fail to compile)');
  L.push(
    "- Tailwind v3 (legacy): import `@stapel/tokens/tailwind-v3.css` + spread"
  );
  L.push(
    "  `@stapel/tokens/tailwind-v3.config.cjs` into `theme.extend.colors`."
  );
  L.push("- Composites (when the theme defines them): `type-<role>` (whole type style),");
  L.push("  `surface-<name>` (fill + stroke + shadow + backdrop blur), `shadow-<n>`,");
  L.push("  `backdrop-blur-<n>`, `bg-gradient-<n>`; never re-assemble them from parts.");
  L.push("");
  L.push("## Never (closed by construction and/or lint)");
  L.push("- hex/rgb/hsl literals in components — hex is born ONLY in ramps (theme.json).");
  L.push("- raw ramps (`gray.500`, `@stapel/tokens/raw`) in components — theme-config/showcase only;");
  L.push("  raw ramps are NOT CSS vars, there is no `--stapel-raw-*` to reference.");
  L.push("- Tailwind arbitrary values with interpolation (`bg-[${x}]`) — JIT cannot see them.");
  L.push("- Tailwind stock palette (`bg-blue-500`, `text-white`) or arbitrary colours (`bg-[#…]`) —");
  L.push("  the tailwind@4 adapter resets them; `stapel/tailwind-token-classes` reports them.");
  L.push("");
  L.push("## Levels");
  L.push("L1 ramps (raw hex) → role (semantic, {light,dark} pair, `--stapel-<role>`).");
  L.push("A role missing a pair is a BUILD ERROR.");
  L.push("");
  L.push("## Roles (`--stapel-<role>`, Tailwind `*-<role>`)");
  L.push(Object.keys(core).sort().join(", "));
  L.push("");
  L.push("## Non-colour scales (`--stapel-space-*`, `-radius-*`, `-font-size-*`, `-elevation-*`)");
  L.push(
    `spacing: ${Object.keys(scales.spacing ?? {}).join(", ")} · radii: ${Object.keys(scales.radii ?? {}).join(", ")}`
  );
  L.push(
    `fontSize: ${Object.keys(scales.fontSize ?? {}).join(", ")} · fontWeight: ${Object.keys(scales.fontWeight ?? {}).join(", ")}`
  );
  return L.join("\n") + "\n";
}
