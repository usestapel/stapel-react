// Build-time strip of declaration metadata (interaction canon §2.6): with
// test ids off, a production bundle needs event NAMES (they go on the wire)
// but not event descriptions, prop descriptions, or anything of a mark
// (marks only shape test ids). This Vite/Rollup plugin blanks those string
// literals inside defineEvent / defineMark calls before bundling.
//
//   // vite.config.ts
//   import { stapelStrip } from "@stapel/analytics/vite";
//   plugins: [stapelStrip({ testIds: process.env.VITE_STAPEL_TEST_IDS === "1" })]
//
// What the bundle loses: in a production build with test ids off, every
// event and prop description and every mark name become "" — app code must
// never read `description`, or a mark's `name`, at run time. Requires
// `typescript` (an optional peer). A rewritten module comes with a
// character-exact source map, so stack traces and devtools stay on the
// original columns.
// typescript is an optional peer: it is loaded on first use, so this module
// imports cleanly in an app that never runs the plugin.
let lib = null;
const loadLib = async () => (lib ??= await import("./events-lib.mjs"));

const SOURCE = /\.(tsx?|jsx?|mjs|cjs|mts|cts)$/;

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function vlq(value) {
  let v = value < 0 ? (-value << 1) | 1 : value << 1;
  let out = "";
  do {
    let digit = v & 31;
    v >>>= 5;
    if (v > 0) digit |= 32;
    out += B64[digit];
  } while (v > 0);
  return out;
}

/**
 * The source map of replacing each `[start, end)` range of `code` (sorted
 * ascending, disjoint) with `""`: one segment per generated character, so
 * every column traces back exactly through a map chain.
 */
export function blankingMap(code, ranges, source) {
  const lines = [];
  let segments = [];
  let genCol = 0;
  let prevGenCol = 0;
  let prevLine = 0;
  let prevCol = 0;
  let line = 0;
  let col = 0;
  const emit = () => {
    segments.push(vlq(genCol - prevGenCol) + "A" + vlq(line - prevLine) + vlq(col - prevCol));
    prevGenCol = genCol;
    prevLine = line;
    prevCol = col;
  };
  const advance = (ch) => {
    if (ch === "\n") {
      line += 1;
      col = 0;
    } else {
      col += 1;
    }
  };
  let next = 0;
  for (let i = 0; i < code.length; ) {
    const range = ranges[next];
    if (range !== undefined && i === range[0]) {
      emit();
      genCol += 2;
      for (; i < range[1]; i += 1) advance(code[i]);
      next += 1;
      continue;
    }
    const ch = code[i];
    if (ch === "\n") {
      lines.push(segments.join(","));
      segments = [];
      genCol = 0;
      prevGenCol = 0;
    } else {
      emit();
      genCol += 1;
    }
    advance(ch);
    i += 1;
  }
  lines.push(segments.join(","));
  return { version: 3, sources: [source], names: [], mappings: lines.join(";") };
}

/** Blank declaration metadata in one module; returns the new code or null when unchanged. */
export async function stripDeclarations(code, id) {
  const result = await stripWithMap(code, id);
  return result === null ? null : result.code;
}

/** {@link stripDeclarations} with the source map of the rewrite; null when unchanged. */
export async function stripWithMap(code, id) {
  if (!code.includes("defineEvent") && !code.includes("defineMark")) return null;
  const { declarerBindings, declarerCallKind, scriptKindOf, ts, unwrap } = await loadLib();
  const sf = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true, scriptKindOf(id));
  const local = declarerBindings(sf);
  const ranges = [];
  const blank = (node) => {
    const literal = unwrap(node);
    if (literal && ts.isStringLiteralLike(literal) && literal.text !== "") {
      ranges.push([literal.getStart(sf), literal.getEnd()]);
    }
  };
  const visit = (node) => {
    const kind = declarerCallKind(node, local);
    const arg = kind === null ? null : unwrap(node.arguments[0]);
    if (arg && ts.isObjectLiteralExpression(arg)) {
      for (const p of arg.properties) {
        if (!ts.isPropertyAssignment(p) || !p.name || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) continue;
        const key = p.name.text;
        if (key === "description" || (kind === "mark" && key === "name")) blank(p.initializer);
        if (key === "props") {
          const props = unwrap(p.initializer);
          if (!props || !ts.isObjectLiteralExpression(props)) continue;
          for (const spec of props.properties) {
            if (!ts.isPropertyAssignment(spec)) continue;
            let call = unwrap(spec.initializer);
            while (call && ts.isCallExpression(call)) {
              // prop.oneOf(options, description): the description is last;
              // prop.optional(prop.<type>(…)): the inner call holds it.
              const last = call.arguments[call.arguments.length - 1];
              const inner = unwrap(last);
              if (inner && ts.isCallExpression(inner)) {
                call = inner;
                continue;
              }
              if (last) blank(last);
              break;
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (ranges.length === 0) return null;
  ranges.sort((a, b) => a[0] - b[0]);
  let out = "";
  let at = 0;
  for (const [start, end] of ranges) {
    out += `${code.slice(at, start)}""`;
    at = end;
  }
  out += code.slice(at);
  return { code: out, map: blankingMap(code, ranges, id) };
}

/** The Vite plugin. A no-op while test ids are on. */
export function stapelStrip(options = {}) {
  return {
    name: "stapel-strip",
    enforce: "pre",
    apply: "build",
    async transform(code, id) {
      if (options.testIds === true || id.includes("/node_modules/") || !SOURCE.test(id.split("?")[0])) {
        return null;
      }
      return stripWithMap(code, id.split("?")[0]);
    },
  };
}
