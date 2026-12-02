---
"@stapel/eslint-plugin": minor
---

`tailwind-token-classes` follows object-literal class maps: member chains (`theme.tone[kind].bg`) resolve through `as const`, `satisfies`, `!` and parentheses, and a map declared under a class-map name (`toneClasses`, `TONE_CLASSES`, `*ClassNames`, `*ClassName`) is graded where it is declared. A project with off-token values in such maps gets new reports. The limits that remain are listed in the rule doc.
