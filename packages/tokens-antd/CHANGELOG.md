# @stapel/tokens-antd

## 0.24.2

### Patch Changes

- 424eeb3: **Upgrade.** Nothing to edit. On `toAntdThemeConfig()`, `toAntdThemeWithButtonFocus()` and `SkinTheme` two antd components look different, in light and in dark:

  - **Slider**: the ring of the handle is drawn at rest in the colour it has when it is dragged, instead of a faint one. The track, the rail and the marks do not change.
  - **Tour with `type="primary"`**: in dark the "next" button is a dark button with an accent label instead of a white one. "Previous" gets a slightly different border and hover fill, and the inactive step dots change with it. With the stylesheet of `toAntdThemeWithButtonFocus()` its buttons and its close icon show the keyboard focus.

  Re-record visual baselines that show either. A test that compares the `css` of `toAntdThemeWithButtonFocus()` with a fixed string needs the second rule it holds. No global token changes, `toAntdTheme()` returns what it returned, and the contrast gate file a host reads (`contrast-gate.json`) is the same.

  Contrast, default theme, painted in a browser:

  | Part                                                          | Light        | Dark         | Floor |
  | ------------------------------------------------------------- | ------------ | ------------ | ----- |
  | Slider ring at rest, on a card                                | 1.43 -> 5.79 | 1.57 -> 6.89 | 3     |
  | Slider ring while the slider is hovered                       | 2.21 -> 5.79 | 2.21 -> 6.89 | 3     |
  | Slider ring, handle hovered, dragged or focused               | 5.79, same   | 5.23 -> 6.89 | 3     |
  | primary Tour, "next" at rest                                  | 5.79, same   | 3.04 -> 5.73 | 4.5   |
  | primary Tour, "previous" hovered                              | 4.28 -> 7.52 | 4.48 -> 7.56 | 4.5   |
  | primary Tour, focus outline of a button (with the stylesheet) | 1.00 -> 5.79 | 1.32 -> 5.73 | 3     |

  The colours come from the roles `focus-ring`, `text-on-accent`, `brand` and `brand-hover`, so they follow your theme. If you set the Slider's `handleColor` or the Tour's `primaryPrevBtnBg` yourself over the config, your value wins as before. The global tokens `colorPrimaryBorderHover` (Slider) and `colorWhite` ("next" of the Tour) set over the config do not reach these two parts; set the component's own.

  Known limits:

  - The ring is not held to 3:1 against the filled part of the track, which antd derives from the accent: on the default theme in light 4.06 at rest and 2.62 while the slider is hovered, on the teal palette 1.68. The handle keeps its edge there by its own centre.
  - With `toAntdThemeConfig()` alone, without the stylesheet, the focus outline of the Tour's close icon stays 1.00 in light and 1.32 in dark.
  - In dark antd dims the accent. A host whose accent only just passes the token generator can get the label of "next" a little under 4.5, exactly as on its primary buttons.
  - The config sets `--ant-color-white` on `.ant-btn` to the `text-on-accent` colour of the mode; on the default theme that differs from white in dark only. No antd Button style reads it; CSS of your own that reads it inside a Button gets that colour.
  - Not changed, and below the floor: the mark of a checked Checkbox and Radio and the handle of a Switch in dark, a hovered danger Button in light and a pressed one in dark, placeholders, Avatar initials, a Switch that is off, Rate stars in light, and the number of a waiting step in outlined Steps. The README has the numbers.
  - A Button on a light card inside the description of a primary Tour gets the Tour's focus outline too, which is hard to see on that card.
  - Checked in Chromium only.

## 0.24.1

### Patch Changes

- d5ee22f: Upgrade: nothing to do. No code changes: the README says who reads a mouse drag around a `SkinCarousel` (`<ImageCarousel>` of `@stapel/image/gallery`), and that the strip itself has no gesture code.

  Known limits: none; this is documentation.

## 0.24.0

### Minor Changes

- fc995d0: Accessibility: accent text, selected items and the keyboard focus outline that antd derived below WCAG AA now come from the theme's own roles. New: `toAntdThemeWithButtonFocus()`.

  **Hosts with visual baselines on the default palette: re-record the baselines.**

  **Visible focus on buttons is opt-in.** `toAntdThemeWithButtonFocus(mode?, prefix?, cssVarPrefix?)` returns `{ config, css }`: apply the config and render the rule, never one without the other. antd reads one token for a button's outline and its pressed fill, so a config alone cannot colour both. `SkinTheme` applies the pair by itself, with the `csp` nonce of the enclosing `ConfigProvider` (its phone stylesheet now carries the nonce too).

  **If you spread the config and override only `colorPrimary` / `colorLink`:** `colorLinkActive`, `colorPrimaryText`, `colorPrimaryTextHover`, `colorPrimaryTextActive`, `colorPrimaryBgHover` (with `controlItemBgActiveHover`), `colorPrimaryBorder`, the pressed fill of a Button and the Slider track used to be derived from your colour and now come from the theme. So does the accent inside Menu, Dropdown, Tree, TreeSelect, Calendar, Tag and Table, in light as in dark: these components no longer follow a `colorPrimary` set over the config. With `#c2410c` on the default theme in light, `colorLinkActive` goes from `#9c2802` to `#3948b8` and the focus outline from `#e8a67d` to `#4657d9`. Put your ramp in `stapel.theme.json`, or override these too.

  **If you call `toAntdThemeConfig()` in render:** it now resolves antd's design token (about 0.24 ms in light, 0.60 ms in dark per call), so wrap it in `useMemo`.

  What changed visually, default theme. Ratios are text or outline contrast.

  `toAntdTheme()` and `toAntdThemeConfig()`, light, the same numbers for both:

  - `colorLinkActive` `#303bb3` → `#3948b8`: pressed link 8.74:1 → 7.52:1, the same shade as a hovered one;
  - `colorPrimaryBgHover` and `controlItemBgActiveHover` `#f0f4ff` → `#f4f5f7`: hovered filled primary Button, hovered selected Table row, hovered selected Dropdown item, hovered filled Steps icon, and with `toAntdTheme()` alone a selected Select option that is keyboard-active. Accent text on it 5.27:1 → 5.31:1, distance from the selected fill ΔE 0.010 → 0.019;
  - `colorPrimaryTextHover` `#6e80e6` → `#3948b8` (3.56:1 → 7.52:1) and `colorPrimaryTextActive` `#303bb3` → `#232b4d` (8.74:1 → 13.78:1). No antd component reads the `colorPrimaryText*` tokens; only your own code sees these.

  `toAntdTheme()` and `toAntdThemeConfig()`, dark. The new values are the same for both; the old ones differ, because `toAntdTheme()` alone runs antd's light algorithm:

  - `colorLinkActive` → `#eef0fd`, a pressed link:
    - `toAntdThemeConfig()`: from `#6a72aa`, 3.48:1 → 14.02:1;
    - `toAntdTheme()`: from `#7780d4`, 4.41:1 → 14.02:1;
  - `colorPrimaryBgHover` and `controlItemBgActiveHover` → `#151a23`: hovered filled primary Button, links in a hovered selected Table row, hovered selected Dropdown item (`toAntdTheme()` only; the config has its own fill, below), hovered filled Steps icon:
    - `toAntdThemeConfig()`: from `#4f557c`, 2.36:1 → 5.73:1, ΔE from the selected fill 0.161 → 0.094. This fill darkens: no lighter one keeps that text at 4.5:1;
    - `toAntdTheme()`: from `#f0f4ff`, 2.10:1 → 7.56:1; the text of a selected Select option that is keyboard-active 1.01:1 → 15.99:1;
  - `colorPrimaryText`, `colorPrimaryTextHover`, `colorPrimaryTextActive` → `#98a5fa`, `#eef0fd`, `#eef0fd`:
    - `toAntdThemeConfig()`: from `#848fd8`, `#b2bbe8`, `#6a72aa`;
    - `toAntdTheme()`: from `#98a5fa`, `#c4ceff`, `#7780d4`.

  `toAntdThemeConfig()` only, both modes:

  - `colorPrimaryBorder` reads `focus-ring`, light `#ccd7ff` → `#4657d9`, dark `#3c4059` → `#98a5fa`: the focus outline of every component but Button goes from 1.43:1 to 5.79:1 in light and from 1.57:1 to 6.89:1 in dark. The border of a DatePicker preset tag takes the same colour. Button and Slider keep the old value;
  - a selected Select option that is keyboard-active, a hovered checked Transfer item and an active Splitter bar: light `#f0f4ff` → `#e4e6f3` (ΔE from the selected fill 0.010 → 0.030, from an active unselected option 0.016 → 0.046), dark `#4f557c` → `#353c5b` (0.161 → 0.065, 0.142 → 0.050; text 6.59:1 → 9.88:1).

  `toAntdThemeConfig()` only, dark. The accent inside these components is the `brand` role, `#848fd8` → `#98a5fa`, because antd's dimmed one is too dark on a hover fill:

  - Menu: selected item 4.53:1 → 5.97:1; title of a selected submenu at rest 5.23:1 → 6.89:1, hovered 3.58:1 → 5.40:1, hovered in a nested submenu 3.20:1 → 4.80:1. The hover fill of all items is one step lower, `rgba(255,255,255,.12)` → `.08`, ΔE from rest 0.107 → 0.072;
  - Dropdown: selected item 4.53:1 → 5.97:1, hovered 2.36:1 → 4.67:1 on `#353c5b` instead of `#4f557c`;
  - Tree and TreeSelect: node that matches the filter 5.23:1 → 6.89:1, hovered 4.10:1 → 5.40:1. The fill of a checked checkbox, the fill of a selected DirectoryTree node, the drop indicator and the loading icon move with the accent, `#848fd8` → `#98a5fa`;
  - Calendar: selected date 4.53:1 → 5.97:1; the accent fill of a small calendar's selected day moves with it;
  - checkable Tag: hovered 3.58:1 → 4.72:1; the fill of a checked one moves with the accent;
  - Table: active sort icon and focused sorted header 3.58:1 → 4.72:1; the active filter icon moves with the accent, 3.58:1 → 4.72:1 in a sorted column;
  - the hovered "next" button of a primary Tour is filled with `brand-subtle` instead of white: 1.13:1 → 12.15:1.

  In light these components get the values antd derives anyway, so nothing changes there and a light config can be nested in a dark one.

  Unchanged: every other hover fill, the Slider, and every Button state but the hovered filled primary and the pressed link above.

  With `toAntdThemeWithButtonFocus()`, and so inside `SkinTheme`, also:

  - button focus outline: light 1.43:1 → 5.79:1, dark 1.57:1 → 6.89:1. With the rule on the page this also holds for buttons under a plain `toAntdThemeConfig()`, nested or beside it, each in its own mode; their pressed fill does not change;
  - pressed filled primary button: light `#ccd7ff` → `#eef0fd`, label 4.06:1 → 5.11:1; dark `#3c4059` → `#232b4d`, 3.33:1 → 4.53:1. This is the fill the button has at rest;
  - pressed text primary button: the same fills, label 9.67:1 → 12.15:1 in light and 8.95:1 → 12.15:1 in dark.

