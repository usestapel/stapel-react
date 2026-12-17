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
// Requires `typescript` (an optional peer). Source maps of a rewritten file
// are not regenerated (map: null).
// typescript is an optional peer: it is loaded on first use, so this module
// imports cleanly in an app that never runs the plugin.
let lib = null;
const loadLib = async () => (lib ??= await import("./events-lib.mjs"));

const SOURCE = /\.(tsx?|jsx?|mjs|cjs|mts|cts)$/;

/** Blank declaration metadata in one module; returns the new code or null when unchanged. */
export async function stripDeclarations(code, id) {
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
            const call = unwrap(spec.initializer);
            if (!call || !ts.isCallExpression(call)) continue;
            // prop.oneOf(options, description): the description is last.
            const last = call.arguments[call.arguments.length - 1];
            if (last) blank(last);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (ranges.length === 0) return null;
  ranges.sort((a, b) => b[0] - a[0]);
  let out = code;
  for (const [start, end] of ranges) out = `${out.slice(0, start)}""${out.slice(end)}`;
  return out;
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
      const stripped = await stripDeclarations(code, id.split("?")[0]);
      return stripped === null ? null : { code: stripped, map: null };
    },
  };
}
