/**
 * Which entry is current: the one whose address is the longest prefix of the
 * page's, by whole segments; and what each chrome does with the answer on a
 * page beneath an entry's own.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { AppShell } from "../src/default/AppShell.js";
import { NavDock } from "../src/default/NavDock.js";
import { PublicShell } from "../src/default/PublicShell.js";
import { activeSection, buildNavModel, findActive, matchesLocation, sectionPages } from "../src/headless/navModel.js";
import { useShellNav } from "../src/headless/useShellNav.js";
import { registerShellI18n } from "../src/i18n/keys.js";
import { child, entry, tree } from "./navFixtures.js";

afterEach(() => cleanup());

const HOME = entry("Home", "/", 1);
const ORDERS = entry("Orders", "/orders", 2);
const ARCHIVE = entry("Archive", "/orders-archive", 3);
const RETURNS = entry("Returns", "/orders/returns", 4);
const SETTINGS = entry("Settings", "/settings", 5);
const SECURITY = child("Security", "Settings", "/settings/security", 1);
const CONTACTS = child("Contacts", "Settings", "/settings/contacts", 2);

const NAV = tree([HOME, ORDERS, ARCHIVE, RETURNS, SETTINGS, SECURITY, CONTACTS]);
const at = (path: string, nav = NAV, mountPath?: string): string | undefined =>
  findActive(nav, path, { mountPath })?.id;

describe("an absolute address", () => {
  it("is current on its own page and on every page beneath it", () => {
    expect(at("/orders")).toBe("Orders");
    expect(at("/orders/123")).toBe("Orders");
    expect(at("/orders/123/edit")).toBe("Orders");
  });

  it("compares whole segments: /orders does not claim /orders-archive", () => {
    const orders = tree([ORDERS]);
    expect(at("/orders-archive", orders)).toBeUndefined();
    expect(at("/orders-archive/7", orders)).toBeUndefined();
    expect(at("/orders-archive/7")).toBe("Archive");
  });

  it("gives '/' its own page only", () => {
    expect(at("/")).toBe("Home");
    expect(at("/nowhere")).toBeUndefined();
    expect(at("/nowhere/deeper")).toBeUndefined();
  });

  it("prefers the longest match, whatever the order of the entries", () => {
    expect(at("/orders/returns")).toBe("Returns");
    expect(at("/orders/returns/9")).toBe("Returns");
    expect(at("/settings/security/devices")).toBe("Security");
    expect(at("/settings/unlisted")).toBe("Settings");
    const reversed = tree([{ ...RETURNS, order: 1 }, ORDERS]);
    expect(at("/orders/returns/9", reversed)).toBe("Returns");
    expect(at("/orders/9", reversed)).toBe("Orders");
  });

  it("keeps a child ahead of its section where the two share an address", () => {
    const nav = tree([SETTINGS, child("Overview", "Settings", "x", 1, { route: { path: "x", index: true } })]);
    expect(at("/settings", nav)).toBe("Overview");
    expect(at("/settings/unlisted", nav)).toBe("Overview");
  });

  it("reads a child spelled with its section's path as that page, `index` or not", () => {
    for (const path of ["/settings", "settings"]) {
      const nav = tree([
        entry("Settings", path, 1),
        child("Overview", "Settings", path, 1),
        child("Security", "Settings", "security", 2),
      ]);
      for (const mount of ["/", undefined]) {
        const active = findActive(nav, "/settings", { mountPath: mount });
        expect(active?.id).toBe("Overview");
        expect(nav[0] && sectionPages(nav[0])).toContain(active);
        expect(at("/settings/security", nav, mount)).toBe("Security");
      }
    }
  });

  it("reads trailing slashes as the same page, on either side", () => {
    expect(at("/orders/")).toBe("Orders");
    expect(at("/orders", tree([entry("Orders", "/orders/", 1)]))).toBe("Orders");
    const model = buildNavModel(NAV, "/orders/");
    expect(model.items.find((i) => i.id === "Orders")?.ariaCurrent).toBe("page");
  });

  it("leaves a page of a hidden entry with the nearest entry the menu lists", () => {
    const nav = tree([ORDERS, { ...RETURNS, menuVisibleDefault: false }]);
    expect(at("/orders/returns", nav)).toBe("Orders");
  });
});

describe("exact: the entry is current on its own page only", () => {
  const exactOrders = { ...ORDERS, exact: true };

  it("declared in the manifest", () => {
    const nav = tree([exactOrders]);
    expect(at("/orders", nav)).toBe("Orders");
    expect(at("/orders/123", nav)).toBeUndefined();
  });

  it("set and lifted by the project's override file", () => {
    expect(at("/orders/123", tree([ORDERS], { Orders: { exact: true } }))).toBeUndefined();
    expect(at("/orders/123", tree([exactOrders], { Orders: { exact: false } }))).toBe("Orders");
  });

  it("hands the nested page to a shallower entry that takes it", () => {
    expect(at("/orders/returns/9", tree([ORDERS, { ...RETURNS, exact: true }]))).toBe("Orders");
  });
});

describe("a relative address", () => {
  const REL = tree([
    entry("Orders", "orders", 1),
    entry("Notifications", "notifications", 2),
    entry("Settings", "settings", 3),
    child("Mail", "Settings", "notifications", 1),
    child("Security", "Settings", "security", 2),
  ]);

  it("is read from the mount path, by the same rule, when that is known", () => {
    expect(at("/app/orders", REL, "/app")).toBe("Orders");
    expect(at("/app/orders/123", REL, "/app")).toBe("Orders");
    expect(at("/app/orders/123", REL, "/app/")).toBe("Orders");
    expect(at("/app/settings/unlisted", REL, "/app")).toBe("Settings");
    expect(at("/orders/123", REL, "/")).toBe("Orders");
  });

  it("claims no page that merely ends in, or contains, its segments", () => {
    expect(at("/app/customers/5/orders", REL, "/app")).toBeUndefined();
    expect(at("/app/customers/orders/5", REL, "/app")).toBeUndefined();
    expect(at("/other/orders", REL, "/app")).toBeUndefined();
    expect(at("/app/orders/42/settings", REL, "/app")).toBe("Orders");
  });

  it("reads a child beneath its section, then where its link leads", () => {
    expect(at("/app/settings/security", REL, "/app")).toBe("Security");
    expect(at("/app/settings/security/devices", REL, "/app")).toBe("Security");
    expect(at("/app/security", REL, "/app")).toBe("Security");
  });

  it("tells a child from a top-level entry of the same last segment", () => {
    for (const mount of ["/app", undefined]) {
      expect(at("/app/settings/notifications", REL, mount)).toBe("Mail");
      expect(at("/app/notifications", REL, mount)).toBe("Notifications");
    }
  });

  it("with an unknown mount, is current on its own page only", () => {
    expect(at("/any/mount/orders", REL)).toBe("Orders");
    expect(at("/any/mount/orders/123", REL)).toBeUndefined();
    expect(at("/orders/123", REL)).toBeUndefined();
  });

  it("with an unknown mount, still claims pages beneath an absolute section", () => {
    const nav = tree([SETTINGS, child("Security", "Settings", "security", 1)]);
    expect(at("/settings/security/devices", nav)).toBe("Security");
  });

  it("takes the longer of two trailing matches", () => {
    const nav = tree([entry("Settings", "settings", 1), entry("Space", "workspaces/settings", 2)]);
    expect(at("/app/workspaces/settings", nav)).toBe("Space");
  });
});

describe("matchesLocation answers for the entry's own page", () => {
  it("and not for the pages beneath it", () => {
    const orders = NAV.find((e) => e.id === "Orders");
    expect(orders && matchesLocation(orders, "/orders/")).toBe(true);
    expect(orders && matchesLocation(orders, "/orders/123")).toBe(false);
  });
});

describe("the model", () => {
  it("opens the section a nested page is in", () => {
    expect(activeSection(NAV, "/settings/unlisted")?.id).toBe("Settings");
    const model = buildNavModel(NAV, "/settings/security/devices");
    expect(model.activeId).toBe("Security");
    expect(model.openIds).toEqual(["Settings"]);
  });

  it("says `page` on the entry's own page, `true` beneath it, and nothing elsewhere", () => {
    const orders = (path: string) =>
      buildNavModel(NAV, path).items.find((i) => i.id === "Orders");
    expect(orders("/orders")?.ariaCurrent).toBe("page");
    expect(orders("/orders/123")?.ariaCurrent).toBe("true");
    expect(orders("/orders/123")?.active).toBe(true);
    expect(orders("/settings")).not.toHaveProperty("ariaCurrent");
  });
});

/** An absolute entry whose address begins the pages of the relative ones. */
const MIXED = tree([
  entry("AppHome", "/app", 1),
  entry("Settings", "settings", 2),
  child("Security", "Settings", "security", 1),
  child("Mail", "Settings", "notifications", 2),
  entry("Drive", "/drive", 3),
]);

