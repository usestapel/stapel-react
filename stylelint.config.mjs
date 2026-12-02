// Root stylelint config — the CSS half of the frontend guardrails
// (frontend-guardrails §2.2): colours in .css only as var(--stapel-*) tokens,
// no raw colour literals; `@apply` graded against the token manifest. The rule itself ships with
// @stapel/eslint-plugin (self-contained plugin, `stylelint/preset`), so hosts
// and the scaffold wire the exact same preset.
import preset from "@stapel/eslint-plugin/stylelint/preset";

export default {
  ...preset,
  rules: {
    ...preset.rules,
    // This repo's own catalog: the default theme's generated manifest.
    "stapel/color-tokens-only": [
      true,
      { manifest: "packages/tokens/src/generated/tokens.manifest.json" },
    ],
  },
  ignoreFiles: [
    "**/node_modules/**",
    "**/dist/**",
    "**/build/**",
    "**/coverage/**",
    // Generated token emissions (where hex is born) are exempted by the
    // rule itself, by their `@stapel/tokens:generated` first-comment marker.
    // Tests/fixtures legitimately exercise the anti-patterns (same policy as
    // the eslint preset's TEST_FILES scope-off).
    "**/test/**",
    "**/tests/**",
    "**/fixtures/**",
  ],
};
