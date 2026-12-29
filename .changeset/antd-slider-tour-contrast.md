---
"@stapel/tokens-antd": patch
---

**Upgrade.** Nothing to edit. On `toAntdThemeConfig()`, `toAntdThemeWithButtonFocus()` and `SkinTheme` two antd components look different, in light and in dark:

- **Slider**: the ring of the handle is drawn at rest in the colour it has when it is dragged, instead of a faint one. The track, the rail and the marks do not change.
- **Tour with `type="primary"`**: in dark the "next" button is a dark button with an accent label instead of a white one. "Previous" gets a slightly different border and hover fill, and the inactive step dots change with it. With the stylesheet of `toAntdThemeWithButtonFocus()` its buttons and its close icon show the keyboard focus.

Re-record visual baselines that show either. A test that compares the `css` of `toAntdThemeWithButtonFocus()` with a fixed string needs the second rule it holds. No global token changes, `toAntdTheme()` returns what it returned, and the contrast gate file a host reads (`contrast-gate.json`) is the same.

Contrast, default theme, painted in a browser:

| Part | Light | Dark | Floor |
| --- | --- | --- | --- |
| Slider ring at rest, on a card | 1.43 -> 5.79 | 1.57 -> 6.89 | 3 |
| Slider ring while the slider is hovered | 2.21 -> 5.79 | 2.21 -> 6.89 | 3 |
| Slider ring, handle hovered, dragged or focused | 5.79, same | 5.23 -> 6.89 | 3 |
| primary Tour, "next" at rest | 5.79, same | 3.04 -> 5.73 | 4.5 |
| primary Tour, "previous" hovered | 4.28 -> 7.52 | 4.48 -> 7.56 | 4.5 |
| primary Tour, focus outline of a button (with the stylesheet) | 1.00 -> 5.79 | 1.32 -> 5.73 | 3 |

The colours come from the roles `focus-ring`, `text-on-accent`, `brand` and `brand-hover`, so they follow your theme. If you set the Slider's `handleColor` or the Tour's `primaryPrevBtnBg` yourself over the config, your value wins as before. The global tokens `colorPrimaryBorderHover` (Slider) and `colorWhite` ("next" of the Tour) set over the config do not reach these two parts; set the component's own.

Known limits:

- The ring is not held to 3:1 against the filled part of the track, which antd derives from the accent: on the default theme in light 4.06 at rest and 2.62 while the slider is hovered, on the teal palette 1.68. The handle keeps its edge there by its own centre.
- With `toAntdThemeConfig()` alone, without the stylesheet, the focus outline of the Tour's close icon stays 1.00 in light and 1.32 in dark.
- In dark antd dims the accent. A host whose accent only just passes the token generator can get the label of "next" a little under 4.5, exactly as on its primary buttons.
- The config sets `--ant-color-white` on `.ant-btn` to the `text-on-accent` colour of the mode; on the default theme that differs from white in dark only. No antd Button style reads it; CSS of your own that reads it inside a Button gets that colour.
- Not changed, and below the floor: the mark of a checked Checkbox and Radio and the handle of a Switch in dark, a hovered danger Button in light and a pressed one in dark, placeholders, Avatar initials, a Switch that is off, Rate stars in light, and the number of a waiting step in outlined Steps. The README has the numbers.
- A Button on a light card inside the description of a primary Tour gets the Tour's focus outline too, which is hard to see on that card.
- Checked in Chromium only.
