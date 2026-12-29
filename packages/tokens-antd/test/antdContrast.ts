/**
 * Reads what antd PAINTS with a palette: `getDesignToken` over the bridge's
 * config, every brand-derived text token measured on the fills it lands on.
 */
import { theme as antdTheme } from "antd";
import type { GlobalToken, ThemeConfig } from "antd";
import type { ThemeMode } from "@stapel/core/dom";
import { ramps as standardRamps } from "@stapel/tokens/raw";
import defaultTheme from "@stapel/tokens/theme.default.json" with { type: "json" };

export interface Palette {
  name: string;
  random: boolean;
  ramps: Record<string, Record<string, string>>;
  /** Roles the host's theme file maps to other steps than the default one. */
  core?: Record<string, Record<ThemeMode, string>>;
}

/**
 * Hosts outside the curated set that `stapel-tokens` accepts: accents at the
 * edges of what its contrast gate lets through.
 */
export const AWKWARD: readonly Palette[] = [
  { name: "very light", random: false, ramps: { brand: { "100": "#f4f9ff", "300": "#e3f1ff", "400": "#cfe6ff", "500": "#0a6ab8", "700": "#085691", "900": "#1c2833" } } },
  { name: "very dark", random: false, ramps: { brand: { "100": "#ececf1", "300": "#8f98ab", "400": "#7a8396", "500": "#0b0d14", "700": "#05060a", "900": "#0f1219" } } },
  { name: "yellow", random: false, ramps: { brand: { "100": "#fffbe0", "300": "#ffe14d", "400": "#f5d000", "500": "#756000", "700": "#5a4a00", "900": "#2e2700" } } },
  {
    // A bright fill under a dark label in both modes; links and focus are other ramps.
    name: "solid yellow",
    random: false,
    ramps: { brand: { "100": "#fffbe0", "300": "#ffe14d", "400": "#f5d000", "500": "#ffd60a", "700": "#ffc400", "900": "#2e2700" } },
    core: {
      "text-on-accent": { light: "gray.900", dark: "gray.900" },
      link: { light: "blue.500", dark: "brand.300" },
      "link-hover": { light: "blue.700", dark: "brand.100" },
      "focus-ring": { light: "gray.700", dark: "brand.300" },
    },
  },
  { name: "saturated red", random: false, ramps: { brand: { "100": "#ffeceb", "300": "#ff9c94", "400": "#ff6b61", "500": "#cc0000", "700": "#a30000", "900": "#3d0a0a" } } },
];

export interface Measured {
  fg: string;
  bg: string;
  ratio: number;
  min: number;
}

type Rgba = [number, number, number, number];

/** Role → hex per mode, as a host's regenerated tokens.css would carry them. */
export function paletteRoles(palette: Palette, mode: ThemeMode): Record<string, string> {
  const ramps: Record<string, Record<string, string>> = { ...standardRamps, ...palette.ramps };
  return Object.fromEntries(
    Object.entries({ ...defaultTheme.core, ...palette.core }).map(([role, pair]) => {
      const [ramp, step] = pair[mode].split(".") as [string, string];
      const hex = ramps[ramp]?.[step];
      if (hex === undefined) throw new Error(`palette "${palette.name}": no ${pair[mode]}`);
      return [role, hex];
    })
  );
}

