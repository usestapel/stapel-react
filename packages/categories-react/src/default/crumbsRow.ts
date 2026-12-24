/**
 * The trail below the `tablet` breakpoint: one line that scrolls sideways.
 *
 * The `<nav>` is the scroller and is as tall as its tap targets; negative
 * block margins give it the smaller height of a row in the layout, and the gap
 * under it is wider than what a target overhangs, so no target covers what
 * follows. `touch-action` stays `auto`: a vertical swipe that starts on the
 * trail scrolls the page.
 *
 * Tuned by `--stapel-categories-crumbs-tap` (a link's height, 44px), `-row`
 * (the bar's height in the layout, 32px), `-gap` (space under it, 8px) and
 * `-fade` (the faded edge over hidden crumbs, 24px; `0px` turns it off). The
 * fade is a mask whose opaque stop is `--stapel-text`; without that property
 * there is no mask. Inside a block rhythm the page's own gap is the gap.
 */
import { breakpoints } from "@stapel/tokens-antd";
import { BLOCK_RHYTHM_CLASS } from "./blockRhythm.js";

export const CRUMBS_CLASS = "stapel-categories-crumbs";
export const CRUMBS_HOLD_CLASS = "stapel-categories-crumbs-hold";
export const CRUMBS_STYLE_HREF = "stapel-categories-crumbs";

export function crumbsRowCss(): string {
  const tuned = (name: string, px: number): string =>
    `var(--stapel-categories-crumbs-${name},${String(px)}px)`;
  const tap = tuned("tap", 44);
  const row = tuned("row", 32);
  const gap = tuned("gap", 8);
  const fade = tuned("fade", 24);
  const pull = `calc((${row} - ${tap}) / 2)`;
  // Doubled so that antd's own `.ant-breadcrumb .ant-breadcrumb-item a` loses.
  const box = `.${CRUMBS_CLASS}.${CRUMBS_CLASS}`;
  const nav = `${box} nav`;
  const hold = `.${CRUMBS_HOLD_CLASS}`;
  const rhythm = `.${BLOCK_RHYTHM_CLASS}`;
  const ink = "var(--stapel-text)";
  const rules = [
    `${nav}{overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;` +
      `scrollbar-width:none;scroll-padding-inline:${fade};` +
      `margin-block-start:${pull};margin-block-end:calc((${row} - ${tap}) / 2 + ${gap});` +
      `mask-image:linear-gradient(to right,transparent,${ink} var(--crumbs-left,0px),` +
      `${ink} calc(100% - var(--crumbs-right,0px)),transparent)}`,
    `${nav}::-webkit-scrollbar{display:none}`,
    `${box}[data-fade-left]{--crumbs-left:${fade}}`,
    `${box}[data-fade-right]{--crumbs-right:${fade}}`,
    `${nav}>ol{flex-wrap:nowrap;align-items:center;width:max-content}`,
    `${nav} li{display:flex;flex:none;align-items:center;white-space:nowrap}`,
    `${nav} li>span{display:flex;align-items:center}`,
    `${nav} li a{display:inline-flex;align-items:center;height:auto;min-height:${tap};margin-inline:0}`,
    // Inside the box: the scroller clips an outline drawn outside it.
    `${nav} li a:focus-visible{outline-offset:-3px}`,
    `${hold}{display:flex;align-items:center;height:${row};margin-block-end:${gap}}`,
    `${rhythm} ${nav}{margin-block-end:${pull}}`,
    `${rhythm} ${hold}{margin-block-end:0}`,
  ];
  return `@media (max-width:${String(breakpoints.tablet - 1)}px){${rules.join("")}}`;
}
