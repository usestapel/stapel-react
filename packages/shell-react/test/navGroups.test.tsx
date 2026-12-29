/** Titled groups: where an entry says it belongs, and what each chrome draws. */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { I18nProvider, createI18n } from "@stapel/core";
import type { NavEntry } from "@stapel/core";
import { NavDock } from "../src/default/NavDock.js";
import { NavMenu } from "../src/default/navMenu.js";
import type { NavMenuProps } from "../src/default/navMenu.js";
import { buildNavModel } from "../src/headless/navModel.js";
import type { ResolvedNavEntry } from "../src/headless/resolveNav.js";
import { child, entry, tree } from "./navFixtures.js";

afterEach(() => cleanup());

const grouped = (id: string, order: number, groupKey: string): NavEntry =>
  entry(id, `/${id.toLowerCase()}`, order, { placement: { level: "top", groupKey } });

const HOME = entry("Home", "/", 1);
const HELP = entry("Help", "/help", 40);
const ENTRIES = [
  HOME,
  grouped("Orders", 10, "group.sales"),
  grouped("Stock", 20, "group.goods"),
  grouped("Clients", 30, "group.sales"),
  HELP,
];
const NAV = tree(ENTRIES);

const shape = (nav: readonly ResolvedNavEntry[]) =>
  (buildNavModel(nav, "/").groups ?? []).map((g) => [g.titleKey, g.items.map((i) => i.id)]);

describe("the model's groups", () => {
  it("gathers a group where its first entry stands, and covers every item once", () => {
    expect(shape(NAV)).toEqual([
      [undefined, ["Home"]],
      ["group.sales", ["Orders", "Clients"]],
      ["group.goods", ["Stock"]],
      [undefined, ["Help"]],
    ]);
  });

  it("leaves `items` in nav order", () => {
    expect(buildNavModel(NAV, "/").items.map((i) => i.id)).toEqual([
      "Home",
      "Orders",
      "Stock",
      "Clients",
      "Help",
    ]);
  });

  it("is one untitled group without any, and none for an empty nav", () => {
    expect(shape(tree([HOME, HELP]))).toEqual([[undefined, ["Home", "Help"]]]);
    expect(shape([])).toEqual([]);
  });

  it("is set, changed and cleared by the project's override file", () => {
    expect(
      shape(
        tree(ENTRIES, {
          Home: { groupKey: "group.goods" },
          Orders: { groupKey: null },
          Clients: { groupKey: "group.people" },
        })
      )
    ).toEqual([
      ["group.goods", ["Home", "Stock"]],
      [undefined, ["Orders"]],
      ["group.people", ["Clients"]],
      [undefined, ["Help"]],
    ]);
  });

  it("is moved by `order`, like everything else", () => {
    expect(shape(tree(ENTRIES, { Stock: { order: 5 } })).map(([title]) => title)).toEqual([
      undefined,
      "group.goods",
      "group.sales",
      undefined,
    ]);
  });

  it("ignores a group named by a submenu entry", () => {
    const [settings] = tree([
      entry("Settings", "/settings", 1),
      child("Security", "Settings", "security", 1, {
        placement: { level: "submenu", parentId: "Settings", groupKey: "group.sales" },
      }),
    ]);
    expect(settings?.children?.[0]).not.toHaveProperty("groupKey");
  });
});

function show(nav: readonly ResolvedNavEntry[], props: Partial<NavMenuProps> = {}): void {
  const i18n = createI18n({ locale: "en" });
  i18n.registerBundle("en", { "group.sales": "Sales", "group.goods": "Goods" });
  render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={["/orders/1"]}>
        <NavMenu nav={nav} {...props} />
      </MemoryRouter>
    </I18nProvider>
  );
}
const titles = (): readonly (string | null)[] =>
  [...document.querySelectorAll(".ant-menu-item-group-title")].map((el) => el.textContent);
const rows = (): readonly (string | null)[] =>
  [...document.querySelectorAll(".ant-menu-item")].map((el) => el.textContent);

describe("the default menus", () => {
  it("a labelled menu titles its groups, and sets off what follows them", () => {
    show(NAV);
    expect(titles()).toEqual(["Sales", "Goods"]);
    expect(rows()).toEqual(["Home", "Orders", "Clients", "Stock", "Help"]);
    expect(document.querySelectorAll(".ant-menu-item-divider").length).toBe(1);
  });

  it("a title is neither a link nor a control, and carries no hover hint", () => {
    show(NAV);
    for (const title of document.querySelectorAll(".ant-menu-item-group-title")) {
      expect(title.querySelector("a, button, [tabindex]")).toBeNull();
      expect(title.closest("a, button, [role=menuitem]")).toBeNull();
      expect(title.hasAttribute("title")).toBe(false);
    }
  });

  it("a group is announced by its title", () => {
    show(NAV);
    const sales = screen.getByRole("group", { name: "Sales" });
    expect(within(sales).getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "Orders",
      "Clients",
    ]);
  });

  it("the rail keeps the blocks and draws a rule between them instead of a title", () => {
    show(NAV, { collapsed: true });
    expect(titles()).toEqual([]);
    expect(rows()).toEqual(["Home", "Orders", "Clients", "Stock", "Help"]);
    expect(document.querySelectorAll(".ant-menu-item-divider").length).toBe(3);
  });

  it("the top bar is one row in nav order, groups or not", () => {
    const plain = tree(ENTRIES.map((e) => ({ ...e, placement: { level: "top" as const } })));
    const markup = (nav: readonly ResolvedNavEntry[]): string => {
      show(nav, { mode: "horizontal" });
      const html = document.body.innerHTML.replace(/rc-menu-uuid[^"\s]*|_r_\w+_|«\w+»/g, "id");
      cleanup();
      return html;
    };
    expect(markup(NAV)).toBe(markup(plain));
  });

  it("the dock takes the first five in nav order, groups or not", () => {
    render(
      <I18nProvider i18n={createI18n({ locale: "en" })}>
        <MemoryRouter>
          <NavDock nav={NAV} />
        </MemoryRouter>
      </I18nProvider>
    );
    expect(
      [...document.querySelectorAll("[data-testid^=nav-dock-item-]")].map((el) => el.textContent)
    ).toEqual(["Home", "Orders", "Stock", "Clients", "Help"]);
  });
});

describe("with no groups declared", () => {
  const FLAT = tree([HOME, HELP]);

  it("a resolved entry and a model item carry no new field", () => {
    expect(Object.keys(FLAT[0] ?? {}).sort()).toEqual([
      "component",
      "icon",
      "id",
      "index",
      "labelKey",
      "linkPath",
      "menuVisible",
      "order",
      "requiresAuth",
      "route",
      "surface",
    ]);
  });

  it.each([{}, { collapsed: true }, { mode: "horizontal" as const }])(
    "the menu draws no title and no rule (%o)",
    (props) => {
      show(FLAT, props);
      expect(document.querySelector(".ant-menu-item-group, .ant-menu-item-divider")).toBeNull();
    }
  );
});
