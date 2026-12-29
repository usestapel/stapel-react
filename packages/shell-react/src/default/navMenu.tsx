/**
 * The nav `<Menu/>` both skins render — `<AppShell/>`'s Sider/Drawer and
 * `<PublicShell/>`'s top bar/Drawer.
 *
 * It exists as its own module because the two chromes differ ONLY in
 * geometry: which surface the menu is mounted on and whether it lays out
 * `inline` or `horizontal`. The selection rules — how a pathname is matched
 * to an entry, how a submenu is flattened, how a click navigates — are the
 * same rules, and two copies of them would drift the moment one skin gained
 * a route shape the other did not.
 *
 * Nothing here owns nav LOGIC either: `nav` is already the output of
 * `resolveNav`, and selection, gating and badges are the headless nav model's
 * (`../headless/navModel.js`). This module is a renderer.
 */
import { useMemo } from "react";
import type { CSSProperties, KeyboardEvent, ReactElement, ReactNode } from "react";
import { Badge, ConfigProvider, Menu, Typography, theme } from "antd";
import type { MenuProps } from "antd";
import { Link, useLocation, useNavigate } from "react-router";
import { useT } from "@stapel/core";
import type { TranslateFn } from "@stapel/core";
import { fontSize, radii, spacing } from "@stapel/tokens-antd";
import { LetterGlyph, LockGlyph, resolveNavIcon } from "../headless/icons.js";
import {
  activeSection,
  findActive,
  flatten,
  groupRows,
  openNavGate,
  sectionPages,
} from "../headless/navModel.js";
import type { NavBadges, NavGate } from "../headless/navModel.js";
import type { ResolvedNavEntry } from "../headless/resolveNav.js";
import { useNavMount } from "../headless/useShellNav.js";
import { ownPageLabel } from "./ownPageLabel.js";
import { SHELL_I18N_KEYS } from "../i18n/keys.js";

/**
 * A nav glyph, spaced from its label.
 *
 * antd's own icon gap is styled onto `.ant-menu-item-icon` / `.anticon`, and
 * this package's icons are neither: they are plain inline SVGs (house
 * convention — `default/icons.tsx` carries no `@ant-design/icons`
 * dependency). So the rule never matched them and every row in the shipped
 * drawer read `⌂Notifications`, with the glyph welded to the word. The gap is
 * ours to draw, on our own element, rather than a class name borrowed from
 * antd's internals.
 */
function navIcon(glyph: ReactElement): ReactNode {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        marginInlineEnd: spacing[3],
      }}
    >
      {glyph}
    </span>
  );
}

/**
 * The label of a blocked entry: its own copy under a padlock, plus the reason
 * under that. The reason is TEXT beside the control, never a hover title —
 * touch has no hover, and a person who cannot see why a section is closed
 * cannot ask for it to be opened.
 *
 * `whiteSpace: "normal"` and the block layout are not decoration. antd sizes a
 * menu row from one line of text and clips the overflow, so the reason
 * rendered inside a row was PRESENT IN THE DOM AND INVISIBLE ON THE SCREEN —
 * which is how the shell's `admin-blocked` state was pixel-identical to its
 * open one while its tests passed. A blocked entry is laid out to grow.
 */
function blockedLabel(label: string, reason: string, icon?: ReactNode): ReactNode {
  return (
    <span
      data-stapel-nav-blocked=""
      style={{ display: "block", whiteSpace: "normal", lineHeight: 1.35 }}
    >
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: spacing[2],
          verticalAlign: "middle",
        }}
      >
        {icon}
        <span>{label}</span>
        <LockGlyph />
      </span>
      <Typography.Text
        type="secondary"
        style={{
          display: "block",
          fontSize: "0.8125em",
          lineHeight: 1.35,
          whiteSpace: "normal",
        }}
        data-stapel-nav-blocked-reason=""
      >
        {reason}
      </Typography.Text>
    </span>
  );
}

/** A blocked ROW has to be allowed to be two lines tall — see `blockedLabel`. */
const BLOCKED_ROW_STYLE: CSSProperties = {
  height: "auto",
  lineHeight: 1.35,
  paddingBlock: spacing[2],
  whiteSpace: "normal",
};

