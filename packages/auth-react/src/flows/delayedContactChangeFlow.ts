import { errorCodePredicate } from "@stapel/core";
import type { Analytics } from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";
import type { DelayedChangeInitiatedResponse, OtpChannel } from "../api/types.js";
import { createContactCodeFlow } from "./contactCodeFlow.js";
import { noteMissingMember } from "../model/sessionMembers.js";
import type { ContactCodeFlow, ContactCodeState, ContactCodeWait } from "./contactCodeFlow.js";
import { toFlowError } from "./errors.js";
import type { FlowError } from "./errors.js";

/**
 * Either call of the request answers one of these while the surface is off: a
 * 404 with no Stapel envelope or the common not-found code where the routes are
 * not mounted, the dedicated code where the host mounts them itself. Any other
 * code is an ordinary error.
 */
const DISABLED_CODES = [
  "stapel.http.404",
  "error.404.not_found",
  "error.403.delayed_change_disabled",
] as const;

/** The value itself was turned down, so another one has to be entered. */
const VALUE_CODES: readonly string[] = [
  "error.400.not_available",
  "error.400.no_current_value",
  "error.400.invalid_phone_format",
  "error.400.invalid_phone",
];

/** Does this answer to either call mean the surface is switched off? */
export const isDelayedContactChangeDisabled: (error: unknown) => boolean =
  errorCodePredicate(...DISABLED_CODES);

/** A wait before the next code may be sent. A new object is a new wait. */
export type DelayedContactChangeWait = ContactCodeWait;

/**
 * Delayed email/phone change: a code goes to the NEW value, then the value and
 * the code are submitted together. The value is fixed once a code is sent;
 * `restart` goes back to it.
 */
export type DelayedContactChangeState =
  | ContactCodeState
  | {
      readonly step: "requested";
      readonly value: string;
      readonly result: DelayedChangeInitiatedResponse;
    }
  /** The surface is switched off: say so, offer no retry. */
  | { readonly step: "unavailable"; readonly error: FlowError };

export type DelayedContactChangeFlow = ContactCodeFlow<DelayedContactChangeState>;

export interface DelayedContactChangeFlowDeps {
  readonly api: AuthApi;
  readonly channel: OtpChannel;
  readonly analytics?: Analytics | null;
  readonly onRequested?: (result: DelayedChangeInitiatedResponse) => void;
  readonly onUnavailable?: (error: unknown) => void;
  /** The submit was answered, or failed: the pending request may have changed. */
  readonly onSubmitSettled?: () => void;
}

export function createDelayedContactChangeFlow(
  deps: DelayedContactChangeFlowDeps
): DelayedContactChangeFlow {
  const { api, channel } = deps;
  return createContactCodeFlow<
    Exclude<DelayedContactChangeState, ContactCodeState>,
    DelayedChangeInitiatedResponse
  >({
    id: "auth.delayed_contact_change",
    analytics: deps.analytics,
    send: (value) => {
      if (typeof api.changeDelayedRequestNew === "function") {
        return api.changeDelayedRequestNew(channel, value);
      }
      noteMissingMember(api, "AuthApi.changeDelayedRequestNew");
      return Promise.reject(new Error("AuthApi.changeDelayedRequestNew is missing"));
    },
    submit: (value, code) =>
      api
        .changeDelayedInitiate(channel, value, code)
        .finally(() => deps.onSubmitSettled?.()),
    done: (value, result) => {
      deps.onRequested?.(result);
      return { step: "requested", value, result };
    },
    stopped: (cause) => {
      if (!isDelayedContactChangeDisabled(cause)) return null;
      deps.onUnavailable?.(cause);
      return { step: "unavailable", error: toFlowError(cause) };
    },
    refusesValue: (error) => VALUE_CODES.includes(error.code),
  });
}
