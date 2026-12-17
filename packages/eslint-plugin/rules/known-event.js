// stapel/known-event — frontend-guardrails §3 (failure mode F10: "string events
// with invented names") and interaction canon §2.2 (one registry). An event or
// mark used at an emit or seam call site whose name is not in the generated
// catalog is flagged as DRIFT: right after you add a declaration the registry
// is stale until the generator runs, and the message says so. Once the drift
// gate is green, an unknown name is a typo, a removed declaration, or an object
// that was never declared (hand-built `{ name: "…" }`).
//
// Data-driven (§2.1): the known set is the `events` section of the package
// manifests, or the app projection `stapel-events gen` writes
// (`{ schema: 1, events: [...] }`). A missing catalog degrades the rule to a
// no-op (never guesses).
//
// Call sites: the emitters (`track`, `tracked`, `trackedSubmit`; the event is
// the first argument) and every form of the interaction seam (`ix`,
// `ix.handlers`, `ix.field`, `ix.scroll` take an event; `ix.mark`, `ix.flow`,
// `ix.untracked` take a mark). The declaration is read from a string literal,
// a same-file `const x = defineEvent/defineMark({ name: "…" })` (or a
// declaration-shaped object literal), or an identifier imported by a relative
// path from a file that declares it (named, default and namespace imports,
// re-exports followed three levels deep). Anything else is skipped, so the rule
// never reports what it cannot read; the ratchet prints how many sites that
// was. At a seam site a hand-built object (`ix({ name: "…" }, …)`, or such an
// object behind a name) is reported: the seam takes declarations.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { EVENTS_SCHEMAS, loadEventsCatalog, stapelSettings } from "../lib/data.js";
import { seamResolver } from "../lib/seam.js";
import { noteInert, noteOnce } from "../lib/subjects.js";

const DEFAULT_EMITTERS = ["track", "tracked", "trackedSubmit"];
const DEFAULT_DEFINERS = ["defineEvent", "defineMark"];
const MARK_DEFINERS = new Set(["defineMark"]);
/** Seam methods whose first argument is a mark; every other form takes an event. */
const MARK_METHODS = new Set(["mark", "flow", "untracked"]);
const SOURCE_EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"];

function isStringLiteral(node) {
  return node && node.type === "Literal" && typeof node.value === "string";
}

function objProp(objExpr, key) {
  for (const p of objExpr.properties) {
    if (
      p.type === "Property" &&
      !p.computed &&
      ((p.key.type === "Identifier" && p.key.name === key) ||
        (p.key.type === "Literal" && p.key.value === key))
    )
      return p;
  }
  return null;
}

function calleeName(callee) {
  if (callee.type === "Identifier") return callee.name;
  if (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.property.type === "Identifier"
  )
    return callee.property.name;
  return null;
}

/** Strip `as const`, `satisfies T`, `<T>x`, `x!` and parentheses. */
function unwrap(node) {
  let n = node;
  while (
    n &&
    (n.type === "TSAsExpression" ||
      n.type === "TSSatisfiesExpression" ||
      n.type === "TSTypeAssertion" ||
      n.type === "TSNonNullExpression" ||
      n.type === "ParenthesizedExpression")
  )
    n = n.expression;
  return n;
}

/**
 * The declaration an initialiser makes: `defineEvent({ name: "…" })` → event,
 * `defineMark({ name: "…" })` → mark, an object literal with a literal `name`
 * → `kind: "mark"` when it says so, else event, flagged `handBuilt` (never
 * declared, so never projected). null when not readable.
 */
function declarationOf(init, definers) {
  const n = unwrap(init);
  if (!n) return null;
  if (n.type === "CallExpression") {
    const callee = calleeName(n.callee);
    if (!callee || !definers.has(callee)) return null;
    const arg = unwrap(n.arguments[0]);
    if (!arg || arg.type !== "ObjectExpression") return null;
    const nameProp = objProp(arg, "name");
    if (!nameProp || !isStringLiteral(nameProp.value)) return null;
    return { name: nameProp.value.value, kind: MARK_DEFINERS.has(callee) ? "mark" : "event" };
  }
  if (n.type === "ObjectExpression") {
    const nameProp = objProp(n, "name");
    if (!nameProp || !isStringLiteral(nameProp.value)) return null;
    const kindProp = objProp(n, "kind");
    const kind = kindProp && isStringLiteral(kindProp.value) && kindProp.value.value === "mark" ? "mark" : "event";
    return { name: nameProp.value.value, kind, handBuilt: true };
  }
  return null;
}

// ── imported declarations ─────────────────────────────────────────────────

/** path -> { mtime, ast } */
const parsedFiles = new Map();

function resolveModule(fromFile, spec) {
  if (typeof spec !== "string" || !spec.startsWith(".")) return null;
  const base = resolve(dirname(fromFile), spec);
  const candidates = [base];
  // `./events.js` written for a `.ts` source (TS module resolution).
  const m = /\.(m|c)?js$/.exec(base);
  if (m) {
    const stem = base.slice(0, -m[0].length);
    candidates.push(`${stem}.${m[1] ?? ""}ts`, `${stem}.tsx`);
  }
  for (const ext of SOURCE_EXTS) candidates.push(base + ext);
  for (const ext of SOURCE_EXTS) candidates.push(resolve(base, `index${ext}`));
  for (const c of candidates) {
    try {
      if (existsSync(c) && statSync(c).isFile()) return c;
    } catch {
      /* next */
    }
  }
  return null;
}

