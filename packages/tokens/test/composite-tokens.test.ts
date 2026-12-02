import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error — untyped .mjs engine
import * as lib from "../src/gen/lib.mjs";

// Composite token types (layered shadows, per-mode scales, type roles,
// surface bundles, type blocks, role groups, backdrops, declared contrast
// pairs) — validation and the contrast arithmetic, engine-level. The real
// Tailwind compile of the same features is in tailwind-theme.test.ts.

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, "..");
const read = (p: string) => JSON.parse(readFileSync(resolve(pkgRoot, p), "utf8"));
const DEFAULT = read("theme.default.json");
const STANDARD = read("ramps.standard.json");

type Theme = Record<string, unknown>;
const build = (host: Theme) => {
  const theme = lib.mergeTheme(DEFAULT, host);
  const ramps = lib.mergeRamps(STANDARD, theme.ramps ?? {});
  return { theme, ramps, ...lib.validateTheme(theme, ramps) };
};
const errorsOf = (host: Theme) => build(host).errors.join("\n");

const glass = { light: { ref: "gray.25", alpha: 0.7 }, dark: { ref: "gray.900", alpha: 0.6 } };

describe("$replace — a host section that is complete on its own", () => {
  it("drops the default's roles and steps from a replaced section, keeps the rest merged", () => {
    const { theme, errors } = build({
      $replace: ["scales.radii", "elevation"],
      scales: { radii: { pill: 999 } },
      elevation: { flat: { light: "none", dark: "none" } },
    });
    expect(errors).toEqual([]);
    expect(theme.scales.radii).toEqual({ pill: 999 });
    expect(Object.keys(theme.elevation)).toEqual(["flat"]);
    expect(theme.scales.spacing).toEqual(DEFAULT.scales.spacing);
    expect(Object.keys(theme.core)).toEqual(Object.keys(DEFAULT.core));
  });

  it("rejects a path that is not a replaceable section", () => {
    expect(errorsOf({ $replace: ["scales.nope"] })).toMatch(/\$replace → "scales.nope" — not a replaceable section/);
  });
});

