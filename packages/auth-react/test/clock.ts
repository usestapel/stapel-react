/**
 * A clock that only the test moves, for what is counted in seconds: the pauses
 * between reads that fail. The mocked network answers in real time meanwhile,
 * so a slow machine takes longer over a test and nothing on its clock moves.
 */
import { act } from "@testing-library/react";
import { vi } from "vitest";

const realNow = performance.now.bind(performance);
/** Real time a condition may take to come true before `until` gives up. */
const PATIENCE_MS = 20_000;

/** The pauses at their middle length, without the spread; every value differs, as ids are made of them. */
export function evenPauses(): void {
  let n = 0;
  vi.spyOn(Math, "random").mockImplementation(() => 0.5 + (n += 1e-9));
}

/**
 * Stop the clock; `vi.useRealTimers()` lets it go. What is due at once, with no
 * delay, is not a matter of the clock and runs as it always does.
 */
export function holdClock(): void {
  evenPauses();
  const { setTimeout: start, clearTimeout: stop } = globalThis;
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"],
  });
  const { setTimeout: startHeld, clearTimeout: stopHeld } = globalThis;
  const atOnce = new Set<unknown>();
  const starts = (then: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): unknown => {
    if (ms) return startHeld(then, ms, ...args);
    const timer = start(then, 0, ...args);
    atOnce.add(timer);
    return timer;
  };
  const stops = (timer: Parameters<typeof clearTimeout>[0]): void =>
    atOnce.has(timer) ? stop(timer) : stopHeld(timer);
  // The marks of the held ones go along: `vi.useRealTimers()` reads them.
  globalThis.setTimeout = Object.assign(starts, startHeld) as unknown as typeof setTimeout;
  globalThis.clearTimeout = Object.assign(stops, stopHeld) as typeof clearTimeout;
}

/** Move the clock. */
export const pass = (ms: number): Promise<void> =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** What is due at once has run, on a held clock too. */
export const turn = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

/** Wait, in real time, until `look` does not throw. A held clock stands still. */
export async function until<T>(look: () => T): Promise<T> {
  const start = realNow();
  for (;;) {
    try {
      return look();
    } catch (error) {
      if (realNow() - start > PATIENCE_MS) throw error;
    }
    await turn();
  }
}
