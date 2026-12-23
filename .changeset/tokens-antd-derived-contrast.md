---
"@stapel/tokens-antd": minor
---

Accessibility: accent text, selected items and the keyboard focus outline that antd derived below WCAG AA now come from the theme's own roles. New: `toAntdThemeWithButtonFocus()`.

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
