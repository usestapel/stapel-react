/** Depth buckets of a measured scroll extent, percent. */
export const SCROLL_BUCKETS: readonly number[] = [25, 50, 75, 100];
/** Idle time after the last scroll event that counts as "settled", ms. */
export const SCROLL_SETTLE_MS = 150;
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
  let reached = 0;
  let deepest = 0;
  let measure: () => number = () => 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  const settle = (): void => {
    timer = null;
    const extent = measure();
    if (extent <= 0) return;
    const fraction = extent - deepest <= Math.min(1, extent / 1000) ? 1 : deepest / extent;
    const bucket = scrollBucket(Math.min(1, fraction));
    if (bucket <= reached) return;
    reached = bucket;
    emit({ depth: reached, reached_end: reached === 100 });
  };
  return {
    observe(position, extent) {
      if (disposed) return;
      deepest = Math.max(deepest, position);
      measure = extent;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(settle, settleMs);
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
function verticalAxis(element: ScrollGeometry): boolean {
  return (
    element.scrollHeight - element.clientHeight >= element.scrollWidth - element.clientWidth
  );
}

/** The position along the scrolling axis, pixels. */
export function scrollPosition(element: ScrollGeometry): number {
  return verticalAxis(element) ? element.scrollTop : element.scrollLeft;
}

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
