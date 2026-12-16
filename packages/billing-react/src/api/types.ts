/**
 * Wire types for the stapel-billing HTTP contract — **derived from the generated
 * OpenAPI surface** (frontend-standard §2/§3), never hand-maintained. The
 * single source of truth is `components["schemas"]` from this pair's own
 * package-LOCAL generated schema (`./generated/schema.js`, produced by
 * `pnpm gen:api` from stapel-billing's OWN `docs/schema.json` — the
 * §17-native per-module contract, not the unified monolith). Alias the schemas this pair uses under local
 * names here; do NOT write parallel response bodies. Where drf-spectacular +
 * openapi-typescript under-describe the runtime, apply a small documented
 * correction (see auth-react `api/types.ts` for the three canonical patterns).
 */
import type { components, operations } from "./generated/schema.js";

/** The generated schema table — the one source of truth for wire shapes. */
export type Schemas = components["schemas"];

// ── aliases (the stapel-billing schemas this pair uses) ───────────────────────

/** GET /wallet 200 body — the caller's wallet: balance, currency, auto-recharge. */
export type Wallet = Schemas["WalletResponse"];
/** PATCH /wallet request body — a partial auto-recharge / alert settings update. */
export type WalletUpdate = Schemas["PatchedWalletUpdateRequest"];
/**
 * One live batch of credits inside a {@link Wallet} (`WalletResponse.lots[]`,
 * stapel-billing 0.8.0) — where the credits came from and when they die. The
 * array arrives in the server's SPEND order (`expires_at ASC NULLS LAST`, the
 * order `debit()` actually walks), so nothing downstream re-sorts it.
 */
export type CreditLot = Schemas["CreditLotResponse"];
/**
 * One open reservation on a {@link Wallet} (`WalletResponse.holds[]`). A hold
 * is a real withdrawal, not an accounting overlay: its credits are already out
 * of `balance` and come back only on release or expiry.
 */
export type CreditHold = Schemas["CreditHoldResponse"];
/**
 * Credits a {@link Wallet} OWES (`WalletResponse.debts[]`, stapel-billing
 * 0.11.0) — service served without cover (`reason: "partial_debit"`) or money
 * taken back after the credits were spent (`"clawback"`). A debt is not a
 * negative balance: the balance still counts the credits that exist. The
 * array arrives oldest-first, which is the order the server collects them in
 * from the next credits to arrive.
 */
export type CreditDebt = Schemas["CreditDebtResponse"];
/**
 * The wallet's nearest credit deadline (`WalletResponse.expiring_soon`) —
 * how many credits die and when. Computed by the server from the
 * earliest-expiring live lot; `null` when nothing in the wallet expires.
 */
export type ExpiringCredits = Schemas["ExpiringCreditsResponse"];
/** GET /wallet/transactions 200 body — a cursor page of ledger entries. */
export type TransactionList = Schemas["TransactionListResponse"];
/** One credit-ledger entry (a row of {@link TransactionList}). */
export type Transaction = Schemas["TransactionResponse"];
/** GET /products 200 body — the purchasable catalogue (packages + plans). */
export type Catalog = Schemas["CatalogResponse"];
/** One one-time credit package in the {@link Catalog}. */
export type CreditPackage = Schemas["PackageResponse"];
/** One recurring subscription plan in the {@link Catalog}. */
export type Plan = Schemas["PlanResponse"];
/** POST /checkout request body — start a Stripe Checkout for a package OR plan. */
export type CheckoutRequest = Schemas["CheckoutRequest"];
/** POST /checkout 200 body — the hosted Stripe Checkout URL to redirect to. */
export type CheckoutSession = Schemas["CheckoutResponse"];
/** GET /portal 200 body — the Stripe customer-portal URL to redirect to. */
export type CustomerPortal = Schemas["CustomerPortalResponse"];
/** GET /subscription (and POST /subscription/cancel) 200 body. */
export type Subscription = Schemas["SubscriptionResponse"];

/** One host reference to pay for (`reference_type` + `reference_key`). */
export type PaymentItemRef = Schemas["PaymentItemRequest"];
/** GET /payments/options 200 body — whether a scope takes online payment. */
export type PaymentOptions = Schemas["PaymentOptionsResponse"];
/** POST /payments/quote 200 body — the server's total; no payment is made. */
export type PaymentQuote = Schemas["PaymentQuoteResponse"];
/** POST /payments request body. The amount is never the client's: send the
 * total the person SAW as `expected_amount_minor`. */
