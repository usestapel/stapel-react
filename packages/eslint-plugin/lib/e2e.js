// The end-to-end scope shared by e2e-locator-by-id and no-fixed-wait: the
// rules carry it themselves (option `include`), so a consumer who wires them
// without the preset still gets the right files.
import { matchesAny } from "./glob.js";
import { noteE2eFile } from "./subjects.js";
import { projectPath } from "./jsx.js";

export const DEFAULT_E2E_FILES = [
  "**/e2e/**",
  // Playwright's default testDir.
  "**/tests/**/*.spec.*",
  "**/*.e2e.*",
  "**/playwright/**",
  "**/tests-e2e/**",
];

/** True when the rule should run on this file. */
export function inE2eScope(context) {
  const include = context.options[0]?.include ?? DEFAULT_E2E_FILES;
  const inScope = matchesAny(projectPath(context), include);
  if (inScope) noteE2eFile(context);
  return inScope;
}

export const INCLUDE_SCHEMA = {
  type: "object",
  properties: { include: { type: "array", items: { type: "string" } } },
  additionalProperties: false,
};
