import { useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { DelayedChangeInitiatedResponse, OtpChannel } from "../api/types.js";
import { createDelayedContactChangeFlow } from "../flows/delayedContactChangeFlow.js";
import type { DelayedContactChangeState } from "../flows/delayedContactChangeFlow.js";
import { useAuthAnalytics, useAuthApi } from "../model/context.js";
import { authQueryKeys } from "../model/queryKeys.js";
import { useContactCode } from "./useContactCode.js";
import type { ContactCodeForm } from "./useContactCode.js";

export interface DelayedContactChangeRequestOptions {
  /**
   * The request is created; the pending status is already being read again.
   * Not called once the form is gone.
   */
  readonly onRequested?: (result: DelayedChangeInitiatedResponse) => void;
  /**
   * Pass `useDelayedContactChange(channel).reportRequestError`. Also called for
   * a late answer, after the form is gone: record it, do not navigate on it.
   */
  readonly onUnavailable?: (error: unknown) => void;
}

/**
 * What {@link useDelayedContactChangeRequest} hands back. Keep the form open on
 * the code step while `useDelayedContactChange(channel).canContinue`, on the
 * value step only while `available`.
 */
export type DelayedContactChangeRequest = ContactCodeForm<DelayedContactChangeState>;

/**
 * The delayed contact change request, for a skin's own form. Mount it only
 * while `useDelayedContactChange(channel).available`.
 */
export function useDelayedContactChangeRequest(
  channel: OtpChannel,
  options: DelayedContactChangeRequestOptions = {}
): DelayedContactChangeRequest {
  const api = useAuthApi();
  const analytics = useAuthAnalytics();
  const queryClient = useQueryClient();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const callbacks = useRef(options);
  useEffect(() => {
    callbacks.current = options;
  });
  const flow = useMemo(
    () =>
      createDelayedContactChangeFlow({
        api,
        channel,
        analytics,
        onRequested: (result) => {
          if (mounted.current) callbacks.current.onRequested?.(result);
        },
        onUnavailable: (error) => callbacks.current.onUnavailable?.(error),
        // Whatever the answer was: a lost one may have created the request.
        onSubmitSettled: () =>
          void queryClient.invalidateQueries({ queryKey: authQueryKeys.delayedChange(channel) }),
      }),
    [api, channel, analytics, queryClient]
  );
  return useContactCode(channel, flow);
}
