import { useEffect, useRef } from "react";

/** Call `onIndexChange` when `active` changes, and not for the first render. */
export function useIndexReport(
  active: number,
  onIndexChange: ((index: number) => void) | undefined
): void {
  const reported = useRef(active);
  useEffect(() => {
    if (reported.current === active) return;
    reported.current = active;
    onIndexChange?.(active);
  }, [active, onIndexChange]);
}

/** `index` as a slide that exists. */
export function clampIndex(index: number, count: number): number {
  return Math.min(Math.max(0, count - 1), Math.max(0, Math.trunc(index)));
}
