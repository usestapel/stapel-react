/**
 * Reference payments (stapel-billing 0.26): one payment for N host-owned
 * references, priced on the server, through the scope's merchant.
 *
 * The client never sends an amount. It asks for a quote (`usePaymentQuote`),
 * shows the total, and creates the payment with `expected_amount_minor` set
 * to that total: a price that moved in between refuses with
 * `error.409.payment_amount_changed` and the fresh numbers, rather than
 * charging a number the person did not see. `idempotency_key` is the
 * caller's — keep one per checkout attempt, so a retry resumes the same
 * provider payment instead of opening a second.
 *
 * A payment's status moves on measured provider objects only (the create
 * answer, a callback's re-fetch, the polling job). `usePayment` re-reads with
 * `refresh` until a terminal status, so the confirmation page shows what the
 * provider said, not what the redirect implied.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  UseMutationOptions,
  UseMutationResult,
  UseQueryResult,
} from "@tanstack/react-query";
import { errorCodePredicate, isStapelApiError, useActiveSessionReady } from "@stapel/core";
import type { StapelApiError } from "@stapel/core";
import type {
  Payment,
  PaymentCreate,
  PaymentItemRef,
  PaymentList,
  PaymentListParams,
  PaymentMockOutcome,
  PaymentMockResult,
  PaymentOptions,
  PaymentQuote,
  PaymentRefund,
  PaymentRefundRequest,
  PaymentStatus,
  ScopePaymentListParams,
} from "../api/types.js";
import { useBillingApi } from "./context.js";
import { billingQueryKeys } from "./queryKeys.js";

/** Statuses a payment does not leave (a refund is recorded beside it). */
export const PAYMENT_TERMINAL_STATUSES: readonly PaymentStatus[] = [
  "succeeded",
  "failed",
  "cancelled",
  "expired",
];

export function isPaymentTerminal(payment: Pick<Payment, "status">): boolean {
  return (PAYMENT_TERMINAL_STATUSES as readonly string[]).includes(payment.status);
}

/**
 * `error.501.credit_purchases_disabled`: this deployment sells no credits
 * (`PAYMENT_PROVIDER = None`). Checkout, the portal and subscription cancel
 * answer it; wallets, products and reference payments work. A screen says
 * that, instead of offering a purchase that cannot happen.
 */
export const isCreditPurchasesDisabled: (error: unknown) => boolean = errorCodePredicate(
  "error.501.credit_purchases_disabled"
);

/** `error.409.payment_amount_changed`: the quote moved since it was shown. */
export const isPaymentAmountChanged: (error: unknown) => boolean = errorCodePredicate(
  "error.409.payment_amount_changed"
);

/** `Payment.status_reason` of a payment a person recorded as "not paid"
 * because nothing could measure it (it ends `failed` / `cancelled`). */
export const PAYMENT_RECORDED_BY_OPERATOR = "recorded_by_operator";

/** `error.409.reference_not_payable` — a reference cannot be paid now. */
export const isReferenceNotPayable: (error: unknown) => boolean = errorCodePredicate(
  "error.409.reference_not_payable"
);

/** One item a host's quote refused (`params.items[]`). `reason` is the
 * host's own word, `""` when it gave none. */
export interface RefusedItem {
  readonly referenceType: string;
  readonly referenceKey: string;
  readonly reason: string;
}

/**
 * The two shapes of `error.409.reference_not_payable`, told apart by
 * `params` (stapel-billing 0.29):
 *
 * - `items` — the host's quote refused one or more items at quote or create;
 *   there is no `reason` key.
 * - `claim` — another payment holds the reference: `payment_in_progress`
 *   (the holder is open) or `paid` (succeeded, not refunded in full), with
 *   the `reference_type` / `reference_key` it holds. A `reason` this release
 *   does not know stays in `reason` and reads as the generic refusal.
 */
export type ReferenceNotPayable =
  | { readonly kind: "items"; readonly items: readonly RefusedItem[] }
  | {
      readonly kind: "claim";
      readonly reason: "payment_in_progress" | "paid" | (string & {});
      readonly referenceType: string;
      readonly referenceKey: string;
    };

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Read a thrown value as a {@link ReferenceNotPayable}, or `null` when it is
 * not that refusal. A refusal with neither shape in `params` is the empty
 * `items` form: still a refusal, with nothing to list. */
export function referenceNotPayable(error: unknown): ReferenceNotPayable | null {
  if (!isReferenceNotPayable(error)) return null;
  const params: Readonly<Record<string, unknown>> = isStapelApiError(error) ? error.params : {};
  if (typeof params["reason"] === "string" && params["reason"] !== "") {
    return {
      kind: "claim",
      reason: params["reason"],
      referenceType: text(params["reference_type"]),
      referenceKey: text(params["reference_key"]),
    };
  }
  const raw = Array.isArray(params["items"]) ? (params["items"] as readonly unknown[]) : [];
  const items: RefusedItem[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const row = entry as Readonly<Record<string, unknown>>;
    items.push({
      referenceType: text(row["reference_type"]),
      referenceKey: text(row["reference_key"]),
      reason: text(row["reason"]),
    });
  }
  return { kind: "items", items };
}

/** How often an unfinished payment is re-read while a page watches it. */
export const PAYMENT_POLL_MS = 3000;

// ── reads ────────────────────────────────────────────────────────────────────