export type PaymentCreate = Schemas["PaymentCreateRequest"];
/** A payment and its measured state. */
export type Payment = Schemas["PaymentResponse"];
/** GET /payments and GET /payments/scope 200 body (offset pages). */
export type PaymentList = Schemas["PaymentListResponse"];
/** POST /payments/{id}/refund request body. */
export type PaymentRefundRequest = Schemas["PaymentRefundRequest"];
/** POST /payments/{id}/refund 200 body. */
export type PaymentRefund = Schemas["PaymentRefundResponse"];
/** POST /payments/{id}/mock 200 body (prototype posture only). */
export type PaymentMockResult = Schemas["PaymentMockResponse"];
/** Filters for GET /payments (status, method, amounts, dates, facets, paging). */
export type PaymentListParams = NonNullable<
  operations["billing_api_v1_payments_list"]["parameters"]["query"]
>;
/** Filters for GET /payments/scope, without the scope itself. */
export type ScopePaymentListParams = Omit<
  operations["billing_api_v1_payments_scope_retrieve"]["parameters"]["query"],
  "scope_key"
>;

// ── documented corrections (drf-spectacular under-describes) ──────────────────

/** GET /capabilities 200 body (stapel-billing 0.29): which route blocks this
 * deployment serves; every key is always present. */
export type BillingCapabilities = Schemas["BillingCapabilities"];

/** `Payment.status` — the provider's verdict; a bare string on the wire. */
export type PaymentStatus =
  | "created"
  | "pending"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "expired";

/**
 * `Payment.review_reason` — why a payment waits for a person (`needs_review`
 * is true). A bare `string` on the wire: a host's own reason is possible and
 * never replaced, so the payment type itself is not re-declared with this
 * union.
 */
export type PaymentReviewReason =
  | "amount_mismatch"
  | "currency_mismatch"
  | "recipient_mismatch"
  | "held_amount_mismatch"
  | "refund_amount_mismatch"
  | "repeat_reference_payment"
  | "status_after_success"
  | "desk_unreachable"
  | "poll_gave_up"
  | "resubmit_rejected"
  | "late_success"
  | "late_submit"
  | "desk_changed";

/** `Payment.settlement_status` — what the reference owner did with the money. */
export type PaymentSettlementStatus = "pending" | "settled" | "needs_review";

/** The outcomes the mock provider can be driven to. */
export type PaymentMockOutcome =
  | "succeeded"
  | "failed"
  | "cancelled"
  | "expired"
  | "pending"
  | "late_success"
  | "amount_mismatch"
  | "succeeded_silently";

/**
 * The subscription lifecycle status. The generated schema types `status` as a
 * bare `string`, but the backend (`models.SubscriptionStatus`, a Django
 * `TextChoices`) constrains it to exactly these values. Narrowing here gives
 * call sites a checked union — the one documented correction this pair needs.
 */
export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "cancelled"
  | "incomplete";

/**
 * Where a {@link CreditLot} came from. `source` is a bare `string` in the
 * generated schema; the backend (`models.CreditSource`) constrains it to these
 * five. Narrowed here for a skin that wants to say "from your plan" — but the
 * lot type itself is NOT re-declared with the union: an unknown sixth source
 * from a newer backend must still render as a lot, not crash a wallet.
 */
export type CreditLotSource =
  | "purchase"
  | "subscription"
  | "grant"
  | "adjustment"
  | "hold_release";

/**
 * The lifecycle of a {@link CreditHold} — same bare-`string` correction as
 * {@link CreditLotSource}. `WalletResponse.holds[]` only ever carries `held`
 * (settled holds are history); the other three exist for a host reading a
 * hold it captured or released itself.
 */
export type CreditHoldStatus = "held" | "captured" | "released" | "expired";

/**
 * Why a {@link CreditDebt} exists — same bare-`string` correction as
 * {@link CreditLotSource}, against the backend's `models.DebtReason`. The two
 * are opposite in time (work served before it was paid for; payment taken
 * back after the credits were spent), and a support answer to "why does this
 * wallet owe 40" has to tell them apart, so the skin captions them
 * separately. An unknown third reason from a newer backend must still render
 * as a debt, so the debt type itself is not re-declared with this union.
 */
export type CreditDebtReason = "partial_debit" | "clawback";

/**
 * The kind of a ledger entry (`TransactionResponse.type`), against the
 * backend's `models.TransactionType`. Same bare-`string` correction, same
 * refusal to re-declare the row type with it: a newer backend's seventh type
 * renders as a row with its description, never as a crash or a blank.
 */
export type TransactionType =
  | "credit_purchase"
  | "transcription_charge"
  | "ai_charge"
  | "subscription_bonus"
  | "refund"
  | "adjustment"
  | "expiration";
