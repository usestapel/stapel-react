/** Depth buckets of a measured scroll extent, percent. */
export const SCROLL_BUCKETS: readonly number[] = [25, 50, 75, 100];
/** Idle time after the last scroll event that counts as "settled", ms. */
export const SCROLL_SETTLE_MS = 150;
/** Records per container per appearance, at most. */
export const SCROLL_MAX_EVENTS = 5;

/** What one settled scroll records. */
export interface ScrollSample {
  /** The deepest bucket reached since the container appeared, percent. */
  readonly depth: number;
  /** Whether the end of the extent was reached. */
  readonly reached_end: boolean;
}

export interface ScrollSampler {
  /** Report the current position as a fraction (0..1) of the scroll extent. */
  observe(fraction: number): void;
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
 * settles AND a deeper bucket was reached since the sampler was created, at
 * most {@link SCROLL_MAX_EVENTS} per sampler. A second pass over buckets
 * already reached emits nothing.
 */
export function createScrollSampler(
  emit: (sample: ScrollSample) => void,
  settleMs: number = SCROLL_SETTLE_MS
): ScrollSampler {
  let reached = 0;
  let pending = 0;
  let emitted = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const settle = (): void => {
    timer = null;
    if (pending <= reached || emitted >= SCROLL_MAX_EVENTS) return;
    reached = pending;
    emitted += 1;
    emit({ depth: reached, reached_end: reached === 100 });
  };
  return {
    observe(fraction) {
      if (emitted >= SCROLL_MAX_EVENTS) return;
      pending = Math.max(pending, scrollBucket(fraction));
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(settle, settleMs);
    },
    dispose() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      emitted = SCROLL_MAX_EVENTS;
    },
  };
}

/**
 * The scrolled fraction of an element's larger axis: 0..1, exactly 1 within a
 * pixel of the end, 0 when the element does not scroll.
 */
export function scrollFraction(element: {
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly scrollLeft: number;
  readonly scrollWidth: number;
  readonly clientWidth: number;
}): number {
  const axis = (position: number, size: number, viewport: number): number => {
    const extent = size - viewport;
    if (extent <= 0) return 0;
    if (extent - position <= 1) return 1;
    return Math.max(0, position / extent);
  };
  return Math.max(
    axis(element.scrollTop, element.scrollHeight, element.clientHeight),
    axis(element.scrollLeft, element.scrollWidth, element.clientWidth)
  );
}
