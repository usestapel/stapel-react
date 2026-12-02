# Design note: `@theme inline` for the `tailwind@4` emitter

Status: proposed, not applied (2026-12-02). Owner: `@stapel/tokens`.

## The question

`stapel-tokens --targets tailwind@4` writes `@theme { --color-brand: var(--stapel-brand); … }`.
Should it write `@theme inline { … }` instead?

## What was measured

The tokens package's own Tailwind fixture (`packages/tokens/test/fixtures/tailwind-theme`)
was compiled with Tailwind 4.3.2 twice, once with each form of the generated `tailwind.css`.

| | `@theme` (today) | `@theme inline` |
|---|---|---|
| `.bg-brand` | `background-color: var(--color-brand)` | `background-color: var(--stapel-brand)` |
| `var(--color-*)` references in the output | 13 | 0 |
| `:root` theme variables | `--default-font-family: var(--font-sans)` and the `--color-*` / `--radius-*` aliases | `--default-font-family: var(--stapel-font-family-sans)`; aliases not emitted |
| bytes | 21490 | 20548 |

So the compiled CSS of every existing consumer changes. The brief's condition ("only if the
output for existing consumers does not change") is not met, and the emitter is unchanged.

## Why it is still worth doing

`tokens.css` declares the dark side on `[data-theme="dark"]`, on any element, and a brand on
`:root[data-brand]`. The `dark:` variant also matches nested scopes
(`[data-theme="dark"] *`). With plain `@theme`, Tailwind declares `--color-brand:
var(--stapel-brand)` once on `:root`. A custom property that holds a `var()` is resolved where it
is declared, and descendants inherit the resolved value. A subtree that re-declares
`--stapel-*` therefore does not move `bg-brand`: a nested `data-theme="dark"` panel, or a skin
surface that scopes tokens on an element, keeps the root's colours. With `inline`, each utility
reads `--stapel-*` at the element, so nested scopes work. Whole-page theming on `<html>` renders
the same with either form.

## What breaks if it is switched

- Host CSS that reads Tailwind's aliases (`var(--color-brand)`, `var(--radius-md)`) directly
  (`@apply` is unaffected) loses them, because `inline` does not emit the aliases.
- `--default-font-family` and similar defaults resolve to the `--stapel-*` value instead of
  Tailwind's `--font-*` alias. A host overriding `--font-sans` stops affecting the default.

## Proposal

1. Add an opt-in `--tailwind-theme inline` flag in a minor of `@stapel/tokens`; the default
   stays `@theme`. Record the measured difference in the generated file's header.
2. Add a gate to `test/tailwind-theme.test.ts` that compiles a nested `[data-theme="dark"]`
   fixture and asserts the utility reads `--stapel-*` under `inline`.
3. Have `stapel/tailwind-token-classes` (or a stylelint rule) report `var(--color-*)` in host
   CSS, so a project can see what it would lose before switching.
4. Flip the default in the following minor, with the changeset naming the two breaks above.

The owner decides whether to make the default flip.
