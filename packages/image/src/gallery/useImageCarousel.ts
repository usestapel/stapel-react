import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent as ReactDragEvent, RefObject } from "react";
import { isRtl, measureSlideWidth, showSlide } from "./rules.js";
import { useDragStep } from "./useDragStep.js";
import type { DragStep } from "./useDragStep.js";
import { clampIndex, useIndexReport } from "./useIndexReport.js";

export interface ImageCarouselOptions {
  /** Turn a photograph by dragging with a mouse. Default `true`. */
  readonly mouseDrag?: boolean;
  /** The slide to show; see `ImagePagerOptions.index`. */
  readonly index?: number | undefined;
  /** Called with the 0-based index when the photograph on screen changes. */
  readonly onIndexChange?: ((index: number) => void) | undefined;
}

/** What a carousel's box is given. Spread `gesture` onto it. */
export interface ImageCarouselBag {
  readonly ref: RefObject<HTMLDivElement | null>;
  /** The photograph on screen, 0-based. */
  readonly active: number;
  /** Wire to `<SkinCarousel onSlideChange>`. */
  readonly onSlideChange: (index: number) => void;
  /** Empty for one photograph and for `mouseDrag: false`. */
  readonly gesture:
    | (DragStep & { readonly onDragStart: (event: ReactDragEvent<HTMLElement>) => void })
    | Record<string, never>;
}

/** A native drag (a link, a selection) cancels the pointer gesture. */
function preventNativeDrag(event: ReactDragEvent<HTMLElement>): void {
  event.preventDefault();
}

/**
 * The carousel's position and its mouse drag. The strip owns the position:
 * a drag and `index` scroll it, and `active` is what it reports back.
 */
export function useImageCarousel(
  count: number,
  options: ImageCarouselOptions = {}
): ImageCarouselBag {
  const { mouseDrag = true, index, onIndexChange } = options;
  const ref = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(0);
  const at = useRef(0);
  const placed = useRef(false);
  const many = count > 1;

  const onSlideChange = useCallback((next: number): void => {
    at.current = next;
    setActive(next);
  }, []);
  useIndexReport(active, onIndexChange);

  useEffect(() => {
    const box = ref.current;
    if (box === null || !many) return;
    const first = !placed.current;
    placed.current = true;
    if (index === undefined) return;
    const next = clampIndex(index, count);
    if (next !== at.current) showSlide(box, next, first ? "instant" : "smooth", isRtl(box));
  }, [index, count, many]);

  const onStep = useCallback(
    (step: -1 | 1, box: HTMLElement): void => {
      const rtl = isRtl(box);
      showSlide(box, clampIndex(at.current + (rtl ? -step : step), count), "smooth", rtl);
    },
    [count]
  );
  const drag = useDragStep(measureSlideWidth, onStep);

  return {
    ref,
    active,
    onSlideChange,
    gesture: many && mouseDrag ? { ...drag, onDragStart: preventNativeDrag } : {},
  };
}
