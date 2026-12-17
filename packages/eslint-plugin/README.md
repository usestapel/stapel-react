# @stapel/eslint-plugin

The enforcement tier of the Stapel frontend guardrails (frontend-guardrails §2):
static lint rules that close the bypass paths a design system leaves open. Every
rule is **data-driven** — it reads the same generated manifests the codegen
writes (`@stapel/tokens/manifest.json`, pair i18n key registries), so lint and
code never drift. Error messages **teach**: what's wrong, what to do instead, and
where the catalog lives.

## Install

```sh
pnpm add -D @stapel/eslint-plugin
```

## Flat config

```js
// eslint.config.mjs
import tseslint from "typescript-eslint";
import stapel from "@stapel/eslint-plugin";

export default [
  ...tseslint.configs.strict,
  ...stapel.configs.recommended, // spread LAST — its file overrides must win
];
```

The `recommended` preset:

- turns the rules on for `**/*.{ts,tsx,js,jsx,mjs,…}` (JSX-only rules on `*.{tsx,jsx}`);
- **overrides** `no-raw-token-import` **off** in theme-config / showcase / demo / scripts,
  `no-raw-fetch` and `no-string-paths` **off** in the codegen api layer
  (`**/api/**`, `*client.ts`, `generated/`), `query-keys-from-factory`
  **off** in the key-factory file (`**/queryKeys.*`), `no-raw-storage` **off**
  in core's storage/repository internals, `no-adhoc-401` **off** in core's
  client/session, `no-flattened-load-state` **off** in the api/transport layer,
  and `no-raw-error-shape` **off** in the transport/error layer
  (`**/api/**`, `*client.ts`, `errors.ts`, plus Node-side `scripts/`/`bin/`,
  where `e.code` is an errno) (each rule's one legal home);
- **overrides** the content rules off in tests and fixtures (they exercise the
  anti-patterns on purpose);
- `no-cyrillic-source` / `no-mixed-script-word` (owner ruling 2026-08-09,
  English-only source fleet-wide) are **off only in tests** — their own test
  fixtures are strings that deliberately contain Cyrillic/homoglyph words.
  Everywhere else, including i18n catalog files, they stay on: Russian UI
  *copy* (the string values) is exempt by design (see the rules table below),
  but comments/identifiers/homoglyphs in those same files are not.

### `reserved-paths.json`

`stapel/no-reserved-backend-route` reads a project-root `reserved-paths.json`
(no fixed location config beyond `settings.stapel.reservedPathsFile` — see
below), the same flat projection stapel-tools' project generator emits:

```json
{
  "reservedPathPrefixes": [
    "/admin",
    "/staticfiles",
    "/media",
    "/calendar/api",
    "/calendar/swagger"
  ]
}
```

`reservedPathPrefixes` is a flat array of path prefixes the backend owns. A
route is flagged when it **equals** a prefix or continues **past a segment
boundary** beneath one (`/calendar/api/x` matches `/calendar/api`;
`/calendar-archive` does not). **Never** put a bare module root
(`/calendar`) in this list — the generator only emits sub-path reservations,
because a bare root belongs to the frontend SPA by convention. If the file is
missing, the rule is a no-op — it never fails the lint run.



### Presets

```js
...stapel.configs.recommended  // the guardrails at error, the doctrine tier at WARN
...stapel.configs.strict       // the same, doctrine tier at ERROR (+ Popconfirm)
...stapel.configs.tailwind     // strict for a Tailwind project with no antd
...stapel.configs.canon        // strict + the UI interaction canon at ERROR (below)
```

A design ruling arrives before the code that satisfies it: on the day the
doctrine tier shipped, nineteen pairs were in violation of most of it. A rule
that turns a whole fleet red on arrival does not get adopted — it gets
blanket-disabled, and the disable outlives the migration. So `recommended`
ships those rules at **`warn`**, where `eslint .` stays green and
`pnpm turbo run lint` prints the migration worklist per package per rule;
`strict` is what a pair opts into once its migration has landed, after which a
regression fails its own lint.

`strict` is built by APPENDING to `recommended`, so the two can never disagree
about a carve-out (the failure mode that kept the 0.7.0 test-glob hole
invisible) — asserted structurally in `test/recommended-preset.test.js`.

### The `tailwind` preset — a Tailwind project with no antd

```js
import stapel from "@stapel/eslint-plugin";
export default [ ...tseslint.configs.strict, ...stapel.configs.tailwind ];
// manifest elsewhere than src/stapel-tokens/tokens.manifest.json:
export default [ ...tseslint.configs.strict, ...stapel.tailwindConfig({ manifest: "web/tokens/tokens.manifest.json" }) ];
```

`strict` (everything at `error`) plus `stapel/tailwind-token-classes` at
`error`; `stapel/no-raw-colors` with `{ classNames: false }` so a class string
has ONE owner and one defect gets one report (style objects, SVG colour
attributes and CSS templates stay with `no-raw-colors`); and the antd-only
rules off (`antd-alert-title` is a no-op without antd,
`no-inert-typography-override` grades selectors against antd's runtime
classes and reports plain sheets on a project that has none). No rule in it
imports or requires antd. The token side is `@stapel/tokens`' `tailwind@4`
target: generate with `stapel-tokens --targets core,tailwind@4 --out
./src/stapel-tokens`, which writes `tokens.manifest.json` beside the CSS.

**The switch** (the coordinator owns it): in `index.js`, flip `DOCTRINE_LEVEL`
from `"warn"` to `"error"` and delete `confirmComponents: []` from the
`no-bare-dialog` block. Both lines are marked `← WAVE-B SWITCH`.

### The `canon` preset — the UI interaction canon, one line

```js
import stapel from "@stapel/eslint-plugin";
export default [ ...tseslint.configs.strict, ...stapel.configs.canon ];                          // antd
export default [ ...tseslint.configs.strict, ...stapel.canonConfig({ ui: "tailwind" }) ];        // Tailwind
export default [ ...tseslint.configs.strict, ...stapel.canonConfig({ ui: "tailwind", manifest: "web/tokens/tokens.manifest.json" }) ];
```

Four owner rules, every one at `error`, on top of `strict` (or the `tailwind`
preset). Every `stapel/*` rule the preset arms is at `error` — the warn tiers
of `recommended` / `strict` (`known-event`, …) are raised — and
`linterOptions.reportUnusedDisableDirectives` is `"error"`:

1. **No hardcoded colour.** `no-raw-colors` with `anywhere: true`: a literal
   that IS a colour, in any position (canvas paint — named colours too —,
   chart options, theme overrides). Token sources (`**/theme/**`,
   `**/tokens/**`, `**/stapel-tokens/**`, `*.theme.*`) keep the
   colour-context check only; stories are exempt.
2. **No hardcoded string.** `no-hardcoded-text` with `nonAscii: true` (any
   literal holding a letter outside ASCII, in any position, `.ts` included) and
   `textPositions: "extended"` (ASCII copy in every text position, short
   capitalised words, copy keys of antd option / item / column objects and
   English default texts of i18n calls included); `no-mock-import` (product code cannot import from `fixtures/`,
   `mocks/`, `__mocks__/`, `seed/`, `*.fixture.*`, `*.mock.*`, so copy cannot
   hide in a fixture).
3. **English only in code and comments.** `no-cyrillic-source` with
   `scripts: "english"` (any letter outside A–Z, so `café` too) in every file,
   tests included, and `literals: true` in product files (object keys, i18n
   keys, event declarations).
4. **Everything that reacts to a person goes through the interaction seam.**
   `interaction-through-seam` (replaces `interaction-needs-event` /
   `clickable-needs-event`, which are off; links included),
   `no-literal-testid`, `event-literal-meta` with `seam: true`; and in
   end-to-end files (`**/e2e/**`, `**/tests/**/*.spec.*`, `*.e2e.*`,
   `**/playwright/**`, `**/tests-e2e/**`) `e2e-locator-by-id` and
   `no-fixed-wait`.

Carve-outs are by path, and each turns off only what lives there by design
(paths relative to the ESLint working directory):

| Files | Off |
|---|---|
| resource data files: `.ts` / `.js` / `.json` (and `.mts`, `.cts`, `.mjs`, `.cjs`) under `**/i18n/**`, `**/locales/**`, `**/scenarios/**` — a `.tsx` / `.jsx` component there is product code | `no-hardcoded-text`, `no-mock-import`; rule 3 checks comments and identifiers only |
| mocks: `**/fixtures/**`, `**/mocks/**`, `**/__mocks__/**`, `**/seed/**`, modules named `fixtures.*` / `mocks.*`, `*.fixture.*`, `*.mock.*` | the above, `no-raw-colors`, `no-literal-testid` (and `tailwind-token-classes`) |
| tests: `*.test.*`, `*.spec.*`, `test/`, `tests/`, `__tests__/`, e2e files | the above, `interaction-through-seam`, `event-literal-meta` |

A language switcher in `i18n/` is still a screen: its handlers, ids and
colours are checked.

### `stapel-lint-ratchet` — adopting the canon without a wall

A preset that raises every rule to `error` turns a working project red on the
day it lands. The ratchet turns that day's findings into a committed,
counted baseline that can only shrink:

```sh
npx stapel-lint-ratchet --update --accept-new   # once, on a committed tree: writes lint-baseline.json
npx stapel-lint-ratchet                         # the project's `pnpm lint`
npx stapel-lint-ratchet --update                # after a fix: shrinks the file (never grows it)
```

It runs ESLint with the project's own `eslint.config.*` and groups every
`stapel/*` finding by `(rule, file, subject)` with a count — never by line,
so moving code changes nothing.

- `file` is relative to the baseline's directory. The baseline is the nearest
  `lint-baseline.json` up from the working directory (else it goes next to
  the nearest `eslint.config.*`; `--baseline <file>` overrides), so running
  from a subdirectory checks against the same file; entries of files outside
  the linted paths are neither stale nor rewritten.
- `subject` comes from the rule's report data, never from the message
  wording: rephrasing a message does not reshuffle a baseline. It names what
  the finding is about, finely enough that fixing one finding and writing
  another of the same rule in the same file is a NEW finding, and stably
  under line shifts: `interaction-through-seam` keys the element and the
  handler prop (`rawHandler:button|onClick`), `no-literal-testid` the id
  (`literal:data-testid|save`), `no-hardcoded-text` the normalised text,
  `no-raw-colors` the colour, `no-cyrillic-source` the word or name, and so
  on per rule (`meta.subject`). A value past 60 characters keeps its head and
  a hash of the whole (`…#1a2b3c4d`).
- A finding silenced by `// eslint-disable-next-line stapel/…` is still a
  finding, held in its own `suppressed` bucket like any other: a disable
  comment cannot add what the baseline does not hold.
- Every `stapel/*` report counts, at `error` or at `warn`: a config that
  lowers a canon rule to `warn` cannot take it out of the gate (the summary
  prints how many warn-level findings it counted). A rule that needs project
  data and found none (`known-event` without an events catalog,
  `valid-token-name` without a tokens manifest, `i18n-key-exists` without a
  registry, `no-reserved-backend-route` without `reserved-paths.json`, …) is
  named once as inert instead of checking nothing in silence.
- It fails (exit 1) on a finding the baseline does not hold (a second
  occurrence of a held key too), on a baseline entry that no longer occurs (a
  fixed finding must shrink the file; the message carries the exact
  `--update` command, and an entry of a deleted file says so), on any
  non-stapel lint error and on a parse error. Other warnings are printed and
  never fail; `canon` sets `linterOptions.reportUnusedDisableDirectives:
  "error"`, so there an unused `eslint-disable` directive fails the run.
- `--update` only shrinks or restates. A file moved or renamed restates its
  entries (git's rename detection first, else an entry with the same rule,
  subject and count under another path), printed as `~ moved`. Growing the
  baseline takes `--update --accept-new`, which prints every added key.
- A rule release that renames a message id re-keys held findings (same file,
  same subject value): `SUBJECT_RENAMES` in `lib/ratchet.js` lists each rename
  with the plugin version that made it (0.22.0: `interaction-through-seam`
  `rawHandler` → `forwardedRaw`). A stale `<old>:<value>` entry next to as many
  new `<new>:<value>` findings of the same rule and file is the same finding:
  a plain check holds it and says to run `--update` once; `--update` restates
  it (printed as `~ renamed`) without `--accept-new`; the no-growth gate does
  not count it. A new finding with no stale twin is still new. The window is
  bounded: a finding on a line the change added (`--since`, `--staged`, a path
  list, and the no-growth gate in those runs) is never a rename, since a rename
  changes no line; and the baseline records its writer (`writtenBy`) and how
  many renames it knew (`renamesApplied`; absent = older than every rename),
  so a rename applies only until the first `--update` after the upgrade.
- Facts about the run that are not findings are printed once and never fail:
  an inert rule, `known-event`'s count of call sites it could not resolve
  (path alias or package imports), a redundant `settings.stapel.eventNames`.
- A project with a `playwright.config.*` next to its baseline fails when the
  e2e rules matched no file in the run (`--no-e2e-check` to opt out).
- It prints `checked <n> files` and `<rule>: held N (was M)` per bucket; zero
  files checked, bad usage or a malformed baseline is exit 2. Never edit the
  baseline by hand. The semantics equal stapel-kmp's `lint-baseline.txt`.

**The baseline must not grow.** `--accept-new` and a hand edit both grow the
file; the no-growth gate catches either. `--no-growth-vs <git-ref>` (env
`STAPEL_LINT_NO_GROWTH_VS`) reads the baseline at `<ref>` (`git show
<ref>:<path>`) and fails when the total, a rule's count or any key's count
is higher now (a moved file is not growth). A ref without the file is the
first adoption and passes with a notice. Growth that is meant passes only
with `--allow-growth "<reason>"`, and the reason is printed; an empty reason
is a usage error. Overrides are flags only, never environment variables: an
override must show in the command (the hook file, the CI file, the diff).
`STAPEL_LINT_NO_GROWTH_VS` stays, since it only tightens.

**Modes, and the commands to wire.**

```sh
# pnpm lint, locally: the whole working tree
npx stapel-lint-ratchet
# pre-commit hook: the commit's content (the index), its baseline, its diff
npx stapel-lint-ratchet --staged --no-growth-vs HEAD
# CI: the whole tree, the swap gate against the merge base, no growth since it
BASE="$(git merge-base origin/main HEAD)"   # needs the history: fetch-depth 0
npx stapel-lint-ratchet --since "$BASE" --no-growth-vs "$BASE"
```

- **Full run** (no paths): the working tree. It cannot see a *swap* (one
  finding fixed and another of the same key written, so every count holds).
- **`--staged`** (the hook): lints the staged blobs (`git show :path`, linted
  under the real path so the config resolves as usual), reads the baseline
  from the index, and diffs `git diff --cached`. What is only in the working
  tree counts neither way: a violation staged and then reverted on disk
  fails; an unstaged `--update` does not make a stale staged baseline pass.
- **A list of paths** (what lint-staged passes): the working tree, diffed
  against `HEAD`.
- **`--since <ref>`** (CI): a full run of the working tree (a clean checkout),
  diffed against `<ref>`: the same swap gate as the hook.
- `--update` rewrites from the working tree; with `--staged` or `--since` it is
  a usage error.

`--staged` and a path list become a full run when the change touches what the
baseline says about other files: the baseline file is staged or listed, a
lintable file is deleted or renamed, a listed path no longer exists, or a
file the baseline holds is gone. A list with no lintable file (only
`README.md`) checks nothing and passes.

**Swaps.** In a diff-aware mode (`--staged`, a path list, `--since`) the
previous version of each changed file is linted too, and a finding on an
added line is NEW unless a finding of the same key sat on a removed line of
the same hunk (paired greedily by key). So a touched line (a `className` added
beside a held `data-testid`, `toHaveText` → `toContainText`), a formatter's
re-wrap, a variable rename, and the other findings of a line whose one finding
was fixed all keep their findings, while a new element brought in where an
old one was removed has nothing to pair with. Left over after the hunks, a
finding still pairs with a removed one of the same key only when the whole
reported element (its JSX opening element, whitespace-collapsed) is the same
in both versions: the element itself moved (reordered components, a
re-indented block). One equal line is not enough: a new element that reuses a
fixed one's `onClick={…}` line is a swap. A
finding this change accepted into the baseline (its key's count there grew
against the baseline at the diff's base) is not a swap; the no-growth gate
sees that growth. A swap cannot enter the baseline (its count holds): fix it,
or let it pass visibly with `--allow-swap "<reason>"` (a flag only), which
never covers a finding beyond its key's
count.

**Baseline format.** `schema` is the version of the subject vocabulary; this
release writes `2`. A baseline of format `1` (0.20.x) still loads: it is
compared by `(rule, file)` totals, with a notice, until `--update` rewrites
it to the current keys. That rewrite needs no `--accept-new` when no
`(rule, file)` total grows (it is a full run whatever paths are given);
when one does, the grown totals are listed and `--accept-new` decides.

### Why i18n parity is a lint rule and not a test helper

The obvious implementation is a vitest helper each pair imports. It is also the
one that has already failed: 8 of 19 pairs wrote an ad-hoc `test/i18n*.test.ts`
and 11 did not — and the 11 are exactly the pairs missing locale files (gdpr and
video have no `es.ts`; calendar, docs, recordings and shell have neither). A
gate that has to be adopted is a suggestion with a test runner attached.

ESLint is the only tier here with zero per-pair wiring: the root config spreads
`recommended` once, every package's `lint` is `eslint .`, and every pair has a
`src/i18n/keys.ts`. So the rule anchors on that file — the one guaranteed to
exist — and reads its siblings, which makes a MISSING locale file a finding
rather than a silence.

The cost, stated plainly: ESLint reports on the file it lints, so a key missing
from `ru.ts` is reported at its definition in `keys.ts` with the locale named in
the message, not at the line in `ru.ts` where it should go. That is the right
way round — the definition site is where someone adding a key already stands,
and it is the only site that exists when the locale file does not.


## Rules

| Rule | Catches |
|---|---|
| `stapel/no-raw-colors` | hex / `rgb()` / `hsl()` / `oklch()` / `oklab()` / `lab()` / `lch()` / `hwb()` / `color()` / named colours in style objects & CSS templates; Tailwind arbitrary colour values `bg-[#…]` behind any variant or `!` (`hover:bg-[#…]`, `!bg-[#…]`, `[&>svg]:fill-[#…]`); arbitrary values built by interpolation `bg-[${x}]` (JIT-invisible); bare raw-ramp refs `gray.500`; colour-valued JSX attributes in EVERY file — SVG `fill` / `stroke` / `stopColor` / `stop-color` / `floodColor`, `color`, `bgColor`, `*Color` (`currentColor`, `none`, `url(#…)`, `var(…)` allowed; antd preset names exempt on a component's prop; in `src/default/**` that surface belongs to `no-skin-color-literal`). Options: `classNames` (default true; the `tailwind` preset sets false), `jsxColorAttributes` (default true) Option `anywhere: true` (on in `canon`): any string or template literal that IS a colour as a whole — hex 3/4/6/8, `rgb[a]()`, `hsl[a]()`, `oklch()`, `oklab()`, `lab()`, `lch()`, `color-mix()` — in any position (canvas paint, chart options, theme overrides), and `fillStyle` / `strokeStyle` / `shadowColor` assignments with a named colour; `href` / `id` / `data-*` values and object keys excepted |
| `stapel/tailwind-token-classes` | Tailwind class strings against the host token manifest. Contexts: `className` / `class` / `*ClassName` / `classNames`, arguments of `cn` `clsx` `cx` `classnames` `classNames` `twMerge` `twJoin` `cva` `tv` (option `callees`), through arrays, object keys/values, ternaries, `&&`, template literals and same-file `const`s (`obj.key` too). Per class, after stripping variants, `!` and `/alpha`: a stock palette colour (`bg-blue-500`, `text-white`), an unknown role, an arbitrary colour (`bg-[#…]`, `[color:red]`, `bg-[oklch(…)]`), a var the token stylesheets do not declare (`bg-[var(--x)]`, `bg-(--x)`), and — option `scales`, default on (or per scale `{ radius, fontSize, shadow, blur, type, surface }`), graded only for scales the manifest defines — arbitrary or off-theme radius / font-size / shadow / blur (`rounded-[10px]`, `text-[15px]`, `rounded-2xl`, `backdrop-blur-[9px]`), unknown composite roles (`type-x`, `surface-x`), and with type roles defined arbitrary or stock letter-spacing / line-height / font (`tracking-[0.2em]`, `leading-tight`). In the `tailwind` preset `valid-token-name` reads the same host manifest, so host roles in `var(--stapel-…)` are known names. Arbitrary spacing/sizing is left alone. A missing or empty manifest is an error on every file. [Docs](docs/rules/tailwind-token-classes.md) |
| `stapel/valid-token-name` | `cssVar("…")` / `var(--stapel-…)` naming a colour-token role absent from the live `@stapel/tokens` catalog (§68) — a renamed/removed legacy role (`accent`, `background-*-subtle`, the old L3 component tier, …) or a plain typo. Suggests the nearest catalog role when one is close. Non-colour scale suffixes (`radius-*`, `space-*`, `font-*`, `breakpoint-*`, `elevation-*`) are a different vocabulary and never flagged. Extend the recognised call names via `options.functions` or `settings.stapel.cssVarFunctions` (default `["cssVar"]`) |
| `stapel/no-raw-token-import` | importing `@stapel/tokens/raw` outside theme-config / showcase |
| `stapel/no-raw-fetch` | `fetch` / `globalThis.fetch` / `new XMLHttpRequest()` / `axios` / `ky` outside the codegen client |
| `stapel/no-string-paths` | a hand-written API path — `client.get("/…")` on an http verb, or a bare literal/template that IS a catalogued operation path (`manifest.json §operations`) — outside the codegen api layer. Call the named operation instead. Off in `api/`, `*client.ts`, `generated/` |
| `stapel/query-keys-from-factory` | an inline `queryKey`/`mutationKey` array literal in `useQuery`/`useMutation`/`queryClient.*` — keys come only from the module's `<module>QueryKeys` factory (drift from invalidations otherwise). Off in the factory file (`**/queryKeys.*`) |
| `stapel/i18n-key-exists` | `t("…")` keys absent from the generated registry (only within a managed namespace — app-local keys are left alone). Also resolves the forms a real call site takes: every branch of a literal ternary; a plural family via `tPlural("…")` → `<key>.other` (`options.pluralFunctionNames`); and a template key `` t(`a.b.${x}`) `` by its static HEAD — no catalogued key under it is a renamed or deleted family. A key built from a variable cannot be resolved at all and is IGNORED by default, because reporting it would be a guess; `options.dynamicKeys: "report"` surfaces those under their own `dynamicKey` message instead. `options.requireRegistry: true` makes the rule fail when no catalogue is configured — without it a mis-wired project gets a silent no-op, which reads exactly like a passing gate |
| `stapel/no-hardcoded-text` | user-facing JSX text and `alt`/`title`/`placeholder`/`aria-*` string literals that read as prose (letters of any script). Option `textPositions: "extended"`: also JSX expression children, `label` / `description` / `helperText` / `hint` / `tooltip` / `caption` / `message` / `emptyText` / `okText` / `cancelText` and friends, `toast.*` / `message.*` / `notification.*` arguments, `document.title =` — reached only through rendered slots (a comparison operand, `?:` test, `case` test or the object of a member call is read, not shown). Option `nonAscii: true`: any literal with a letter outside ASCII, in any position. Both on in `canon`. Option `allowIn: [{ files, declarations: ["NAME", …] }]`: the literals of the named top-level data tables (a `const` initialised with an object / array literal, `new Set` / `new Map`; never a function or component) in matching files are exempt (a character-folding map, the server strings the code compares against), nothing else there. [Docs](docs/rules/no-hardcoded-text.md) |
| `stapel/interaction-through-seam` | (`canon`) a user-reactive handler — click, key, submit, drag, swipe, selection, typing, scroll, pointer stream, dismissal — written as a raw prop instead of arriving through the interaction seam (`{...ix(…)}`, `ix.field`, `ix.flow`, `ix.untracked(mark, "typing" \| "stream" \| "passthrough" \| "overflow", …)`, `ix.scroll`, `ix.handlers` for hooks); `data-analytics` opt-outs; handlers inside antd object props (`menu`, `onRow`, `rowSelection`, `pagination`), inline / same-file object spreads and `createElement` props; raw links (`<a href>`, `<Link to>`); gesture / dnd / hotkey hooks by their import; `addEventListener(<user event>)` and `el.onclick =` outside `listenerFiles` (none by default); an `overflow-auto/scroll` container with no `ix.scroll`; an unknown untracked reason; two handlers in one `ix` call; a props function reading input, the event's `key` / `nativeEvent` / `data`, or passed by name; a text field's `onChange` through `ix(…)`; one act counted twice; `cloneElement` props. A forwarded parameter is exempt only when its prop name counts at the caller (`onClick`, `onPress`, …); any other name (`action`, `select`, `onToggle`) is reported at the leaf (`forwardedRaw`: rename to a counting name or count there). A kit leaf may guard the forward (`if (disabled \|\| loading) return; onClick?.(e);`, `disabled ? undefined : onClick`) and stay clean while its caller counts; `onScroll` counts on every component, so a scroll area forwarding it is clean and its caller is checked; `ix.untracked(mark, "passthrough", …)` on an overflow container needs a wired inner scroller (`passthroughUnwired`). Autofixes `onX={tracked(e, p, h)}` when the `ix` in scope is the hook's. [Docs](docs/rules/interaction-through-seam.md) |
| `stapel/no-literal-testid` | (`canon`) a literal or template `data-testid` / `testId` (also through a same-file `const`) outside tests and mocks — ids come from the seam (`ix`, `ix.mark`), with the documented wrapper for components that drop a spread id. [Docs](docs/rules/no-literal-testid.md) |
| `stapel/no-mock-import` | (`canon`) product code importing from `fixtures/`, `mocks/`, `__mocks__/`, `seed/`, `*.fixture.*`, `*.mock.*`. [Docs](docs/rules/no-mock-import.md) |
| `stapel/e2e-locator-by-id` | (`canon`, e2e files incl. Playwright's `tests/`) `getByText` / `getByRole` / `getByLabel` / `getByPlaceholder` / `getByTitle` / `getByAltText` / `locator("<css>")` / `filter({ hasText })` that receives an action (a later `getByTestId` in the chain acts instead); `page.click("<selector>")` shortcuts; `getByTestId("<literal>")`; `page.mouse.click(x, y)`; asserting on copy is fine. [Docs](docs/rules/e2e-locator-by-id.md) |
| `stapel/no-fixed-wait` | (`canon`, e2e files) `waitForTimeout`, `new Promise((r) => setTimeout(r, …))`, `setTimeout` of `node:timers/promises`, `sleep(<n>)`. [Docs](docs/rules/e2e-locator-by-id.md#no-fixed-wait) |
| `stapel/require-disable-description` | an `eslint-disable` without a `-- reason` (§2.4 escape-hatch policy) |
| `stapel/clickable-needs-event` | (deprecated alias of `interaction-needs-event`, pinned to the click family) an interactive JSX element (`onClick`/`onSubmit`/…) with no analytics outcome — needs `tracked()`/`trackedSubmit()`, `data-analytics="flow"`, or `data-analytics="none"` + a reason (§3.2). Decorative `stopPropagation`/`preventDefault`-only handlers are exempt |
| `stapel/interaction-needs-event` | ANY user interaction without an analytics outcome — press/context-menu/long-press, drag and drop, swipe/pan/pinch, submit, selection-control change/toggle (antd + native + the fleet's own callbacks), key actions, scroll-driven actions (load more, pull to refresh), and hook-style gesture/dnd/hotkey APIs. Needs `tracked()`/`trackedSubmit()` (props may be a function of the handler's args), `data-analytics="flow"`, or `data-analytics="none"` + a reason. Data-driven (`lib/interactions.js`); streams, typing, dismissals and state reports are excluded — see [the rule doc](docs/rules/interaction-needs-event.md). `warn` for the added kinds in `recommended`, `error` in `strict` |
| `stapel/no-double-count` | `tracked()`/`trackedSubmit()` over a handler that also steps a flow machine (`run`/`step`/`submit*`, or `data-analytics="flow"` on the same element) — the funnel already auto-emits (hard ban, Q12a / §3.2) |
| `stapel/event-literal-meta` | `defineEvent()` with a non-literal argument (dynamic `name`/`description`, non-`prop.*` props) — breaks static extraction into `events.json` (§3.1). Option `seam: true` (on in `canon`): `defineMark` too, a declarer used other than as a direct call (aliased into a variable, passed as a value, re-exported under another name), a missing `name`, the reserved prop name `kind`, props on a mark. [Docs](docs/rules/event-literal-meta.md) |
| `stapel/known-event` (warn; error in `canon`) | an event or mark absent from the generated catalog at `track()`/`tracked()`/`trackedSubmit()` and at every interaction-seam call (`ix`, `ix.handlers`, `ix.field`, `ix.scroll`, `ix.mark`, `ix.flow`, `ix.untracked`) — registry drift, a typo, or a hand-built object that was never declared (at a seam site reported as `handBuilt`, also inline `ix({ name }, …)`); and a mark where an event is needed (`ix(mark, …)`, `ix.scroll(mark)`, `track(mark)`). Reads the package manifests' `events` section and the app projection `stapel-events gen` writes (`{ schema: 1, events: [...] }`, found as `events.json` next to the app's package.json, or named by `settings.stapel.eventsCatalog`); resolves string literals, same-file declarations and relative imports of declarations (barrels followed). `settings.stapel.eventNames` only adds names to a found catalog (which wins for kinds). Without an events catalog it checks nothing, and the ratchet says so (or that the projection's `schema` is not supported). [Docs](docs/rules/known-event.md) |
| `stapel/no-direct-analytics-provider` | importing an analytics vendor SDK (posthog-js, mixpanel, `@amplitude/*`, `@segment/*`, …) outside the core facade's provider adapters (`analytics/providers.*`) — bypasses consent/PII/queue (§3). Extend the vendor list via `options.providers` or `settings.stapel.providerModules` |
| `stapel/demo-literal-meta` | `defineDemo()` with non-literal meta (dynamic `id`/`title`/`description`/`covers`) — breaks static extraction into `demos.json`/`manifest.demos` (§4.2) |
| `stapel/no-raw-storage` | direct `localStorage`/`sessionStorage`/`indexedDB` (bare or via `window.`/`globalThis.`/`self.`) or importing `idb-keyval` outside `@stapel/core`'s repository layer — raw storage is neither wiped on logout nor encrypted; persist through `createRepository()` (frontend-core-architecture-v2 §43.4). Off in core's `storage.ts`/`repository.ts`/`query.ts` (the one legal home) and in tests. Extend the banned module list via `options.modules` or `settings.stapel.storageModules` |
| `stapel/no-adhoc-401` | comparing a status to the literal `401` (`===`/`!==`/`case 401:`) or wiring an axios-style `*.interceptors` chain — ad hoc 401 handling bypasses the single-flight refresh + logout-hook registry; 401s are handled ONCE, in core's `createStapelClient` (`onAuthRefresh` seam) + `SessionManager` (§43.2). Off in core's `client.ts`/`session.ts` and in tests |
| `stapel/no-raw-error-shape` | `as`-casting a caught value, casting anything to a hand-written error shape (`{ status?: number }`, `{ localizable_error?: string }`, …), or reading `.status`/`.code`/`.localizable_error` off an un-narrowed caught value. A thrown value comes in TWO dialects — `StapelApiError` (has `.status`) and the RAW envelope `{localizable_error, error, params}` the parsed response body IS (has none) — so `(e as { status?: number })?.status === 404` is a branch that can never be true on the second one, and the cast silences the only check that would have caught it. Narrow with `isStapelApiError` / `hasErrorCode` / a named `errorCodePredicate(…)` from `@stapel/core`, or fold once at the transport with `toStapelApiError(body, response.status)`. Off in the transport/error layer (`**/api/**`, `*client.*`, `errors.*`, `scripts/`, `bin/`) and in tests. Tune via `options.properties` / `options.errorClasses` |
| `stapel/no-flattened-load-state` | Defaulting a query's `data` to an EMPTY COLLECTION — `query.data ?? []`, `x.data?.rows ?? []`, `data || {}`. It collapses three different answers (still loading / loaded and genuinely empty / the request failed) into one value, after which every skin downstream can only ask `.length === 0`. On 2026-08-09 that line rendered a total 404 outage as "you have no workspaces", with a greyed-out upload button, for hours. Hand out `loadStateFromQuery(query)` from `@stapel/core` and render it with `matchList`, whose four arms are all required, so the empty branch is reachable only from a load that succeeded; for a genuinely non-discriminating consumer use `loadedRowsOrEmpty(state)`. `?? null` and `?? 0` are untouched — only manufactured empty collections lie. Off in the api/transport layer (`**/api/**`, `*client.*`, `generated/`, `scripts/`, `bin/`) and in tests. Tune via `options.dataProperties` |
| `stapel/no-reserved-backend-route` | an SPA route (`<Route path="…">`, a `createBrowserRouter`/`createHashRouter`/`createMemoryRouter` array literal, or any `{ path: "…", element/Component/children/index/errorElement/loader/action/lazy: … }` RouteObject) whose path falls INTO a reserved backend sub-path — `/<mod>/api/…`, `/<mod>/swagger…`, or the project-wide `/admin`, `/staticfiles`, `/media` (§57 nginx canon). A **bare module root** (`/calendar`) is legitimate and never flagged — roots belong to the frontend; only sub-paths collide. Data-driven: reads the flat `reservedPathPrefixes` array from `reserved-paths.json` (emitted by stapel-tools' project generator) at the workspace root, or `settings.stapel.reservedPathsFile`/`reservedPaths`. No catalog → no-op (never a crash) |
| `stapel/no-cyrillic-source` | Cyrillic in a comment, a JSDoc block, or an identifier (variable/function/class/type/property name) — fleet source is English-only (owner ruling 2026-08-09). Reports on the exact line the Cyrillic sits on (never collapsed onto a block comment's opening line), so `eslint-disable-next-line`/`eslint-disable` land where they can actually suppress it. Plain string literals are **deliberately never scanned** — that is the whole design: Russian UI copy in i18n catalogs, fixtures, and sample content stays untouched, so the rule needs no path allowlist. Option `scripts: "non-latin"`: every non-Latin script (Greek, Han, Arabic, …), Latin with diacritics passes; `scripts: "english"` (on in `canon`): every letter outside A–Z (`café` too); option `literals` (on in `canon` product files): non-English object keys, i18n keys and event declarations; option `allowIn` (as in `no-hardcoded-text`) exempts the literals of named data tables. The message and the subject name the script of the letter found (`Cyrillic`, `Latin with diacritics`, `Greek`, …): messages `nonEnglishComment` / `nonEnglishIdentifier` / `nonEnglishLiteral`. [Docs](docs/rules/no-cyrillic-source.md) |
| `stapel/no-mixed-script-word` | a single word inside a string or template literal that mixes Latin and Cyrillic letters — a homoglyph (`miттudei`, `Q12а`) that reads as one script and greps as neither. The literal-scanning counterpart to `no-cyrillic-source`: pure-Cyrillic text (real i18n copy) is untouched, only a word straddling both scripts fires. Scans the *parsed* string/template value (so a `\n` escape can't glue onto the following Cyrillic run) and skips regex literals outright (pattern syntax like `\b` or `[a-zА-Я]` is not prose); a 4-character floor keeps adjacent regex-range-boundary letters like `zА` silent |
| `stapel/antd-alert-title` | `message` on an `Alert` imported from **antd** — antd 6 deprecates the prop in favour of `title`. A prop a major version stops reading fails silently: the alert renders with no heading, on the one component whose whole job is to be read. **Autofixable** (`message` → `title`) and at `error` in `recommended`, because this is a vendor rename, not doctrine — there is nothing to sequence. A local or design-system `Alert` (no antd import) is never touched, and an element that already passes `title` is reported WITHOUT a fix (renaming would pass the same prop twice and let source order pick the heading) |
| `stapel/no-self-measuring-ref` | a measuring hook's ref (`useNarrow`, `useElementWidth`, `useSplitLayout`, `useImageSlot`, `useElementBox`, `useRailEdges`, `useRailFits`, … — both call shapes: the hook hands back a ref, or the hook takes one) attached to an element whose OWN WIDTH that same measurement decides, in the same component. Three shapes: a width-affecting style property read off the answer; a whole `style={measured ? A : B}` whose two object literals differ in a width-affecting property; a `className` chosen by the answer; or the element being rendered only inside a branch taken on it. A measurement that feeds itself has no fixed point — 1440 says card, the card is 360, 360 says full-screen, full-screen is 1440 — so the layout flips every animation frame and React rebuilds the subtree, which makes every control inside **unclickable** (a press and a release land on two different DOM nodes, so no `click` is ever dispatched). That is video-react 0.3.6's `<IncomingCallOverlay>`: desktop calls never connected, while 390 worked because the phone happened to sit on the stable arm. "Width-affecting" is an **allowlist**, not a denylist — `aspectRatio` on a `width: 100%` frame moves the height only, which is `CallPanel`'s legitimate shape, and a denylist would have flagged it and got the rule switched off. The `className` case is the one deliberate over-approximation (the CSS is not visible from here). **`warn` in `recommended` pending the fleet-wide sweep, `error` in `strict`.** Tune with `hooks` / `hooksOverride`. Cross-file refs, constant classes whose CSS varies, shrink-to-fit boxes and opaque `style={f(x)}` are out of reach and said so in [the rule's docs page](docs/rules/no-self-measuring-ref.md) |
| `stapel/no-skin-color-literal` | a hex / `rgb()` / `hsl()` / named colour written down inside `src/default/**` — the skin layer. Four surfaces: a **style object** (`style={…}`, any `*Style`/`styles` attribute or property, a `CSSProperties`-annotated constant), a `css`/`styled` **tagged template**, a **string that IS css** (it carries `prop: value` declaration syntax — `cardGallery.ts`/`detailGallery.ts` build their stylesheets by concatenation, which no `css`-tag rule can see), and a **colour-named JSX attribute** (`color`, `bgColor`, `fill`, `stroke`, `*Color` — where `QrCanvas.tsx`'s `color="#000000" bgColor="#ffffff"` sat through `no-raw-colors` at `error` the whole time). Inside a style object the key does not gate hex, so `filter: "drop-shadow(0 0 2px #000)"` is caught too; identifiers resolve through ONE same-file `const` hop, so a tidy name does not launder the value. A NAMED colour counts only as the whole value of a colour property. antd's thirteen **preset palette keys are exempt on a JSX colour prop only** — `<Tag color="green">` is generated from the active theme's seed and moves with the mode; `white`/`black`/`gray`/`silver` are exempt nowhere. Allowed everywhere: `transparent`, `currentColor`, `inherit` and the CSS-wide keywords. A deliberate, theme-independent colour is **marked, not disabled** — `// stapel-color-literal: <why>` on the enclosing statement covers everything inside it and must carry a reason (a reasonless marker is itself reported). `@stapel/video-react` 0.3.6 drew the in-call screen at **1.09:1** under the dark theme and shipped its fix with a grep of its own skin; this is that grep for the other twenty-eight packages. **Read the rule header before trusting a green run**: the 0.3.6 defect was a `token.*` read ABOVE the component's `<SkinTheme>`, with no literal anywhere — that half is `no-local-skin-theme` / `no-hardcoded-theme-mode` plus a render-time test. **`warn` in `recommended` (six live hits, all already justified in prose), `error` in `strict`.** Tune with `include`. Limits in [the rule's docs page](docs/rules/no-skin-color-literal.md) |
| `stapel/no-pinned-corpus-fact` | a probe or end-to-end walker pinning a fact about somebody else's corpus. Three shapes: an **equality** between a count-shaped expression (`.length`/`.size`, or a name ending `count`/`total`/`results`/`items`/`rows`/`hits`) and a numeric literal ≥ `maxStructuralCount` (10) — including `expect(x).toBe(n)` and `expect(x).toHaveLength(n)`; an **id-shaped literal as a whole path segment** of a url or as an `*id*=` query value (three or more digits, or a uuid); and an **env fallback to an id** (`process.env.X \|\| "1345"`) whose binding is interpolated into a url in the same file. Relational bounds, `=== 0` and `=== 1` are silent on purpose — a bound survives a reseed, and "cleanup left nothing" is a claim about behaviour; `?limit=500`, `?page=2`, a 1440 viewport and a 60000 timeout never sit between two slashes and are invisible. A filesystem path (a scratch dir named with a uuid) and a **sentinel** (`/l/9999999`, a uuid of one repeated character per group — written down precisely so the service can answer "no such thing") are carved out. One probe asserted `finalCount === 390` and began failing on reseeds where cleanup had worked perfectly; another pinned a listing id a reseed deleted, and because a SPA answers **200 for any `/l/<id>`** it walked on through every assertion that followed. Scoped IN THE RULE to `deploy/probes/**`, `**/probes/**`, `**/e2e/**`, `**/walkers/**`, `*.probe.*`, `*.e2e.*` — never unit tests, whose corpus is their own fixture. `error` in `recommended`. Tune with `include` / `maxStructuralCount`. Limits in [the rule's docs page](docs/rules/no-pinned-corpus-fact.md) |
| `stapel/no-inert-typography-override` | a **typography declaration in a package's own stylesheet at a specificity antd beats** — the rule ships present and inert. antd generates a per-theme class for Typography (`.css-wgezi7`), carrying its own font ladder, and injects it into `<head>` at RUNTIME, **after** a package's static sheet: a single class or a single `[data-testid]` is (0,1,0), the same score, so **order** decides and antd's is second; on a heading antd's `h1:where(.css-x).ant-typography` is (0,1,1) and wins **outright**. `@container` / `@media` wrappers add **no** specificity, so the rule inside one is graded as if it were flat. The bar is (0,2,0) — two class-level components, which is what doubling the last compound (`.price.price`) buys — and `!important` is never reported. Four instances in one wave: `listings-react` 0.36.0's card price and title (measured live: class on the element, `@container` rule in the sheet, computed size still antd's 16px), 0.30.5's title clamp against a HOST sheet's `display:block` (60 titles, `-webkit-line-clamp` in the computed style, nothing clamped), and the storefront's category H1. Graded on the **selector shape that ships**, never on the expression that builds it: `.${clampClass(lines)}.${clampClass(lines)}` reads as (0,2,0) whatever the function returns — the per-package test this replaces asserted the literal template and broke on a refactor that changed no emitted byte. The ladder is short on purpose (`font-*`, `line-height`, `letter-spacing`, `word-spacing`, `text-transform`, `text-overflow`, the clamp trio): `color`/`text-decoration` are OUT because a link wrapper's `color:inherit` is correct code, and listing them would have reported the very commit that fixed the defect. **`warn` in `recommended` (four live hits, one of them real), `error` in `strict`.** Tune with `properties` / `propertiesOverride`. Which element the class lands on, a host's own stylesheet, and a sheet whose braces do not balance in one expression are all out of reach — said so in [the rule's docs page](docs/rules/no-inert-typography-override.md) |

### Doctrine tier (0.11.0)

Ten rules that state, mechanically, the design rulings the fleet kept re-taking
by hand. They are **`warn` in `recommended` and `error` in `strict`** — see
"[Two presets](#two-presets)" below for why, and for the one-line switch that
flips them.

| Rule | Catches |
|---|---|
| `stapel/no-bare-dialog` | `Modal`/`Drawer`/`Popconfirm` imported from antd, in **every** file (`scope: "default-skin"` narrows it to `src/default/**`, the pre-0.12.0 behaviour). A phone gets a bottom sheet, not a centred modal, and not an anchored popover that renders half off-screen or on top of the row it is confirming. One implementation: `SkinDialog` / `SkinConfirm` from `@stapel/tokens-antd/skin`. A `Drawer` that is NAVIGATION is exempted by filename via `allowNavigationDrawer`; the confirm half is switched off with `confirmComponents: []` during a migration wave. `recommended` arms it fleet-wide at **warn** and keeps `src/default/**` at **error** — the skins are a wall, everything else is a worklist; `strict` makes the whole surface an error, which is what a product repo arms. Test/fixture paths are exempt in the rule itself, and `@stapel/tokens-antd/skin` — the substrate that BUILDS `SkinDialog` — is carved out by path in both presets |
| `stapel/no-tooltip-in-skin` | antd `Tooltip`/`Popover`, and a hover-only `title="…"` on a Button/Tag/anchor/…, inside `src/default/**`. Touch has no hover, and a **disabled** antd Button never fires the pointer events a tooltip listens for — so the one case where the text mattered most is the one case it is guaranteed never to render. Put the sentence beside the control (`GatedControl`); name an icon with `aria-label`. `title` where it is CONTENT (Card, SkinDialog, Collapse.Panel, Table columns, …) is never flagged; `titleComponents` tunes the list |
| `stapel/icon-button-needs-label` | a `Button`/`button`/`a` whose only content is an icon — `icon={…}` with no children, or children that are all icon-named elements (`*Outlined`, `*Icon`, `<svg>`) — and which carries no `aria-label`/`aria-labelledby`. The other half of the tooltip ruling: removing the hover text without adding a name leaves the control with no name at all. A spread (`{...props}`) or `aria-hidden` skips the element — "might carry the label" is not a finding. Not scoped to `src/default` |
| `stapel/no-hardcoded-theme-mode` | `const { mode = "light" } = props`, `props.mode ?? "dark"`, `toAntdThemeConfig("light")`, **and `resolveThemeMode()`** inside `src/default/**` — plus, in **every** source file (0.13.0), a literal `mode`/`themeMode`/`colorMode` JSX attribute: `<StorefrontShell mode="light"/>` is the same rendered defect at the call site, and it is where it actually shipped (a storefront with dark tokens in both brand files and no way to reach them, because the host pinned the shell). antd's own `theme="dark"` prop is deliberately NOT covered — same word, vendor meaning. Demos (`**/demo/**`, `*.demo.*`), stories and test paths are exempt in the RULE, not only in the preset: pinning both sides is what those files are for. Tune with `jsxModeAttributes`. Three such lines meant the auth skin rendered light inputs and an invisible heading under `<html data-theme="dark">` (CF-1, reproduced with the attribute set before first render). The document owns the mode: `useThemeMode()` from `@stapel/core/dom` (re-exported by `@stapel/tokens-antd/skin`) / `<SkinTheme>` from `@stapel/tokens-antd/skin`. The last of the four is the second half of the same defect and reported separately (`staleModeRead`): `resolveThemeMode()` SAMPLES the document once per render, so a host that flips `data-theme` at runtime (shell-react ships that control) leaves already-mounted skins on the old side — which is why the showcase's dark toggle is a paper feature. `useThemeMode()` is the same answer through `useSyncExternalStore` over a `MutationObserver`, i.e. a subscription. Tune with `staleModeFunctions` |
| `stapel/no-local-skin-theme` | a `src/default/theme.tsx` that builds its own antd `ConfigProvider`. Nine pairs ship a copy identical modulo names, so the CF-1 fix has to land nine times and will land in eight. One report per file. A **scoped** ConfigProvider inside a panel is not flagged — that would fire on the very thing `SkinTheme` is |
| `stapel/no-raw-dimensions` | a numeric literal for `padding`/`margin`/`gap`/`width`/`height`/`fontSize`/`borderRadius`… in a style object, or a px-valued JSX prop (`size`, `width`, `height`, `gap`), inside `src/default/**`. **Autofixable** when the number is an EXACT scale step — `padding: 16` → `spacing[4]`, `borderRadius: 8` → `radii.md`, `fontSize: 12` → `fontSize.xs.fontSize` — and the fix writes the import too (an autofix that leaves an undefined identifier turns a warning into a build error) — `from "@stapel/tokens-antd"` inside `src/default/**`, which re-exports the whole scale so a pair's only design-system dependency stays the antd bridge it already declares, and `from "@stapel/tokens"` everywhere else. A binding the file already imports from either module is never imported twice. A number on no step is reported WITHOUT a fix: 15 is not "nearly 16", it was picked by eye. `0` is a reset and never flagged; `lineHeight` is excluded (a bare number there is a unitless multiplier, not px); a non-style object (`{ width: 96 }` on a media descriptor, `<Col span={12}>`) is out of scope. Scale numbers come from `@stapel/tokens/theme.default.json`, so the rule cannot drift from the values it rewrites to |
| `stapel/i18n-locale-parity` | a key in a pair's English bundle with no translation in `ru.ts`/`es.ts`; a **missing locale file**; a key a locale defines that `en` does not (a rename left behind); and a locale value byte-identical to a long English one (an untranslated copy that every key-set-only parity check calls green). Anchored on `src/i18n/keys.ts` and reads the siblings as text — see [why this is a lint rule](#why-i18n-parity-is-a-lint-rule-and-not-a-test-helper). Spreads (the generated backend error bundles) are ignored on both sides. Tune `locales`, `untranslatedFloor`, `reportExtra` |
| `stapel/no-adhoc-socket` | `new WebSocket(…)` / `new EventSource(…)` outside the `@stapel/realtime` package (resolved by package NAME from the nearest package.json) and outside test files. A socket is four lines and a year of policy: backoff with jitter, a terminating retry budget, terminal vs retryable close codes, a `hello{last_seq}` resume cursor, seq dedup, a `ping`→`pong` answer, and a 4401 routed once through `SessionManager`'s single-flight refresh. The TS twin of core's RT001-RT003. A pair mid-cutover goes in `allowPackages` with its ticket named |
| `stapel/no-silent-slot` | `{props.searchSlot}` / `{props.renderX?.(…)}` in a JSX **child** position inside `src/default/**` with no `??` fallback. An unfilled slot renders a hole, and a hole looks like a finished page — the one defect nobody reports. Write the decision: `?? <SlotPlaceholder name="…"/>`, or `?? null` to say empty is correct. An attribute-position slot is the consumer's business and is not covered |
| `stapel/no-boolean-disabled` (heuristic) | `disabled={<expr>}` on a Button inside `src/default/**` where the expression carries no reason. A grey button with no reason cannot be told apart from a missing permission, a hit limit, or a still-loading page. Disable through `ActionAvailability` and render the reason beside the control with `GatedControl`. **Name-based, and honest about it**: expressions mentioning a gate (`gate`, `available`, `blocked`, `canX`) are accepted, as are transient states (`busy`, `submitting`, `loading`) and a forwarded `props.disabled`; `data-disabled-reason="…"` is the declared escape hatch. `disabled={left > 0}` and `disabled={!name.trim()}` are the false positives it produces on purpose — answer them with the escape hatch or the gate. See the rule header for the full limits |


### Settings

Rules resolve their catalogs automatically; override for non-standard layouts:

```js
settings: {
  stapel: {
    tokensManifest: {...},      // or tokensManifestPath
    i18nKeys: ["auth.otp.…"],   // or i18nManifests: [manifest, …]
    httpModules: ["my-http"],   // extra banned HTTP clients
    rawModules: ["@x/raw"],     // extra raw-token entry points
    storageModules: ["level"],  // extra banned storage-backend packages
    eventsManifests: [manifest],// replaces discovery (documents of either shape)
    eventsCatalog: "events.json", // or a list: app projections of `stapel-events gen` (paths from the ESLint cwd)
    eventNames: ["pricing.plan.selected"], // only ADDS names; a found catalog wins for kinds (drop it when the app has events.json)
    analyticsVersion: "0.4.0",  // overrides the installed @stapel/analytics version the overflow advice reads
    operationsManifests: [manifest], // or operationPaths: ["/auth/api/v1/me/", …]
    reservedPathsFile: "./reserved-paths.json", // or reservedPaths: ["/admin", …]
    scales: {...},              // or themeFile — dimension scales for no-raw-dimensions
    cssVarFunctions: ["cssVar"], // extra token-accessor calls valid-token-name inspects
    httpVerbs: ["get","post"],   // client methods no-string-paths inspects
    queryHooks: ["useQuery"],    // extra react-query hooks to inspect for keys
    trackedWrappers: ["tracked"],
    clickHandlers: ["onClick"], // extra interactive handler props
    interactionHook: "useInteraction", // the hook whose result is the seam (string or list)
    interactionNames: ["ix"],   // names always read as the seam (a prop handing it down)
    listenerFiles: ["**/analytics/**", "**/hooks/use*.{ts,tsx}"], // where addEventListener(<user event>) is allowed
    i18nFunctions: ["t", "i18n.t", "translate", "formatMessage"], // their arguments are never copy
  },
}
```

## Stylelint preset

One line in a host's `stylelint.config.js`:

```js
export default { extends: ["@stapel/eslint-plugin/stylelint/preset"] };
// manifest elsewhere than src/stapel-tokens/tokens.manifest.json:
// rules: { "stapel/color-tokens-only": [true, { manifest: "<path>" }] }
```

`stapel/color-tokens-only` (self-contained, no third-party dependency):

- no hex / `rgb()` / `hsl()` / `oklch()` / `oklab()` / `lab()` / `lch()` /
  `hwb()` / `color()` literal in any declaration — custom properties and
  declarations inside `@theme` / `@utility` / `@layer` included;
- a colour property's `var()`s must be variables the generated token
  stylesheets declare (the manifest's `cssVars`: `--stapel-<role>`,
  Tailwind's `--color-<role>`, …) or custom properties declared in the same
  file; named colours (also inside shorthands, `border: 1px solid red`) are
  not tokens;
- `@apply` class lists go through the same checker as
  `stapel/tailwind-token-classes`;
- a file whose FIRST comment carries `@stapel/tokens:generated` (every
  stylesheet `stapel-tokens` writes) is exempt — by the marker, not by path;
- an unusable manifest is an error on every file (0 tokens checked is not a
  pass).

Cannot see: CSS-in-JS (the ESLint rules), a hand-written file that copies the
marker, `theme()` / `--theme()` calls.
