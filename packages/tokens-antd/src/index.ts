/**
 * `@stapel/tokens-antd` — the Ant Design leg of the token bridge (§68;
 * frontend-guidelines §2.4, owner decision §38 T3). It translates the ONE
 * neutral colour-role dictionary in `@stapel/tokens` (§68 — `surface`,
 * `brand`, `text-muted`, `success-bg`, …) straight into Ant Design's flat
 * `ConfigProvider` theme token: a role name IS the antd mapping's input, no
 * separate role→role indirection table (that table — `bridgeColorRoles` —
 * is gone; §68 Phase 1 decision: no compatibility alias layer). The mapping table
 * below (role → antd field) is the ONE place this decision lives; both this
 * file and `@stapel/tokens-mui` read the same `colors` object so they cannot
 * silently diverge on what a role visually means.
 *
 * ```tsx
 * import { toAntdTheme } from "@stapel/tokens-antd";
 * import { ConfigProvider } from "antd";
 *
 * <ConfigProvider theme={{ token: toAntdTheme(mode) }}>
 *   <App />
 * </ConfigProvider>
 * ```
 *
 * For a config that also flips antd's derived neutrals (borders/hovers/fills)
 * to the dark palette — not just the seed tokens — use `toAntdThemeConfig(mode)`
 * and spread it directly: `<ConfigProvider theme={toAntdThemeConfig(mode)}>`.
 *
 * A default skin does neither by hand: it wraps itself in `SkinTheme` from
 * the `/skin` subpath, which applies this config for the document's LIVE mode
 * (`useThemeMode()`, reactive) and paints its own surface.
 */
import { theme as antdTheme } from "antd";
import type { ThemeConfig } from "antd";
import {
  bridgeFontSizeRole,
  bridgeRadiusRole,
  colors,
  controls,
  cssVar,
  fontFamily,
  fontSize,
  fontWeight,
  radii,
} from "@stapel/tokens";
import type { CoreTokenName, StapelVar } from "@stapel/tokens";

/**
 * The document runtime this bridge reads — theme mode, brand scope and the
 * live token scope — lives in `@stapel/core/dom`, the one implementation
 * every UI paradigm shares. Re-exported here under the names this package
 * has always published, so no import breaks.
 */
import { liveTokenScope, resolveThemeMode } from "@stapel/core/dom";
import type { ThemeMode } from "@stapel/core/dom";
export {
  BRAND_ATTRIBUTE,
  THEME_ATTRIBUTE,
  hostBrandFingerprint,
  hostBrandScope,
  resolveThemeMode,
} from "@stapel/core/dom";
export type { ThemeMode } from "@stapel/core/dom";

/**
 * Resolve a neutral colour role to a real hex for `mode` (owner audit
 * 2026-07-17, §54 theme-bridge root cause): a host that customizes its OWN
 * brand colour does so exactly as `@stapel/tokens`' README prescribes — copy
 * `theme.default.json` to `stapel.theme.json`, edit the `ramps`, run
 * `stapel-tokens` (`pnpm gen:tokens`) — which regenerates THAT HOST's
 * `tokens.css` custom properties (`--stapel-<role>`). It does NOT and CANNOT
 * change this published package's own compiled-in `colors` object — that
 * snapshot is frozen at `@stapel/tokens`' OWN publish time to `@stapel/tokens`'
 * OWN default theme, forever, regardless of what any host does. Feeding
 * `colors` straight into antd's `ConfigProvider` (the previous implementation)
 * is why every default skin rendered Stapel's stock brand colour instead of
 * the host's, no matter how correctly the host had customized its tokens: the
 * bridge was never wired to read them.
 *
 * The fix reads the LIVE `--stapel-<role>` custom property off
 * `document.documentElement` at call time — the exact value the host's own
 * (re)generated `tokens.css` sets, already resolved through whichever
 * `data-theme` is active — and falls back to the static default only where
 * there is no DOM to read (SSR, tests, a host that never loaded
 * `tokens.css`). This is the one change that makes "the skin takes its theme
 * from the bridge automatically" (the doc comment on every default skin)
 * literally true for a host's brand colour, not just its light/dark mode.
 *
 * ONLY when the document is in the mode being asked for, though (owner
 * report 2026-08-09). The live custom properties resolve through whichever
 * `data-theme` is active — they are the DOCUMENT's mode, not the caller's —
 * so serving them for a different `mode` silently welds half a light theme
 * to half a dark one. That is not hypothetical: `toAntdThemeConfig("light")`
 * under `<html data-theme="dark">` handed antd a LIGHT algorithm (which
 * derives `colorErrorBg` → `#fff2f0`, near-white) plus a LIVE DARK
 * `colorText` (`#f4f5f7`, near-white) and rendered an error Alert at 1.03:1
 * contrast — literally unreadable. On a mismatch the compiled-in default for
 * the REQUESTED mode is used instead: the host's brand customization is lost
 * for that call, which is a visual regression; a mode-blended theme is a
 * legibility one. The way to keep both is to ask for the mode the document
 * is in — see {@link resolveThemeMode}, which every default skin now
 * defaults to.
 */
