// stapel/no-mock-import — product code does not import mock data. The canon
// lets copy, colours and literal ids live in fixture and mock files (they ARE
// the data a test or a demo needs); that carve-out only holds while nothing
// the product ships reads from them. Without this rule a screen could render
// `PRODUCT_COPY.title` from `fixtures/copy.fixture.ts` and every string rule
// would stay green.
//
// Reported: an import / export-from / dynamic `import()` / `require()` whose
// source has a DIRECTORY segment `fixtures`, `mocks`, `__mocks__` or `seed`,
// a module named `fixtures` / `mocks` / `__mocks__` (`./fixtures`,
// `./fixtures.js`, the package `@acme/mocks`), or a file name with
// `.fixture.` / `.mock.` in it. A module merely named `seed` (`./random/seed`,
// a PRNG seed) is not mock data. The `canon` preset turns the rule off in
// test, resource and mock files themselves.
//
// Not reported: a dynamic `import()` lexically inside a development-only
// guard — the consequent of `if (import.meta.env.DEV)`,
// `process.env.NODE_ENV !== "production"`, `import.meta.env.MODE ===
// "development"` (MODE: only "development" proves a non-production build;
// also negated, in `&&` / `||` / `?:` forms, a conjunction
// holding one, the `else` of a production test) — the standard mock-worker bootstrap the
// bundler drops from the production build; and sources matching the `allow`
// option (globs against the source as written, a leading `./` removed).
import { matchesAny } from "../lib/glob.js";

const DIRECTORIES = new Set(["fixtures", "mocks", "__mocks__", "seed"]);
const MODULES = new Set(["fixtures", "mocks", "__mocks__"]);
const FILE_RE = /\.(?:fixture|mock)(?:\.|$)/;

/** The offending part of an import source, or null. */
export function mockPart(source) {
  if (typeof source !== "string") return null;
  const parts = source.split("/");
  const last = parts.pop();
  for (const p of parts) if (DIRECTORIES.has(p)) return p;
  if (MODULES.has(last.replace(/\.[cm]?[jt]sx?$/, ""))) return last;
  return FILE_RE.test(last) ? last : null;
}

const isMember = (n, object, property) =>
  n?.type === "MemberExpression" && !n.computed && n.property.type === "Identifier" && n.property.name === property && object(n.object);
const isImportMeta = (n) => n?.type === "MetaProperty" && n.meta.name === "import" && n.property.name === "meta";
const isImportMetaEnv = (n) => isMember(n, isImportMeta, "env");
const isProcessEnv = (n, isGlobal) => isMember(n, (o) => o.type === "Identifier" && o.name === "process" && isGlobal(o), "env");
const stringOf = (n) => (n?.type === "Literal" && typeof n.value === "string" ? n.value : null);

/**
 * What a test proves about the build: `whenTrue` — the test being true means
 * a non-production build; `whenFalse` — the test being false means one.
 * `isGlobal(identifier)`: the identifier is the global, not a local binding.
 */
export function guardMode(test, isGlobal = () => true) {
  const none = { whenTrue: false, whenFalse: false };
  if (!test) return none;
  if (test.type === "UnaryExpression" && test.operator === "!") {
    const inner = guardMode(test.argument, isGlobal);
    return { whenTrue: inner.whenFalse, whenFalse: inner.whenTrue };
  }
  if (test.type === "LogicalExpression" && (test.operator === "&&" || test.operator === "||")) {
    const l = guardMode(test.left, isGlobal);
    const r = guardMode(test.right, isGlobal);
    return test.operator === "&&"
      ? { whenTrue: l.whenTrue || r.whenTrue, whenFalse: l.whenFalse && r.whenFalse }
      : { whenTrue: l.whenTrue && r.whenTrue, whenFalse: l.whenFalse || r.whenFalse };
  }
  if (isMember(test, isImportMetaEnv, "DEV")) return { whenTrue: true, whenFalse: false };
  if (isMember(test, isImportMetaEnv, "PROD")) return { whenTrue: false, whenFalse: true };
  if (test.type === "BinaryExpression" && ["===", "!==", "==", "!="].includes(test.operator)) {
    for (const [env, lit] of [
      [test.left, test.right],
      [test.right, test.left],
    ]) {
      const value = stringOf(lit);
      const equal = test.operator === "===" || test.operator === "==";
      if (isMember(env, (o) => isProcessEnv(o, isGlobal), "NODE_ENV")) {
        if (value !== "production" && value !== "development") continue;
        // `=== "development"` / `!== "production"` hold only off production;
        // `=== "production"` / `!== "development"` fail only off production.
        return value === "development" === equal ? { whenTrue: true, whenFalse: false } : { whenTrue: false, whenFalse: true };
      }
      if (isMember(env, isImportMetaEnv, "MODE")) {
        // Vite's MODE is a name, not NODE_ENV: `vite build --mode staging` is
        // a production build with MODE "staging", so only "development"
        // proves anything (`=== "development"`, the else of `!==`).
        if (value !== "development") continue;
        return equal ? { whenTrue: true, whenFalse: false } : { whenTrue: false, whenFalse: true };
      }
    }
  }
  return none;
}

