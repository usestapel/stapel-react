# `stapel/e2e-locator-by-id` and `stapel/no-fixed-wait`

> A scenario test acts on an element by its seam id and waits for a
> condition, never for a number of milliseconds.

- **Type:** problem
- **Presets:** `canon` (`error`) on `**/e2e/**`, `*.e2e.*`, `**/playwright/**`,
  `**/tests-e2e/**`. Both rules carry the same scope themselves (option
  `include`, a list of globs), so they are inert on other files whatever the
  config.
- **Fixable:** no.

## `e2e-locator-by-id`

Reports `getByText`, `getByRole`, `getByLabel`, `getByPlaceholder`,
`getByTitle`, `getByAltText` and `locator(<string or template literal>)` when
the chain that starts at it — or a `const` initialised from it, through its
references in the same scope — receives an action: `click`, `dblclick`,
`fill`, `type`, `press`, `pressSequentially`, `check`, `uncheck`, `hover`,
`tap`, `dragTo`, `selectOption`, `setInputFiles`, `focus`. Chain methods in
between (`first()`, `nth()`, `filter()`, `locator()`) do not hide it.

Asserting on such a locator is allowed: `expect(page.getByText("Saved"))`
reads what a person sees, which is what an assertion is for.

Act instead with `act(page, event, { key })` from `@stapel/analytics/testing`
(locates by the seam id, performs, asserts the event was recorded once) or
`page.getByTestId(tid(event, key))`.

### Cannot see

- A locator stored in an object, returned from a helper or passed to one
  (`clickButton(page.getByRole(…))`) — the action happens elsewhere.
- `page.click("<selector>")` and other page-level shortcuts.
- A `let` reassigned later.

## `no-fixed-wait`

Reports `*.waitForTimeout(…)`, `new Promise((r) => setTimeout(r, …))` (also
`setTimeout(() => r(), …)` in a block body) and a call of `sleep` / `delay` /
`wait` with a single number literal. Wait on a locator assertion,
`page.waitForResponse`, or the settle of `act(…)`.

### Cannot see

- A sleep helper under another name, or with a computed duration.
- Polling loops (`while (…) await page.waitForTimeout` is reported; a loop
  around anything else is not).
