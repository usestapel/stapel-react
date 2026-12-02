// Composite "surface" tokens for @stapel/tokens: translucent colour roles,
// gradient roles, named backdrops and host-declared contrast pairs — the
// values glass-style designs are made of (a frosted fill, a sheen, a hairline
// highlight, a glow behind the page) as first-class theme entries, so they
// never appear raw in project code, and their contrast is measured over what
// actually sits behind them.
//
// Pure and side-effect-free, like lib.mjs and contrast.mjs.
//
// ── Schema ──────────────────────────────────────────────────────────────────
//
//   "translucent": {
//     "<role>": {
//       "light": { "ref": "<ramp>.<step>", "alpha": 0..1 },
//       "dark":  { "ref": "<ramp>.<step>", "alpha": 0..1 },   // alpha 1 = opaque in that mode
//       "use":   "fill" | "line" | "fg",       // default "fill"
//       "over":  "<name>" | ["<name>", …],     // core role or backdrop; worst wins
//       "unmeasured": "<reason>",              // …or why it cannot be measured
//       "fg":    ["<role>", …]                 // fill only; default TEXT_ROLES; [] = only via contrastPairs
//     }
//   },
//   "gradients": {
//     "<name>": {
//       "type":  "linear" | "radial",          // default "linear"
//       "angle": <deg>,                        // linear; default 180
//       "shape": "circle" | "ellipse" | "<words>",   // radial; default "circle"
//       "size":  "27.5vw" | "closest-side" | …,      // radial extent (circle: the radius)
//       "center": [<x>, <y>],                  // radial; numbers are %, strings verbatim
//       "light": [ stop, … ] | { "stops": [ stop, … ], angle?, shape?, size?, center? },
//       "dark":  … same …,
//       "over" | "unmeasured" | "fg"           // as above (a gradient is a fill)
//     }
//   },
//   stop = { "ref": "<ramp>.<step>", "alpha"?: 0..1, "at"?: 0..100 }
//        | { "role": "<core or translucent role>", "at"?: 0..100 }
//
//   "backdrops": {                             // what translucent things are measured over
//     "<name>": [ <stack>, … ]                 // several candidates; the WORST wins
//   },
//   <stack> = "<layer>" | ["<layer>", …]       // bottom → top
//   <layer> = core role | translucent role | gradient (every stop is a candidate)
//           | "<gradient>@<i>" (one stop) | backdrop name (first layer only)
//
//   "contrastPairs": [                         // host-declared pairings, both modes
//     { "fg": "<role>", "bg": <stack>, "min": 4.5, "label"?: "<where>" }
//   ]
//
// A translucent foreground is composited over the background first; a
// translucent background over every candidate of the layer below it. The
// bottom of every stack must end up opaque — a translucent layer with nothing
// declared beneath it is a build error, never a guess.
//
// ── Contrast, honestly ──────────────────────────────────────────────────────
//
// A translucent colour has no contrast of its own: it depends on what is
// behind it. So every translucent fill/line (and every gradient with a
// translucent stop) either names what it sits on (`over`) — and is then
// composited over every candidate and measured, worst wins — or states in
// `unmeasured` why there is no knowable backdrop (a sheet over a photograph).
// Neither ⇒ build error. `unmeasured` ⇒ a NOT MEASURED warning on every run
// and an entry in the token manifest; it is never a silent pass. A `fg` role
// is measured where a `contrastPairs` entry names it; one that no pair names
// and that gives no `unmeasured` reason is a NOT MEASURED warning too.

import { contrastRatio, contrastExceptionKey, hexToRgb, TEXT_ROLES } from "./contrast.mjs";

const RAMP_STEP_RE = /^[a-z][a-z0-9]*\.[a-z0-9]+$/i;
const NAME_RE = /^[a-z][a-z0-9-]*$/;
const SHAPE_RE = /^[a-z0-9 %.-]+$/;
const LENGTH_RE = /^(-?[\d.]+(px|%|vw|vh|vmin|vmax|rem|em)|0|closest-side|closest-corner|farthest-side|farthest-corner)$/;
const USES = new Set(["fill", "line", "fg"]);
const MODES = ["light", "dark"];

