// `allowIn`: exempt the literals of NAMED top-level data declarations in
// matching files — a table that is code by design (a character-folding map,
// the server strings the code compares against), without switching a rule off
// for the whole file. Only a variable whose initialiser is data qualifies
// (isDataInitializer); anything else in the file is checked as before.
//
//   allowIn: [{ files: "src/search/fold.ts", declarations: ["FOLD"] }]
import { projectPath } from "./jsx.js";
import { matchesAny } from "./glob.js";

export const ALLOW_IN_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: {
      files: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" }, minItems: 1 }] },
      declarations: { type: "array", items: { type: "string" }, minItems: 1 },
    },
    required: ["files", "declarations"],
    additionalProperties: false,
  },
};

/** The declaration names `allowIn` exempts in this file (empty when none). */
export function allowedDeclarations(context, allowIn) {
  const names = new Set();
  if (!Array.isArray(allowIn) || allowIn.length === 0) return names;
  const path = projectPath(context);
  for (const entry of allowIn) {
    const globs = Array.isArray(entry.files) ? entry.files : [entry.files];
    if (matchesAny(path, globs)) for (const n of entry.declarations) names.add(n);
  }
  return names;
}

/**
 * True when `init` is a data table: an object or array literal, possibly
 * through `as const` / `satisfies` / a type assertion, or `new Set(…)` /
 * `new Map(…)` / `Object.freeze(…)` of one. A function, class or component is
 * never data: naming one would exempt all the copy it renders.
 */
export function isDataInitializer(init) {
  if (!init) return false;
  switch (init.type) {
    case "ObjectExpression":
    case "ArrayExpression":
      return true;
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSTypeAssertion":
    case "TSNonNullExpression":
      return isDataInitializer(init.expression);
    case "NewExpression":
      return (
        init.callee.type === "Identifier" &&
        ["Set", "Map", "ReadonlySet", "ReadonlyMap"].includes(init.callee.name) &&
        (init.arguments.length === 0 || isDataInitializer(init.arguments[0]))
      );
    case "CallExpression": {
      const c = init.callee;
      const frozen = c.type === "MemberExpression" && c.object.type === "Identifier" && c.object.name === "Object" && c.property.name === "freeze";
      return frozen && isDataInitializer(init.arguments[0]);
    }
    default:
      return false;
  }
}

/** The name of the top-level data declaration `node` sits in (`const NAME = { … }`, exported too), or null. */
export function topLevelDeclarationName(node) {
  let child = node;
  let parent = node.parent;
  while (parent && parent.type !== "Program") {
    child = parent;
    parent = parent.parent;
  }
  if (!parent) return null;
  const decl = child.type === "ExportNamedDeclaration" ? child.declaration : child;
  if (decl?.type !== "VariableDeclaration") return null;
  const declarator = decl.declarations.find((d) => d.range[0] <= node.range[0] && node.range[1] <= d.range[1]);
  if (!declarator || declarator.id.type !== "Identifier" || !isDataInitializer(declarator.init)) return null;
  // Code inside the table (a function, a component, JSX) is not data: its copy stays checked.
  for (let p = node.parent; p && p !== declarator; p = p.parent) {
    if (["FunctionExpression", "ArrowFunctionExpression", "FunctionDeclaration", "JSXElement", "JSXFragment", "ClassExpression"].includes(p.type)) return null;
  }
  if (node.type === "JSXText") return null;
  return declarator.id.name;
}

/** True when `node` lies inside one of `names` (a Set from allowedDeclarations). */
export function inAllowedDeclaration(node, names) {
  if (names.size === 0) return false;
  const name = topLevelDeclarationName(node);
  return name !== null && names.has(name);
}
