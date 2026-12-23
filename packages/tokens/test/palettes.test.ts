import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MIN_PALETTE_DISTANCE,
  deltaEOK,
  measurePalette,
  oklch,
  paletteDistances,
  validatePalette,
  validatePaletteSet,
  // @ts-expect-error — .mjs has no type declarations; it's a build/gen tool.
} from "../src/gen/palettes.mjs";

interface Palette {
  name: string;
  random: boolean;
  ramps: { brand: Record<string, string> };
}

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string): string => readFileSync(resolve(PKG_ROOT, file), "utf8");

const source = read("palettes.standard.json");
const { palettes } = JSON.parse(source) as { palettes: Palette[] };
const theme = JSON.parse(read("theme.default.json"));
const ramps = JSON.parse(read("ramps.standard.json"));

const byName = (name: string): Palette => {
  const found = palettes.find((p) => p.name === name);
  if (found === undefined) throw new Error(`no palette "${name}"`);
  return found;
};

describe("palettes.standard.json", () => {
  it("is byte-stable: two-space JSON, fixed key order, ascending steps", () => {
    expect(source).toBe(`${JSON.stringify(JSON.parse(source), null, 2)}\n`);
    for (const p of palettes) {
      expect(Object.keys(p)).toEqual(["name", "random", "ramps"]);
      expect(Object.keys(p.ramps)).toEqual(["brand"]);
    }
  });

  it("only ever appends names", () => {
    const published = [
      "default", "ocean", "forest", "crimson", "graphite", "amber",
      "olive", "teal", "violet", "purple", "magenta", "rose",
    ];
    expect(palettes.map((p) => p.name).slice(0, published.length)).toEqual(published);
  });

  it("keeps the status-coloured palettes out of the random pool", () => {
    expect(palettes.filter((p) => !p.random).map((p) => p.name)).toEqual(["crimson", "amber"]);
  });

  it("`default` is the default theme's own brand ramp", () => {
    expect(byName("default").ramps.brand).toEqual(theme.ramps.brand);
  });

  it("ships in the package and is exported", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.files).toContain("palettes.standard.json");
    expect(pkg.exports["./palettes.standard.json"]).toBe("./palettes.standard.json");
  });
});

describe("role gate per palette", () => {
  it.each(palettes.map((p): [string, Palette] => [p.name, p]))("%s passes in both modes", (name, palette) => {
    const m = measurePalette(palette, theme, ramps);
    for (const mode of ["light", "dark"]) {
      console.info(`roles ${name} ${mode}: worst ${m[mode].ratio.toFixed(2)} (${m[mode].fg} on ${m[mode].bg})`);
    }
    expect(validatePalette(palette, theme, ramps)).toEqual([]);
  });

  it("sees the subject: a pale 500 fails", () => {
    const pale = { ...byName("default"), ramps: { brand: { ...byName("default").ramps.brand, 500: "#98a5fa" } } };
    const errors: string[] = validatePalette(pale, theme, ramps);
    expect(errors.some((e) => e.includes("text-on-accent on brand (light)"))).toBe(true);
  });

  it("rejects a ramp with a missing step", () => {
    const { 900: _dropped, ...brand } = byName("default").ramps.brand;
    expect(validatePalette({ ...byName("default"), ramps: { brand } }, theme, ramps)[0]).toContain("needs [");
  });
});

describe("set rules", () => {
  it("hold for the shipped set", () => {
    const [closest] = paletteDistances(palettes, theme, ramps).sort(
      (a: { distance: number }, b: { distance: number }) => a.distance - b.distance
    );
    console.info(`closest: ${closest.a}/${closest.b} ${closest.mode} ΔE OK ${closest.distance.toFixed(4)}`);
    expect(validatePaletteSet(palettes, theme, ramps)).toEqual([]);
  });

  it("see the subject: an entry at the error hue cannot be random", () => {
    const crimson = byName("crimson");
    const red = { ...crimson, name: "red", random: true, ramps: { brand: { ...crimson.ramps.brand, 500: "#c13838" } } };
    expect(oklch("#c13838").h).toBeCloseTo(25, 0);
    const errors: string[] = validatePaletteSet([...palettes, red], theme, ramps);
    expect(errors.some((e) => e.startsWith('palette "red"') && e.includes('"error" (light)'))).toBe(true);
  });

  it("see the subject: a random accent on top of the warning colour fails", () => {
    const olive = byName("olive");
    const near = { ...olive, name: "near", ramps: { brand: { ...olive.ramps.brand, 300: "#e8b34b" } } };
    const errors: string[] = validatePaletteSet([...palettes, near], theme, ramps);
    expect(errors).toContainEqual(expect.stringContaining('palette "near" and "warning" (dark): ΔE OK 0.000'));
  });

  it("see the subject: two accents closer than the threshold fail", () => {
    const twin = { ...byName("teal"), name: "twin" };
    const errors: string[] = validatePaletteSet([...palettes, twin], theme, ramps);
    expect(errors.some((e) => e.includes('"teal" and "twin"'))).toBe(true);
    expect(deltaEOK("#000000", "#ffffff")).toBeCloseTo(1, 3);
    expect(MIN_PALETTE_DISTANCE).toBe(0.05);
  });
});
