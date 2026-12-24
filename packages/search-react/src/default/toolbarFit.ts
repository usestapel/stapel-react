/**
 * DOES THE TOOLBAR HOLD THE VIEW SWITCH WITH ITS NAMES ON ONE LINE?
 *
 * A row that cannot takes the switch's glyph form (the names stay as each
 * option's `aria-label`) before it takes a second line. A row too wide even
 * then wraps.
 *
 * The row's need is read from the browser: its own `max-content` width, which
 * carries the host's fonts, paddings, borders and gaps, and the count's
 * reserved room. Nothing in it depends on whether the count has arrived.
 */
import { createContext, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Context } from "react";

/** `true` inside a toolbar row that has no room for the switch's names. */
export const CrampedToolbarContext: Context<boolean> = createContext(false);

/** Rounding slack between two fractional widths. */
const SLACK = 0.5;

export interface ToolbarMeasure {
  /** The row's width. */
  readonly available: number;
  /** The row's one-line width as drawn now. */
  readonly need: number;
  /** The switch's width as drawn now. */
  readonly switchWidth: number;
  /** Whether it is drawn as glyphs. */
  readonly compact: boolean;
}

export interface ToolbarFit {
  readonly compact: boolean;
  /** The switch's width with its names, as last seen. */
  readonly namedWidth: number | null;
}

/**
 * The form the switch takes. The named row is judged in both forms — from
 * `namedWidth` while the glyphs are drawn — so the answer does not flip with
 * its own effect. A zero width is not a measurement.
 */
export function fitToolbar(
  measure: ToolbarMeasure,
  namedWidth: number | null
): ToolbarFit {
  const { available, need, switchWidth, compact } = measure;
  if (available <= 0 || switchWidth <= 0) return { compact, namedWidth };
  const named = compact ? namedWidth : switchWidth;
  if (named === null) return { compact: false, namedWidth: null };
  return {
    compact: need - switchWidth + named > available + SLACK,
    namedWidth: named,
  };
}

function oneLineWidth(row: HTMLElement): number {
  const value = row.style.getPropertyValue("width");
  const priority = row.style.getPropertyPriority("width");
  // `important`, so a host rule on the row's width does not answer instead.
  row.style.setProperty("width", "max-content", "important");
  const width = row.getBoundingClientRect().width;
  row.style.setProperty("width", value, priority);
  return width;
}

/** Measure the row handed to `ref`; `cramped` goes to the context. */
export function useToolbarFit(): {
  readonly ref: (row: HTMLElement | null) => void;
  readonly cramped: boolean;
} {
  const [row, setRow] = useState<HTMLElement | null>(null);
  const [cramped, setCramped] = useState(false);
  const namedWidth = useRef<number | null>(null);

  const measure = useCallback(() => {
    const view = row?.querySelector<HTMLElement>("[data-view-switch]");
    if (row === null || view === null || view === undefined) return;
    const available = row.getBoundingClientRect().width;
    if (available <= 0) return;
    const fit = fitToolbar(
      {
        available,
        need: oneLineWidth(row),
        switchWidth: view.getBoundingClientRect().width,
        compact: view.dataset["viewSwitch"] === "compact",
      },
      namedWidth.current
    );
    namedWidth.current = fit.namedWidth;
    setCramped(fit.compact);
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
    // A web font changes the names' width, so the remembered one is dropped.
    const onFonts = (): void => {
      namedWidth.current = null;
      setCramped(false);
      measure();
    };
    const fonts = (document as { readonly fonts?: FontFaceSet }).fonts;
    fonts?.addEventListener("loadingdone", onFonts);
    return () => {
      observer?.disconnect();
      fonts?.removeEventListener("loadingdone", onFonts);
    };
  }, [row, measure]);

  return { ref: setRow, cramped };
}
