/** Nav fixtures the current-entry, group and icon suites share. */
import type { NavEntry } from "@stapel/core";
import { resolveNav } from "../src/headless/resolveNav.js";
import type { NavOverridesFile, ResolvedNavEntry } from "../src/headless/resolveNav.js";

export function entry(
  id: string,
  path: string,
  order: number,
  rest: Partial<NavEntry> = {}
): NavEntry {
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

export function child(
  id: string,
  parentId: string,
  path: string,
  order: number,
  rest: Partial<NavEntry> = {}
): NavEntry {
  return entry(id, path, order, { placement: { level: "submenu", parentId }, ...rest });
}

/** An entry whose author declares no glyph. */
export function plain(id: string, path: string, order: number): NavEntry {
  const { icon: _icon, ...rest } = entry(id, path, order);
  return rest;
}

export function tree(
  entries: readonly NavEntry[],
  overrides?: NavOverridesFile["overrides"]
): readonly ResolvedNavEntry[] {
  return resolveNav(
    [{ package: "@stapel/fixture", version: "1.0.0", entries }],
    overrides === undefined ? undefined : { overrides }
  );
}
