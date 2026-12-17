# `stapel/event-literal-meta`

> Event declarations are literal, so the static extractor (`stapel-events`)
> reads them without running the code.

- **Type:** problem
- **Presets:** every preset (`error`); `canon` with `{ seam: true }`, off in
  test files.
- **Fixable:** no.

## Reports (always)

`defineEvent(…)` (and the declarers named in `definers` /
`settings.stapel.eventDefiners`) whose argument is not an object literal, whose
`name` or `description` is not a string literal, or whose `props` is not an
object literal of `prop.*` builder calls (option `propBuilder`, default
`prop`).

## Option `seam: true` (the interaction seam of `@stapel/analytics`)

| Message | When |
|---|---|
| `indirect` | a declarer used other than as a direct call: assigned to a variable, passed as a value, re-exported under another name (`export { defineEvent as de }`). An import alias (`import { defineEvent as de }`) is followed, not reported. |
| `missingName` | a `defineEvent` / `defineMark` call without a `name` |
| `reservedKind` | a prop named `kind`: the seam sends the interaction kind under it |
| `markProps` | `defineMark` with `props`: a mark records nothing, it only names an element for tests |

`defineMark` becomes a declarer too, with the same literal checks.

```ts
export const opened = defineEvent({ name: "appeals.list.item.opened", description: "…", props: { state: prop.oneOf(["new", "done"], "…") } });
export const status = defineMark({ name: "appeals.detail.status", description: "…" });
```

Non-English names and descriptions are rule 3's: `no-cyrillic-source` option
`literals` (on in `canon`).

## Cannot see

- A declaration in a file ESLint does not lint (the extractor reads it anyway
  and reports its own problems).
- Whether a name follows the grammar or is declared twice across packages:
  that is `stapel-events --check` and the registry check.
