import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  UseMutationOptions,
  UseMutationResult,
} from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";
import type {
  CheckoutRequest,
  CheckoutSession,
  CustomerPortal,
  Subscription,
  Wallet,
  WalletUpdate,
} from "../api/types.js";
import { useBillingApi } from "./context.js";
import { billingQueryKeys } from "./queryKeys.js";
import { webAnswer } from "./webAnswer.js";
import type { WebAnswer } from "./webAnswer.js";

/**
 * Write hooks (frontend-standard §2 — mutations invalidate on success). Each mutation
 * invalidates exactly the server state it can move. Payments are server-truth,
 * so NONE of these are optimistic (frontend-core-architecture §2.6: optimistic
 * is for local-echo UX, never for flows with server truth like billing).
 *
 * Options are built as typed `UseMutationOptions` objects (not call-site
 * generics) so `void` stays in type-reference position, which
 * `no-invalid-void-type` permits.
 */

/** Update the caller's auto-recharge / alert settings — refreshes the wallet. */
export function useUpdateWallet(): UseMutationResult<
  Wallet,
  StapelApiError,
  WalletUpdate
> {
  const api = useBillingApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<Wallet, StapelApiError, WalletUpdate> = {
    mutationFn: (patch) => api.updateWallet(patch),
    onSuccess: (updated) => {
      queryClient.setQueryData(billingQueryKeys.wallet(), updated);
    },
  };
  return useMutation(options);
}

/**
 * Start a Stripe Checkout session for a package OR plan (server truth — no
 * optimism). The result's `checkout_url` is the hosted page, resolved and
 * limited to web addresses, or `null` when the answer carries none; the caller
 * redirects the browser there. A bad package/plan slug surfaces as a localizable
 * `StapelApiError` (`error.400.invalid_package` / `error.400.invalid_plan`).
 */
export function useCreateCheckout(): UseMutationResult<
  WebAnswer<CheckoutSession, "checkout_url">,
  StapelApiError,
  CheckoutRequest
> {
  const api = useBillingApi();
  const options: UseMutationOptions<
    WebAnswer<CheckoutSession, "checkout_url">,
    StapelApiError,
    CheckoutRequest
  > = {
    mutationFn: async (body) =>
      webAnswer(await api.createCheckout(body), "checkout_url"),
  };
  return useMutation(options);
}

/** Cancel the caller's subscription — refreshes the subscription query. */
export function useCancelSubscription(): UseMutationResult<
  Subscription,
  StapelApiError,
  void
> {
  const api = useBillingApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<Subscription, StapelApiError, void> = {
    mutationFn: () => api.cancelSubscription(),
    onSuccess: (updated) => {
      queryClient.setQueryData(billingQueryKeys.subscription(), updated);
    },
  };
  return useMutation(options);
}

/**
 * Request a Stripe customer-portal link on demand. Modeled as a mutation (an
 * imperative "give me a fresh URL now, then redirect") even though the endpoint
 * is a GET — its result is a one-shot redirect target, never cached page state.
 * The result's `portal_url` is resolved and limited to web addresses, or `null`
 * when the answer carries none.
 */
export function useOpenCustomerPortal(): UseMutationResult<
  WebAnswer<CustomerPortal, "portal_url">,
  StapelApiError,
  void
> {
  const api = useBillingApi();
  const options: UseMutationOptions<
    WebAnswer<CustomerPortal, "portal_url">,
    StapelApiError,
    void
  > = {
    mutationFn: async () =>
      webAnswer(await api.getCustomerPortal(), "portal_url"),
  };
  return useMutation(options);
}
