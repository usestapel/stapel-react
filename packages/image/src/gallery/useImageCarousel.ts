/**
 * The carousel's position and its mouse drag. A pressed mouse drags the strip
 * one to one, and at the release the strip settles on a photograph
 * ({@link settleIndex}). A finger and a pen are the browser's: it scrolls the
 * strip under them and the strip's own snap settles it.
 *
 * What is reported: an animated move, once, with its target as it starts; a
 * drag from rest, every photograph that becomes the nearest; a drag that takes
 * over an animated move, nothing until it ends, and then the target it settles
 * on. So the strip lagging behind quick flicks is never reported as a step back.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  DragEvent as ReactDragEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from "react";
import {
  DRAG_SLOP_PX,
  isRtl,
  nearestPhotoIndex,
  prefersReducedMotion,
  settleIndex,
  stripOf,
} from "./rules.js";
import { clampIndex, useIndexReport } from "./useIndexReport.js";
import { sample, stampOf, velocityOf } from "./velocity.js";
import type { Sample } from "./velocity.js";

export interface ImageCarouselOptions {
  /** Drag the strip with a mouse. Default `true`. */
  readonly mouseDrag?: boolean;
  /** The slide to show; see `ImagePagerOptions.index`. */
  readonly index?: number | undefined;
  /** Called with the 0-based index when the photograph on screen changes, or
   * with the target of an animated move as it starts. A drag that takes over
   * such a move reports nothing until its release. */
  readonly onIndexChange?: ((index: number) => void) | undefined;
}

/** The handlers of the mouse drag. */
export interface ImageCarouselGesture {
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  /** Swallows the click a browser sends after a drag. */
  readonly onClickCapture: (event: ReactMouseEvent<HTMLElement>) => void;
  /** A native drag (a link, a selection) would cancel the pointer. */
  readonly onDragStart: (event: ReactDragEvent<HTMLElement>) => void;
}

/** What a carousel's box is given. Spread `gesture` onto it. */
export interface ImageCarouselBag {
  readonly ref: RefObject<HTMLDivElement | null>;
  /** The photograph on screen, 0-based. */
  readonly active: number;
  /** Wire to `<SkinCarousel onSlideChange>`. */
  readonly onSlideChange: (index: number) => void;
  /** Empty for one photograph and for `mouseDrag: false`. */
  readonly gesture: ImageCarouselGesture | Record<string, never>;
}

/** The longest the strip is left without its snap after a move. */
const SETTLE_MAX_MS = 1000;

const EDITABLE = "input,textarea,select,[contenteditable]";

/** The scroll offset each slide rests at. The last ones share the end of the
 * strip when it is reached before their leading edge is. */
function restsOf(strip: HTMLElement, rtl: boolean): number[] {
  const edge = rtl ? "right" : "left";
  const origin = strip.getBoundingClientRect()[edge] - strip.scrollLeft;
  const end = Math.max(0, strip.scrollWidth - strip.clientWidth);
  return [...strip.children].map((slide) => {
    const left = slide.getBoundingClientRect()[edge] - origin;
    return rtl ? Math.max(-end, Math.min(0, left)) : Math.min(end, Math.max(0, left));
  });
}

