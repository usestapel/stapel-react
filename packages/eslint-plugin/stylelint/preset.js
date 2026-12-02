// Stylelint preset — the CSS half of the colour guardrails. One line in a
// host's stylelint.config.js:
//
//   export default { extends: ["@stapel/eslint-plugin/stylelint/preset"] };
//
// It reads the host token manifest at the scaffold's default path,
// `src/stapel-tokens/tokens.manifest.json` (written by
// `stapel-tokens --targets core,tailwind@4 --out ./src/stapel-tokens`).
// Elsewhere, override the one option:
//
//   rules: { "stapel/color-tokens-only": [true, { manifest: "<path>" }] }
//
// Generated token stylesheets are exempt by their generated-file marker, so
// there is nothing to add to `ignoreFiles` for them.
export default {
  plugins: ["@stapel/eslint-plugin/stylelint"],
  rules: {
    "stapel/color-tokens-only": true,
  },
};