/**
 * A row's label with its count beside it — and the count folded into the
 * accessible name rather than left as a digit glued to the word.
 *
 * The `<Badge>` is `aria-hidden`, exactly as it is in the dock: it is the
 * number FOR THE EYE, and a screen reader that read it twice — once as
 * "Messages 3" from the badge's own text, once from the name — would be
 * reporting one fact as two. The name lives on the wrapper, which is what a
 * menu row (and the `<Link>` inside it) computes its own name from.
 *
 * Zero draws nothing at all, and the label stays a bare string: a zero badge
 * is a mark that says nothing is happening, and an empty wrapper element
 * around every unbadged row would change the menu's DOM for no reason.
 */
function badgedLabel(text: string, count: number, t: TranslateFn): ReactNode {
  if (count <= 0) return text;
  return (
    <span
      aria-label={`${text}, ${t(SHELL_I18N_KEYS.dockUnread, { count })}`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: spacing[3],
        maxWidth: "100%",
      }}
      data-stapel-nav-badged=""
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{text}</span>
      <Badge count={count} size="small" aria-hidden="true" />
    </span>
  );
}

/** Marks the row for a section's own page. A submenu's title only opens the
 * submenu, so the page needs a row — and a key — of its own. */
const OWN_PAGE_SUFFIX = "::own-page";

/** The nav entry id behind a menu key. */
function entryIdOf(key: string): string {
  return key.endsWith(OWN_PAGE_SUFFIX) ? key.slice(0, -OWN_PAGE_SUFFIX.length) : key;
}

/** What a menu has room for: labels, glyphs alone, or one horizontal row. */
export type MenuSurface = "labels" | "rail" | "bar";

/** The title over a group: text, neither a link nor a control. */
function groupTitle(text: string): ReactNode {
  return (
    <Typography.Text type="secondary" style={{ fontSize: fontSize.sm.fontSize }}>
      {text}
    </Typography.Text>
  );
}

export function toMenuItems(
  nav: readonly ResolvedNavEntry[],
  t: TranslateFn,
  gate: NavGate = openNavGate,
  badges?: NavBadges,
  surface: MenuSurface = "labels"
): NonNullable<MenuProps["items"]> {
  type Items = NonNullable<MenuProps["items"]>;
  /** The entry's glyph. Without an icon: nothing beside a label, a letter on
   * the rail itself, where a row with no glyph is an empty row. */
  const glyphOf = (entry: ResolvedNavEntry, text: string, onRail: boolean): ReactElement | null =>
    entry.icon === undefined && onRail ? <LetterGlyph label={text} /> : resolveNavIcon(entry.icon);
  const iconOf = (glyph: ReactElement | null): { icon?: ReactNode } =>
    glyph === null ? {} : { icon: navIcon(glyph) };
  const rail = surface === "rail";
  const countOf = (entry: ResolvedNavEntry): number => badges?.[entry.id] ?? 0;
  const one = (
    entry: ResolvedNavEntry,
    /** `false` for a child of an already-blocked section: the reason is
     * stated once, on the section it belongs to. Repeating it on every screen
     * inside turns one sentence into a wall. */
    statesReason = true,
    text = t(entry.labelKey),
    /** The row is on the rail itself, not in a popup beside it. */
    onRail = false
  ): Items[number] => {
    const availability = gate(entry);
    const glyph = glyphOf(entry, text, onRail);
    if (!availability.available) {
      const reason = t(availability.block.code, availability.block.params);
      return statesReason
        ? {
            key: entry.id,
            label: blockedLabel(text, reason, glyph),
            disabled: true,
            style: BLOCKED_ROW_STYLE,
          }
        : { key: entry.id, ...iconOf(glyph), label: text, disabled: true };
    }
    return {
      key: entry.id,
      ...iconOf(glyph),
      label: <Link to={entry.linkPath}>{badgedLabel(text, countOf(entry), t)}</Link>,
    };
  };

  const top = (entry: ResolvedNavEntry): Items[number] => {
    const availability = gate(entry);
    const text = t(entry.labelKey);
    const glyph = glyphOf(entry, text, rail);
    if (entry.children && entry.children.length > 0) {
      // A blocked SECTION keeps its children LISTED: the reason belongs to the
      // section, and a person asking for access has to be able to name what
      // they are asking for. Hiding the section would leave them nothing to
      // point at.
      const reason = availability.available
        ? undefined
        : t(availability.block.code, availability.block.params);
      if (reason === undefined) {
        return {
          key: entry.id,
          ...iconOf(glyph),
          // A section carries its own count too: whatever is waiting inside a
          // collapsed submenu is invisible until the submenu is opened, which
          // is precisely when a mark on the section is the only thing that
          // says to open it.
          label: badgedLabel(text, countOf(entry), t),
          children: sectionPages(entry).map((page) =>
            page === entry
              ? {
                  ...one(page, true, ownPageLabel(entry, t)),
                  key: entry.id + OWN_PAGE_SUFFIX,
                }
              : one(page)
          ),
        };
      }
      // A closed section is a GROUP, not a collapsed submenu: there is nothing
      // to expand into, the twisty would promise a fold that does nothing, and
      // a group title is the one menu row antd lets grow to the two lines the
      // reason needs. Its children stay on screen, switched off, so the person
      // can name the screen they are asking to be let into.
      return {
        key: entry.id,
        type: "group" as const,
        label: blockedLabel(text, reason, glyph),
        children: entry.children.map((child) => one(child, false, undefined, rail)),
      };
    }
    return one(entry, true, text, rail);
  };

  // One row across has no place for a title, so it stays in nav order.
  if (surface === "bar") return nav.map(top);
  return groupRows(nav, (entry) => entry.groupKey).flatMap(({ titleKey, items }, i): Items => {
    const rows = items.map(top);
    const rule = { type: "divider" as const, key: `rule:${String(i)}` };
    // 64px holds no title: the rail keeps the blocks and rules them apart.
    if (rail) return i === 0 ? rows : [rule, ...rows];
    if (titleKey !== undefined) {
      const title = t(titleKey);
      // antd leaves the list it draws nameless; its props land on the wrapper.
      const named = { role: "group", "aria-label": title };
      return [
        { type: "group", key: `group:${titleKey}`, label: groupTitle(title), children: rows, ...named },
      ];
    }
    // Rows after a group would read as the rest of it.
    return i === 0 ? rows : [rule, ...rows];
  });
}

