// @vitest-environment jsdom
/**
 * The pre-paint brand script, run the way a browser runs it (indirect eval),
 * and held to the answer `SiteProvider` gives on its first render: one table,
 * two readers.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { createStapelClient } from "../src/client.js";
import {
  BRAND_META_NAME,
  SITE_MEMORY_STORAGE_KEY,
  brandBootstrapScript,
  themeBootstrapScript,
} from "../src/dom.js";
import { SiteProvider } from "../src/site.js";
import type { Site } from "../src/site.js";

const root = document.documentElement;

function site(key: string, host: string): Site {
  return {
    host,
    matched: true,
    primary: false,
    locale: "en",
    brand: { key, name: key, title: key, logo: `/brand/${key}/logo.svg`, theme: key, legal: {} },
    seo: { index: true, canonical_host: host },
  };
}

const SOUTH = site("south", "south.test");
const NORTH = site("north", "north.test");
const EAST = site("east", `WWW.${window.location.hostname}`);
const NORTH_LOGO = '<link rel="shortcut icon" href="/brand/north/logo.svg">';
const SOUTH_LOGO = '<link rel="icon" href="/brand/south/logo.svg">';
const meta = (brand: string): string => `<meta name="${BRAND_META_NAME}" content="${brand}">`;

function run(script: string): void {
  (0, eval)(script);
}

function reset(): void {
  localStorage.clear();
  document.head.innerHTML = "";
  for (const name of root.getAttributeNames()) root.removeAttribute(name);
}

afterEach(reset);

interface Case {
  readonly name: string;
  readonly head?: string;
  readonly memory?: string;
  readonly attribute?: string;
  readonly fallback?: Site;
  readonly sites?: readonly Site[];
  readonly brand: string | null;
}

const CASES: readonly Case[] = [
  {
    name: "stamp beats the remembered answer",
    memory: JSON.stringify(NORTH),
    head: meta("east"),
    sites: [SOUTH, NORTH, EAST],
    brand: "east",
  },
  {
    name: "icon of another carried brand beats the remembered answer",
    memory: JSON.stringify(EAST),
    head: NORTH_LOGO,
    sites: [SOUTH, NORTH, EAST],
    brand: "north",
  },
  {
    name: "remembered answer beats the hostname",
    memory: JSON.stringify(NORTH),
    sites: [SOUTH, NORTH, EAST],
    brand: "north",
  },
  {
    name: "remembered brand the build does not carry is ignored",
    memory: JSON.stringify(NORTH),
    sites: [SOUTH, EAST],
    brand: "east",
  },
  {
    name: "remembered brand is ignored with no sites to check it against",
    memory: JSON.stringify(NORTH),
    brand: "south",
  },
  {
    name: "corrupt memory falls through",
    memory: "{not json",
    sites: [SOUTH, NORTH, EAST],
    brand: "east",
  },
  {
    name: "remembered answer without a brand falls through",
    memory: JSON.stringify({ ...NORTH, brand: null }),
    sites: [SOUTH, NORTH, EAST],
    brand: "east",
  },
  { name: "stamp beats the hostname", head: meta("north"), sites: [EAST, NORTH], brand: "north" },
  { name: "stamp of a brand the build does not carry", head: meta("west"), brand: "west" },
  { name: "stamp beats data-brand", head: meta("north"), attribute: "east", brand: "north" },
  { name: "data-brand written by the server", attribute: "north", brand: "north" },
  { name: "empty stamp is no stamp", head: meta(" "), sites: [EAST], brand: "east" },
  {
    name: "icon of another carried brand",
    head: NORTH_LOGO,
    sites: [SOUTH, EAST, NORTH],
    brand: "north",
  },
  { name: "icon of a brand not carried", head: NORTH_LOGO, sites: [SOUTH], brand: "south" },
  {
    name: "icon of the fallback is not a stamp",
    head: SOUTH_LOGO,
    sites: [SOUTH, EAST],
    brand: "east",
  },
  { name: "hostname, www. and case aside", sites: [SOUTH, NORTH, EAST], brand: "east" },
  { name: "nothing known: the fallback", brand: "south" },
  { name: "no brand anywhere", fallback: { ...SOUTH, brand: null }, brand: null },
];

function arrange(c: Case): void {
  reset();
  document.head.innerHTML = c.head ?? "";
  if (c.memory !== undefined) localStorage.setItem(SITE_MEMORY_STORAGE_KEY, c.memory);
  if (c.attribute !== undefined) root.setAttribute("data-brand", c.attribute);
}

describe("brandBootstrapScript and SiteProvider's first render agree", () => {
  it.each(CASES)("$name", (c) => {
    const fallback = c.fallback ?? SOUTH;
    const sites = c.sites ?? [];

    arrange(c);
    run(brandBootstrapScript({ fallback, sites }));
    expect(root.getAttribute("data-brand")).toBe(c.brand);

    arrange(c);
    const client = createStapelClient({
      baseUrl: "https://api.test/",
      fetch: (() => new Promise(() => undefined)) as unknown as typeof globalThis.fetch,
    });
    render(<SiteProvider client={client} fallback={fallback} sites={sites}>{null}</SiteProvider>);
    expect(root.getAttribute("data-brand")).toBe(c.brand);
    cleanup();
  });
});

describe("brandBootstrapScript", () => {
  it("reads the stamp with no options, and touches nothing without one", () => {
    localStorage.setItem(SITE_MEMORY_STORAGE_KEY, JSON.stringify(NORTH));
    run(brandBootstrapScript());
    expect(root.getAttributeNames()).toEqual([]);
    document.head.innerHTML = meta("north");
    run(brandBootstrapScript());
    expect(root.getAttribute("data-brand")).toBe("north");
  });

  it("runs in one script element with the theme bootstrap", () => {
    document.head.innerHTML = meta("north");
    run(themeBootstrapScript({ defaultPreference: "dark" }) + brandBootstrapScript());
    expect(root.getAttribute("data-theme")).toBe("dark");
    expect(root.getAttribute("data-brand")).toBe("north");
  });

  it("survives storage whose getter throws", () => {
    const blocked = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    try {
      run(brandBootstrapScript({ fallback: SOUTH, sites: [SOUTH, EAST] }));
      expect(blocked).toHaveBeenCalled();
      expect(root.getAttribute("data-brand")).toBe("east");
    } finally {
      blocked.mockRestore();
    }
  });

  it.each([
    "</script><script>alert(1)</script>",
    "<!--<script>",
    "]]>",
    '"],"");alert(1);//',
    "\\\"'`${1}",
    "\u2028\u2029",
  ])("stays one script element and one value for %j in any field", (hostile) => {
    const evil: Site = {
      ...site(hostile, EAST.host),
      brand: { key: "x", name: "x", title: "x", logo: hostile, theme: hostile, legal: {} },
    };
    const elsewhere: Site = { ...evil, host: hostile };
    for (const options of [
      { fallback: evil },
      { fallback: SOUTH, sites: [elsewhere, evil] },
    ]) {
      const script = brandBootstrapScript(options);
      const parsed = new DOMParser().parseFromString(`<script>${script}</script>`, "text/html");
      expect(parsed.scripts).toHaveLength(1);
      expect(parsed.scripts[0]?.textContent).toBe(script);
      expect(parsed.body.childNodes).toHaveLength(0);
      root.removeAttribute("data-brand");
      run(script);
      expect(root.getAttribute("data-brand")).toBe(hostile);
    }
  });

  it("is deterministic, so a CSP hash holds", () => {
    const options = { fallback: SOUTH, sites: [SOUTH, NORTH] };
    expect(brandBootstrapScript(options)).toBe(brandBootstrapScript(structuredClone(options)));
  });
});
