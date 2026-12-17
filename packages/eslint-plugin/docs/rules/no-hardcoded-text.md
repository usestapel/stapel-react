# `stapel/no-hardcoded-text`

> User-facing text is an i18n key, never a literal (owner rule 2).

- **Type:** problem
- **Presets:** `recommended` / `strict` / `tailwind` (`error`, classic scope,
  JSX files); `canon` (`error`, `{ nonAscii: true, textPositions: "extended" }`,
  every source file). Off in test files; in `canon` also off in the resource
  DATA files (`.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs`, `.json` under
  `**/i18n/**`, `**/locales/**`, `**/scenarios/**` — only this rule and
  `no-mock-import` are off there; a `.tsx` / `.jsx` component in those folders
  is product code and is checked), the mock globs (`**/fixtures/**`,
  `**/mocks/**`, `**/__mocks__/**`, `**/seed/**`, modules named `fixtures.*` / `mocks.*`, `*.fixture.*`, `*.mock.*`)
  and e2e files. `canon` also arms `stapel/no-mock-import`, so product code
  cannot render copy imported from a fixture.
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
  ? "…" : "…"}`, `{busy && "…"}`, `{name ?? "…"}`, `{"Hello, " + name}`,
  `` {`${n} items`} ``), template literals, the props `label`, `description`,
  `helperText`, `hint`, `tooltip`, `caption`, `message`, `emptyText`,
  `okText`, `cancelText`, `subtitle`, `subTitle`, `extra`, `addonBefore`,
  `addonAfter`; the copy keys (`label`, `title`, `subTitle`, `description`,
  `message`, `content`, `placeholder`, `tooltip`, `helperText`, `emptyText`,
  `okText`, `cancelText`, `text`) of an object literal inside a JSX attribute
  value (antd `options`, `items`, `menu`, `rules`, `columns`); arguments of
  `toast.*`, `message.*`, `notification.*` (and their `content` / `message` /
  `description` / `title` keys); `document.title = …`.

  A literal reaches a text position only through slots whose value is
  rendered: a direct JSX child, both branches of `?:`, the right side of `&&` /
  `||` / `??`, a `+` operand, a template expression, an array element, the
  value of a copy key, a type assertion. A value the code READS is never copy,
  even inside a JSX child or a text attribute: the operands of `===` / `!==` /
  `==` / `!=` (and the other comparisons), the `?:` test and the left side of
  `&&` / `||` / `??`, the `typeof` comparison's string, `case` tests, the
  object of a member access (`(["all", "paid"]).map(…)`), object keys, the
  value of a non-copy key (`value`, `key`, `status`), and arguments of calls
  that are not text sinks (`format(d, "Do MMMM")`).

  In an extended text position what is shown is copy whatever its shape: the
  technical-literal exemption (`^[a-z0-9_.:\-/#]+$`) does not apply
  (`<p>loading...</p>`, `title="close"`, `` `${n} items` ``), and a short
  capitalised word counts (`Yes`, `No`, `OK`, `Add`). A template that builds a
  key (`` `fontSize.${name}` ``) and a single camelCase or dotted token stay
  keys.

  Under `textPositions: "extended"` the DEFAULT TEXT of an i18n call is a text
  position too (message `i18nDefault`): a string argument after the key
  (`t("save", "Save changes")`) and the value of `defaultValue` (and the
  i18next plural forms `defaultValue_one`, `defaultValue_other`, …,
  `defaultValue_ordinal_*`) / `defaultMessage` in the options object (`t("save", { defaultValue: "Save
  changes" })`, `formatMessage({ id: "save", defaultMessage: "Save changes"
  })`). The resources hold the copy in every language, English too; a default
  in code is a second copy that drifts. Only ASCII defaults are reported here:
  a non-English default is rule 3's (`no-cyrillic-source` option `literals`),
  never reported twice. Other options (`count`, `context`, `ns`, interpolation
  values) are not default texts.

Letters are `\p{L}`: a JSX text node written in Cyrillic, Greek or Han is
prose exactly like Latin.

## Never reported

Import / export sources; object keys; the key and the non-default arguments
of the i18n functions (`settings.stapel.i18nFunctions`, default `t`,
`i18n.t`, `translate`, `formatMessage`; their non-English keys are rule 3's:
`no-cyrillic-source` option `literals`), and their default texts outside
`textPositions: "extended"`; class strings and `cn` / `clsx` / `cx` / `classnames` /
`twMerge` arguments; `css` / `styled` / `gql` / `sql` templates; the technical
attributes (`className`, `data-*`, `id`, `key`, `type`, `role`, `name`,
`href`, `to`, `src`, `rel`, `target`, `htmlFor`, `pattern`, `style`, …);
`defineEvent` / `defineMark` arguments; literals matching
`^[a-z0-9_.:\-/#]+$` outside an extended text position; under (b) only, ASCII arguments of `console.*` and
`new *Error(…)` (non-ASCII there is reported by (a)); directives.

## Data tables: option `allowIn`

Some literals with letters are data the code reads, never copy it shows, and
moving them to the i18n resources would be wrong. Exempt them by naming the
declaration, not by switching the rule off for the file:

```js
"stapel/no-hardcoded-text": ["error", {
  nonAscii: true,
  textPositions: "extended",
  allowIn: [
    { files: "src/search/fold.ts", declarations: ["FOLD"] },
    { files: ["src/api/serverErrors.ts"], declarations: ["SERVER_MESSAGES"] },
  ],
}],
```

`files` is a glob (or a list), relative to the ESLint working directory; a
glob without `/` matches the base name. `declarations` names top-level
DATA declarations of those files: a `const` / `let` / `var` (exported or not)
whose initialiser is an object or array literal, possibly through `as const`
/ `satisfies` / a type assertion, or `new Set(…)` / `new Map(…)` /
`Object.freeze(…)` of one. A function, class or component is never exempt:
naming one would exempt all the copy it renders. Inside a named table, a
function or JSX is code, not data: `const T = { render: () => <p>…</p> }`
keeps `…` checked. Only the data literals of the named tables are exempt; every other literal in the file is checked as
before. The two shapes this is for:

1. **A character-folding map** — search normalisation that folds letters
   (`const FOLD = { "ё": "е", "й": "и" }`). The letters are the algorithm.
   If its keys are non-English, `no-cyrillic-source` takes the same option
   (it exempts the literals only; comments and identifiers there stay
   checked).
2. **Server strings the code compares against** — a backend that answers
   with a fixed text the client matches: keep the texts in a table
   (`const SERVER_MESSAGES = new Set(["Превышена квота"])`, then
   `SERVER_MESSAGES.has(m)`). The string is the protocol, not copy; what the
   user sees still comes from the resources.

Anything that is shown belongs in the resources, whatever file it is in.

## Cannot see

- ASCII copy held in a constant or computed away from the JSX: a `const`
  (`const TITLE = "Sign in"`, then `<h1>{TITLE}</h1>`), a module-level object
  (`const LABELS = { save: "Save changes" }`), a lookup map (`{ paid: "Paid"
  }[status]`), a function's return value, an antd `items` array built outside
  the JSX attribute, `options={list.map((x) => ({ label: "…" }))}`, copy
  passed through a helper that is not a text sink (`fmt("Total amount")`).
- ASCII copy that is the OBJECT of a member access, even inside a JSX child:
  the walk treats it as read, and the value it renders comes back through a
  call. Words joined by a call (`{["Sign", "in"].join(" ")}`); an array of
  literals rendered by `.map` (`{["Inbox", "Sent"].map((l) => <li
  key={l}>{l}</li>)}`); objects of copy mapped to their copy key
  (`{[{ label: "Open file" }].map((x) => x.label)}`).

  Non-English copy in any of these is reported by (a).
- An English default text of an i18n call outside `textPositions:
  "extended"` (`t("save", { defaultValue: "Save changes" })` under the classic
  scope). Under `canon` it is reported (see (b)).
- Formatter patterns (`format(d, "dd MMMM yyyy")`) and locale tags passed to
  formatters: they belong in the i18n directory, but nothing marks them.
- Exception and log messages (`new Error("…")`, `console.*`) in ASCII.
- Copy assembled at run time.
- A non-English text that is written entirely in ASCII (transliteration).
- Character tables a program needs (a Cyrillic `yo` → `ye` folding table) are reported by (a):
  move them into a resource file or disable with a described reason.
