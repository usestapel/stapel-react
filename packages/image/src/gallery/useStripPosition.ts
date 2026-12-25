import { useCallback, useEffect, useRef, useState } from "react";
import { nearestPhotoIndex } from "./rules.js";

export interface StripPosition {
  /** The photograph on screen, 0-based. */
  readonly active: number;
  /** Attach to the scrolling box; its children are the slides. */
  readonly ref: (node: HTMLElement | null) => (() => void) | undefined;
}

/**
 * Which photograph a scrolling strip is showing, read off the strip itself:
 * for a host that draws its own strip. `<SkinCarousel onSlideChange>` measures
 * the same for the strips it draws.
 *
 * The trigger is the strip's `scroll` event, one measurement per animation
 * frame, and a render only when the answer changes. `enabled: false` attaches
 * nothing and answers 0.
 */
export function useStripPosition(enabled: boolean): StripPosition {
  const [active, setActive] = useState(0);
  const frame = useRef<number | null>(null);
  useEffect(() => {
    if (!enabled) setActive(0);
  }, [enabled]);
  const ref = useCallback(
    (node: HTMLElement | null): (() => void) | undefined => {
      if (node === null || !enabled) return undefined;
      const read = (): void => {
        frame.current = null;
        setActive(nearestPhotoIndex(node));
      };
      const onScroll = (): void => {
        if (frame.current !== null) return;
        // A throttle that cannot be scheduled is no reason to stop reporting.
        if (typeof requestAnimationFrame !== "function") {
          read();
          return;
        }
        frame.current = requestAnimationFrame(read);
      };
      // A strip can mount already scrolled (a restored position).
      read();
      node.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        node.removeEventListener("scroll", onScroll);
        if (frame.current !== null && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(frame.current);
        }
        frame.current = null;
      };
    },
    [enabled]
  );
  return { active, ref };
}
