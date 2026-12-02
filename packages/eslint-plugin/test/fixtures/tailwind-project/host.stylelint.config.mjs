// The one-line host config the preset promises. Named host.stylelint.config.mjs
// (passed with --config by test/tailwind-e2e.test.js) so the repo's own
// `lint:css` run does not discover it as this directory's config.
export default { extends: ["@stapel/eslint-plugin/stylelint/preset"] };