### Patch Changes

- Updated dependencies [5858300]
  - @stapel/tokens@0.10.0

## 0.23.0

### Minor Changes

- c98dc6e: The neutral document runtime (theme mode, brand scope, dialog surface, page scroll lock, element width, `visuallyHidden`) now lives in `@stapel/core/dom`; this package re-exports every name unchanged from its root and `/skin`, so no import changes. The `@stapel/core` peer floor rises to `>=0.32.0`.

### Patch Changes

- Updated dependencies [62e2d9e]
  - @stapel/tokens@0.9.0

## 0.22.1

### Patch Changes

- ba0ab41: `lockPageScroll()` is exported from `/skin`.

  The ref-counted root-element scroll lock `SkinDialog` held privately — `html { overflow: hidden; scrollbar-gutter: stable }` as inline style, the host's own inline values restored exactly when the last lock lets go, returns its unlock — is now the one copy every panel that stands over the page calls, instead of the private copies `SkinDialog` and `CategoryMegaMenu` each carried. `SkinDialog` itself now keeps the gutter too, so a page with a classic scrollbar no longer widens by 15px the moment a dialog opens. `pageScrollLockCount()` beside it, for tests.

  Via `@stapel/tokens`: dark `colorBorder` and `colorBorderSecondary` are lighter (3:1 and above on every surface), and `colorTextTertiary` clears AA on every fill in both modes (light is one step darker).

- Updated dependencies [ba0ab41]
  - @stapel/tokens@0.8.1

## 0.22.0

### Minor Changes

- 249ee1b: The type ladder governs antd's headings, emphasis weight and family

  antd DERIVES `fontSizeHeading1..5` from the base `fontSize` by its own
  ratios, so a host's type scale governed body text and nothing else. On one
  deployment `h1` rendered at 42px and `h2` at 34px — neither number exists
  in that host's scale or in this dictionary's default (12/14/16/18/22/28/36).
  The steps were unreachable, and no amount of theming could reach them.

  `fontSizeHeading1..5` now map onto the dictionary's own top five steps
  (`3xl`, `2xl`, `xl`, `lg`, `md`), read LIVE from the host's regenerated
  `tokens.css` with the compiled-in step as the fallback — the same
  live-scope discipline every colour role already uses.

  Two more axes had the same defect and are fixed with it:

  - `fontFamily` was the compiled-in `fontFamily.sans` and never the live
    var, so a host that set `scales.fontFamily` got the new stack in its
    generated sheet and the old one in every antd control.
  - `fontWeightStrong` was antd's 600. A brand whose family ships only 400
    and 700 got a synthesised 600 on every heading and every
    `<Typography.Text strong>`.

  A host whose scale already matches antd's derivation is unchanged; where
  it does not, the scale wins, which is the point of having one.

## 0.21.0

### Minor Changes

- c8a1302: The identity disc gets an edge, so it reads as a disc rather than as two letters floating beside a name.

  The disc is 1.04:1 against a pale page at its worst — a pale tint on a pale
  ground has almost no luminance contrast, which the module said out loud when it
  shipped and declined to paper over. The initials carry the identity at 8.4:1;
  what was missing is the boundary that makes the thing an avatar.

  `IdentityTint` now carries a third colour, `border` — the family's own
  {@link IDENTITY_TINT_EDGE_SHADE} (shade 4), between the disc (2) and the ink
  (10): a border darker than the letters reads as a ring somebody drew on
  purpose, and one lighter than the disc is invisible by construction.

  **It is a hairline, not a ring, and the measurement says why.** Against the
  page, worst family of thirteen, both algorithms: shade 4 is 1.13:1 light /
  1.42:1 dark, shade 5 is 1.21 / 1.76, shade 6 is 1.38 / 2.23, shade 7 is 2.08 /
  3.46. None is a 3:1 boundary — and that is the wrong bar rather than a failure
  here, because the design system's OWN hairlines measure 1.14 / 1.40
  (`colorBorderSecondary`) and 1.41 / 1.83 (`colorBorder`) against the same
  ground. Shade 4 is exactly the weight of a normal border in this system. Shade
  7 would clear 3:1 in the dark algorithm only, and draws an outlined badge.

  **It costs no geometry**, which is the other reason it is safe to add
  everywhere at once: antd's `<Avatar>` already reserves `border: 1px solid
