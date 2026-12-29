# @stapel/tokens-antd

The Ant Design leg of the **token bridge** (§68; frontend-guidelines §2.4;
owner decision §38 T3). It projects `@stapel/tokens`' neutral colour roles
onto an Ant Design `ConfigProvider` theme — so integrating a
`@stapel/*-react` pair's default skin already carries the user's theme,
light and dark.

The §68 neutral role dictionary IS the bridge vocabulary — a role name
(`brand`, `surface-raised`, `text-muted`, …) is both the CSS var suffix
(`--stapel-brand`) and the exact key this package reads off `@stapel/tokens`'
`colors` object. There is no separate role→role indirection table (the old
`bridgeColorRoles` map is gone) — this package only renames roles to antd's
flat token field names and picks the `light`/`dark` half; it holds no colour
decisions of its own, so it and `@stapel/tokens-mui` cannot drift.

## Usage

The plain config with a curated palette leaves a pressed button as antd makes
it: the label of a pressed filled primary button is as low as 1.68:1 (`teal`,
light). **The recommended path is `SkinTheme`, or `toAntdThemeWithButtonFocus()`
with its CSS rule ([below](#visible-keyboard-focus-on-buttons-opt-in)).**

```tsx
import { toAntdTheme } from "@stapel/tokens-antd";
import { ConfigProvider } from "antd";

<ConfigProvider theme={{ token: toAntdTheme(mode) }}>
  <App />
</ConfigProvider>;
```

`toAntdTheme(mode)` returns just the flat `theme.token`. For a config that also
flips antd's **derived** neutrals (borders, hovers, fills) to the dark palette —
not only the seed tokens — spread the full config instead:

```tsx
import { toAntdThemeConfig } from "@stapel/tokens-antd";
import { useMemo } from "react";

const theme = useMemo(() => toAntdThemeConfig(mode), [mode]);

<ConfigProvider theme={theme}>
  <App />
</ConfigProvider>;
```

`toAntdThemeConfig()` resolves antd's design token on every call (about 0.24 ms
in light, 0.60 ms in dark), so memoise it when you call it in render.
`toAntdThemeWithButtonFocus()` does the same work; `SkinTheme` caches it.

## The mapping (§68; frontend-guidelines §2.4)

| `@stapel/tokens` role | antd `theme.token` |
| --- | --- |
| `brand` | `colorPrimary` |
| `success` / `warning` / `error` / `info` | `colorSuccess` / `colorWarning` / `colorError` / `colorInfo` |
| `text` | `colorText` |
| `text-muted` | `colorTextSecondary` |
| `text-subtle` | `colorTextTertiary` |
| `surface` | `colorBgLayout` |
| `surface-raised` | `colorBgContainer` |
| `surface-overlay` | `colorBgElevated` |
| `border` | `colorBorder` |
| `border-subtle` | `colorBorderSecondary` |
| `link` / `link-hover` | `colorLink` / `colorLinkHover`, `colorLinkActive` |
| `brand-subtle` | `colorPrimaryBg` |
| `surface-sunken` | `colorPrimaryBgHover` (a selected item, hovered or active) |
| `focus-ring` | `colorPrimaryBorder` (`toAntdThemeConfig` only) |
| `brand-hover` / `brand-active` | `colorPrimaryHover` / `colorPrimaryActive` |
| `brand` / `brand-hover` / `brand-active` | `colorPrimaryText` / `colorPrimaryTextHover` / `colorPrimaryTextActive` |
| radius `md` | `borderRadius` |
| font-size `md` | `fontSize` |

Every field above is resolved by reading the host's **live**
`--stapel-<role>` CSS custom property off `document.documentElement` at call
time (falling back to the compiled-in default only with no DOM — SSR/tests) —
so a host's customized brand colour flows through even to antd's seed-token
colour derivation (hover/active shades), not just its own light/dark mode.

`antd` is a peer dependency — the consuming app brings its own copy.

### Known exception: `colorPrimaryBgHover` darkens in dark

Every other hover fill of an item lightens in dark. This one goes from `brand-subtle` down
to `surface-sunken` (`#232b4d` → `#151a23`, default theme). It is the fill of a
hovered filled primary Button, a hovered selected Table row and a hovered filled
Steps icon. Do not "fix" it to a lighter step: the accent antd paints there
(`#848fd8`) does not stay readable on one.

| Fill under the accent | Contrast |
| --- | --- |
| antd's own, `#4f557c` | 2.36:1 |
| `brand-subtle` + 8 % white, `#353c5b` | 3.54:1 |
| `brand-subtle` + 4 % white, `#2c3354` | 4.04:1 |
| `brand-subtle`, the fill at rest | 4.53:1 |
| `surface-sunken` | 5.73:1 |

A lighter accent is not available for the Button and for links in a Table row:
the label of a filled Button and the fill of a solid one are the same token
(`colorPrimary`), and a plain link in a row uses the global link colour.

### Visible keyboard focus on buttons (opt-in)

`toAntdThemeConfig()` colours the focus outline of every component but Button
with `focus-ring`. antd reads one token for a button's outline and for its
pressed fill, so a config alone cannot give both the right colour, and the
default config leaves Button as antd derives it (outline 1.43:1 in light and
1.57:1 in dark on a card, default theme). To fix it, take the config and its
stylesheet rule together:

```tsx
import { toAntdThemeWithButtonFocus } from "@stapel/tokens-antd";

const { config, css } = toAntdThemeWithButtonFocus();

<ConfigProvider theme={config}>
  <style href="button-focus" precedence="default">{css}</style>
  <App />
</ConfigProvider>;
```

The outline becomes 5.79:1 / 6.89:1, and the label of a pressed filled primary
button 5.11:1 / 4.53:1 instead of 4.06:1 / 3.33:1. **Never use `config` without
`css`**: the outline then drops to 1.13:1 / 1.15:1. Under a nonce-only
`style-src` give the `<style>` your nonce.

- `SkinTheme` applies the pair by itself, with the `csp` nonce of the enclosing
  `ConfigProvider`.
- `css` holds a second rule for a primary `Tour`: its popup is filled with the
  accent, so the outline of its buttons and its close icon takes the label colour
  (5.79:1 in light, 5.73:1 in dark). Without `css` the outline of the close icon
  is the accent on the accent, 1.00:1 in light and 1.32:1 in dark.
- The rules read variables that this config and `toAntdThemeConfig()` set, each
  for its own mode. So with the rules on the page, buttons under the plain config
  get the right outline too, also nested in this one; their pressed fill stays
  as antd makes it.
- Buttons under stock antd or `toAntdTheme()` alone keep antd's outline, unless
  that provider is nested in one of these configs: antd merges `components` into
  those of the enclosing provider, so they inherit its outline colour, which can
  be the wrong one for their mode. Use a full config there.
- Pass your antd class prefix if you set one, and the variable prefix if
  `theme.cssVar.prefix` differs from it:
  `toAntdThemeWithButtonFocus(mode, "host", "vars")`. `SkinTheme` reads both.

Light and dark nest in each other, for the plain config and for this one: both
modes set the same component tokens, so nothing of the outer mode is left.

### The antd contrast gate

antd derives link and primary shades by its own algorithm, so
`test/paletteContrast.test.ts` resolves the design token for every palette of
`@stapel/tokens/palettes.standard.json`, light and dark. It covers exactly
this:

- link and primary-coloured text (rest, hover, active) at 4.5:1 on the three
  surfaces, on selected fills, on the status tints and on `colorFillAlter`
  (hovered row, table header, card tab);
- neutral text on selected fills, and the label on a filled primary button, at
  4.5:1;
- a component's own accent over its own hover fill at 4.5:1: Menu (also a
  nested submenu), Dropdown, Tree, TreeSelect, Calendar, checkable Tag, Table
  header; icons over such a fill at 3:1;
