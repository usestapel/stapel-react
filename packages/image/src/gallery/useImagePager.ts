/**
 * The pager's gestures: hover zones for a mouse, a swipe for a pen that does
 * not pan. A FINGER is the browser's: the strip is a native scroll-snap
 * container, and two movers on one strip fight each other, so no handler here
 * reads a `touch` pointer.
 *
 * Every gesture works by SCROLLING the strip inside the box, so what a
 * keyboard reaches, what a screen reader reads and what the dots say are the
 * strip's own.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import {
  SWIPE_AXIS_RATIO,
  SWIPE_MIN_PX,
  isRtl,
  measureSlideWidth,
  prefersReducedMotion,
  segmentIndex,
  showSlide,
  swipeStep,
} from "./rules.js";
import { sample, stampOf, velocityOf } from "./velocity.js";
import type { Sample } from "./velocity.js";
import { useFinePointer } from "./useFinePointer.js";
import { clampIndex, useIndexReport } from "./useIndexReport.js";

export interface ImagePagerOptions {
  /** Change the photograph as a mouse crosses the box. Default `true`. */
  readonly hoverScrub?: boolean;
  /**
   * The slide to show. A CHANGE of this value moves the strip; the person can
   * move it on from there, and `onIndexChange` says where it went.
   */
  readonly index?: number | undefined;
  /** Called with the 0-based index when the photograph on screen changes. */
  readonly onIndexChange?: ((index: number) => void) | undefined;
  /**
   * Read the gestures by reading order in a right-to-left box: the first zone
   * is the right one, and a drag to the right goes forward. Default `true`;
   * `false` counts from the left in either direction.
   */
  readonly mirrorRtl?: boolean;
  /**
   * Report an animated move once, at its target, and make it a jump under
   * `prefers-reduced-motion`. Default `false`: the photographs passed on the
   * way are reported too, and every move is a smooth scroll.
   */
  readonly settledMoves?: boolean;
}

/** The longest an animated move holds back the strip's reports. */
const MOVE_MAX_MS = 1000;

