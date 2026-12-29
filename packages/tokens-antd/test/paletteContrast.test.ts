// @vitest-environment jsdom
/**
 * The antd half of the palette gate: antd derives link and primary shades from
 * the seed by its own algorithm, so role contrast alone says nothing about
 * what a control paints. vitest.config.ts runs this file twice: on the antd
 * this package resolves (or `STAPEL_ANTD_DIR`) and on the `antd-scaffold` alias.
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { version as antdVersion } from "antd";
import { version as scaffoldVersion } from "antd-scaffold";
import type { ThemeConfig } from "antd";
import type { ThemeMode } from "@stapel/core/dom";
import standard from "@stapel/tokens/palettes.standard.json" with { type: "json" };
import defaultTheme from "@stapel/tokens/theme.default.json" with { type: "json" };
import { ramps as standardRamps } from "@stapel/tokens/raw";
import { toAntdTheme, toAntdThemeConfig, toAntdThemeWithButtonFocus } from "../src/index.js";
import gate from "../contrast-gate.json" with { type: "json" };
import pkg from "../package.json" with { type: "json" };
import {
  AWKWARD,
  buttonTokens,
  failures,
  hoverFills,
  measureAntd,
  measureButtonOutline,
  measureComponentAccents,
  measureFocusOutline,
  measurePressedPrimary,
  measurePrimaryTour,
  measureSliderRing,
  nestedIn,
  painted,
  paletteRoles,
  worst,
} from "./antdContrast.js";
import type { Measured, Palette } from "./antdContrast.js";

/** The set rule's own threshold and metric: they ship in the tokens tarball, outside its exports. */
const tokensRoot = dirname(createRequire(import.meta.url).resolve("@stapel/tokens/package.json"));
const { MIN_PALETTE_DISTANCE, deltaEOK, oklab } = (await import(
  pathToFileURL(join(tokensRoot, "src/gen/palettes.mjs")).href
)) as { MIN_PALETTE_DISTANCE: number; deltaEOK: (a: string, b: string) => number; oklab: (hex: string) => [number, number, number] };

/** The generator's own verdict on a host theme. */
const { mergeRamps, validateTheme } = (await import(pathToFileURL(join(tokensRoot, "src/gen/lib.mjs")).href)) as {
  mergeRamps: (standard: object, own: object) => object;
  validateTheme: (theme: object, ramps: object) => { errors: string[] };
};

/**
 * The least a selected item may change under the pointer or the keyboard
 * cursor: what antd itself paints between a table row and a hovered one in
 * light (ΔE OK 0.015).
 */
const MIN_STATE_DISTANCE = 0.015;

const palettes = standard.palettes as unknown as Palette[];
const MODES = ["light", "dark"] as const;
/** The global tokens the bridge maps away from antd's own derivation. */
const REMAPPED = [
  "colorLinkActive",
  "colorPrimaryBgHover",
  "colorPrimaryText",
  "colorPrimaryTextHover",
  "colorPrimaryTextActive",
  "colorPrimaryBorder",
] as const;

/** The same config with those tokens and every component override left to antd. */
function antdOwn(config: ThemeConfig): ThemeConfig {
  const token = Object.fromEntries(
    Object.entries(config.token ?? {}).filter(([name]) => !(REMAPPED as readonly string[]).includes(name))
  );
  return { ...config, token, components: {} };
}

/** Both configs a host can take, by name. */
const CONFIGS: readonly [string, (mode: ThemeMode) => ThemeConfig][] = [
  ["toAntdThemeConfig", toAntdThemeConfig],
  ["toAntdThemeWithButtonFocus", (mode) => toAntdThemeWithButtonFocus(mode).config],
];
const hostCases = [...palettes, ...AWKWARD].flatMap((p) => MODES.map((mode): [string, ThemeMode, Palette] => [p.name, mode, p]));
const cases = palettes.flatMap((p) => MODES.map((mode): [string, ThemeMode, Palette] => [p.name, mode, p]));