- that a hover fill lightens in dark, and equals antd's own in both modes
  except for a dark Menu, which takes one step less;
- that a config nested in the one of the other mode paints what it paints
  alone, also the plain config in the focus pair, and that the component accents
  in light are the values antd derives;
- that Button, the Slider track and the Slider marks keep antd's own values
  outside the focus pair;
- the ring of a Slider handle (rest, slider hovered, handle hovered or focused)
  at 3:1 on the three surfaces and on the rail over them;
- in a primary Tour, "next" (rest, hovered) and a hovered "previous" at 4.5:1,
  and with the focus pair the outline at 3:1 on the popup. The Slider and the
  Tour are also measured on hosts outside the set, at the edges of what the token
  generator accepts: a very light, a very dark, a yellow and a red accent;
- the focus outline at 3:1 on the three surfaces; for Button, and for the label
  of a pressed filled or text primary button at 4.5:1, with the focus pair;
- that a selected item still changes when it is hovered or keyboard-active;
- the painted accents of the random pool at the set's minimum distance from
  each other and from error and warning (antd re-derives the dark primary, so
  the role alone does not show it).

Not covered: a host on `toAntdTheme()` alone (antd then derives the rest with
its light algorithm), disabled states, status-coloured text, images and gradients, and
links a host puts inside an option, a menu item or another hovered item.

