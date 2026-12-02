// node --test scripts/headless-purity-lib.test.mjs
//
// The rule under test: a headless entry's built graph never reaches a
// component library — directly, relatively, or through another workspace
// package — and the classification that decides "headless" is derived and
// visible.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkPackages, classifyEntry, importsOf } from "./headless-purity-lib.mjs";

function write(root, rel, text) {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function pkg(name, extra = {}) {
  return {
    name,
    exports: {
      ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
      "./default": { types: "./dist/default/index.d.ts", default: "./dist/default/index.js" },
      "./manifest.json": "./manifest.json",
    },
    ...extra,
  };
}

function workspace(files, packages) {
  const root = mkdtempSync(join(process.env.SCRATCHPAD ?? tmpdir(), "purity-"));
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  const list = packages.map(([dir, manifest]) => ({ dir: join(root, dir), pkg: manifest }));
  return { root, list };
}

const CLEAN_TYPES = { "a/dist/index.d.ts": "export {};\n", "b/dist/index.d.ts": "export {};\n" };

test("classification: skin by name, by bridge package, by declaration; data by target", () => {
  const p = { name: "@t/x" };
  assert.equal(classifyEntry(p, ".", "./dist/index.js").kind, "headless");
  assert.equal(classifyEntry(p, "./default/admin", "./dist/default/admin.js").kind, "skin");
  assert.equal(classifyEntry(p, "./mui", "./dist/mui.js").kind, "skin");
  assert.equal(classifyEntry(p, "./manifest.json", "./manifest.json").kind, "data");
  assert.equal(classifyEntry({ name: "@t/tokens-antd" }, ".", "./dist/index.js").kind, "skin");
  const declared = { name: "@t/y", stapel: { skinEntries: ["./fancy"] } };
  assert.equal(classifyEntry(declared, "./fancy", "./dist/fancy.js").kind, "skin");
  assert.equal(classifyEntry(declared, "./plain", "./dist/plain.js").kind, "headless");
});

test("imports are read without comments", () => {
  const text = '/** never `import x from "antd"` here */\n// from "antd"\nimport a from "./a.js";\nexport * from "@t/b";\nconst m = import("react");\n';
  assert.deepEqual(importsOf(text).sort(), ["./a.js", "@t/b", "react"]);
});

test("a clean graph across two workspace packages passes and is counted", () => {
  const { root, list } = workspace(
    {
      ...CLEAN_TYPES,
      "a/dist/index.js": 'import "./model.js";\nexport * from "@t/b";\n',
      "a/dist/model.js": 'import "react";\n',
      "a/dist/default/index.js": 'import "antd";\n',
      "b/dist/index.js": "export const b = 1;\n",
    },
    [
      ["a", pkg("@t/a", { peerDependencies: { antd: "*" }, peerDependenciesMeta: { antd: { optional: true } } })],
      ["b", pkg("@t/b")],
    ]
  );
  const result = checkPackages(list);
  assert.equal(result.headless, 2);
  assert.deepEqual(result.violations, []);
  assert.deepEqual(result.peerViolations, []);
  rmSync(root, { recursive: true, force: true });
});

test("antd reached THROUGH another workspace package's root fails, with the chain", () => {
  const { root, list } = workspace(
    {
      ...CLEAN_TYPES,
      "a/dist/index.js": 'export * from "@t/b";\n',
      "b/dist/index.js": 'export { theme } from "antd";\n',
    },
    [
      ["a", pkg("@t/a")],
      ["b", pkg("@t/b")],
    ]
  );
  const { violations } = checkPackages(list);
  const fromA = violations.find((v) => v.package === "@t/a");
  assert.ok(fromA, "a's root must fail through b");
  assert.equal(fromA.specifier, "antd");
  assert.ok(fromA.chain.some((step) => step.includes("@t/b")));
  rmSync(root, { recursive: true, force: true });
});

test("importing another package's SKIN entry, tokens-antd or @mui fails", () => {
  const { root, list } = workspace(
    {
      ...CLEAN_TYPES,
      "a/dist/index.js": 'import "@t/b/default";\nimport "@stapel/tokens-antd/skin";\nimport "@mui/material";\n',
      "b/dist/index.js": "export {};\n",
    },
    [
      ["a", pkg("@t/a")],
      ["b", pkg("@t/b")],
    ]
  );
  const specs = checkPackages(list).violations.map((v) => v.specifier).sort();
  assert.deepEqual(specs, ["@mui/material", "@stapel/tokens-antd/skin", "@t/b/default"]);
  rmSync(root, { recursive: true, force: true });
});

test("a .d.ts that imports antd fails on the types layer", () => {
  const { root, list } = workspace(
    {
      "a/dist/index.js": "export {};\n",
      "a/dist/index.d.ts": 'export type { ThemeConfig } from "antd";\n',
    },
    [["a", pkg("@t/a")]]
  );
  const { violations } = checkPackages(list);
  assert.equal(violations.length, 1);
  assert.equal(violations[0].layer, "d.ts");
  rmSync(root, { recursive: true, force: true });
});

test("a required antd peer on a package with headless entries fails; a missing build fails", () => {
  const { root, list } = workspace({}, [
    ["a", pkg("@t/a", { peerDependencies: { antd: "*", "@stapel/tokens-antd": "*" } })],
  ]);
  const result = checkPackages(list);
  assert.deepEqual(
    result.peerViolations.map((p) => p.peer).sort(),
    ["@stapel/tokens-antd", "antd"]
  );
  assert.ok(result.violations.some((v) => v.why.startsWith("file missing")));
  rmSync(root, { recursive: true, force: true });
});
