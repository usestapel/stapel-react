/** An entry with no `icon`, in every chrome: a letter where a glyph is the
 * whole control, nothing beside a label. */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ReactElement } from "react";
import { I18nProvider, actionAvailable, actionBlocked, createI18n } from "@stapel/core";
import { NavDock } from "../src/default/NavDock.js";
import { NavMenu } from "../src/default/navMenu.js";
import { SectionNav } from "../src/default/SectionNav.js";
import { LetterGlyph, resolveNavIcon } from "../src/headless/icons.js";
import { buildNavModel } from "../src/headless/navModel.js";
import { child, entry, plain, tree } from "./navFixtures.js";

afterEach(() => cleanup());

const NAV = tree([
  plain("orders", "/orders", 1),
  entry("Search", "/s", 2),
  plain("Settings", "/settings", 3),
  child("Security", "Settings", "/settings/security", 1),
]);

function show(ui: ReactElement): void {
  render(
    <I18nProvider i18n={createI18n({ locale: "en" })}>
      <MemoryRouter initialEntries={["/orders"]}>{ui}</MemoryRouter>
    </I18nProvider>
  );
}
const letters = (): readonly (string | null)[] =>
  [...document.querySelectorAll("svg text")].map((el) => el.textContent);
const row = (name: string): Element | null =>
  screen.getByRole("menuitem", { name }).closest("li");

describe("the headless half", () => {
  it("carries the absence through to the model", () => {
    expect(NAV[0]).not.toHaveProperty("icon");
    const [orders, search] = buildNavModel(NAV, "/orders").items;
    expect(orders).not.toHaveProperty("icon");
    expect(search?.icon).toBe("UserOutlined");
  });

  it("resolves no name to nothing, and an unknown name to the generic square", () => {
    expect(resolveNavIcon(undefined)).toBeNull();
    expect(resolveNavIcon("NoSuchIconOutlined")).not.toBeNull();
  });

  it.each([
    ["orders", "O"],
    // A non-Latin label: Greek "orders", whose first letter has a capital.
    ["  \u03c0\u03b1\u03c1\u03b1\u03b3\u03b3\u03b5\u03bb\u03af\u03b5\u03c2", "\u03a0"],
    ["𝒜bc", "𝒜"],
    ["", ""],
  ])("LetterGlyph draws the first letter of %j", (label, letter) => {
    const { container } = render(<LetterGlyph label={label} />);
    expect(container.querySelector("text")?.textContent).toBe(letter);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("the default chrome", () => {
  it("a labelled menu draws no glyph and leaves no gap", () => {
    show(<NavMenu nav={NAV} />);
    expect(letters()).toEqual([]);
    expect(row("orders")?.querySelector("svg, .ant-menu-item-icon")).toBeNull();
    expect(row("Search")?.querySelector("svg")).not.toBeNull();
  });

  it("the top bar draws none either", () => {
    show(<NavMenu nav={NAV} mode="horizontal" />);
    expect(letters()).toEqual([]);
  });

  it("the rail draws the label's first letter, outside the accessible name", () => {
    show(<NavMenu nav={NAV} collapsed />);
    expect(letters()).toEqual(["O", "S"]);
    expect(row("orders")).not.toBeNull();
  });

  it("the rail draws letters for a blocked section's screens, which stay on it", () => {
    const nav = tree([
      plain("Admin", "/admin", 1),
      { ...plain("Queue", "/admin/queue", 1), placement: { level: "submenu", parentId: "Admin" } },
    ]);
    show(<NavMenu nav={nav} collapsed gate={() => actionBlocked("why")} />);
    expect(letters()).toEqual(["A", "Q"]);
    cleanup();
    show(<NavMenu nav={nav} gate={(e) => (e.id === "Admin" ? actionBlocked("why") : actionAvailable())} />);
    expect(letters()).toEqual([]);
  });

  it("the dock draws the letter over the label", () => {
    show(<NavDock nav={NAV} />);
    expect(letters()).toEqual(["O", "S"]);
    expect(screen.getByRole("link", { name: "orders" })).toBeDefined();
  });

  it("the section row has labels only, icon or not", () => {
    const settings = NAV.find((e) => e.id === "Settings");
    if (settings === undefined) throw new Error("no section");
    show(<SectionNav section={settings} activeId="Settings" />);
    expect(document.querySelector("svg")).toBeNull();
  });
});