/** The handlers and the box reference a pager hands its box. */
export interface ImagePagerBag {
  readonly ref: RefObject<HTMLDivElement | null>;
  /** The photograph on screen, 0-based. */
  readonly active: number;
  /**
   * Where the STRIP says it is; wire to `<SkinCarousel onSlideChange>`. An
   * index that arrives this way is recorded and never scrolled to: it is where
   * a native scroll left the strip.
   */
  readonly onSlideChange: (index: number) => void;
  /** True while a mouse is scrubbing: the strip must not animate then. */
  readonly scrubbing: boolean;
  readonly onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onPointerLeave: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

/** The drag in progress. */
interface Drag {
  readonly x: number;
  readonly y: number;
  /** One slide's width, measured once at the press. */
  readonly width: number;
  /** The recent trail, newest last; see `SWIPE_VELOCITY_WINDOW_MS`. */
  samples: Sample[];
  /** Has this gesture spent its one photograph. */
  committed: boolean;
  /** Has it declared horizontal intent: the only kind of refused gesture that
   * is worth snapping back from. */
  crossed: boolean;
}

/**
 * The pager gestures for a box holding `count` photographs. With one
 * photograph every handler returns immediately.
 */
export function useImagePager(count: number, options: ImagePagerOptions = {}): ImagePagerBag {
  const { hoverScrub = true, index, onIndexChange, mirrorRtl = true, settledMoves = false } = options;
  const ref = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const drag = useRef<Drag | null>(null);
  /**
   * The index this hook asked for. `active` has two sources: the gestures
   * here, and the strip reporting where a native scroll left it. Only the
   * first may drive the strip; honouring the second would scroll it back under
   * the finger. A request is recorded here, the effect honours exactly that
   * one and clears it.
   */
  const requested = useRef<number | null>(null);
  /** Whether the strip has been laid out with its first `index`; until then a
   * move is a jump and not an animation. */
  const placed = useRef(false);
  const jump = useRef(false);
  const fine = useFinePointer();
  const many = count > 1;

  const mirrored = useCallback(
    (): boolean => mirrorRtl && ref.current !== null && isRtl(ref.current),
    [mirrorRtl]
  );

  const request = useCallback((next: number | ((current: number) => number)): void => {
    setActive((current) => {
      const value = typeof next === "function" ? next(current) : next;
      requested.current = value;
      return value;
    });
  }, []);

  /** The animated move under way, and the last place the strip reported in it. */
  const move = useRef<{ target: number; at: number | null; timer: number } | null>(null);
  const endMove = useCallback((): void => {
    const current = move.current;
    if (current === null) return;
    move.current = null;
    window.clearTimeout(current.timer);
    if (current.at !== null && current.at !== current.target) setActive(current.at);
  }, []);
  useEffect(
    () => () => {
      window.clearTimeout(move.current?.timer);
      move.current = null;
    },
    []
  );

  const onSlideChange = useCallback(
    (next: number): void => {
      if (move.current === null) {
        setActive(next);
        return;
      }
      move.current.at = next;
      if (next === move.current.target) endMove();
    },
    [endMove]
  );

  useIndexReport(active, onIndexChange);

  useEffect(() => {
    if (!many) return;
    const first = !placed.current;
    placed.current = true;
    if (index === undefined) return;
    const next = clampIndex(index, count);
    setActive((current) => {
      // Already there: no request is left standing for a later scroll to meet.
      if (current !== next) {
        requested.current = next;
        jump.current = first;
      }
      return next;
    });
  }, [index, count, many]);

  // The one place the strip is driven, and only for a move this hook asked for.
  useEffect(() => {
    const box = ref.current;
    if (box === null || !many) return;
    if (requested.current !== active) return;
    requested.current = null;
    const still = jump.current || (settledMoves && prefersReducedMotion());
    const behavior = still ? "instant" : scrubbing ? "auto" : "smooth";
    jump.current = false;
    if (settledMoves) {
      window.clearTimeout(move.current?.timer);
      move.current =
        behavior === "smooth"
          ? { target: active, at: null, timer: window.setTimeout(endMove, MOVE_MAX_MS) }
          : null;
    }
    showSlide(box, active, behavior, mirrored());
  }, [active, scrubbing, many, mirrored, settledMoves, endMove]);

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (!many) return;
      if (event.pointerType === "mouse") {
        if (!fine || !hoverScrub) return;
        const box = ref.current;
        if (box === null) return;
        const rect = box.getBoundingClientRect();
        setScrubbing(true);
        const zone = segmentIndex(event.clientX - rect.left, rect.width, count);
        request(mirrored() ? count - 1 - zone : zone);
        return;
      }
      const current = drag.current;
      if (current === null) return;
      sample(current.samples, event.clientX, stampOf(event));
      // One photograph per gesture.
      if (current.committed) return;
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy) * SWIPE_AXIS_RATIO) {
        current.crossed = true;
      }
      const step = swipeStep(dx, dy, current.width, Math.abs(velocityOf(current.samples)));
      if (step === 0) return;
      current.committed = true;
      setScrubbing(false);
      const forward = mirrored() ? -step : step;
      request((at) => clampIndex(at + forward, count));
    },
    [count, fine, hoverScrub, many, mirrored, request]
  );

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      // A press takes the strip over from an animated move.
      endMove();
      if (!many || event.pointerType === "mouse" || event.pointerType === "touch") return;
      const box = ref.current;
      drag.current = {
        x: event.clientX,
        y: event.clientY,
        width: box === null ? 0 : measureSlideWidth(box),
        samples: [{ x: event.clientX, t: stampOf(event) }],
        committed: false,
        crossed: false,
      };
    },
    [endMove, many]
  );

  /**
   * A gesture that earned its photograph took it mid-drag. What is left here is
   * the REFUSED one: it went sideways far enough to be read as a swipe and
   * stopped short, so the strip goes back to the photograph it was showing. A
   * release with no drag behind it touches nothing: `pointerup` also arrives
   * after a native scroll.
   */
  const endDrag = useCallback((): void => {
    const current = drag.current;
    drag.current = null;
    if (current === null || !many) return;
    if (current.committed || !current.crossed) return;
    const box = ref.current;
    if (box === null) return;
    showSlide(box, active, "smooth", mirrored());
  }, [active, many, mirrored]);

  const onPointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      drag.current = null;
      if (!many) return;
      // The rewind is a hover rule: a hover is a look and leaves the box as it
      // was, a swipe is a choice and stays. `pointerleave` also fires for a
      // finger the moment it is lifted.
      if (event.pointerType !== "mouse" || !hoverScrub) return;
      setScrubbing(false);
      request(0);
    },
    [hoverScrub, many, request]
  );

  return {
    ref,
    active,
    scrubbing,
    onSlideChange,
    onPointerMove,
    onPointerDown,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onPointerLeave,
  };
}
