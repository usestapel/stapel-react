// Tailwind class-string checker shared by `stapel/tailwind-token-classes`
// (ESLint) and the stylelint preset's `@apply` scan. It grades ONE class at a
// time against the host token manifest (`tokens.manifest.json`, written by
// `stapel-tokens --targets tailwind@4` beside the generated `tailwind.css`):
//
//   variants      `hover:`, `md:`, `dark:`, `group-hover:`, `[&>svg]:`, … are
//                 stripped (split on `:` outside brackets/parens)
//   important     `!bg-x` (v3) and `bg-x!` (v4)
//   modifier      `/50`, `/[0.3]`, `/(--a)` — opacity or line-height
//
// and then decides whether the utility carries a colour, and if so whether
// that colour is a token. It also grades the theme's scales and composites
// (the `scales` option): radius, font-size, shadow, blur / backdrop-blur,
// composite type roles (`type-<role>`; with any defined, arbitrary
// `tracking-[…]` / `leading-[…]` / `font-[…]` and the stock tracking/leading
// names are off-theme too) and surface bundles (`surface-<name>`). A scale is
// graded only when the manifest defines at least one step of it — a theme
// with no opinion on blur leaves `backdrop-blur-[6px]` alone. Spacing and
// sizing are never graded (stock Tailwind spacing is the canon; design-tool
// exports emit it).
import { readFileSync, statSync } from "node:fs";
import { hasColorSyntax, isColorProperty, isNamedColorValue } from "./colors.js";

/**
 * First-comment marker of every stylesheet `@stapel/tokens` generates
 * (`GENERATED_MARKER` in `@stapel/tokens/src/gen/lib.mjs`; a test pins the two
 * equal). The stylelint preset exempts a file by this marker, never by path.
 */
export const GENERATED_MARKER = "@stapel/tokens:generated";

/** Where the scaffold's `stapel-tokens --out ./src/stapel-tokens` puts it. */
export const DEFAULT_MANIFEST_PATH = "src/stapel-tokens/tokens.manifest.json";

// ── manifest ────────────────────────────────────────────────────────────────

const cache = new Map();

/**
 * Load and index a token manifest. Never throws: returns
 * `{ ok: false, reason }` for a missing, unreadable, malformed or EMPTY file —
 * a catalog with no colour tokens would make every check vacuous, and the
 * callers turn that into a loud error rather than a pass.
 */
export function loadTailwindCatalog(absPath) {
  let mtime;
  try {
    mtime = statSync(absPath).mtimeMs;
  } catch {
    return { ok: false, reason: "file does not exist" };
  }
  const hit = cache.get(absPath);
  if (hit && hit.mtime === mtime) return hit.result;
  let result;
  try {
    result = catalogFromManifest(JSON.parse(readFileSync(absPath, "utf8")));
  } catch (e) {
    result = { ok: false, reason: `unreadable JSON (${e.message})` };
  }
  cache.set(absPath, { mtime, result });
  return result;
}

/** Index an already-parsed manifest object (RuleTester / settings path). */
export function catalogFromManifest(manifest) {
  const ns = manifest?.namespaces;
  if (!ns || !Array.isArray(ns.color) || ns.color.length === 0) {
    return { ok: false, reason: "no `namespaces.color` tokens — the manifest is empty or not a tokens.manifest.json" };
  }
  const set = (k) => new Set(Array.isArray(ns[k]) ? ns[k] : []);
  return {
    ok: true,
    colors: set("color"),
    gradients: set("gradient"),
    radius: set("radius"),
    text: set("text"),
    shadow: set("shadow"),
    blur: set("blur"),
    font: set("font"),
    type: set("type"),
    surface: set("surface"),
    dimension: set("dimension"),
    keywords: new Set(manifest.colorKeywords ?? ["current", "inherit", "transparent"]),
    cssVars: new Set(manifest.cssVars ?? []),
    size: ns.color.length,
  };
}

// ── class parsing ───────────────────────────────────────────────────────────

/** Split on `sep` only outside `[...]` and `(...)`. */
function splitTop(s, sep) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth = Math.max(0, depth - 1);
    else if (c === sep && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out;
}

/** `hover:md:!bg-brand/50` → { variants, utility: "bg-brand", modifier: "50" }. */
export function parseClass(cls) {
  const parts = splitTop(cls, ":");
  let utility = parts.pop() ?? "";
  const variants = parts;
  let important = false;
  if (utility.startsWith("!")) {
    important = true;
    utility = utility.slice(1);
  }
  if (utility.endsWith("!")) {
    important = true;
    utility = utility.slice(0, -1);
  }
  let negative = false;
  if (utility.startsWith("-")) {
    negative = true;
    utility = utility.slice(1);
  }
  let modifier = null;
  if (!utility.startsWith("[")) {
    const slash = splitTop(utility, "/");
    if (slash.length > 1) {
      modifier = slash.pop();
      utility = slash.join("/");
    }
  }
  return { variants, important, negative, utility, modifier };
}

