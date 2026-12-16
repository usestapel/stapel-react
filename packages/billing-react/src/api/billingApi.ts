import type { StapelClient, StapelRequestOptions } from "@stapel/core";
import type {
  BillingCapabilities,
  Catalog,
  CheckoutRequest,
  CheckoutSession,
  CustomerPortal,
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
  ScopePaymentListParams,
  Subscription,
  TransactionList,
  Wallet,
  WalletUpdate,
} from "./types.js";

/**
 * CSRF rule for cookie-authenticated browser clients (mirrors auth-react): the
 * simplest SPA rule is to always send `X-Requested-With: XMLHttpRequest` on
 * mutating requests. Header-token clients ignore it; it is harmless there, so
 * every mutation carries it.
 */
const CSRF_HEADERS: Record<string, string> = {
  "X-Requested-With": "XMLHttpRequest",
};

function mutating(
  options?: Omit<StapelRequestOptions, "method" | "body">
): Omit<StapelRequestOptions, "method" | "body"> {
  return {
    ...options,
    headers: { ...CSRF_HEADERS, ...options?.headers },
  };
}

/**
 * The pair's typed operation surface — one method per stapel-billing endpoint a
 * signed-in browser client may call, bound to the injected {@link StapelClient}
 * (the per-module override seam of frontend-standard §7.2). Paths are relative
 * to the runtime's `baseUrl` (e.g. `/billing/api/v1/`).
 *
 * The service-to-service `POST /internal/debit` (credit debit from another
 * backend) and `POST /webhooks/stripe` (Stripe → server) are intentionally
 * absent — they are machine-to-machine surfaces, not part of the signed-in
 * billing UI this pair drives.
 *
 * These operations will be GENERATED from schema.json operationIds by gen-api
 * v2 (task `core-typed-ops`); until then they are hand-authored here (the ONE
 * legal home of path strings — `stapel/no-string-paths` §2.3 carve-out).
 */
export interface BillingApi {
  readonly client: StapelClient;

  /** Which route blocks this deployment serves (public, no session needed). */
  getCapabilities(): Promise<BillingCapabilities>;
  /** The caller's wallet — balance, currency, auto-recharge settings. */
  getWallet(): Promise<Wallet>;
  /** Partially update the caller's auto-recharge / alert settings. */
  updateWallet(patch: WalletUpdate): Promise<Wallet>;
  /** A cursor page of the caller's credit-ledger entries (newest first). */
  listTransactions(cursor?: string): Promise<TransactionList>;
  /** The purchasable catalogue — one-time packages + subscription plans. */
  getCatalog(): Promise<Catalog>;
  /** Start a Stripe Checkout session — returns the hosted URL to redirect to. */
  createCheckout(body: CheckoutRequest): Promise<CheckoutSession>;
  /** The caller's current subscription. */
  getSubscription(): Promise<Subscription>;
  /** Cancel the caller's subscription — returns the updated subscription. */
  cancelSubscription(): Promise<Subscription>;
  /** The Stripe customer-portal URL to redirect to (manage payment methods). */
  getCustomerPortal(): Promise<CustomerPortal>;
  /** Whether a scope takes online payment now, and with which methods. */
  getPaymentOptions(scopeKey: string): Promise<PaymentOptions>;
  /** The server's price for references; creates nothing. */
  quotePayment(body: { items: PaymentItemRef[] }): Promise<PaymentQuote>;
  /** Create (or resume, by `idempotency_key`) a reference payment. */
  createPayment(body: PaymentCreate): Promise<Payment>;
  /** One payment; `refresh` asks the provider for the current status first. */
  getPayment(paymentId: string, options?: { readonly refresh?: boolean }): Promise<Payment>;
  /** The caller's own payments. */
  listPayments(params?: PaymentListParams): Promise<PaymentList>;
  /** A scope's payments, for its capability holders. */
  listScopePayments(scopeKey: string, params?: ScopePaymentListParams): Promise<PaymentList>;
  /** Refund all or part of a succeeded payment. */
  refundPayment(paymentId: string, body: PaymentRefundRequest): Promise<PaymentRefund>;
  /** Drive the mock provider (prototype posture only). */
  mockPayment(paymentId: string, outcome: PaymentMockOutcome): Promise<PaymentMockResult>;
}

export function createBillingApi(client: StapelClient): BillingApi {
  return {
    client,

    getCapabilities: () => client.get("/capabilities"),

    getWallet: () => client.get("/wallet"),

    updateWallet: (patch) =>
      client.patch("/wallet", patch satisfies WalletUpdate, mutating()),

    listTransactions: (cursor) =>
      client.get(
        cursor
          ? `/wallet/transactions?cursor=${encodeURIComponent(cursor)}`
          : "/wallet/transactions"
      ),

    getCatalog: () => client.get("/products"),

    createCheckout: (body) =>
      client.post("/checkout", body satisfies CheckoutRequest, mutating()),

    getSubscription: () => client.get("/subscription"),

    cancelSubscription: () =>
      client.post("/subscription/cancel", undefined, mutating()),

    getCustomerPortal: () => client.get("/portal"),

    getPaymentOptions: (scopeKey) =>
      client.get("/payments/options", { query: { scope_key: scopeKey } }),

    quotePayment: (body) => client.post("/payments/quote", body, mutating()),

    createPayment: (body) =>
      client.post("/payments", body satisfies PaymentCreate, mutating()),

    getPayment: (paymentId, options) =>
      client.get(`/payments/${encodeURIComponent(paymentId)}`, {
        query: options?.refresh === true ? { refresh: true } : {},
      }),

    listPayments: (params) => client.get("/payments", { query: { ...params } }),

    listScopePayments: (scopeKey, params) =>
      client.get("/payments/scope", { query: { ...params, scope_key: scopeKey } }),

    refundPayment: (paymentId, body) =>
      client.post(`/payments/${encodeURIComponent(paymentId)}/refund`, body, mutating()),

    mockPayment: (paymentId, outcome) =>
      client.post(`/payments/${encodeURIComponent(paymentId)}/mock`, { outcome }, mutating()),
  };
}
