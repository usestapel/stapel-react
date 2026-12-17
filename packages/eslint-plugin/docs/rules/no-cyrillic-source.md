# `stapel/no-cyrillic-source`

> Code and comments are English only (owner rule 3).

- **Type:** problem
- **Presets:** every preset (`error`), test files included; `canon` with
  `scripts: "non-latin"`.

Reports a letter of the chosen scripts in a comment (on the line it sits on)
or an identifier (variables, functions, classes, types, properties, enum
members, imports, catch parameters). String literals are never scanned: they
belong to `no-hardcoded-text` (option `nonAscii`), which knows where copy and
mock data may live.

Option `scripts`: `"cyrillic"` (default) or `"non-latin"` — any letter not of
the Latin script (Greek, Cyrillic, Han, Arabic, Hebrew, …). Latin with
diacritics (`café`, `Zürich`) passes.

## Cannot see

- Non-English words written in Latin letters (transliteration, other
  Latin-script languages).
- Text in files ESLint does not parse (`.css`, `.html`, `.yml`, …): that is
  `stapel-ui-canon assets`.
