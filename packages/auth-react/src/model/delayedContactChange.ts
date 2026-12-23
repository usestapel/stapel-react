/**
 * The delayed contact change (`{email,phone}/change/delayed/*`) as one surface:
 * may it be offered, is a request already pending, did the server refuse it.
 *
 * Offered only while the `delayedContactChange` door is open (`./doors.ts`).
 * The door covers the request alone: the status read and the cancel work
 * whatever it says, so a pending request can always be seen and cancelled.
 */
import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";
import type { DelayedChangeStatus, OtpChannel } from "../api/types.js";
import { isDelayedContactChangeDisabled } from "../flows/delayedContactChangeFlow.js";
import { delayedContactChangeReported, useAuthDoor, useCapabilitiesRead } from "./doors.js";
import { useDelayedChangeStatus } from "./queries.js";
import { authQueryKeys } from "./queryKeys.js";

/** What {@link useDelayedContactChange} hands back. */
export interface DelayedContactChange {
  /**
   * Show the entry and the request form only while this is `true`: the backend
   * reports the surface on and no request is already pending.
   */
  readonly available: boolean;
  /**
   * May a request whose code was already sent go on: `false` only once the
   * server said the surface is off (a successful read, or its answer to the
   * request) or a request is pending. A failed or running re-read keeps it.
   */
  readonly canContinue: boolean;
  /** The request already in flight, or `null`. Always offer to cancel it. */
  readonly pending: DelayedChangeStatus | null;
  /**
   * What may be said about the pending request: `scheduled` — it applies on its
   * date (also on a backend that does not know the option); `onHold` — the
   * backend reports the surface off, so it is not applied; `unknown` — the
   * capabilities were not read, so name the date without promising it.
   */
  readonly schedule: "scheduled" | "onHold" | "unknown";
  /** The first status read has no answer yet. Never `true` again after it. */
  readonly loading: boolean;
  /**
   * Why the status read failed, retries included; kept until a read succeeds.
   * Show it beside the content, not instead.
   */
  readonly error: StapelApiError | null;
  /** The request was answered as switched off: say so, offer no retry. */
  readonly refused: boolean;
  /**
   * Feed it an error of either call of the request (`onUnavailable` of
   * `useDelayedContactChangeRequest`). `true` when it means the surface is
   * off: `refused` is set and the capabilities are read again. `false` leaves
   * the error to the caller.
   */
  reportRequestError(error: unknown): boolean;
}

/** The delayed contact change surface for one channel. */
export function useDelayedContactChange(channel: OtpChannel): DelayedContactChange {
  const door = useAuthDoor("delayedContactChange");
  const caps = useCapabilitiesRead(true);
  const status = useDelayedChangeStatus(channel);
  const queryClient = useQueryClient();
  const [refused, setRefused] = useState(false);

  // The first attempt settles it, not the host's last retry; a later refetch
  // of a failed read must not look like a first load.
  const answered = useRef(false);
  if (!status.isPending || status.failureCount > 0) answered.current = true;
  // `pending` after a failure is a refetch with nothing cached: keep the error.
  const settledError = useRef<StapelApiError | null>(null);
  if (!status.isPending) settledError.current = status.error;

  const reportRequestError = useCallback(
    (error: unknown): boolean => {
      if (!isDelayedContactChangeDisabled(error)) return false;
      setRefused(true);
      void queryClient.invalidateQueries({ queryKey: authQueryKeys.capabilities() });
      return true;
    },
    [queryClient]
  );

  // The last successful read; it stands while a later one fails or runs.
  const reported = useRef(false);
  if (caps.state === "read") {
    reported.current = delayedContactChangeReported(caps.document) === true;
  }

  const pending = status.data?.has_pending_change ? status.data : null;
  const schedule =
    caps.state !== "read"
      ? "unknown"
      : delayedContactChangeReported(caps.document) === false
        ? "onHold"
        : "scheduled";
  return {
    available: door === "open" && !refused && pending === null,
    canContinue: reported.current && !refused && pending === null,
    pending,
    schedule,
    loading: !answered.current,
    error: settledError.current,
    refused,
    reportRequestError,
  };
}
