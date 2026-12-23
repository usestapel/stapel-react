# @stapel/eslint-plugin

## 0.22.1

### Patch Changes

- Updated dependencies [5858300]
  - @stapel/tokens@0.10.0

## 0.22.0

### Minor Changes

- 5d3e2ba: Interaction-seam lint fixes from the first consumer adopting the seam.

  - `known-event` reads the app projection `stapel-events gen` writes (`{ schema: 1, events: [...] }`, discovered as `events.json` next to the app's package.json or named by `settings.stapel.eventsCatalog`) besides package manifests, and checks every interaction-seam call (`ix`, `ix.handlers`, `ix.field`, `ix.scroll`, `ix.mark`, `ix.flow`, `ix.untracked`) with string, same-file or relatively imported declarations (barrels followed). New report `markAsEvent`: a mark where an event is needed. New report `handBuilt`: a declaration-shaped object instead of a `defineEvent` / `defineMark` declaration at a seam site (inline `ix({ name: "…" }, …)`, a same-file const or an imported one). An app that commits its `events.json` gets the rule armed without configuration. Catalog files are re-read when their mtime or size changes (an editor's ESLint server sees a regenerated catalog). An `events.json` of another `schema` is named as unsupported by this plugin version instead of "no events catalog". `unknownEvent` says "Mark" at mark sites.
  - `known-event`: `settings.stapel.eventNames` no longer replaces a found catalog. When an events catalog is discovered (or set by `eventsCatalog` / `eventsManifests`) it wins for kinds and `eventNames` only adds names; without a catalog the names alone are the catalog, as before. The lint ratchet prints once when `eventNames` repeats names the catalog has, and how many call sites could not be resolved (path alias or package imports; never failing).
  - `interaction-through-seam`: a kit leaf may guard a forwarded counting handler (`if (disabled || loading) return; onClick?.(e);`, `disabled ? undefined : onClick`, also through a same-file const) and stay clean while its caller counts; `delete`, calls, assignments, updates, `await`, `new` and tagged templates are not pure in a guard. Only a direct prop is checked at the caller: a destructured `{ onX }` or `props.onX`; a member of a destructured object prop (`search.onChange`), a deeper chain or a nested destructuring is `forwardedRaw`. New report `forwardedOtherEvent`: a counting prop forwarded from another event (`onMouseEnter={(e) => onClick?.(e)}`). A local handler that only forwards a non-counting parameter is now `forwardedRaw` instead of `rawHandler`. `onScroll` counts on every component (a scroll area that forwards it is clean; `<Comp onScroll={raw} />` is now reported at the caller). An overflow container is satisfied by a seam or forwarded `onScroll`, or by `ix.untracked(mark, "passthrough", …)` when it renders an inner scroll container (overflow class or style) that is wired (new report `passthroughUnwired` otherwise). The overflow message names `ix.scroll(event, { anchor: "end" })` for bottom-anchored live content only when the project has `@stapel/analytics` 0.4.0 or later installed, else it advises `ix.untracked(mark, "overflow", {})`; `"stream"` still does not satisfy it.
  - `stapel-lint-ratchet`: a rule's message-id rename is a restatement (`SUBJECT_RENAMES` in `lib/ratchet.js`, versioned; this release: `interaction-through-seam` `rawHandler` → `forwardedRaw`). A plain check holds the re-keyed findings and says to run `--update` once; `--update` restates them without `--accept-new` (printed as `~ renamed`); the no-growth gate does not count them. A new finding with no stale twin is still new. The rename window is bounded: a finding on a line the change added (diff-aware runs and their no-growth gate) is never a rename, and the baseline now records `writtenBy` (the plugin version) and `renamesApplied` (additive to schema 2; absent means older than every rename), so a rename applies only until the first `--update` after the upgrade.

  Upgrading a consumer:

  1. Remove `settings.stapel.eventNames` when the app has an events catalog (`events.json` from `stapel-events gen`); keep only names the catalog lacks, if any (the ratchet names the redundant ones).
  2. Run `stapel-lint-ratchet --update` once to restate the findings re-keyed from `rawHandler` to `forwardedRaw`; no `--accept-new` or `--allow-growth` is needed. Expect new findings for members of object props forwarded as handlers, forwards from another event, unwired passthrough containers and hand-built declaration objects: fix them, or accept them explicitly.
  3. `ix.scroll(event, { anchor: "end" })` needs the `@stapel/analytics` release that ships it (0.4.0); until then the overflow message advises `ix.untracked(mark, "overflow", {})`.

## 0.21.0

### Minor Changes

