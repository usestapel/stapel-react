# `stapel/no-hardcoded-text`

> User-facing text is an i18n key, never a literal (owner rule 2).

- **Type:** problem
- **Presets:** `recommended` / `strict` / `tailwind` (`error`, classic scope,
  JSX files); `canon` (`error`, `{ nonAscii: true, textPositions: "extended" }`,
  every source file). Off in test files; in `canon` also off in the resource and
  mock globs (`**/i18n/**`, `**/locales/**`, `**/fixtures/**`, `**/mocks/**`,
  `**/__mocks__/**`, `**/seed/**`, `**/scenarios/**`, `*.fixture.*`,
  `*.mock.*`) and e2e files.
- **Fixable:** no.

## Two tests

**(a) `nonAscii: true`.** Any string or template literal, and any JSX text,
holding a letter outside ASCII (`\p{L}` minus `[A-Za-z]`), in any position. No
prose heuristic: for a product whose copy is not English, this alone finds all
of it — error tables, formatter patterns, config objects that no text position
reaches. Mock data moves into a fixtures / mocks file; copy into the i18n
resources.

**(b) always.** ASCII text that reads as prose (a run of letters of any
script with a space, or one word of four or more letters; a single camelCase
or dotted token is a key, not copy) in a text position:

- classic scope (default): JSX text, and string literals of `alt`, `title`,
  `placeholder`, `aria-label`, `aria-description`, `aria-placeholder`,
  `aria-valuetext`, `aria-roledescription`;
- `textPositions: "extended"`: also JSX expression children (`{"…"}`, `{cond
  ? "…" : "…"}`), template literals, the props `label`, `description`,
  `helperText`, `hint`, `tooltip`, `caption`, `message`, `emptyText`,
  `okText`, `cancelText`, `subtitle`, `extra`, `addonBefore`, `addonAfter`;
  arguments of `toast.*`, `message.*`, `notification.*` (and their `content` /
  `message` / `description` / `title` keys); `document.title = …`.

Letters are `\p{L}`: a JSX text node written in Cyrillic, Greek or Han is
prose exactly like Latin.

## Never reported

Import / export sources; object keys; arguments of the i18n functions
(`settings.stapel.i18nFunctions`, default `t`, `i18n.t`, `translate`,
`formatMessage`); class strings and `cn` / `clsx` / `cx` / `classnames` /
`twMerge` arguments; `css` / `styled` / `gql` / `sql` templates; the technical
attributes (`className`, `data-*`, `id`, `key`, `type`, `role`, `name`,
`href`, `to`, `src`, `rel`, `target`, `htmlFor`, `pattern`, `style`, …);
`defineEvent` / `defineMark` arguments; literals matching
`^[a-z0-9_.:\-/#]+$`; under (b) only, ASCII arguments of `console.*` and
`new *Error(…)` (non-ASCII there is reported by (a)); directives.

## Cannot see

- ASCII copy outside a text position (a `const`, a config object, an antd
  `items` array).
- Copy assembled at run time.
- A non-English text that is written entirely in ASCII (transliteration).
- Character tables a program needs (a Cyrillic `yo` → `ye` folding table) are reported by (a):
  move them into a resource file or disable with a described reason.
