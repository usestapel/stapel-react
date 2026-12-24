/**
 * The box round the trail: keeps its end — the current crumb — in view, brings
 * a focused crumb into view, and marks the edges that hide crumbs. Above the
 * breakpoint nothing overflows and all three are no-ops.
 */
import { useLayoutEffect, useRef } from "react";
import type { FocusEvent, ReactElement, ReactNode } from "react";
import { CRUMBS_CLASS } from "./crumbsRow.js";

export function CrumbsScroller(props: {
  /** Changes when the trail does. */
  readonly trail: string;
  readonly children: ReactNode;
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = ref.current;
    const nav = box?.querySelector("nav");
    const list = nav?.querySelector("ol");
    if (!box || !nav || !list) return;
    const items = [...list.children];
    const mark = (): void => {
      const outer = list.getBoundingClientRect();
      const boxes = items.map((item) => item.getBoundingClientRect());
      box.toggleAttribute("data-fade-left", boxes.some((b) => b.left < outer.left - 1));
      box.toggleAttribute("data-fade-right", boxes.some((b) => b.right > outer.right + 1));
    };
    const pin = (): void => {
      // A right-to-left scroller counts from zero downwards.
      const sign = getComputedStyle(list).direction === "rtl" ? -1 : 1;
      list.scrollLeft = sign * list.scrollWidth;
      mark();
    };
    pin();
    list.addEventListener("scroll", mark, { passive: true });
    // Fonts and the window change widths after the first paint. A reader who
    // is on a crumb keeps their place.
    const resized =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (nav.contains(document.activeElement)) mark();
            else pin();
          });
    for (const observed of [list, ...items]) resized?.observe(observed);
    return () => {
      resized?.disconnect();
      list.removeEventListener("scroll", mark);
    };
  }, [props.trail]);

  const reveal = (event: FocusEvent): void => {
    event.target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };

  return (
    <div ref={ref} className={CRUMBS_CLASS} onFocus={reveal}>
      {props.children}
    </div>
  );
}