/** What a scope can be paid with right now (`GET payments/options`); when
 * `available` is false, `reason` says why. */
export function usePaymentOptions(
  scopeKey: string | null
): UseQueryResult<PaymentOptions, StapelApiError> {
  const api = useBillingApi();
  const sessionReady = useActiveSessionReady();
  return useQuery({
    queryKey: billingQueryKeys.paymentOptions(scopeKey ?? ""),
    queryFn: () => api.getPaymentOptions(scopeKey as string),
    enabled: sessionReady && scopeKey !== null && scopeKey !== "",
  });
}

/** The server's price for these references (`POST payments/quote`, a read
 * in effect — keyed by the items). Never retried: a refusal is an answer. */
export function usePaymentQuote(
  items: readonly PaymentItemRef[] | null
): UseQueryResult<PaymentQuote, StapelApiError> {
  const api = useBillingApi();
  const sessionReady = useActiveSessionReady();
  return useQuery({
    queryKey: billingQueryKeys.paymentQuote(items ?? []),
    queryFn: () => api.quotePayment({ items: [...(items ?? [])] }),
    enabled: sessionReady && items !== null && items.length > 0,
    retry: false,
  });
}

/** One payment; re-read with `refresh` every {@link PAYMENT_POLL_MS} until
 * terminal while `watch` is on (the return page). */
export function usePayment(
  paymentId: string | null,
  options: { readonly watch?: boolean } = {}
): UseQueryResult<Payment, StapelApiError> {
  const api = useBillingApi();
  const sessionReady = useActiveSessionReady();
  const watch = options.watch === true;
  return useQuery({
    queryKey: billingQueryKeys.payment(paymentId ?? ""),
    queryFn: () => api.getPayment(paymentId as string, { refresh: watch }),
    enabled: sessionReady && paymentId !== null && paymentId !== "",
    refetchInterval: (query) =>
      watch && query.state.data !== undefined && !isPaymentTerminal(query.state.data)
        ? PAYMENT_POLL_MS
        : false,
  });
}

/** The caller's own payments (`GET payments`), offset-paginated. */
export function useMyPayments(
  params: PaymentListParams = {}
): UseQueryResult<PaymentList, StapelApiError> {
  const api = useBillingApi();
  const sessionReady = useActiveSessionReady();
  return useQuery({
    queryKey: billingQueryKeys.paymentsMine(params),
    queryFn: () => api.listPayments(params),
    enabled: sessionReady,
  });
}

/** A scope's payments for its capability holders (`GET payments/scope`). */
export function useScopePayments(
  scopeKey: string | null,
  params: ScopePaymentListParams = {}
): UseQueryResult<PaymentList, StapelApiError> {
  const api = useBillingApi();
  const sessionReady = useActiveSessionReady();
  return useQuery({
    queryKey: billingQueryKeys.paymentsScope(scopeKey ?? "", params),
    queryFn: () => api.listScopePayments(scopeKey as string, params),
    enabled: sessionReady && scopeKey !== null && scopeKey !== "",
  });
}

// ── writes ───────────────────────────────────────────────────────────────────

/** Create (or resume, by idempotency key) a payment. The answer carries the
 * provider's `confirmation` — a redirect URL or an embedded token. */
export function useCreatePayment(): UseMutationResult<Payment, StapelApiError, PaymentCreate> {
  const api = useBillingApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<Payment, StapelApiError, PaymentCreate> = {
    mutationFn: (body) => api.createPayment(body),
    onSuccess: (payment) => {
      queryClient.setQueryData(billingQueryKeys.payment(payment.id), payment);
      void queryClient.invalidateQueries({ queryKey: billingQueryKeys.paymentsAll() });
    },
  };
  return useMutation(options);
}

export interface RefundPaymentVariables extends PaymentRefundRequest {
  readonly paymentId: string;
}

/** Refund all or part of a succeeded payment. The refund may answer
 * `pending`; the payment is re-read either way. */
export function useRefundPayment(): UseMutationResult<PaymentRefund, StapelApiError, RefundPaymentVariables> {
  const api = useBillingApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<PaymentRefund, StapelApiError, RefundPaymentVariables> = {
    mutationFn: ({ paymentId, ...body }) => api.refundPayment(paymentId, body),
    onSuccess: (_refund, { paymentId }) => {
      void queryClient.invalidateQueries({ queryKey: billingQueryKeys.payment(paymentId) });
      void queryClient.invalidateQueries({ queryKey: billingQueryKeys.paymentsAll() });
    },
  };
  return useMutation(options);
}

/** Drive the prototype `mock` provider (prototype posture only). */
export function useMockPayment(): UseMutationResult<
  PaymentMockResult,
  StapelApiError,
  { readonly paymentId: string; readonly outcome: PaymentMockOutcome }
> {
  const api = useBillingApi();
  const queryClient = useQueryClient();
  const options: UseMutationOptions<
    PaymentMockResult,
    StapelApiError,
    { readonly paymentId: string; readonly outcome: PaymentMockOutcome }
  > = {
    mutationFn: ({ paymentId, outcome }) => api.mockPayment(paymentId, outcome),
    onSuccess: (result, { paymentId }) => {
      queryClient.setQueryData(billingQueryKeys.payment(paymentId), result.payment);
      void queryClient.invalidateQueries({ queryKey: billingQueryKeys.paymentsAll() });
    },
  };
  return useMutation(options);
}
