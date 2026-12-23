/**
 * Every destination the nav names can be reached with the chrome on screen:
 *
 *  1. a phone in dock chrome whose nav draws no island gets the burger and
 *     the brand instead of nothing;
 *  2. a section's own page is a row of its submenu, opened by click and by
 *     keyboard;
 *  3. in dock chrome the active section lists its pages above the content;
 *  4. the default sign-in door carries the way back;
 *  5. and, over every shape of nav, a walk along the chrome's own links ends
 *     up on every page.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { HashRouter, MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { ReactElement } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import type { NavEntry } from "@stapel/core";
import { PublicShell } from "../src/default/PublicShell.js";
import type { PublicShellProps } from "../src/default/PublicShell.js";
import { AppShell } from "../src/default/AppShell.js";
import { SectionNav } from "../src/default/SectionNav.js";
import { DOCK_CLEARANCE, NavDock } from "../src/default/NavDock.js";
import { ADMIN_ROOT_ID, resolveNav } from "../src/headless/resolveNav.js";
import type { ResolvedNavEntry } from "../src/headless/resolveNav.js";
import { activeSection, buildNavModel, landingEntry, sectionPages } from "../src/headless/navModel.js";
import { registerShellI18n } from "../src/i18n/keys.js";

afterEach(() => cleanup());

const PHONE = 390;
const DESKTOP = 1440;

function setViewportWidth(width: number): void {
  Object.defineProperty(window, "innerWidth", { value: width, writable: true });
  window.dispatchEvent(new Event("resize"));
}

function entry(id: string, path: string, order: number, rest: Partial<NavEntry> = {}): NavEntry {
  return {
    id,
    labelKey: id,
    icon: "UserOutlined",
    route: { path },
    component: { export: "Screen", subpath: "default" },
    placement: { level: "top" },
    menuVisibleDefault: true,
    requiresAuth: false,
    order,
    ...rest,
  };
}

function child(id: string, parentId: string, path: string, order: number): NavEntry {
  return entry(id, path, order, { placement: { level: "submenu", parentId } });
}

function tree(entries: readonly NavEntry[]): readonly ResolvedNavEntry[] {
  return resolveNav([{ package: "@stapel/fixture", version: "1.0.0", entries }]);
}

const SEARCH = entry("Search", "/s", 10);
const SETTINGS = entry("Settings", "/settings", 20);
const SECURITY = child("Security", "Settings", "/settings/security", 1);
const CONTACTS = child("Contacts", "Settings", "/settings/contacts", 2);

const GUEST_NAV = tree([SEARCH]);
const FLAT_NAV = tree([SEARCH, SETTINGS]);
/** The section first: jsdom measures every row as 0px wide, and antd folds
 * all but the first into its overflow menu. */
const TOP_BAR_NAV = tree([{ ...SETTINGS, order: 1 }, SEARCH, SECURITY, CONTACTS]);
const SECTION_NAV = tree([SEARCH, SETTINGS, SECURITY, CONTACTS]);

function Where(): ReactElement {
  const { pathname } = useLocation();
  return <output data-testid="where">{pathname}</output>;
}

function show(shell: ReactElement, at: string, locale = "en"): void {
  const i18n = createI18n({ locale });
  registerShellI18n(i18n);
  render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route element={shell}>
            <Route path="*" element={<Where />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </I18nProvider>
  );
}

function showPublic(
  nav: readonly ResolvedNavEntry[],
  at: string,
  props: Partial<PublicShellProps> = {}
): void {
  show(<PublicShell nav={nav} {...props} />, at);
}

const where = (): string | null => screen.getByTestId("where").textContent;

