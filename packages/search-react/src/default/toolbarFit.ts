/**
 * WHAT A RESULTS TOOLBAR GIVES UP TO TAKE FEWER LINES.
 *
 * In order: the sort caption (the select shows the sort by name and keeps the
 * word as its accessible name), then the view names (each glyph keeps its name
 * as `aria-label`). A step is taken only when it makes the row lower; a row
 * that stands as high without it keeps the words.
 *
 * Each form is laid out by the browser and its height read back, so the answer
 * carries the host's fonts, paddings, borders, gaps and the count's reserved
 * room, and does not depend on the form on screen.
 */
import { createContext, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Context } from "react";

/** 0 — everything drawn; 1 — no sort caption; 2 — and glyphs for view names. */
export type ToolbarLevel = 0 | 1 | 2;

export const ToolbarLevelContext: Context<ToolbarLevel> = createContext<ToolbarLevel>(0);

/** Rounding slack between two fractional lengths. */
const SLACK = 0.5;

/** The row's height in each form. */
export interface ToolbarHeights {
  /** Everything drawn, on one line. */
  readonly line: number;
  /** Everything drawn, in the row's own width. */
  readonly full: number;
  /** Without the sort caption. */
  readonly bare: number;
  /** Without the caption, with glyphs; `null` until a glyph width is seen. */
  readonly glyphs: number | null;
}

/**
 * The first level that stands lowest. An unseen glyph width is learnt by
 * drawing the glyphs once, before paint.
 */
export function chooseLevel(heights: ToolbarHeights): ToolbarLevel {
  const { line, full, bare, glyphs } = heights;
  if (full <= line + SLACK) return 0;
  if (glyphs === null) return bare <= line + SLACK ? 1 : 2;
  const lowest = Math.min(full, bare, glyphs) + SLACK;
  if (full <= lowest) return 0;
  return bare <= lowest ? 1 : 2;
}

/** The switch's two widths, as last seen. */
interface ToolbarWidths {
  readonly named: number | null;
  readonly glyphs: number | null;
}

/**
 * Lay `row` out in each form and read its height. The other form of the switch
 * is stood in for by its width; styles are restored before returning.
 */
function measureHeights(
  row: HTMLElement,
  view: HTMLElement | null,
  widths: ToolbarWidths
): ToolbarHeights {
  const caption = row.querySelector<HTMLElement>("[data-sort-caption]");
  const rowWidth = row.style.getPropertyValue("width");
  const priority = row.style.getPropertyPriority("width");
  const captionStyle = caption?.style.cssText ?? "";
  const viewStyle = view?.style.cssText ?? "";
  // The switch animates its own width, which would be read mid-way.
  if (view !== null) view.style.transition = "none";
  const height = (switchWidth: number | null, captionShown: boolean): number => {
    if (caption !== null) caption.style.display = captionShown ? "" : "none";
    if (view !== null && switchWidth !== null) {
      view.style.width = `${String(switchWidth)}px`;
      view.style.overflow = "hidden";
    }
    return row.getBoundingClientRect().height;
  };
  const full = height(widths.named, true);
  const bare = height(widths.named, false);
  // A row with no switch has no names to give up.
  const glyphs =
    view === null ? bare : widths.glyphs === null ? null : height(widths.glyphs, false);
  // `important`, so a host rule on the row's width does not answer instead.
  row.style.setProperty("width", "max-content", "important");
  const line = height(widths.named, true);
  row.style.setProperty("width", rowWidth, priority);
  if (caption !== null) caption.style.cssText = captionStyle;
  if (view !== null) {
    // The width goes back while the animation is still off.
    view.style.cssText = `${viewStyle};transition:none`;
    row.getBoundingClientRect();
    view.style.cssText = viewStyle;
  }
  return { line, full, bare, glyphs };
}

const UNSEEN: ToolbarWidths = { named: null, glyphs: null };

/** Measure the row handed to `ref`; `level` goes to the context. */
export function useToolbarFit(): {
  readonly ref: (row: HTMLElement | null) => void;
  readonly level: ToolbarLevel;
} {
  const [row, setRow] = useState<HTMLElement | null>(null);
  const [level, setLevel] = useState<ToolbarLevel>(0);
  const drawn = useRef<ToolbarLevel>(0);
  drawn.current = level;
  const widths = useRef(UNSEEN);
  /** The words the remembered widths were measured with. */
  const words = useRef<string | null>(null);

  const measure = useCallback(() => {
    if (row === null) return;
    const available = row.getBoundingClientRect().width;
    if (available <= 0) return;
    const view = row.querySelector<HTMLElement>("[data-view-switch]");
    const said = view?.dataset["viewNames"] ?? "";
    if (words.current !== said) {
      // Another language or set of views: the widths are for other words.
      const stale = words.current !== null;
      words.current = said;
      widths.current = UNSEEN;
      if (stale && drawn.current !== 0) {
        setLevel(0);
        return;
      }
    }
    const width = view?.getBoundingClientRect().width ?? 0;
    if (view !== null && width > 0) {
      widths.current =
        view.dataset["viewSwitch"] === "compact"
          ? { ...widths.current, glyphs: width }
          : { ...widths.current, named: width };
    }
    const heights = measureHeights(row, view, widths.current);
    // Zero is not a measurement.
    if (heights.full > 0) setLevel(chooseLevel(heights));
  }, [row]);

  // After every render: the count, the sort label and the surface's action
  // all arrive by one.
  useLayoutEffect(measure);

  useEffect(() => {
    if (row === null) return undefined;
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(row);
    for (const child of row.children) observer?.observe(child);
    // A web font changes the words' widths, so the remembered ones are dropped.
    const onFonts = (): void => {
      widths.current = UNSEEN;
      words.current = null;
      // Glyphs on screen are redrawn first; the measurement follows the render.
      if (drawn.current === 0) measure();
      else setLevel(0);
    };
    const fonts = (document as { readonly fonts?: FontFaceSet }).fonts;
    fonts?.addEventListener("loadingdone", onFonts);
    return () => {
      observer?.disconnect();
      fonts?.removeEventListener("loadingdone", onFonts);
    };
  }, [row, measure]);

  return { ref: setRow, level };
}