/** jsdom does not resolve custom properties; stub the one read the bridge makes. */
function hostDocument(palette: Palette, mode: ThemeMode): void {
  const roles = paletteRoles(palette, mode);
  document.documentElement.setAttribute("data-theme", mode);
  vi.stubGlobal("getComputedStyle", () => ({
    getPropertyValue: (prop: string) => roles[prop.replace("--stapel-", "")] ?? "",
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("data-theme");
});

beforeAll(() => {
  console.info(`palette gate: antd ${antdVersion}`);
});

describe(`antd-derived contrast per palette (antd ${antdVersion})`, () => {
  it("runs on an antd minor that has been measured", () => {
    const minor = antdVersion.split(".").slice(0, 2).join(".");
    expect(gate.measuredMinors, `antd ${antdVersion}: redo the sweep of antd's style sources for accent text over a fill (COMPONENT_PAIRS in antdContrast.ts), run this gate, then add ${minor} to contrast-gate.json`).toContain(minor);
  });

  it("the scaffold project runs this gate on the version in contrast-gate.json", ({ task }) => {
    expect(pkg.devDependencies["antd-scaffold"]).toBe(`npm:antd@${gate.antd}`);
    expect(scaffoldVersion).toBe(gate.antd);
    expect(["antd", "antd-scaffold"]).toContain(task.file.projectName);
    if (task.file.projectName === "antd-scaffold") expect(antdVersion).toBe(gate.antd);
  });

  it("covers every palette of the set", () => {
    expect(palettes.length).toBeGreaterThan(0);
  });

  it.each(cases)("%s in %s is AA on every fill", (name, mode, palette) => {
    hostDocument(palette, mode);
    for (const [api, build] of CONFIGS) {
      const config = build(mode);
      expect(config.token?.colorPrimary).toBe(paletteRoles(palette, mode).brand);
      const measured = [...measureAntd(config), ...measureComponentAccents(config)];
      const tightest = worst(measured);
      console.info(
        `antd ${antdVersion} ${api} ${name} ${mode}: worst ${tightest.ratio.toFixed(2)} (${tightest.fg} on ${tightest.bg})`
      );
      expect(failures(measured)).toEqual([]);
    }
  });

  it("sees the subject: without the colorLinkActive mapping the gate fails", () => {
    const [palette] = palettes;
    if (palette === undefined) throw new Error("the palette set is empty");
    hostDocument(palette, "dark");
    const config = toAntdThemeConfig("dark");
    const { colorLinkActive, ...token } = config.token ?? {};
    expect(colorLinkActive).toBeDefined();
    expect(failures(measureAntd({ ...config, token })).join("\n")).toContain("colorLinkActive on ");
  });

  it("sees the subject: without the Menu accent the gate fails", () => {
    const [palette] = palettes;
    if (palette === undefined) throw new Error("the palette set is empty");
    hostDocument(palette, "dark");
    const config = toAntdThemeConfig("dark");
    const { Menu, ...components } = config.components ?? {};
    expect(Menu).toBeDefined();
    expect(failures(measureComponentAccents({ ...config, components })).join("\n")).toContain("on Menu.itemHoverBg");
  });

  it.each(AWKWARD.map((p): [string, Palette] => [p.name, p]))("the awkward host %s is one the token generator accepts", (_name, p) => {
    const theme = {
      ...defaultTheme,
      ramps: { ...defaultTheme.ramps, ...p.ramps },
      core: { ...defaultTheme.core, ...p.core },
    };
    expect(validateTheme(theme, mergeRamps(standardRamps, theme.ramps)).errors).toEqual([]);
  });

  it.each(hostCases)("%s in %s: the ring of a slider handle is ≥ 3:1, and a primary tour is AA", (_name, mode, palette) => {
    hostDocument(palette, mode);
    for (const [api, build] of CONFIGS) {
      const config = build(mode);
      const tour = measureComponentAccents(config).filter(({ bg }) => bg.includes("primary tour"));
      expect(tour).toHaveLength(2);
      expect(failures([...measureSliderRing(config), ...measurePrimaryTour(config), ...tour]), api).toEqual([]);
    }
  });

  it("sees the subject: with antd's own Slider, Tour and Button values those parts fail", () => {
    const [palette] = palettes;
    if (palette === undefined) throw new Error("the palette set is empty");
    const without = (mode: ThemeMode, name: "Slider" | "Tour" | "Button"): string => {
      hostDocument(palette, mode);
      const config = toAntdThemeConfig(mode);
      // antd's ring reads the global `colorPrimaryBorder`, which is the focus outline here.
      const own = name === "Slider" ? { handleColor: painted(antdOwn(config)).colorPrimaryBorder } : undefined;
      const components = { ...config.components, [name]: own };
      const bare = { ...config, components };
      return failures([...measureSliderRing(bare), ...measurePrimaryTour(bare), ...measureComponentAccents(bare)]).join("\n");
    };
    for (const mode of MODES) {
      expect(without(mode, "Slider")).toContain("slider ring on colorBgContainer");
      expect(without(mode, "Slider")).toContain("slider ring, slider hovered on colorBgContainer");
      expect(without(mode, "Tour")).toContain("on hovered previous button of a primary tour");
      expect(without(mode, "Tour")).toContain("focus outline on primary tour popup");
    }
    expect(without("dark", "Button")).toContain("(next button of a primary tour)");
  });

  it.each(cases)("%s in %s: a selected item still changes when it is hovered or active", (_name, mode, palette) => {
    hostDocument(palette, mode);
    const token = painted(toAntdThemeConfig(mode));
    expect(deltaEOK(token.colorPrimaryBg, token.colorPrimaryBgHover)).toBeGreaterThanOrEqual(MIN_STATE_DISTANCE);
    expect(deltaEOK(token.controlItemBgActive, token.controlItemBgActiveHover)).toBeGreaterThanOrEqual(MIN_STATE_DISTANCE);
  });

  it.each(cases)("%s in %s: a hover fill moves the way antd's own does, and as far", (_name, mode, palette) => {
    hostDocument(palette, mode);
    for (const [, build] of CONFIGS) {
      const config = build(mode);
      const own = hoverFills(antdOwn(config));
      const rows = hoverFills(config);
      expect(rows).toHaveLength(own.length);
      for (const [i, { where, rest, hover }] of rows.entries()) {
        const before = own[i];
        if (before === undefined) throw new Error(where);
        if (mode === "dark") expect(oklab(hover)[0], `${where} lightens`).toBeGreaterThan(oklab(rest)[0]);
        if (where.endsWith("selected")) {
          expect(deltaEOK(rest, hover), where).toBeGreaterThanOrEqual(mode === "dark" ? 0.06 : MIN_STATE_DISTANCE);
        } else if (mode === "dark" && where.startsWith("Menu")) {
          // antd's own step leaves the accent on a nested submenu under 4.5.
          // There the fill lies on another one, which shortens the step.
          expect(deltaEOK(rest, hover), where).toBeGreaterThanOrEqual(where === "Menu nested" ? 0.065 : 0.07);
        } else {
          expect({ rest, hover }, where).toEqual({ rest: before.rest, hover: before.hover });
        }
      }
    }
  });

  it.each(palettes.map((p): [string, Palette] => [p.name, p]))(
    "%s in light: the component accents are the values antd derives",
    (_name, palette) => {
      hostDocument(palette, "light");
      for (const [api, build] of CONFIGS) {
        const config = build("light");
        const { Menu, Dropdown, Tree, TreeSelect, Calendar, Tag, Table, Tour, ...rest } = config.components ?? {};
        const token = painted(config);
        const accent = { colorPrimary: token.colorPrimary };
        expect({ Menu, Dropdown, Tree, TreeSelect, Calendar, Tag, Table }, api).toEqual({
          Menu: {
            itemHoverBg: token.colorBgTextHover,
            itemSelectedColor: token.colorPrimary,
            subMenuItemSelectedColor: token.colorPrimary,
          },
          Dropdown: { ...accent, controlItemBgActiveHover: token.controlItemBgActiveHover },
          Tree: accent,
          TreeSelect: accent,
          Calendar: accent,
          Tag: accent,
          Table: accent,
        });
        // antd composites the first itself; the others are contrast fixes in both modes.
        expect(Object.keys(Tour ?? {}).sort()).toEqual([
          "primaryNextBtnHoverBg",
          "primaryPrevBtnBg",
          "stapelTourFocusRing",
        ]);
        const without = { ...config, components: rest };
        expect(measureComponentAccents(config)).toEqual(measureComponentAccents(without));
        expect(hoverFills(config)).toEqual(hoverFills(without));
      }
    }
  );

  it.each(cases)("%s in %s, nested in the other mode, paints what it paints alone", (_name, mode, palette) => {
    const other = mode === "dark" ? "light" : "dark";
    for (const [api, build] of CONFIGS) {
      hostDocument(palette, other);
      const outer = build(other);
      hostDocument(palette, mode);
      const alone = build(mode);
      const nested = nestedIn(outer, alone);
      const measured = [...measureAntd(nested), ...measureComponentAccents(nested), ...measureFocusOutline(nested)];
      expect(failures(measured), api).toEqual([]);
      expect(hoverFills(nested), api).toEqual(hoverFills(alone));
      expect(buttonTokens(nested), api).toEqual(buttonTokens(alone));
      // Nothing of the outer theme is left, measured above or not.
      expect(nested.token, api).toEqual(alone.token);
      expect(nested.components, api).toEqual(alone.components);
    }
  });

  it.each(cases)("%s in %s: the plain config inside the focus pair of the other mode", (_name, mode, palette) => {
    const other = mode === "dark" ? "light" : "dark";
    hostDocument(palette, other);
    const outer = toAntdThemeWithButtonFocus(other).config;
    hostDocument(palette, mode);
    const plain = toAntdThemeConfig(mode);
    const nested = nestedIn(outer, plain);
    expect(failures(measureButtonOutline(nested))).toEqual([]);
    expect(measurePressedPrimary(nested)).toEqual(measurePressedPrimary(antdOwn(plain)));
    expect(nested.components).toEqual(plain.components);
  });

  it.each(cases)("%s in %s: Button, the Slider track and marks keep antd's own values outside the focus pair", (_name, mode, palette) => {
    hostDocument(palette, mode);
    const config = toAntdThemeConfig(mode);
    const tokenOnly: ThemeConfig = { token: toAntdTheme(mode) };
    // `colorPrimaryBgHover` (hovered filled button) and `colorLinkActive`
    // (pressed link) are contrast fixes; Button does not read the others, only
    // the focus pair's rule reads `stapelFocusRing`, and only the "next" button
    // of a primary Tour reads `colorWhite`.
    const fixes = [
      "stapelFocusRing",
      "colorWhite",
      "colorLinkActive",
      "colorPrimaryBgHover",
      "colorPrimaryText",
      "colorPrimaryTextActive",
      "colorPrimaryTextHover",
      "controlItemBgActiveHover",
    ];
    for (const host of [config, tokenOnly]) {
      const now = buttonTokens(host);
      const own = buttonTokens(antdOwn(host));
      const changed = Object.keys(now).filter((key) => String(now[key]) !== String(own[key]));
      expect(changed.filter((key) => !fixes.includes(key))).toEqual([]);
      const before = measurePressedPrimary(antdOwn(host));
      for (const [i, { fg, ratio }] of measurePressedPrimary(host).entries()) {
        expect(ratio, fg).toBeGreaterThanOrEqual(before[i]?.ratio ?? Infinity);
      }
    }
    const own = painted(antdOwn(config));
    expect(config.components?.Slider).toMatchObject({
      trackBg: own.colorPrimaryBorder,
      trackHoverBg: own.colorPrimaryBorderHover,
      dotActiveBorderColor: own.colorPrimaryBorder,
    });
  });

  it.each(MODES)("keeps the painted accents of random palettes off error and warning in %s", (mode) => {
    const pool = palettes.filter((p) => p.random);
    expect(pool.length).toBeGreaterThan(0);
    const near = pool.flatMap((p) => {
      hostDocument(p, mode);
      const token = painted(toAntdThemeConfig(mode));
      return (["colorError", "colorWarning"] as const)
        .map((status) => ({ status, distance: deltaEOK(token.colorPrimary, token[status]) }))
        .filter(({ distance }) => distance < MIN_PALETTE_DISTANCE)
        .map(({ status, distance }) => `${p.name}/${status} ${distance.toFixed(4)}`);
    });
    expect(near).toEqual([]);
  });

  it.each(MODES)("keeps the painted accents of random palettes apart in %s", (mode) => {
    const pool = palettes
      .filter((p) => p.random)
      .map((p) => {
        hostDocument(p, mode);
        return { name: p.name, painted: painted(toAntdThemeConfig(mode)).colorPrimary };
      });
    const pairs = pool
      .flatMap((a, i) =>
        pool.slice(i + 1).map((b) => ({ pair: `${a.name}/${b.name}`, distance: deltaEOK(a.painted, b.painted) }))
      )
      .sort((a, b) => a.distance - b.distance);
    const listed = pairs.map((p) => `${p.pair} ${p.distance.toFixed(4)}`);
    console.info(`antd ${antdVersion} painted ${mode}, closest: ${listed.slice(0, 6).join(", ")}`);
    expect(pairs).toHaveLength((pool.length * (pool.length - 1)) / 2);
    expect(listed.filter((_, i) => (pairs[i]?.distance ?? 0) < MIN_PALETTE_DISTANCE)).toEqual([]);
  });

  const failuresOverSet = (
    build: (mode: ThemeMode) => ThemeConfig,
    measure: (config: ThemeConfig) => Measured[]
  ): string[] =>
    cases.flatMap(([name, mode, palette]) => {
      hostDocument(palette, mode);
      return failures(measure(build(mode))).map((f) => `${name} ${mode}: ${f}`);
    });
  const pair = (mode: ThemeMode): ThemeConfig => toAntdThemeWithButtonFocus(mode).config;

  it.each(CONFIGS)("%s: the focus outline is ≥ 3:1 on every surface", (_api, build) => {
    expect(failuresOverSet(build, measureFocusOutline)).toEqual([]);
  });

  it("the focus pair: a Button outline is ≥ 3:1 and a pressed primary label is AA", () => {
    expect(failuresOverSet(pair, measureButtonOutline)).toEqual([]);
    expect(failuresOverSet(pair, measurePressedPrimary)).toEqual([]);
  });

  it.each(cases)("%s in %s: the focus pair differs from the default config on Button alone", (_name, mode, palette) => {
    hostDocument(palette, mode);
    const plain = toAntdThemeConfig(mode);
    const paired = pair(mode);
    expect(paired.token).toEqual(plain.token);
    expect(hoverFills(paired)).toEqual(hoverFills(plain));
    expect(measureComponentAccents(paired)).toEqual(measureComponentAccents(plain));
  });
});