function readLiveCssVar(
  live: CSSStyleDeclaration | null,
  name: StapelVar,
  fallback: string
): string {
  if (live === null) return fallback;
  // `getPropertyValue` wants the BARE custom-property name (`--stapel-x`);
  // `cssVar()` deliberately returns the `var(--stapel-x)` wrapper for
  // embedding in a CSS value, which `getPropertyValue` would never match —
  // stripped back off here rather than duplicating the `--stapel-` prefix.
  const propertyName = cssVar(name).slice("var(".length, -1);
  const value = live.getPropertyValue(propertyName).trim();
  return value.length > 0 ? value : fallback;
}

/** Resolve a §68 colour role to its hex for `mode`, preferring the host's
 * live CSS custom property over the compiled-in default. */
function role(
  live: CSSStyleDeclaration | null,
  name: CoreTokenName,
  mode: ThemeMode
): string {
  return readLiveCssVar(live, name, colors[name][mode]);
}

/**
 * A live PIXEL scale value (`--stapel-radius-md: 8px` → `8`), or the
 * compiled-in default where there is nothing live to read or the value does
 * not parse as a number. The control-SHAPE twin of {@link role}: antd's
 * `borderRadius`/`fontSize`/`controlHeight` seeds are numbers, and the
 * generated `tokens.css` emits every scale step with a `px` suffix.
 */
function readLivePx(
  live: CSSStyleDeclaration | null,
  name: StapelVar,
  fallback: number
): number {
  const raw = readLiveCssVar(live, name, "");
  if (raw.length === 0) return fallback;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : fallback;
}

/**
 * The host's live phone control height (`--stapel-control-height-phone`),
 * falling back to the dictionary's compiled-in 44px floor. Read by
 * `SkinTheme`'s phone touch floor — the same live-scope discipline as every
 * colour role (only when the document is IN `mode`; see
 * {@link readLiveCssVar}), so a host raises or lowers the floor by editing
 * `scales.controls` in its `stapel.theme.json` and regenerating, with no
 * code on its side.
 */
export function livePhoneControlHeight(mode: ThemeMode = resolveThemeMode()): number {
  return readLivePx(liveTokenScope(mode), "control-height-phone", controls["height-phone"]);
}

/** The flat antd token map (`ThemeConfig["token"]`), never undefined. */
export type AntdThemeToken = NonNullable<ThemeConfig["token"]>;

/**
 * `@stapel/tokens` §68 roles → antd `theme.token` (frontend-guidelines §2.4
 * table). Pure: same `mode` in, same object out; reads no globals besides the
 * live CSS custom properties documented on {@link readLiveCssVar}.
 *
 * `mode` defaults to {@link resolveThemeMode} — the mode the host's document
 * declares — so `toAntdTheme()` follows the host's theme switch instead of
 * pinning a side.
 */
