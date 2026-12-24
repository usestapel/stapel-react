/**
 * The trail below the `tablet` breakpoint: one line that scrolls sideways.
 *
 * The `<nav>` is the row: one text line tall in the layout. The `<ol>` inside
 * it is the scroller and is as tall as a tap target; padding holds the targets
 * inside its clip and equal negative margins take that padding out of the
 * layout. Below the row a target overhangs by no more than the gap, so it
 * covers nothing that follows; the rest overhangs above. `touch-action` stays
 * `auto`: a vertical swipe that starts on the trail scrolls the page.
 *
 * Tuned by `--stapel-categories-crumbs-tap` (a link's height, 44px), `-row`
 * (the bar's height in the layout, `1lh`), `-gap` (space under it, 8px) and
 * `-fade` (the faded edge over hidden crumbs, 24px; `0px` turns it off).
 * Inside a block rhythm the page's own gap is the gap.
 */
import { breakpoints } from "@stapel/tokens-antd";
import { BLOCK_RHYTHM_CLASS } from "./blockRhythm.js";

export const CRUMBS_CLASS = "stapel-categories-crumbs";
export const CRUMBS_HOLD_CLASS = "stapel-categories-crumbs-hold";
export const CRUMBS_STYLE_HREF = "stapel-categories-crumbs";

export function crumbsRowCss(): string {
  const tuned = (name: string, value: string): string =>
    `var(--stapel-categories-crumbs-${name},${value})`;
  const tap = tuned("tap", "44px");
  const row = tuned("row", "1lh");
  const gap = tuned("gap", "8px");
  const fade = tuned("fade", "24px");
  // What a target overhangs the row by, under it and over it.
  const under = `max(0px,min((${tap} - ${row}) / 2,${gap}))`;
  const over = `max(0px,${tap} - ${row} - ${under})`;
  // Doubled so that antd's own `.ant-breadcrumb .ant-breadcrumb-item a` loses.
  const box = `.${CRUMBS_CLASS}.${CRUMBS_CLASS}`;
  const nav = `${box} nav`;
  const list = `${nav}>ol`;
  const hold = `.${CRUMBS_HOLD_CLASS}`;
  const rhythm = `.${BLOCK_RHYTHM_CLASS}`;
  const ink = "var(--stapel-text,CanvasText)";
  const rules = [
    // `flow-root` keeps the list's negative margins inside the row.
    `${nav}{display:flow-root;height:${row};margin-block-end:${gap}}`,
    `${list}{box-sizing:border-box;flex-wrap:nowrap;align-items:center;height:calc(${over} + ${row} + ${under});` +
      `padding-block:calc(${over}) calc(${under});` +
      `margin-block:calc(-1 * ${over}) calc(-1 * ${under});` +
      `overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;` +
      `scrollbar-width:none;scroll-padding-inline:${fade};` +
      `mask-image:linear-gradient(to right,transparent,${ink} var(--crumbs-left,0px),` +
      `${ink} calc(100% - var(--crumbs-right,0px)),transparent)}`,
    `${list}::-webkit-scrollbar{display:none}`,
    `${box}[data-fade-left]{--crumbs-left:${fade}}`,
    `${box}[data-fade-right]{--crumbs-right:${fade}}`,
    `${nav} li{display:flex;flex:none;align-items:center;height:${row};white-space:nowrap}`,
    `${nav} li>span{display:flex;align-items:center}`,
    // The overhang is uneven; the top padding keeps the text on the row's middle.
    `${nav} li a{box-sizing:border-box;display:inline-flex;align-items:center;height:${tap};margin-inline:0;` +
      `padding-block:calc(${over} - ${under}) 0;` +
      `margin-block:calc(-1 * ${over}) calc(-1 * ${under})}`,
    // Inside the box: the scroller clips an outline drawn outside it.
    `${nav} li a:focus-visible{outline-offset:-3px}`,
    `${hold}{display:flex;align-items:center;height:${row};margin-block-end:${gap}}`,
    `${hold}.${CRUMBS_HOLD_CLASS} .ant-skeleton-input{height:${row};min-height:0;line-height:${row}}`,
    `${rhythm} ${nav},${rhythm} ${hold}{margin-block-end:0}`,
  ];
  return `@media (max-width:${String(breakpoints.tablet - 1)}px){${rules.join("")}}`;
}
