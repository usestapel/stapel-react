/**
 * `useQuietHours` — the one quiet-hours window as an editable draft: read,
 * edit, save. The draft is local until `save()`, and the PATCH answer replaces
 * the cache, so what is shown after a save is the server's word.
 *
 * An untouched draft follows a refetch (another tab saved); an edited one is
 * kept, and `save()` writes what the person sees.
 */
import { useRef, useState } from "react";
import {
  actionAvailable,
  actionBlocked,
  loadStateFromQuery,
  mapLoad,
  requireLoaded,
} from "@stapel/core";
import type { ActionAvailability, LoadState, StapelApiError } from "@stapel/core";
import type { QuietHours } from "../api/types.js";
import { useNotificationPreferences, useUpdateNotificationPreferences } from "../model/inbox.js";
import { browserTimezone } from "../model/deviceReport.js";
import { crossesMidnight, quietHoursPatch, quietHoursValid, sameQuietHours } from "../model/quietHours.js";
import { NOTIFICATIONS_I18N_KEYS } from "../i18n/keys.js";

export interface UseQuietHoursOptions {
  /** The zone {@link QuietHoursBag.pinTimezone} pins. Default this browser's. */
  readonly deviceTimezone?: string;
}

export interface QuietHoursBag {
  /** The window as shown — the draft over the saved one. Times are `HH:MM`;
   * `timezone: null` follows the zone of the latest seen device. */
  readonly window: LoadState<QuietHours>;
  /** The draft differs from what the server holds. */
  readonly changed: boolean;
  /** The window runs past midnight. */
  readonly overnight: boolean;
  /** The zone to show: the pinned one, else this device's when known. */
  readonly timezone: string | undefined;
  /** This device's zone, when known. */
  readonly deviceTimezone: string | undefined;
  /** Change the draft; sends nothing. No-op until the window is loaded. */
  edit(patch: Partial<QuietHours>): void;
  /** Draft: keep this device's zone. No-op when the zone is not known. */
  pinTimezone(): void;
  /** Draft: follow the zone of the latest seen device. */
  followTimezone(): void;
  /** Drop the draft. */
  discard(): void;
  /** Whether `save()` can run, and the i18n key of the reason when it cannot. */
  readonly saveGate: ActionAvailability;
  /** Write the draft. No-op while `saveGate` is blocked or a save is in flight. */
  save(): void;
  readonly saving: boolean;
  /** The last save landed and nothing was edited since. */
  readonly saved: boolean;
  /** The last save's failure; the draft is kept. */
  readonly error: StapelApiError | null;
  refetch(): void;
}

export function useQuietHours(options: UseQuietHoursOptions = {}): QuietHoursBag {
  const query = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  // null: no edits, the window on screen is the server's.
  const [draft, setDraft] = useState<QuietHours | null>(null);
  const [savedOnce, setSavedOnce] = useState(false);
  const inFlight = useRef(false);

  const deviceTimezone = options.deviceTimezone ?? browserTimezone();
  const server = mapLoad(loadStateFromQuery(query), (preferences) => preferences.quiet_hours);
  const held = server.status === "ready" ? server.data : null;
  if (draft !== null && held !== null && sameQuietHours(draft, held)) setDraft(null);
  const shown = held === null ? null : (draft ?? held);
  const changed = shown !== null && held !== null && !sameQuietHours(shown, held);

  const saveGate = requireLoaded(server, () =>
    shown === null || !quietHoursValid(shown)
      ? actionBlocked(NOTIFICATIONS_I18N_KEYS.quietInvalid)
      : !changed
        ? actionBlocked(NOTIFICATIONS_I18N_KEYS.quietUnchanged)
        : actionAvailable()
  );

  const edit = (patch: Partial<QuietHours>): void => {
    if (held === null) return;
    setSavedOnce(false);
    setDraft((current) => ({ ...(current ?? held), ...patch }));
  };

  return {
    window: mapLoad(server, (window) => draft ?? window),
    changed,
    overnight: shown !== null && crossesMidnight(shown),
    timezone: shown?.timezone ?? deviceTimezone,
    deviceTimezone,
    edit,
    pinTimezone: () => {
      if (deviceTimezone !== undefined) edit({ timezone: deviceTimezone });
    },
    followTimezone: () => {
      edit({ timezone: null });
    },
    discard: () => {
      setDraft(null);
    },
    saveGate,
    save: () => {
      if (shown === null || !saveGate.available || inFlight.current) return;
      inFlight.current = true;
      update.mutate(quietHoursPatch(shown), {
        onSuccess: () => {
          setDraft(null);
          setSavedOnce(true);
        },
        onSettled: () => {
          inFlight.current = false;
        },
      });
    },
    saving: update.isPending,
    saved: savedOnce && !changed,
    error: update.error,
    refetch: () => {
      void query.refetch();
    },
  };
}
