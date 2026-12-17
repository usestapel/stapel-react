# `stapel/no-literal-testid`

> A test id comes from the interaction seam, never from a literal.

- **Type:** problem
- **Presets:** `canon` (`error`); off in test files (also inside the rule).
- **Fixable:** no.

The seam derives the id from the declared event or mark (`name`, or
`name#key`), emits it only while the provider's `testIds` switch is on, and a
scenario step names the same declaration. A literal `data-testid="save"` is an
id nothing declares, that ships to production and that no scenario can name.

## Reports

- `data-testid`, `testId`, `dataTestId`, `data-test-id`, `data-test` as a JSX
  attribute or an object-literal key whose value is a string or template
  literal — also as a branch of `?:`, `??`, `||`, `&&`, or under `as` /
  `satisfies`.

## Accepted

- Any value taken from a seam call in the same file. The documented pattern
  for components that do not forward a spread `data-testid` (antd `Calendar`,
  `Slider`, `Popconfirm`, measured in `@stapel/analytics`
  `test/antdTestIds.test.tsx`):

  ```tsx
  const { "data-testid": id, ...h } = ix(volumeSet, { onChangeComplete }, { props: (v: number) => ({ level: v }) });
  <div data-testid={id}><Slider {...h} /></div>;
  ```

- A forwarded parameter (`data-testid={props.testId}`), `testId(def, key)` and
  every other computed value — they cannot be read statically.

## Cannot see

- An id computed from a non-seam value (`data-testid={makeId(x)}`,
  `data-testid={ids.save}` of a constants file).
- An id set through a ref or `setAttribute`.
- Ids inside third-party components.
