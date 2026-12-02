import { describe, it, expect } from "vitest";
import stylelint from "stylelint";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { GENERATED_MARKER } from "../lib/tailwind.js";
import { GENERATED_MARKER as TOKENS_MARKER } from "../../tokens/src/gen/lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const pluginPath = resolve(HERE, "../stylelint/index.js");
// The default theme's generated manifest — the real artifact, not a stub.
const MANIFEST = resolve(HERE, "../../tokens/src/generated/tokens.manifest.json");

async function lint(code, options = { manifest: MANIFEST }) {
  const res = await stylelint.lint({
    code,
    config: {
      plugins: [pluginPath],
      rules: { "stapel/color-tokens-only": [true, options] },
    },
  });
  return res.results[0].warnings;
}
const rules = async (code, options) => (await lint(code, options)).map((w) => w.rule);
const texts = async (code, options) => (await lint(code, options)).map((w) => w.text);

describe("stylelint stapel/color-tokens-only", () => {
  it("accepts token vars the generator declares: --stapel-<role> and Tailwind's --color-<role>", async () => {
    expect(await rules(".a { color: var(--stapel-text); background: var(--color-surface); }")).toEqual([]);
  });

  it("accepts CSS-wide keywords and transparent", async () => {
    expect(await rules(".a { color: inherit; background: transparent; }")).toEqual([]);
  });

  it("accepts a custom property declared in the same file (its own value is graded)", async () => {
    expect(await rules(":root { --card-bg: var(--stapel-surface); } .a { background: var(--card-bg); }")).toEqual([]);
  });

  it("flags a raw hex, rgb() and oklch() value", async () => {
    expect(await rules(".a { color: #4657d9; }")).toContain("stapel/color-tokens-only");
    expect(await rules(".a { background: rgba(0,0,0,0.5); }")).toContain("stapel/color-tokens-only");
    expect(await rules(".a { color: oklch(0.6 0.1 200); }")).toContain("stapel/color-tokens-only");
  });

  it("teaches a variable name that exists (--stapel-<role>, not --stapel-color-<name>)", async () => {
    const [msg] = await texts(".a { color: #4657d9; }");
    expect(msg).toContain("var(--stapel-<role>)");
    expect(msg).not.toContain("--stapel-color-");
  });

  it("flags a var the token stylesheets do not declare", async () => {
    expect(await rules(".a { color: var(--other-token); }")).toContain("stapel/color-tokens-only");
    // Tailwind's stock palette var — the reset removed it.
    expect(await rules(".a { color: var(--color-blue-500); }")).toContain("stapel/color-tokens-only");
    expect(await rules(".a { color: var(--stapel-color-text-primary); }")).toContain("stapel/color-tokens-only");
  });

  it("flags a named colour, alone or inside a shorthand", async () => {
    expect(await rules(".a { color: red; }")).toContain("stapel/color-tokens-only");
    expect(await rules(".a { border: 1px solid white; }")).toContain("stapel/color-tokens-only");
    expect(await rules(".a { border: 1px solid var(--stapel-border); }")).toEqual([]);
  });

  it("sees inside @theme, @utility and @layer blocks", async () => {
    expect(await rules("@theme { --color-hero: #ff0000; }")).toContain("stapel/color-tokens-only");
    expect(await rules("@utility glow { box-shadow: 0 0 4px oklch(0.7 0.2 30); }")).toContain("stapel/color-tokens-only");
    expect(await rules("@layer components { .b { background: #fff; } }")).toContain("stapel/color-tokens-only");
  });

  it("grades @apply class lists with the Tailwind token checker", async () => {
    const bad = await texts(".a { @apply bg-blue-500 hover:text-[#fff] rounded-[10px] p-4; }");
    expect(bad).toHaveLength(3);
    expect(bad.join("\n")).toMatch(/bg-blue-500.*stock Tailwind palette/);
    expect(bad.join("\n")).toMatch(/hover:text-\[#fff\].*arbitrary raw colour/);
    expect(await rules(".a { @apply bg-surface text-text rounded-md p-[13px] dark:bg-surface-raised; }")).toEqual([]);
  });

  it("exempts a generated token file by its first-comment marker — not by path", async () => {
    expect(await rules(`/* ${GENERATED_MARKER} — x */\n:root { --stapel-brand: #4657d9; }`)).toEqual([]);
    // the same content without the marker is graded
    expect(await rules(`/* hand-written */\n:root { --stapel-brand: #4657d9; }`)).toContain("stapel/color-tokens-only");
    // a marker that is not the FIRST node does not exempt
    expect(await rules(`.x { color: #fff; }\n/* ${GENERATED_MARKER} */`)).toContain("stapel/color-tokens-only");
  });

  it("the marker is the one the token generator writes", () => {
    expect(GENERATED_MARKER).toBe(TOKENS_MARKER);
  });

  it("an unusable manifest is an error on the file, never a silent pass", async () => {
    const missing = await texts(".a { color: var(--stapel-text); }", { manifest: "/nope/tokens.manifest.json" });
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatch(/checked against 0 tokens/);
  });
});