// ── what carries a colour ───────────────────────────────────────────────────

const BORDER_SIDES = ["x", "y", "t", "r", "b", "l", "s", "e"];

/** Longest first, so `ring-offset` wins over `ring` and `border-x` over `border`. */
const COLOR_PREFIXES = [
  "ring-offset",
  "inset-ring",
  "inset-shadow",
  "drop-shadow",
  "text-shadow",
  ...BORDER_SIDES.map((s) => `border-${s}`),
  "placeholder",
  "decoration",
  "outline",
  "divide",
  "accent",
  "border",
  "shadow",
  "caret",
  "stroke",
  "text",
  "fill",
  "ring",
  "from",
  "via",
  "bg",
  "to",
];

const INT = /^\d+$/;
const STYLES = /^(solid|dashed|dotted|double|hidden|none)$/;
const OPACITY = /^opacity-.+$/; // v3 compat: bg-opacity-50

/** Per-prefix values that are NOT colours (widths, styles, positions, …). */
const NON_COLOR = {
  bg: (v) =>
    /^(fixed|local|scroll|auto|cover|contain|center|top|bottom|left|right|none|repeat|no-repeat|repeat-x|repeat-y|repeat-round|repeat-space)$/.test(v) ||
    /^((left|right)-(top|bottom)|(top|bottom)-(left|right))$/.test(v) ||
    /^(clip|origin|blend|position|size|repeat)-.+$/.test(v) ||
    /^(linear|radial|conic)(-.+)?$/.test(v) ||
    /^gradient-to-.+$/.test(v) ||
    OPACITY.test(v),
  text: (v) =>
    /^(left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)$/.test(v) || OPACITY.test(v),
  border: (v) =>
    INT.test(v) ||
    STYLES.test(v) ||
    /^(collapse|separate)$/.test(v) ||
    /^spacing(-.+)?$/.test(v) ||
    new RegExp(`^(${BORDER_SIDES.join("|")})(-\\d+)?$`).test(v) ||
    OPACITY.test(v),
  side: (v) => INT.test(v),
  ring: (v) => INT.test(v) || v === "inset" || OPACITY.test(v),
  "ring-offset": (v) => INT.test(v),
  "inset-ring": (v) => INT.test(v),
  outline: (v) => INT.test(v) || STYLES.test(v) || /^offset-.+$/.test(v),
  fill: (v) => v === "none",
  stroke: (v) => INT.test(v) || v === "none",
  from: (v) => /^\d+%$/.test(v),
  via: (v) => /^\d+%$/.test(v),
  to: (v) => /^\d+%$/.test(v),
  decoration: (v) => INT.test(v) || /^(solid|double|dotted|dashed|wavy|auto|from-font|clone|slice)$/.test(v),
  accent: (v) => v === "auto",
  caret: () => false,
  divide: (v) => /^(x|y)(-\d+)?$/.test(v) || /^(x|y)-reverse$/.test(v) || STYLES.test(v) || OPACITY.test(v),
  placeholder: (v) => OPACITY.test(v),
};

/** Stock Tailwind palette: `blue-500`, `slate-950`, `white`, `black`. */
const STOCK_PALETTE =
  /^(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|olive|mist|taupe)-(50|[1-9]00|950)$|^(white|black)$/;

const STOCK_TEXT = /^(xs|sm|base|lg|[2-9]?xl)$/;
const STOCK_TRACKING = /^(tighter|tight|normal|wide|wider|widest)$/;
const STOCK_LEADING = /^(none|tight|snug|normal|relaxed|loose)$/;

/** The scale switches of the `scales` option. */
export const SCALE_KEYS = ["radius", "fontSize", "shadow", "blur", "type", "surface"];

/** `scales: boolean | { radius?, fontSize?, shadow?, blur?, type?, surface? }` → per-key booleans. */
export function scaleSwitches(option) {
  if (option === false) return Object.fromEntries(SCALE_KEYS.map((k) => [k, false]));
  const o = option && typeof option === "object" ? option : {};
  return Object.fromEntries(SCALE_KEYS.map((k) => [k, o[k] !== false]));
}
const STOCK_SHADOW = /^(2xs|xs|sm|md|lg|xl|2xl|inner)$/;
const SHADOW_PREFIXES = new Set(["shadow", "inset-shadow", "drop-shadow", "text-shadow"]);

