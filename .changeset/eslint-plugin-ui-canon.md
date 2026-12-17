---
"@stapel/eslint-plugin": minor
---

The UI interaction canon. New `configs.canon` / `canonConfig({ ui: "tailwind", manifest })`: `strict` (or the `tailwind` preset) plus the four owner rules at `error` — no hardcoded colour, no hardcoded string, English-only code and comments, and every user-reactive element through the interaction seam of `@stapel/analytics`. `recommended`, `strict` and `tailwind` keep their configuration.

- `stapel/interaction-through-seam`: a counting handler must arrive through `ix`, `ix.handlers`, `ix.field`, `ix.flow`, `ix.untracked` (closed reasons `typing` / `stream` / `passthrough` / `overflow`) or `ix.scroll`. Also reports `data-analytics` opt-outs, `addEventListener(<user event>)` outside `listenerFiles`, scroll containers without `ix.scroll`, two handlers in one `ix` call, input reads in a props function, a text field through `ix(…)`, and a form submit counted again by its button. Autofixes `onX={tracked(e, p, h)}`.
- `stapel/no-literal-testid`: test ids come from the seam, with the wrapper pattern for components that drop a spread id.
- `stapel/e2e-locator-by-id` and `stapel/no-fixed-wait` for end-to-end files.
- `no-hardcoded-text`: letters of every script count (a non-Latin JSX text node was never reported); options `nonAscii` and `textPositions: "extended"`.
- `no-raw-colors` option `anywhere` (a literal that is a colour, in any position: canvas paint, chart options); `no-cyrillic-source` option `scripts: "non-latin"`; `event-literal-meta` option `seam` (`defineMark`, direct calls only, reserved `kind`, no props on a mark).
- bin `stapel-lint-ratchet`: runs ESLint with the project's config and holds `stapel/*` findings to a counted `lint-baseline.json` that can only shrink (new findings and stale entries both fail; `--update` rewrites it).