function sortedEntries(record) {
  return Object.entries(record ?? {})
    .filter(([k]) => !k.startsWith("_"))
    .sort(([a], [b]) => (a < b ? -1 : b < a ? 1 : 0));
}

function resolveRef(ramps, ref) {
  if (typeof ref !== "string" || !RAMP_STEP_RE.test(ref)) return undefined;
  const dot = ref.indexOf(".");
  return ramps[ref.slice(0, dot)]?.[ref.slice(dot + 1)];
}

function num(n) {
  return String(Math.round(n * 1000) / 1000);
}

/** `#rrggbb` + alpha → CSS. Opaque stays hex; translucent is `rgb(r g b / a)`. */
export function colorCss(hex, alpha = 1) {
  if (alpha >= 1) return hex;
  const rgb = hexToRgb(hex);
  return `rgb(${rgb.join(" ")} / ${num(alpha)})`;
}

function toHex([r, g, b]) {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

/** Source-over composite of `hex`@`alpha` on an opaque `backdropHex`. */
export function compositeOver(hex, alpha, backdropHex) {
  const f = hexToRgb(hex);
  const b = hexToRgb(backdropHex);
  if (!f || !b) return null;
  return toHex(f.map((c, i) => alpha * c + (1 - alpha) * b[i]));
}

const asList = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

// ── validation ──────────────────────────────────────────────────────────────

function validateColorRef(where, value, ramps, errors) {
  if (typeof value !== "object" || value === null) {
    errors.push(`tokens: ${where} — expected { "ref": "<ramp>.<step>", "alpha": 0..1 }`);
    return false;
  }
  if (!RAMP_STEP_RE.test(String(value.ref ?? ""))) {
    errors.push(`tokens: ${where}.ref → "${value.ref}" — expected a <ramp>.<step> reference (raw colours are born only in ramps)`);
    return false;
  }
  if (resolveRef(ramps, value.ref) === undefined) {
    errors.push(`tokens: ${where}.ref → "${value.ref}" — no such ramp step`);
    return false;
  }
  if (!hexToRgb(resolveRef(ramps, value.ref))) {
    errors.push(`tokens: ${where}.ref → "${value.ref}" — the ramp step is not a hex colour, so it cannot be blended`);
    return false;
  }
  if (value.alpha !== undefined && !(typeof value.alpha === "number" && value.alpha >= 0 && value.alpha <= 1)) {
    errors.push(`tokens: ${where}.alpha → ${JSON.stringify(value.alpha)} — expected a number in 0..1`);
    return false;
  }
  return true;
}

/** A gradient stop: a ramp ref (+alpha) or a colour role. */
function validateStop(where, stop, ramps, colorRoles, errors) {
  if (stop && typeof stop === "object" && stop.role !== undefined) {
    if (stop.ref !== undefined || stop.alpha !== undefined) {
      errors.push(`tokens: ${where} — a stop is { "role" } OR { "ref", "alpha" }, not both`);
      return false;
    }
    if (!colorRoles.has(stop.role)) {
      errors.push(`tokens: ${where}.role → "${stop.role}" — not a core or translucent role`);
      return false;
    }
  } else if (!validateColorRef(where, stop, ramps, errors)) {
    return false;
  }
  if (stop.at !== undefined && !(typeof stop.at === "number" && stop.at >= 0 && stop.at <= 100)) {
    errors.push(`tokens: ${where}.at — expected a percentage 0..100`);
    return false;
  }
  return true;
}

function validateGeometry(where, g, type, errors) {
  if (g.angle !== undefined && typeof g.angle !== "number") errors.push(`tokens: ${where}.angle — expected degrees (number)`);
  if (g.shape !== undefined && !SHAPE_RE.test(String(g.shape))) errors.push(`tokens: ${where}.shape — expected words like "circle" or "ellipse"`);
  if (g.size !== undefined) {
    const parts = String(g.size).trim().split(/\s+/);
    if (type !== "radial" || parts.length > 2 || !parts.every((p) => LENGTH_RE.test(p))) {
      errors.push(`tokens: ${where}.size → ${JSON.stringify(g.size)} — radial only; a length ("27.5vw", "320px") or an extent keyword ("closest-side")`);
    }
  }
  if (g.center !== undefined) {
    const ok =
      type === "radial" &&
      Array.isArray(g.center) &&
      g.center.length === 2 &&
      g.center.every((c) => typeof c === "number" || (typeof c === "string" && LENGTH_RE.test(c)));
    if (!ok) errors.push(`tokens: ${where}.center — radial only; [x, y] where a number is a percentage ([88, 17.5]) or a length string`);
  }
}

/** Stops + geometry of one mode: an array of stops, or `{ stops, …geometry }`. */
function modeSpec(def, mode) {
  const v = def[mode];
  if (Array.isArray(v)) return { stops: v, geometry: def };
  if (v && typeof v === "object") return { stops: v.stops, geometry: { ...def, ...v } };
  return { stops: undefined, geometry: def };
}

/** Structural validation of `translucent`, `gradients`, `backdrops`, `contrastPairs`. */
export function validateSurfaces(theme, ramps) {
  const errors = [];
  const core = theme.core ?? {};
  const translucentNames = new Set(sortedEntries(theme.translucent).map(([k]) => k));
  const colorRoles = new Set([...Object.keys(core).filter((k) => !k.startsWith("_")), ...translucentNames]);
  const backdropNames = new Set(sortedEntries(theme.backdrops).map(([k]) => k));
  const gradientNames = new Set(sortedEntries(theme.gradients).map(([k]) => k));

  const checkOver = (where, def) => {
    for (const name of asList(def.over)) {
      if (!core[name] && !backdropNames.has(name)) {
        errors.push(`tokens: ${where}.over → "${name}" — neither an opaque core role nor a declared backdrop`);
      }
    }
  };
  const checkMeasure = (where, def, needsBackdrop, use) => {
    const hasOver = def.over !== undefined;
    const hasUnmeasured = def.unmeasured !== undefined;
    if (hasOver && hasUnmeasured) {
      errors.push(`tokens: ${where} — declare "over" OR "unmeasured", not both`);
      return;
    }
    if (hasUnmeasured && (typeof def.unmeasured !== "string" || def.unmeasured.trim().length < 8)) {
      errors.push(`tokens: ${where}.unmeasured — needs a reason (at least 8 characters) saying why no backdrop is knowable`);
      return;
    }
    if (hasOver) checkOver(where, def);
    if (needsBackdrop && use !== "fg" && !hasOver && !hasUnmeasured) {
      errors.push(
        `tokens: ${where} — a translucent value has no contrast of its own. Name what it sits on ` +
          `("over": "surface" — a core role or a backdrop) so it is composited and measured, or say why it cannot be ("unmeasured": "<reason>")`
      );
    }
    if (def.fg !== undefined) {
      if (!Array.isArray(def.fg) || def.fg.some((r) => !colorRoles.has(r))) {
        errors.push(`tokens: ${where}.fg — expected an array of colour role names ([] = measured only through contrastPairs)`);
      }
    }
  };

  for (const [name, def] of sortedEntries(theme.translucent)) {
    const where = `translucent "${name}"`;
    if (!NAME_RE.test(name)) errors.push(`tokens: ${where} — a role name is [a-z][a-z0-9-]*`);
    if (core[name]) errors.push(`tokens: ${where} — collides with the core role of the same name`);
    if (def.use !== undefined && !USES.has(def.use)) {
      errors.push(`tokens: ${where}.use → "${def.use}" — expected "fill", "line" or "fg"`);
    }
    let translucent = false;
    for (const mode of MODES) {
      if (def[mode] === undefined) {
        errors.push(`tokens: ${where} — missing value for "${mode}" (a role must be a {light,dark} pair)`);
        continue;
      }
      if (validateColorRef(`${where}.${mode}`, def[mode], ramps, errors) && (def[mode].alpha ?? 1) < 1) {
        translucent = true;
      }
    }
    checkMeasure(where, def, translucent, def.use ?? "fill");
  }

  for (const [name, def] of sortedEntries(theme.gradients)) {
    const where = `gradient "${name}"`;
    if (!NAME_RE.test(name) || name.startsWith("to-")) {
      errors.push(`tokens: ${where} — a gradient name is [a-z][a-z0-9-]* and must not start with "to-" (Tailwind's bg-gradient-to-*)`);
    }
    const type = def.type ?? "linear";
    if (type !== "linear" && type !== "radial") errors.push(`tokens: ${where}.type → "${type}" — expected "linear" or "radial"`);
    validateGeometry(where, def, type, errors);
    let translucent = false;
    for (const mode of MODES) {
      const { stops } = modeSpec(def, mode);
      if (!Array.isArray(def[mode])) validateGeometry(`${where}.${mode}`, def[mode] ?? {}, type, errors);
      if (!Array.isArray(stops) || stops.length < 2) {
        errors.push(`tokens: ${where}.${mode} — expected at least two stops`);
        continue;
      }
      stops.forEach((stop, i) => {
        if (!validateStop(`${where}.${mode}[${i}]`, stop, ramps, colorRoles, errors)) return;
        if (stop.role !== undefined) {
          const t = theme.translucent?.[stop.role];
          if (t && (t[mode]?.alpha ?? 1) < 1) translucent = true;
        } else if ((stop.alpha ?? 1) < 1) {
          translucent = true;
        }
      });
    }
    checkMeasure(where, def, translucent, "fill");
  }

  // Backdrops and pairs: names first, then every stack must resolve opaque.
  const layerKnown = (layer, first) => {
    if (typeof layer !== "string") return false;
    if (colorRoles.has(layer) || gradientNames.has(layer)) return true;
    if (first && backdropNames.has(layer)) return true;
    const at = /^(.+)@(\d+)$/.exec(layer);
    return Boolean(at && gradientNames.has(at[1]));
  };
  const checkStack = (where, stack) => {
    const layers = asList(stack);
    if (layers.length === 0) {
      errors.push(`tokens: ${where} — an empty stack`);
      return;
    }
    layers.forEach((layer, i) => {
      if (!layerKnown(layer, i === 0)) {
        errors.push(
          `tokens: ${where}[${i}] → ${JSON.stringify(layer)} — not a colour role, gradient, "<gradient>@<stop>"` +
            (i === 0 ? " or backdrop" : " (a backdrop can only be the bottom layer)")
        );
      }
    });
  };
  for (const [name, stacks] of sortedEntries(theme.backdrops)) {
    const where = `backdrop "${name}"`;
    if (!NAME_RE.test(name)) errors.push(`tokens: ${where} — a backdrop name is [a-z][a-z0-9-]*`);
    if (colorRoles.has(name) || gradientNames.has(name)) errors.push(`tokens: ${where} — collides with a colour role or gradient of the same name`);
    if (!Array.isArray(stacks) || stacks.length === 0) {
      errors.push(`tokens: ${where} — expected a non-empty list of stacks (each a candidate backdrop)`);
      continue;
    }
    stacks.forEach((s, i) => checkStack(`${where}[${i}]`, s));
  }
  const pairs = theme.contrastPairs;
  if (pairs !== undefined && !Array.isArray(pairs)) errors.push(`tokens: contrastPairs — expected an array`);
  asList(pairs).forEach((p, i) => {
    const where = `contrastPairs[${i}]${p?.label ? ` (${p.label})` : ""}`;
    if (!p || typeof p !== "object") {
      errors.push(`tokens: ${where} — expected { "fg", "bg", "min" }`);
      return;
    }
    if (!colorRoles.has(p.fg)) errors.push(`tokens: ${where}.fg → "${p.fg}" — not a colour role`);
    if (!(typeof p.min === "number" && p.min >= 1 && p.min <= 21)) errors.push(`tokens: ${where}.min — expected a ratio 1..21 (4.5 text, 3 large text / UI)`);
    checkStack(`${where}.bg`, p.bg);
  });

  // Every stack resolves to opaque candidates in both modes (only when the
  // names are sound — a dangling name is already reported above).
  if (errors.length === 0) {
    const ctx = makeContext(theme, ramps);
    for (const [name] of sortedEntries(theme.backdrops)) {
      for (const mode of MODES) {
        try {
          backdropCandidates(ctx, name, mode);
        } catch (e) {
          errors.push(`tokens: backdrop "${name}" (${mode}) — ${e.message}`);
        }
      }
    }
    asList(pairs).forEach((p, i) => {
      for (const mode of MODES) {
        try {
          expandStack(ctx, asList(p.bg), mode);
        } catch (e) {
          errors.push(`tokens: contrastPairs[${i}].bg (${mode}) — ${e.message}`);
        }
      }
    });
  }
  return errors;
}

// ── resolution ──────────────────────────────────────────────────────────────

function geometryHead(type, g) {
  if (type === "linear") return `${num(g.angle ?? 180)}deg`;
  const parts = [String(g.shape ?? "circle")];
  if (g.size !== undefined) parts.push(String(g.size));
  if (g.center !== undefined) {
    const c = g.center.map((v) => (typeof v === "number" ? `${num(v)}%` : v));
    parts.push(`at ${c.join(" ")}`);
  }
  return parts.join(" ");
}

/** Resolve `translucent` and `gradients` into what the renderers and the contrast check read. */
export function resolveSurfaces(theme, ramps) {
  const translucent = {};
  for (const [name, def] of sortedEntries(theme.translucent)) {
    const side = (mode) => {
      const v = def[mode];
      const hex = resolveRef(ramps, v.ref);
      const alpha = v.alpha ?? 1;
      return { hex, alpha, ref: v.ref, css: colorCss(hex, alpha) };
    };
    translucent[name] = {
      light: side("light"),
      dark: side("dark"),
      use: def.use ?? "fill",
      over: def.over === undefined ? null : asList(def.over),
      unmeasured: def.unmeasured ?? null,
      fg: def.fg ?? null,
    };
  }
  const roleColor = (role, mode) => {
    if (translucent[role]) return { hex: translucent[role][mode].hex, alpha: translucent[role][mode].alpha };
    return { hex: resolveRef(ramps, theme.core?.[role]?.[mode]), alpha: 1 };
  };
  const gradients = {};
  for (const [name, def] of sortedEntries(theme.gradients)) {
    const type = def.type ?? "linear";
    const side = (mode) => {
      const { stops: raw, geometry } = modeSpec(def, mode);
      const stops = raw.map((s) => {
        const { hex, alpha } = s.role !== undefined ? roleColor(s.role, mode) : { hex: resolveRef(ramps, s.ref), alpha: s.alpha ?? 1 };
        return { hex, alpha, ref: s.role !== undefined ? `role:${s.role}` : s.ref, at: s.at ?? null, css: colorCss(hex, alpha) };
      });
      const parts = stops.map((s) => (s.at === null ? s.css : `${s.css} ${num(s.at)}%`));
      return { stops, css: `${type}-gradient(${geometryHead(type, geometry)}, ${parts.join(", ")})` };
    };
    gradients[name] = {
      type,
      light: side("light"),
      dark: side("dark"),
      over: def.over === undefined ? null : asList(def.over),
      unmeasured: def.unmeasured ?? null,
      fg: def.fg ?? null,
    };
  }
  return { translucent, gradients };
}

// ── stacks and backdrops ────────────────────────────────────────────────────

/** Everything colour-shaped a stack can name, per mode. */
export function makeContext(theme, ramps) {
  const { translucent, gradients } = resolveSurfaces(theme, ramps);
  const core = {};
  for (const [name, def] of sortedEntries(theme.core)) {
    core[name] = { light: resolveRef(ramps, def?.light), dark: resolveRef(ramps, def?.dark) };
  }
  return { core, translucent, gradients, backdrops: theme.backdrops ?? {}, memo: new Map() };
}

/** The paints (`{hex, alpha}`) a single layer contributes in `mode`. */
function paintsOf(ctx, layer, mode) {
  if (ctx.core[layer]) return [{ hex: ctx.core[layer][mode], alpha: 1 }];
  if (ctx.translucent[layer]) return [{ hex: ctx.translucent[layer][mode].hex, alpha: ctx.translucent[layer][mode].alpha }];
  if (ctx.gradients[layer]) return ctx.gradients[layer][mode].stops.map((s) => ({ hex: s.hex, alpha: s.alpha }));
  const at = /^(.+)@(\d+)$/.exec(layer);
  if (at && ctx.gradients[at[1]]) {
    const stop = ctx.gradients[at[1]][mode].stops[Number(at[2])];
    if (!stop) throw new Error(`"${layer}" — the gradient has no stop ${at[2]}`);
    return [{ hex: stop.hex, alpha: stop.alpha }];
  }
  throw new Error(`unknown layer "${layer}"`);
}

/**
 * Expand a stack (bottom → top) into every opaque colour it can composite to
 * in `mode`. A gradient layer multiplies the candidates by its stops; a
 * backdrop name (bottom only) starts from that backdrop's candidates. Throws
 * when a translucent layer has nothing opaque beneath it.
 */
export function expandStack(ctx, layers, mode, seen = new Set()) {
  let candidates = [null];
  layers.forEach((layer, i) => {
    if (i === 0 && ctx.backdrops[layer] !== undefined && !ctx.core[layer] && !ctx.translucent[layer] && !ctx.gradients[layer]) {
      candidates = backdropCandidates(ctx, layer, mode, seen);
      return;
    }
    const next = [];
    for (const below of candidates) {
      for (const p of paintsOf(ctx, layer, mode)) {
        if (p.alpha >= 1) next.push(p.hex);
        else if (below === null) {
          throw new Error(`"${layer}" is translucent with nothing opaque beneath it — start the stack with an opaque role or a backdrop`);
        } else next.push(compositeOver(p.hex, p.alpha, below));
      }
    }
    candidates = next;
  });
  return [...new Set(candidates)];
}

/** Every candidate colour of a named backdrop in `mode`, deduplicated. */
export function backdropCandidates(ctx, name, mode, seen = new Set()) {
  const key = `${name}:${mode}`;
  if (ctx.memo.has(key)) return ctx.memo.get(key);
  if (seen.has(name)) throw new Error(`backdrop "${name}" refers to itself`);
  const nextSeen = new Set(seen).add(name);
  const out = [];
  for (const stack of ctx.backdrops[name]) out.push(...expandStack(ctx, asList(stack), mode, nextSeen));
  const result = [...new Set(out)];
  ctx.memo.set(key, result);
  return result;
}

/** Candidates beneath something that sits `over` these names (core role or backdrop). */
function overCandidates(ctx, overNames, mode) {
  const out = [];
  for (const name of overNames) {
    if (ctx.core[name]) out.push(ctx.core[name][mode]);
    else out.push(...backdropCandidates(ctx, name, mode));
  }
  return [...new Set(out)];
}

/** Worst ratio of `fg` (a paint, possibly translucent) over opaque candidates. */
function worstRatio(fg, candidates) {
  let worst = null;
  for (const bg of candidates) {
    const fgHex = fg.alpha >= 1 ? fg.hex : compositeOver(fg.hex, fg.alpha, bg);
    const ratio = contrastRatio(fgHex, bg);
    if (ratio !== null && (worst === null || ratio < worst.ratio)) worst = { ratio, on: bg };
  }
  return worst;
}

const THRESHOLD = { text: 4.5, decorative: 3.0 };

/** The paint of a colour role in `mode`, or null. */
function rolePaint(ctx, role, mode) {
  if (ctx.core[role]) return { hex: ctx.core[role][mode], alpha: 1 };
  if (ctx.translucent[role]) return { hex: ctx.translucent[role][mode].hex, alpha: ctx.translucent[role][mode].alpha };
  return null;
}

/**
 * Contrast for composite surfaces and host-declared pairs, in both modes.
 * Returns `{ failures, unmeasured }`: failures in the same record shape as
 * `checkContrastPairs` (so the same `contrastExceptions` apply — `bg` is the
 * translucent role / gradient name / backdrop, or the pair's stack joined
 * with ">"), and the list of entries that declared themselves unmeasurable,
 * for a loud warning and the manifest.
 */
export function checkSurfaceContrast(theme, ramps) {
  const ctx = makeContext(theme, ramps);
  const failures = [];
  const unmeasured = [];
  const pairs = asList(theme.contrastPairs);
  const pairFg = new Set(pairs.map((p) => p.fg));

  const measureFill = (name, def, layer) => {
    const fgRoles = def.fg ?? TEXT_ROLES;
    for (const mode of MODES) {
      const groups = def.over ? def.over.map((o) => [o, expandStack(ctx, [o, layer], mode)]) : [[null, expandStack(ctx, [layer], mode)]];
      for (const fgName of fgRoles) {
        const fg = rolePaint(ctx, fgName, mode);
        if (!fg) continue;
        let worst = null;
        for (const [, cands] of groups) {
          const w = worstRatio(fg, cands);
          if (w && (worst === null || w.ratio < worst.ratio)) worst = w;
        }
        if (worst && worst.ratio < THRESHOLD.text) failures.push(failure(fgName, name, mode, THRESHOLD.text, worst));
      }
    }
  };

  for (const [name, def] of Object.entries(ctx.translucent)) {
    if (def.unmeasured) {
      unmeasured.push({ token: name, kind: "translucent", reason: def.unmeasured });
      continue;
    }
    if (def.use === "fg") {
      if (!pairFg.has(name)) {
        unmeasured.push({ token: name, kind: "translucent", reason: "a translucent foreground no contrastPairs entry names" });
      }
      continue;
    }
    if (def.use === "line") {
      // A line drawn ON its backdrop: 3:1 against it, graded as decorative.
      if (!def.over) continue; // opaque in both modes with no backdrop: nothing to composite
      for (const overName of def.over) {
        for (const mode of MODES) {
          const cands = overCandidates(ctx, [overName], mode);
          const line = { hex: def[mode].hex, alpha: def[mode].alpha };
          const w = worstRatio(line, cands);
          if (w && w.ratio < THRESHOLD.decorative) failures.push(failure(name, overName, mode, THRESHOLD.decorative, w, true));
        }
      }
      continue;
    }
    if (!def.over && (def.light.alpha < 1 || def.dark.alpha < 1)) continue; // validated upstream
    measureFill(name, def, name);
  }
  for (const [name, def] of Object.entries(ctx.gradients)) {
    if (def.unmeasured) {
      unmeasured.push({ token: `gradient-${name}`, kind: "gradient", reason: def.unmeasured });
      continue;
    }
    measureFill(name, def, name);
  }
  for (const p of pairs) {
    const layers = asList(p.bg);
    const bgKey = layers.join(">");
    for (const mode of MODES) {
      const fg = rolePaint(ctx, p.fg, mode);
      const w = worstRatio(fg, expandStack(ctx, layers, mode));
      if (w && w.ratio < p.min) failures.push(failure(p.fg, bgKey, mode, p.min, w, p.min < 4.5, p.label));
    }
  }
  return { failures, unmeasured, pairsChecked: pairs.length };
}

function failure(fgName, bgName, mode, threshold, worst, decorative = false, label = null) {
  return {
    fgName,
    bgName,
    mode,
    kind: decorative ? "decorative" : "text",
    ratio: worst.ratio,
    threshold,
    key: contrastExceptionKey(fgName, bgName, mode),
    message:
      `contrast: ${fgName} on ${bgName} (${mode}, composited) = ${worst.ratio.toFixed(2)}:1 < ${threshold} ` +
      (decorative ? "(WCAG 1.4.11, decorative)" : "(WCAG AA)") +
      ` — worst on ${worst.on}` +
      (label ? ` [${label}]` : ""),
  };
}
