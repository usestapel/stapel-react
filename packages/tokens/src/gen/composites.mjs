// Non-colour composite tokens for @stapel/tokens: shadow roles as layer
// lists, per-mode scale values (blur, radius, dimensions), font families with
// their loaded weights, composite type roles, surface bundles (fill + stroke +
// shadow + backdrop blur as ONE utility), host type blocks and host role
// groups. Pure and side-effect-free, like lib.mjs.
//
// ── Schema ──────────────────────────────────────────────────────────────────
//
//   "$replace": ["core", "scales.radii", …]      // host sections that REPLACE the
//                                                 // default instead of merging over it
//   "elevation": { "<name>": { "light": <shadow>, "dark": <shadow> } }
//     <shadow> = "<css>" (legacy) | [ { "x", "y", "blur", "spread"?, "inset"?,
//                                       "color": { "ref", "alpha"? } | { "role" } }, … ]
//   "scales": {
//     "radii" | "blur" | "dimensions": { "<name>": <px> | { "light": <px>, "dark": <px> } },
//     "fontFamily": { "<name>": "<stack>" | { "stack": "<stack>", "weights": [400, 600] } },
//     "type": { "<name>": { "family", "size", "lineHeight", "weight",
//                           "letterSpacing"?, "textTransform"?, "numeric"? } }
//   },
//   "surfaces": { "<name>": { "fill": "<colour role>", "stroke"?: "<colour role>",
//                             "strokeWidth"?: <px>, "shadow"?: "<elevation>",
//                             "backdropBlur"?: "<blur>", "radius"?: "<radius>",
//                             "fallbackAlpha"?: <0..1 added to the fill's alpha
//                                                without backdrop-filter> } },
//   "typeBlocks": ["<name>", …],     // host status families beside success/warning/error/info
//   "roleGroups": { "<group>": "<what it is for>" }   // host colour families outside the dictionary

import { hexToRgb, BUILTIN_TYPE_BLOCKS } from "./contrast.mjs";
import { colorCss } from "./surfaces.mjs";

const RAMP_STEP_RE = /^[a-z][a-z0-9]*\.[a-z0-9]+$/i;
const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
const MODES = ["light", "dark"];
const TRANSFORMS = new Set(["uppercase", "lowercase", "capitalize", "none"]);
const NUMERIC = new Set(["tabular-nums", "proportional-nums", "lining-nums", "oldstyle-nums"]);

/** Sections a host may list in `$replace`. */
export const REPLACEABLE = [
  "core",
  "translucent",
  "gradients",
  "elevation",
  "surfaces",
  "backdrops",
  "typeBlocks",
  "roleGroups",
  ...["fontFamily", "fontSize", "fontWeight", "spacing", "radii", "controls", "responsive", "blur", "breakpoints", "dimensions", "type"].map(
    (k) => `scales.${k}`
  ),
];

/** The default dictionary's colour families (role === family or starts with `family-`). */
export const DICTIONARY_FAMILIES = ["surface", "text", "border", "brand", "link", "focus-ring"];

/** Per-mode px scales: a value is a number, or `{ light, dark }`. */
export const MODED_SCALES = ["radii", "blur", "dimensions"];

function sortedEntries(record) {
  return Object.entries(record ?? {})
    .filter(([k]) => !k.startsWith("_"))
    .sort(([a], [b]) => (a < b ? -1 : b < a ? 1 : 0));
}