export function toAntdTheme(mode: ThemeMode = resolveThemeMode()): AntdThemeToken {
  const live = liveTokenScope(mode);
  return {
    colorPrimary: role(live, "brand", mode),
    colorLink: role(live, "link", mode),
    colorLinkHover: role(live, "link-hover", mode),
    // Derived, the dark pressed link is a darker shade: 3.5:1 on a card.
    // `link-hover` is the pressed role the contrast gate covers on every fill.
    colorLinkActive: role(live, "link-hover", mode),
    colorSuccess: role(live, "success", mode),
    colorWarning: role(live, "warning", mode),
    colorError: role(live, "error", mode),
    colorInfo: role(live, "info", mode),
    colorText: role(live, "text", mode),
    colorTextSecondary: role(live, "text-muted", mode),
    colorTextTertiary: role(live, "text-subtle", mode),
    colorBgLayout: role(live, "surface", mode),
    colorBgContainer: role(live, "surface-raised", mode),
    colorBgElevated: role(live, "surface-overlay", mode),
    colorBorder: role(live, "border", mode),
    colorBorderSecondary: role(live, "border-subtle", mode),
    // The status SURFACES (alert fills, tag fills, their borders) come from
    // the `*-bg` / `*-border` roles, not from antd's palette derivation of the
    // status seed. Derived, the light warning fill was `#d9d5c3` (khaki) and
    // the success fill `#afbab3` (sage) — the token JSON says `#fdf6e7` and
    // `#eaf7f0` (visual pass VC-B4 / N14, ~20 screens). Hover is pinned to the
    // same role so a closable alert does not flash khaki on hover.
    colorSuccessBg: role(live, "success-bg", mode),
    colorSuccessBgHover: role(live, "success-bg", mode),
    colorSuccessBorder: role(live, "success-border", mode),
    colorSuccessBorderHover: role(live, "success-border", mode),
    colorWarningBg: role(live, "warning-bg", mode),
    colorWarningBgHover: role(live, "warning-bg", mode),
    colorWarningBorder: role(live, "warning-border", mode),
    colorWarningBorderHover: role(live, "warning-border", mode),
    colorErrorBg: role(live, "error-bg", mode),
    colorErrorBgHover: role(live, "error-bg", mode),
    colorErrorBorder: role(live, "error-border", mode),
    colorErrorBorderHover: role(live, "error-border", mode),
    colorInfoBg: role(live, "info-bg", mode),
    colorInfoBgHover: role(live, "info-bg", mode),
    colorInfoBorder: role(live, "info-border", mode),
    colorInfoBorderHover: role(live, "info-border", mode),
    colorPrimaryBg: role(live, "brand-subtle", mode),
    // A selected row under the pointer or the keyboard cursor. Derived, the
    // dark one puts primary text at 2.4:1; `brand-subtle` would hide the state.
    colorPrimaryBgHover: role(live, "surface-sunken", mode),
    // Hover/active from the brand ramp's own roles: antd's derived light
    // hover (`#6e80e6`) put a white label at 3.6:1 mid-press.
    colorPrimaryHover: role(live, "brand-hover", mode),
    colorPrimaryActive: role(live, "brand-active", mode),
    // Primary-coloured text: the derived shades fall to 3.5:1 on a surface.
    colorPrimaryText: role(live, "brand", mode),
    colorPrimaryTextHover: role(live, "brand-hover", mode),
    colorPrimaryTextActive: role(live, "brand-active", mode),
    // The label ON a brand/status fill. antd's default is white in both
    // modes; the dark brand fill is a light lavender, and white on it is
    // ~2.6:1 (visual pass VC-B2, every dark primary in the fleet). The
    // `text-on-accent` role is the token JSON's answer — near-black in dark.
    colorTextLightSolid: role(live, "text-on-accent", mode),
    // Control SHAPE (owner escalation 2026-09-02): read LIVE like every
    // colour role above, so a host that regenerated its tokens.css with a
    // different radius/type/height scale gets it in every antd control. No
    // new names for radius and font size — the dictionary already has these
    // axes (`--stapel-radius-md` / `--stapel-font-size-md`, the §2.4 bridge
    // roles); control height is the dictionary's own new `controls` scale
    // (`--stapel-control-height`, default 32 — antd's own seed, so an
    // un-themed host renders exactly as before).
    borderRadius: readLivePx(live, `radius-${bridgeRadiusRole}`, radii[bridgeRadiusRole]),
    fontSize: readLivePx(live, `font-size-${bridgeFontSizeRole}`, fontSize[bridgeFontSizeRole].fontSize),
    controlHeight: readLivePx(live, "control-height", controls.height),
    /* THE FAMILY IS LIVE TOO, and it was the one shape axis that was not.
       `fontFamily.sans` is the compiled-in default, so a host that set
       `scales.fontFamily` in its own theme and regenerated got the new stack
       in `tokens.css` and the OLD one in every antd control — the generated
       sheet and the rendered page disagreeing about the same token. Same
       live-scope discipline as the colour roles, same fallback. */
    fontFamily: readLiveCssVar(live, "font-family-sans", fontFamily.sans),
    /* ── HEADINGS COME FROM THE LADDER NOW ──────────────────────────────
       antd DERIVES `fontSizeHeading1..5` from the base `fontSize` by its own
       ratios, so a host's type scale governed body text and nothing else: on
       one deployment, `h1` measured 42px and `h2` 34px, and neither number
       exists in that host's scale or in the dictionary's default. The steps
       were simply unreachable — a ladder nobody could climb.

       Mapped onto the dictionary's own top five steps, read live like every
       other axis. An un-themed host is unchanged only where its scale already
       matches antd's derivation; where it does not, the SCALE wins, which is
       the point of having one. */
    fontSizeHeading1: readLivePx(live, "font-size-3xl", fontSize["3xl"].fontSize),
    fontSizeHeading2: readLivePx(live, "font-size-2xl", fontSize["2xl"].fontSize),
    fontSizeHeading3: readLivePx(live, "font-size-xl", fontSize.xl.fontSize),
    fontSizeHeading4: readLivePx(live, "font-size-lg", fontSize.lg.fontSize),
    fontSizeHeading5: readLivePx(live, "font-size-md", fontSize.md.fontSize),
    /* WHAT "EMPHASIS" WEIGHS, from the host rather than from antd's 600.
       A brand whose family ships only 400 and 700 was getting a synthesised
       600 on every heading and every `<Typography.Text strong>`. */
    fontWeightStrong: readLivePx(live, "font-weight-bold", fontWeight.bold),
  };
}

