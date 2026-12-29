/**
 * `<SectionNav/>` — the active section's pages as one row of links, drawn by
 * `<PublicShell phoneChrome="dock">` above the page.
 *
 * The dock holds top-level destinations only and the dock chrome has no sheet,
 * so a section's submenu entries have no other place on a phone. The row
 * never wraps: it scrolls inside its own box, never the page, fades at an edge
 * with more behind it, and brings the current page into view. Which pages, and
 * which of them is first, is `sectionPages`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { Badge, theme } from "antd";
import { Link } from "react-router";
import { useT } from "@stapel/core";
import { radii, spacing } from "@stapel/tokens-antd";
import { sectionPages } from "../headless/navModel.js";
import type { NavAriaCurrent, NavBadges } from "../headless/navModel.js";
import type { ResolvedNavEntry } from "../headless/resolveNav.js";
import { SHELL_I18N_KEYS } from "../i18n/keys.js";
import { ownPageLabel } from "./ownPageLabel.js";

/** How much of the row an edge with more behind it fades over. */
const FADE = spacing[5];

/** The mask for the edges that have more behind them; physical sides, because
 * they are measured. Only its alpha is used. */
function edgeMask(left: boolean, right: boolean): string | undefined {
  if (!left && !right) return undefined;
  const from = left ? `transparent, black ${String(FADE)}px` : "black";
  const to = right ? `black calc(100% - ${String(FADE)}px), transparent` : "black";
  return `linear-gradient(to right, ${from}, ${to})`;
}

/** Scrolls the row until the chip is in its middle, clear of both fades.
 * `scrollLeft` and not `scrollIntoView`, which would also move the page. */
function centre(box: Element, chip: Element): void {
  const outer = box.getBoundingClientRect();
  const inner = chip.getBoundingClientRect();
  box.scrollLeft += inner.left + inner.width / 2 - (outer.left + outer.width / 2);
}

const PILL_CLASS = "stapel-section-nav-pill";
const FOCUS_VAR = "--stapel-section-nav-focus";

/** The focus ring goes on the pill a person sees, not on the taller link
 * around it, and inside its edge: the row clips anything drawn outside. */
const FOCUS_CSS = `a:focus-visible>.${PILL_CLASS}{outline:3px solid var(${FOCUS_VAR});outline-offset:-3px}`;

export interface SectionNavProps {
  /** The section the location is in — `activeSection(nav, pathname)`. */
  readonly section: ResolvedNavEntry;
  /** Id of the entry the location is on. */
  readonly activeId: string | undefined;
  /** `aria-current` of that entry's chip: `page` (default) on its own page,
   * `true` on a page beneath it. */
  readonly ariaCurrent?: NavAriaCurrent;
  readonly badges?: NavBadges;
}

export function SectionNav(props: SectionNavProps): ReactElement {
  const t = useT();
  const { token } = theme.useToken();
  const { section, activeId, badges, ariaCurrent = "page" } = props;
  const row = useRef<HTMLElement | null>(null);

  const [hidden, setHidden] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const box = row.current;
    if (box === null) return;
    const outer = box.getBoundingClientRect();
    const chips = [...box.children].map((chip) => chip.getBoundingClientRect());
    const left = chips.some((chip) => chip.left < outer.left - 1);
    const right = chips.some((chip) => chip.right > outer.right + 1);
    setHidden((was) => (was.left === left && was.right === right ? was : { left, right }));
  }, []);
  // The row and every chip: a loaded font, another locale or a new count
  // changes a chip's width while the row keeps its own.
  useEffect(() => {
    measure();
    const box = row.current;
    if (box === null || typeof ResizeObserver === "undefined") return;
    const sizes = new ResizeObserver(measure);
    for (const part of [box, ...box.children]) sizes.observe(part);
    return () => sizes.disconnect();
  }, [measure, section]);

  useEffect(() => {
    const box = row.current;
    const current = box?.querySelector("[aria-current]");
    if (box != null && current != null) centre(box, current);
  }, [activeId]);

  const mask = edgeMask(hidden.left, hidden.right);
  return (
    <>
      <style href="stapel-section-nav" precedence="default">
        {FOCUS_CSS}
      </style>
      <nav
        ref={row}
        onScroll={measure}
        // A browser leaves a half-visible chip where it is when Tab reaches it.
        // The key and not `focus`: a row that moved under a press would take the
        // chip away from the pointer.
        onKeyUp={(event) => {
          const chip = (event.target as Element).closest("a");
          if (event.key === "Tab" && chip !== null) centre(event.currentTarget, chip);
        }}
        data-analytics="none"
        data-analytics-reason="local-ui-scroll-focused-chip"
        aria-label={t(section.labelKey)}
        data-testid="public-shell-section-nav"
        style={{
          // The colour antd gives every focus outline.
          ...({ [FOCUS_VAR]: token.colorPrimaryBorder } as CSSProperties),
          display: "flex",
          flexWrap: "nowrap",
          gap: spacing[2],
          overflowX: "auto",
          scrollbarWidth: "none",
          ...(mask === undefined ? {} : { maskImage: mask, WebkitMaskImage: mask }),
          marginBlockEnd: spacing[3],
        }}
      >
        {sectionPages(section).map((page) => {
          const current = page.id === activeId;
          const label = page.id === section.id ? ownPageLabel(section, t) : t(page.labelKey);
          const count = badges?.[page.id] ?? 0;
          return (
            <Link
              key={page.id}
              to={page.linkPath}
              aria-current={current ? ariaCurrent : undefined}
              aria-label={
                count > 0 ? `${label}, ${t(SHELL_I18N_KEYS.dockUnread, { count })}` : undefined
              }
              data-testid={`public-shell-section-nav-item-${page.id}`}
              style={{
                // The link is the touch target; the pill inside it is the paint.
                flex: "0 0 auto",
                display: "inline-flex",
                alignItems: "center",
                minHeight: spacing[7],
                // Drawn on the pill: FOCUS_CSS.
                outline: "none",
                color: token.colorText,
              }}
            >
              <span
                className={PILL_CLASS}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: spacing[2],
                  padding: `${String(spacing[2])}px ${String(spacing[3])}px`,
                  borderRadius: radii.lg,
                  whiteSpace: "nowrap",
                  // The accent is the ring and the fill, never the text: brand on
                  // its own tint is barely legible on a dark theme.
                  background: current ? token.colorPrimaryBg : token.colorFillTertiary,
                  boxShadow: current ? `inset 0 0 0 1px ${token.colorPrimary}` : undefined,
                }}
              >
                {label}
                {count > 0 && <Badge count={count} size="small" aria-hidden="true" />}
              </span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