- 3ac99b9: Lint ratchet hardening (review of the first `canon` + ratchet adoption).

  - `stapel-lint-ratchet --no-growth-vs <git-ref>` (env `STAPEL_LINT_NO_GROWTH_VS`): fails when the baseline's total, a rule's count or any key's count is higher than in the baseline at `<ref>` (`git show`), so neither `--update --accept-new` nor a hand edit can grow it unnoticed; a moved file is not growth; a ref without the file is the first adoption and passes. Growth passes only with `--allow-growth "<reason>"` (a flag, never an env var; a non-empty reason, printed). Hook: `--staged --no-growth-vs HEAD`; CI: `BASE="$(git merge-base origin/main HEAD)"; stapel-lint-ratchet --since "$BASE" --no-growth-vs "$BASE"`.
  - Finer, line-stable subjects, so a swap (one finding fixed, another of the same rule written in the same file) is a new finding: `interaction-through-seam` keys the element and the handler prop (`rawHandler:button|onClick`), `no-literal-testid` the id, `no-hardcoded-text` the normalised text, `no-raw-colors` the colour; every rule's `meta.subject` was reviewed (composite keys `a|b`; a value past 60 characters keeps its head plus a hash of the whole). The baseline `schema` is now `2`. A format-1 baseline still loads and is compared by `(rule, file)` totals until `--update` rewrites it to the new keys — without `--accept-new` when no `(rule, file)` total grows.
  - Modes: `--staged` (the hook) lints the INDEX blobs under their real paths, reads the staged baseline and diffs `git diff --cached`, so a violation staged and reverted on disk fails and an unstaged `--update` does not pass a stale staged baseline; a path list lints the working tree against `HEAD`; `--since <ref>` (CI) is a full run with the same diff gate against the merge base. `--staged` and a path list become a full run when the baseline file is staged or listed, a lintable file is deleted or renamed, a listed path is gone, or a file the baseline holds no longer exists; a list with no lintable file passes. `--update` with `--staged` / `--since` is a usage error.
  - Swaps (one finding fixed, another of the same key written, so the count holds): in the diff-aware modes the file's previous version is linted too, and a finding on an added line is new unless a finding of the same key sat on a removed line of the same hunk (greedy pairing by key; across hunks only when the whole reported element, whitespace-collapsed, is unchanged: the element moved). Touches, formatter re-wraps, renames and the other findings of a fixed line keep their findings; a finding the change accepted into the baseline is not a swap. `--allow-swap "<reason>"` (a flag only) lets swaps pass visibly, never a finding beyond the count. A full run cannot see a same-key swap.
  - `--update` restates the entries of a moved or renamed file (git rename detection first, else the same rule, subject and count under another path), printed as `~ moved`; entries of deleted files leave the baseline in any run; stale entries name the exact `--update` command and mark deleted files, in check and in `--update` output.
  - Warn-level `stapel/*` findings count as findings (the summary says how many), so lowering a rule to `warn` cannot take it out of the gate. Data-driven rules that found no data (`known-event`, `i18n-key-exists`, `valid-token-name`, `no-reserved-backend-route`, `no-raw-dimensions`, `no-string-paths`' catalog half) are named once as inert in the ratchet's output.
  - `canon` / `canonConfig` set every `stapel/*` rule they arm to `error` (the warn tiers of `strict`, such as `known-event`, are raised) and `linterOptions.reportUnusedDisableDirectives: "error"`.
  - `no-cyrillic-source`: messages and subjects name the script of the letter found (`Latin with diacritics` for `Ø`, `Cyrillic`, `Greek`, …); message ids are now `nonEnglishComment` / `nonEnglishIdentifier` (were `cyrillicComment` / `cyrillicIdentifier`). Option `allowIn` (literals only).
  - `no-hardcoded-text` option `allowIn: [{ files, declarations: ["NAME", …] }]`: exempts the literals of named top-level DATA declarations (object / array literals, `new Set` / `new Map`; never a function or component, nor a function or JSX inside the table) in matching files (a character-folding map; server strings the code compares against) without a whole-file override.

## 0.20.0

### Minor Changes

- 4049721: The UI interaction canon. New `configs.canon` / `canonConfig({ ui: "tailwind", manifest })`: `strict` (or the `tailwind` preset) plus the four owner rules at `error` — no hardcoded colour, no hardcoded string, English-only code and comments, and every user-reactive element through the interaction seam of `@stapel/analytics`. `recommended`, `strict` and `tailwind` keep their configuration.

  - `stapel/interaction-through-seam`: a counting handler must arrive through `ix`, `ix.handlers`, `ix.field`, `ix.flow`, `ix.untracked` (closed reasons `typing` / `stream` / `passthrough` / `overflow`) or `ix.scroll` — as an attribute, inside an object prop (`menu={{ onClick }}`, `onRow`, `rowSelection`, `pagination`), in an inline or same-file object spread, in `createElement` props, or given to a gesture / dnd / hotkey hook (read by its import). Links (`<a href>`, `<Link to>`) go through the seam too. Also reports `data-analytics` opt-outs, `addEventListener(<user event>)` and `el.onclick =` outside `listenerFiles` (none by default), scroll containers without `ix.scroll` (class strings and `clsx` objects), two handlers in one `ix` call, input or event reads in a props function (and a props function passed by name), a text field through `ix(…)`, and one act counted twice (two `ix` spreads, a form and its submit button, a caller's `ix` and the same file's leaf `ix`). `ix` is only the binding of `useInteraction()` (or `{ ix }` destructured from props). A forwarded parameter is exempt only when its own prop name counts at the caller (`onClick`, `onPress`, `onSubmit`, …): the act is counted where a non-parameter handler first meets JSX; a forwarded parameter of any other name (`action`, `select`, a leaf-only verb such as `onToggle`) is reported at the leaf (`forwardedRaw`), since its callers are never checked. `cloneElement` props are read like `createElement` props. Autofixes `onX={tracked(e, p, h)}` when that `ix` is in scope, never for typing / streams / scroll or over an explicit `data-testid`.
  - `stapel/no-literal-testid`: test ids come from the seam, with the wrapper pattern for components that drop a spread id; a same-file `const` literal counts as a literal.
  - `stapel/no-mock-import`: product code does not import from `fixtures/`, `mocks/`, `__mocks__/`, `seed/`, a module named `fixtures` / `mocks` / `seed` (`./fixtures.js`), `*.fixture.*`, `*.mock.*`; the `canon` mock globs cover those modules too.
  - `stapel/e2e-locator-by-id` (copy locators that act, page-level selector shortcuts, literal `getByTestId`, mouse coordinates; a later `getByTestId` in the chain acts instead) and `stapel/no-fixed-wait` (also `setTimeout` of `node:timers/promises`) for end-to-end files, Playwright's default `tests/` included.
  - `no-hardcoded-text`: letters of every script count (a non-Latin JSX text node was never reported); options `nonAscii` and `textPositions: "extended"` (in a text position the technical-literal exemption does not apply, short capitalised words count, copy keys of objects in JSX attributes are text positions, `subTitle`); a literal reaches a text position only through rendered slots (`?:` branches, the right of `&&` / `||` / `??`, `+`, templates), never as a comparison operand, a `?:` test, a `case` test, the object of a member call or a non-sink call argument.
  - `no-raw-colors` option `anywhere` (a literal that is a colour, in any position; canvas `fillStyle` / `strokeStyle` / `shadowColor` with named colours too); `no-cyrillic-source` options `scripts: "non-latin" | "english"` and `literals` (object keys, i18n keys and the non-English default texts in an i18n call's other arguments, event declarations); `event-literal-meta` option `seam` (`defineMark`, direct calls only, reserved `kind`, no props on a mark).
  - `canon` resource globs (`i18n/`, `locales/`, `scenarios/`) switch the text rules off only for data files (`.ts`, `.js`, `.json`, …); a `.tsx` / `.jsx` component there is product code.
  - Path scopes of the rules (`listenerFiles`, the e2e scope, test paths) are matched against the path relative to the ESLint working directory, never the absolute filename.
  - bin `stapel-lint-ratchet`: runs ESLint with the project's config and holds `stapel/*` findings to a counted `lint-baseline.json` that can only shrink: keys `(rule, file, subject)` with the subject from rule data and the file relative to the baseline; findings silenced by `eslint-disable` held in a `suppressed` bucket; `--update` only shrinks (growing takes `--accept-new`); a Playwright project whose e2e rules saw no file fails.
  - Canon follow-ups (review of the preset): `no-mock-import` reports `seed` only as a directory (`./lib/seed`, a PRNG seed, is product code, and the `canon` mock globs no longer exempt a module named `seed`); a dynamic `import()` inside a development-only guard (`if (import.meta.env.DEV)`, the global `process.env.NODE_ENV !== "production"`, `import.meta.env.MODE === "development"` only — a `--mode staging` build is a production build —, negations, `&&` / `||` / `?:`, the `else` of a production test) is the mock-worker bootstrap and is not reported; option `allow` (globs against the source; an entry matching every source is refused); a bare package named `mocks` / `fixtures` stays reported. `no-hardcoded-text` with `textPositions: "extended"` reports an English default text of an i18n call (`t("k", "…")`, `defaultValue` and its i18next plural forms, `defaultMessage`; message `i18nDefault`) — non-English defaults stay rule 3's. `interaction-through-seam` resolves the same-file leaf component by the binding in scope, so a nested local component shadowing a top-level one gets no credit from it.

## 0.19.0

### Minor Changes

- 85b239a: `stapel/interaction-needs-event` extends the "interactive element needs an analytics event" rule from clicks to every user interaction: drag and drop, swipe/pan/pinch gestures, selection-control changes (antd, native and the fleet's own callbacks), key actions, scroll-driven actions and hook-style gesture/dnd/hotkey APIs, driven by a data table (`lib/interactions.js`) with a documented exclusion line (streams, typing, dismissals, state reports). `stapel/clickable-needs-event` stays as a deprecated alias pinned to its original click family. `recommended` warns on the added kinds, `strict` errors.

  `@stapel/analytics`: `tracked()` / `trackedSubmit()` accept `props` as a function of the handler's arguments, so a drop target, swipe direction or changed value can ride on the event.

## 0.18.0

### Minor Changes

- 17dbf1c: `tailwind-token-classes` follows object-literal class maps: member chains (`theme.tone[kind].bg`) resolve through `as const`, `satisfies`, `!` and parentheses, and a map declared under a class-map name (`toneClasses`, `TONE_CLASSES`, `*ClassNames`, `*ClassName`) is graded where it is declared. A project with off-token values in such maps gets new reports. The limits that remain are listed in the rule doc.

## 0.17.0

### Minor Changes

- 62e2d9e: New rule `stapel/tailwind-token-classes`: Tailwind class strings (JSX
  `className`/`class`/`*ClassName`/`classNames`, `cn`/`clsx`/`cx`/`classnames`/
  `twMerge`/`twJoin`/`cva`/`tv` arguments, through conditionals, arrays, objects,
  templates and same-file constants) are graded against the host's
  `tokens.manifest.json`: stock palette colours, unknown roles, arbitrary colours,
  undeclared variables and off-theme radius/font-size/shadow are errors, behind
  any variant chain, `!` or `/alpha`. A missing or empty manifest is an error on
  every file. New flat-config preset `configs.tailwind` (and
  `tailwindConfig({ manifest })`): `strict` plus the new rule, `no-raw-colors`
  handing class strings over, antd-only rules off.

  `no-raw-colors`: arbitrary colours behind variant and `!` prefixes,
  `oklch()`/`oklab()`/`lab()`/`lch()`/`hwb()`/`color()`, and colour-valued JSX
  attributes (SVG `fill`/`stroke`/`stopColor`/`floodColor`, `*Color` props) in
  every file outside the default skins. New options `classNames` and
  `jsxColorAttributes`.

  Stylelint `stapel/color-tokens-only` now reads the token manifest (option
  `manifest`, default `src/stapel-tokens/tokens.manifest.json`; unusable manifest
  = error): accepts the variables the generator declares (`--stapel-<role>`,
  `--color-<role>`), grades `@apply`, sees inside `@theme`/`@utility`, covers the
  Color 4 functions and named colours inside shorthands, exempts generated token
  files by their marker, and its messages name a variable that exists
  (`var(--stapel-<role>)`). One-line host config:
  `export default { extends: ["@stapel/eslint-plugin/stylelint/preset"] }`.

  Fix: the preset's raw-ramp carve-out no longer matches `*.json`, which made
  ESLint parse a host's `stapel.theme.json` as JavaScript.

  `stapel/tailwind-token-classes` grades the token theme's composites: unknown
  `type-<x>` / `surface-<x>`, arbitrary or unknown `blur-*` / `backdrop-blur-*`,
  and — once the theme defines type roles — arbitrary `tracking-[…]` /
  `leading-[…]` / `font-[…]` and the stock tracking/leading steps. A scale is
  graded only when the manifest defines it. Option `scales` also takes per-scale
  switches `{ radius, fontSize, shadow, blur, type, surface }` (stylelint's
  `color-tokens-only` too). In the `tailwind` preset `valid-token-name` reads the
  host token manifest, so host roles in `var(--stapel-…)` are known names and a
  typo of one is reported.

  `no-hardcoded-theme-mode` messages name `useThemeMode` from `@stapel/core/dom`,
  its home now (`@stapel/tokens-antd/skin` still re-exports it for antd skins).

### Patch Changes

- Updated dependencies [62e2d9e]
  - @stapel/tokens@0.9.0

## 0.16.0

### Minor Changes

- 8bbe225: `stapel/no-inert-typography-override`: a CSS rule that cannot win is a rule that did not ship.

  Four times in one wave a pair's own static stylesheet set a typography declaration at (0,1,0) and it never applied — the class on the element, the rule in the sheet, and the computed style antd's:

  ```ts
  // listings-react 0.36.0, as it shipped
  `.${CARD_PRICE_CLASS}{font-size:var(--stapel-font-size-md)}`;
  ```

  antd generates a per-theme class for Typography (`.css-wgezi7`) carrying its own font ladder and injects it into `<head>` **at runtime**, after the package's static sheet, at the same (0,1,0). Equal specificity, so order decides, and antd's is second. On a heading it is worse: antd's `h1:where(.css-x).ant-typography` is (0,1,1) and wins outright at any load order. Measured on a live stand for the card price — class on the element, container 1062px, the `@container` rule in the sheet, computed size still antd's 16px — and again for 0.30.5's title clamp, where a host sheet's `display:block` on the same testids took 60 titles' `-webkit-line-clamp` out of effect.

  `@container` and `@media` wrappers add **no** specificity, so the rule grades what is inside one exactly as if it were flat. The bar is (0,2,0) — two class-level components, which doubling the last compound buys — and a declaration carrying `!important` is never reported.

  It grades **the selector shape that ships**, never how it is built. `.${clampClass(lines)}.${clampClass(lines)}` reads as (0,2,0) without resolving `clampClass`, which is the point: the per-package test this replaces asserted the literal template that builds a doubled selector, and broke on a refactor that parameterised the builder and changed no emitted byte.

  ESLint and not stylelint because `find packages -name '*.css'` finds three generated token emissions and a Ladle theme — every pair's sheet is a string assembled in a `.ts` module, which is where the rule reads it (a hand-written CSS reader over template literals and `+` concatenations, resolving same-file `const` selectors).

  The ladder is short on purpose — `font-*`, `line-height`, `letter-spacing`, `word-spacing`, `text-transform`, `text-overflow`, `-webkit-line-clamp`/`line-clamp`/`-webkit-box-orient`. `color` and `text-decoration` are out: a link wrapper's `color:inherit;text-decoration:none` at (0,1,0) is correct code, and listing them would have reported `cardTargetCss()` on the very commit that fixed it. Add them per-package with `properties`.

  **`warn` in `recommended`, `error` in `strict`.** The fleet sweep over every `packages/*/src` (2026-09-16, only this rule armed) reports four hits in two packages, left for their owners: `listings-react`'s `detailGallery.ts` — **real**, the lightbox counter class is on an `<antd Typography.Text>` — plus `cardGallery.ts` and `condensedBar.ts` on plain spans, and `search-react`'s `LocationSummaryLine.tsx`, whose label sits inside an antd Button.

  24 tests transcribe the four production sites and the code that fixed each; the rule header and [its docs page](https://github.com/usestapel/stapel-react/blob/main/packages/eslint-plugin/docs/rules/no-inert-typography-override.md) carry the ladder and the table of what it provably cannot see — starting with which element the class lands on.

### Patch Changes

- d89a0b6: `stapel/no-pinned-corpus-fact`: a flush buffer is not a corpus fact.

  0.15.0's sweep reported five `pinnedCount` hits across a client fleet's walkers, and all five were the same false positive:

  ```js
  let chunk = [];
  for (const y of offsets) {
    chunk.push({ at: y, b64: await band() });
    if (chunk.length === 24) {
      foreign.push(...(await scanFrames(chunk)));
      chunk = [];
    }
  }
  ```

  24 is the batch size this code chose. Nothing reseeds it, and it cannot go stale — the shape is "send every N and start again", and the buffer is emptied in the branch the comparison guards. Telling its author to "resolve it from the corpus at run time" is nonsense, and a rule whose entire live output on its first run is nonsense is a rule that gets switched off before it ever catches the thing it was written for.

  The rule now stays silent when the counted binding is emptied — `name = []` or `name.splice(0)` — inside the branch its own comparison guards, searched no further than the enclosing function. A count compared against a literal and then _not_ reset is still reported, which is the `finalCount === 390` shape the rule exists for.

  The corrected sweep over the same 799 files: **211 hits, 181 pinned ids and 30 pinned env defaults, and zero pinned counts.** Zero is the honest number rather than a weak one — the count defect was repaired in the probe that had it before this rule existed, so the rule stands as the net under that repair rather than as a finding about today.

  Two tests pin the carve-out (the `= []` form and the `splice(0)` form) and the rule header and docs page carry the reasoning.

## 0.15.0

### Minor Changes

- 8a59ca7: Two new rules: a skin may not write a colour down, and a probe may not pin a fact about somebody else's corpus.

  **`stapel/no-skin-color-literal`** — `warn` in `recommended` on `**/src/default/**`, `error` in `strict`.

  `@stapel/video-react` 0.3.6 drew the in-call screen on a white sheet under the dark theme's light text: **1.09:1 on every line**, measured on the stand at 1440 and 390. Its 0.3.7 fix shipped a gate with it whose first half is a line-by-line grep of that package's own `src/default/**` for a colour literal. This rule is that grep for the other twenty-eight packages.

  Read the rule header before trusting a green run: **the 0.3.6 defect was not a literal.** It was `token.colorBgContainer` read _above_ the component's own `<SkinTheme>`, which in a host that themes through `data-theme` alone is antd's ambient default. This rule would have stayed silent on it. The theme-owner half of that seam is `no-hardcoded-theme-mode` / `no-local-skin-theme`; the render-time half is a test that renders under both modes and asserts the fills move. What this rule closes is the other door into the same room, and the one the fleet walks through more often.

  Four surfaces, two of which `stapel/no-raw-colors` — already at `error` fleet-wide — structurally cannot see: a **CSS string built by concatenation** (`cardGallery.ts` / `detailGallery.ts` assemble their stylesheets without a `css` tag) and a **colour-named JSX attribute** (`QrCanvas.tsx` has carried `color="#000000" bgColor="#ffffff"` through that rule the whole time). Inside a style object the key no longer gates hex, so `filter: "drop-shadow(0 0 2px #000)"` and `backgroundImage: "linear-gradient(#fff,#000)"` are caught too; identifiers resolve through one same-file `const` hop, so moving the hex into a tidy name does not launder it. Reports land on the line the colour is on, not on the line a hundred-line template opens.

  antd's thirteen preset palette keys are exempt **on a JSX colour prop only**: `<Tag color="green">` is generated from the active theme's seed and moves with the mode, and six of the first sweep's hits were exactly that. In a style object `background: "green"` is raw CSS and stays reported, as do `white` / `black` / `gray` / `silver` everywhere — the family the dark theme actually gets wrong.

  A deliberate, theme-independent colour is marked rather than disabled: `// stapel-color-literal: <why>` on the enclosing statement, covering everything inside it, with a reason of at least 8 characters — a reasonless marker is itself reported, alongside the colour. There is an escape because the alternative is already visible in the fleet: `attributes-react` split a gradient into a `MULTICOLOR_STOPS` constant purely so a key named `multicolor` would stop reading as a colour property to `no-raw-colors`. A rule with no honest escape gets routed around, and the route is invisible.

  **Sweep: 406 skin files, six hits in four packages**, and every one already carries prose saying why it is deliberate — a QR code's camera contrast (`auth-react`, 3 sites), a scrim over an arbitrary photograph (`listings-react`, 2), a `var()` fallback (`attributes-react`, 1). `warn` is the sweep's verdict, not caution: an `error` turns four packages red before their owners have added six marker comments. Promote by moving one line into the `strict` block. Silent by design on `attributes-react`'s eighteen-shade colour vocabulary and `search-react`'s swatches: those are data drawn as colour, and the paint reaches the DOM as a variable.

  **`stapel/no-pinned-corpus-fact`** — `error` in `recommended`, on `deploy/probes/**`, `**/probes/**`, `**/e2e/**`, `**/walkers/**`, `*.probe.*`, `*.e2e.*`. Self-scoped in the rule as well as in the preset. This repository has no probe paths, so it arms nothing here and cannot turn anything red; it ships for the fleets that do.

  Two probes broke in one week on the same class. One asserted `finalCount === 390` — true on the day it was typed, and after the next reseed it reported failure on runs where cleanup had worked perfectly. The other pinned `PHONE_LISTING=1345`, a listing a reseed later deleted; because a SPA answers **200 for any `/l/<id>`**, the probe never noticed it was measuring a page about nothing and walked on through every assertion that followed.

  Three shapes, chosen for precision over recall, because a rule that cries about every number in a probe gets switched off: an **equality** between a count-shaped expression and a literal ≥ 10 (relational bounds, `=== 0` and `=== 1` are silent — a bound survives a reseed, and "cleanup left nothing" is a claim about behaviour); an **id-shaped literal as a whole path segment** of a url, or as an `*id*=` query value (three or more digits, or a uuid — so `?limit=500`, `?page=2`, a 1440 viewport and a 60000 timeout are all invisible); and an **env fallback to an id** whose binding is interpolated into a url in the same file, which is what keeps `process.env.PORT || "3000"` quiet.

  **Sweep: 799 probe and walker files in one client fleet, 216 hits** — 181 pinned ids, 30 pinned env defaults, 5 pinned counts. Twelve listing ids and four user uuids account for nearly all of them, the same four repeating across dozens of walkers. Two false-positive families were found by that sweep and closed before it was reported: a scratch directory whose name is a uuid is a filesystem path, not a corpus id; and a sentinel written down precisely so the probe can watch the service answer "no such thing" (`/l/9999999`, a uuid of one repeated character per group) is not a row any reseed can delete.

  Both rules carry a docs page with the worked example, the exact detection boundary and an explicit list of what the rule provably cannot catch.

## 0.14.0

### Minor Changes

- e455a93: New rule `stapel/no-self-measuring-ref`: a measurement must not decide the size of the thing it measures.

  `@stapel/video-react` 0.3.6's `<IncomingCallOverlay>` chose full-screen or card from `useNarrow()` with the observed ref on the dialog whose own width that choice sets. 1440 says card, the card is 360, 360 says full-screen, full-screen is 1440 — no fixed point. The overlay flipped arm on every animation frame and React rebuilt the subtree each time, so a pointer press and its release landed on two different DOM nodes and never became a `click`: the accept button was unpressable, no `POST /calls/<id>/accept` was ever issued, and every desktop call rang until it timed out as missed. At 390 the full-screen arm measures 390, which is still narrow, so the phone sat on the one stable arm — which is why the defect was invisible on the width everyone tested.

  The rule reports, in one function body, a measuring hook's ref attached to an element whose own width that same measurement decides: a width-affecting style property read off the answer, a whole `style={measured ? A : B}` whose arms differ in a width-affecting property, a `className` chosen by the answer, or the element being rendered only inside a branch taken on it. Both call shapes are recognised (the hook hands back a ref, or the hook takes one), and the measured value is followed through a `const` alias chain of any depth — without which it would have missed this very defect, since the ring binds `narrow` under an alias and the style reads a later `const`.

  "Width-affecting" is an allowlist, not a denylist of safe properties: `CallPanel`'s `width: "100%"` frame with `aspectRatio: narrow ? "3 / 4" : "16 / 9"` is legitimate and stays silent, because an aspect ratio on a width-pinned box moves only the height. The `className` case is the one deliberate over-approximation, since the stylesheet is not visible from the AST.

  Swept over every `packages/*/src` in this repo with only this rule enabled. Three passes: the first two found false positives in the rule (a ref attached in several return arms is not a branch defect — React keeps the node at the same tree position; and `display: block` → `flex` is two block-level boxes, not a width change), both fixed and pinned as valid cases from the real `SkinDataTable` source. The third pass reports one hit, and it is real: `tokens-antd/src/skin/pane.tsx` picks `paddingInline` from the measurement on a `box-sizing: border-box; width: 100%` element, while `useElementWidth` commits the CONTENT-box width — so a `<Pane measure="wide">` whose border-box width is 800–816 CSS px oscillates every animation frame. Left for that package's owner; the docs page carries the arithmetic.

  Ships at `warn` in `recommended` and `error` in `strict` — the level is the sweep's, not caution: an `error` would turn the fleet's most widely used layout primitive red before its owner has seen the finding. The docs page (`docs/rules/no-self-measuring-ref.md`) carries the worked before/after and an explicit table of what the rule provably cannot catch — cross-file refs, constant classes whose CSS varies, shrink-to-fit boxes, opaque `style={f(x)}`, an ancestor's size, merged refs, and the height twin. A clean run is not evidence that a component's measurement is sound; the component's own test is.

## 0.13.3

### Patch Changes

- 802440f: `stapel/no-raw-storage`: `**/core/src/session.{ts,js}` joins `STORAGE_ALLOWED`.

  The file was already the named exception for `no-adhoc-401` — it is where the
  single-flight refresh lives — and carried an inline `eslint-disable` for this
  rule on top. The reason is structural, not local: `SessionManager` is what
  `createRepository` is BUILT ON, so it cannot persist through it, and its one
  raw read is the cross-reload refresh-handoff marker (per-tab, readable
  synchronously at construction, deliberately not wiped at logout — the opposite
  kind of value from the one §43.4 guards). A structural exception belongs in
  the preset, where anyone reading it can see it, not in a paragraph at a line
  only the file's next reader will find.

## 0.13.2

### Patch Changes

- 9b489ef: `page-gutter` — the first scale role whose value changes with the viewport.

  How far a page's content sits from the edge of the window cannot be one
  number (24px on a 390px phone is a tenth of the screen spent on nothing) and
  must not be each component's own guess, which is what it was: a shell, a
  category page and a search page each picked a spacing step, and a page
  composed of the three had three different left edges down one window.

  The generator gains a `scales.responsive` section — roles authored as SPACING
  STEP names (so they stay on the scale a theme retunes in one place) with one
  value per breakpoint. It emits mobile-first: the narrowest value in the base
  `:root` block, then one `@media (min-width: …)` arm per wider breakpoint,
  outside the light/dark pair because a gutter is not a colour. `page-gutter`
  ships as phone `space-1` / tablet `space-2` / desktop `space-5`, reachable as
  `var(--stapel-page-gutter)`, `cssVar("page-gutter")` and the new `responsive`
  export.

  `@stapel/eslint-plugin`: `stapel/valid-token-name` reads the responsive roles
  off the token manifest instead of calling `cssVar("page-gutter")` an unknown
  colour role — a responsive role is the one scale namespace with no prefix on
  the wire, and the skip list stays data-driven rather than hardcoded.

- Updated dependencies [9b489ef]
  - @stapel/tokens@0.8.0

## 0.13.1

### Patch Changes

- Updated dependencies [3a1759b]
  - @stapel/tokens@0.7.0

## 0.13.0

### Minor Changes

- 97185d1: `no-hardcoded-theme-mode` now flags a literal `mode`/`themeMode`/`colorMode`
  JSX attribute in any source file, not only prop defaults inside default skins.

  The rule scanned two grids — `src/default/**`, and only the declaration shapes
  (`mode = "light"`, `?? "dark"`, `toAntdTheme("light")`, `resolveThemeMode()`) —
  and a storefront pinned `mode="light"` on its shell, in a host app, outside
  both. Both brands' token files carried a dark block, the shell followed
  `data-theme` correctly, and the deployment still had no way to reach dark. A
  skin that reads the document and a call site that overrides it with a literal
  render exactly the same wrong page, so the guardrail no longer stops at the
  library boundary.

  - New report `literalJsxMode`, on `<Shell mode="light"/>` and `mode={"dark"}`,
    in EVERY file. `themeMode` and `colorMode` are covered; antd's own
    `theme="dark"` deliberately is not — same word, vendor meaning, and a rule
    that flagged it would be switched off in every file that renders chrome.
    Tune the list with `jsxModeAttributes`.
  - Demos (`**/demo/**`, `*.demo.*`), stories and test paths are exempt: pinning
    both sides is what those files are for. The carve-out lives in the RULE, not
    only in the preset, so a consumer with its own config gets the same answer.
  - The declaration checks are unchanged, and still scoped to `src/default/**`.

## 0.12.1

### Patch Changes

- Updated dependencies [042a088]
  - @stapel/tokens@0.6.0

## 0.12.0

### Minor Changes

- db67604: `stapel/no-bare-dialog` fires where a team's dialogs are actually written.

  The rule returned an empty visitor for any file outside a package's
  `src/default/**` tree, so it was inert in exactly the repos that need it: a
  file at `src/__gatecheck.tsx` in a product repo, containing a bare antd
  `<Modal>`, linted clean. The §83 doctrine — on mobile every dialog is a bottom
  sheet, modals are tablet-and-up — was therefore enforced only where the
  libraries live and already comply, and never where a product team writes its
  own dialogs. The owner has reported the mobile experience twice; a green gate
  that cannot fire reads as coverage of a doctrine nobody was enforcing.

  - **New `scope` option.** `"all"` (the default) reads every file; `"default-skin"`
    is the pre-0.12.0 behaviour, `src/default/**` only, for a consumer that wants
    the wall on the skins and nothing outside them.
  - **Severity, not scope, is what keeps it adoptable.** `recommended` arms the
    rule fleet-wide at `warn` and keeps `src/default/**` at `error` — a worklist
    outside the skins, the same shape the doctrine tier shipped in, so upgrading
    the plugin hands a repo its list rather than a wall. `strict` makes the whole
    surface an error: that is what a product repo arms to make the doctrine a
    gate.
  - **The exemptions are stated now, not implied by a directory shape.**
    `allowNavigationDrawer` (a shell's menu drawer is navigation, not a dialog)
    is unchanged; test and fixture paths are carved out in the rule itself, so a
    consumer who never spreads the preset agrees with it; and
    `@stapel/tokens-antd/skin` — the substrate that BUILDS `SkinDialog` out of
    antd's `Modal` and `Drawer` — is carved out by path in both presets, the same
    way `no-raw-fetch` is carved out in the api layer.

  The rule also stops carrying its own copy of the default-skin path test and
  uses `lib/jsx.js`'s `isDefaultSkin`, like its seven sibling skin-tier rules.

## 0.11.0

### Minor Changes

- 350f61f: Doctrine tier: nine new rules, one extended, and a `strict` preset.

  The design rulings the fleet kept re-taking by hand are now stated mechanically.
  New rules: `no-tooltip-in-skin` (touch has no hover, and a disabled antd Button
  never fires the events a tooltip needs), `icon-button-needs-label` (its other
  half — removing the hover without adding a name leaves the control unnamed),
  `no-hardcoded-theme-mode` and `no-local-skin-theme` (CF-1: three `mode = "light"`
  defaults rendered light inputs under `data-theme="dark"`, and nine pairs carry a
  copy of the same `theme.tsx`, so the fix has to land nine times),
  `no-raw-dimensions` (**autofixable** — `padding: 16` → `spacing[4]`, import
  written too — the px twin of `no-raw-colors`), `i18n-locale-parity` (missing
  locale files and untranslated copies, anchored on each pair's `src/i18n/keys.ts`
  so it runs with zero per-pair wiring), `no-adhoc-socket` (one socket client for
  the fleet; the TS twin of core's RT001-RT003), `no-silent-slot` (an unfilled slot
  renders a hole, and a hole looks like a finished page), and `no-boolean-disabled`
  (a grey button with no reason — heuristic, with its limits documented in the
  rule header). `no-bare-dialog` gains the confirm surface (`Popconfirm` →
  `SkinConfirm`).

  Wiring: the tier ships at **`warn`** in `recommended` — a worklist, so `eslint .`
  stays green while the pairs migrate — and at **`error`** in the new
  `strict` preset, which a pair opts into once its migration has landed. `strict`
  is built by appending to `recommended`, so the two cannot disagree about a
  carve-out. Two lines marked `← WAVE-B SWITCH` in `index.js` flip the tier to
  `error` and enable the confirm surface when the wave is done.

- 95e8eec: New rule `stapel/no-bare-dialog`, on in `recommended`: inside a package's
  `src/default` tree, `Modal` and `Drawer` are not importable from antd.

  The dialog surface is a fleet rule now (`@stapel/tokens-antd/skin`'s
  `SkinDialog` — a bottom sheet on a phone, a modal above the tablet
  breakpoint), and this is what stops the twelfth dialog from being hand-rolled
  the old way. Deliberately narrow: a host app's dialogs are the host's
  business, a pair's headless layer renders no chrome, and a `Drawer` used as
  NAVIGATION is not a dialog — the shell's menus are named in the preset's
  `allowNavigationDrawer` option rather than disabled inline. A rule that fired
  everywhere would be switched off everywhere.

### Patch Changes

- 308e3d6: New autofixable rule `stapel/antd-alert-title`: antd 6 renamed `<Alert message>` to `<Alert title>`

  A prop a major version stops reading does not fail loudly — it renders an alert
  with no heading, on the one component whose entire job is to be read. Every site
  is a rename, so the rule ships autofixable and at `error` in `recommended`: it
  states no doctrine and has no migration to sequence, which is why it does not
  join the warn-level worklist tier.

  It fires only on an `Alert` imported from antd in the same file (named, aliased,
  or through a namespace import), so a local or design-system `Alert` that still
  takes `message` is untouched. An element that already passes `title` is reported
  WITHOUT a fix — renaming would pass the same prop twice and let source order
  pick the heading.

- 308e3d6: `no-raw-dimensions` autofix imports from the module the file is allowed to depend on

  Inside `src/default/**` the fix now writes `from "@stapel/tokens-antd"` (which
  re-exports `spacing`/`radii`/`fontSize`/`cssVar`/`breakpoints` for exactly this
  reason), so a pair's only design-system dependency stays the antd bridge it
  already declares. Outside a default skin the fix keeps writing
  `from "@stapel/tokens"` — there is no antd leg to route through.

  This closes a real hole rather than a stylistic one: the fix wrote a bare
  `@stapel/tokens` import into 274 sites across twenty pairs, and not one of those
  pairs DECLARES that package — it resolved only because the consumer's tree
  happened to hoist. A binding the file already imports from either module is not
  imported a second time (a duplicate declaration is a syntax error, produced by
  an autofix); an existing import of the target module is extended in place.

## 0.10.0

### Minor Changes

- 9d42cad: `stapel/i18n-key-exists` resolves the forms a real call site takes instead of
  skipping them.

  Every branch of a literal ternary is checked; a plural family via
  `tPlural("…")` is checked as `<key>.other` (`options.pluralFunctionNames`);
  a template key `` t(`a.b.${x}`) `` is checked by its static head, so a
  renamed or deleted family under that head is caught. A key built from a
  variable cannot be resolved and is ignored by default, because reporting it
  would be a guess; `options.dynamicKeys: "report"` surfaces those under their
  own `dynamicKey` message. `options.requireRegistry: true` makes the rule fail
  when no catalogue is configured — without it a mis-wired project got a silent
  no-op that read exactly like a passing gate. Defaults unchanged.

## 0.9.0

### Minor Changes

- 400f9e6: The absence of a result is no longer spelled the same way as a result.

  `LoadState<T>` puts the data BEHIND a discriminant (`loading` | `ready` with
  `data` | `failed` with `error`), `loadStateFromQuery(query)` adapts a TanStack
  result into it, and `matchList` renders one with FOUR required arms — loading,
  failed, empty, ready — so "there is nothing here" cannot share a branch with
  "we could not find out". `matchLoad`, `mapLoad`, `bothLoaded`, the three
  guards and the deliberately-unpleasant `loadedRowsOrEmpty` escape hatch ship
  alongside.

  `loadStateFromQuery` reads `query.status` and not `query.isLoading`, which is
  its own bug fix: `isLoading` is `isPending && isFetching`, so it is FALSE for
  a query that has not been enabled yet, and every session-ready-gated list hook
  in this fleet therefore reported "not loading, no error, zero rows" for the
  whole session bootstrap.

  `ActionAvailability` closes the other half: a control that is switched off
  states its reason. `actionBlocked(code)`, `actionBlockedByFailure(error)`,
  `requireLoaded(state, …)`, `firstBlock(…)` and the `useActionGate` hook, which
  returns `{disabled, reason, detail}` — flat strings a skin renders as TEXT
  beside the control, because a disabled button receives no pointer events and a
  tooltip on one is a reason nobody can read. There is no way to spell "blocked,
  reason unknown": the union has no such member. Core's i18n floor gains
  `stapel.action.blocked.loading` and `stapel.action.blocked.load_failed` in en
  and ru, worded to say that WE failed to load something — never that the thing
  is absent, and never blaming the person.

  `@stapel/eslint-plugin` gains `stapel/no-flattened-load-state`, on at `error`
  in the recommended preset: `query.data ?? []`, `x.data?.y ?? []`, `data || {}`
  and friends are the line that manufactures the lie, and it is now a lint error
  everywhere outside the api/transport layer.

  Why: on 2026-08-09 a backend route was mounted one path segment too deep, the
  workspace-list endpoint answered 404 to every request, and the frontend
  rendered "you have no workspaces" and greyed out the upload button with no
  explanation — for hours, with the failure visible in the network tab the whole
  time. The distinction was available (the bag carried `isError` beside the
  array) and every skin flattened it anyway, because the array was reachable
  without mentioning the error. So this ships as a type and a lint rule rather
  than a convention.

## 0.8.0

### Minor Changes

- `recommended`: `no-cyrillic-source` and `no-mixed-script-word` now run on test files

  0.7.0 switched both rules off for every test-file glob (`*.test.*`, `*.spec.*`,
  `test/`, `tests/`, `__tests__/`, `__mocks__/`, `fixtures/`, `*.fixture.*`) so
  that this plugin's own rule fixtures — which must contain Cyrillic and
  homoglyph words — would lint clean. The cost was a blanket exemption every
  consumer inherited on exactly the files where the English-only canon leaks
  hardest: one downstream sweep reported 5603 → 0 violations and still had 15
  live hits sitting in a single `.test.ts` the gate was skipping. The Python half
  of the same canon (`stapel-tools` R010/R011) deliberately runs ON test files
  for that reason — Russian identifiers were thickest there, and pytest prints
  those names. The two halves now agree.

  The plugin's own fixture problem is solved locally instead, in the two files
  that have it, with a scoped `eslint-disable … -- reason`. Nothing ships to
  consumers.

  **This can newly fail your lint.** Consumers' test files are now covered.
  Expect Cyrillic comments, JSDoc, and identifiers in tests to report; string
  literals remain exempt, so Russian i18n copy and fixture content still pass
  untouched. If the burn-down is large, baseline it (a file-scoped
  `eslint-disable` with a ticket in the reason) rather than reinstating a glob —
  a glob is how this was missed the first time.

## 0.7.0

### Minor Changes

- 4daca60: Two new rules, wired into `recommended`: **`stapel/no-cyrillic-source`** and
  **`stapel/no-mixed-script-word`** — the frontend half of the fleet-wide
  English-only source canon (owner ruling 2026-08-09; the Python-side check
  lives in stapel-tools). Source is English-only across the fleet:
  identifiers, comments, JSDoc, developer-facing log strings, commit messages.
  Russian UI copy inside translation catalogs is NOT affected.

  `no-cyrillic-source` flags Cyrillic in a comment, a JSDoc block, or an
  identifier (variable/function/class/type/property name). It deliberately
  never looks at plain string literals — i18n catalog values, fixtures, and
  sample content are the legitimate case — which is the whole design: because
  string literals are exempt, the rule needs no path allowlist, and a rule
  with no allowlist is one nobody learns to silence wholesale. Reports land on
  the line the Cyrillic actually sits on (never collapsed onto a block
  comment's or file-leading JSDoc's opening line), so a suppression directive
  placed before it has somewhere to attach.

  `no-mixed-script-word` is the literal-scanning counterpart: it DOES look
  inside string and template literals, because no legitimate text mixes
  scripts mid-word. It catches the homoglyph shape a plain Cyrillic-presence
  check misses — `miттudei` (Latin у vs Cyrillic и/т), `Q12а` (Latin Q,
  Cyrillic а) — while staying silent on pure-Cyrillic i18n text. It scans the
  _parsed_ value of string/template literals (so a `\n` escape can't glue onto
  a following Cyrillic run and misread as a mixed word), skips regex literals
  outright (`\b`, `[a-zА-Я]` are pattern syntax, not prose), and applies a
  4-character floor so an adjacent regex-range-boundary pair like `zА` stays
  silent while `dataдата` still fires.

  Both rules are off only in tests (their own fixtures deliberately contain
  Cyrillic/homoglyph words); everywhere else, including i18n catalog files,
  they stay on — the exemption is for the translated _copy_, not for comments,
  identifiers, or homoglyphs living alongside it.

## 0.6.0

### Minor Changes

- 75f5d5f: New rule **`stapel/no-raw-error-shape`**, wired into `recommended` (direct
  precedent: `no-raw-fetch` — "raw access is forbidden, go through the layer").

  Bans, outside the transport/error layer:

  - `as`-casting a caught value (`catch (e) { … e as StapelApiError … }`, and
    the same on a `.catch((e) => …)` parameter);
  - casting anything to a hand-written error shape (`{ status?: number }`,
    `{ localizable_error?: string }`, …) — this catches the defect even where
    the value is not catch-bound, e.g. a `retry(failureCount, error)` predicate;
  - reading `.status` / `.code` / `.localizable_error` off an un-narrowed
    caught value.

  Narrowing is accepted only through `instanceof StapelApiError` or an
  **imported** predicate (`isStapelApiError`, `hasErrorCode`, a named
  `errorCodePredicate(…)` export) — via `if`, `? :`, `&&`, or an early-exit
  `if (!guard) return/throw`.

  Why: a thrown value has two dialects — `StapelApiError` (has `.status`) and
  the raw `{localizable_error, error, params}` envelope (has none) — so
  `(e as { status?: number })?.status === 404` is dead code against the second
  one, and the cast is what hides it. In production this told users "the AI
  found nothing" about a meeting nobody had analysed.

  Scoped by path, deliberately: **off** in `**/api/**`, `*client.*`, `errors.*`,
  `error-layer/**` (somebody must touch the raw shape to fold it — that is the
  layer's job), off in Node-side `scripts/**`, `bin/**`, `*.config.*` (there
  `e.code` is an errno, not an envelope), and off in tests/fixtures. An unscoped
  version would just get blanket-disabled, and then it guards nothing. Tune with
  `options.properties` / `options.errorClasses`.

  Consumers on `recommended` may see new errors on existing code — that is the
  point; each one is a state discrimination that cannot fire in production.

## 0.5.1

### Patch Changes

- 8c4f9c2: `stapel/no-adhoc-401`: the carve-out now covers `auth-react`'s
  `model/session.ts` alongside core's `client.ts`/`session.ts`.

  That file is the authenticating module's `doRefresh` — the other half of the
  same seam, not a bypass of it. Somebody has to read the status code the
  refresh endpoint answered with and decide what it means (revoked vs expired
  vs "the backend simply isn't there") before handing `SessionManager` an
  outcome, and this is the one file that does it. Forcing the classification
  out of there would push it into call sites, which is exactly what this rule
  exists to prevent.

## 0.5.0

### Minor Changes

- a2071d2: §68 Ф3 — new `stapel/valid-token-name` rule, wired into `recommended`: a `cssVar("…")` call or a `var(--stapel-…)` CSS reference must name a colour-token role that exists in the live `@stapel/tokens` manifest catalog. Catches both failure modes the neutral-dictionary migration made possible — a renamed/removed legacy role (`accent`, `background-*-subtle`, `upperground-*`, the old L3 component tier, …) and a plain typo — neither of which fails loudly at runtime (an unresolved custom property just falls through silently). Suggests the nearest live role by edit distance when one is plausible. Scoped to colour roles only: the non-colour scale suffixes `cssVar()` also accepts (`font-*`, `radius-*`, `space-*`, `line-height-*`, `breakpoint-*`, `elevation-*`) are a separate, stable vocabulary and are never flagged. Off in test/fixture files, same as `no-raw-colors`.

  Also scrubbed the last old-convention token names (`bg-background-primary`, `text-text-primary`, `cssVar("color-…")` / `var(--stapel-color-…)`) out of `no-raw-colors`' and `no-raw-token-import`'s own lint-message copy, and out of the synthetic mock manifests in `test/helpers.js` / `test/demo-literal-meta.test.js` — cosmetic (mocks/messages only), no behavioural change.

### Patch Changes

- Updated dependencies [a86ced9]
  - @stapel/tokens@0.5.0

## 0.4.0

### Minor Changes

- a5b0666: New rule **`stapel/no-reserved-backend-route`** (owner directive: the SPA
  router must not claim a reserved backend sub-path): flags an SPA route
  (`<Route path="…">`, a `createBrowserRouter`/`createHashRouter`/
  `createMemoryRouter` array literal, or any RouteObject-shaped `{ path, element/
Component/children/index/errorElement/loader/action/lazy }`) whose path falls
  into a reserved backend sub-path — `/<mod>/api/…`, `/<mod>/swagger…`, or the
  project-wide `/admin`, `/staticfiles`, `/media` (§57 nginx canon). A bare
  module root (`/calendar`) is legitimate and never flagged — roots belong to
  the frontend, only sub-paths collide.

  Data-driven: reads the flat `reservedPathPrefixes` array from a project-root
  `reserved-paths.json` (the projection stapel-tools' generator emits), or
  `settings.stapel.reservedPathsFile`/`reservedPaths`. A missing catalog
  degrades the rule to a no-op — it never fails the lint run. In the
  `recommended` preset; off in tests/fixtures.

## 0.3.0

### Minor Changes

- 412a710: Two session-substrate guardrails (frontend-core-architecture-v2 §43), both in
  the `recommended` preset:

  - **`stapel/no-raw-storage`** (§43.4) — direct `localStorage` /
    `sessionStorage` / `indexedDB` access (bare, or via
    `window.`/`globalThis.`/`self.`) and `idb-keyval` imports are banned
    outside `@stapel/core`'s repository layer; persist through
    `createRepository()` (wipe-at-logout + encryption live there). Scope-aware:
    a local binding that merely shares the name is not flagged. Carve-outs:
    core's `storage.ts`/`repository.ts`/`query.ts`, tests. Extra banned
    backends via `options.modules` / `settings.stapel.storageModules`.
  - **`stapel/no-adhoc-401`** (§43.2) — comparing a status to the literal `401`
    (`===`/`!==`/`case 401:`) or wiring an axios-style `*.interceptors` chain
    outside core's client/SessionManager; 401 handling is single-flight refresh
    → retry once → session lost, in ONE place. Carve-outs: core's
    `client.ts`/`session.ts`, tests.

### Patch Changes

- e4a29b7: `no-direct-analytics-provider` follows the analytics restratification: the
  provider-adapter carve-out now also matches `@stapel/analytics`' own
  `src/providers.ts` (`**/analytics/src/providers.{ts,js}` in the recommended
  preset's fetch + provider overrides), and the rule's message points at the
  facade's new home (implementation `@stapel/analytics`, type seam
  `@stapel/core`).
- Updated dependencies [48188d9]
- Updated dependencies [2c22f06]
  - @stapel/tokens@0.4.0

## 0.2.0

### Minor Changes

- a164db2: Analytics guardrail rules (frontend-guardrails §3, task G4) — the enforcement
  tier over typed analytics (`defineEvent`/`tracked`, `events.json`). All four are
  data-driven or purely syntactic, and every message teaches the fix.

  - **`clickable-needs-event`** — an interactive JSX element (`onClick`/`onSubmit`/
    `onPointerDown`/…) must declare exactly one of three static outcomes: (a) the
    handler is wrapped — `onClick={tracked(event, props, handler)}` /
    `trackedSubmit(...)`; (b) it steps a flow machine — `data-analytics="flow"`
    (the auto-instrumented funnel emits `flow.<id>.<step>` itself); or (c) it opts
    out — `data-analytics="none"` with a **non-empty** `data-analytics-reason="…"`
    (the report lists it under "explicitly untracked"). Decorative/technical
    handlers whose body only calls `e.stopPropagation()`/`preventDefault()` are
    exempt by policy; custom components that merely forward `onClick` still need an
    outcome (mark them `none` reason `"passthrough"`).
  - **`no-double-count`** — a hard ban (user decision Q12а, overriding open
    question §7): `tracked()`/`trackedSubmit()` over a handler that also steps a
    flow machine double-counts the funnel. Fires when the wrapped handler calls a
    `run`/`step`/`submit*` method, or when the same element carries both
    `data-analytics="flow"` and a `tracked()` wrapper. Message: the flow step
    already emits the funnel — drop the wrapper or the marker, keep one channel.
  - **`event-literal-meta`** — `defineEvent()` must be a literal object (literal
    `name`/`description`, every prop via a `prop.*` builder) so the `gen:events`
    extractor can project it into `events.json`; a dynamic definition is invisible
    to the registry and reports.
  - **`known-event`** — `track()`/`tracked()` with an event name absent from the
    generated `events.json` → **warning** (drift; goes green after `pnpm
gen:events`). Reads the same `manifest.events` projection the report reads;
    resolves string literals and in-file `defineEvent` identifiers, and skips
    anything it can't statically read (no false positives).

  Severities in the `recommended` preset: `no-double-count` and
  `event-literal-meta` error, `clickable-needs-event` error (JSX), `known-event`
  warn; all four off in `test`/`fixtures` (where anti-patterns are trained on
  purpose). Adds an `events.json`/`manifest.events` loader to the data layer
  (dynamic + cached + `__resetCaches`), degrading to a no-op when the manifest is
  absent. 41 new RuleTester cases; the whole monorepo lints clean.

- 6743a59: New package: `@stapel/eslint-plugin` — the static-enforcement tier of the
  frontend guardrails (frontend-guardrails §2). Data-driven rules that read the
  same generated manifests the codegen writes (token catalog, i18n key registries),
  so lint and code never drift; every message teaches the one right way and points
  at the catalog.

  Rules (flat-config `recommended` preset):

  - **`no-raw-colors`** — hex/rgb/hsl/named colours in style objects and CSS
    templates, Tailwind arbitrary colour values (`bg-[#…]`), interpolated arbitrary
    values (`bg-[${x}]` — JIT-invisible), and bare raw-ramp references (`gray.500`).
  - **`no-raw-token-import`** — `@stapel/tokens/raw` outside theme-config/showcase
    (off there via preset overrides).
  - **`no-raw-fetch`** — `fetch`/`globalThis.fetch`/`new XMLHttpRequest()`/`axios`/
    `ky` outside the codegen api layer (off there via preset overrides).
  - **`i18n-key-exists`** — `t("…")` keys absent from the generated registry, scoped
    to managed namespaces so host-local keys never false-positive.
  - **`no-hardcoded-text`** — user-facing JSX text and `alt`/`title`/`placeholder`/
    `aria-*` literals.
  - **`require-disable-description`** — every `eslint-disable` must carry a
    `-- reason` (§2.4 escape-hatch policy).

  Also ships a self-contained **stylelint preset**
  (`@stapel/eslint-plugin/stylelint/preset`): colour properties only via
  `var(--stapel-*)`, no hex/rgb/hsl in CSS. Wired into the monorepo lint;
  auth-react, tokens, and core all pass.

- dc2a02c: `stapel/no-direct-analytics-provider` (frontend-guardrails §2.2, the last rule
  of the declared set that was still missing): importing an analytics vendor SDK
  (posthog-js, mixpanel, `@amplitude/*`, `@segment/*`, rudderstack, snowplow,
  GA, …) anywhere but the core facade's provider adapters
  (`analytics/providers.*`) is an error — a direct provider import bypasses the
  facade's consent gate, PII guard, and offline queue in one line. The vendor
  list is extendable per host (`options.providers` /
  `settings.stapel.providerModules`); the recommended preset carves out the one
  legal adapter home via file overrides, same shape as the `no-raw-fetch`
  api-layer carve-out.
- 864ae02: Two server-state guardrails (frontend-guardrails §2.2 / §2.6 — the last two
  written rules of the declared set), both data-driven and both with a one-legal-
  home carve-out in the recommended preset:

  - **`stapel/no-string-paths`** — API URLs are reached through NAMED operations
    of the codegen client, never a hand-written path string. Fires on two shapes:
    a `client.<verb>("/…")` call on an http verb (syntactic, holds without a
    catalog), and a bare literal/template that IS a catalogued operation path
    (data-driven — read from each package `manifest.json §operations` via the new
    `loadOperationCatalog`, degrading to a no-op when absent). A client-relative
    literal (`/me/`) resolves to its operation by trailing-segment suffix, so the
    message can name the op to call. Path strings in object-KEY position (route /
    mock-handler tables) are skipped — the bypass is argument position. The preset
    turns it OFF in the api layer (`api/`, `*client.ts`, `generated/`), mirroring
    the `no-raw-fetch` carve-out. Vendor list of verbs / operation paths overridable
    via `options` / `settings.stapel`.
  - **`stapel/query-keys-from-factory`** (core gap #8) — TanStack Query keys come
    only from the module key factory (`<module>QueryKeys`, e.g.
    `authQueryKeys.sessions()`). An inline `queryKey`/`mutationKey` array literal
    inside `useQuery`/`useMutation`/`queryClient.*` (options object or a
    positional `setQueryData` key) is an error: a hand-rolled array drifts from the
    invalidations that target the factory — the write lands, the cache goes stale.
    The preset turns it OFF in the factory file itself (`**/queryKeys.*`).

  RuleTester valid/invalid coverage for both; the monorepo run is clean.

- a6c34e2: Design-system showcase (frontend-guardrails §4, task G7): `defineDemo` + a
  generated viewer + the headless-coverage completeness gate.

  **New package `@stapel/showcase`** — the demo SOURCE format. `defineDemo({ id,
title, description, component, covers?, flow?, tokens?, decorator?, variants })`
  is a literal, statically-extractable registration (mirrors `defineEvent`), plus
  `renderDemoVariant`/`variantIds` for stories and smoke tests. Viewer-agnostic:
  one `defineDemo` feeds four projections that can't drift from the component.

  **Hybrid viewer** (user-approved deviation from the spec's self-rolled Vite
  shell): the format stays ours; the VIEWER is a commodity. `gen:demos` projects
  each demo into CSF, and a thin private **Ladle** app (`@stapel/showcase-viewer`,
  Vite) renders them — chosen over Storybook for a clean, light pnpm-monorepo fit.
  `pnpm showcase` serves the whole workspace; the theme toggle drives
  `data-theme`, so demos re-theme through the G1 tokens with no JS in the token
  layer. The viewer is introspection-only — not published, not in any prod bundle
  (§5).

  **`gen:demos` driver + drift gate + completeness gate.** From
  `demo/**/*.demo.tsx` it emits `demo/generated/demos.json` + CSF stories
  (byte-stable, `pnpm gen:demos:check`), and enforces §4.2: every headless
  component a pair exports must be covered by ≥1 demo, else CI is red. Demos embed
  into `manifest.demos` + `llms.txt` (canonical compiled/linted/rendered examples)
  via `gen:manifest`.

  **`@stapel/eslint-plugin`**: new rule `demo-literal-meta` (recommended preset) —
  keeps `defineDemo` meta literal so extraction stays possible, the analogue of
  `event-literal-meta`.

  **`@stapel/auth-react`**: 13 demos covering all 14 headless exports (OTP,
  passkey login/registration, QR are the rich pilots; the rest mount + show their
  bag state). Demos are first-class code — token-styled (`cssVar`), i18n labels,
  flow-instrumented clicks (`data-analytics="flow"`), typechecked, linted with the
  product ruleset, and smoke-rendered. The pair's completeness gate is green.

  **`@stapel/tokens`**: a `Token palette` auto-demo that enumerates the generated
  token surface (L1 ramps, L2 core live var-refs, L3 component, scales) — always
  reflects the catalog, never a hardcoded list.

### Patch Changes

- Updated dependencies [a6c34e2]
- Updated dependencies [f23c7f3]
  - @stapel/tokens@0.2.0
