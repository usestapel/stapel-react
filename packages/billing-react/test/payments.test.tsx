/**
 * Reference payments (stapel-billing 0.26) through the headless entry, and
 * the default skin's honest rendering of `error.501.credit_purchases_disabled`.
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import {
  isCreditPurchasesDisabled,
  isPaymentAmountChanged,
  isPaymentTerminal,
  useCreatePayment,
  useMyPayments,
  usePayment,
  usePaymentOptions,
  usePaymentQuote,
  useRefundPayment,
} from "../src/index.js";
import type { Payment } from "../src/index.js";
import { SubscriptionCard, WalletPanel } from "../src/default/index.js";
import { CATALOG, SUBSCRIPTION_ACTIVE, TRANSACTIONS, WALLET } from "./fixtures.js";
import { TestProviders, mockServer } from "./harness.js";
import type { HandlerResult, MockServer } from "./harness.js";

const PAYMENT: Payment = {
  id: "p-1",
  status: "pending",
  status_reason: "",
  settlement_status: "pending",
  needs_review: false,
  review_reason: "",
  amount_minor: 125000,
  currency: "RUB",
  method: "card",
  provider: "mock",
  provider_ref: "mock-1",
  scope_key: "org:1",
  payer_id: "u-1",
  items: [{ reference_type: "invoice", reference_key: "42", amount_minor: 125000, description: "Invoice 42" }],
  confirmation: { type: "redirect", url: "https://pay.test/1", qr_payload: null },
  recipient_name: "Nord Studio",
  desk_ref: "desk-main",
  funds_captured: false,
  refunded_minor: 0,
  test: true,
  simulated: true,
  created_at: "2026-12-02T10:00:00Z",
  updated_at: "2026-12-02T10:00:00Z",
};

const DISABLED: HandlerResult = {
  status: 501,
  body: { localizable_error: "error.501.credit_purchases_disabled", error: "disabled", params: {} },
};

function wrapperFor(server: MockServer): (p: { children: ReactNode }) => ReactElement {
  return ({ children }) => <TestProviders server={server}>{children}</TestProviders>;
}

describe("reads", () => {
  it("options and quote go to the server; the quote is keyed by the items", async () => {
    const server = mockServer({
      "GET /payments/options": {
        body: { scope_key: "org:1", available: true, reason: "", methods: ["card"], recipient_name: "Org", currency: "RUB", test: true },
      },
      "POST /payments/quote": {
        body: { scope_key: "org:1", amount_minor: 125000, currency: "RUB", items: [], available: true, unavailable_reason: "", methods: ["card"], recipient_name: "Org" },
      },
    });
    const items = [{ reference_type: "invoice", reference_key: "42" }];
    const { result } = renderHook(
      () => {
        const options = usePaymentOptions("org:1");
        const quote = usePaymentQuote(items);
        return { available: options.data?.available, total: quote.data?.amount_minor };
      },
      { wrapper: wrapperFor(server) }
    );
    await waitFor(() => expect(result.current).toEqual({ available: true, total: 125000 }));
    expect(server.calls.find((c) => c.url.includes("/payments/options"))?.url).toContain("scope_key=org%3A1");
    expect(JSON.parse(server.calls.find((c) => c.url.includes("/payments/quote"))?.body ?? "{}")).toEqual({ items });
  });

  it("usePayment watches with refresh=true and stops at a terminal status", async () => {
    let status = "pending";
    const server = mockServer({ "GET /payments/p-1": () => ({ body: { ...PAYMENT, status } }) });
    const { result } = renderHook(
      () => {
        const q = usePayment("p-1", { watch: true });
        return q.data?.status;
      },
      { wrapper: wrapperFor(server) }
    );
    await waitFor(() => expect(result.current).toBe("pending"));
    expect(server.calls[0]?.url).toContain("refresh=true");
    status = "succeeded";
    await waitFor(() => expect(result.current).toBe("succeeded"), { timeout: 5000 });
    const reads = server.calls.length;
    await new Promise((r) => setTimeout(r, 3500));
    expect(server.calls.length).toBe(reads);
  }, 15000);

  it("useMyPayments passes its filters as query parameters", async () => {
    const server = mockServer({ "GET /payments": { body: { results: [PAYMENT], count: 1, limit: 20, offset: 0 } } });
    const { result } = renderHook(
      () => useMyPayments({ status: "succeeded,pending", facet: ["unit:7", "kind:rent"], limit: 20 }).data?.count,
      { wrapper: wrapperFor(server) }
    );
    await waitFor(() => expect(result.current).toBe(1));
    const url = server.calls[0]?.url ?? "";
    expect(url).toContain("status=succeeded%2Cpending");
    expect(url).toContain("facet=unit%3A7&facet=kind%3Arent");
  });
});

describe("writes", () => {
  it("create seeds the payment and refund re-reads it", async () => {
    const server = mockServer({
      "POST /payments/p-1/refund": {
        body: { id: "r-1", payment_id: "p-1", amount_minor: 125000, status: "pending", provider_ref: "", created_at: "2026-12-02T11:00:00Z" },
      },
      "GET /payments/p-1": { body: { ...PAYMENT, status: "succeeded", refunded_minor: 125000 } },
      "POST /payments": { body: PAYMENT },
    });
    const { result } = renderHook(
      () => ({ create: useCreatePayment(), refund: useRefundPayment(), one: usePayment("p-1") }),
      { wrapper: wrapperFor(server) }
    );
    await act(async () => {
      await result.current.create.mutateAsync({
        items: [{ reference_type: "invoice", reference_key: "42" }],
        method: "card",
        idempotency_key: "k-1",
        expected_amount_minor: 125000,
      });
    });
    await act(async () => {
      await result.current.refund.mutateAsync({ paymentId: "p-1", idempotency_key: "rk-1" });
    });
    const refund = server.calls.find((c) => c.url.endsWith("/payments/p-1/refund"));
    expect(JSON.parse(refund?.body ?? "{}")).toEqual({ idempotency_key: "rk-1" });
    await waitFor(() => expect(result.current.one.data?.refunded_minor).toBe(125000));
  });

  it("a moved price is told apart from a disabled deployment", () => {
    // The raw envelope dialect; the skin tests above cover the thrown StapelApiError.
    const moved = { localizable_error: "error.409.payment_amount_changed" };
    const disabled = { localizable_error: "error.501.credit_purchases_disabled" };
    expect(isPaymentAmountChanged(moved)).toBe(true);
    expect(isPaymentAmountChanged(disabled)).toBe(false);
    expect(isCreditPurchasesDisabled(disabled)).toBe(true);
    expect(isCreditPurchasesDisabled(undefined)).toBe(false);
    expect(isPaymentTerminal({ status: "expired" })).toBe(true);
    expect(isPaymentTerminal({ status: "pending" })).toBe(false);
  });
});

describe("credit purchases disabled (501) in the default skin", () => {
  it("the portal answer is an info notice, not a failure", async () => {
    const server = mockServer({
      "GET /subscription": { body: SUBSCRIPTION_ACTIVE },
      "GET /products": { body: CATALOG },
      "GET /portal": DISABLED,
    });
    render(
      <TestProviders server={server}>
        <SubscriptionCard mode="light" onPortalUrl={() => undefined} />
      </TestProviders>
    );
    await waitFor(() => expect(screen.getByTestId("billing-subscription-manage")).toBeTruthy());
    fireEvent.click(screen.getByTestId("billing-subscription-manage"));
    await waitFor(() => expect(screen.getByTestId("billing-purchases-disabled")).toBeTruthy());
    expect(screen.queryByTestId("billing-portal-failed")).toBeNull();
    expect(screen.getByTestId("billing-purchases-disabled").textContent).toMatch(/not sold here/i);
  });

  it("a checkout answer is the same notice; any other failure stays an error", async () => {
    let answer: HandlerResult = DISABLED;
    const server = mockServer({
      "GET /wallet/transactions": { body: TRANSACTIONS },
      "GET /wallet": { body: WALLET },
      "GET /products": { body: CATALOG },
      "GET /subscription": { body: SUBSCRIPTION_ACTIVE },
      "POST /checkout": () => answer,
    });
    render(
      <TestProviders server={server}>
        <WalletPanel mode="light" onCheckoutUrl={() => undefined} />
      </TestProviders>
    );
    await waitFor(() => expect(screen.getByTestId("billing-offer-buy-credits-500")).toBeTruthy());
    fireEvent.click(screen.getByTestId("billing-offer-buy-credits-500"));
    await waitFor(() => expect(screen.getByTestId("billing-purchases-disabled")).toBeTruthy());
    expect(screen.queryByTestId("billing-checkout-failed")).toBeNull();

    answer = { status: 502, body: { localizable_error: "error.502.payment_provider_error", error: "x", params: {} } };
    fireEvent.click(screen.getByTestId("billing-offer-buy-credits-500"));
    await waitFor(() => expect(screen.getByTestId("billing-checkout-failed")).toBeTruthy());
    expect(screen.queryByTestId("billing-purchases-disabled")).toBeNull();
  });
});
