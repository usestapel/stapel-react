import { useMemo, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { swipeStep } from "./rules.js";

/** The handlers of {@link useDragStep}. */
export interface DragStep {
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerCancel: () => void;
}

function now(): number {
  return typeof performance === "object" ? performance.now() : Date.now();
}

/**
 * A drag that scrolls nothing by itself, a mouse's or a pen's, read at its
 * release and turned into at most one step by {@link swipeStep}. The speed is
 * the whole travel over the whole time. A finger is not read: the browser
 * scrolls the strip under it. `useImageCarousel` is the one whose strip follows
 * the mouse.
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
  return useMemo(
    () => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>): void => {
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
        const slideWidth = slideWidthOf(node);
        const velocity = Math.abs(dx) / Math.max(1, now() - from.at);
        const step = swipeStep(dx, event.clientY - from.y, slideWidth, velocity);
        if (step === 0 || slideWidth <= 0) return;
        onStep(step, node, slideWidth);
      },
    }),
    [slideWidthOf, onStep]
  );
}
