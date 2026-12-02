// @stapel/eslint-plugin/stylelint — the CSS half of the colour guardrails.
// A self-contained stylelint plugin (no third-party strict-value dependency):
//
//   • no hex / rgb() / hsl() / oklch() / oklab() / lab() / lch() / hwb() /
//     color() literal in ANY declaration value — including custom properties
//     and declarations inside `@theme` / `@utility` / `@layer` blocks;
//   • a colour property's `var()`s must be variables the generated token
//     stylesheets declare (the manifest's `cssVars`: `--stapel-<role>`,
//     Tailwind's own `--color-<role>`, …) or custom properties declared in the
//     same file (whose own values are checked by the first bullet); named
//     colours are not tokens;
//   • `@apply` class lists go through the same checker as the ESLint rule
//     `stapel/tailwind-token-classes` (stock palette, arbitrary colours,
//     unknown roles, off-theme radius / font-size / shadow);
//   • a file whose FIRST comment carries the generated-file marker
//     (`@stapel/tokens:generated`) is exempt — generated token stylesheets
//     are where hex is born. Identified by the marker, never by path.
//
// The catalog is the host's `tokens.manifest.json` (secondary option
// `manifest`, relative to the cwd; default
// `src/stapel-tokens/tokens.manifest.json`). An unusable manifest is reported
// on every file: zero tokens checked is a failure, not a pass.
//
// What it cannot see: CSS-in-JS (the ESLint rules), a hand-written file that
// copies the generated marker (the token generator's `--check` drift gate
// covers its own outputs, not impostors), and `theme()` / `--theme()` calls.
import { isAbsolute, resolve } from "node:path";
import stylelint from "stylelint";
import { HEX_RE, COLOR_FUNC_RE, isColorProperty, isNamedColorValue } from "../lib/colors.js";
import {
  DEFAULT_MANIFEST_PATH,
  GENERATED_MARKER,
  checkClassList,
  loadTailwindCatalog,
} from "../lib/tailwind.js";

const { createPlugin, utils } = stylelint;

const RULE_NAME = "stapel/color-tokens-only";
const CATALOG = "@stapel/tokens/llms.txt §colors";

const messages = utils.ruleMessages(RULE_NAME, {
  rawColor: (value) =>
    `Raw colour "${value}" in CSS. Use a token: var(--stapel-<role>) (or a Tailwind role utility via @apply). Raw colours are born only in the theme's ramps. Catalog: ${CATALOG}`,
  notAToken: (prop, value) =>
    `Colour property "${prop}" must be a token, got "${value}". Use var(--stapel-<role>) or Tailwind's var(--color-<role>) for a role in the token manifest. Catalog: ${CATALOG}`,
  applyClass: (cls, detail) => `@apply "${cls}": ${detail}. Catalog: ${CATALOG}`,
  manifestMissing: (path, reason) =>
    `Token manifest "${path}" is unusable (${reason}), so this file was checked against 0 tokens — a failure, not a pass. Generate it with \`stapel-tokens --targets core,tailwind@4 --out <dir>\` and set the rule's option { manifest: "<dir>/tokens.manifest.json" }.`,
});

const APPLY_DETAIL = {
  stockColor: "stock Tailwind palette colour; the token theme resets it",
  notAToken: "not a token in the manifest",
  arbitraryColor: "arbitrary raw colour",
  unknownVar: "reads a variable the token stylesheets do not declare",
  arbitraryScale: "arbitrary radius / font-size / shadow; use a theme step",
  unknownScale: "not a step of the theme's scale",
};

// CSS-wide keywords + `transparent`/`currentColor` are allowed on colour props.
const ALLOWED_KEYWORDS = new Set([
  "inherit",
  "initial",
  "unset",
  "revert",
  "revert-layer",
  "transparent",
  "currentcolor",
  "none",
]);

const HEX_G = new RegExp(HEX_RE.source, "gi");
const FUNC_G = new RegExp(COLOR_FUNC_RE.source, "gi");

function hasRawColor(value) {
  HEX_G.lastIndex = 0;
  FUNC_G.lastIndex = 0;
  return HEX_G.test(value) || FUNC_G.test(value);
}

function isGenerated(root) {
  const first = root.nodes?.[0];
  return first?.type === "comment" && first.text.includes(GENERATED_MARKER);
}

const ruleFunction = (primary, secondary) => (root, result) => {
  const validOptions = utils.validateOptions(
    result,
    RULE_NAME,
    { actual: primary, possible: [true, false] },
    {
      actual: secondary,
      possible: { manifest: [(v) => typeof v === "string"], scales: [(v) => typeof v === "boolean" || (typeof v === "object" && v !== null)] },
      optional: true,
    },
  );
  if (!validOptions || !primary) return;
  if (isGenerated(root)) return;

  const manifestPath = secondary?.manifest ?? DEFAULT_MANIFEST_PATH;
  const absPath = isAbsolute(manifestPath) ? manifestPath : resolve(process.cwd(), manifestPath);
  const catalog = loadTailwindCatalog(absPath);
  if (!catalog.ok) {
    utils.report({
      result,
      ruleName: RULE_NAME,
      node: root,
      message: messages.manifestMissing(absPath, catalog.reason),
    });
    return;
  }

  // Custom properties this file declares: their values are graded where they
  // are declared, so reading them on a colour property is fine.
  const localVars = new Set();
  root.walkDecls((decl) => {
    if (decl.prop.startsWith("--")) localVars.add(decl.prop);
  });

  root.walkDecls((decl) => {
    const value = decl.value;
    const prop = decl.prop;

    // 1) No raw colour literal anywhere in a value.
    if (hasRawColor(value)) {
      utils.report({ result, ruleName: RULE_NAME, node: decl, message: messages.rawColor(value) });
      return;
    }

    // 2) Colour properties resolve to token variables.
    if (isColorProperty(prop)) {
      const v = value.trim().toLowerCase();
      if (ALLOWED_KEYWORDS.has(v)) return;
      const vars = [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
      const unknownVar = vars.some((name) => !catalog.cssVars.has(name) && !localVars.has(name));
      // A named colour as the value or as one word of a shorthand
      // (`border: 1px solid red`). Other words (`solid`, `url(…)`) carry none.
      const namedColor = value
        .replace(/var\([^)]*\)/g, " ")
        .split(/[\s,()]+/)
        .some((word) => isNamedColorValue(word));
      if (!unknownVar && !namedColor) return;
      utils.report({ result, ruleName: RULE_NAME, node: decl, message: messages.notAToken(prop, value) });
    }
  });

  // 3) @apply goes through the Tailwind class checker.
  root.walkAtRules("apply", (atRule) => {
    const findings = checkClassList(atRule.params, catalog, { scales: secondary?.scales ?? true });
    for (const f of findings) {
      utils.report({
        result,
        ruleName: RULE_NAME,
        node: atRule,
        message: messages.applyClass(f.cls, APPLY_DETAIL[f.kind] ?? f.kind),
      });
    }
  });
};

ruleFunction.ruleName = RULE_NAME;
ruleFunction.messages = messages;

export default createPlugin(RULE_NAME, ruleFunction);
export { RULE_NAME, messages };
