// Gates for the curated palette set (palettes.standard.json). Pure, like
// contrast.mjs: no I/O, no randomness. These checks are NOT part of
// `validateTheme`: a host's own theme answers to the dictionary contract only.
import { checkContrastPairs, contrastRatio, hexToRgb } from "./contrast.mjs";
import { mergeRamps, resolveTheme, validateTheme } from "./lib.mjs";

/** Pairs a palette must hold beyond the dictionary contract of `validateTheme`. */
export const PALETTE_PAIRS = [
  ["text-on-accent", "brand", "text"],
  ["text-on-accent", "brand-hover", "text"],
  ["text-on-accent", "brand-active", "text"],
  ["brand", "brand-subtle", "text"],
  ["brand-hover", "brand-subtle", "text"],
  ["focus-ring", "surface", "ui"],
  ["focus-ring", "surface-raised", "ui"],
  ["focus-ring", "surface-sunken", "ui"],
  ["focus-ring", "surface-overlay", "ui"],
  ["focus-ring", "brand-subtle", "ui"],
];

/** Minimum OKLCH hue distance (degrees) of a random palette from error/warning. */
export const MIN_STATUS_HUE_DISTANCE = 25;

/** Below this OKLCH chroma a colour reads as grey and its hue is not compared. */
export const NEUTRAL_CHROMA = 0.05;

/**
 * Minimum OKLab distance, per mode, between the accents of two random palettes
 * and between a random accent and the error / warning colours.
 * CSS Color 4 puts one just-noticeable difference at 0.02; 2.5 of them keep two
 * projects apart when they are seen one after another, not side by side.
 */
export const MIN_PALETTE_DISTANCE = 0.05;

const MODES = ["light", "dark"];
const HEX6_RE = /^#[0-9a-f]{6}$/;

