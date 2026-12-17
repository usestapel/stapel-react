/**
 * The seam's contract violations, collected outside production so a test can
 * assert on them (`@stapel/analytics/testing`: `violations`,
 * `expectNoViolations`, `failOnViolations`). A violation thrown inside a
 * React event handler reaches only `reportError`; this log is what a suite
 * can see. Kept on `globalThis` so two copies of the module share one log.
 */
const KEY = Symbol.for("stapel.analytics.violations");
const CAP = 200;

/** The shared log (created on first use). */
export function violationLog(): string[] {
  const holder = globalThis as unknown as Record<symbol, string[] | undefined>;
  holder[KEY] ??= [];
  return holder[KEY];
}

/** Append one violation (the oldest are kept; the log is capped). */
export function recordViolation(message: string): void {
  const log = violationLog();
  if (log.length < CAP) log.push(message);
}