/**
 * The full antd `ThemeConfig`: {@link toAntdTheme}'s token plus the algorithm
 * that recomputes antd's derived neutrals for the mode (so dark is actually
 * dark, not just dark seeds over a light surface), the focus outline colour
 * and the component tokens that keep accent text readable. Pass straight to
 * `<ConfigProvider theme={toAntdThemeConfig(mode)}>`.
 *
 * `mode` defaults to {@link resolveThemeMode}, so `toAntdThemeConfig()` with
 * no argument reads the host's `data-theme` — the algorithm and the token
 * values then provably come from the same side (see {@link readLiveCssVar}
 * for what happens when they don't).
 */
export function toAntdThemeConfig(mode: ThemeMode = resolveThemeMode()): ThemeConfig {
  const live = liveTokenScope(mode);
  const algorithm = mode === "dark" ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm;
  const token = toAntdTheme(mode);
  const derived = antdTheme.getDesignToken({ algorithm, token });
  // A selected item under the pointer or the keyboard cursor: antd's own hover
  // step over the selected fill. Only where the text on it is not the accent,
  // which the global `controlItemBgActiveHover` has to carry.
  const step = composite(derived.controlItemBgHover, role(live, "brand-subtle", mode));
  const selectedHover = { controlItemBgActiveHover: step ?? derived.controlItemBgActiveHover };
  const focusRing = role(live, "focus-ring", mode);
  // `colorPrimaryBorder` is the fill of a pressed button, under a label of the
  // same accent. antd emits a component token it does not know as
  // `--ant-<name>` on `.ant-btn`: `stapelFocusRing` is read only by the rule of
  // `toAntdThemeWithButtonFocus`. It is set here too, or this config nested in
  // that one inherits the ring of the other mode.
  const button: Record<string, string> = {
    colorPrimaryBorder: derived.colorPrimaryBorder,
    stapelFocusRing: focusRing,
    // The fill of the "next" button of a primary Tour, under an accent label;
    // no style of Button itself reads it. It has to be set here: a button
    // declares the global variables again, so one set on `Tour` does not reach it.
    colorWhite: role(live, "text-on-accent", mode),
  };
  return {
    algorithm,
    // antd paints every `:focus-visible` outline with `colorPrimaryBorder`;
    // derived, it is 1.4:1 on a light card. Here and not in `toAntdTheme`: the
    // components below read it for other things and keep the derived value.
    token: { ...token, colorPrimaryBorder: focusRing },
    components: {
      // A tooltip's fill is antd's dark spotlight in BOTH modes, so its label
      // must stay light even where `colorTextLightSolid` became near-black
      // for the lavender dark brand fill. Skins ship no tooltips (house
      // rule); this keeps antd's own (a table sorter, a slider) legible.
      Tooltip: { colorTextLightSolid: colors.text.dark },
      Button: button,
      // The handle's ring is its whole edge: its centre is the surface colour.
      // `focus-ring` is the accent the token gate holds at 3:1 on a surface.
      // The track and the marks keep antd's derived values.
      Slider: {
        trackBg: derived.colorPrimaryBorder,
        trackHoverBg: derived.colorPrimaryBorderHover,
        dotActiveBorderColor: derived.colorPrimaryBorder,
        handleColor: focusRing,
        handleActiveColor: focusRing,
        // antd's ring while the pointer is on the slider but not on the handle.
        colorPrimaryBorderHover: focusRing,
      },
      Select: selectedHover,
      Transfer: selectedHover,
      Splitter: selectedHover,
      ...accentComponents(mode, derived),
    },
  };
}