describe("useShellNav reads the mount path off the router", () => {
  const REL = tree([entry("Orders", "orders", 1), entry("Settings", "settings", 2)]);

  function activeIn(
    route: string | undefined,
    page: string,
    options = {},
    nav = REL
  ): string | undefined {
    const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
      <MemoryRouter initialEntries={[page]}>
        {route === undefined ? (
          children
        ) : (
          <Routes>
            <Route {...(route === "" ? {} : { path: route })} element={children}>
              <Route path="*" element={null} />
            </Route>
          </Routes>
        )}
      </MemoryRouter>
    );
    return renderHook(() => useShellNav(nav, options), { wrapper }).result.current.activeId;
  }

  it("for a chrome mounted under a path, params included", () => {
    expect(activeIn("/app", "/app/orders/123")).toBe("Orders");
    expect(activeIn("/t/:tenant", "/t/acme/orders/123")).toBe("Orders");
    expect(activeIn("/app", "/app/customers/5/orders")).toBeUndefined();
  });

  it("for a chrome mounted at the root", () => {
    expect(activeIn("", "/orders/123")).toBe("Orders");
    expect(activeIn("", "/orders/unlisted")).toBe("Orders");
  });

  // "/" is also the router's answer for a chrome that does not sit where its
  // relative entries are mounted.
  it.each([
    ["outside any route", undefined],
    ["in a pathless root layout", ""],
  ])("%s, an entry's own page beats an absolute prefix", (_name, route) => {
    expect(activeIn(route, "/app/settings", {}, MIXED)).toBe("Settings");
    expect(activeIn(route, "/app/settings/", {}, MIXED)).toBe("Settings");
    expect(activeIn(route, "/app/settings/security", {}, MIXED)).toBe("Security");
    expect(activeIn(route, "/app/settings/notifications", {}, MIXED)).toBe("Mail");
    expect(activeIn(route, "/app/x/settings", {}, MIXED)).toBe("Settings");
    expect(activeIn(route, "/drive/5/settings", {}, MIXED)).toBe("Settings");
    // The prefix keeps what no entry's own path ends.
    expect(activeIn(route, "/app/unlisted", {}, MIXED)).toBe("AppHome");
    expect(activeIn(route, "/drive/5", {}, MIXED)).toBe("Drive");
  });

  it("an exact match from the root beats a path the location ends with", () => {
    const nav = tree([entry("Rel", "settings", 1), entry("Abs", "/app/settings", 2)]);
    expect(activeIn("", "/app/settings", {}, nav)).toBe("Abs");
    expect(activeIn("", "/settings", {}, nav)).toBe("Rel");
  });

  it("the host's mountPath settles it the other way", () => {
    expect(activeIn("", "/drive/5/settings", { mountPath: "/" }, MIXED)).toBe("Drive");
    expect(activeIn("", "/drive/5/settings", { mountPath: "/app" }, MIXED)).toBe("Drive");
    expect(activeIn("", "/app/settings/unlisted", { mountPath: "/app" }, MIXED)).toBe("Settings");
  });

  it("falls back to the entry's own page where the router cannot tell", () => {
    expect(activeIn(undefined, "/app/orders")).toBe("Orders");
    expect(activeIn(undefined, "/app/orders/123")).toBeUndefined();
  });

  it("and takes the host's word over it", () => {
    expect(activeIn(undefined, "/app/orders/123", { mountPath: "/app" })).toBe("Orders");
    expect(activeIn(undefined, "/x/orders", { mountPath: "/app" })).toBeUndefined();
  });
});

