/** Depth buckets of a measured scroll extent, percent. */
export const SCROLL_BUCKETS: readonly number[] = [25, 50, 75, 100];
/** Idle time after the last scroll event that counts as "settled", ms. */
export const SCROLL_SETTLE_MS = 150;
/**
 * The longest momentum (fling) after the person's last input that still
 * counts as theirs, ms: scrolling keeps the mark open only this long after
 * the last wheel, touch, key or scrollbar release.
 */
export const SCROLL_FLING_MAX_MS = 1500;
/**
 * The canon's cap on records per container per appearance (§2.4). A percent
 * sampler records each bucket at most once, so it stays at
 * `SCROLL_BUCKETS.length` (4), under this cap by construction; the cap binds
 * only for item-bucket samplers (lazy lists, stapel-kmp).
 */
export const SCROLL_MAX_EVENTS = 5;

/** What one settled scroll records. */
export interface ScrollSample {
  /** The deepest bucket reached since the container appeared, percent. */
  readonly depth: number;
  /** Whether the end of the extent was reached. */
  readonly reached_end: boolean;
}

export interface ScrollSampler {
  /**
   * Report a scroll position. `extent` is read when the scroll settles, so
   * content that grew meanwhile (lazy loading) is measured as it is then.
   * Positions are in any unit consistent with `extent` (pixels, or a 0..1
   * fraction with `extent` 1).
   */
  observe(position: number, extent: () => number): void;
  /**
   * A position the person did not scroll to (the app scrolled, content moved
   * it): it becomes the baseline, never a record. A bucket it reaches is
   * recorded only once the person scrolls back above it and down into it
   * again.
   */
  rebase(position: number, extent: number): void;
  /** Cancel a pending settle; nothing more is emitted. */
  dispose(): void;
}

/** The deepest bucket a fraction of the extent reaches, or 0 below the first. */
export function scrollBucket(fraction: number): number {
  let reached = 0;
  for (const bucket of SCROLL_BUCKETS) {
    if (fraction * 100 >= bucket) reached = bucket;
  }
  return reached;
}

/**
 * Scroll sampling (interaction canon §2.4): one emission when scrolling
 * settles AND a deeper bucket was reached since the sampler was created. The
 * deepest position seen before the settle counts, measured against the
 * extent at settle time. A second pass over buckets already reached emits
 * nothing. One sampler = one appearance of one container.
 */