function parseFile(path, parser) {
  let mtime;
  try {
    mtime = statSync(path).mtimeMs;
  } catch {
    return null;
  }
  const hit = parsedFiles.get(path);
  if (hit && hit.mtime === mtime) return hit.ast;
  let ast = null;
  try {
    const code = readFileSync(path, "utf8");
    const options = {
      ecmaVersion: "latest",
      sourceType: "module",
      ecmaFeatures: { jsx: true },
      filePath: path,
      range: false,
      loc: false,
    };
    if (parser && typeof parser.parseForESLint === "function") ast = parser.parseForESLint(code, options).ast;
    else if (parser && typeof parser.parse === "function") ast = parser.parse(code, options);
  } catch {
    ast = null;
  }
  parsedFiles.set(path, { mtime, ast });
  return ast;
}

const exportedName = (n) => (n.type === "Identifier" ? n.name : String(n.value));

/**
 * The declaration a module exports under `name` ("default" for the default
 * export): `{ name, kind }`, or null when it cannot be read.
 */
function exportedDeclaration(path, name, parser, definers, depth = 0) {
  if (depth > 3) return null;
  const ast = parseFile(path, parser);
  if (!ast) return null;
  const locals = new Map();
  const collect = (decl) => {
    if (decl?.type !== "VariableDeclaration") return;
    for (const d of decl.declarations) if (d.id.type === "Identifier" && d.init) locals.set(d.id.name, d.init);
  };
  for (const stmt of ast.body) {
    collect(stmt);
    if (stmt.type === "ExportNamedDeclaration") collect(stmt.declaration);
  }
  const fromLocal = (local) => (locals.has(local) ? declarationOf(locals.get(local), definers) : null);
  const stars = [];
  for (const stmt of ast.body) {
    if (stmt.type === "ExportNamedDeclaration") {
      if (stmt.declaration?.type === "VariableDeclaration") {
        for (const d of stmt.declaration.declarations)
          if (d.id.type === "Identifier" && d.id.name === name) return fromLocal(name);
      }
      for (const s of stmt.specifiers ?? []) {
        if (exportedName(s.exported) !== name) continue;
        const local = exportedName(s.local);
        if (stmt.source) {
          const next = resolveModule(path, stmt.source.value);
          return next ? exportedDeclaration(next, local, parser, definers, depth + 1) : null;
        }
        return fromLocal(local);
      }
    } else if (stmt.type === "ExportDefaultDeclaration" && name === "default") {
      const d = stmt.declaration;
      return d.type === "Identifier" ? fromLocal(d.name) : declarationOf(d, definers);
    } else if (stmt.type === "ExportAllDeclaration" && !stmt.exported && stmt.source) {
      stars.push(stmt.source.value);
    }
  }
  for (const spec of stars) {
    const next = resolveModule(path, spec);
    const found = next && exportedDeclaration(next, name, parser, definers, depth + 1);
    if (found) return found;
  }
  return null;
}