describe("every page of a nav is reachable on a phone, whatever the nav's shape", () => {
  const PAGELESS = resolveNav(
    [{ package: "p", version: "1.0.0", entries: [SETTINGS, SECURITY, CONTACTS] }],
    { overrides: { Settings: { ownPage: false } } }
  );
  const shapes: readonly (readonly [string, readonly ResolvedNavEntry[]])[] = [
    ["no entries", []],
    ["one page", GUEST_NAV],
    ["one section", tree([SETTINGS, SECURITY, CONTACTS])],
    ["one section with no page of its own", PAGELESS],
    ["two pages", FLAT_NAV],
    ["a page and a section", SECTION_NAV],
  ];
  const shells: readonly (readonly [string, (nav: readonly ResolvedNavEntry[]) => ReactElement])[] = [
    ["PublicShell, dock", (nav) => <PublicShell nav={nav} phoneChrome="dock" />],
    ["PublicShell, drawer", (nav) => <PublicShell nav={nav} />],
    ["AppShell", (nav) => <AppShell nav={nav} />],
  ];
  const gestures: readonly (readonly [string, (el: HTMLElement) => void])[] = [
    ["tap", (el) => fireEvent.click(el)],
    [
      "keyboard",
      (el) => {
        act(() => el.focus());
        expect(document.activeElement).toBe(el);
        fireEvent.keyDown(el, { key: "Enter", keyCode: 13, which: 13 });
        // jsdom does not turn Enter on a native button into its click.
        if (el instanceof HTMLButtonElement) fireEvent.click(el);
      },
    ],
  ];

  /** The nav's own addresses the chrome links to at `at`, its sheet opened. */
  async function links(
    shell: ReactElement,
    at: string,
    press: (el: HTMLElement) => void
  ): Promise<readonly string[]> {
    show(shell, at);
    const trigger = screen.queryByTestId(/-shell-menu-trigger$/);
    if (trigger !== null) {
      press(trigger);
      const menu = await screen.findByTestId(/-shell-menu$/);
      for (const title of menu.querySelectorAll<HTMLElement>('[aria-expanded="false"]')) {
        press(title);
        await waitFor(() => expect(title.getAttribute("aria-expanded")).toBe("true"));
      }
    }
    const found = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href") ?? "");
    cleanup();
    return found;
  }

  describe.each(shells)("%s", (_shell, shell) => {
    describe.each(shapes)("%s", (_shape, nav) => {
      it.each(gestures)("by %s, from any page", async (_gesture, press) => {
        setViewportWidth(PHONE);
        const pages = nav.flatMap((top) => sectionPages(top).map((page) => page.linkPath));
        for (const start of ["/elsewhere", ...pages]) {
          const reached = new Set<string>();
          const queue = [start];
          for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
            for (const href of await links(shell(nav), at, press)) {
              if (!pages.includes(href) || reached.has(href)) continue;
              reached.add(href);
              queue.push(href);
            }
          }
          expect([...reached].sort(), `from ${start}`).toEqual([...pages].sort());
        }
      });
    });
  });
});