Measured below the floor and left as antd draws them (default theme, light / dark):

| Part | Contrast | Floor |
| --- | --- | --- |
| mark of a checked Checkbox and Radio, handle of a Switch that is on, on the accent | 5.79 / 3.04, hovered 7.52 / 1.13; other palettes down to 2.17 at rest in dark | 3 |
| danger Button, label hovered | 3.80 / 8.20 | 4.5 |
| danger Button, label pressed | 7.75 / 3.38 | 4.5 |
| placeholder of a field | 1.84 / 2.27 | 4.5 |
| initials in an Avatar | 1.84 / 2.49 | 4.5 |
| track of a Switch that is off, on a card | 1.84 / 2.27 | 3 |
| star of a Rate | 1.38 / 8.49 | 3 |
| number of a waiting step, outlined Steps | 1.84 / 2.27 | 4.5 |
| track of a Slider on its rail (the handle shows the value) | 1.31 / 1.23 | 3 |
| inactive dots of a Tour | 1.41 / 1.79 | 3 |

The gate reads tokens, and a token set on a component does not reach an antd
component nested in it: that one declares the global variables again. A fix for
a nested part is done when a browser paints it.

`vitest run` runs the gate twice and prints both versions: on the antd this
package resolves, and on `antd-scaffold`, an exact alias of the version the
project scaffolder pins. **When the scaffolder bumps antd, bump this alias in
the same train**: `antd-scaffold` in `package.json` and `antd` in
`contrast-gate.json`. That file ships in the package
(`@stapel/tokens-antd/contrast-gate.json`), so the scaffolder can assert its
own pin against it:

```json
{ "antd": "6.6.2", "measuredMinors": ["6.0", "…", "6.7"] }
```

The gate fails on an antd minor that is not in `measuredMinors`. Before adding
one, redo the sweep of antd's style sources for accent text over a fill
(`COMPONENT_PAIRS` in `test/antdContrast.ts`).

To measure a version before adopting it:

```sh
STAPEL_ANTD_DIR=/path/to/node_modules/antd pnpm exec vitest run test/paletteContrast.test.ts
```

## `/skin` — the shared skin substrate

`@stapel/tokens-antd/skin` is the antd SURFACE the bridge owns: the rules
every `@stapel/<module>-react` default skin inherits instead of re-deciding
per component. The root export stays pure functions; a host that only wants
the theme mapping never loads a component.