describe("the default chrome on a nested page", () => {
  function setViewportWidth(width: number): void {
    Object.defineProperty(window, "innerWidth", { value: width, writable: true });
    window.dispatchEvent(new Event("resize"));
  }
  beforeEach(() => setViewportWidth(1440));

  function show(chrome: ReactElement, page: string, path?: string): void {
    const i18n = createI18n({ locale: "en" });
    registerShellI18n(i18n);
    render(
      <I18nProvider i18n={i18n}>
        <MemoryRouter initialEntries={[page]}>
          <Routes>
            <Route {...(path === undefined ? {} : { path })} element={chrome}>
              <Route path="*" element={null} />
            </Route>
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    );
  }
  const selected = (): readonly (string | null)[] =>
    [...document.querySelectorAll(".ant-menu-item-selected")].map((el) => el.textContent);

  it("AppShell selects the entry, and unfolds the section holding it", () => {
    show(<AppShell nav={NAV} />, "/orders/123");
    expect(selected()).toEqual(["Orders"]);
    cleanup();
    show(<AppShell nav={NAV} />, "/settings/security/devices");
    expect(selected()).toEqual(["Security"]);
  });

  it("AppShell selects a relative entry mounted at the root", () => {
    show(<AppShell nav={tree([entry("Orders", "orders", 1)])} />, "/orders/123");
    expect(selected()).toEqual(["Orders"]);
  });

  it("the dock lights the tab with aria-current `true`, and `page` on its own page", () => {
    setViewportWidth(390);
    const tab = (): string | null | undefined =>
      screen.getByTestId("nav-dock-item-Orders").getAttribute("aria-current");
    show(<NavDock nav={NAV} />, "/orders/123");
    expect(tab()).toBe("true");
    cleanup();
    show(<NavDock nav={NAV} />, "/orders");
    expect(tab()).toBe("page");
  });

  it("the dock lights nothing for a page a longer entry outside it holds", () => {
    setViewportWidth(390);
    const five = [1, 2, 3, 4].map((n) => entry(`E${String(n)}`, `/e${String(n)}`, n));
    const nav = tree([...five, { ...ORDERS, order: 5 }, { ...RETURNS, order: 6 }]);
    show(<NavDock nav={nav} />, "/orders/returns/9");
    expect(document.querySelector("[aria-current]")).toBeNull();
    expect(buildNavModel(nav, "/orders/returns/9").activeId).toBe("Returns");
  });

  it("the menu, the dock and the section row agree where an absolute prefix meets relative entries", () => {
    show(<AppShell nav={MIXED} />, "/app/settings/security");
    expect(selected()).toEqual(["Security"]);
    cleanup();
    setViewportWidth(390);
    show(<PublicShell nav={MIXED} phoneChrome="dock" />, "/app/settings/security");
    const lit = [...document.querySelectorAll("[aria-current]")];
    expect(lit.map((el) => [el.getAttribute("data-testid"), el.getAttribute("aria-current")])).toEqual([
      ["public-shell-section-nav-item-Security", "page"],
      ["nav-dock-item-Settings", "true"],
    ]);
  });

  it("the dock reads relative entries from the route the chrome sits in", () => {
    setViewportWidth(390);
    const nav = tree([entry("Orders", "orders", 1), entry("Settings", "settings", 2)]);
    show(<NavDock nav={nav} />, "/app/orders/123", "/app");
    expect(screen.getByTestId("nav-dock-item-Orders").getAttribute("aria-current")).toBe("true");
  });

  it("the menu selects the row of a child spelled with its section's path", () => {
    const nav = tree([
      entry("Settings", "settings", 1),
      child("Overview", "Settings", "settings", 1),
      child("Security", "Settings", "security", 2),
    ]);
    show(<AppShell nav={nav} />, "/app/settings", "/app");
    expect(selected()).toEqual(["Overview"]);
  });

  it("PublicShell keeps the section row, and marks the chip without calling it the page", () => {
    setViewportWidth(390);
    show(<PublicShell nav={NAV} phoneChrome="dock" />, "/settings/security/devices");
    const chip = screen.getByTestId("public-shell-section-nav-item-Security");
    expect(chip.getAttribute("aria-current")).toBe("true");
    cleanup();
    show(<PublicShell nav={NAV} phoneChrome="dock" />, "/settings/security");
    expect(
      screen.getByTestId("public-shell-section-nav-item-Security").getAttribute("aria-current")
    ).toBe("page");
  });
});
