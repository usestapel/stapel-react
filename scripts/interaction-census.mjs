// Census for `stapel/interaction-needs-event`: findings per package per
// interaction kind, over the same files the repo lint covers (tests and
// generated code excluded, as in the preset). Read-only; prints a table, or
// JSON with --json.
//
//   node scripts/interaction-census.mjs [--scope all|legacy|added] [--json]
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import plugin from "../packages/eslint-plugin/index.js";

const args = process.argv.slice(2);
const scope = args.includes("--scope") ? args[args.indexOf("--scope") + 1] : "all";
const json = args.includes("--json");

const eslint = new ESLint({
  cwd: process.cwd(),
  overrideConfigFile: true,
  overrideConfig: [
    {
      files: ["**/*.{ts,tsx,js,jsx,mjs}"],
      ignores: [
        "**/node_modules/**", "**/dist/**", "**/generated/**",
        "**/*.{test,spec}.*", "**/test/**", "**/tests/**", "**/__tests__/**",
        "**/__mocks__/**", "**/fixtures/**",
      ],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { ecmaFeatures: { jsx: true } },
      },
      plugins: { stapel: plugin },
      rules: { "stapel/interaction-needs-event": ["error", { scope }] },
    },
  ],
  errorOnUnmatchedPattern: false,
});

const packages = readdirSync("packages", { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

const census = {}; // pkg -> kind -> count
const sites = [];
for (const pkg of packages) {
  const results = await eslint.lintFiles([join("packages", pkg, "**/*.{ts,tsx,js,jsx,mjs}")]);
  for (const r of results) {
    for (const m of r.messages) {
      if (m.ruleId !== "stapel/interaction-needs-event") continue;
      const kind =
        /\(([a-z-]+)\)/.exec(m.message)?.[1] ??
        (m.messageId === "noneNeedsReason" ? "none-without-reason" : "hook");
      const row = (census[pkg] ??= {});
      row[kind] = (row[kind] ?? 0) + 1;
      sites.push({ pkg, kind, file: r.filePath.replace(process.cwd() + "/", ""), line: m.line, message: m.message.slice(0, 60) });
    }
  }
}

if (json) {
  console.log(JSON.stringify({ scope, census, sites }, null, 1));
} else {
  const kinds = [...new Set(Object.values(census).flatMap((r) => Object.keys(r)))].sort();
  console.log(["package", ...kinds, "total"].join("\t"));
  const totals = {};
  for (const pkg of Object.keys(census)) {
    const row = census[pkg];
    const total = Object.values(row).reduce((a, b) => a + b, 0);
    for (const k of kinds) totals[k] = (totals[k] ?? 0) + (row[k] ?? 0);
    console.log([pkg, ...kinds.map((k) => row[k] ?? 0), total].join("\t"));
  }
  const grand = Object.values(totals).reduce((a, b) => a + b, 0);
  console.log(["TOTAL", ...kinds.map((k) => totals[k] ?? 0), grand].join("\t"));
}