function px(value) {
  return value === 0 ? "0" : `${String(value)}px`;
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** `{ light, dark }` of a scale value that may be a plain number. */
export function modeValues(v) {
  return v !== null && typeof v === "object" ? { light: v.light, dark: v.dark } : { light: v, dark: v };
}

/** Whether a scale value differs per mode (→ emitted in the themed blocks). */
export function isModed(v) {
  return v !== null && typeof v === "object" && v.light !== v.dark;
}

/** The CSS font-family stack of a fontFamily scale entry. */
export function familyStack(v) {
  return typeof v === "string" ? v : v?.stack;
}

// ── $replace ────────────────────────────────────────────────────────────────

/** Validate `$replace` and apply it to an already-merged theme. */
export function applyReplace(merged, hostTheme) {
  const list = hostTheme?.$replace;
  if (list === undefined) return merged;
  const out = { ...merged, scales: { ...(merged.scales ?? {}) } };
  for (const path of Array.isArray(list) ? list : []) {
    if (!REPLACEABLE.includes(path)) continue; // reported by validateComposites
    if (path.startsWith("scales.")) {
      const key = path.slice("scales.".length);
      out.scales[key] = hostTheme.scales?.[key] ?? {};
    } else {
      out[path] = hostTheme[path] ?? (path === "typeBlocks" ? [] : {});
    }
  }
  return out;
}

// ── validation ──────────────────────────────────────────────────────────────

/** Every colour role the theme defines (core + translucent). */
function colorRoles(theme) {
  return new Set([
    ...Object.keys(theme.core ?? {}).filter((k) => !k.startsWith("_")),
    ...Object.keys(theme.translucent ?? {}).filter((k) => !k.startsWith("_")),
  ]);
}

function validateShadowLayers(where, layers, theme, ramps, errors) {
  if (!Array.isArray(layers) || layers.length === 0) {
    errors.push(`tokens: ${where} — expected a CSS string or a non-empty list of layers`);
    return;
  }
  const roles = colorRoles(theme);
  layers.forEach((l, i) => {
    const w = `${where}[${i}]`;
    if (!l || typeof l !== "object") {
      errors.push(`tokens: ${w} — expected { "x", "y", "blur", "spread"?, "inset"?, "color" }`);
      return;
    }
    for (const k of ["x", "y", "blur"]) if (!isNum(l[k])) errors.push(`tokens: ${w}.${k} — expected px (number)`);
    if (l.blur < 0) errors.push(`tokens: ${w}.blur — must not be negative`);
    if (l.spread !== undefined && !isNum(l.spread)) errors.push(`tokens: ${w}.spread — expected px (number)`);
    if (l.inset !== undefined && typeof l.inset !== "boolean") errors.push(`tokens: ${w}.inset — expected true/false`);
    const c = l.color;
    if (c && typeof c === "object" && c.role !== undefined) {
      if (!roles.has(c.role)) errors.push(`tokens: ${w}.color.role → "${c.role}" — not a colour role`);
    } else if (!c || typeof c !== "object" || !RAMP_STEP_RE.test(String(c.ref ?? ""))) {
      errors.push(`tokens: ${w}.color — expected { "ref": "<ramp>.<step>", "alpha"?: 0..1 } or { "role": "<colour role>" } (raw colours are born only in ramps)`);
    } else {
      const dot = c.ref.indexOf(".");
      const hex = ramps[c.ref.slice(0, dot)]?.[c.ref.slice(dot + 1)];
      if (!hexToRgb(hex)) errors.push(`tokens: ${w}.color.ref → "${c.ref}" — no such hex ramp step`);
      if (c.alpha !== undefined && !(isNum(c.alpha) && c.alpha >= 0 && c.alpha <= 1)) {
        errors.push(`tokens: ${w}.color.alpha — expected a number in 0..1`);
      }
    }
  });
}

/** Structural validation of every section this module owns. */
export function validateComposites(theme, ramps, hostTheme = {}) {
  const errors = [];
  const warnings = [];
  const scales = theme.scales ?? {};
  const roles = colorRoles(theme);

  const replace = hostTheme.$replace;
  if (replace !== undefined) {
    if (!Array.isArray(replace)) errors.push(`tokens: $replace — expected an array of section paths`);
    else {
      for (const p of replace) {
        if (!REPLACEABLE.includes(p)) errors.push(`tokens: $replace → "${p}" — not a replaceable section (one of: ${REPLACEABLE.join(", ")})`);
      }
    }
  }

  for (const [name, def] of sortedEntries(theme.elevation)) {
    for (const mode of MODES) {
      const v = def?.[mode];
      if (typeof v === "string") continue;
      validateShadowLayers(`elevation "${name}".${mode}`, v, theme, ramps, errors);
    }
  }

  for (const key of MODED_SCALES) {
    for (const [name, v] of sortedEntries(scales[key])) {
      if (!NAME_RE.test(name)) errors.push(`tokens: scales.${key} "${name}" — a scale name is [a-z0-9][a-z0-9-]*`);
      const { light, dark } = modeValues(v);
      if (!isNum(light) || !isNum(dark) || light < 0 || dark < 0) {
        errors.push(`tokens: scales.${key} "${name}" — expected px (number ≥ 0) or { "light": px, "dark": px }`);
      }
    }
  }

  for (const [name, v] of sortedEntries(scales.fontFamily)) {
    if (typeof v === "string") continue;
    if (!v || typeof v.stack !== "string" || v.stack.trim() === "") {
      errors.push(`tokens: scales.fontFamily "${name}" — expected a CSS stack string or { "stack", "weights"? }`);
    } else if (v.weights !== undefined && (!Array.isArray(v.weights) || !v.weights.every((w) => isNum(w) && w >= 1 && w <= 1000))) {
      errors.push(`tokens: scales.fontFamily "${name}".weights — expected numbers 1..1000 (the weights the host loads)`);
    }
  }

  for (const [name, t] of sortedEntries(scales.type)) {
    const where = `scales.type "${name}"`;
    if (!NAME_RE.test(name)) errors.push(`tokens: ${where} — a type role name is [a-z0-9][a-z0-9-]*`);
    if (!t || typeof t !== "object") {
      errors.push(`tokens: ${where} — expected { "family", "size", "lineHeight", "weight", … }`);
      continue;
    }
    const fam = scales.fontFamily?.[t.family];
    if (fam === undefined) errors.push(`tokens: ${where}.family → "${t.family}" — not a scales.fontFamily name`);
    for (const k of ["size", "lineHeight", "weight"]) if (!isNum(t[k]) || t[k] <= 0) errors.push(`tokens: ${where}.${k} — expected a positive number`);
    if (t.letterSpacing !== undefined && !isNum(t.letterSpacing)) errors.push(`tokens: ${where}.letterSpacing — expected px (number)`);
    if (t.textTransform !== undefined && !TRANSFORMS.has(t.textTransform)) {
      errors.push(`tokens: ${where}.textTransform → "${t.textTransform}" — expected ${[...TRANSFORMS].join(" | ")}`);
    }
    if (t.numeric !== undefined && !NUMERIC.has(t.numeric)) errors.push(`tokens: ${where}.numeric — expected ${[...NUMERIC].join(" | ")}`);
    const weights = typeof fam === "object" ? fam?.weights : undefined;
    if (Array.isArray(weights) && isNum(t.weight) && !weights.includes(t.weight)) {
      errors.push(
        `tokens: ${where}.weight ${t.weight} — family "${t.family}" loads only ${weights.join(", ")}; the browser would synthesise this weight`
      );
    }
  }

  const elevation = theme.elevation ?? {};
  for (const [name, s] of sortedEntries(theme.surfaces)) {
    const where = `surface "${name}"`;
    if (!NAME_RE.test(name)) errors.push(`tokens: ${where} — a surface name is [a-z0-9][a-z0-9-]*`);
    if (!s || typeof s !== "object") {
      errors.push(`tokens: ${where} — expected { "fill", "stroke"?, "shadow"?, "backdropBlur"?, … }`);
      continue;
    }
    if (!roles.has(s.fill)) errors.push(`tokens: ${where}.fill → "${s.fill}" — not a colour role`);
    if (s.stroke !== undefined && !roles.has(s.stroke)) errors.push(`tokens: ${where}.stroke → "${s.stroke}" — not a colour role`);
    if (s.strokeWidth !== undefined && !(isNum(s.strokeWidth) && s.strokeWidth > 0)) errors.push(`tokens: ${where}.strokeWidth — expected px > 0`);
    if (s.shadow !== undefined && elevation[s.shadow] === undefined) errors.push(`tokens: ${where}.shadow → "${s.shadow}" — not an elevation name`);
    if (s.backdropBlur !== undefined && scales.blur?.[s.backdropBlur] === undefined) errors.push(`tokens: ${where}.backdropBlur → "${s.backdropBlur}" — not a scales.blur name`);
    if (s.radius !== undefined && scales.radii?.[s.radius] === undefined) errors.push(`tokens: ${where}.radius → "${s.radius}" — not a scales.radii name`);
    if (s.fallbackAlpha !== undefined) {
      if (!(isNum(s.fallbackAlpha) && s.fallbackAlpha > 0 && s.fallbackAlpha <= 1)) errors.push(`tokens: ${where}.fallbackAlpha — expected 0..1 (added to the fill's alpha)`);
      if (s.backdropBlur === undefined) errors.push(`tokens: ${where}.fallbackAlpha — only meaningful with a backdropBlur`);
      if (!theme.translucent?.[s.fill]) errors.push(`tokens: ${where}.fallbackAlpha — the fill "${s.fill}" is not a translucent role`);
    }
  }

  const blocks = theme.typeBlocks;
  if (blocks !== undefined && !Array.isArray(blocks)) errors.push(`tokens: typeBlocks — expected an array of names`);
  for (const t of [...BUILTIN_TYPE_BLOCKS.filter((b) => roles.has(b)), ...(Array.isArray(blocks) ? blocks : [])]) {
    const missing = [t, `${t}-bg`, `${t}-on`].filter((r) => !roles.has(r));
    if (missing.length > 0) {
      errors.push(`tokens: type block "${t}" — missing sub-role(s) ${missing.join(", ")} (a type block is <type> / -bg / -on, optionally -fg / -border)`);
    }
  }

  const groups = theme.roleGroups ?? {};
  for (const [g, desc] of sortedEntries(groups)) {
    if (!NAME_RE.test(g)) errors.push(`tokens: roleGroups "${g}" — a group name is [a-z0-9][a-z0-9-]*`);
    if (typeof desc !== "string" || desc.trim() === "") errors.push(`tokens: roleGroups "${g}" — needs a description of what the group is for`);
  }
  const { ungrouped } = classifyRoles(theme);
  if (ungrouped.length > 0) {
    warnings.push(
      `roles: ${ungrouped.length} colour role(s) outside the dictionary and claimed by no roleGroups entry ` +
        `(listed as "ungrouped" in the token manifest): ${ungrouped.join(", ")}`
    );
  }
  return { errors, warnings };
}

// ── classification ──────────────────────────────────────────────────────────

const inFamily = (role, family) => role === family || role.startsWith(`${family}-`);

/**
 * Sort every colour role into the dictionary families, the type blocks, the
 * host's declared role groups, or "ungrouped". Longest family wins
 * (`focus-ring-x` is `focus-ring`, `brand-subtle` is `brand`).
 */
export function classifyRoles(theme) {
  const roles = [...colorRoles(theme)].sort();
  const blocks = [...BUILTIN_TYPE_BLOCKS, ...(Array.isArray(theme.typeBlocks) ? theme.typeBlocks : [])];
  const groupNames = Object.keys(theme.roleGroups ?? {}).filter((k) => !k.startsWith("_"));
  const dictionary = {};
  const typeBlocks = {};
  const groups = {};
  const ungrouped = [];
  const byLength = (list) => [...list].sort((a, b) => b.length - a.length);
  for (const role of roles) {
    // A declared group beats a dictionary family it shares a prefix with
    // (`accent-cool` in group `accent-cool`, not block `accent`).
    const group = byLength(groupNames).find((g) => inFamily(role, g));
    const block = byLength(blocks).find((t) => inFamily(role, t));
    const family = byLength(DICTIONARY_FAMILIES).find((f) => inFamily(role, f));
    const best = [
      group && { kind: "group", name: group },
      block && { kind: "block", name: block },
      family && { kind: "family", name: family },
    ]
      .filter(Boolean)
      .sort((a, b) => b.name.length - a.name.length)[0];
    if (!best) ungrouped.push(role);
    else if (best.kind === "group") (groups[best.name] ??= []).push(role);
    else if (best.kind === "block") (typeBlocks[best.name] ??= []).push(role);
    else (dictionary[best.name] ??= []).push(role);
  }
  return { dictionary, typeBlocks, groups, ungrouped };
}

// ── resolution and rendering ────────────────────────────────────────────────

/** One shadow layer list → CSS for `mode`. `rolePaint(role, mode)` → `{hex, alpha}`. */
export function shadowCss(value, ramps, rolePaint, mode) {
  if (typeof value === "string") return value;
  return value
    .map((l) => {
      let color;
      if (l.color.role !== undefined) {
        const p = rolePaint(l.color.role, mode);
        color = colorCss(p.hex, p.alpha);
      } else {
        const dot = l.color.ref.indexOf(".");
        color = colorCss(ramps[l.color.ref.slice(0, dot)][l.color.ref.slice(dot + 1)], l.color.alpha ?? 1);
      }
      const parts = [px(l.x), px(l.y), px(l.blur)];
      if (l.spread !== undefined && l.spread !== 0) parts.push(px(l.spread));
      return `${l.inset ? "inset " : ""}${parts.join(" ")} ${color}`;
    })
    .join(", ");
}

/** Resolved type roles: `{ name: { family, size, lineHeight, weight, letterSpacing, textTransform, numeric } }`. */
export function resolveType(scales) {
  const out = {};
  for (const [name, t] of sortedEntries(scales.type)) out[name] = { ...t };
  return out;
}

/** Resolved surfaces with the per-mode fallback colour when declared. */
export function resolveBundles(theme, translucent) {
  const out = {};
  for (const [name, s] of sortedEntries(theme.surfaces)) {
    let fallback = null;
    if (s.fallbackAlpha !== undefined && translucent[s.fill]) {
      const side = (mode) => {
        const t = translucent[s.fill][mode];
        return colorCss(t.hex, Math.min(1, t.alpha + s.fallbackAlpha));
      };
      fallback = { light: side("light"), dark: side("dark") };
    }
    out[name] = { ...s, strokeWidth: s.strokeWidth ?? 1, fallback };
  }
  return out;
}

/** CSS custom-property lines for the type roles (non-themed). */
export function typeVarLines(prefix, type) {
  const lines = [];
  for (const [name, t] of sortedEntries(type)) {
    lines.push(`${prefix}-type-${name}-size: ${px(t.size)};`);
    lines.push(`${prefix}-type-${name}-line-height: ${px(t.lineHeight)};`);
    lines.push(`${prefix}-type-${name}-weight: ${String(t.weight)};`);
    lines.push(`${prefix}-type-${name}-tracking: ${px(t.letterSpacing ?? 0)};`);
  }
  return lines;
}

/** `@utility type-<name>` blocks. */
export function typeUtilities(prefix, type) {
  const out = [];
  for (const [name, t] of sortedEntries(type)) {
    const body = [
      `  font-family: var(${prefix}-font-family-${t.family});`,
      `  font-size: var(${prefix}-type-${name}-size);`,
      `  line-height: var(${prefix}-type-${name}-line-height);`,
      `  font-weight: var(${prefix}-type-${name}-weight);`,
      `  letter-spacing: var(${prefix}-type-${name}-tracking);`,
    ];
    if (t.textTransform) body.push(`  text-transform: ${t.textTransform};`);
    if (t.numeric) body.push(`  font-variant-numeric: ${t.numeric};`);
    out.push(`@utility type-${name} {\n${body.join("\n")}\n}`);
  }
  return out;
}

/**
 * `@utility surface-<name>` blocks: the whole effect as one class. The shadow
 * goes through Tailwind's own composition variables (with fallbacks, so it
 * also works when no other shadow/ring utility registered them), so a
 * `ring-*` focus ring added on top composes instead of erasing it.
 */
export function surfaceUtilities(prefix, bundles) {
  const out = [];
  for (const [name, s] of sortedEntries(bundles)) {
    const body = [`  background-color: var(${prefix}-${s.fill});`];
    if (s.stroke) {
      body.push(`  border-width: ${px(s.strokeWidth)};`, "  border-style: solid;", `  border-color: var(${prefix}-${s.stroke});`);
    }
    if (s.radius) body.push(`  border-radius: var(${prefix}-radius-${s.radius});`);
    if (s.shadow) {
      body.push(
        `  --tw-shadow: var(${prefix}-elevation-${s.shadow});`,
        "  box-shadow: var(--tw-inset-shadow, 0 0 #0000), var(--tw-inset-ring-shadow, 0 0 #0000), var(--tw-ring-offset-shadow, 0 0 #0000), var(--tw-ring-shadow, 0 0 #0000), var(--tw-shadow);"
      );
    }
    if (s.backdropBlur) {
      body.push(
        `  -webkit-backdrop-filter: blur(var(${prefix}-blur-${s.backdropBlur}));`,
        `  backdrop-filter: blur(var(${prefix}-blur-${s.backdropBlur}));`
      );
      if (s.fallback) {
        body.push(
          "  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {",
          `    background-color: var(${prefix}-surface-${name}-fallback);`,
          "  }"
        );
      }
    }
    out.push(`@utility surface-${name} {\n${body.join("\n")}\n}`);
  }
  return out;
}

