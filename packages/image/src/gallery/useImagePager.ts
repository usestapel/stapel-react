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
import { useCallback, useEffect, useReducer, useRef } from "react";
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
 * What is on screen, and the moves this hook asked the strip for. `active` has
 * two sources, the gestures here and the strip reporting where a scroll left
 * it, and only the first may drive the strip: honouring the second would
 * scroll it back under the finger.
 */
interface Shown {
  readonly active: number;
  readonly scrubbing: boolean;
  /** The number of the last move asked for. */
  readonly ask: number;
  /** Make that move without an animation. */
  readonly jump: boolean;
}

type ShownAction =
  | {
      readonly type: "ask";
      readonly to: (active: number) => number;
      readonly scrubbing?: boolean;
      readonly jump?: boolean;
    }
  | {
      readonly type: "report";
      readonly at: number;
      /** The last move the strip had been given when it was measured. */
      readonly done: number;
    };

function shownReducer(state: Shown, action: ShownAction): Shown {
  if (action.type === "report") {
    // The strip was measured before the move asked for since: a mouse that
    // crosses two zones in two frames is a zone ahead of the strip's report.
    if (action.done !== state.ask || action.at === state.active) return state;
    return { ...state, active: action.at };
  }
  const active = action.to(state.active);
  const scrubbing = action.scrubbing ?? state.scrubbing;
  if (active === state.active && scrubbing === state.scrubbing) return state;
  return { active, scrubbing, ask: state.ask + 1, jump: action.jump ?? false };
}

/**
 * The pager gestures for a box holding `count` photographs. With one
 * photograph every handler returns immediately.
 */
export function useImagePager(count: number, options: ImagePagerOptions = {}): ImagePagerBag {
  const { hoverScrub = true, index, onIndexChange, mirrorRtl = true, settledMoves = false } = options;
  const ref = useRef<HTMLDivElement | null>(null);
  const [{ active, scrubbing, ask, jump }, dispatch] = useReducer(shownReducer, {
    active: 0,
    scrubbing: false,
    ask: 0,
    jump: false,
  });
  /** The last move the strip was given. */
  const done = useRef(0);
  const drag = useRef<Drag | null>(null);
  /** Whether the strip has been laid out with its first `index`; until then a
   * move is a jump and not an animation. */
  const placed = useRef(false);
  const fine = useFinePointer();
  const many = count > 1;

  const mirrored = useCallback(
    (): boolean => mirrorRtl && ref.current !== null && isRtl(ref.current),
    [mirrorRtl]
  );

  const report = useCallback((at: number): void => {
    dispatch({ type: "report", at, done: done.current });
  }, []);

  /** The animated move under way, and the last place the strip reported in it. */
  const move = useRef<{ target: number; at: number | null; timer: number } | null>(null);
  const endMove = useCallback((): void => {
    const current = move.current;
    if (current === null) return;
    move.current = null;
    window.clearTimeout(current.timer);
    if (current.at !== null && current.at !== current.target) report(current.at);
  }, [report]);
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
        report(next);
        return;
      }
      move.current.at = next;
      if (next === move.current.target) endMove();
    },
    [endMove, report]
  );

  useIndexReport(active, onIndexChange);

  useEffect(() => {
    if (!many) return;
    const first = !placed.current;
    placed.current = true;
    if (index === undefined) return;
    const next = clampIndex(index, count);
    dispatch({ type: "ask", to: () => next, jump: first });
  }, [index, count, many]);

  // The one place the strip is driven, and only for a move this hook asked for.
  useEffect(() => {
    if (done.current === ask) return;
    done.current = ask;
    const box = ref.current;
    if (box === null || !many) return;
    const still = jump || (settledMoves && prefersReducedMotion());
    const behavior = still ? "instant" : scrubbing ? "auto" : "smooth";
    if (settledMoves) {
      window.clearTimeout(move.current?.timer);
      move.current =
        behavior === "smooth"
          ? { target: active, at: null, timer: window.setTimeout(endMove, MOVE_MAX_MS) }
          : null;
    }
    showSlide(box, active, behavior, mirrored());
  }, [active, ask, jump, scrubbing, many, mirrored, settledMoves, endMove]);

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (!many) return;
      if (event.pointerType === "mouse") {
        if (!fine || !hoverScrub) return;
        const box = ref.current;
        if (box === null) return;
        const rect = box.getBoundingClientRect();
        const zone = segmentIndex(event.clientX - rect.left, rect.width, count);
        const to = mirrored() ? count - 1 - zone : zone;
        dispatch({ type: "ask", to: () => to, scrubbing: true });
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
      const forward = mirrored() ? -step : step;
      dispatch({ type: "ask", to: (at) => clampIndex(at + forward, count), scrubbing: false });
    },
    [count, fine, hoverScrub, many, mirrored]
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
      dispatch({ type: "ask", to: () => 0, scrubbing: false });
    },
    [hoverScrub, many]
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
