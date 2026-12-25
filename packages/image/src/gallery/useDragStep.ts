import { useMemo, useRef } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { SWIPE_MIN_PX, swipeStep } from "./rules.js";

/** The handlers of {@link useDragStep}. */
export interface DragStep {
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerCancel: () => void;
  /** Swallows the click a browser sends after a mouse drag, so a slide that
   * is a link or a button does not open under it. Optional to wire. */
  readonly onClickCapture: (event: ReactMouseEvent<HTMLElement>) => void;
}

function now(): number {
  return typeof performance === "object" ? performance.now() : Date.now();
}

/**
 * A drag that scrolls nothing by itself, a mouse's or a pen's, read at its
 * release and turned into at most one step by {@link swipeStep}. The speed is
 * the whole travel over the whole time. A finger is not read: the browser
 * scrolls the strip under it.
 *
 * @param slideWidthOf The width of one slide in the element that carries the
 *   handlers; `0` refuses the step.
 * @param onStep `1` for a drag to the left, `-1` for one to the right.
 */
export function useDragStep(
  slideWidthOf: (node: HTMLElement) => number,
  onStep: (step: -1 | 1, node: HTMLElement, slideWidth: number) => void
): DragStep {
  const start = useRef<{ x: number; y: number; at: number } | null>(null);
  const dragged = useRef(false);
  return useMemo(
    () => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>): void => {
        dragged.current = false;
        if (event.pointerType === "touch") return;
        start.current = { x: event.clientX, y: event.clientY, at: now() };
      },
      onPointerCancel: (): void => {
        start.current = null;
      },
      onPointerUp: (event: ReactPointerEvent<HTMLElement>): void => {
        const from = start.current;
        start.current = null;
        if (from === null) return;
        const node = event.currentTarget;
        const dx = event.clientX - from.x;
        dragged.current = Math.abs(dx) >= SWIPE_MIN_PX;
        const slideWidth = slideWidthOf(node);
        const velocity = Math.abs(dx) / Math.max(1, now() - from.at);
        const step = swipeStep(dx, event.clientY - from.y, slideWidth, velocity);
        if (step === 0 || slideWidth <= 0) return;
        onStep(step, node, slideWidth);
      },
      onClickCapture: (event: ReactMouseEvent<HTMLElement>): void => {
        // `detail` is 0 for a click made with the keyboard.
        if (!dragged.current || event.detail === 0) return;
        dragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    }),
    [slideWidthOf, onStep]
  );
}