/**
 * Components that draw accent text over a hover fill. antd's dark algorithm
 * dims the accent (`#98a5fa` is painted `#848fd8`), too dark for text there,
 * so in dark they take the undimmed `brand` role. In light every value is the
 * one antd derives: antd merges `components` into those of an enclosing
 * provider, and a light theme inside a dark one has to put them back.
 */
function accentComponents(
  mode: ThemeMode,
  derived: ReturnType<typeof antdTheme.getDesignToken>
): NonNullable<ThemeConfig["components"]> {
  const live = liveTokenScope(mode);
  const dark = mode === "dark";
  const brandSubtle = role(live, "brand-subtle", mode);
  const accent = { colorPrimary: role(live, "brand", mode) };
  const onAccent = role(live, "text-on-accent", mode);
  // Read by the second rule of `toAntdThemeWithButtonFocus`, as
  // `--ant-stapel-tour-focus-ring` on `.ant-tour`.
  const tourFocus: Record<string, string> = { stapelTourFocusRing: onAccent };
  return {
    Menu: {
      // In dark one step under antd's own hover fill: a nested submenu stacks
      // it on another translucent fill.
      itemHoverBg: dark ? derived.colorFillTertiary : derived.colorBgTextHover,
      itemSelectedColor: accent.colorPrimary,
      subMenuItemSelectedColor: accent.colorPrimary,
    },
    Dropdown: {
      ...accent,
      controlItemBgActiveHover:
        (dark ? composite(derived.controlItemBgHover, brandSubtle) : null) ?? derived.controlItemBgActiveHover,
    },
    Tree: accent,
    TreeSelect: accent,
    Calendar: accent,
    Tag: accent,
    Table: accent,
    // A primary tour is a popup filled with the painted accent. The hover fill
    // of "previous" is one step from it, away from the label: in dark that is
    // the undimmed `brand`. The fill of "next" at rest is `Button.colorWhite`.
    Tour: {
      ...tourFocus,
      primaryNextBtnHoverBg: (dark ? null : composite(derived.colorBgTextHover, onAccent)) ?? brandSubtle,
      primaryPrevBtnBg: role(live, dark ? "brand" : "brand-hover", mode),
    },
  };
}

