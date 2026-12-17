# `stapel/no-cyrillic-source`

> Code and comments are English only (owner rule 3).

- **Type:** problem
- **Presets:** every preset (`error`), test files included; `canon` with
  `{ scripts: "english", literals: true }`, and `{ scripts: "english" }` (no
  literals) in resource, mock and test files.

Reports a letter of the chosen scripts in a comment (on the line it sits on)
or an identifier (variables, functions, classes, types, properties, enum
members, imports, catch parameters). Copy literals are not scanned: they
belong to `no-hardcoded-text` (option `nonAscii`), which knows where copy and
mock data may live.

Option `scripts`:

- `"cyrillic"` (default);
- `"non-latin"` — any letter not of the Latin script (Greek, Cyrillic, Han,
  Arabic, Hebrew, …); Latin with diacritics (`café`, `Zürich`) passes;
- `"english"` (`canon`; owner rule 3, "only English characters in code and
  comments") — any letter or combining mark outside `A–Z` / `a–z`: `café`,
  `naïve` and `Zürich` are reported too, as the whole word.

Option `literals` (`canon`, product files): the string literals that are code,
not copy, are checked with the same script — object keys
(`{ "Привет": 1 }`), the key argument of an i18n function
(`t("Сохранить")`; `settings.stapel.i18nFunctions`, default `t`, `i18n.t`,
`translate`, `formatMessage`), and every literal inside a `defineEvent` /
`defineMark` call (names, descriptions, prop descriptions). Message
`nonEnglishLiteral`.

## Cannot see

- A non-English object key or i18n key in a resource, mock or test file
  (`canon` turns `literals` off there: resource keys may be data).

- Non-English words written in Latin letters (transliteration, other
  Latin-script languages).
- Text in files ESLint does not parse (`.css`, `.html`, `.yml`, …): that is
  `stapel-ui-canon assets`.