| Export | The rule it states once |
| --- | --- |
| `SkinProvider` / `SkinButton` / `SkinInput` / `useSkinComponents()` | The component REGISTRY — the substrate's second restyle layer (tokens re-colour; the registry swaps ANATOMY). A host registers a replacement `Button`, `Input` and/or `Dialog` surface once, at the app root, and every substrate render below it (`GatedButton`, `ErrorAlert`'s retry, `SkinConfirm`'s arms, `RowActions`, `PermissionSheet`, the picker's footer and search, `SkinNumberField`, `CountedInput`, `SkinDialog` and everything composed on it) draws the host's primitive. Contracts (`SkinButtonProps`, `SkinInputProps`, `SkinDialogSlotProps`) document the anatomy duties and are checked in dev with a loud `console.error`; no provider = byte-identical antd defaults. Design doc: `docs/skin-component-registry.md` (repo root). |
| `SkinTheme` | A skin self-themes from the document's LIVE `data-theme` (never `"light"`), paints its own surface (`raised` default / `base` / `bare`), and on a phone raises antd's `controlHeight` to 44px. |
| `useThemeMode()` / `subscribeThemeMode()` | The reactive mode read (`useSyncExternalStore` + MutationObserver on `data-theme`), SSR-safe. |
| `SkinDialog` / `useDialogSurface()` | On a phone a dialog is a bottom sheet; modals are tablet/desktop only. It themes its own portal, so a dialog is on the right side wherever it was declared. |
| `SkinConfirm` | A confirmation is a dialog (so: a sheet on a phone), never an anchored `Popconfirm`. Controlled; `danger` variant; `confirming` holds both arms. |
| `SkinCarousel` | A swipeable strip is NATIVE CSS scroll-snap, never a JS gesture layer: a finger, a trackpad and the arrow keys are the browser's. A mouse drag scrolls nothing natively, so `<ImageCarousel>` of `@stapel/image/gallery` reads it around this strip and answers by scrolling the strip, with the snap off until it has settled; it never reads a touch. `peek` (default 8%) keeps the edge of the next slide on screen — the affordance that there is more; `aspectRatio` fixes the well so a gallery does not change height as images land; `dots` is an indicator, not a control (position is announced through the strip's list semantics, which needs no i18n key). `label` is required. The scrollbar is hidden and the strip is a focusable, arrow-scrollable region. |
| `ErrorAlert` | The one error surface: `error` (described), `thrown` (raw), or `message`; `onRetry`, `onDismiss`, `action`; `variant="block"` (Alert) or `"inline"`. In a box narrower than `ACTION_STACK_BELOW` the actions stack under the message instead of taking a column beside it. |
| `EmptyState` | Icon, title, hint, action. Reachable only from a load that succeeded. |
| `LoadBoundary` / `LoadList` | `matchLoad` / `matchList` as components with designed loading / failed / empty arms; the skin writes only the ready arm. |
| `GatedControl` / `GatedButton` | A control plus its `ActionAvailability` reason as visible text beside it (`aria-describedby`), never a tooltip. Inside a `PaneGate`, identical reasons are pooled into one sentence. |
| `PaneGate` | A pane-level refusal rendered ONCE for the pane (no retry, an optional way forward, an optional read-only preview) instead of per-row gated controls. |
| `Pane` / `Page` | The measure (`narrow` / `reading` / `wide` / `full`, derived from the token breakpoints) and the padding scale, instead of a hand-set `maxWidth` per file. `Page` is a self-themed `base` surface with the one title/actions header a screen has. |
| `StatusTag` | One treatment per status family — `success` / `warning` / `error` / `info` / `neutral` — from the theme's status roles. |
| `RowActions` | A row's actions: buttons that wrap between themselves and never inside a word; on a phone the primary stays inline and the rest open in a sheet. Gated actions carry their reason. |
| `ListRow` / `CardHeader` | A row and a header whose text column is `min-width: 0` and wraps (no ellipsis unless `truncate`), with a badge slot that reserves its space and an actions slot that wraps under the title. |
| `DataTable` | A table where the box is wide, a stack of cards where it is not — decided by the element's width, never the viewport's. Columns declare their card role (`title` / `badge` / `field` / `hidden`). |
| `ChoiceChips` | A handful of options is picked INLINE, as 44px chips that wrap and never truncate a label mid-word — never a dropdown. `mode="single"` (a second tap clears only with `allowClear`) or `"multi"`; `columns="row"` / `"grid"`. A chip that cannot be chosen states its `disabledReason` as visible text under the row, once per distinct sentence, pointed at by `aria-describedby`. |
| `SkinPickerSheet` | A LONG list is picked in a bottom sheet with a search box, never a dropdown. Composes `SkinDialog` (sheet on a phone, modal above the breakpoint). Single-select answers and closes on the tap; multi-select holds a draft and commits it on a footer button carrying the count (`Done · 3`, and no count at zero). Search is controlled (`searchValue`/`onSearchChange` — the caller answers) or filtered locally. Four states a `Select` never had: `loading` (which does NOT block the commit), empty (`emptyLabel`), capped at `maxRows` (200) with a `refineLabel` tail row, and `listStale` — rows that no longer answer the search box are dimmed and inert. |
| `SkinNumberField` | A number raises the numeric keypad (`integer` → `inputMode`), wears its `unit` as a suffix that is never part of the value, and shows min/max as a `hintPlaceholder`. NOT antd's `InputNumber`: nothing is clamped, out of range is the caller's `status`/`errorText` beside the field, and the raw text is kept so a half-typed `1.` survives. |
| `CountedInput` | A length limit is a live counter in Unicode CODE POINTS — the unit the backend validates in — never a DOM `maxlength` (UTF-16 units, which stops somebody two emoji short with no message). Over the limit the counter turns to `colorError` and the keystroke still lands. `normalize` runs on paste (at the cursor) and on blur, never per keystroke; `mono` draws a code in the token monospace face. |
| `useElementWidth(ref, { thresholds })` | The fleet's one element-width measurement (`ResizeObserver`), read by `DataTable` and `Pane`. A zero width is ignored (a hidden box measures nothing); an unmeasured box answers `undefined` for the width **and** every threshold, so the caller states its own seed — `below.cards ?? phone`. |