/**
 * Opens a section for a click no pointer came with: assistive technology and
 * voice control send a bare `click`, and antd's hover trigger waits for a
 * pointer to enter. The title is told one did, so antd opens, places and closes
 * the popup its own way; with no pointer to leave again, a press outside
 * stands in for the leaving.
 */
function openWithoutPointer(target: EventTarget): void {
  const title =
    target instanceof Element ? target.closest<HTMLElement>('[aria-haspopup="true"]') : null;
  if (title === null || title.getAttribute("aria-expanded") === "true") return;
  // A pointer is on it: hover is already opening it.
  if (title.matches(":hover")) return;
  title.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));

  const listening = new AbortController();
  const leave = (event: Event): void => {
    const at = event.target instanceof Node ? event.target : null;
    const popup = document.getElementById(title.getAttribute("aria-controls") ?? "");
    if (title.contains(at) || popup?.contains(at) === true) return;
    listening.abort();
    title.dispatchEvent(new window.MouseEvent("mouseout", { bubbles: true }));
  };
  // Both: a bare click has no press before it either.
  for (const type of ["pointerdown", "click"]) {
    window.addEventListener(type, leave, { capture: true, signal: listening.signal });
  }
}

/** What opens a section drawn as a popup — antd's `triggerSubMenuAction`. */
export type SubmenuTrigger = "hover" | "click";

export interface NavMenuProps {
  readonly nav: readonly ResolvedNavEntry[];
  readonly onNavigate?: () => void;
  /** antd layout mode. `"inline"` (the default) is the vertical Sider/Drawer
   * menu; `"horizontal"` is the public shell's top bar. */
  readonly mode?: "inline" | "horizontal";
  /** The menu sits in a collapsed `Sider`: its sections are popups. */
  readonly collapsed?: boolean;
  /** Default `"hover"`, antd's own: touch and the keyboard open a section
   * either way. */
  readonly submenuTrigger?: SubmenuTrigger;
  /**
   * Per-entry availability. Default: everything is open.
   *
   * A blocked entry is rendered LISTED and switched off, with the block's
   * reason as visible text under its label — never hidden, never a hover
   * title. The one caller today is the staff gate over the admin section
   * (`<AppShell staff={…}/>`), and the shape is `@stapel/core`'s
   * {@link ActionAvailability} precisely because that type has no way to
   * spell "off, reason unknown".
   */
  readonly gate?: NavGate;
  /**
   * Per-entry counts ({@link NavBadges}) — unread messages, ads awaiting
   * moderation. Absent or `0` draws no badge.
   *
   * The same input the dock takes, rendered on the same entries: a count that
   * appeared under the thumb and not in the sheet (or on a desktop `Sider`,
   * which has no dock at all) would be a fact the chrome knows and only one of
   * its surfaces says.
   */
  readonly badges?: NavBadges;
  /** Test hook. Defaults to `AppShell`'s historical id so its suite — and any
   * host asserting on it — keeps working unchanged. */
  readonly testId?: string;
  /** Layout styles for the `<Menu>` itself — the surface it is mounted on is
   * the caller's knowledge (a Sider, a sheet, a top bar). */
  readonly style?: CSSProperties;
}