function parse(colour: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(colour)?.[1];
  if (hex !== undefined) {
    const n = Number.parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  if (/^#[0-9a-f]{3}$/i.test(colour)) return parse(colour.replace(/[0-9a-f]/gi, "$&$&"));
  const parts = /^rgba?\(([^)]+)\)$/.exec(colour)?.[1]?.split(/[\s,/]+/).map(Number);
  const [r, g, b, a = 1] = parts ?? [];
  if (r === undefined || g === undefined || b === undefined || [r, g, b, a].some(Number.isNaN)) {
    throw new Error(`unreadable colour "${colour}"`);
  }
  return [r, g, b, a];
}

/** `top` composited over an opaque `under`, in the 8-bit channels a browser paints. */
function over(top: Rgba, under: Rgba): Rgba {
  const mix = (i: 0 | 1 | 2): number => Math.round(top[3] * top[i] + (1 - top[3]) * under[i]);
  return [mix(0), mix(1), mix(2), 1];
}

function luminance(c: Rgba): number {
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
}

function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

type ColourToken = Extract<keyof GlobalToken, `color${string}` | `controlItemBg${string}`>;

/** Brand-coloured text: links, primary text, menu and tab labels. */
const BRAND_TEXT: readonly ColourToken[] = [
  "colorLink",
  "colorLinkHover",
  "colorLinkActive",
  "colorPrimary",
  "colorPrimaryHover",
  "colorPrimaryActive",
  "colorPrimaryText",
  "colorPrimaryTextHover",
  "colorPrimaryTextActive",
];

const NEUTRAL_TEXT: readonly ColourToken[] = ["colorText", "colorTextSecondary", "colorTextTertiary"];

/** Opaque surfaces text is laid on. */
const SURFACES: readonly ColourToken[] = ["colorBgLayout", "colorBgContainer", "colorBgElevated"];

/** Selected row / item, and the same under the pointer. */
const SELECTED: readonly ColourToken[] = [
  "colorPrimaryBg",
  "colorPrimaryBgHover",
  "controlItemBgActive",
  "controlItemBgActiveHover",
];

/** Status tints: a link inside an alert or a message. */
const STATUS_FILLS: readonly ColourToken[] = ["colorInfoBg", "colorSuccessBg", "colorWarningBg", "colorErrorBg"];

/** Translucent fill of a hovered table row, a table header, a card tab and an input-number handle. */
const HOVER_FILLS: readonly ColourToken[] = ["colorFillAlter"];

/**
 * Accent text or icons antd paints over a fill that is not a surface, a
 * selected fill or `colorFillAlter`: the component token that carries the fill
 * and the alias it falls back to. The text is the component's OWN accent. Text is held to 4.5, an icon to 3.
 */
interface ComponentPair {
  where: string;
  fg: ColourToken;
  component: keyof NonNullable<ThemeConfig["components"]>;
  key: string;
  alias: ColourToken;
  under: ColourToken;
  min: number;
  /** The component token that carries the text colour, when it is not `fg` itself. */
  fgKey?: string;
  /** The fill lies on `colorFillAlter`, not directly on the surface. */
  nested?: true;
}
const COMPONENT_PAIRS: readonly ComponentPair[] = [
  { where: "hovered title of a selected submenu", fg: "colorPrimary", component: "Menu", key: "itemHoverBg", alias: "colorBgTextHover", under: "colorBgContainer", min: 4.5, fgKey: "subMenuItemSelectedColor" },
  { where: "hovered title of a selected nested submenu", fg: "colorPrimary", component: "Menu", key: "itemHoverBg", alias: "colorBgTextHover", under: "colorBgContainer", min: 4.5, fgKey: "subMenuItemSelectedColor", nested: true },
  { where: "selected item", fg: "colorPrimary", component: "Menu", key: "itemSelectedBg", alias: "controlItemBgActive", under: "colorBgContainer", min: 4.5, fgKey: "itemSelectedColor" },
  { where: "the same in a popup", fg: "colorPrimary", component: "Menu", key: "itemHoverBg", alias: "colorBgTextHover", under: "colorBgElevated", min: 4.5, fgKey: "subMenuItemSelectedColor" },
  { where: "hovered title of a selected submenu", fg: "colorPrimary", component: "Dropdown", key: "controlItemBgHover", alias: "controlItemBgHover", under: "colorBgElevated", min: 4.5 },
  { where: "selected item", fg: "colorPrimary", component: "Dropdown", key: "controlItemBgActive", alias: "controlItemBgActive", under: "colorBgElevated", min: 4.5 },
  { where: "selected item, hovered or active", fg: "colorPrimary", component: "Dropdown", key: "controlItemBgActiveHover", alias: "controlItemBgActiveHover", under: "colorBgElevated", min: 4.5 },
  { where: "selected option, active", fg: "colorText", component: "Select", key: "controlItemBgActiveHover", alias: "controlItemBgActiveHover", under: "colorBgElevated", min: 4.5 },
  { where: "check icon of the same", fg: "colorPrimary", component: "Select", key: "controlItemBgActiveHover", alias: "controlItemBgActiveHover", under: "colorBgElevated", min: 3 },
  { where: "checked item, hovered", fg: "colorText", component: "Transfer", key: "controlItemBgActiveHover", alias: "controlItemBgActiveHover", under: "colorBgContainer", min: 4.5 },
  { where: "active node that matches the filter", fg: "colorPrimary", component: "Tree", key: "controlItemBgHover", alias: "controlItemBgHover", under: "colorBgContainer", min: 4.5 },
  { where: "hovered node that matches the filter", fg: "colorPrimary", component: "Tree", key: "nodeHoverBg", alias: "controlItemBgHover", under: "colorBgContainer", min: 4.5 },
  { where: "active node that matches the filter", fg: "colorPrimary", component: "TreeSelect", key: "controlItemBgHover", alias: "controlItemBgHover", under: "colorBgElevated", min: 4.5 },
  { where: "hovered node that matches the filter", fg: "colorPrimary", component: "TreeSelect", key: "nodeHoverBg", alias: "controlItemBgHover", under: "colorBgElevated", min: 4.5 },
  { where: "hovered selected date", fg: "colorPrimary", component: "Calendar", key: "controlItemBgHover", alias: "controlItemBgHover", under: "colorBgContainer", min: 4.5 },
  { where: "hovered checkable tag", fg: "colorPrimary", component: "Tag", key: "colorFillSecondary", alias: "colorFillSecondary", under: "colorBgContainer", min: 4.5 },
  { where: "focused header, sorted", fg: "colorPrimary", component: "Table", key: "headerSortActiveBg", alias: "colorFillSecondary", under: "colorBgContainer", min: 4.5 },
  { where: "focused header, hovered", fg: "colorPrimary", component: "Table", key: "headerSortHoverBg", alias: "colorFillContent", under: "colorBgContainer", min: 4.5 },
  { where: "focused fixed header, sorted", fg: "colorPrimary", component: "Table", key: "fixedHeaderSortActiveBg", alias: "colorFillSecondary", under: "colorBgContainer", min: 4.5 },
  { where: "hovered active filter icon", fg: "colorPrimary", component: "Table", key: "headerFilterHoverBg", alias: "colorFillContent", under: "colorBgContainer", min: 3 },
  { where: "loading switcher icon, hovered", fg: "colorPrimary", component: "Tree", key: "colorBgTextHover", alias: "colorBgTextHover", under: "colorBgContainer", min: 3 },
  { where: "hovered handle icon, filled variant", fg: "colorPrimary", component: "InputNumber", key: "filledHandleBg", alias: "colorFillSecondary", under: "colorBgContainer", min: 3 },
  // These two are antd Buttons inside the tour: a button declares the global
  // variables again, so the label is the global accent and the fill at rest is
  // Button's `colorWhite`; only a `Tour` token of antd's own reaches them.
  { where: "next button of a primary tour", fg: "colorPrimary", component: "Button", key: "colorWhite", alias: "colorWhite", under: "colorWhite", min: 4.5 },
  { where: "hovered next button of a primary tour", fg: "colorPrimary", component: "Tour", key: "primaryNextBtnHoverBg", alias: "colorBgTextHover", under: "colorWhite", min: 4.5 },
];

/** A component's own token, or the alias token it falls back to. */
function componentValue(config: ThemeConfig, component: ComponentPair["component"], key: string, alias: string): string {
  const own = config.components?.[component] as Record<string, unknown> | undefined;
  return String(own?.[key] ?? alias);
}

/** `COMPONENT_PAIRS` resolved for one theme. */
export function measureComponentAccents(config: ThemeConfig): Measured[] {
  const token = antdTheme.getDesignToken(config);
  return COMPONENT_PAIRS.map(({ where, fg, fgKey, component, key, alias, under, nested, min }) => {
    const surface = parse(String(token[under]));
    const fill = over(
      parse(componentValue(config, component, key, String(token[alias]))),
      nested ? over(parse(token.colorFillAlter), surface) : surface
    );
    const text = parse(componentValue(config, component, fgKey ?? fg, String(token[fg])));
    return { fg, bg: `${component}.${key} (${where})`, ratio: contrast(over(text, fill), fill), min };
  });
}

function toHex(c: Rgba): string {
  return `#${c.slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Rest and hover fill, as painted, of every component whose hover fill the bridge may touch. */
export function hoverFills(config: ThemeConfig): { where: string; rest: string; hover: string }[] {
  const token = antdTheme.getDesignToken(config);
  const card = parse(token.colorBgContainer);
  const nest = over(parse(token.colorFillAlter), card);
  const selected = over(parse(token.controlItemBgActive), card);
  const row = (
    where: string,
    component: ComponentPair["component"],
    key: string,
    alias: ColourToken,
    rest: Rgba
  ): { where: string; rest: string; hover: string } => ({
    where,
    rest: toHex(rest),
    hover: toHex(over(parse(componentValue(config, component, key, String(token[alias]))), rest)),
  });
  return [
    row("Menu", "Menu", "itemHoverBg", "colorBgTextHover", card),
    row("Menu nested", "Menu", "itemHoverBg", "colorBgTextHover", nest),
    row("Dropdown", "Dropdown", "controlItemBgHover", "controlItemBgHover", card),
    row("Tree", "Tree", "nodeHoverBg", "controlItemBgHover", card),
    row("TreeSelect", "TreeSelect", "nodeHoverBg", "controlItemBgHover", card),
    row("Calendar", "Calendar", "controlItemBgHover", "controlItemBgHover", card),
    row("Tag", "Tag", "colorFillSecondary", "colorFillSecondary", card),
    // antd composites the header fills over the container itself.
    { ...row("Table sort header", "Table", "headerSortHoverBg", "colorFillContent", card), rest: toHex(nest) },
    row("Select selected", "Select", "controlItemBgActiveHover", "controlItemBgActiveHover", selected),
    row("Dropdown selected", "Dropdown", "controlItemBgActiveHover", "controlItemBgActiveHover", selected),
    row("Transfer selected", "Transfer", "controlItemBgActiveHover", "controlItemBgActiveHover", selected),
  ];
}

/** Every measured pair for one resolved antd theme. */
export function measureAntd(config: ThemeConfig): Measured[] {
  const token = antdTheme.getDesignToken(config);
  const read = (name: ColourToken): Rgba => parse(String(token[name]));
  const base = read("colorBgContainer");
  const fills: [string, Rgba][] = [
    ...[...SURFACES, ...SELECTED, ...STATUS_FILLS].map((name): [string, Rgba] => [name, over(read(name), base)]),
    ...HOVER_FILLS.flatMap((name) =>
      (["colorBgContainer", "colorBgElevated"] as const).map((under): [string, Rgba] => [
        `${name} over ${under}`,
        over(read(name), read(under)),
      ])
    ),
  ];
  const selected = fills.filter(([name]) => (SELECTED as readonly string[]).includes(name));
  const measure = (fg: ColourToken, on: [string, Rgba][]): Measured[] =>
    on.map(([bg, fill]) => ({ fg, bg, ratio: contrast(over(read(fg), fill), fill), min: 4.5 }));
  return [
    ...BRAND_TEXT.flatMap((fg) => measure(fg, fills)),
    ...NEUTRAL_TEXT.flatMap((fg) => measure(fg, selected)),
    ...measure(
      "colorTextLightSolid",
      (["colorPrimary", "colorPrimaryHover", "colorPrimaryActive"] as const).map((name) => [name, read(name)])
    ),
  ];
}

/**
 * What antd applies for `inner` inside a provider with `outer`: token and
 * components merged per key, everything else from `inner`.
 */
export function nestedIn(outer: ThemeConfig, inner: ThemeConfig): ThemeConfig {
  const components: Record<string, object> = { ...outer.components };
  for (const [name, own] of Object.entries(inner.components ?? {})) {
    components[name] = { ...components[name], ...own };
  }
  return { ...outer, ...inner, token: { ...outer.token, ...inner.token }, components };
}

/** The colours as a control paints them: antd re-derives the dark seeds. */
export function painted(config: ThemeConfig): GlobalToken {
  return antdTheme.getDesignToken(config);
}

/** The ring of a Slider handle in each state, on what lies around it and on the handle's own centre. */
export function measureSliderRing(config: ThemeConfig): Measured[] {
  const token = antdTheme.getDesignToken(config);
  const value = (key: string, alias: string): Rgba => parse(componentValue(config, "Slider", key, alias));
  const rail = (key: string, alias: string, surface: Rgba): Rgba => over(value(key, alias), surface);
  const rest = value("handleColor", token.colorPrimaryBorder);
  const hovered = value("colorPrimaryBorderHover", token.colorPrimaryBorderHover);
  const active = value("handleActiveColor", token.colorPrimary);
  const on = (fg: string, ring: Rgba, bg: string, fill: Rgba): Measured => ({ fg, bg, ratio: contrast(ring, fill), min: 3 });
  return SURFACES.flatMap((name) => {
    const surface = parse(String(token[name]));
    const hoveredRail = rail("railHoverBg", token.colorFillSecondary, surface);
    return [
      on("slider ring", rest, name, surface),
      on("slider ring", rest, `rail over ${name}`, rail("railBg", token.colorFillTertiary, surface)),
      on("slider ring, slider hovered", hovered, name, surface),
      on("slider ring, slider hovered", hovered, `rail over ${name}`, hoveredRail),
      on("slider ring, handle hovered or focused", active, name, surface),
      on("slider ring, handle hovered or focused", active, `rail over ${name}`, hoveredRail),
    ];
  });
}

/**
 * The parts of a primary Tour, a popup filled with the painted accent:
 * the hovered "previous" button and the keyboard focus outline that the second
 * rule of `toAntdThemeWithButtonFocus` paints.
 */
export function measurePrimaryTour(config: ThemeConfig): Measured[] {
  const token = antdTheme.getDesignToken(config);
  const popup = parse(token.colorPrimary);
  const label = parse(token.colorTextLightSolid);
  const antdPrev: Rgba = [label[0], label[1], label[2], 0.15];
  const own = (config.components?.Tour as Record<string, unknown> | undefined)?.primaryPrevBtnBg;
  const prev = over(own === undefined ? antdPrev : parse(String(own)), popup);
  const outline = parse(componentValue(config, "Tour", "stapelTourFocusRing", token.colorPrimaryBorder));
  return [
    { fg: "colorTextLightSolid", bg: "hovered previous button of a primary tour", ratio: contrast(label, prev), min: 4.5 },
    { fg: "focus outline", bg: "primary tour popup", ratio: contrast(outline, popup), min: 3 },
  ];
}

/** The keyboard focus outline of every component but Button (`colorPrimaryBorder`), on each surface. */
export function measureFocusOutline(config: ThemeConfig): Measured[] {
  const token = antdTheme.getDesignToken(config);
  return SURFACES.map((bg) => ({
    fg: "focus outline",
    bg,
    ratio: contrast(parse(token.colorPrimaryBorder), parse(String(token[bg]))),
    min: 3,
  }));
}

/** A Button's outline: the variable `toAntdThemeWithButtonFocus`' rule reads, or what antd falls back to. */
export function measureButtonOutline(config: ThemeConfig): Measured[] {
  const token = antdTheme.getDesignToken(config);
  const antdOwn = componentValue(config, "Button", "colorPrimaryBorder", token.colorPrimaryBorder);
  const outline = parse(componentValue(config, "Button", "stapelFocusRing", antdOwn));
  return SURFACES.map((bg) => ({
    fg: "Button focus outline",
    bg,
    ratio: contrast(outline, parse(String(token[bg]))),
    min: 3,
  }));
}

/** Every global token as Button resolves it. */
export function buttonTokens(config: ThemeConfig): Record<string, unknown> {
  return { ...antdTheme.getDesignToken(config), ...config.components?.Button };
}

/** The label of a pressed filled / text primary button on its fill (`colorPrimaryBorder`). */
export function measurePressedPrimary(config: ThemeConfig): Measured[] {
  const token = antdTheme.getDesignToken(config);
  const fill = parse(componentValue(config, "Button", "colorPrimaryBorder", token.colorPrimaryBorder));
  return (["colorPrimary", "colorPrimaryActive"] as const).map((fg) => ({
    fg,
    bg: "pressed fill",
    ratio: contrast(parse(token[fg]), fill),
    min: 4.5,
  }));
}

export function failures(measured: Measured[]): string[] {
  return measured
    .filter((m) => m.ratio < m.min)
    .map((m) => `${m.fg} on ${m.bg} = ${m.ratio.toFixed(2)} < ${m.min}`);
}

export function worst(measured: Measured[]): Measured {
  return measured.reduce((a, b) => (b.ratio / b.min < a.ratio / a.min ? b : a));
}
