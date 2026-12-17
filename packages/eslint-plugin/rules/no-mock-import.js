// stapel/no-mock-import — product code does not import mock data. The canon
// lets copy, colours and literal ids live in fixture and mock files (they ARE
// the data a test or a demo needs); that carve-out only holds while nothing
// the product ships reads from them. Without this rule a screen could render
// `PRODUCT_COPY.title` from `fixtures/copy.fixture.ts` and every string rule
// would stay green.
//
// Reported: an import / export-from / dynamic `import()` / `require()` whose
// source has a path segment `fixtures`, `mocks`, `__mocks__` or `seed` (a
// directory, or a module of that name: `./fixtures`, `./fixtures.js`), or a
// file name with `.fixture.` / `.mock.` in it. The `canon` preset turns the
// rule off in test, resource and mock files themselves.
const SEGMENTS = new Set(["fixtures", "mocks", "__mocks__", "seed"]);
const FILE_RE = /\.(?:fixture|mock)(?:\.|$)/;

/** The offending part of an import source, or null. */
export function mockPart(source) {
  if (typeof source !== "string") return null;
  const parts = source.split("/");
  for (const p of parts) if (SEGMENTS.has(p)) return p;
  const last = parts[parts.length - 1];
  if (SEGMENTS.has(last.replace(/\.[cm]?[jt]sx?$/, ""))) return last;
  return FILE_RE.test(last) ? last : null;
}

export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Product code does not import from fixtures, mocks, __mocks__, seed or *.fixture.* / *.mock.* files (copy and ids may live there only because nothing shipped reads them).",
    },
    schema: [],
    messages: {
      mockImport:
        '"{{source}}" imports mock data ({{part}}) into product code. Copy belongs in the i18n resources, ids in the seam\'s declarations; a fixture is for tests and demos only. stapel/no-mock-import',
    },
  },
  create(context) {
    function check(node) {
      if (!node || node.type !== "Literal" || typeof node.value !== "string") return;
      const part = mockPart(node.value);
      if (part) context.report({ node, messageId: "mockImport", data: { source: node.value, part } });
    }
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "require") check(node.arguments[0]);
      },
    };
  },
};
