// `allowIn`: exempt the literals of NAMED top-level declarations in matching
// files — a data table that is code by design (a character-folding map, the
// server strings the code compares against), without switching a rule off
// for the whole file. Anything outside the named declarations is checked as
// before.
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

/** The name of the top-level declaration `node` sits in (`const NAME = …`, `function NAME`, exported too), or null. */
export function topLevelDeclarationName(node) {
  let child = node;
  let parent = node.parent;
  while (parent && parent.type !== "Program") {
    child = parent;
    parent = parent.parent;
  }
  if (!parent) return null;
  let decl = child;
  if (decl.type === "ExportNamedDeclaration" || decl.type === "ExportDefaultDeclaration") decl = decl.declaration;
  if (!decl) return null;
  if (decl.type === "VariableDeclaration") {
    const declarator = decl.declarations.find((d) => d.range[0] <= node.range[0] && node.range[1] <= d.range[1]);
    return declarator?.id.type === "Identifier" ? declarator.id.name : null;
  }
  if (["FunctionDeclaration", "ClassDeclaration", "TSEnumDeclaration"].includes(decl.type)) return decl.id?.name ?? null;
  return null;
}

/** True when `node` lies inside one of `names` (a Set from allowedDeclarations). */
export function inAllowedDeclaration(node, names) {
  if (names.size === 0) return false;
  const name = topLevelDeclarationName(node);
  return name !== null && names.has(name);
}