export default {
  meta: {
    type: "suggestion",
    subject: "name",
    docs: {
      description:
        "Warn when an event or mark used at an emit or interaction-seam call site is absent from the generated events catalog (registry drift — run the generator), or is a mark where an event is required.",
    },
    schema: [
      {
        type: "object",
        properties: {
          emitters: { type: "array", items: { type: "string" } },
          definers: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      unknownEvent:
        '{{what}} "{{name}}" is not in the generated events catalog. If you just declared it, run the generator (`stapel-events gen` in an app, `pnpm gen:events` in the monorepo); otherwise it is a typo, a removed declaration, or an object that was never declared with defineEvent / defineMark. §3 stapel/known-event',
      handBuilt:
        '{{what}} "{{name}}" at {{site}} is a hand-built object, not a declaration: nothing declared it, so the generator never projects it. Declare it with {{definer}}({ name: "{{name}}", … }) in this file or a module it imports, and pass that. §3 stapel/known-event',
      markAsEvent:
        '"{{name}}" is a mark (it records nothing) where {{site}} needs an event. Declare an event with defineEvent, or use ix.mark / ix.flow / ix.untracked for a mark. §3 stapel/known-event',
    },
  },
  create(context) {
    const settings = stapelSettings(context);
    const catalog = loadEventsCatalog(settings);
    const unsupported = catalog.unsupported
      .map((u) => `${u.path}: schema ${u.schema} is not supported by this plugin version (it reads schema ${EVENTS_SCHEMAS.join(", ")}); upgrade @stapel/eslint-plugin`)
      .join("; ");
    if (!catalog.loaded) {
      // No catalog → no-op, never guess; said once by the ratchet.
      noteInert(
        context,
        "known-event",
        unsupported ||
          "no events catalog (the `events` section of a package manifest.json, an app's events.json from `stapel-events gen`, settings.stapel.eventsCatalog or settings.stapel.eventNames) was found, so no event name is checked"
      );
      return {};
    }
    if (unsupported) noteOnce("known-event:schema", `stapel/known-event skips ${unsupported}`);
    if (catalog.redundantEventNames.length > 0)
      noteOnce(
        "known-event:eventNames",
        `stapel/known-event: settings.stapel.eventNames lists ${catalog.redundantEventNames.length} name(s) the events catalog already has (${catalog.redundantEventNames.slice(0, 3).join(", ")}${catalog.redundantEventNames.length > 3 ? ", …" : ""}); with a catalog the setting only adds names and its names carry no kind: remove them (or the setting)`
      );

    const emitters = new Set(
      context.options[0]?.emitters ?? settings.eventEmitters ?? DEFAULT_EMITTERS
    );
    const definers = new Set(
      context.options[0]?.definers ?? settings.eventDefiners ?? DEFAULT_DEFINERS
    );
    for (const d of DEFAULT_DEFINERS) definers.add(d);
    const seam = seamResolver(context);
    const filename = context.filename ?? context.getFilename?.();
    const parser = context.languageOptions?.parser;

    // identifier → { name, kind }, from same-file declarations.
    const localDecls = new Map();
    // local name → { source, name } (name "*" for a namespace import).
    const imports = new Map();
    // Deferred checks — declarations may follow first use in source order.
    const pending = [];

    function importedDecl(local, member) {
      const imp = imports.get(local);
      if (!imp || !filename) return null;
      const path = resolveModule(filename, imp.source);
      if (!path) return null;
      const name = imp.name === "*" ? member : imp.name;
      if (name == null) return null;
      return exportedDeclaration(path, name, parser, definers);
    }

    function resolveDecl(p) {
      if (p.literal) return { name: p.literal, kind: undefined };
      if (p.ident) return localDecls.get(p.ident) ?? importedDecl(p.ident, null);
      if (p.namespace) return importedDecl(p.namespace, p.member);
      if (p.inline) return p.inline;
      return null;
    }

    function queue(arg, site, needsEvent, atSeam) {
      const a = unwrap(arg);
      if (!a) return;
      const p = { node: a, site, needsEvent, atSeam };
      if (isStringLiteral(a)) pending.push({ ...p, literal: a.value });
      else if (a.type === "Identifier") pending.push({ ...p, ident: a.name });
      else if (
        a.type === "MemberExpression" &&
        !a.computed &&
        a.object.type === "Identifier" &&
        a.property.type === "Identifier"
      )
        pending.push({ ...p, namespace: a.object.name, member: a.property.name });
      else if (a.type === "ObjectExpression") pending.push({ ...p, inline: declarationOf(a, definers) });
      else pending.push(p); // not statically resolvable → counted, skipped
    }

    return {
      ImportDeclaration(node) {
        for (const spec of node.specifiers) {
          const name =
            spec.type === "ImportDefaultSpecifier"
              ? "default"
              : spec.type === "ImportNamespaceSpecifier"
                ? "*"
                : exportedName(spec.imported);
          imports.set(spec.local.name, { source: node.source.value, name });
        }
      },

      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !node.init) return;
        const decl = declarationOf(node.init, definers);
        if (decl) localDecls.set(node.id.name, decl);
      },

      CallExpression(node) {
        const s = seam.call(node);
        if (s) {
          const site = s.method === "" ? "ix(…)" : `ix.${s.method}(…)`;
          queue(node.arguments[0], site, !MARK_METHODS.has(s.method), true);
          return;
        }
        const name = calleeName(node.callee);
        if (!name || !emitters.has(name)) return;
        queue(node.arguments[0], `${name}(…)`, true, false);
      },

      "Program:exit"() {
        let unresolved = 0;
        for (const p of pending) {
          const decl = resolveDecl(p);
          if (decl == null) {
            unresolved += 1; // never guessed; counted for the run's notice
            continue;
          }
          const what = p.needsEvent ? "Event" : "Mark";
          if (p.atSeam && decl.handBuilt) {
            const definer = p.needsEvent ? "defineEvent" : "defineMark";
            context.report({ node: p.node, messageId: "handBuilt", data: { what, name: decl.name, site: p.site, definer } });
            continue;
          }
          if (!catalog.isKnown(decl.name)) {
            context.report({ node: p.node, messageId: "unknownEvent", data: { what, name: decl.name } });
            continue;
          }
          const kind = catalog.kindOf(decl.name) ?? decl.kind;
          if (p.needsEvent && kind === "mark") {
            context.report({ node: p.node, messageId: "markAsEvent", data: { name: decl.name, site: p.site } });
          }
        }
        if (unresolved > 0)
          noteOnce(
            "known-event:unresolved",
            (n) =>
              `stapel/known-event: ${n} event/mark call site(s) could not be resolved to a declaration (a path alias or package import, a parameter, or a value picked at run time); they are not checked`,
            unresolved
          );
      },
    };
  },
};
