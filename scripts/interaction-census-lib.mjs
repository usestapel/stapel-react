// Shared by the census CLI and the ratchet gate: run
// `stapel/interaction-needs-event` over every package and count findings.
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import plugin from "../packages/eslint-plugin/index.js";

export function listPackages(cwd = process.cwd()) {
  return readdirSync(join(cwd, "packages"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

/** -> { census: pkg -> kind -> n, sites: [...] } (every package present, zeros included). */
export async function runCensus(scope = "added", cwd = process.cwd()) {
  const eslint = new ESLint({
    cwd,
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
  const census = {};
  const sites = [];
  for (const pkg of listPackages(cwd)) {
    census[pkg] = {};
    const results = await eslint.lintFiles([join("packages", pkg, "**/*.{ts,tsx,js,jsx,mjs}")]);
    for (const r of results) {
      for (const m of r.messages) {
        if (m.ruleId !== "stapel/interaction-needs-event") continue;
        const kind =
          /\(([a-z-]+)\)/.exec(m.message)?.[1] ??
          (m.messageId === "noneNeedsReason" ? "none-without-reason" : "hook");
        census[pkg][kind] = (census[pkg][kind] ?? 0) + 1;
        sites.push({ pkg, kind, file: r.filePath.replace(cwd + "/", ""), line: m.line, message: m.message.slice(0, 60) });
      }
    }
  }
  return { census, sites };
}

export const total = (row) => Object.values(row).reduce((a, b) => a + b, 0);