/** OKLab [L, a, b] of a hex colour. */
export function oklab(hex) {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLCH { l, c, h } of a hex colour; `h` in degrees, 0..360. */
export function oklch(hex) {
  const [l, a, b] = oklab(hex);
  return { l, c: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

/** Euclidean OKLab distance (ΔE OK) between two hex colours. */
export function deltaEOK(hexA, hexB) {
  const a = oklab(hexA);
  const b = oklab(hexB);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Shortest distance between two hues, 0..180 degrees. */
export function hueDistance(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** `theme` with the palette's ramps replaced whole (no step falls through). */
export function applyPalette(theme, palette) {
  return { ...theme, ramps: { ...theme.ramps, ...palette.ramps } };
}

function resolveCore(palette, theme, standardRamps) {
  const themed = applyPalette(theme, palette);
  return resolveTheme(themed, mergeRamps(standardRamps, themed.ramps)).core;
}

/** Shape errors of one entry; the ramp must hold exactly the default's steps. */
export function validatePaletteShape(palette, theme) {
  const errors = [];
  const label = `palette "${palette?.name}"`;
  if (typeof palette?.name !== "string" || !/^[a-z][a-z0-9-]*$/.test(palette.name)) {
    errors.push(`${label}: "name" must match [a-z][a-z0-9-]*`);
  }
  if (typeof palette?.random !== "boolean") errors.push(`${label}: "random" must be a boolean`);
  const want = Object.keys(theme.ramps.brand).join(", ");
  const ramp = palette?.ramps?.brand ?? {};
  if (Object.keys(ramp).join(", ") !== want) {
    errors.push(`${label}: ramps.brand has steps [${Object.keys(ramp).join(", ")}], needs [${want}]`);
  }
  for (const [step, hex] of Object.entries(ramp)) {
    if (!HEX6_RE.test(hex)) errors.push(`${label}: brand.${step} "${hex}" is not a lower-case #rrggbb`);
  }
  return errors;
}

/** The role gate for one palette: `validateTheme` plus {@link PALETTE_PAIRS}. */
export function validatePalette(palette, theme, standardRamps) {
  const shape = validatePaletteShape(palette, theme);
  if (shape.length > 0) return shape;
  const themed = applyPalette(theme, palette);
  const ramps = mergeRamps(standardRamps, themed.ramps);
  const messages = new Set(validateTheme(themed, ramps).errors);
  for (const f of checkContrastPairs(resolveTheme(themed, ramps).core, PALETTE_PAIRS)) {
    messages.add(f.message);
  }
  return [...messages].map((m) => `palette "${palette.name}": ${m}`);
}

/**
 * The tightest brand-dependent pair per mode, by headroom over its threshold:
 * `{ light: { fg, bg, ratio, min }, dark: … }`.
 */
export function measurePalette(palette, theme, standardRamps) {
  const core = resolveCore(palette, theme, standardRamps);
  const surfaces = ["surface", "surface-raised", "surface-sunken", "surface-overlay"];
  const statusFills = ["success-bg", "warning-bg", "error-bg", "info-bg"];
  const pairs = [
    ...PALETTE_PAIRS,
    ...["link", "link-hover"].flatMap((fg) =>
      [...surfaces, "brand-subtle", ...statusFills].map((bg) => [fg, bg, "text"])
    ),
    ...["text", "text-muted", "text-subtle"].map((fg) => [fg, "brand-subtle", "text"]),
  ];
  const out = {};
  for (const mode of MODES) {
    for (const [fg, bg, kind] of pairs) {
      const min = kind === "text" ? 4.5 : 3;
      const ratio = contrastRatio(core[fg][mode], core[bg][mode]);
      if (!out[mode] || ratio / min < out[mode].ratio / out[mode].min) out[mode] = { fg, bg, ratio, min };
    }
  }
  return out;
}

/** Every pair of random palettes with the distance of their accents, per mode. */
export function paletteDistances(palettes, theme, standardRamps) {
  const pool = palettes
    .filter((p) => p.random)
    .map((p) => ({ name: p.name, brand: resolveCore(p, theme, standardRamps).brand }));
  return MODES.flatMap((mode) =>
    pool.flatMap((a, i) =>
      pool.slice(i + 1).map((b) => ({
        mode,
        a: a.name,
        b: b.name,
        distance: deltaEOK(a.brand[mode], b.brand[mode]),
      }))
    )
  );
}

/**
 * Set rules: unique names, hue and colour distance of a random accent from
 * error and warning, and the pairwise distance of random accents.
 */
export function validatePaletteSet(palettes, theme, standardRamps) {
  const errors = [];
  const seen = new Set();
  for (const { name } of palettes) {
    if (seen.has(name)) errors.push(`palette "${name}": duplicate name`);
    seen.add(name);
  }
  for (const palette of palettes.filter((p) => p.random)) {
    const core = resolveCore(palette, theme, standardRamps);
    for (const mode of MODES) {
      for (const status of ["error", "warning"]) {
        const distance = deltaEOK(core.brand[mode], core[status][mode]);
        if (distance < MIN_PALETTE_DISTANCE) {
          errors.push(
            `palette "${palette.name}" and "${status}" (${mode}): ΔE OK ${distance.toFixed(3)} < ${MIN_PALETTE_DISTANCE}`
          );
        }
      }
      const brand = oklch(core.brand[mode]);
      if (brand.c < NEUTRAL_CHROMA) continue;
      for (const status of ["error", "warning"]) {
        const d = hueDistance(brand.h, oklch(core[status][mode]).h);
        if (d < MIN_STATUS_HUE_DISTANCE) {
          errors.push(
            `palette "${palette.name}": hue ${brand.h.toFixed(1)} is ${d.toFixed(1)}° from ` +
              `"${status}" (${mode}), needs ${MIN_STATUS_HUE_DISTANCE}° to be random`
          );
        }
      }
    }
  }
  for (const { mode, a, b, distance } of paletteDistances(palettes, theme, standardRamps)) {
    if (distance < MIN_PALETTE_DISTANCE) {
      errors.push(
        `palettes "${a}" and "${b}" (${mode}): ΔE OK ${distance.toFixed(3)} < ${MIN_PALETTE_DISTANCE}`
      );
    }
  }
  return errors;
}