/** `rgba(r,g,b,a)` over `#rgb` / `#rrggbb` as a hex; null for any other notation. */
function composite(top: string, under: string): string | null {
  const [r, g, b, a] = /^rgba\(([^)]+)\)$/.exec(top)?.[1]?.split(",").map(Number) ?? [];
  const base = /^#([0-9a-f]{1,2})([0-9a-f]{1,2})([0-9a-f]{1,2})$/i
    .exec(under)
    ?.slice(1)
    .map((c) => Number.parseInt(c.padEnd(2, c), 16));
  if (r === undefined || g === undefined || b === undefined || a === undefined || base === undefined) return null;
  return `#${[r, g, b]
    .map((c, i) => Math.round(c * a + (base[i] ?? 0) * (1 - a)).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** {@link toAntdThemeWithButtonFocus}'s answer: use both halves or neither. */
export interface AntdThemeWithButtonFocus {
  /** For `<ConfigProvider theme>`. */
  readonly config: ThemeConfig;
  /** The stylesheet that goes with it, to render once per page. */
  readonly css: string;
}

/**
 * {@link toAntdThemeConfig} plus a visible keyboard focus on Buttons. antd
 * reads one token for a button's outline and its pressed fill, so a config
 * alone cannot colour both: this one gives the fill `brand-subtle`, and `css`
 * paints the outline with `focus-ring`. The config WITHOUT the css is worse
 * than the default one (outline 1.1:1), so the two come from one call.
 * `SkinTheme` uses this by itself.
 *
 * A second rule does the same inside a primary Tour, whose popup is filled with
 * the accent the ring is made of: there the outline takes the label colour.
 *
 * The rules read variables that this config and {@link toAntdThemeConfig}
 * set, each for its own mode. Any other provider on the page keeps antd's own
 * outline, unless it is nested in one of these: then it inherits their colour.
 *
 * `prefix` is antd's class prefix (`ConfigProvider prefixCls`); `cssVarPrefix`
 * its variable prefix (`theme.cssVar.prefix`), the same unless you set it.
 */
export function toAntdThemeWithButtonFocus(
  mode: ThemeMode = resolveThemeMode(),
  prefix = "ant",
  cssVarPrefix: string = prefix
): AntdThemeWithButtonFocus {
  const base = toAntdThemeConfig(mode);
  const button = {
    ...base.components?.Button,
    colorPrimaryBorder: role(liveTokenScope(mode), "brand-subtle", mode),
  };
  const focusedButton = `.${prefix}-btn.${prefix}-btn:not(:disabled):focus-visible`;
  const tour = `.${prefix}-tour-primary`;
  const outline = (name: string): string =>
    `{outline-color:var(--${cssVarPrefix}-${name},var(--${cssVarPrefix}-color-primary-border))}`;
  return {
    config: { ...base, components: { ...base.components, Button: button } },
    css:
      `${focusedButton}${outline("stapel-focus-ring")}` +
      `${tour} ${focusedButton},${tour} .${prefix}-tour-section .${prefix}-tour-close.${prefix}-tour-close:focus-visible${outline("stapel-tour-focus-ring")}`,
  };
}

/**
 * ── The design-system scale, re-exported ────────────────────────────────────
 *
 * ANSWERS the fleet question filed five times in wave B (`REQUESTS-`
 * categories §4, reviews R3, billing §7, listings §5, search): `src/default/**`
 * imports `spacing` / `fontSize` from `@stapel/tokens` in twenty packages —
 * `stapel/no-raw-dimensions`' autofix writes exactly that import, 274 times
 * this wave — and not one pair DECLARES `@stapel/tokens`. It resolves today
 * only because this package has a hard `dependencies` entry on it and the
 * consumer's tree happens to hoist. A published tarball with a bare import of
 * an undeclared package is one hoisting change from breaking every skin at
 * once.
 *
 * The answer is NOT to add a twenty-first declaration. A default skin already
 * declares exactly one design-system dependency — this one — and that is the
 * property worth keeping: `@stapel/tokens-antd` IS the antd leg of the token
 * bridge, so the scale a skin lays out with belongs on the same edge as the
 * colours it paints with. Re-exported here, a pair's dependency list stays
 * `@stapel/core` + `@stapel/tokens-antd` + `antd`, and the version of
 * `@stapel/tokens` in play is the one this package was built against — which
 * is the version its own colour mapping already assumes. A per-pair peer range
 * could disagree with it; a re-export cannot.
 *
 * The two alternatives were weighed and rejected:
 *
 *  - **`dependencies` in every pair** — twenty declarations of a package whose
 *    only job is to be the same everywhere, and twenty chances for a duplicate
 *    copy at a different version, which is how a fleet gets two spacing scales.
 *  - **an optional peer in every pair** — honest about the shape, but it makes
 *    every consumer resolve a floor by hand for constants they never chose.
 *
 * A host or a non-antd skin that wants the tokens directly still depends on
 * `@stapel/tokens` and imports from it; nothing here forbids that. This is
 * for the skins, which already depend on this package by construction.
 *
 * Only what `src/default/**` actually uses is re-exported — a census of the
 * fleet's imports: `spacing` (130 sites), `fontSize` (34), `radii` (14),
 * `cssVar` (11), `breakpoints` (5), `breakpointForWidth` (1). `colors` is
 * deliberately absent: a skin that reaches for a hex has left the bridge, and
 * `toAntdTheme` is the supported way to get one. `elevation`, `typography`
 * and the raw ramps stay on `@stapel/tokens` for the same reason.
 *
 * Follow-up NOT in this package's gift: `stapel/no-raw-dimensions`' autofix
 * still writes `from "@stapel/tokens"`. It should write
 * `from "@stapel/tokens-antd"` under `src/default/**` — filed for
 * `@stapel/eslint-plugin`'s owner in SHARED-API §9.
 */
export {
  spacing,
  radii,
  fontSize,
  fontWeight,
  breakpoints,
  breakpointForWidth,
  mediaQuery,
  cssVar,
} from "@stapel/tokens";
export type {
  SpacingStep,
  RadiusName,
  FontSizeName,
  FontWeightName,
  Breakpoint,
  CoreTokenName,
  StapelVar,
} from "@stapel/tokens";