transparent` and sizes itself `box-sizing: border-box`. Measured in headless
  Chromium over 26 rendered discs in both themes, every box is still exactly
  40x40 or 72x72, the border computes to 1px, and the initials still fit and sit
  centred on both axes in all 26 — with the ink-on-disc ratio unchanged at 9.27:1
  light and 10.44:1 dark for those keys.

  Both surfaces that draw a person read the same third colour, so the seller
  line, the seller page, the listing page's seller block and the chat inbox grow
  the same edge in one release.

## 0.20.0

### Minor Changes

- eea3596: `identityTint` / `useIdentityTint` — the disc a person with no photograph wears, decided once for the whole fleet.

  Four surfaces draw a person on a classified deployment: a result card's seller
  line, the seller page, the listing page's seller block and the chat inbox. They
  are drawn by TWO packages — `@stapel/profiles-react`'s `<PersonAvatar>` and
  `@stapel/chat-react`'s `<CounterpartyAvatar>` — and neither may import the
  other. A tint decided inside one of them is the same person wearing two
  different colours on one screen, which is worse than the flat grey both had. So
  the decision lives here, in the package both already depend on.

  The tint is DERIVED from a stable key the caller owns (a user id, a display name
  only when there is no id) through a pinned FNV-1a hash — never from render
  order, never from an index in a list, never from anything random: a face that
  changes colour when a list re-sorts is not an identity.

  **The disc and the ink are returned together by one call, and that is the
  design.** A caller that could take the background from here and the text colour
  from somewhere else is a caller that can pair a measured operand with an assumed
  one — the exact shape of a contrast claim that passes a gate and fails on the
  glass. There is one way to get a tint and it hands over both halves.

  The colours are antd's own preset families, which the active algorithm
  regenerates — so a dark page gets the dark palette without this module knowing
  which page it is on. No hex is written. Initials against their own disc,
  measured across all 13 families in both algorithms: **8.40:1 worst in light
  (yellow), 10.33:1 worst in dark**, against a 4.5:1 bar, with no family dropped
  to clear it. The saturated construction every product reaches for first — a
  shade-6 disc with light initials — is documented in the module because it was
  measured and REFUSED at 1.36:1: the preset families differ enormously in
  luminance at shade 6, so the only way to ship it would be to drop families until
  the rest passed by accident.

  What it does not buy is stated in the module rather than hidden: the disc
  against the PAGE is 1.04:1 at its worst, because a pale tint on a pale ground
  has almost no luminance contrast. The identity is carried by the initials; the
  disc is a hue, and hue is not luminance. It is no worse than the translucent
  `colorFillQuaternary` both packages drew before — which, being translucent, had
  no fixed ratio to claim at all.

## 0.19.0

### Minor Changes

- A sheet has a visible way out, and the page behind a dialog stops moving

  Three defects, all read on a live classified's filters dialog and all in the
  substrate rather than in the pair that mounts it.

  **A bottom sheet had no close control.** Its header was a 40x4 grab handle and
  a title. The handle IS a button carrying the caller's dismiss copy — which is
  why every test in the fleet passed — but nobody can see a 4px bar as a way out:
  the exits were Esc, a swipe, and applying the filter. The sheet now draws a ✕
  on the trailing edge of its title line, at the 44px phone touch floor
  (`SHEET_CLOSE_HIT`), named with the same `dismissLabel` and drawn with the
  package's own glyph (no icon set is pulled in). A `dismissible={false}` sheet
  still draws neither handle nor close. The modal surface keeps antd's own ✕ — one
  exit per surface, never two.

  **The page behind a dialog scrolled.** antd locks it by injecting
  `html body { overflow-y: hidden }`, which reaches the viewport only while the
  ROOT element's overflow is `visible`. A host that writes `html { overflow-x:
clip }` — the standard cure for a phone page that drifts sideways — takes that
  propagation away, and the lock silently becomes inert: measured at 768, reaching
  a modal's apply button scrolled the feed underneath it instead. `SkinDialog` now
  locks the element the browser actually scrolls, inline (so no host stylesheet
  can outrank it), reference counted for nested dialogs, and restoring the root's
  previous inline value exactly. antd's scrollbar-width compensation is untouched.

  **A modal could grow taller than the screen and take its own footer with it.**
  The body is now a scroll port capped against the viewport
  (`MODAL_BODY_MAX_HEIGHT`, `100dvh` minus the room antd's `top` and the dialog's
  chrome need) with `overscroll-behavior: contain` and a bottom padding, so the
  last row of a long panel clears the footer's edge instead of ending on it, and
  the apply button stays on screen.

## 0.18.1

### Patch Changes

- A rating nobody can tick is not a touch target.

  The phone touch floor gives `Rate` a 32px glyph on a 44px pitch, so a thumb can
  find a star it is meant to press. It was applying that to every `Rate` under a
  phone skin root, including the `disabled` ones that are only ever read.
  Measured on a client storefront at 390 CSS px: the five-star row wanted 220px
  inside a feed card's 105px text column, wrapped into three rows, and the rating
  badge stood 196px tall. At 320px the column is 44px, the stars stacked into a
  vertical column of five, and the block was 356px — taller than the photo above
  it.

  `phoneTouchFloorCss` now scopes the 44px star rule to
  `:not(.ant-rate-disabled)` and gives the read-only arm the scale's own icon
  step and gap: `READ_ONLY_RATE_STAR_SIZE` (16px, `fontSize.md`) and
  `READ_ONLY_RATE_STAR_GAP` (4px), both exported. An interactive `Rate` keeps its
  pitch exactly as before.

## 0.18.0

### Minor Changes

- 27308a1: **A parameter change is not a first load: `keepPrevious`.**
  `LoadState`'s three arms are three DIFFERENT elements at one position, so
  every trip through `loading` UNMOUNTS whatever the boundary was rendering.
  That is the right answer for a first load and the wrong one for a parameter
  change, where a whole correct page is on the glass and the only news is that a
  newer one is coming.

  The measured cost of not distinguishing them (D454, a storefront's `/c/:slug`):
  a partition press — a navigation to a SIBLING, where the page's whole frame is
  unchanged and only its rows differ — sent the screen's reads pending, swapped
  the boundary's subtree for a four-row skeleton, and rebuilt the filter rail,
  the facet panel, the segmented control the person had just pressed, its focus
  and its scroll position. Twice, out and back, plus a layout shift in both
  directions. The host's workaround was to re-mount the pair's own queries in the
  container and withhold the id from the page until both had landed — 47 lines to
  tell a component something it already knew.

  - **`useKeptLoad(state, { keepPrevious })`** is the memory: the last data a
    screen actually showed, held while the next answer is in flight. For a state
    composed of SEVERAL reads (a category page is gated on two, and the composed
    answer is `loading` the moment either is), and for one built from hooks that
    are shared with surfaces which must not see a stale rung — turning
    `placeholderData` on inside a hook hands that behaviour to every caller of
    it; this hands it to the one screen that asked. The memory is a ref written
    in an effect, so nothing is written during render and the hook cannot loop on
    a `data` whose identity changes every render.
  - **`loadStateFromQuery(query, { keepPrevious: true })`** is the same rule for
    the case TanStack remembers itself: one query with
    `placeholderData: keepPreviousData` reads as `ready` + `refreshing` instead
    of `loading`.
  - **`keepPreviousLoad(next, previous)`** is the merge both are made of, pure
    and React-free, so the rule is testable without a renderer.
  - **`LoadReady.refreshing`** carries it, and `mapLoad`/`bothLoaded` carry it
    across a projection.

  Two things are deliberately not kept. A FIRST load still reports `loading` —
  there is nothing behind the skeleton. And a REFUSAL passes straight through on
  top of however much good data there was: holding the last live answer over an
  error is a dead link wearing a working page, which is this module's own lie
  one state along, and the error arm owns the retry.

  `refreshing` is set on EVERY ready answer once the seam is in play, `false`
  included. That is not noise — it is what lets a renderer key its DOM off the
  field without growing and dropping a wrapper as the flag comes and goes, and a
  wrapper that appears is a different element at the same position, which is the
  remount being prevented. So **`<LoadBoundary>`** (`@stapel/tokens-antd`) wraps
  such a ready arm in one `display: contents` box — no layout, present whether
  the flag is up or down — carrying `data-stapel-load-refreshing="true"` while
  the newer read is in flight, for a host that wants to dim or announce the wait
  without owning the state. A state that never asked to keep anything gets no
  wrapper at all, so no existing host's DOM changes.

  Without the option every one of these functions behaves exactly as it always
  did, placeholder data included, down to `toStrictEqual`.

## 0.17.3

### Patch Changes

- ff1d884: `SkinNumberField` can state its bound on the element: `min`, `max`, `pattern`
  and `list` are forwarded to the input. Stated, never enforced — the control is
  a text box with a keypad, never `type="number"`, so nothing is clamped and the
  caller's validation stays the only judge. A bound that lives only in prose is a
  bound nothing can read: a deployed year field answered `min: null, max: null,