Phone (viewport below the tablet breakpoint): `SkinTheme` applies `PHONE_TOUCH_FLOOR`
— `controlHeight` **and** `controlHeightSM` at 44px, `Rate` stars on a 44px
pitch, 24px checkbox/radio boxes — and hoists one stylesheet
(`phoneTouchFloorCss`) that gives rate stars, checkbox/radio rows, clickable
tags and list/menu rows a 44px hit area. A nested bare `SkinTheme` inherits
the **pin** of the one above it (`mode="dark"` on a demo wrapper themes every
self-wrapping surface inside it dark). The sheet (`SkinDialog` on a phone)
fits its content up to `90dvh`; past that the body scrolls and the `footer`
stays pinned — put the primary action in `footer`.

```tsx
import { SkinTheme, LoadList, EmptyState, GatedButton, SkinConfirm } from "@stapel/tokens-antd/skin";

export function DraftsPane(): ReactElement {
  const t = useT();
  const drafts = useDrafts();
  const [confirming, setConfirming] = useState<number | null>(null);
  return (
    <SkinTheme>
      <LoadList state={drafts.state} onRetry={drafts.refetch}
        empty={<EmptyState title={t(KEYS.noDrafts)} action={<Button>{t(KEYS.create)}</Button>} />}>
        {(items) => items.map((d) => (
          <GatedButton key={d.id} gate={d.actions.discard} danger onClick={() => setConfirming(d.id)}>
            {t(KEYS.discard)}
          </GatedButton>
        ))}
      </LoadList>
      <SkinConfirm open={confirming !== null} danger title={t(KEYS.discardQuestion)}
        confirmLabel={t(KEYS.discard)} onConfirm={discard} onCancel={() => setConfirming(null)} />
    </SkinTheme>
  );
}
```

The substrate's own copy (retry, dismiss, confirm, cancel, the empty-state
default) comes from `@stapel/core`'s UI floor (`STAPEL_UI_KEYS`, en/ru/es)
through the nearest `<I18nProvider>` — overridable by registering the same
key later — and from the English floor where no provider is mounted.
`@stapel/core` is therefore a peer of this subpath.

Regression is held by `@stapel/eslint-plugin`'s `stapel/no-bare-dialog`
(bare `Modal`/`Drawer`/`Popconfirm` under `src/default/**`).
