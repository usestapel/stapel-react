/**
 * `@stapel/shell-react/headless` — the nav model a hand-written chrome draws
 * from. The `/default` chrome reads the same functions, so these assertions
 * are the selection/gating/dock rules for every chrome at once.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";
import type { NavEntry, PackageNavManifest } from "@stapel/core";
import { breakpoints } from "@stapel/tokens";
import {
  DOCK_MAX_DESTINATIONS,
  buildNavModel,
  resolveNav,
  staffNavGate,
  useShellChrome,
  useShellNav,
} from "../src/headless/index.js";
import type { ResolvedNavEntry } from "../src/headless/index.js";

afterEach(() => cleanup());

function entry(overrides: Partial<NavEntry> & Pick<NavEntry, "id">): NavEntry {
  return {
    labelKey: `${overrides.id}.label`,
    icon: "AppstoreOutlined",
    route: { path: `/${overrides.id}` },
    component: { export: "Component", subpath: "default" },
    placement: { level: "top" },
    menuVisibleDefault: true,
    requiresAuth: false,
    order: 0,
    ...overrides,
  };
}

function manifest(pkg: string, entries: readonly NavEntry[]): PackageNavManifest {
  return { package: pkg, version: "1.0.0", entries };
}

const NAV: readonly ResolvedNavEntry[] = resolveNav([
  manifest("@stapel/a", [
    entry({ id: "home", order: 1 }),
    entry({ id: "chat", order: 2, shortLabelKey: "chat.short" }),
    entry({ id: "settings", order: 3, route: { path: "/settings" } }),
    entry({
      id: "security",
      route: { path: "security" },
      placement: { level: "submenu", parentId: "settings" },
    }),
  ]),
]);

const ADMIN_NAV: readonly ResolvedNavEntry[] = resolveNav([
  manifest("@stapel/a", [
    entry({ id: "home", order: 1 }),
    entry({
      id: "privacy.admin",
      route: { path: "privacy" },
      requiresAuth: true,
      placement: { level: "submenu", parentId: "admin.root" },
    }),
  ]),
]);

describe("buildNavModel", () => {
  it("marks the active child and opens its section", () => {
    const model = buildNavModel(NAV, "/settings/security");
    expect(model.activeId).toBe("security");
    expect(model.openIds).toEqual(["settings"]);
    const settings = model.items.find((i) => i.id === "settings");
    expect(settings?.open).toBe(true);
    expect(settings?.children[0]?.active).toBe(true);
  });

  it("carries badges, the compact label and the dock cut", () => {
    const model = buildNavModel(NAV, "/home", { badges: { chat: 3 } });
    const chat = model.items.find((i) => i.id === "chat");
    expect(chat?.badge).toBe(3);
    expect(chat?.shortLabelKey).toBe("chat.short");
    expect(model.items.find((i) => i.id === "home")?.shortLabelKey).toBe("home.label");
    expect(model.dock.map((i) => i.id)).toEqual(["home", "chat", "settings"]);
    expect(DOCK_MAX_DESTINATIONS).toBe(5);
  });

  it("draws no dock for a single destination", () => {
    const one = resolveNav([manifest("@stapel/a", [entry({ id: "home" })])]);
    expect(buildNavModel(one, "/home").dock).toEqual([]);
  });

  it("lists the admin section switched off, with a reason, for a non-staff viewer", () => {
    const model = buildNavModel(ADMIN_NAV, "/home");
    const admin = model.items.find((i) => i.id === "admin.root");
    expect(admin?.availability.available).toBe(false);
    expect(admin?.children[0]?.inheritsBlock).toBe(true);
    expect(model.items.find((i) => i.id === "home")?.availability.available).toBe(true);
    const staff = buildNavModel(ADMIN_NAV, "/home", { staff: true });
    expect(staff.items.find((i) => i.id === "admin.root")?.availability.available).toBe(true);
    const home = ADMIN_NAV.find((e) => e.id === "home");
    expect(home && staffNavGate(ADMIN_NAV, false)(home).available).toBe(true);
  });
});

describe("the React bindings", () => {
  const at =
    (path: string) =>
    ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    );

  it("useShellNav reads the router's location", () => {
    const { result } = renderHook(() => useShellNav(NAV), { wrapper: at("/chat") });
    expect(result.current.activeId).toBe("chat");
  });

  it("useShellChrome opens and closes the phone sheet", () => {
    const { result } = renderHook(() => useShellChrome(), { wrapper: at("/home") });
    expect(result.current.wide).toBe(window.innerWidth >= breakpoints.tablet);
    expect(result.current.sheetOpen).toBe(false);
    act(() => result.current.toggleSheet());
    expect(result.current.sheetOpen).toBe(true);
    act(() => result.current.closeSheet());
    expect(result.current.sheetOpen).toBe(false);
  });
});

describe("the headless and theme sources import no component library", () => {
  const SRC = resolve(process.cwd(), "src");
  for (const dir of ["headless", "theme"]) {
    it(`src/${dir} names no antd, @ant-design or tokens-antd module`, () => {
      for (const file of readdirSync(join(SRC, dir))) {
        const text = readFileSync(join(SRC, dir, file), "utf8");
        expect(text, `${dir}/${file}`).not.toMatch(
          /from\s+["'](antd|@ant-design\/[^"']+|@stapel\/tokens-antd[^"']*)["']/
        );
      }
    });
  }
});
