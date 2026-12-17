# `stapel/e2e-locator-by-id` and `stapel/no-fixed-wait`

> A scenario test acts on an element by its seam id and waits for a
> condition, never for a number of milliseconds.

- **Type:** problem
- **Presets:** `canon` (`error`) on `**/e2e/**`, `**/tests/**/*.spec.*`
  (Playwright's default `testDir`), `*.e2e.*`, `**/playwright/**`,
  `**/tests-e2e/**`. Both rules carry the same scope themselves (option
  `include`, a list of globs matched against the path relative to the ESLint
  working directory), so they are inert on other files whatever the config.
  The existing sites of a consumer are held by `stapel-lint-ratchet`; new ones
  fail.
- **A gate sees its subject:** `stapel-lint-ratchet` fails a project that has a
  `playwright.config.*` next to its baseline when the e2e rules matched no file
  in the run (point `include` and the config block's `files` at the test
  directory, or pass `--no-e2e-check`).
- **Fixable:** no.

## `e2e-locator-by-id`

| Message | When |
|---|---|
| `byCopy` | `getByText`, `getByRole`, `getByLabel`, `getByPlaceholder`, `getByTitle`, `getByAltText`, `locator(<string, template, or same-file const>)` and `filter({ hasText \| hasNotText \| has \| hasNot })` when the chain that starts at it — or a variable declared or assigned from it, through its reads in the same scope — receives an action: `click`, `dblclick`, `fill`, `type`, `press`, `pressSequentially`, `check`, `uncheck`, `hover`, `tap`, `dragTo`, `selectOption`, `setInputFiles`, `focus`, `dispatchEvent`, `clear`, `selectText`. Chain methods in between (`first()`, `nth()`) do not hide it. A LATER locator in the chain is the one that acts: `page.getByRole("dialog").getByTestId(tid(saved)).click()` scopes by role and acts by id, and passes. |
| `selector` | a page-level action with a selector string: `page.click("text=Save")`, `page.fill("#email", v)`, `page.dispatchEvent(".x", "click")` (for `fill` / `type` / `press` / `selectOption` / `setInputFiles` / `dispatchEvent` only with a second, non-object argument — a locator's own `fill("value")` is not a selector) |
| `literalId` | `getByTestId("<literal>")` or a template, also inside `expect(…)`: an id nothing declares. Derive it with the seam's helper: `page.getByTestId(tid(event, key))`, or `act(page, event, { key })`. |
| `coordinates` | `page.mouse.click(x, y)` / `dblclick` |

Asserting on a copy locator is allowed: `expect(page.getByText("Saved"))`
reads what a person sees, which is what an assertion is for.

Act instead with `act(page, event, { key })` from `@stapel/analytics/testing`
(locates by the seam id, performs, asserts the event was recorded once) or
`page.getByTestId(tid(event, key))`.

### Cannot see

- A locator stored in an object, returned from a helper or passed to one
  (`clickButton(page.getByRole(…))`) — the action happens elsewhere.
- A selector string built at run time, and a page-level action whose
  receiver is a locator variable with a value-taking method and two string
  arguments (`locator.dispatchEvent("click", "x")` is not a real shape).
- Drags done with `page.mouse.move/down/up` (only `click` / `dblclick` of the
  mouse are reported).

## `no-fixed-wait`

Reports `*.waitForTimeout(…)`, `new Promise((r) => setTimeout(r, …))` (also
`setTimeout(() => r(), …)` in a block body), `setTimeout` imported from
`node:timers/promises` / `timers/promises` (under any local name, or
`timers.setTimeout` of a namespace import), and a call of `sleep` / `delay` /
`wait` with a single number literal. Wait on a locator assertion,
`page.waitForResponse`, or the settle of `act(…)`.

### Cannot see

- A sleep helper under another name, or with a computed duration.
- Polling loops (`while (…) await page.waitForTimeout` is reported; a loop
  around anything else is not).
