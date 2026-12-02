// A Tailwind project with no antd, linted by the plugin's `tailwind` preset at
// its default manifest path (src/stapel-tokens/tokens.manifest.json).
import tsParser from "@typescript-eslint/parser";
import stapel from "../../../index.js";

export default [
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  ...stapel.configs.tailwind,
];