/** Tailwind arbitrary-value type hints that make a value a colour. */
const NON_COLOR_HINTS = new Set([
  "length", "percentage", "number", "integer", "url", "image", "position", "size",
  "bg-size", "family-name", "line-width", "absolute-size", "relative-size", "angle", "vector",
]);

function matchPrefix(utility) {
  for (const p of COLOR_PREFIXES) {
    if (utility === p) return { prefix: p, value: null };
    if (utility.startsWith(`${p}-`)) return { prefix: p, value: utility.slice(p.length + 1) };
  }
  return null;
}

function varName(text) {
  const m = /^var\(\s*(--[\w-]+)\s*(?:,.*)?\)$/.exec(text.trim());
  return m ? m[1] : null;
}

/** `[a_b]` → `a b` (Tailwind's space escape). */
const unescape = (s) => s.replace(/_/g, " ");

const RADIUS_RE = /^rounded(?:-(?:t|r|b|l|s|e|tl|tr|br|bl|ss|se|es|ee))?(?:-(.+))?$/;

/**
 * Grade one class. Returns null (fine / not ours) or a finding:
 * `{ kind, cls, value, scale? }` with kind one of `arbitraryColor`,
 * `unknownVar`, `stockColor`, `notAToken`, `arbitraryScale`, `unknownScale`.
 */