export function createScrollSampler(
  emit: (sample: ScrollSample) => void,
  settleMs: number = SCROLL_SETTLE_MS
): ScrollSampler {
  /** Buckets at or above this are not recorded: the deepest recorded, or a baseline. */
  let reached = 0;
  /** The deepest bucket the person's scrolling recorded. */
  let recorded = 0;
  let deepest = 0;
  let measure: () => number = () => 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  /** The bucket of `position`; within a pixel (or 1/1000) of the end is the end. */
  const bucketAt = (position: number, extent: number): number =>
    extent <= 0
      ? 0
      : scrollBucket(extent - position <= Math.min(1, extent / 1000) ? 1 : Math.min(1, position / extent));
  const settle = (): void => {
    timer = null;
    const bucket = bucketAt(deepest, measure());
    if (bucket <= reached) return;
    reached = recorded = bucket;
    emit({ depth: reached, reached_end: reached === 100 });
  };
  return {
    observe(position, extent) {
      if (disposed) return;
      // The person went back above a baseline: it no longer holds the buckets below.
      const here = bucketAt(position, extent());
      if (here < reached && reached > recorded) {
        reached = Math.max(recorded, here);
        deepest = position;
      }
      deepest = Math.max(deepest, position);
      measure = extent;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(settle, settleMs);
    },
    rebase(position, extent) {
      // The person's scroll ends where the app takes over: settle it first.
      if (timer !== null) {
        clearTimeout(timer);
        settle();
      }
      reached = Math.max(reached, bucketAt(position, extent));
    },
    dispose() {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}

/** The scroll geometry the samplers read. */
export interface ScrollGeometry {
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly scrollLeft: number;
  readonly scrollWidth: number;
  readonly clientWidth: number;
}

/** The scrolling axis of an element: the one with the larger extent. */
export function verticalAxis(element: ScrollGeometry): boolean {
  return (
    element.scrollHeight - element.clientHeight >= element.scrollWidth - element.clientWidth
  );
}

/** Where depth is measured from: the start (a feed) or the end (a chat thread pinned to the bottom). */
export type ScrollAnchor = "start" | "end";

/**
 * The position along the scrolling axis, pixels from the anchor: from the
 * start by default, from the end with `anchor: "end"`.
 */
export function scrollPosition(element: ScrollGeometry, anchor: ScrollAnchor = "start"): number {
  const position = verticalAxis(element) ? element.scrollTop : element.scrollLeft;
  return anchor === "end" ? Math.max(0, scrollExtent(element) - position) : position;
}

/** Keys that scroll a focused container, per axis (the KMP seam's set). */
const SCROLL_KEYS = {
  y: ["PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End", " "],
  x: ["PageUp", "PageDown", "ArrowLeft", "ArrowRight", "Home", "End"],
};

/** Movement past which a touch gesture has an axis, CSS pixels. */
const TOUCH_SLOP = 8;

interface Point {
  readonly clientX: number;
  readonly clientY: number;
}

/** The input events {@link createUserScroll} reads (DOM and React events fit). */
export interface UserScrollEvents {
  wheel(event: { readonly deltaX: number; readonly deltaY: number }, vertical: boolean): void;
  touchStart(event: { readonly touches: ArrayLike<Point> }): void;
  touchMove(event: { readonly touches: ArrayLike<Point> }, vertical: boolean): void;
  touchEnd(): void;
  key(event: { readonly key: string; readonly target: unknown }, vertical: boolean): void;
  /** A press on the scrolling element itself: its scrollbar. */
  press(): void;
  /** On each scroll: whether the person moved it. A true answer keeps the window open. */
  moved(): boolean;
}

/** Is the target a field that takes the key itself (a caret, not a scroll)? */
function editable(target: unknown): boolean {
  const el = target as { isContentEditable?: boolean; tagName?: string } | null;
  return el?.isContentEditable === true || el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.tagName === "SELECT";
}

/**
 * Tells the person's scroll from the app's (the canon's scroll rule, as the
 * KMP seam does it): a wheel or trackpad movement with a component along the
 * axis, a touch gesture whose first movement past the slop is along the axis
 * (decided once per gesture: a sideways swipe is not this container's
 * scroll), a key that scrolls the axis outside a text field, a press on the
 * scrollbar. The mark lasts one settle window and every scroll inside it
 * extends it (momentum after the finger lifts), up to
 * {@link SCROLL_FLING_MAX_MS} after the last input; a scroll outside it (the
 * app pinned a thread to the bottom, restored a position, animated a long
 * way, content shrank) is not the person's.
 */
export function createUserScroll(settleMs: number = SCROLL_SETTLE_MS): UserScrollEvents {
  let until = -Infinity;
  /** The time of the person's last input. */
  let input = -Infinity;
  let start: Point | null = null;
  let along: boolean | null = null;
  let pressed = false;
  const arm = (): void => {
    input = Date.now();
    until = input + settleMs;
  };
  const release = (event?: { readonly buttons?: number; readonly type?: string }): void => {
    if (event?.type === "pointermove" && event.buttons !== 0) return;
    pressed = false;
    arm();
    for (const type of RELEASE) removeEventListener(type, release, true);
  };
  return {
    wheel(event, vertical) {
      if ((vertical ? event.deltaY : event.deltaX) !== 0 || (!vertical && event.deltaY !== 0)) arm();
    },
    touchStart(event) {
      start = event.touches[0] ?? null;
      along = null;
    },
    touchMove(event, vertical) {
      const at = event.touches[0];
      if (start === null || at === undefined) return;
      if (along === null) {
        const dx = Math.abs(at.clientX - start.clientX);
        const dy = Math.abs(at.clientY - start.clientY);
        if ((vertical ? dy : dx) > TOUCH_SLOP) along = true;
        else if ((vertical ? dx : dy) > TOUCH_SLOP) along = false;
      }
      if (along === true) arm();
    },
    touchEnd() {
      if (along === true) arm();
      start = null;
      along = null;
    },
    key(event, vertical) {
      if (!editable(event.target) && SCROLL_KEYS[vertical ? "y" : "x"].includes(event.key)) arm();
    },
    press() {
      if (pressed || typeof addEventListener !== "function") return;
      pressed = true;
      // Some browsers never deliver the release of a scrollbar drag: the next
      // pointer move without a button ends it too.
      for (const type of RELEASE) addEventListener(type, release, true);
    },
    moved() {
      const now = Date.now();
      const user = pressed || along === true || now <= until;
      if (user) until = Math.min(now + settleMs, input + SCROLL_FLING_MAX_MS);
      return user;
    },
  };
}

const RELEASE = ["pointerup", "pointercancel", "pointermove"] as const;

/**
 * The scrollable extent along the scrolling axis, pixels; within a pixel of
 * the end counts as the end. 0 when the element does not scroll.
 */
export function scrollExtent(element: ScrollGeometry): number {
  const extent = verticalAxis(element)
    ? element.scrollHeight - element.clientHeight
    : element.scrollWidth - element.clientWidth;
  return Math.max(0, extent);
}
