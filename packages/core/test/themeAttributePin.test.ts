// @vitest-environment jsdom
/**
 * The theme and brand attributes are named twice: `@stapel/tokens` keys every
 * emitted stylesheet (and Tailwind's `dark:` variant) on them, and
 * `@stapel/core/dom` reads and follows them on `<html>`. Two packages, two
 * constants — this pins them to each other through the artifacts a host
 * actually installs, so a rename on one side fails here instead of shipping a
 * dark mode that the runtime and the stylesheet see differently.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import { BRAND_ATTRIBUTE, THEME_ATTRIBUTE, resolveThemeMode } from "../src/dom.js";

const require = createRequire(import.meta.url);

type Manifest = { attributes: { theme: string; themeDark: string; brand: string } };
const manifest = require("@stapel/tokens/tokens.manifest.json") as Manifest;
const tailwindCss = readFileSync(require.resolve("@stapel/tokens/tailwind.css"), "utf8");
const tokensCss = readFileSync(require.resolve("@stapel/tokens/tokens.css"), "utf8");

afterEach(() => {
  document.documentElement.removeAttribute(THEME_ATTRIBUTE);
});

describe("@stapel/core/dom ↔ @stapel/tokens attribute pin", () => {
  it("names the same theme and brand attributes as the token manifest", () => {
    expect(THEME_ATTRIBUTE).toBe(manifest.attributes.theme);
    expect(BRAND_ATTRIBUTE).toBe(manifest.attributes.brand);
  });

  it("the Tailwind dark: variant keys on the attribute the runtime reads", () => {
    const variant = tailwindCss.match(/@custom-variant dark \((.*)\);/);
    expect(variant?.[1]).toBe(
      `&:where([${THEME_ATTRIBUTE}="${manifest.attributes.themeDark}"], [${THEME_ATTRIBUTE}="${manifest.attributes.themeDark}"] *)`,
    );
  });

  it("tokens.css keys its dark block on the same attribute and value", () => {
    expect(tokensCss).toContain(`[${THEME_ATTRIBUTE}="${manifest.attributes.themeDark}"] {`);
  });

  it("the value that turns the stylesheet dark is the value the runtime reads as dark", () => {
    document.documentElement.setAttribute(manifest.attributes.theme, manifest.attributes.themeDark);
    expect(resolveThemeMode()).toBe("dark");
    document.documentElement.setAttribute(manifest.attributes.theme, "light");
    expect(resolveThemeMode()).toBe("light");
  });
});