export function useImageCarousel(
  count: number,
  options: ImageCarouselOptions = {}
): ImageCarouselBag {
  const { mouseDrag = true, index, onIndexChange } = options;
  const ref = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(0);
  /** The photograph on screen, or the one a move is on its way to. */
  const at = useRef(0);
  const placed = useRef(false);
  /** Set while a move animates; the call puts the strip's snap back. */
  const settling = useRef<(() => void) | null>(null);
  /** Set while the mouse is pressed; the call forgets the press. */
  const release = useRef<(() => void) | null>(null);
  const dragging = useRef(false);
  const dragged = useRef(false);
  /** Set during a drag that took over an animated move: `active` stays at that
   * move's target, which the strip has not reached. */
  const held = useRef(false);
  const many = count > 1;

  const show = useCallback((next: number): void => {
    at.current = next;
    setActive(next);
  }, []);
  const onSlideChange = useCallback(
    (next: number): void => {
      // An animated move is reported once, at its target, and the target stands
      // until a drag that took the move over is released.
      if (settling.current === null && !held.current) show(next);
    },
    [show]
  );
  useIndexReport(active, onIndexChange);

  /**
   * Scroll to a slide with the snap off, and put the snap back once the strip
   * is there: a snap that comes back halfway jumps to the nearest slide.
   */
  const moveTo = useCallback(
    (strip: HTMLElement, next: number, behavior: ScrollBehavior): void => {
      settling.current?.();
      // Before anything is measured: a layout with the snap on moves the strip.
      strip.style.scrollSnapType = "none";
      strip.style.scrollBehavior = "auto";
      const left = restsOf(strip, isRtl(strip))[next] ?? 0;
      const until = performance.now() + SETTLE_MAX_MS;
      let frame = 0;
      const restore = (): void => {
        cancelAnimationFrame(frame);
        settling.current = null;
        strip.style.scrollSnapType = "";
        strip.style.scrollBehavior = "";
      };
      const check = (): void => {
        const there = Math.abs(strip.scrollLeft - left) <= 1;
        if (!there && performance.now() < until) {
          frame = requestAnimationFrame(check);
          return;
        }
        restore();
        // Stopped on the way, by a wheel or a finger: say where it is.
        if (!there) show(nearestPhotoIndex(strip));
      };
      settling.current = restore;
      show(next);
      strip.scrollTo?.({ left, behavior });
      frame = requestAnimationFrame(check);
    },
    [show]
  );

  useEffect(() => {
    const strip = ref.current === null ? null : stripOf(ref.current);
    if (strip === null || !many) return;
    const first = !placed.current;
    placed.current = true;
    // The person's drag wins over a request made during it.
    if (index === undefined || dragging.current) return;
    const next = clampIndex(index, count);
    if (next === at.current) return;
    moveTo(strip, next, first || prefersReducedMotion() ? "instant" : "smooth");
  }, [index, count, many, moveTo]);

  useEffect(
    () => () => {
      release.current?.();
      settling.current?.();
    },
    []
  );

  const gesture = useMemo<ImageCarouselGesture>(
    () => ({
      onPointerDown: (event): void => {
        dragged.current = false;
        release.current?.();
        const box = event.currentTarget;
        const strip = stripOf(box);
        if (event.pointerType !== "mouse" || event.button !== 0 || strip === null) return;
        if (event.target instanceof Element && event.target.closest(EDITABLE) !== null) return;

        const pointer = event.pointerId;
        const from = event.clientX;
        const start = at.current;
        const samples: Sample[] = [{ x: from, t: stampOf(event) }];
        let origin: number | null = null;

        const forget = (): void => {
          release.current = null;
          dragging.current = held.current = false;
          page.removeEventListener("pointermove", onMove);
          page.removeEventListener("pointerup", onUp);
          page.removeEventListener("pointercancel", onCancel);
          page.removeEventListener("selectstart", onSelect);
        };
        const settle = (next: number): void => {
          moveTo(strip, next, prefersReducedMotion() ? "instant" : "smooth");
        };
        const follow = (x: number): void => {
          if (origin === null) {
            if (Math.abs(x - from) < DRAG_SLOP_PX) return;
            // Taken here and not at the press: a captured press sends its click
            // to the box, and a slide's link would never open.
            try {
              box.setPointerCapture?.(pointer);
            } catch {
              // A pointer that is gone already: the page listeners carry on.
            }
            held.current = settling.current !== null;
            settling.current?.();
            strip.style.scrollSnapType = "none";
            strip.style.scrollBehavior = "auto";
            origin = strip.scrollLeft;
            dragging.current = true;
            dragged.current = true;
          }
          // The browser clamps the offset at both ends.
          strip.scrollLeft = origin - (x - from);
        };
        const onUp = (up: PointerEvent): void => {
          if (up.pointerId !== pointer) return;
          sample(samples, up.clientX, stampOf(up));
          follow(up.clientX);
          forget();
          if (origin === null) return;
          const rtl = isRtl(strip);
          const forward = rtl ? -1 : 1;
          settle(
            settleIndex(
              restsOf(strip, rtl).map((rest) => rest * forward),
              strip.scrollLeft * forward,
              -velocityOf(samples) * forward,
              (from - up.clientX) * forward,
              start
            )
          );
        };
        const onMove = (move: PointerEvent): void => {
          if (move.pointerId !== pointer) return;
          // The button went up where no event could say so.
          if ((move.buttons & 1) === 0) {
            onUp(move);
            return;
          }
          sample(samples, move.clientX, stampOf(move));
          follow(move.clientX);
        };
        const onCancel = (cancel: PointerEvent): void => {
          if (cancel.pointerId !== pointer) return;
          forget();
          if (origin !== null) settle(start);
        };
        const onSelect = (select: Event): void => {
          select.preventDefault();
        };
        // On the page and not on the box: a quick mouse can leave the box
        // before it has moved far enough to be captured.
        const page = box.ownerDocument;
        page.addEventListener("pointermove", onMove);
        page.addEventListener("pointerup", onUp);
        page.addEventListener("pointercancel", onCancel);
        page.addEventListener("selectstart", onSelect);
        release.current = (): void => {
          const late = held.current;
          forget();
          if (origin === null) return;
          strip.style.scrollSnapType = "";
          strip.style.scrollBehavior = "";
          // No settle follows that would say where the strip is.
          if (late) show(nearestPhotoIndex(strip));
        };
      },
      onClickCapture: (event): void => {
        // `detail` is 0 for a click made with the keyboard.
        if (!dragged.current || event.detail === 0) return;
        dragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
      onDragStart: (event): void => {
        event.preventDefault();
      },
    }),
    [moveTo, show]
  );

  return { ref, active, onSlideChange, gesture: many && mouseDrag ? gesture : {} };
}