/** True when `node` sits in a branch that only runs off production. */
function underDevGuard(node, isGlobal) {
  let child = node;
  for (let p = node.parent; p; child = p, p = p.parent) {
    if (p.type === "IfStatement" || p.type === "ConditionalExpression") {
      const g = guardMode(p.test, isGlobal);
      if ((p.consequent === child && g.whenTrue) || (p.alternate === child && g.whenFalse)) return true;
    } else if (p.type === "LogicalExpression" && p.right === child) {
      const g = guardMode(p.left, isGlobal);
      if ((p.operator === "&&" && g.whenTrue) || (p.operator === "||" && g.whenFalse)) return true;
    }
  }
  return false;
}

export default {
  meta: {
    type: "problem",
    subject: "source",
    docs: {
      description:
        "Product code does not import from fixtures, mocks, __mocks__, seed or *.fixture.* / *.mock.* files (copy and ids may live there only because nothing shipped reads them).",
    },
    schema: [
      {
        type: "object",
        properties: {
          // Globs matched against the import source as written (a leading
          // `./` removed): `["mocks/browser", "**/mocks/handlers"]`.
          allow: { type: "array", items: { type: "string", minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      mockImport:
        '"{{source}}" imports mock data ({{part}}) into product code. Copy belongs in the i18n resources, ids in the seam\'s declarations; a fixture is for tests and demos only. A dev-only mock bootstrap goes in `if (import.meta.env.DEV) await import(…)`. stapel/no-mock-import',
    },
  },
  create(context) {
    const allow = context.options[0]?.allow ?? [];
    for (const glob of allow) {
      // A glob of only `*` and `/` (`"**"`, `"*"`, `"**/*"`) allows every
      // mock import: switch the rule off instead, visibly.
      if (/^[*/\s]*$/.test(glob))
        throw new Error(
          `stapel/no-mock-import: allow entry ${JSON.stringify(glob)} matches every source; name the mock modules the product ships, or turn the rule off for those files.`
        );
    }
    const source = context.sourceCode;
    /** `process` here is the global: no binding declared for it in any enclosing scope. */
    const isGlobal = (id) => {
      for (let scope = source.getScope(id); scope; scope = scope.upper) {
        const v = scope.set.get(id.name);
        if (v) return v.defs.length === 0;
      }
      return true;
    };
    function check(node, dynamic) {
      if (!node || node.type !== "Literal" || typeof node.value !== "string") return;
      const part = mockPart(node.value);
      if (!part) return;
      if (allow.length > 0 && matchesAny(node.value.replace(/^(?:\.\/)+/, ""), allow)) return;
      if (dynamic && underDevGuard(node.parent, isGlobal)) return;
      context.report({ node, messageId: "mockImport", data: { source: node.value, part } });
    }
    return {
      ImportDeclaration: (node) => check(node.source, false),
      ExportNamedDeclaration: (node) => check(node.source, false),
      ExportAllDeclaration: (node) => check(node.source, false),
      ImportExpression: (node) => check(node.source, true),
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "require") check(node.arguments[0], false);
      },
    };
  },
};