list: null` while the page beside it printed the range in words.

## 0.17.2

### Patch Changes

- 4d5c5b8: `<PaneGate actionPlacement>`: the pooled footnote can carry the way out of it.

  `action` rendered only in the BLOCKED arm. But a pane a visitor may read and
  not write is `available`, and its per-control gates pool their reasons into
  one footnote — "sign in to reply", "sign in to react", once each — while the
  door out of all of them lived in the one arm that page never renders. Measured
  on a live storefront, where the footnote said what was refused and offered
  nowhere to go.

  `actionPlacement="always"` draws `action` under the pooled sentences too,
  inside the same block, because the reasons and the way out are one statement.
  Only where there is something to pool: no refusal and no reasons means no
  door. The default `"blocked"` is what ships today.

## 0.17.1

### Patch Changes

- 715c236: A chip is named by its label, never by its storage code.

  `ChoiceChipOption` gains `ariaLabel`. A chip's accessible name normally comes
  from its own content — but the chip carrying the field's `id` MUST state one
  explicitly (a `<label htmlFor>` beats content in the accname computation, so
  without it the first answer is announced as the question), and a label that is
  a ReactNode has no string form this bridge is entitled to invent. It fell
  through to `option.value`, so a caller wrapping its labels in a `<span>` (a
  44px tap target, an icon) had every id-carrying chip read out as its storage
  code: "b-u" where the screen said "Estate".

  The caller states it now — it is the only party holding both the node and the
  words that went into it — and a stated `ariaLabel` reaches EVERY chip, not
  only the first: a name that is correct only in position 0 is a defect waiting
  for a reorder. A plain-text chip that states nothing is unchanged, and the
  `option.value` fallback survives for the id-carrying chip nobody named, which
  is the honest bottom rather than a silent blank.

- Updated dependencies [9b489ef]
  - @stapel/tokens@0.8.0

## 0.17.0

### Minor Changes

- 62901b7: Replace `<Space direction="vertical">` with `<Space orientation="vertical">` (antd 6's non-deprecated prop) in the `skin/permission` and `skin/confirm` footers — silences the antd 6 deprecation warning; spacing and alignment unchanged.

  This is a MINOR, not a patch: `Space orientation` does not exist in antd 5 — the prop is antd 6's, and a host on antd 5 would get an unstyled vertical stack from the same code. `peerDependencies.antd` therefore moves from `>=5.20.0 <7` to `>=6.0.0 <7`: this release requires antd 6.

## 0.16.1

### Patch Changes

- 9587386: A carousel's height stops depending on how many slides it has

  Two rules, one defect measured on a live card grid: a 4:3 tile with ONE photo
  drew a 200px picture and the same tile with TWO drew 184, and the row of tiles
  had a ragged bottom edge decided by how many photographs each seller had
  uploaded.

  - **`aspect-ratio` moves from the slide to the STRIP.** A peeking slide is
    `100% - peek` wide, so a ratio on the slide made the strip
    `(100% - peek) / ratio` tall. The strip's box does not move with the peek.
  - **The indicator rides ON the picture when the shape is declared.** Below the
    strip the dots add their own row, so the same grid went ragged again from
    underneath — 16px taller wherever there was more than one photo. With a
    ratio there is a promise about the height to keep, so the dots are absolutely
    positioned over the last of it, on a pill mixed from the surface role. With
    no ratio the strip is as tall as its content, there is no promise, and they
    stay in the flow.

## 0.16.0

### Minor Changes

- f79bdc3: tokens-antd: a gated control is semantically off and interactively ALIVE — it can be tapped, focused, and can say why it will not do the thing

  `GatedControl` handed callers `bind.disabled` and its own JSDoc told them to spread it straight onto the control. That produced an html-`disabled` element, which fires no events in any browser: it cannot be clicked, cannot take focus, cannot be described to a screen reader that never reaches it, and cannot carry the one gesture that mattered — the tap that should open the sign-in door standing behind the gate. Every gated control across the ~20 pairs using it was inert, and the wrong instruction was half the defect: the docs taught the shape that broke it.

  Measured on a live deployment: an anonymous visitor taps the favourite heart and nothing happens at all — no sentence, no tooltip, no door (walker defects D45/D72).

  **The corrected contract.** While the gate is shut a control is now `aria-disabled="true"` and NOT html-disabled, so it stays focusable and keeps receiving events. The ACTION is suppressed by `GatedControl` itself, in a capture-phase wrapper (`display: contents`, so no pair's layout moves by a pixel): the caller's `onClick`, keyboard activation, typing, IME input, paste and drop are swallowed before the control sees them. Callers write their handlers exactly as if the gate did not exist. The activation comes back as the new `onBlockedActivate`, which is where a pair opens its door. The reason stays where it was — visible text wired by `aria-describedby` — and where a `PaneGate` pools it into one footnote, the gesture now brings a `role="status"` copy of the sentence back to the control it belongs to. A blocked `GatedButton` keeps antd's exact disabled paint (its own `-disabled` class, which sets no `pointer-events`), so nothing about any screen looks different.

  `GatedControlProps.whenBlocked` holds the two deliberate opt-outs, neither of them the default:

  - `"inert"` — html `disabled`, for the rare control that must be switched off at the browser level. `attributes-react`'s catalogue lock is the one place in the fleet that asks for it, and now says so.
  - `"annotate"` — the control stays fully usable and only gains the sentence, for a gate that judges the VALUE rather than refusing the person: `calendar-react`'s slot-length field must stay editable, because editing it is how the reason goes away, and `search-react`'s sort must still pick the options that are not the blocked one.

  `useBlockedButtonClassName()` is exported for render-prop call sites that paint their own button and want the same unavailable look rather than a second grey.

  **⚠️ The readiness-signal hazard, and its cure.** `element.disabled` is now permanently `false` on every gated control in the fleet. Any test using it as a readiness signal — `await waitFor(() => expect(save.disabled).toBe(false))`, meaning "wait until this is allowed" — returns instantly and mis-times SILENTLY: every assertion after it reads an unseeded component, and the failure looks like broken product logic rather than a gate that had not opened. One pair's suite went green → 21 failures across unrelated files on exactly this. Wait on the stamp instead, which is what such a wait was always asking:

  ```ts
  await waitFor(() =>
    expect(
      screen.getByTestId("save-gate").getAttribute("data-stapel-gated")
    ).toBe("available")
  );
  ```

  `data-stapel-gated="available" | "blocked"` is on the wrapper of every gated control in all three modes (`GatedButton` names it `<testId>-gate`). For a point assertion on one element, read `aria-disabled`. Never `disabled`.

  **ChoiceChips** carried the same defect on its own chips and is fixed the same way: a chip at the cap is `aria-disabled` and focusable, and the tap is refused in the handler, so the row's sentence reaches a keyboard.

  **The consumers.** Every `GatedButton` call site (64 imports across 20 pairs) is fixed with no code change — the correction is in the substrate. The render-prop call sites that consumed the binding field-by-field now spread it whole: `billing-react`'s auto-recharge switch, `calendar-react`'s RSVP buttons, `moderation-react`'s sanction checkbox, `notifications-react`'s push switch, `attributes-react`'s at-max add button. `tasks-react`'s assignee picker is a host slot rendering its own control out of reach of the suppression, so it is handed a plain verdict on purpose. `workspaces-react` had two hand-rolled gates that never went through `GatedControl` at all — a row-action column and the create button on a failed roster read — and both now use the same anatomy.

## 0.15.0

### Minor Changes

- e1c517a: The skin component registry — the substrate's second restyle layer (owner
  mandate 2026-08-31; design doc `docs/skin-component-registry.md`).

  `@stapel/tokens-antd/skin` gains `SkinProvider`: a host registers a
  replacement `Button`, `Input` and/or `Dialog` surface ONCE, at the app
  root, and every substrate render below it — `GatedButton`, `ErrorAlert`'s
  retry, `SkinConfirm`'s arms, `RowActions`, `PermissionSheet`, the picker
  footer and search box, `SkinNumberField`, `CountedInput`, `SkinDialog` and
  everything composed on it — draws the host's anatomy instead of antd's.
  Tokens keep answering "what colour"; the registry answers "what IS a
  button". New exports: `SkinProvider`, `SkinButton`, `SkinInput`,
  `useSkinComponents`, and the slot contracts `SkinButtonProps`,
  `SkinInputProps`, `SkinDialogSlotProps` (typed props plus documented
  anatomy duties, checked in dev builds with a loud `console.error` per
  violation). With no provider the markup is byte-identical to 0.14 — pinned
  by pre-change snapshots.

  attributes-react, listings-react and drive-react migrate their default
  skins' direct antd `Button`/plain-`Input` imports to the registry-resolved
  `SkinButton`/`SkinInput` (alias-only import diffs, zero JSX changes) and
  raise their `@stapel/tokens-antd` peer floor to `>=0.15.0`, so a host-level
  registration reskins these pairs completely with no pair wiring.

## 0.14.0

### Minor Changes

- 3a1759b: Control SHAPE becomes a host token axis, read live like every colour role.

  Mechanism decision (checked against the schema first, per §68 "one
  dictionary"): the radius and type axes ALREADY exist — the generator emits
  `--stapel-radius-*` and `--stapel-font-size-*` from `scales`, and the bridge
  roles (`bridgeRadiusRole`/`bridgeFontSizeRole` = `md`) already name which
  step antd's seeds map to — so NO `--stapel-control-radius` /
  `--stapel-control-font-size` twins were minted: `toAntdTheme` now reads the
  existing `--stapel-radius-md` / `--stapel-font-size-md` LIVE off the
  document (fallback: the compiled-in 8 / 16, exactly as before). Control
  HEIGHT had no axis at all, so the dictionary grew one instead of the bridge
  inventing a private name: `@stapel/tokens` adds `scales.controls`
  (`height: 32`, `height-phone: 44`) to `theme.default.json`, the generator
  emits `--stapel-control-height` / `--stapel-control-height-phone` beside the
  other scales (tokens.ts exports `controls` + `ControlAxisName`; manifest
  lists the scale), and a host overrides control height the same way it
  overrides its brand — edit `stapel.theme.json`, regenerate.

  `@stapel/tokens-antd`: `toAntdTheme` sets `controlHeight` from the live
  `--stapel-control-height` (default 32 — antd's own seed, so an un-themed
  host renders byte-identically); `SkinTheme`'s phone touch floor reads
  `--stapel-control-height-phone` live (new export `livePhoneControlHeight`;
  `phoneTouchFloorCss` gains an optional height argument;
  `PHONE_CONTROL_HEIGHT` stays exported at the dictionary's 44 default). The
  live reads follow the existing mode-match discipline (`readLiveCssVar`):
  absent property, no DOM, or a document in the other mode → today's exact
  values.

### Patch Changes

- Updated dependencies [3a1759b]
  - @stapel/tokens@0.7.0

## 0.13.0

### Minor Changes

- 45cdc5a: `SkinPickerSheet` gains `onEndReached` — the sheet's half of paging through
  a server-paged vocabulary. It fires when the end of the list is on screen
  (from whichever ancestor actually scrolls, via a capture listener), and
  fires again on every further scroll: the caller owns the fetch, the
  de-duplication and knowing when the level is exhausted.

## 0.12.0

### Minor Changes

- e2ec0f2: The substrate a field-level picker is built out of: one recency hook, four controls.

  `ChoiceChips` also takes the field's `id`, landed on the FIRST chip — the
  group's focus target, the way a radio group's label points at its first
  input — with an explicit per-chip accessible name so the field's label
  cannot override what the chip answers. A composer that reveals "the first
  unanswered field" by element id gets a focusable control, not a wrapper
  `<div>` that swallows the focus call. `SkinNumberField` and `CountedInput`
  accept `ariaRequired` for the same reason: the one attribute a required
  field owes its own control is contract, not a caller's DOM-poking effect.

  Every value kind in the catalogue — 2132 reference selects, 795 inline selects,
  multiselects, numbers with units, VIN-like strings — was being drawn by each
  pair out of raw antd, and the same four decisions were being re-taken with
  different answers per package. They are taken once here.

  **`@stapel/core` — `useRecents(scope, { max })`.**
  The codes a person picked last, most recent first, deduped, capped, surviving a
  reload. Headless on purpose: "the four makes you last chose, on top of the list"
  is the same product rule in an attributes ref editor, a vocabulary term control
  and (next) a search facet, so it cannot live in any one of them and must not
  live in the antd bridge either. It persists through the `PersistStorage` ladder
  that is already here (IndexedDB → localStorage → memory), never touches a
  storage global directly, reads nothing during render (so a server render and
  the client render that must match it are both an empty list), and never throws:
  a refused backend, a full quota or a corrupt stored value costs the memory, not
  the picker. Two controls on one scope share a list without a round trip.

  **`@stapel/tokens-antd/skin` — `ChoiceChips`, `SkinPickerSheet`,
  `SkinNumberField`, `CountedInput`.**
  Four design-system rules, each stated once where every antd skin already
  inherits from:

  - **A handful of options is picked INLINE**, as 44px chips that wrap and never
    truncate a label mid-word. A chip that cannot be chosen states its reason as
    visible text under the row, once per distinct sentence, with
    `aria-describedby` pointing at it — the shape `GatedControl` and `PaneGate`
    already use, because a disabled control receives no pointer events and a
    tooltip on it is an explanation nobody can read.
  - **A LONG list is picked in a bottom sheet with a search box, never a
    dropdown.** `SkinPickerSheet` composes `SkinDialog`, so it is a sheet on a
    phone and a modal above the tablet breakpoint, with the swipe, the focus trap
    and the safe-area padding already solved. Single-select answers and closes on
    the tap; multi-select holds a draft and commits it on a footer button that
    carries the count it is about to keep (and no count at all at zero, where
    "Done · 0" would read as a broken counter). It models four states a `Select`
    never had: loading (the commit is not blocked — what is already chosen is
    still chosen), empty, capped at 200 rows with a tail row that says so, and
    `listStale` — rows that no longer answer what is in the search box are dimmed
    and made inert, so nobody picks the previous query's fourth row believing it
    is this query's. Two pairs had improvised that last one; it is a first-class
    prop now.
  - **A numeric field raises the numeric keypad, wears its unit as a suffix that
    is never part of the value, and treats min/max as a HINT.** `SkinNumberField`
    is deliberately not antd's `InputNumber`, which clamps: typing 9 towards 95 in
    a max-50 field leaves 9, and a blurred 120 becomes 100 with no sentence
    anywhere saying so. Out of range is the caller's validation to display, beside
    the field, in words — and the raw text is kept, so a half-typed `1.` does not
    snap back to `1` and `1.5` can be typed at all.
  - **A length limit is a live counter, never a silent cap.** `CountedInput`
    counts Unicode code points — the unit the backend validates in — and never
    sets the DOM's `maxlength`, which counts UTF-16 units and would stop somebody
    two emoji short of the real limit with no message at all. `normalize` runs
    where foreign text enters (the paste, at the cursor) and once more on blur,
    never per keystroke.

  Demos for all four at 390px, including the states that only exist because
  nothing is being enforced silently: a stale list, a capped list, a number past
  its stated range, a counter reading 19 / 17.

### Patch Changes

- 3d42267: `SkinNumberField` and `CountedInput` accept `ariaRequired` — the one
  accessibility attribute a required field owes its own control, stated as part
  of the contract instead of left to a caller's effect poking the rendered
  input. Absent by default; nothing else changes.

## 0.11.0

### Minor Changes

- 8d1e20f: The phone dock stops truncating its labels, stops covering the footer, and the
  phone SERP gets a one-line toolbar instead of four stacked rows.

  **A compact label for a compact chrome.** `NavEntry.shortLabelKey` (core) is an
  optional second i18n key a manifest declares when its menu label cannot fit a
  dock cell. A five-item dock at 390px gives each destination about ten
  characters, and a label written for a menu row ellipsizes mid-word — a
  destination a person has to guess at, which is the one thing a dock must not
  produce. A key and not a length hint, because which words survive the cut is a
  translator's judgement: the useful short form of "Post a listing" is the verb,
  of "My listings" the noun, and no truncation rule finds either. `resolveNav`
  carries it through, `<NavDock>` prints it and keeps the LONG label as the
  link's accessible name; `listings-react` declares one for `compose` and `mine`.
  The dock also drops its inter-cell gap and one inset step — 24px given back to
  five labels — and `scripts/gen-nav-manifest.mjs` validates the new field.

  **The clearance belongs to the page, not the content.** The island is fixed
  over the last thing on the page, and the last thing is the footer. Reserving
  `DOCK_CLEARANCE` on `<Layout.Content>` cleared the final card and left the
  footer's legal links permanently under the island. `<PublicShell>` reserves it
  on the page column instead, and only when `dockRenders(nav)` says an island
  will actually be drawn — a one-entry nav used to get a strip of empty page
  under a dock nobody rendered.

  **A phone toolbar that is one row.** `<SearchResultsPane header="compact">`
  gives the toolbar its own line and puts the count directly above the cards as
  their caption, with the heading visually hidden but still in the document
  outline; the banner shape (heading | count + toolbar) is unchanged and
  remains the default. `<SortSelect compact>` drops the caption and the 200px
  floor so the control shares a row, and moves the blocked `distance` option's
  REASON into the option's own label — on a phone, where that refusal is most
  common, a separate reason row costs a band of viewport above the first result.
  `<FilterChips>` takes `geoChip={false}` for a surface that already states the
  location above it (the phone SERP mounts `<LocationSummaryLine>`, and the two
  together asked about one filter twice), and renders NOTHING when it would be a
  row of one button — a free-text query has no category, so the server returns no
  facet plan, and the row was a lone circle floating between two working filter
  affordances. `<LocationSummaryLine>` says "Filters", not "All filters": that
  end of the row shares 390px with a place name.

  **Tiles say which category they are.** `<CategoryTileGrid>` draws the
  category's own initial where art is missing, instead of a muted disc. A live
  catalogue put nine identical grey discs on one landing — every category there
  carries an empty `carousel_icon`, which is the state every catalogue is in
  until somebody uploads art — and a grid of them reads as nine images still
  loading. A letter cannot be mistaken for a pending image, and every tile
  differs from every other.

  **`visuallyHidden`** (tokens-antd `/skin`) is the fleet's one off-screen-but-
  announced style. It was written twice before, in `calendar-react` and
  `search-react`, and the two disagreed on `clip-path` versus the deprecated
  `clip`; both now import it.

## 0.10.0

### Minor Changes

- 5f9b005: Refusing geolocation is no longer a dead end in the location field.

  A night e2e run on a live storefront found that a seller who declines the
  location pre-prompt cannot file a listing at all: "Not now" closed the sheet
  and left the field empty, the next tap re-asked the same question, and a
  browser prompt that was opened and never answered left the sheet spinning in
  its `prompt` arm forever. Without a place, Publish never enables.

  The measured cause of the last one is a spec detail worth writing down: the
  Geolocation spec stops `getCurrentPosition`'s `timeout` clock while the
  permission decision is pending, so a prompt nobody answers calls **neither**
  callback, ever — verified in Chromium, where an ungranted context never
  settles while the same call under a granted permission rejects with `code: 3`
  after exactly its `timeout`.

  - **`usePermission`** now always settles. `request()` waits for the attempt,
    but gives up once `decisionTimeoutMs` (new option, default 20s) has passed
    _and_ the Permissions API still reports the question open — so an unanswered
    prompt hands control back instead of hanging, while a slow GPS fix the
    person actually allowed is never cut short.
  - **`PermissionSheet`** renders `fallback` in every arm but `granted`, not
    only when the capability is blocked. The way around was previously offered
    only after a refusal had been recorded, which left "Not now" — the answer
    the sheet's own way out invites — as the one answer with nothing behind it.
  - **`LocationField`** treats every exit from the sheet as the door it always
    documented: dismissing it, or an unanswered browser prompt, opens the picker
    on the IP centre. The position only ever centred the map. The pre-prompt is
    also asked once per field rather than on every tap.

## 0.9.0

### Minor Changes

- 746b74e: `SkinCarousel` — the fleet's one swipe primitive, on native scroll-snap.

  A horizontal photo strip is a design-system shape, not a listings feature: the
  result card, the listing page, a category rail and a shop's promo row all want
  the same strip, and the moment two of them hand-roll it a product has two
  different swipe behaviours in it. It joins `SkinDialog` in the substrate for
  the same reason that one is there — `@stapel/tokens-antd` is the package every
  antd default skin already depends on.

  There is no gesture code, and that is the design. The strip is a scroll
  container with `scroll-snap-type: x mandatory` and slides on
  `scroll-snap-align: start`, so momentum, the fling curve, the rubber-band at
  both ends and the tap-that-must-not-become-a-drag are the platform's, tuned
  per OS. What that buys for free: trackpad and shift-wheel scrolling on a
  desktop, the browser's own scroll-into-view when Tab lands on a control inside
  slide four, and a screen reader's normal reading order — the slides are IN the
  document, never swapped by state.

  - `peek` (default on, `SKIN_CAROUSEL_PEEK` = 8%, or a CSS length, or `false`)
    keeps the EDGE of the next slide on screen. That sliver is the only thing
    telling a visitor there is more, and it is what people swipe at.
  - `aspectRatio` fixes the shape of one slide well, so a gallery does not change
    height as each image lands.
  - `dots` draws a position indicator that is `aria-hidden` and holds no buttons:
    a tappable dot needs a name per dot, which is i18n copy the token bridge
    cannot invent, and the strip's list semantics already announce "item 3 of 12"
    in every locale with no key to register. The indicator follows the scroll on
    one rAF-coalesced measurement per frame and re-renders only when the index
    actually changes; a strip with neither `dots` nor `onSlideChange` attaches no
    scroll listener at all.
  - `label` is a REQUIRED prop, the same contract `SkinDialog.dismissLabel`
    states — an unnamed scrollable region is announced as nothing.

  The scrollbar is hidden (`SKIN_CAROUSEL_STYLE_HREF` / `skinCarouselCss()`, one
  hoisted sheet per document), which is only safe because the strip itself is a
  focusable scroll container: a keyboard reaches it and the arrow keys scroll it.
  Colours are `cssVar()` role references carried in `--skin-carousel-*` custom
  properties, so light and dark are correct by construction and one static sheet
  serves a page full of carousels.

  New from `/skin`: `SkinCarousel`, `SkinCarouselProps`, `SKIN_CAROUSEL_PEEK`,
  `SKIN_CAROUSEL_STYLE_HREF`, `skinCarouselCss()`, and the four class-name
  constants (`SKIN_CAROUSEL_CLASS`, `…_STRIP_CLASS`, `…_SLIDE_CLASS`,
  `…_DOTS_CLASS`, `…_DOT_CLASS`).

## 0.8.1

### Patch Changes

- b802daf: The skin repaints when the host brand attribute changes.

  `@stapel/tokens`' generated `tokens.css` keys on two attributes of `<html>` —
  `data-theme` picks the side, `data-brand` picks the scoped ramp
  (`:root[data-brand="…"]`) — and both move the same live `--stapel-<role>`
  values `SkinTheme` builds antd's token bag from. `SkinTheme` subscribed to the
  first and not the second, so a host that resolves its brand at runtime (a site
  provider stamping `data-brand` in an effect, i.e. after the render that already
  built the theme) got antd controls — primary buttons, focus rings, links —
  frozen in the brand the page booted with, until something unrelated re-rendered.

  `SkinTheme` now follows both attributes, and the theme cache is keyed on the
  brand scope as well as on the live brand value (two scoped ramps may share a
  `--stapel-brand` and differ in every other role). New exports for a consumer
  that caches anything built from the live custom properties: `BRAND_ATTRIBUTE`
  and `hostBrandScope()` from the root, `useHostBrand()` and
  `subscribeHostBrand()` from `/skin`. One MutationObserver now serves the whole
  document for both attributes, dispatching per attribute, instead of one per
  mounted skin.

  Hosts carrying a private `data-brand` observer to force the repaint can drop it.

## 0.8.0

### Minor Changes

- 481db42: **A browser permission is now asked for once, in one place, by the substrate.** `usePermission(kind)` in `@stapel/core`; `PermissionSheet` and `PermissionGate` in `@stapel/tokens-antd/skin`.

  A permission prompt is a single line the product cannot write, fired once, with no second chance: _"example.com wants to use your location"_, Allow / Block. Everything that makes it answerable — why we are asking, what happens if you say no, and where the switch is once you have — has to be said BEFORE it, by us. Fire it cold on page load and it is refused by reflex, and a refusal is **permanent**: the browser will not ask again, however many times the button is pressed.

  Nothing in the fleet held any of that. The only permission-aware code that existed was geo-react's `useBrowserPosition`, which owned one kind and one of its four refusals; a chat pair wanting `notifications`, a composer wanting `camera`, a recorder wanting `microphone` each had a `try { … } catch { }` and its own guess about what the catch meant.

  **`usePermission(kind)` — `@stapel/core`, headless.** `geolocation` / `camera` / `microphone` / `notifications`, as five states rather than a boolean:

  - `granted` — use it.
  - `prompt` — not asked yet. Explain first. **Not a refusal**; a product that renders it as one shows an error to somebody who has simply never been asked.
  - `denied` — refused, and terminal. Say where the switch is; offer the way that does not need the capability.
  - `unknown` — the browser will not say in advance (Safari answers `navigator.permissions.query({name: "camera"})` with a `TypeError`; Firefox knows `geolocation` and `notifications` and not the media pair). Ask and find out — a different state from `prompt`, because it cannot be pre-flighted.
  - `unsupported` — no such capability here (old browser, insecure context, no camera on the device), or the DEPLOYMENT turned the offer off with `offered: false`. Render the fallback, not a disabled control: there is nothing the person can do about it.

  Three details the four ad-hoc copies each got differently. `request()` **resolves** with the resulting status and never rejects, because every caller of it is inside a click handler. Notifications are read off `Notification.permission` rather than the Permissions API — synchronous, older, and the one kind whose answer is reliably available everywhere. And there is no "request permission" API for geolocation or media: the prompt appears because you asked for a position or a stream, so `options.requester` lets a caller that already makes that call pass its own, and the browser is asked **once** instead of twice. Without one, the hook makes the smallest call that provokes the prompt — and stops the media tracks afterwards, because the prompt was the point and a live track leaves the recording indicator on.

  **`PermissionSheet` / `PermissionGate` — `@stapel/tokens-antd/skin`.** The pre-prompt is a `SkinDialog`, so it is a bottom sheet on a phone and a modal above it without this file choosing. The way out says "Not now", not "Deny" — the browser has not been asked yet and the button must not read like an answer to it.

  The refusal is handled in the same surface: on `denied` the sheet does **not** close onto a dead end. It swaps to the guidance for turning the capability back on and renders the `fallback` — the way forward that does not need it (a search field where the position would have been, an upload button where the camera would have been). The Allow button is **gone** rather than disabled: `GatedControl`'s rule about showing a blocked control's reason is for gates the person can open, and this one they cannot, from here.

  `PermissionGate` is the whole ask as one element — trigger, pre-prompt, granted content, fallback — and `askOnMount` is **off** by default, because a question nobody invited is the thing this component exists to stop.

  Copy: core's UI floor gains `PERMISSION_COPY_KEYS` — a title, a why and a denied-guidance sentence per kind, in en/ru/es, seeded under every locale by `createI18n`. A pair gets an answerable question with zero wiring; a product with a better sentence passes a prop or registers the same key. The token bridge still invents no English of its own.

  Both size budgets moved deliberately and the reason is recorded in `package.json`: core 12 → 13.5 KB (12.6 KB actual), and the skin subpath stays under its 16 KB at 9.1 KB.

  Exported for the chat wave: `usePermission`, `PERMISSION_KINDS`, `permissionSupported`, `PERMISSION_COPY_KEYS` from `@stapel/core`; `PermissionSheet`, `PermissionGate`, `permissionIsBlocked`, `PERMISSION_ALLOW_TESTID`, `PERMISSION_DISMISS_TESTID` from `@stapel/tokens-antd/skin`.

### Patch Changes

- Updated dependencies [042a088]
  - @stapel/tokens@0.6.0

## 0.7.0

### Minor Changes

- d3c98a1: The third visual pass traced its remaining defect classes to the substrate; this release closes them where they were traced.

  - **A nested bare `SkinTheme` inherits the pin above it.** `mode` resolves `props.mode ?? inherited.mode ?? liveMode`: a demo pinning `mode="dark"` around a self-wrapping surface no longer renders that surface light (search: 16 of 29 dark shots; reviews' sign-in door; geo's `--dark` guard).
  - **The phone touch floor reaches every control.** `PHONE_TOUCH_FLOOR` raises `controlHeightSM` to 44 as well, puts `Rate` stars on a 44px pitch and checkbox/radio boxes at 24px; `phoneTouchFloorCss` (hoisted once, scoped under `[data-stapel-skin-phone]`) gives rate stars, checkbox/radio rows, clickable tags and list/menu rows a 44px hit area.
  - **Status surfaces from the `*-bg` / `*-border` roles.** `toAntdTheme` maps `colorSuccessBg`, `colorWarningBg`, `colorErrorBg`, `colorInfoBg` and their borders/hovers from the token JSON instead of antd's palette derivation — the khaki warning and sage success are gone. `colorPrimaryBg`/`Hover`/`Active` come from `brand-subtle`/`brand-hover`/`brand-active`.
  - **Dark primaries readable.** `colorTextLightSolid` is the `text-on-accent` role (near-black in dark), so a primary button's label holds AA on the lavender dark fill; `Tooltip` keeps a light label in both modes. Tested with a WCAG contrast assertion.
  - **The sheet fits its content up to 90dvh**, body scrolls, footer pinned (`sheetSizingCss`, `SHEET_MAX_HEIGHT`) — no more 378px sheet clipping mid-sentence with the primary below the fold.
  - **New primitives:** `Pane` / `Page` (the measure and padding scale; `PANE_MEASURES`), `StatusTag` (one treatment per status family), `RowActions` (wrap between buttons, never inside a word; overflow into a sheet on a phone), `PaneGate` (one refusal per pane; pools identical per-control reasons through `GateReasonScopeContext`), `ListRow` / `CardHeader` (`min-width: 0`, wrap not truncate, badge and actions slots), `DataTable` (table or cards by element width).

  Additive: every existing export keeps its signature. Peer `@stapel/core >=0.18.1` for the `more` / `actions` floor keys `RowActions` reads.

### Patch Changes

- e617a05: **A dialog is now themed where it is PAINTED.** `SkinDialog` and `SkinConfirm` carry the skin theme into their own portal, so a dialog no longer depends on the caller having wrapped it.

  A dialog portals to `<body>`, so the `ConfigProvider` it paints under is the one above the `<SkinDialog>` ELEMENT — beside the trigger — not the one wrapping the screen's panel. Every pair that did not wrap the dialog itself shipped a dialog on antd's default LIGHT algorithm over a dark app: the third visual pass found it in calendar, docs and chat, and its first reading ("three sheet implementations, one of them theme-aware") was wrong — all three already rendered through `SkinDialog`; only the wrapper differed.

  - `SkinDialog` renders `SkinTheme surface="bare"` around the antd component (so the PANEL, its header, its close button and its footer are on the right algorithm — not only the body) and again inside the portal, where it stamps `data-stapel-skin-mode` on the painted content.
  - The mode is the nearest enclosing `SkinTheme`'s, and the live document mode when there is none — the same order `SkinTheme` itself uses, so a screen that pins `mode="dark"` keeps the pin through the portal.
  - A caller that already wraps its dialogs keeps working and pays nothing: `AppliedThemeContext` makes the nested wrapper a plain `<div>` with no second provider. The outer wrapper is `display: contents`, so it adds no box to the row the trigger sits in.
  - The sheet's grab handle reads `colorFillSecondary` from inside the sheet, so the chrome is painted from the panel's own tokens.
  - No `stapel/dialog-needs-theme` lint rule: a rule could only ask the next pair to write by hand what the substrate now writes for it, and it could not see the case that actually shipped — a `SkinTheme` that is in the file but does not enclose the dialog element. Recorded in `no-bare-dialog`'s docblock.

  Internal: the viewport rule (`useDialogSurface`, `MODAL_MEDIA_QUERY`) moved to `skin/dialogSurface.ts`, since `SkinTheme` and `SkinDialog` now both read it. Both are re-exported unchanged from `@stapel/tokens-antd/skin`.

- 61e8615: The two additive items the account-group builders filed against the substrate.

  - **`useElementWidth(ref, { thresholds })` is exported from `@stapel/tokens-antd/skin`** — the fleet's one element-width measurement. Five packages wrote their own this wave (`billing-react/src/default/elementWidth.ts`, `calendar-react/src/default/useElementWidth.ts`, `docs-react/src/default/useSplitLayout.ts`, `geo-react`'s `TileMap`, `gdpr-react/src/default/DataTable.tsx`), each with its own answer to what a zero width means and what an unmeasured box means. Both are stated once here: zero is not a measurement (a `display:none` box must not stick to its narrow arm), and unmeasured is `undefined` — `width` and every named threshold — so a caller states its own seed (`below.cards ?? phone`) instead of inheriting somebody else's guess. `DataTable` and `Pane` now read it, and `Pane`'s gutter step follows the pane's OWN width rather than the viewport: a 360px column on a desktop gets the tight gutter.
  - **`ErrorAlert`'s actions stack under the message in a narrow box (VC-B6).** antd puts `action` in a column beside the message; below `ACTION_STACK_BELOW` (the `narrow` measure, 576px) of ELEMENT width the retry moves under the message and detail instead, so the sentence keeps the full width of the alert. Measured in Chromium: the message column in a 390px box goes from the squeezed ~110px to 300px, while a 900px box keeps the action column. The alert is wrapped in a measured `<div data-stapel-error-actions="inline|stacked">`; `data-stapel-error="block"` stays on the alert itself.

  Additive: every existing export keeps its signature.

- Updated dependencies [f9d8b66]
  - @stapel/tokens@0.5.1

## 0.6.0

### Minor Changes

- 350f61f: `/skin` becomes the shared skin substrate: the rules every antd default skin inherits instead of re-deciding.

  Nine pairs carried a copied `src/default/theme.tsx`; fifteen carried a copied `ErrorAlert.tsx` in six flavours; nine sites rendered a `Popconfirm` on a phone; blocked controls explained themselves in tooltips nobody can hover. Each of those is a design-system decision re-taken per component, and a decision re-taken is not a decision. This release states each one once, in the package every antd skin already depends on.

  - **`SkinTheme` + `useThemeMode()`** — the ONE self-theming wrapper. `mode` defaults to the document's LIVE `data-theme` (reactive: `useSyncExternalStore` + a MutationObserver), never `"light"`, so a runtime toggle re-themes mounted skins and a dark deployment is dark on the first frame. It paints its own surface (`raised` by default, `base`, or `bare` to opt out) so typography never lands on a host page of the other side, and on a phone it raises antd's `controlHeight` to 44px so every control in every pair is a touch target.
  - **`SkinConfirm`** — a confirmation is a dialog: a bottom sheet on a phone, a small modal on desktop, through `SkinDialog`. Controlled (`open`, `confirming`), `danger` variant (red, cancel focused first, backdrop does not answer), labels from core's floor unless the action names itself.
  - **`ErrorAlert`, `EmptyState`, `LoadBoundary`, `LoadList`** — the union of the fifteen copies' props (`error` described, `thrown` raw, `message`, `onRetry`, `onDismiss`, `action`, `variant="block"|"inline"`), a designed empty state (icon, title, hint, action), and `matchLoad`/`matchList` as components with default loading/failed/empty arms.
  - **`GatedControl` / `GatedButton`** — a control plus its `ActionAvailability` reason as visible text beside it, linked by `aria-describedby`. Never a tooltip: a disabled button is not hoverable or focusable.
  - `useDialogSurface` documents why a DIALOG reads the viewport while everything inside a box measures the box.
  - `THEME_ATTRIBUTE` is exported from the root.

  Peer: `@stapel/core >=0.17.0` (the substrate's copy comes from core's `stapel.ui.*` floor in en/ru/es). `@stapel/eslint-plugin`'s `no-bare-dialog` gains `Popconfirm` in its own release.

- 407a6e3: `SkinConfirm` — a confirmation is a dialog, not an anchored popover.

  `Popconfirm` is the same defect the sheet rule was written for, in a smaller
  hat: it positions itself beside its trigger and sizes itself to desktop prose,
  so on a 390px phone it renders half off-screen or on top of the row being
  confirmed, with its Ok/Cancel targets under the touch minimum — and two of the
  fleet's thirteen sites had one floating over a bottom sheet.

  `SkinConfirm` is a `SkinDialog` with a question, a body and two answers, so it
  is a sheet on a phone for free and needs no second decision about shape. A
  destructive answer sets `maskClosable={false}`, because on a phone the backdrop
  is most of the screen and that particular dismissal is permanent. The
  destructive verb takes its own label rather than reusing the trigger's:
  "Remove" on a row and "Remove" as the irreversible answer are one word doing
  two jobs.

- 308e3d6: `SkinTheme` stops charging per instance, and the design-system scale rides the edge a skin already declares.

  **The cost.** `forms-react` reported its one full-skin test going ~1.8s → past vitest's 30s default on migrating to `SkinTheme`, and guessed the antd theme scope was being regenerated every render. It was not the renders — the memo was already there — it was the boundary: the memo was per COMPONENT, so ten skinned parts on a screen built ten deep-equal-but-distinct `ThemeConfig` objects (fifteen `getComputedStyle` reads each), and a list whose rows wrap themselves built one per row. Every distinct config is a fresh antd `ConfigProvider`, measured at ~9ms of mount apiece in jsdom. The doctrine tells pairs that "parts may wrap themselves AND be wrapped" costs nothing extra, so the substrate now makes that true instead of the pairs paying for it:

  - one config object per distinct answer (mode × phone × the host's live token scope), shared process-wide, keyed on the host's own `--stapel-brand` so a customized or late-arriving `tokens.css` still wins;
  - a nested `SkinTheme` whose answer is the one already applied above it renders its painted root and **no provider at all** — it never touches the cache or the DOM to decide. A nested skin pinning the other `mode` still gets its own, as it must;
  - `toAntdTheme` resolves all fifteen roles through ONE `getComputedStyle` handle instead of fifteen;
  - `useDialogSurface` keeps one `MediaQueryList` instead of building one per render of every consumer — `useSyncExternalStore` asks for the snapshot on every render, and `SkinTheme` is a consumer.

  Measured in `test/skinThemePerf.test.tsx`: 200 self-wrapping rows went 1.8s → 83ms of mount, and the regression is held by counting theme BUILDS (a whole number that does not move with the machine), not by a stopwatch.

  One behaviour nuance: a foreign `ConfigProvider` deliberately interposed between two `SkinTheme`s is no longer overridden by the inner one. `src/default/**` has no such providers by doctrine; a skin that means to override declares it on its own `mode`.

  **The scale.** `@stapel/tokens` is a runtime import of `src/default/**` in twenty packages — `stapel/no-raw-dimensions`' autofix writes it, 274 times this wave — and not one pair declares it; it resolves only because this package depends on it and the tree happens to hoist. Rather than a twenty-first declaration, `spacing`, `radii`, `fontSize`, `fontWeight`, `breakpoints`, `breakpointForWidth`, `mediaQuery` and `cssVar` (plus their types) are re-exported from the root here — the census of what skins actually use. A pair's design-system dependency list stays exactly `@stapel/tokens-antd`, and the `@stapel/tokens` version in play is the one this bridge's colour mapping was built against. `colors`, `elevation`, `typography` and the raw ramps stay where they are: a skin reaching for a hex has left the bridge. The reasoning, and the two rejected alternatives, are in the root export's docblock.

  Also new: `hostBrandFingerprint(mode)`, the one-property probe of the host's live token scope that makes the theme cache safe.

- 95e8eec: A new `/skin` subpath: `SkinDialog`, the one dialog surface the fleet renders through.

  The owner's ruling — on a phone a modal is a bottom sheet; modals are
  tablet/desktop only. That is a design-system decision, and a design-system
  decision re-taken in every component is not a decision: of the eleven `Modal`
  sites in the pairs' default skins, eight rendered a centred desktop modal on a
  390px phone, and the three that got it right had each hand-written their own
  `isPhone ? <Drawer> : <Modal>` branch, giving the fleet three different sheets.

  This package is the only one every antd default skin already depends on, so it
  is the only place the rule can be stated once and inherited by all of them
  without inverting the dependency graph. The root export is unchanged — still
  pure functions, no components; a host that only wants the theme mapping never
  loads a component.

  The sheet is a sheet, not a drawer that comes from the bottom: swipe-to-dismiss
  with a distance threshold and a flick floor, a real `<button>` grab handle so
  the gesture has a keyboard and screen-reader equivalent, safe-area inset
  padding, `overscroll-behavior: contain`, and a `dvh` height cap (mobile
  Safari's `vh` is the tallest the viewport ever gets, so a `90vh` sheet hides
  its own footer under the browser chrome). `dismissible={false}` draws no way
  out at all — for the one shape that genuinely has none — rather than an
  affordance that is offered and inert.

  The surface is read through `useSyncExternalStore` on one `matchMedia` against
  `@stapel/tokens`' own `tablet` breakpoint, so the FIRST client render is
  already right; `useBreakpoint()` returns `undefined` until an effect runs,
  which painted a desktop modal for a frame on every phone. `useDialogSurface()`
  is exported for a skin that cannot use the component (an imperative
  `Modal.confirm`) and must still obey the same rule from the same source.

  Geometry sits on `.ant-drawer-content-wrapper`, the one panel element antd 5
  and antd 6 name identically (`styles.content` is deprecated in 6 and warns).

## 0.5.0

### Minor Changes

- 3ac8297: fix: the error surface a 500 puts on screen — readable, and in the user's language

  Two defects an owner hit behind a backend 500 on a live sandbox, both fixed at
  their root rather than at the one alert that showed them.

  **The alert was unreadable on a dark deployment.** `@stapel/tokens-antd`'s
  `readLiveCssVar` served the host's LIVE `--stapel-*` custom properties for
  whatever mode the caller asked for — but those properties resolve through the
  document's active `data-theme`, so they are the DOCUMENT's mode, not the
  caller's. A default skin defaulting `mode` to `"light"` inside
  `<html data-theme="dark">` therefore got antd's LIGHT algorithm (deriving
  `--ant-color-error-bg: #fff2f0`, near-white) welded to a LIVE DARK
  `--ant-color-text: #f4f5f7` — measured 1.00:1 contrast.

  - `resolveThemeMode()` (new export) reads the same `data-theme` attribute
    `@stapel/tokens`' `tokens.css` keys its dark block on. `mode` is now optional
    on `toAntdTheme`/`toAntdThemeConfig` and defaults to it.
  - `readLiveCssVar` serves a live value only when the document is in the mode
    being asked for; otherwise the compiled-in default for the REQUESTED mode.
    The bridge can no longer emit a blended theme.
  - Every `@stapel/profiles-react` default skin defaults `mode` to
    `resolveThemeMode()` instead of `"light"`, so it self-themes with no host
    wiring. Pass `mode` explicitly to pin a side.

  **The alert showed `Request failed with status 500`.** That is
  `parseErrorEnvelope`'s own diagnostic for a response with no error envelope (a
  Django 500 under `DEBUG=False` returns HTML) — the HTTP client's internals, in
  English, on a Russian UI. The one-dialect machinery existed but had no rung a
  query/mutation-driven skin could reach, and no catalogue behind the codes core
  itself mints.

  - `@stapel/core` now ships an error FLOOR (`stapel.http.*`,
    `stapel.transport.failed`, `stapel.error.unknown`) in en and ru, seeded by
    `createI18n` under every locale before any caller bundle — a host wires
    nothing, and any pair or host bundle registered later still wins the key.
  - `useErrorText()` (new export) folds ANY thrown value into that dialect in one
    call, which is what a skin holding `error: unknown` needed.
  - `formatFlowError` exposes the error's HTTP `{status}` to templates and widens
    core's OWN `stapel.http.<status>` codes to a class-wide `stapel.http.5xx`
    entry. Real backend codes are never widened — two different 404s stay two
    different states.
  - Default skins across profiles-react, auth-react, notifications-react and
    workspaces-react now render `useErrorText(...)` instead of `error.message`.

## 0.4.0

### Minor Changes

- a86ced9: §68 — colour tokens move to a neutral, design-system-agnostic role dictionary (`surface`/`surface-raised`/`surface-sunken`/`surface-overlay`, `text`/`text-muted`/`text-subtle`/`text-on-accent`, `border`/`border-subtle`/`focus-ring`, `brand`/`brand-hover`/`brand-active`/`brand-subtle`, `link`/`link-hover`, and `success`/`warning`/`error`/`info` × `{base, -bg, -border, -on}`). Breaking, shipped as minor per the postmortem versioning law (alpha, no stable consumers frozen on the old names yet):

  - **Old ad-hoc names are gone**: `accent`, `background-*-subtle`, `upperground-*`, `icon-*`, `text-invert`, `overlay`, and the whole L3 component-token tier (`button-primary-bg`, `card-bg`, `card-border`, `link-text`, ...) no longer exist. No compatibility alias layer — the dictionary is flat now: a role name IS the CSS var suffix (`--stapel-<role>`, no more `--stapel-color-<role>` + separate `--stapel-<component>`).
  - **The generator ships as a bin**: `@stapel/tokens` now exposes `stapel-tokens` (package.json `bin`), so a host runs it directly (`npx stapel-tokens --theme ./stapel.theme.json --out ./dir`) instead of vendoring/forking the engine. The engine itself moved from an unpublished `scripts/tokens-lib.mjs` into the published `src/gen/`.
  - **Merge-contract**: a host's `stapel.theme.json` deep-merges OVER `theme.default.json` (`mergeTheme`, unit-tested) — the host wins on every leaf it defines, everything else falls through to the default.
  - **Versioned Tailwind adapters** (owner follow-up, "Tailwind 5 won't break us"): the generator always emits a version-independent stable core (`tokens.css`, plain `--stapel-<role>` vars) plus addressable adapters — `tailwind@4` (default, `@theme`, no RGB) and `tailwind@3` (legacy, RGB triplets + a `theme.extend.colors` config snippet), both owned in the bin so a host never forks either. A future `tailwind@5` is one more adapter, additive.
  - **tokens-antd / tokens-mui** read the new roles directly (`colors["brand"]`, `colors["surface-raised"]`, ...) — the old `bridgeColorRoles` indirection table is gone since the neutral dictionary already speaks the bridges' vocabulary. `tokens-antd` keeps its live-CSS-var read (a host's brand colour flows through even to antd's seed-token derivation) and gains `colorTextTertiary`/`colorBgElevated` mappings (`text-subtle`, `surface-overlay`).

  Not published — versions bumped and changeset queued for the coordinator to publish after acceptance.

### Patch Changes

- Updated dependencies [a86ced9]
  - @stapel/tokens@0.5.0

## 0.3.0

### Minor Changes

- 6ef6c44: Fixed the theme-bridge root cause behind a live report: a deployment's
  customized brand colour never showed up in any default skin, which kept
  rendering Stapel's own stock colour (`#4657d9`) regardless of what the host
  configured.

  `toAntdTheme`/`toAntdThemeConfig` used to resolve every colour role from
  `@stapel/tokens`' compiled-in `colors` snapshot — frozen at THIS package's
  own publish time to `@stapel/tokens`' OWN default theme. A host customizing
  its brand colour does so exactly as `@stapel/tokens`' README prescribes (copy
  `theme.default.json` → `stapel.theme.json`, edit the `ramps`, `pnpm
gen:tokens`) — which regenerates the HOST's own `tokens.css` custom
  properties, never this published package's compiled JS.

  `role()` now reads the live `--stapel-color-<role>` custom property off
  `document.documentElement` at call time (the exact value the host's
  regenerated `tokens.css` sets, already resolved through whichever
  `data-theme` is active) and falls back to the compiled-in default only where
  there is no DOM to read (SSR, tests, a host that never loaded `tokens.css`).
  No API change — same `toAntdTheme(mode)`/`toAntdThemeConfig(mode)` signature;
  every default skin that already wraps itself in
  `<ConfigProvider theme={toAntdThemeConfig(mode)}>` (or a host that does) now
  actually reflects the host's brand colour with zero code changes on their
  end.

## 0.2.0

### Minor Changes

- 48188d9: New package: **`@stapel/tokens-antd`** — the Ant Design leg of the token bridge
  (frontend-guidelines §2.4; owner decision §38 T3). `toAntdTheme(mode)` projects
  `@stapel/tokens` L2 core tokens onto an antd `ConfigProvider` `theme.token`;
  `toAntdThemeConfig(mode)` adds the light/dark algorithm so antd's derived
  neutrals flip too. Pure functions reading the ONE shared role table in
  `@stapel/tokens` (no colour decisions of its own), so it and `@stapel/tokens-mui`
  cannot diverge. `antd` is a peer dependency. Mapping-table tests included.

### Patch Changes

- Updated dependencies [48188d9]
- Updated dependencies [2c22f06]
  - @stapel/tokens@0.4.0