/**
 * One build of the resolved nav, mounted wherever a skin needs it.
 *
 * The scoped `ConfigProvider` is geometry, not a theme: it is where the rows
 * get a real touch height and the selected row gets a BACKGROUND rather than
 * only a change of text colour, which is the only marking that survives a
 * glance. `no-local-skin-theme` is about a per-pair
 * theme MODULE; this is a scoped component override inside one component, and
 * the mode still comes from the enclosing `SkinTheme`.
 */
export function NavMenu(props: NavMenuProps): ReactElement {
  const t = useT();
  const { token } = theme.useToken();
  const location = useLocation();
  const navigate = useNavigate();
  const { nav, onNavigate, gate, badges } = props;
  const flat = useMemo(() => flatten(nav), [nav]);
  const surface: MenuSurface =
    props.mode === "horizontal" ? "bar" : props.collapsed === true ? "rail" : "labels";
  const items = useMemo(
    () => toMenuItems(nav, t, gate, badges, surface),
    [nav, t, gate, badges, surface]
  );
  // One config object per distinct answer. A fresh `ThemeConfig` on every
  // render makes antd re-derive the whole theme on every render — the exact
  // cost `SkinTheme`'s own cache exists to avoid.
  const menuTheme = useMemo(
    () => ({
      components: {
        Menu: {
          itemHeight: spacing[7],
          itemBorderRadius: radii.md,
          itemMarginInline: spacing[2],
          itemSelectedBg: token.colorPrimaryBg,
          itemSelectedColor: token.colorPrimary,
          groupTitleFontSize: token.fontSize,
          groupTitleColor: token.colorText,
        },
      },
    }),
    [token.colorPrimaryBg, token.colorPrimary, token.fontSize, token.colorText]
  );

  const mountPath = useNavMount(nav);
  const active = findActive(nav, location.pathname, { mountPath });
  const section = activeSection(nav, location.pathname, { mountPath });
  const onOwnPage =
    section !== undefined && section === active && sectionPages(section)[0] === active;
  const selectedKeys =
    active === undefined ? [] : [onOwnPage ? active.id + OWN_PAGE_SUFFIX : active.id];
  // Inline only: anywhere else an "open" section is a popup over the page the
  // person has just landed on.
  const popups = surface !== "labels";
  const openKeys = section === undefined || popups ? [] : [section.id];

  const handleClick: MenuProps["onClick"] = ({ key }) => {
    const entry = flat.find((e) => e.id === entryIdOf(key));
    // A blocked entry is `disabled` in the item list, so antd never routes a
    // click here — the guard is belt-and-braces for a host that builds its
    // own items from `toMenuItems`.
    if (entry === undefined || gate?.(entry).available === false) return;
    navigate(entry.linkPath);
    onNavigate?.();
  };

  // antd opens a section on Enter and the arrows but not on Space, which a
  // menu button owes the keyboard too. Handing it over as Enter keeps one
  // path for opening AND for moving focus into the section.
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== " " || !(event.target instanceof HTMLElement)) return;
    if (event.target.getAttribute("aria-haspopup") !== "true") return;
    event.preventDefault();
    event.target.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "Enter",
        keyCode: 13,
        bubbles: true,
        cancelable: true,
      })
    );
  };

  return (
    <ConfigProvider theme={menuTheme}>
      <Menu
        // `defaultOpenKeys` is read once, so a rail that gains its labels
        // starts over with the current section unfolded.
        key={popups ? "popups" : "inline"}
        mode={props.mode ?? "inline"}
        items={items}
        selectedKeys={selectedKeys}
        defaultOpenKeys={openKeys}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        {...(popups && props.submenuTrigger !== "click"
          ? { onClickCapture: (event) => openWithoutPointer(event.target) }
          : {})}
        {...(props.submenuTrigger === undefined
          ? {}
          : { triggerSubMenuAction: props.submenuTrigger })}
        {...(props.style === undefined ? {} : { style: props.style })}
        data-testid={props.testId ?? "app-shell-menu"}
        data-analytics="none"
        data-analytics-reason="business action — host app wraps with its own tracked(); pairs carry no @stapel/analytics runtime dependency by architecture"
      />
    </ConfigProvider>
  );
}