describe("dock chrome with no island to draw", () => {
  const dock = { phoneChrome: "dock", brand: <span>Acme</span> } as const;

  it("falls back to the burger and the brand for a one-entry nav", async () => {
    setViewportWidth(PHONE);
    showPublic(GUEST_NAV, "/s", dock);
    expect(screen.queryByTestId("nav-dock")).toBeNull();
    expect(screen.getByTestId("public-shell-brand").textContent).toBe("Acme");
    expect(screen.queryByTestId("public-shell-home")).toBeNull();
    expect(screen.getByTestId("public-shell-header").getAttribute("data-phone-chrome")).toBe("drawer");

    fireEvent.click(screen.getByTestId("public-shell-menu-trigger"));
    await waitFor(() => expect(screen.getByTestId("public-shell-menu")).toBeDefined());
    expect(within(screen.getByTestId("public-shell-menu")).getByText("Search")).toBeDefined();
  });

  it("publishes no fixed header height for the header it falls back to", () => {
    setViewportWidth(PHONE);
    showPublic(GUEST_NAV, "/s", dock);
    // The sheet declares the 56px rung on [data-phone-chrome="dock"] only.
    expect(screen.getByTestId("public-shell").getAttribute("data-phone-chrome")).toBe("drawer");
    expect(screen.getByTestId("public-shell-header").style.height).toBe("auto");
  });

  it("keeps the home mark where the host passes no brand", () => {
    setViewportWidth(PHONE);
    showPublic(GUEST_NAV, "/s", { phoneChrome: "dock" });
    expect(screen.getByTestId("public-shell-home").getAttribute("href")).toBe("/");
    cleanup();
    showPublic(GUEST_NAV, "/s", { phoneChrome: "dock", home: false });
    expect(screen.queryByTestId("public-shell-home")).toBeNull();
  });

  it("keeps the dock header for an empty nav, and the search field through a resolving one", () => {
    setViewportWidth(PHONE);
    const i18n = createI18n({ locale: "en" });
    registerShellI18n(i18n);
    const at = (nav: readonly ResolvedNavEntry[]): ReactElement => (
      <I18nProvider i18n={i18n}>
        <MemoryRouter initialEntries={["/s"]}>
          <Routes>
            <Route element={<PublicShell nav={nav} {...dock} searchSlot={<input aria-label="q" />} />}>
              <Route path="*" element={<Where />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    );
    const header = (): string | null =>
      screen.getByTestId("public-shell-header").getAttribute("data-phone-chrome");
    const { rerender } = render(at([]));
    expect(header()).toBe("dock");
    expect(screen.getByTestId("public-shell").getAttribute("data-phone-chrome")).toBe("dock");
    expect(screen.queryByTestId("public-shell-brand")).toBeNull();

    const input = screen.getByLabelText<HTMLInputElement>("q");
    input.focus();
    fireEvent.change(input, { target: { value: "typed" } });
    // Loading, member, guest and back: the chrome changes, the field does not.
    for (const [nav, chrome] of [
      [SECTION_NAV, "dock"],
      [GUEST_NAV, "drawer"],
      [SECTION_NAV, "dock"],
    ] as const) {
      rerender(at(nav));
      expect(header()).toBe(chrome);
      expect(screen.getByLabelText("q")).toBe(input);
      expect(input.value).toBe("typed");
      expect(document.activeElement).toBe(input);
    }
  });

  it("leaves a dock that renders exactly as it was", () => {
    setViewportWidth(PHONE);
    showPublic(FLAT_NAV, "/s", dock);
    expect(screen.getByTestId("nav-dock")).toBeDefined();
    expect(screen.queryByTestId("public-shell-menu-trigger")).toBeNull();
    expect(screen.queryByTestId("public-shell-brand")).toBeNull();
    expect(screen.getByTestId("public-shell-home")).toBeDefined();
    expect(screen.getByTestId("public-shell").getAttribute("data-phone-chrome")).toBe("dock");
    expect(screen.getByTestId("public-shell").style.paddingBottom).not.toBe("");
    expect(DOCK_CLEARANCE).toContain("safe-area-inset-bottom");
  });

  it("leaves `dock={false}` alone: that host owns its bottom edge", () => {
    setViewportWidth(PHONE);
    showPublic(GUEST_NAV, "/s", { ...dock, dock: false });
    expect(screen.queryByTestId("public-shell-menu-trigger")).toBeNull();
    expect(screen.queryByTestId("public-shell-brand")).toBeNull();
    expect(screen.getByTestId("public-shell").getAttribute("data-phone-chrome")).toBe("dock");
  });
});

/** The rows of the open submenu, in order. */
function popupRows(): readonly (string | null)[] {
  return [...document.querySelectorAll(".ant-menu-submenu-popup .ant-menu-item")].map(
    (row) => row.textContent
  );
}

describe("the horizontal menu: a section opens, and holds its own page", () => {
  const title = (): HTMLElement => screen.getByRole("menuitem", { name: "Settings" });

  const hover = async (): Promise<void> => {
    fireEvent.mouseEnter(title());
    fireEvent.pointerEnter(title());
    await act(() => new Promise((done) => setTimeout(done, 250)));
  };

  it("opens on hover by default, own page first", async () => {
    setViewportWidth(DESKTOP);
    showPublic(TOP_BAR_NAV, "/s");
    await hover();
    expect(popupRows()).toEqual(["Overview", "Security", "Contacts"]);
  });

  it("`submenuTrigger=\"click\"` opens on click and not on hover, and follows the own page", async () => {
    setViewportWidth(DESKTOP);
    showPublic(TOP_BAR_NAV, "/s", { submenuTrigger: "click" });
    await hover();
    expect(popupRows()).toEqual([]);
    fireEvent.click(title());
    await waitFor(() => expect(popupRows()).toEqual(["Overview", "Security", "Contacts"]));

    const own = document.querySelector<HTMLElement>(".ant-menu-submenu-popup .ant-menu-item a");
    expect(own?.getAttribute("href")).toBe("/settings");
    fireEvent.click(own as HTMLElement);
    await waitFor(() => expect(where()).toBe("/settings"));
  });

  it.each([
    ["Enter", 13],
    [" ", 32],
    ["ArrowDown", 40],
  ])("opens from the keyboard with %j", async (key, keyCode) => {
    setViewportWidth(DESKTOP);
    showPublic(TOP_BAR_NAV, "/s");
    act(() => title().focus());
    fireEvent.keyDown(title(), { key, keyCode, which: keyCode });
    await waitFor(() => expect(title().getAttribute("aria-expanded")).toBe("true"));
    await waitFor(() => expect(popupRows()[0]).toBe("Overview"));
  });

  it("marks the own-page row selected at the section's address, with the popup closed", async () => {
    setViewportWidth(DESKTOP);
    showPublic(TOP_BAR_NAV, "/settings");
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(title().getAttribute("aria-expanded")).toBe("false");
    await hover();
    await waitFor(() =>
      expect(document.querySelector(".ant-menu-submenu-popup .ant-menu-item-selected")?.textContent).toBe(
        "Overview"
      )
    );
  });

  it("does not open a popup over the page at a child's address", async () => {
    setViewportWidth(DESKTOP);
    showPublic(TOP_BAR_NAV, "/settings/security");
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(title().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("a section title answers a click no pointer came with", () => {
  const wait = (ms = 300): Promise<void> => act(() => new Promise((done) => setTimeout(done, ms)));
  const title = (): HTMLElement =>
    document.querySelector<HTMLElement>('[aria-haspopup="true"][aria-controls]') as HTMLElement;
  const open = (): string | null => title().getAttribute("aria-expanded");

  describe.each([
    ["top bar", DESKTOP, (props: object) => <PublicShell nav={TOP_BAR_NAV} {...props} />],
    ["glyph rail", 820, (props: object) => <AppShell nav={SECTION_NAV} {...props} />],
  ])("%s", (_where, width, shell) => {
    it("opens on a bare click, stays for a second one, and closes on a click outside", async () => {
      setViewportWidth(width);
      show(shell({}), "/s");
      act(() => title().click());
      await wait();
      expect(open()).toBe("true");
      expect(popupRows()).toEqual(["Overview", "Security", "Contacts"]);

      act(() => title().click());
      fireEvent.pointerDown(document.querySelector(".ant-menu-submenu-popup .ant-menu") as Element);
      await wait();
      expect(open()).toBe("true");

      act(() => screen.getByTestId("where").click());
      await wait();
      expect(open()).toBe("false");
    });

    it("follows a row it opened", async () => {
      setViewportWidth(width);
      show(shell({}), "/s");
      act(() => title().click());
      await wait();
      act(() => document.querySelector<HTMLElement>(".ant-menu-submenu-popup a")?.click());
      await wait();
      expect(where()).toBe("/settings");
      expect(open()).toBe("false");
    });

    it("leaves a section that hover opened open under the click that follows", async () => {
      setViewportWidth(width);
      show(shell({}), "/s");
      fireEvent.pointerEnter(title());
      await wait();
      expect(open()).toBe("true");
      const states: (string | null)[] = [];
      const seen = new MutationObserver(() => states.push(open()));
      seen.observe(title(), { attributeFilter: ["aria-expanded"] });
      fireEvent.click(title(), { detail: 1 });
      await wait();
      seen.disconnect();
      expect(states).toEqual([]);
      expect(open()).toBe("true");
    });

    it("leaves `submenuTrigger=\"click\"` a toggle", async () => {
      setViewportWidth(width);
      show(shell({ submenuTrigger: "click" }), "/s");
      act(() => title().click());
      await wait();
      expect(open()).toBe("true");
      act(() => title().click());
      await wait();
      expect(open()).toBe("false");
    });
  });
});

describe("the inline menu: the same own-page row", () => {
  it("reaches the section's page from the phone sheet, and closes the sheet", async () => {
    setViewportWidth(PHONE);
    showPublic(SECTION_NAV, "/s");
    fireEvent.click(screen.getByTestId("public-shell-menu-trigger"));
    const menu = within(await screen.findByTestId("public-shell-menu"));
    fireEvent.click(menu.getByRole("menuitem", { name: "Settings" }));
    fireEvent.click(await menu.findByText("Overview"));
    await waitFor(() => expect(where()).toBe("/settings"));
    expect(screen.getByTestId("public-shell-menu-trigger").getAttribute("aria-expanded")).toBe("false");
  });

  it("opens the section in the rail when the location is its own page", () => {
    setViewportWidth(DESKTOP);
    show(<AppShell nav={SECTION_NAV} />, "/settings");
    expect(document.querySelector(".ant-menu-item-selected")?.textContent).toBe("Overview");
    expect(screen.getByText("Security")).toBeDefined();
  });

  it.each(["/settings", "/settings/security"])(
    "opens no popup over the page from a glyph rail at %s",
    async (at) => {
      setViewportWidth(820);
      show(<AppShell nav={SECTION_NAV} />, at);
      await act(() => new Promise((done) => setTimeout(done, 100)));
      expect(popupRows()).toEqual([]);

      // Widened past the labels' edge, the current section is unfolded.
      act(() => setViewportWidth(DESKTOP));
      await waitFor(() => expect(screen.getByText("Security")).toBeDefined());
    }
  );

  it.each<[string, readonly NavEntry[]]>([
    ["an index child", [{ ...child("Account", "Settings", "x", 1), route: { path: "x", index: true } }, SECURITY]],
    ["the only child, at the same address", [child("Account", "Settings", "/settings", 1)]],
  ])("adds no row where %s already is the section's page", (_what, children) => {
    setViewportWidth(DESKTOP);
    show(<AppShell nav={tree([SETTINGS, ...children])} />, "/settings");
    expect(screen.queryByText("Overview")).toBeNull();
    expect(document.querySelector(".ant-menu-item-selected")?.textContent).toBe("Account");
  });

  it("adds no row for a section with no screen of its own", () => {
    setViewportWidth(DESKTOP);
    show(<AppShell nav={tree([child("Queue", ADMIN_ROOT_ID, "/admin/queue", 1)])} staff />, "/admin/queue");
    expect(screen.queryByText("Overview")).toBeNull();
    expect(screen.getByText("Queue")).toBeDefined();
  });
});

describe("a locale without the `Overview` key names the own page after its section", () => {
  const KEY = "shell.section.overview";
  const twice = (scope: HTMLElement): void => {
    expect(within(scope).getAllByText("Settings")).toHaveLength(2);
    expect(document.body.textContent).not.toContain(KEY);
  };

  it("in the top bar", async () => {
    setViewportWidth(DESKTOP);
    show(<PublicShell nav={TOP_BAR_NAV} submenuTrigger="click" />, "/s", "de");
    fireEvent.click(document.querySelector(".ant-menu-submenu-title") as HTMLElement);
    await waitFor(() =>
      expect(document.querySelector(".ant-menu-submenu-popup .ant-menu-item")?.textContent).toBe("Settings")
    );
    expect(document.body.textContent).not.toContain(KEY);
  });

  it("in the phone sheet", async () => {
    setViewportWidth(PHONE);
    show(<PublicShell nav={SECTION_NAV} />, "/settings", "de");
    fireEvent.click(screen.getByTestId("public-shell-menu-trigger"));
    twice(await screen.findByTestId("public-shell-menu"));
  });

  it("in the rail", () => {
    setViewportWidth(DESKTOP);
    show(<AppShell nav={SECTION_NAV} />, "/settings", "de");
    twice(screen.getByTestId("app-shell-menu"));
  });

  it("in the glyph rail", async () => {
    setViewportWidth(820);
    show(<AppShell nav={SECTION_NAV} submenuTrigger="click" />, "/s", "de");
    fireEvent.click(document.querySelector(".ant-menu-submenu-title") as HTMLElement);
    await waitFor(() =>
      expect(document.querySelector(".ant-menu-submenu-popup .ant-menu-item")?.textContent).toBe("Settings")
    );
    expect(document.body.textContent).not.toContain(KEY);
  });

  it("in the dock chrome's row", () => {
    setViewportWidth(PHONE);
    show(<PublicShell nav={SECTION_NAV} phoneChrome="dock" />, "/settings", "de");
    expect(screen.getByTestId("public-shell-section-nav-item-Settings").textContent).toBe("Settings");
    expect(document.body.textContent).not.toContain(KEY);
  });
});

describe("the section model", () => {
  const byId = (nav: readonly ResolvedNavEntry[], id: string): ResolvedNavEntry =>
    nav.find((e) => e.id === id) as ResolvedNavEntry;
  const queue = child("Queue", ADMIN_ROOT_ID, "/admin/queue", 1);

  it("lists the own page first, and nothing for a flat entry's section", () => {
    expect(sectionPages(byId(SECTION_NAV, "Settings")).map((e) => e.id)).toEqual([
      "Settings",
      "Security",
      "Contacts",
    ]);
    expect(activeSection(SECTION_NAV, "/settings/contacts")?.id).toBe("Settings");
    expect(activeSection(SECTION_NAV, "/s")).toBeUndefined();
  });

  it("lands a synthesised admin root on its first screen", () => {
    const root = byId(tree([queue]), ADMIN_ROOT_ID);
    expect(root.ownPage).toBe(false);
    expect(landingEntry(root).id).toBe("Queue");
  });

  it("believes a package that declares the admin root, and the project's override over both", () => {
    const declared = tree([entry(ADMIN_ROOT_ID, "/admin", 1), queue]);
    expect(landingEntry(byId(declared, ADMIN_ROOT_ID)).linkPath).toBe("/admin");
    const overridden = resolveNav([{ package: "p", version: "1.0.0", entries: [queue] }], {
      overrides: { [ADMIN_ROOT_ID]: { ownPage: true } },
    });
    expect(landingEntry(byId(overridden, ADMIN_ROOT_ID)).id).toBe(ADMIN_ROOT_ID);
  });
});

describe("the headless model agrees with the default chrome", () => {
  it("gives a dock tab the address the default dock links to, and leaves `path` alone", () => {
    const pageless = resolveNav(
      [{ package: "p", version: "1.0.0", entries: [SEARCH, SETTINGS, SECURITY] }],
      { overrides: { Settings: { ownPage: false } } }
    );
    const settings = buildNavModel(pageless, "/s").dock.find((item) => item.id === "Settings");
    expect(settings?.landingPath).toBe("/settings/security");
    expect(settings?.path).toBe("/settings");
    for (const item of buildNavModel(SECTION_NAV, "/s").dock) expect(item.landingPath).toBe(item.path);
  });

  it("opens a section on its own page as on a child's, and nothing on a flat entry", () => {
    expect(buildNavModel(SECTION_NAV, "/settings").openIds).toEqual(["Settings"]);
    expect(buildNavModel(SECTION_NAV, "/settings/security").openIds).toEqual(["Settings"]);
    expect(buildNavModel(SECTION_NAV, "/s").openIds).toEqual([]);
  });
});

describe("a dock tab is lit in its whole section", () => {
  const state = (nav: readonly ResolvedNavEntry[], at: string): readonly (string | null)[][] => {
    show(<><NavDock nav={nav} /><Where /></>, at);
    const tabs = within(screen.getByTestId("nav-dock")).getAllByRole("link");
    const out = tabs.map((tab) => [tab.getAttribute("data-current"), tab.getAttribute("aria-current")]);
    cleanup();
    return out;
  };
  const off = ["false", null];

  it("says `page` on its own page and `true` on a child's", () => {
    expect(state(SECTION_NAV, "/settings")).toEqual([off, ["true", "page"]]);
    expect(state(SECTION_NAV, "/settings/contacts")).toEqual([off, ["true", "true"]]);
  });

  it("covers every child of a section with no page, not only the first", () => {
    const pageless = resolveNav(
      [{ package: "p", version: "1.0.0", entries: [SEARCH, SETTINGS, SECURITY, CONTACTS] }],
      { overrides: { Settings: { ownPage: false } } }
    );
    expect(state(pageless, "/settings/security")).toEqual([off, ["true", "page"]]);
    expect(state(pageless, "/settings/contacts")).toEqual([off, ["true", "true"]]);
  });

  it("is unchanged on a flat nav: one tab, one page", () => {
    expect(state(FLAT_NAV, "/s")).toEqual([["true", "page"], off]);
    expect(state(FLAT_NAV, "/settings")).toEqual([off, ["true", "page"]]);
    expect(state(FLAT_NAV, "/elsewhere")).toEqual([off, off]);
  });
});

describe("dock chrome: the active section's pages above the content", () => {
  const nav = (): HTMLElement => screen.getByTestId("public-shell-section-nav");
  const dock = { phoneChrome: "dock" } as const;

  it("lists own page then children, marks one, and navigates", async () => {
    setViewportWidth(PHONE);
    showPublic(SECTION_NAV, "/settings", dock);
    expect(nav().tagName).toBe("NAV");
    expect(nav().getAttribute("aria-label")).toBe("Settings");
    const links = within(nav()).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/settings",
      "/settings/security",
      "/settings/contacts",
    ]);
    expect(links.map((a) => a.getAttribute("aria-current"))).toEqual(["page", null, null]);
    expect(links.map((a) => a.textContent)).toEqual(["Overview", "Security", "Contacts"]);
    // One line, scrolling inside its own box, never the page.
    expect(nav().style.overflowX).toBe("auto");
    expect(nav().style.flexWrap).toBe("nowrap");
    for (const link of links) {
      expect(link.style.flex).toBe("0 0 auto");
      expect((link.firstElementChild as HTMLElement).style.whiteSpace).toBe("nowrap");
    }
    // Above the page, inside the content column.
    expect(nav().compareDocumentPosition(screen.getByTestId("where"))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );

    fireEvent.click(links[1] as HTMLElement);
    await waitFor(() => expect(where()).toBe("/settings/security"));
    expect(within(nav()).getByText("Security").closest("a")?.getAttribute("aria-current")).toBe("page");
  });

  it("carries a page's count in its accessible name", () => {
    setViewportWidth(PHONE);
    showPublic(SECTION_NAV, "/settings", { ...dock, navBadges: { Security: 2 } });
    expect(within(nav()).getByRole("link", { name: "Security, 2 unread" })).toBeDefined();
  });

  it("is absent off a section, in the drawer chrome, on a desktop and under `dock={false}`", () => {
    const cases: readonly [number, string, Partial<PublicShellProps>][] = [
      [PHONE, "/s", dock],
      [PHONE, "/settings", {}],
      [DESKTOP, "/settings", dock],
      [PHONE, "/settings", { ...dock, dock: false }],
    ];
    for (const [width, at, props] of cases) {
      setViewportWidth(width);
      showPublic(SECTION_NAV, at, props);
      expect(screen.queryByTestId("public-shell-section-nav")).toBeNull();
      cleanup();
    }
  });

  it("fades only the edge with more behind it, and brings a tabbed-to chip clear of it", () => {
    setViewportWidth(PHONE);
    let scrolled = 0;
    // Three 200px chips in a 390px row; jsdom lays nothing out itself.
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element
    ) {
      const index = [...(this.parentElement?.children ?? [])].indexOf(this);
      return this.tagName === "NAV" ? new DOMRect(0, 0, 390, 48) : new DOMRect(index * 200 - scrolled, 0, 200, 48);
    });
    try {
      showPublic(SECTION_NAV, "/settings", dock);
      expect(nav().style.maskImage).toMatch(/^linear-gradient\(to right, black, black calc.*transparent\)$/);
      // Tab onto the cut-off chip (400..600) centres it in the row.
      const last = within(nav()).getAllByRole("link")[2] as HTMLElement;
      nav().scrollLeft = 0;
      fireEvent.keyUp(last, { key: "Tab" });
      expect(nav().scrollLeft).toBe(305);
      scrolled = 100;
      fireEvent.scroll(nav());
      expect(nav().style.maskImage).toMatch(/^linear-gradient\(to right, transparent, black .*, transparent\)$/);
      scrolled = 210;
      fireEvent.scroll(nav());
      expect(nav().style.maskImage).toMatch(/^linear-gradient\(to right, transparent, black .*, black\)$/);
    } finally {
      rect.mockRestore();
    }
  });

  it("draws the focus ring on the pill, inside the 48px target", () => {
    setViewportWidth(PHONE);
    showPublic(SECTION_NAV, "/settings", dock);
    const link = within(nav()).getAllByRole("link")[0] as HTMLElement;
    expect(link.style.minHeight).toBe("48px");
    expect(link.style.outline).toBe("none");
    const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
    expect(css).toContain(`a:focus-visible>.${link.firstElementChild?.className ?? "?"}{outline:3px solid`);
  });

  it("measures the fade again when a chip changes width", () => {
    setViewportWidth(PHONE);
    let resized = (): void => undefined;
    const seen: Element[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(run: () => void) {
          resized = run;
        }
        observe(el: Element): void {
          seen.push(el);
        }
        unobserve(): void {}
        disconnect(): void {}
      }
    );
    let chip = 100;
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element
    ) {
      const index = [...(this.parentElement?.children ?? [])].indexOf(this);
      return this.tagName === "NAV" ? new DOMRect(0, 0, 390, 48) : new DOMRect(index * chip, 0, chip, 48);
    });
    try {
      const i18n = createI18n({ locale: "en" });
      registerShellI18n(i18n);
      render(
        <I18nProvider i18n={i18n}>
          <MemoryRouter>
            <SectionNav section={SECTION_NAV[1] as ResolvedNavEntry} activeId="Settings" />
          </MemoryRouter>
        </I18nProvider>
      );
      expect(seen).toEqual([nav(), ...nav().children]);
      expect(nav().style.maskImage).toBe("");
      chip = 200;
      act(() => resized());
      expect(nav().style.maskImage).toContain("transparent");
    } finally {
      rect.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("takes `sectionNav={false}`, and a node in its place", () => {
    setViewportWidth(PHONE);
    showPublic(SECTION_NAV, "/settings", { ...dock, sectionNav: false });
    expect(screen.queryByTestId("public-shell-section-nav")).toBeNull();
    cleanup();
    showPublic(SECTION_NAV, "/settings", { ...dock, sectionNav: <i>mine</i> });
    expect(screen.queryByTestId("public-shell-section-nav")).toBeNull();
    expect(screen.getByText("mine")).toBeDefined();
  });

  it("points a dock tab with no page of its own at its first child, and marks it there", () => {
    const pageless = resolveNav(
      [{ package: "p", version: "1.0.0", entries: [SEARCH, SETTINGS, SECURITY, CONTACTS] }],
      { overrides: { Settings: { ownPage: false } } }
    );
    setViewportWidth(PHONE);
    show(<><NavDock nav={pageless} /><Where /></>, "/settings/security");
    const tab = screen.getByTestId("nav-dock-item-Settings");
    expect(tab.getAttribute("href")).toBe("/settings/security");
    expect(tab.getAttribute("aria-current")).toBe("page");
  });
});

describe("the default sign-in door carries the way back", () => {
  const href = (at: string, props: Partial<PublicShellProps> = {}): string | null => {
    setViewportWidth(DESKTOP);
    showPublic(GUEST_NAV, at, props);
    const value = screen.getByTestId("public-shell-sign-in").getAttribute("href");
    cleanup();
    return value;
  };
  const nextOf = (at: string): string | null =>
    new URL(href(at) ?? "", "https://host.test").searchParams.get("next");

  it.each(["/s", "/s?q=a&page=2", "/l/1#reviews", "/s?q=a+b&x=%26#top", "/поиск?q=велосипед"])(
    "round-trips %s",
    (at) => {
      expect(decodeURI(nextOf(at) ?? "")).toBe(at);
    }
  );

  it("encodes the address as one parameter", () => {
    expect(href("/s?q=a&page=2#top")).toBe("/login?next=%2Fs%3Fq%3Da%26page%3D2%23top");
  });

  it("adds none on the sign-in pages, and keeps one already there", () => {
    expect(href("/login")).toBe("/login");
    expect(href("/login/")).toBe("/login");
    expect(href("/login/code?step=2")).toBe("/login");
    expect(href("/login?next=%2Fcart&error=x")).toBe("/login?next=%2Fcart");
  });

  it("reads an empty `next` on a sign-in page as the root, a missing one as none", () => {
    expect(href("/login?next=")).toBe("/login?next=%2F");
    expect(href("/login?error=x")).toBe("/login");
  });

  it.each([
    "//other.example",
    "/\\other.example",
    "/\t/other.example",
    "/\n/other.example",
    "\t//other.example",
    "/.//other.example",
    "https://other.example/x",
    "javascript:void 0",
    "http://",
  ])("resolves the return path before it is checked: %j is dropped", (raw) => {
    expect(href(`/login?next=${encodeURIComponent(raw)}`)).toBe("/login");
  });

  it("sends the path that was checked, not the text it was resolved from", () => {
    expect(href(`/login?next=${encodeURIComponent("/ca\trt/../s?q=1")}`)).toBe("/login?next=%2Fs%3Fq%3D1");
    expect(href(`/login?next=${encodeURIComponent(`${window.location.origin}/cart`)}`)).toBe(
      "/login?next=%2Fcart"
    );
  });

  it.each(["#/s?q=1", "#/login?next=%2Fcart"])("adds none under a hash router: %s", (at) => {
    setViewportWidth(DESKTOP);
    window.location.hash = at;
    const i18n = createI18n({ locale: "en" });
    registerShellI18n(i18n);
    try {
      render(
        <I18nProvider i18n={i18n}>
          <HashRouter>
            <PublicShell nav={FLAT_NAV} />
          </HashRouter>
        </I18nProvider>
      );
      expect(screen.getByTestId("public-shell-sign-in").getAttribute("href")).toBe("#/login");
    } finally {
      window.location.hash = "";
    }
  });

  it("follows a host's own `signIn` door as written", () => {
    expect(href("/s", { signIn: { href: "/enter" } })).toBe("/enter");
    const onSignIn = vi.fn();
    showPublic(GUEST_NAV, "/s", { signIn: { onSignIn } });
    fireEvent.click(screen.getByTestId("public-shell-sign-in"));
    expect(onSignIn).toHaveBeenCalledTimes(1);
    expect(where()).toBe("/s");
  });
});
