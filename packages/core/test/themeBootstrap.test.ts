// @vitest-environment jsdom
/**
 * The pre-paint bootstrap is a string run before any module. Run it the way
 * a browser would (indirect eval) and read what it stamped.
 */
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { THEME_PREFERENCE_STORAGE_KEY, themeBootstrapScript } from "../src/dom.js";

const root = document.documentElement;

function run(script: string): void {
  (0, eval)(script);
}

function stubSystem(dark: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: dark && query.includes("dark") }));
}

afterEach(() => {
  localStorage.clear();
  root.removeAttribute("data-theme");
  root.removeAttribute("data-brand");
  root.className = "";
  root.style.colorScheme = "";
  vi.unstubAllGlobals();
});

describe("themeBootstrapScript", () => {
  it("applies the stored preference exactly as applyThemePreference writes it", () => {
    localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, JSON.stringify("dark"));
    stubSystem(false);
    run(themeBootstrapScript());
    expect(root.getAttribute("data-theme")).toBe("dark");
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.style.colorScheme).toBe("dark");
  });

  it("resolves system through prefers-color-scheme", () => {
    localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, JSON.stringify("system"));
    stubSystem(true);
    run(themeBootstrapScript());
    expect(root.getAttribute("data-theme")).toBe("dark");
  });

  it("falls back to the default on nothing stored or a corrupt value, and never throws", () => {
    stubSystem(true);
    run(themeBootstrapScript({ defaultPreference: "light" }));
    expect(root.getAttribute("data-theme")).toBe("light");
    localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, "{not json");
    run(themeBootstrapScript({ defaultPreference: "light" }));
    expect(root.getAttribute("data-theme")).toBe("light");
    localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, JSON.stringify("purple"));
    run(themeBootstrapScript());
    expect(root.getAttribute("data-theme")).toBe("dark");
  });

  it("removes stale dark classes for light, honours darkClasses and brand", () => {
    root.classList.add("dark", "theme-dark");
    localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, JSON.stringify("light"));
    run(themeBootstrapScript({ darkClasses: ["theme-dark"], brand: "north" }));
    expect(root.classList.contains("theme-dark")).toBe(false);
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.getAttribute("data-brand")).toBe("north");
  });

  it("cannot be broken out of its script element by an option value", () => {
    const script = themeBootstrapScript({ brand: "</script><script>alert(1)</script>" });
    expect(script).not.toContain("</script>");
    run(script);
    expect(root.getAttribute("data-brand")).toBe("</script><script>alert(1)</script>");
  });

  it("is deterministic, so a CSP hash holds", () => {
    expect(themeBootstrapScript({ brand: "a" })).toBe(themeBootstrapScript({ brand: "a" }));
  });

  it("keeps the output hosts have CSP-hashed", () => {
    const hash = createHash("sha256").update(themeBootstrapScript()).digest("base64");
    expect(hash).toBe("E51ZWujM67uf8k8+TBB9lrMMSD/cNXsLyU4V0BclSUg=");
  });
});
