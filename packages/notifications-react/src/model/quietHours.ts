/**
 * The quiet-hours window as an editable draft: one window per user (start,
 * end, on/off, zone), `HH:MM` local times that may cross midnight. The server
 * validates the same rules (`error.400.invalid_quiet_hours`,
 * `invalid_timezone`); checking them here only saves a round trip.
 */
import type { NotificationPreferencesPatch, QuietHours } from "../api/types.js";

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** `HH:MM`, 00:00–23:59. */
export function isClockTime(value: string): boolean {
  return CLOCK.test(value);
}

/** True when the window runs past midnight (`22:00`–`07:00`). */
export function crossesMidnight(window: Pick<QuietHours, "start" | "end">): boolean {
  return isClockTime(window.start) && isClockTime(window.end) && window.end < window.start;
}

/** True when the draft can be saved: both times valid and different. */
export function quietHoursValid(window: Pick<QuietHours, "start" | "end">): boolean {
  return isClockTime(window.start) && isClockTime(window.end) && window.start !== window.end;
}

/** True when two windows say the same thing (`timezone` undefined counts as null). */
export function sameQuietHours(a: QuietHours, b: QuietHours): boolean {
  return (
    a.enabled === b.enabled &&
    a.start === b.start &&
    a.end === b.end &&
    (a.timezone ?? null) === (b.timezone ?? null)
  );
}

/** The `PATCH preferences/` body that saves the window (switches untouched;
 * the window is per user, never per scope). */
export function quietHoursPatch(window: QuietHours): NotificationPreferencesPatch {
  return {
    quiet_hours: {
      enabled: window.enabled,
      start: window.start,
      end: window.end,
      timezone: window.timezone ?? null,
    },
  };
}
