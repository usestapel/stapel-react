import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error — untyped .mjs engine
import * as lib from "../src/gen/lib.mjs";

// The tailwind@4 adapter as a token-clean Tailwind theme, proven with the REAL
// Tailwind v4 CLI: stock palette and stock scale names compile to nothing,
// token classes compile, `dark:` follows the data-theme attribute, composite
// surfaces (translucent roles, gradients, blur) are utilities.
//
// What this gate cannot see: whether a page USES the tokens (that is the
// lint's job), runtime rendering in a browser (no layout, no computed style),
// and any Tailwind version other than the one in devDependencies.

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, "..");
const repoRoot = resolve(here, "../../..");
const fixture = resolve(here, "fixtures/tailwind-theme");
const bin = resolve(pkgRoot, "bin/stapel-tokens.mjs");

function tailwindBin(): string {
  for (const p of [
    resolve(pkgRoot, "node_modules/.bin/tailwindcss"),
    resolve(repoRoot, "node_modules/.bin/tailwindcss"),
  ]) {
    if (existsSync(p)) return p;
  }
  throw new Error("tailwindcss CLI not found — is @tailwindcss/cli installed?");
}

function generate(dir: string, extra: string[] = []) {
  return spawnSync(
    process.execPath,
    [bin, "--theme", resolve(fixture, "stapel.theme.json"), "--out", resolve(dir, "out"), "--targets", "core,tailwind@4", ...extra],
    { encoding: "utf8" },
  );
}

function compile(): { css: string; dir: string } {
  const dir = mkdtempSync(resolve(tmpdir(), "stapel-tw-theme-"));
  copyFileSync(resolve(fixture, "input.css"), resolve(dir, "input.css"));
  copyFileSync(resolve(fixture, "markup.html"), resolve(dir, "markup.html"));
  const gen = generate(dir);
  expect(gen.status, gen.stderr).toBe(0);
  execFileSync(tailwindBin(), ["-i", "input.css", "-o", "out.css"], { cwd: dir, stdio: "pipe" });
  return { css: readFileSync(resolve(dir, "out.css"), "utf8"), dir };
}

/** The selector of a compiled utility, as Tailwind escapes it. */
const sel = (cls: string) => `.${cls.replace(/([:/.])/g, "\\$1")} {`;

