/**
 * Namespaced TanStack Query keys (frontend-standard §2 — namespaced keys).
 * Everything under the `"billing"` root so a host can invalidate the whole
 * module or match a single resource. Persist scope is per-user via core's query
 * runtime (`setPersistUser`). Explicit tuple return types satisfy
 * `--isolatedDeclarations`. One entry per read-operation.
 */
import type {
  PaymentItemRef,
  PaymentListParams,
  ScopePaymentListParams,
} from "../api/types.js";

const ROOT = "billing" as const;

export const billingQueryKeys: {
  readonly all: readonly ["billing"];
  capabilities(): readonly ["billing", "capabilities"];
  wallet(): readonly ["billing", "wallet"];
  transactions(cursor?: string): readonly ["billing", "transactions", string];
  catalog(): readonly ["billing", "catalog"];
  subscription(): readonly ["billing", "subscription"];
  paymentOptions(scopeKey: string): readonly ["billing", "payment-options", string];
  paymentQuote(
    items: readonly PaymentItemRef[]
  ): readonly ["billing", "payment-quote", readonly PaymentItemRef[]];
  payment(paymentId: string): readonly ["billing", "payments", "one", string];
  paymentsAll(): readonly ["billing", "payments"];
  paymentsMine(
    params: PaymentListParams
  ): readonly ["billing", "payments", "mine", PaymentListParams];
  paymentsScope(
    scopeKey: string,
    params: ScopePaymentListParams
  ): readonly ["billing", "payments", "scope", string, ScopePaymentListParams];
} = {
  all: [ROOT],
  capabilities: () => [ROOT, "capabilities"],
  wallet: () => [ROOT, "wallet"],
  transactions: (cursor = "") => [ROOT, "transactions", cursor],
  catalog: () => [ROOT, "catalog"],
  subscription: () => [ROOT, "subscription"],
  paymentOptions: (scopeKey) => [ROOT, "payment-options", scopeKey],
  paymentQuote: (items) => [ROOT, "payment-quote", items],
  // Every payment read under one prefix, so a create or refund refreshes the
  // lists and the single payment with one invalidation.
  payment: (paymentId) => [ROOT, "payments", "one", paymentId],
  paymentsAll: () => [ROOT, "payments"],
  paymentsMine: (params) => [ROOT, "payments", "mine", params],
  paymentsScope: (scopeKey, params) => [ROOT, "payments", "scope", scopeKey, params],
};