export function checkClass(cls, catalog, options = {}) {
  const on = scaleSwitches(options.scales);
  const has = (k) => (catalog[k]?.size ?? 0) > 0;
  // A scale is graded when the switch is on AND the theme defines it.
  const grade = {
    radius: on.radius && has("radius"),
    fontSize: on.fontSize && (has("text") || has("type")),
    shadow: on.shadow && has("shadow"),
    blur: on.blur && has("blur"),
    type: on.type && has("type"),
    surface: on.surface && has("surface"),
    font: on.type && (has("font") || has("type")),
  };
  const scales = grade.fontSize; // the font-size arbitrary checks below
  const { utility } = parseClass(cls);
  if (!utility) return null;

  // Composite utilities owned by the theme: type-<role>, surface-<name>.
  for (const [prefix, key] of [["type-", "type"], ["surface-", "surface"]]) {
    if (utility.startsWith(prefix) && grade[key]) {
      const value = utility.slice(prefix.length);
      return catalog[key].has(value) ? null : { kind: "notAToken", cls, value, scale: key };
    }
  }

  // Blur and backdrop blur.
  const blur = /^(?:backdrop-)?blur-(.+)$/.exec(utility);
  if (blur) {
    const value = blur[1];
    if (!grade.blur || value === "none") return null;
    if (value.startsWith("[")) return varName(unescape(value.slice(1, -1))) ? null : { kind: "arbitraryScale", cls, value, scale: "blur" };
    if (value.startsWith("(")) return null;
    return catalog.blur.has(value) ? null : { kind: "unknownScale", cls, value, scale: "blur" };
  }

  // Letter-spacing, line-height and font family/weight: owned by type roles.
  const typePart = /^(tracking|leading|font)-(.+)$/.exec(utility);
  if (typePart) {
    const [, kind, value] = typePart;
    if (value.startsWith("[")) {
      const inner = unescape(value.slice(1, -1));
      if (varName(inner)) return null;
      const g = kind === "font" ? grade.font : grade.type;
      return g ? { kind: "arbitraryScale", cls, value: inner, scale: kind === "font" ? "font" : "type" } : null;
    }
    if (grade.type && ((kind === "tracking" && STOCK_TRACKING.test(value)) || (kind === "leading" && STOCK_LEADING.test(value)))) {
      return { kind: "unknownScale", cls, value, scale: "type" };
    }
    return null;
  }

  // Arbitrary property: [color:#fff], [box-shadow:0_0_0_1px_#000], [--x:…]
  if (utility.startsWith("[") && utility.endsWith("]")) {
    const inner = unescape(utility.slice(1, -1));
    const colon = inner.indexOf(":");
    if (colon === -1) return null;
    const prop = inner.slice(0, colon).trim();
    const value = inner.slice(colon + 1).trim();
    if (hasColorSyntax(value)) return { kind: "arbitraryColor", cls, value };
    if (isColorProperty(prop)) {
      if (isNamedColorValue(value)) return { kind: "arbitraryColor", cls, value };
      const v = varName(value);
      if (v && !catalog.cssVars.has(v)) return { kind: "unknownVar", cls, value: v };
    }
    return null;
  }

  // Radius scale.
  const radius = RADIUS_RE.exec(utility);
  if (radius) {
    const value = radius[1];
    if (!grade.radius || value === undefined) return null;
    if (value.startsWith("[")) return { kind: "arbitraryScale", cls, value, scale: "radius" };
    if (value.startsWith("(")) return null;
    if (catalog.radius.has(value)) return null;
    return { kind: "unknownScale", cls, value, scale: "radius" };
  }

  const hit = matchPrefix(utility);
  if (!hit || hit.value === null) return null;
  const { prefix, value } = hit;

  // Arbitrary value: bg-[#fff], text-[15px], shadow-[0_1px_2px_#000], bg-[var(--x)]
  if (value.startsWith("[") && value.endsWith("]")) {
    let inner = unescape(value.slice(1, -1));
    const hint = /^([a-z-]+):(.+)$/.exec(inner);
    let hinted = null;
    if (hint && !inner.startsWith("var(")) {
      hinted = hint[1];
      inner = hint[2];
    }
    if (hasColorSyntax(inner)) return { kind: "arbitraryColor", cls, value: inner };
    if (hinted === "color" && isNamedColorValue(inner)) return { kind: "arbitraryColor", cls, value: inner };
    if (hinted === null && isNamedColorValue(inner)) return { kind: "arbitraryColor", cls, value: inner };
    const v = varName(inner);
    if (v) return catalog.cssVars.has(v) ? null : { kind: "unknownVar", cls, value: v };
    if (hinted !== null && NON_COLOR_HINTS.has(hinted)) {
      if (scales && prefix === "text" && /size$|length$/.test(hinted)) {
        return { kind: "arbitraryScale", cls, value: inner, scale: "font-size" };
      }
      return null;
    }
    if (scales && prefix === "text" && /^[\d.]+(px|rem|em|pt|%)?$|^calc\(|^clamp\(/.test(inner)) {
      return { kind: "arbitraryScale", cls, value: inner, scale: "font-size" };
    }
    if (grade.shadow && SHADOW_PREFIXES.has(prefix)) {
      return { kind: "arbitraryScale", cls, value: inner, scale: "shadow" };
    }
    return null;
  }

  // CSS variable shorthand: bg-(--x), bg-(color:--x)
  if (value.startsWith("(") && value.endsWith(")")) {
    const inner = value.slice(1, -1);
    const v = /(--[\w-]+)/.exec(inner)?.[1];
    if (v && !catalog.cssVars.has(v)) return { kind: "unknownVar", cls, value: v };
    return null;
  }

  // Named value.
  if (catalog.colors.has(value) || catalog.keywords.has(value)) return null;

  if (prefix === "bg" && value.startsWith("gradient-") && !value.startsWith("gradient-to-")) {
    const name = value.slice("gradient-".length);
    return catalog.gradients.has(name) ? null : { kind: "notAToken", cls, value, scale: "gradient" };
  }
  if (prefix === "text") {
    if (catalog.text.has(value)) return null;
    if (STOCK_TEXT.test(value)) return scales ? { kind: "unknownScale", cls, value, scale: "font-size" } : null;
  }
  if (SHADOW_PREFIXES.has(prefix)) {
    if (value === "none") return null;
    if (prefix === "shadow" && catalog.shadow.has(value)) return null;
    if (STOCK_SHADOW.test(value)) return grade.shadow ? { kind: "unknownScale", cls, value, scale: "shadow" } : null;
  }
  const nonColor = NON_COLOR[prefix.startsWith("border-") ? "side" : prefix] ?? NON_COLOR[prefix];
  if (nonColor && nonColor(value)) return null;

  if (STOCK_PALETTE.test(value)) return { kind: "stockColor", cls, value };
  return { kind: "notAToken", cls, value, scale: "color" };
}

/**
 * Grade every whitespace-separated class in `text`. `options.skipEdges`
 * `{ start, end }` drops a first / last token that touches a `${…}` hole and
 * so is not a whole class. Returns findings with `index` (offset in `text`).
 */
export function checkClassList(text, catalog, options = {}) {
  const findings = [];
  const re = /\S+/g;
  let m;
  const tokens = [];
  while ((m = re.exec(text)) !== null) tokens.push({ cls: m[0], index: m.index });
  tokens.forEach((t, i) => {
    if (options.skipEdges?.start && i === 0 && t.index === 0) return;
    if (options.skipEdges?.end && i === tokens.length - 1 && t.index + t.cls.length === text.length) return;
    const f = checkClass(t.cls, catalog, options);
    if (f) findings.push({ ...f, index: t.index });
  });
  return findings;
}

/** A short, readable sample of a namespace for messages. */
export function sample(set, n = 6) {
  const all = [...set];
  return all.slice(0, n).join(", ") + (all.length > n ? ", …" : "");
}