describe("tailwind@4 adapter under the real Tailwind v4 compiler", () => {
  const { css, dir } = compile();

  it("compiles the stock palette to NOTHING (bg-blue-500, text-white, bg-black, ring-white, border-gray-200)", () => {
    for (const cls of ["bg-blue-500", "text-white", "bg-black", "ring-white", "border-gray-200"]) {
      expect(css, cls).not.toContain(sel(cls));
    }
    expect(css).not.toMatch(/--color-(blue|white|black|gray)/);
  });

  it("compiles stock scale names the theme does not define to NOTHING", () => {
    for (const cls of ["rounded-2xl", "shadow-2xl", "text-base", "font-normal", "drop-shadow-md", "inset-shadow-sm", "md:p-2", "lg:p-3"]) {
      expect(css, cls).not.toContain(sel(cls));
    }
  });

  it("compiles token classes through the runtime CSS variables", () => {
    for (const cls of ["bg-brand", "text-text-muted", "rounded-md", "text-md", "font-medium", "shadow-low", "backdrop-blur-md", "p-5"]) {
      expect(css, cls).toContain(sel(cls));
    }
    expect(css).toMatch(/\.bg-brand \{\s*background-color: var\(--color-brand\)/);
    expect(css).toMatch(/--color-brand: var\(--stapel-brand\)/);
    expect(css).toMatch(/\.shadow-low \{\s*--tw-shadow: var\(--stapel-elevation-low\)/);
    // Stock spacing stays (F3): p-5 is Tailwind's 5 × --spacing, not a theme step.
    expect(css).toMatch(/\.p-5 \{\s*padding: calc\(var\(--spacing\) \* 5\)/);
  });

  it("keeps the colour keywords and native alpha", () => {
    for (const cls of ["bg-transparent", "text-current", "bg-inherit", "bg-brand/50"]) {
      expect(css, cls).toContain(sel(cls));
    }
  });

  it("binds dark: to the data-theme attribute, not prefers-color-scheme", () => {
    expect(css).toMatch(
      /\.dark\\:bg-surface-raised \{\s*&:where\(\[data-theme="dark"\], \[data-theme="dark"\] \*\)/,
    );
    expect(css).not.toContain("prefers-color-scheme");
  });

  it("uses the theme's breakpoints, not stock sm/md/lg", () => {
    expect(css).toMatch(/\.tablet\\:p-4 \{\s*@media \(width >= 768px\)/);
  });

  it("emits translucent roles and gradients as utilities over runtime vars", () => {
    expect(css).toMatch(/\.bg-glass \{\s*background-color: var\(--color-glass\)/);
    expect(css).toMatch(/\.border-glass-edge \{\s*border-color: var\(--color-glass-edge\)/);
    expect(css).toMatch(/\.bg-gradient-sheen \{\s*background-image: var\(--stapel-gradient-sheen\)/);
    // the runtime values switch per mode in tokens.css
    const tokens = readFileSync(resolve(dir, "out/tokens.css"), "utf8");
    const [light = "", dark = ""] = tokens.split('[data-theme="dark"]');
    expect(light).toContain("--stapel-glass: rgb(255 255 255 / 0.72);");
    expect(dark).toContain("--stapel-glass: rgb(21 26 35 / 0.6);");
    expect(light).toContain(
      "--stapel-gradient-sheen: linear-gradient(180deg, rgb(255 255 255 / 0.6) 0%, rgb(255 255 255 / 0) 100%);",
    );
  });

  it("compiles composite roles: type-<role>, surface-<name>, layered shadows, per-mode blur, host radii, dimensions", () => {
    expect(css).toMatch(
      /\.type-eyebrow \{\s*font-family: var\(--stapel-font-family-sans\);\s*font-size: var\(--stapel-type-eyebrow-size\);\s*line-height: var\(--stapel-type-eyebrow-line-height\);\s*font-weight: var\(--stapel-type-eyebrow-weight\);\s*letter-spacing: var\(--stapel-type-eyebrow-tracking\);\s*text-transform: uppercase;\s*font-variant-numeric: tabular-nums;/,
    );
    expect(css).toMatch(/\.type-heading \{\s*font-family: var\(--stapel-font-family-display\)/);
    expect(css).toMatch(/\.font-display \{\s*font-family: var\(--font-display\)/);
    const panel = /\.surface-panel \{[^]*?\n {2}\}/.exec(css)?.[0] ?? "";
    expect(panel).toContain("background-color: var(--stapel-glass);");
    expect(panel).toContain("border-color: var(--stapel-glass-edge);");
    expect(panel).toContain("border-radius: var(--stapel-radius-tile);");
    expect(panel).toContain("--tw-shadow: var(--stapel-elevation-raised);");
    expect(panel).toContain("backdrop-filter: blur(var(--stapel-blur-frost));");
    expect(panel).toMatch(/@supports not \(\(backdrop-filter: blur\(1px\)\)[^{]*\{\s*background-color: var\(--stapel-surface-panel-fallback\)/);
    expect(css).toMatch(/\.shadow-raised \{\s*--tw-shadow: var\(--stapel-elevation-raised\)/);
    expect(css).toMatch(/\.backdrop-blur-frost \{\s*--tw-backdrop-blur: blur\(var\(--blur-frost\)\)/);
    expect(css).toMatch(/\.blur-frost \{\s*--tw-blur: blur\(var\(--blur-frost\)\)/);
    expect(css).toMatch(/\.rounded-pill \{\s*border-radius: var\(--radius-pill\)/);
    expect(css).toMatch(/\.bg-gradient-halo \{\s*background-image: var\(--stapel-gradient-halo\)/);
    expect(css).toMatch(/\.text-ink-faint \{\s*color: var\(--color-ink-faint\)/);
    expect(css).toMatch(/\.text-notice-fg \{/);
    expect(css).toMatch(/\.bg-chrome-bg \{/);
    expect(css).toContain(".outline-\\(length\\:--stapel-dimension-ring-width\\) {");
  });

  it("compiles unknown composites and the stock tracking/leading steps to NOTHING once type roles exist", () => {
    for (const cls of ["type-nope", "surface-nope", "tracking-wide", "leading-tight", "backdrop-blur-2xl"]) {
      expect(css, cls).not.toContain(sel(cls));
    }
  });

  it("switches every per-mode composite in tokens.css (shadow layers, blur, dimensions, gradients, fallback)", () => {
    const tokens = readFileSync(resolve(dir, "out/tokens.css"), "utf8");
    const [light = "", dark = ""] = tokens.split('[data-theme="dark"]');
    expect(light).toContain("--stapel-elevation-raised: 0 2px 12px rgb(21 26 35 / 0.08), inset 0 1px 0 rgb(255 255 255 / 0.8);");
    // a dark layer colour taken from a translucent role, and a negative spread
    expect(dark).toContain("--stapel-elevation-raised: 0 4px 16px -2px rgb(11 14 20 / 0.5), inset 0 1px 0 rgb(255 255 255 / 0.12);");
    expect(light).toContain("--stapel-blur-frost: 8px;");
    expect(dark).toContain("--stapel-blur-frost: 12px;");
    expect(light).toContain("--stapel-dimension-ring-width: 2px;");
    expect(dark).not.toContain("--stapel-dimension-ring-width");
    expect(light).toContain("--stapel-dimension-ring-offset: 2px;");
    expect(dark).toContain("--stapel-dimension-ring-offset: 3px;");
    expect(light).toContain(
      "--stapel-gradient-halo: radial-gradient(circle 20vw at 80% 10%, rgb(255 255 255 / 0.72) 0%, rgb(255 255 255 / 0) 100%);",
    );
    expect(dark).toContain("--stapel-gradient-halo: radial-gradient(circle 20vw at 20% 90%, rgb(21 26 35 / 0.6) 0%, rgb(21 26 35 / 0) 100%);");
    expect(light).toContain("--stapel-surface-panel-fallback: rgb(255 255 255 / 0.82);");
    expect(dark).toContain("--stapel-surface-panel-fallback: rgb(21 26 35 / 0.7);");
    expect(light).toContain("--stapel-type-eyebrow-tracking: 1px;");
    // opaque in light, translucent in dark
    expect(light).toMatch(/--stapel-outline-soft: #[0-9a-f]{6};/);
    expect(dark).toContain("--stapel-outline-soft: rgb(255 255 255 / 0.4);");
  });

  it("lists the composite namespaces, role families and target coverage in the manifest", () => {
    const m = JSON.parse(readFileSync(resolve(dir, "out/tokens.manifest.json"), "utf8"));
    expect(m.namespaces.type).toEqual(["eyebrow", "heading"]);
    expect(m.namespaces.surface).toEqual(["panel"]);
    expect(m.namespaces.dimension).toEqual(["ring-offset", "ring-width"]);
    expect(m.namespaces.radius).toEqual(expect.arrayContaining(["pill", "tile"]));
    expect(m.namespaces.blur).toContain("frost");
    expect(m.namespaces.shadow).toContain("raised");
    expect(m.namespaces.font).toContain("display");
    expect(m.roles.typeBlocks.notice).toEqual(["notice", "notice-bg", "notice-fg", "notice-on"]);
    expect(m.roles.groups).toEqual({ chrome: ["chrome-bg", "chrome-text"], glass: ["glass", "glass-edge"] });
    expect(m.roles.ungrouped).toEqual(["ink-faint", "outline-soft"]);
    expect(m.cssVars).toEqual(expect.arrayContaining(["--stapel-dimension-ring-width", "--stapel-type-heading-size", "--stapel-surface-panel-fallback"]));
    expect(m.coverage["tailwind@3"].skipped).toEqual({
      translucent: ["glass", "glass-edge", "ink-faint", "outline-soft"],
      gradient: ["halo", "sheen"],
      type: ["eyebrow", "heading"],
      surface: ["panel"],
    });
    expect(m.coverage.bridges.skipped.color).toContain("notice-fg");
    expect(m.coverage.bridges.missing).toEqual([]);
    expect(m.coverage.core.partsOnly).toEqual({ type: ["eyebrow", "heading"], surface: ["panel"] });
  });

  it("the bin names what each target skipped (loud, never silent)", () => {
    const run = generate(mkdtempSync(resolve(tmpdir(), "stapel-tw-cov-")), ["--targets", "core,tailwind@4,tailwind@3"]);
    expect(run.status, run.stderr).toBe(0);
    expect(run.stderr).toMatch(/target tailwind@3: skipped 9 token\(s\) it cannot express — translucent: glass, glass-edge, ink-faint, outline-soft; gradient: halo, sheen; type: eyebrow, heading; surface: panel/);
    expect(run.stderr).toMatch(/target bridges: skipped/);
    expect(run.stderr).toMatch(/2 colour role\(s\) outside the dictionary and claimed by no roleGroups entry/);
  });

  it("writes the token manifest next to the CSS", () => {
    const manifest = JSON.parse(readFileSync(resolve(dir, "out/tokens.manifest.json"), "utf8"));
    expect(manifest.namespaces.color).toContain("glass");
    expect(manifest.namespaces.color).toContain("brand");
    expect(manifest.namespaces.gradient).toEqual(["halo", "sheen"]);
    expect(manifest.namespaces.breakpoint).toEqual(["desktop", "tablet"]);
    expect(manifest.colorKeywords).toEqual(["current", "inherit", "transparent"]);
    expect(manifest.cssVars).toContain("--stapel-brand");
    expect(manifest.cssVars).toContain("--color-brand");
    expect(manifest.cssVars).toContain("--stapel-gradient-sheen");
    expect(manifest.attributes).toEqual({ theme: "data-theme", themeDark: "dark", brand: "data-brand" });
    expect(manifest.stockDivergence.radius.md).toEqual({ stock: 6, theme: 8 });
    expect(manifest.contrast.unmeasured).toEqual([
      { token: "glass-edge", kind: "translucent", reason: "a hairline highlight over whatever is behind the sheet" },
      { token: "gradient-halo", kind: "gradient", reason: "a decorative halo behind the page; its colour is measured through the stage backdrop" },
    ]);
  });

  it("--check covers the manifest and the tailwind file", () => {
    expect(generate(dir, ["--check"]).status).toBe(0);
    const path = resolve(dir, "out/tokens.manifest.json");
    writeFileSync(path, readFileSync(path, "utf8").replace('"glass"', '"glasz"'));
    const drift = generate(dir, ["--check"]);
    expect(drift.status).toBe(1);
    expect(drift.stderr).toContain("tokens.manifest.json");
  });
}, 60_000);

describe("tailwind@4 adapter shape (engine)", () => {
  const RAMPS = lib.mergeRamps(
    JSON.parse(readFileSync(resolve(pkgRoot, "ramps.standard.json"), "utf8")),
    {},
  );
  const base = () => JSON.parse(readFileSync(resolve(pkgRoot, "theme.default.json"), "utf8"));

  it("a --scope overlay is additive: no resets, no dark variant, a brand variant", () => {
    const tw = lib.renderTailwind4(lib.resolveTheme(base(), RAMPS), { scope: "north" });
    expect(tw).not.toContain(": initial;");
    expect(tw).not.toContain("@custom-variant dark");
    expect(tw).toContain('@custom-variant brand-north (&:where([data-brand="north"], [data-brand="north"] *));');
    expect(tw).toContain("--color-brand: var(--stapel-brand);");
  });

  it("the unscoped adapter resets every namespace it owns before defining it", () => {
    const tw: string = lib.renderTailwind4(lib.resolveTheme(base(), RAMPS));
    for (const ns of ["color", "radius", "font", "font-weight", "text", "shadow", "inset-shadow", "drop-shadow", "text-shadow", "blur", "breakpoint"]) {
      expect(tw).toContain(`--${ns}-*: initial;`);
    }
    expect(tw).not.toContain("--spacing");
    expect(tw.indexOf("--color-*: initial;")).toBeLessThan(tw.indexOf("--color-brand:"));
  });

  it("the generated stylesheets carry the generated-file marker in their first comment", () => {
    const resolved = lib.resolveTheme(base(), RAMPS);
    for (const css of [lib.renderCss(resolved), lib.renderTailwind4(resolved), lib.renderTailwind3Css(resolved)]) {
      expect(css.startsWith(`/* ${lib.GENERATED_MARKER}`)).toBe(true);
    }
  });
});

describe("composite surfaces — validation and honest contrast", () => {
  const RAMPS = lib.mergeRamps(
    JSON.parse(readFileSync(resolve(pkgRoot, "ramps.standard.json"), "utf8")),
    JSON.parse(readFileSync(resolve(pkgRoot, "theme.default.json"), "utf8")).ramps,
  );
  const withSurfaces = (surfaces: object) => {
    const theme = JSON.parse(readFileSync(resolve(pkgRoot, "theme.default.json"), "utf8"));
    return { ...theme, ...surfaces };
  };

  it("a translucent role with neither `over` nor `unmeasured` is a build error", () => {
    const { errors } = lib.validateTheme(
      withSurfaces({ translucent: { glass: { light: { ref: "gray.25", alpha: 0.5 }, dark: { ref: "gray.900", alpha: 0.5 } } } }),
      RAMPS,
    );
    expect(errors.join("\n")).toMatch(/translucent "glass" — a translucent value has no contrast of its own/);
  });

  it("`unmeasured` passes but is reported loudly as NOT MEASURED", () => {
    const { errors, warnings } = lib.validateTheme(
      withSurfaces({ translucent: { glass: { light: { ref: "gray.25", alpha: 0.5 }, dark: { ref: "gray.900", alpha: 0.5 }, unmeasured: "sits over arbitrary photographs" } } }),
      RAMPS,
    );
    expect(errors).toEqual([]);
    expect(warnings.join("\n")).toMatch(/NOT MEASURED — translucent "glass"/);
  });

  it("composites over the declared backdrop and fails illegible text", () => {
    // A near-opaque dark glass over a light surface: light-mode body text
    // (dark) on the composite (dark) is illegible.
    const { errors } = lib.validateTheme(
      withSurfaces({ translucent: { smoke: { light: { ref: "gray.900", alpha: 0.9 }, dark: { ref: "gray.900", alpha: 0.6 }, over: "surface" } } }),
      RAMPS,
    );
    expect(errors.join("\n")).toMatch(/contrast: text on smoke \(light, composited\)/);
  });

  it("a documented contrastExceptions entry covers a composite failure like any other", () => {
    const theme = withSurfaces({
      translucent: { smoke: { light: { ref: "gray.900", alpha: 0.9 }, dark: { ref: "gray.900", alpha: 0.6 }, over: "surface", fg: ["text"] } },
    }) as { contrastExceptions: object[] };
    theme.contrastExceptions = [
      ...theme.contrastExceptions,
      { fg: "text", bg: "smoke", mode: "light", reason: "only ever carries text-on-accent labels in light mode" },
    ];
    const { errors } = lib.validateTheme(theme, RAMPS);
    expect(errors).toEqual([]);
  });

  it("measures every stop of an opaque gradient (worst stop wins)", () => {
    const { errors } = lib.validateTheme(
      withSurfaces({
        gradients: {
          dusk: { light: [{ ref: "gray.25", at: 0 }, { ref: "gray.950", at: 100 }], dark: [{ ref: "gray.950" }, { ref: "gray.900" }] },
        },
      }),
      RAMPS,
    );
    expect(errors.join("\n")).toMatch(/contrast: text on dusk \(light, composited\)/);
  });

  it("rejects raw colours and dangling refs in gradient stops", () => {
    const { errors } = lib.validateTheme(
      withSurfaces({
        gradients: {
          raw: { light: [{ ref: "#ffffff" }, { ref: "gray.25" }], dark: [{ ref: "gray.25" }, { ref: "gray.nope" }] },
        },
      }),
      RAMPS,
    );
    const all = errors.join("\n");
    expect(all).toMatch(/gradient "raw"\.light\[0\]\.ref → "#ffffff"/);
    expect(all).toMatch(/gradient "raw"\.dark\[1\]\.ref → "gray.nope" — no such ramp step/);
  });

  it("a translucent role must not shadow a core role", () => {
    const { errors } = lib.validateTheme(
      withSurfaces({ translucent: { brand: { light: { ref: "gray.25" }, dark: { ref: "gray.25" } } } }),
      RAMPS,
    );
    expect(errors.join("\n")).toMatch(/collides with the core role/);
  });
});
