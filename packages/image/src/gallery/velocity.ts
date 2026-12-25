import { SWIPE_VELOCITY_WINDOW_MS } from "./rules.js";

/** One position of the pointer, in time. */
export interface Sample {
  readonly x: number;
  readonly t: number;
}

/** When this event happened. The fallback is for a synthesised event. */
export function stampOf(event: { timeStamp: number }): number {
  const stamp = event.timeStamp;
  if (Number.isFinite(stamp) && stamp > 0) return stamp;
  return typeof performance === "object" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

/** Record a position, and forget the ones the speed window has passed. */
export function sample(samples: Sample[], x: number, t: number): void {
  samples.push({ x, t });
  // Drop the oldest only while the NEXT one is inside the window, so the trail
  // always spans at least one interval to divide by.
  while (samples.length > 2) {
    const second = samples[1];
    if (second === undefined || t - second.t <= SWIPE_VELOCITY_WINDOW_MS) break;
    samples.shift();
  }
}

/** The signed speed over the trail, in CSS pixels per millisecond. `0` without
 * a usable clock: an unknown speed is not a flick. */
export function velocityOf(samples: readonly Sample[]): number {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (first === undefined || last === undefined) return 0;
  const elapsed = last.t - first.t;
  if (elapsed <= 0) return 0;
  return (last.x - first.x) / elapsed;
}