describe("layered shadows", () => {
  it("renders inset layers and alpha colours per mode", () => {
    const { theme, ramps, errors } = build({
      elevation: {
        card: {
          light: [
            { x: 0, y: 2, blur: 12, color: { ref: "gray.900", alpha: 0.05 } },
            { x: 0, y: 1, blur: 0, inset: true, color: { ref: "gray.25", alpha: 0.85 } },
          ],
          dark: [{ x: 0, y: 2, blur: 16, spread: 1, color: { ref: "gray.950" } }],
        },
      },
    });
    expect(errors).toEqual([]);
    const r = lib.resolveTheme(theme, ramps);
    expect(r.elevation.card.light).toBe("0 2px 12px rgb(21 26 35 / 0.05), inset 0 1px 0 rgb(255 255 255 / 0.85)");
    expect(r.elevation.card.dark).toMatch(/^0 2px 16px 1px #[0-9a-f]{6}$/);
  });

  it("rejects a raw colour or an unknown role in a layer", () => {
    const all = errorsOf({
      elevation: {
        bad: {
          light: [{ x: 0, y: 1, blur: 2, color: "#000000" }],
          dark: [{ x: 0, y: 1, blur: 2, color: { role: "nope" } }],
        },
      },
    });
    expect(all).toMatch(/elevation "bad".light\[0\].color — expected \{ "ref"/);
    expect(all).toMatch(/elevation "bad".dark\[0\].color.role → "nope" — not a colour role/);
  });
});

describe("type roles, families and per-mode scales", () => {
  const fam = { fontFamily: { display: { stack: "'Display', sans-serif", weights: [700] } } };

  it("a type weight the family does not load is an error (the browser would synthesise it)", () => {
    const all = errorsOf({ scales: { ...fam, type: { title: { family: "display", size: 24, lineHeight: 30, weight: 800 } } } });
    expect(all).toMatch(/scales.type "title".weight 800 — family "display" loads only 700/);
  });

  it("names an unknown family, a bad transform and a bad moded value", () => {
    const all = errorsOf({
      scales: {
        type: { x: { family: "nope", size: 10, lineHeight: 12, weight: 400, textTransform: "shout" } },
        blur: { frost: { light: 8 } },
      },
    });
    expect(all).toMatch(/scales.type "x".family → "nope"/);
    expect(all).toMatch(/textTransform → "shout"/);
    expect(all).toMatch(/scales.blur "frost" — expected px/);
  });

  it("a per-mode scale goes into the themed blocks, a plain one into :root only", () => {
    const { theme, ramps } = build({ scales: { blur: { frost: { light: 8, dark: 12 } }, dimensions: { ring: 2 } } });
    const css: string = lib.renderCss(lib.resolveTheme(theme, ramps));
    const [light, dark] = css.split('[data-theme="dark"]');
    expect(light).toContain("--stapel-blur-frost: 8px;");
    expect(dark).toContain("--stapel-blur-frost: 12px;");
    expect(light).toContain("--stapel-dimension-ring: 2px;");
    expect(dark).not.toContain("--stapel-dimension-ring");
  });
});

describe("surface bundles", () => {
  it("validates every part by name", () => {
    const all = errorsOf({
      translucent: { veil: { ...glass, over: "surface" } },
      surfaces: {
        a: { fill: "nope", stroke: "nope2", shadow: "nope3", backdropBlur: "nope4", radius: "nope5" },
        b: { fill: "surface", fallbackAlpha: 0.1 },
      },
    });
    expect(all).toMatch(/surface "a".fill → "nope"/);
    expect(all).toMatch(/surface "a".stroke → "nope2"/);
    expect(all).toMatch(/surface "a".shadow → "nope3"/);
    expect(all).toMatch(/surface "a".backdropBlur → "nope4"/);
    expect(all).toMatch(/surface "a".radius → "nope5"/);
    expect(all).toMatch(/surface "b".fallbackAlpha — only meaningful with a backdropBlur/);
    expect(all).toMatch(/surface "b".fallbackAlpha — the fill "surface" is not a translucent role/);
  });
});

describe("type blocks and role groups", () => {
  const notice = {
    notice: { light: "blue.500", dark: "blue.300" },
    "notice-bg": { light: "blue.100", dark: "blue.900" },
    "notice-on": { light: "gray.25", dark: "gray.900" },
  };

  it("a declared block needs its base / -bg / -on sub-roles", () => {
    expect(errorsOf({ typeBlocks: ["notice"], core: { notice: notice.notice } })).toMatch(
      /type block "notice" — missing sub-role\(s\) notice-bg, notice-on/,
    );
  });

  it("with a -fg sub-role the gate measures -fg on -bg, not the base", () => {
    // fg deliberately illegible on its tint: blue.300 on blue.100 in light
    const all = errorsOf({ typeBlocks: ["notice"], core: { ...notice, "notice-fg": { light: "blue.300", dark: "blue.100" } } });
    expect(all).toMatch(/contrast: notice-fg on notice-bg \(light\)/);
    expect(all).not.toMatch(/contrast: notice on notice-bg/);
  });

  it("classifies roles into dictionary families, blocks, groups and ungrouped", () => {
    const { theme, ramps } = build({
      typeBlocks: ["notice"],
      roleGroups: { rail: "navigation rail" },
      core: { ...notice, "rail-bg": { light: "gray.900", dark: "gray.850" }, stray: { light: "gray.500", dark: "gray.500" } },
    });
    const roles = lib.resolveTheme(theme, ramps).roles;
    expect(roles.typeBlocks.notice).toEqual(["notice", "notice-bg", "notice-on"]);
    expect(roles.groups).toEqual({ rail: ["rail-bg"] });
    expect(roles.ungrouped).toEqual(["stray"]);
    expect(roles.dictionary["focus-ring"]).toEqual(["focus-ring"]);
  });
});

describe("backdrops and declared contrast pairs — composited, worst candidate wins", () => {
  it("one dark candidate among light ones fails the pair, and the message names it", () => {
    const host = {
      translucent: { veil: { light: { ref: "gray.25", alpha: 0.3 }, dark: { ref: "gray.950", alpha: 0.3 }, over: "surface", fg: [] } },
      backdrops: { stage: [["surface"], ["surface-sunken"], ["gray-slab"]] },
      core: { "gray-slab": { light: "gray.900", dark: "gray.25" } },
      roleGroups: { gray: "test slab" },
      contrastPairs: [{ fg: "text", bg: ["stage", "veil"], min: 4.5, label: "copy on the veil" }],
    };
    const all = errorsOf(host);
    expect(all).toMatch(/contrast: text on stage>veil \(light, composited\) = [\d.]+:1 < 4.5 \(WCAG AA\) — worst on #[0-9a-f]{6} \[copy on the veil\]/);
    // without the dark candidate the same pair passes
    const ok = { ...host, backdrops: { stage: [["surface"], ["surface-sunken"]] } };
    expect(errorsOf(ok)).not.toMatch(/text on stage>veil/);
  });

  it("composites a translucent FOREGROUND over the background before measuring", () => {
    const all = errorsOf({
      translucent: { "ink-ghost": { light: { ref: "gray.900", alpha: 0.2 }, dark: { ref: "gray.25", alpha: 0.2 }, use: "fg" } },
      contrastPairs: [{ fg: "ink-ghost", bg: "surface", min: 4.5 }],
    });
    expect(all).toMatch(/contrast: ink-ghost on surface \(light, composited\)/);
    expect(all).toMatch(/contrast: ink-ghost on surface \(dark, composited\)/);
  });

  it("a translucent foreground no pair names is reported NOT MEASURED", () => {
    const { warnings, errors } = build({
      translucent: { "ink-ghost": { light: { ref: "gray.900", alpha: 0.2 }, dark: { ref: "gray.25", alpha: 0.2 }, use: "fg" } },
    });
    expect(errors).toEqual([]);
    expect(warnings.join("\n")).toMatch(/NOT MEASURED — translucent "ink-ghost"/);
  });

  it("a translucent layer with nothing opaque beneath it is an error, not a guess", () => {
    expect(
      errorsOf({ translucent: { veil: { ...glass, over: "surface" } }, contrastPairs: [{ fg: "text", bg: ["veil"], min: 4.5 }] }),
    ).toMatch(/contrastPairs\[0\].bg \(light\) — "veil" is translucent with nothing opaque beneath it/);
  });

  it("rejects unknown layers, a backdrop above the bottom and a self-referencing backdrop", () => {
    const all = errorsOf({
      backdrops: { a: [["surface", "b"]], b: [["b", "surface"]], c: [["nope"]] },
    });
    expect(all).toMatch(/backdrop "a"\[0\]\[1\] → "b" — .*a backdrop can only be the bottom layer/);
    expect(all).toMatch(/backdrop "c"\[0\]\[0\] → "nope"/);
    const self = errorsOf({ backdrops: { b: [["b", "surface"]] } });
    expect(self).toMatch(/backdrop "b" \(light\) — backdrop "b" refers to itself/);
  });

  it("a translucent-in-one-mode foreground in the dictionary cross product is composited too", () => {
    const all = errorsOf({
      $replace: ["core"],
      core: { surface: DEFAULT.core.surface, "surface-raised": DEFAULT.core["surface-raised"], text: DEFAULT.core.text },
      contrastExceptions: [],
      translucent: {
        border: { light: { ref: "gray.500" }, dark: { ref: "gray.25", alpha: 0.1 }, use: "line", over: "surface" },
      },
    });
    expect(all).toMatch(/contrast: border on surface-raised \(dark\) = 1\.\d:1 < 3/);
  });

  it("one exception entry may cover both modes", () => {
    const host = {
      translucent: { veil: { light: { ref: "gray.950", alpha: 0.9 }, dark: { ref: "gray.25", alpha: 0.9 }, over: "surface", fg: ["text"] } },
      contrastExceptions: [
        ...DEFAULT.contrastExceptions,
        { fg: "text", bg: "veil", mode: ["light", "dark"], reason: "the veil only ever carries inverse labels" },
      ],
    };
    expect(build(host).errors).toEqual([]);
  });
});

describe("radial gradient geometry", () => {
  it("rejects a size on a linear gradient and a malformed centre", () => {
    const all = errorsOf({
      gradients: {
        a: { size: "20vw", light: [{ ref: "gray.25" }, { ref: "gray.50" }], dark: [{ ref: "gray.900" }, { ref: "gray.950" }] },
        b: { type: "radial", center: [10], light: [{ ref: "gray.25" }, { ref: "gray.50" }], dark: [{ ref: "gray.900" }, { ref: "gray.950" }] },
      },
    });
    expect(all).toMatch(/gradient "a".size → "20vw" — radial only/);
    expect(all).toMatch(/gradient "b".center — radial only; \[x, y\]/);
  });
});
