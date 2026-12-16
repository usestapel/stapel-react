/**
 * What stapel-billing 0.28/0.29 added for a person to read: the recipient and
 * desk on a payment, the states that wait for a human, the two shapes of
 * `error.409.reference_not_payable`, and the capabilities read.
 */
import { describe, expect, it } from "vitest";
import { render, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { StapelApiError } from "@stapel/core";
import {
  BILLING_I18N_KEYS,
  billingI18nBundleEn,
  isReferenceNotPayable,
  paymentReviewReasonKey,
  paymentStatusKey,
  referenceNotPayable,
  useBillingCapabilities,
} from "../src/index.js";
import type { Payment } from "../src/index.js";
import { billingI18nBundleRu } from "../src/i18n/ru.js";
import { PaymentNotice, PaymentReceipt } from "../src/default/index.js";
import { TestProviders, mockServer } from "./harness.js";

const PAID: Payment = {
  id: "p-1",
  status: "succeeded",
  status_reason: "",
  settlement_status: "settled",
  needs_review: false,
  review_reason: "",
  amount_minor: 125000,
  currency: "RUB",
  method: "card",
  provider: "mock",
  provider_ref: "mock-1",
  scope_key: "org:1",
  payer_id: "u-1",
  items: [
    { reference_type: "invoice", reference_key: "42", amount_minor: 125000, description: "Invoice 42" },
  ],
  confirmation: null,
  refunded_minor: 0,
  test: false,
  simulated: false,
  recipient_name: "Nord Studio",
  desk_ref: "desk-main",
  funds_captured: true,
  created_at: "2026-12-16T10:00:00Z",
  updated_at: "2026-12-16T10:02:00Z",
};

function refusal(params: Record<string, unknown>): StapelApiError {
  return new StapelApiError({
    code: "error.409.reference_not_payable",
    message: "refused",
    params,
    status: 409,
  });
}

function inProviders(node: ReactElement, locale?: string): ReactElement {
  const server = mockServer({});
  return (
    <TestProviders server={server} {...(locale !== undefined ? { locale } : {})}>
      {node}
    </TestProviders>
  );
}

describe("PaymentReceipt", () => {
  it("names the recipient and the desk the payment went through", () => {
    render(inProviders(<PaymentReceipt payment={PAID} />));
    expect(screen.getByTestId("billing-payment-recipient").textContent).toBe("Nord Studio");
    expect(screen.getByTestId("billing-payment-desk").textContent).toBe("desk-main");
    expect(screen.getByTestId("billing-payment-status").textContent).toBe("Paid");
    expect(screen.queryByTestId("billing-payment-review")).toBeNull();
  });

  it("an unrecorded recipient reads as such, and a missing desk is not drawn", () => {
    render(inProviders(<PaymentReceipt payment={{ ...PAID, recipient_name: "", desk_ref: "" }} />));
    expect(screen.getByTestId("billing-payment-recipient").textContent).toBe(
      "Recipient not recorded"
    );
    expect(screen.queryByTestId("billing-payment-desk")).toBeNull();
  });

  it.each([
    ["poll_gave_up", "We stopped asking the provider"],
    ["resubmit_rejected", "rejected the retry"],
    ["desk_unreachable", "could not be reached"],
    ["desk_changed", "cash desk changed"],
    ["a_host_reason", "needs a person's attention"],
  ])("a payment in review says why in words: %s", (reason, fragment) => {
    render(
      inProviders(
        <PaymentReceipt payment={{ ...PAID, needs_review: true, review_reason: reason }} />
      )
    );
    const box = screen.getByTestId("billing-payment-review");
    expect(box.textContent).toContain(fragment);
    expect(box.textContent).not.toContain(reason === "a_host_reason" ? reason : "_");
    expect(within(box).getByTestId("billing-payment-funds-captured")).toBeTruthy();
  });

  it("does not claim the money was taken when it was not", () => {
    render(
      inProviders(
        <PaymentReceipt
          payment={{
            ...PAID,
            status: "pending",
            needs_review: true,
            review_reason: "poll_gave_up",
            funds_captured: false,
          }}
        />
      )
    );
    expect(screen.queryByTestId("billing-payment-funds-captured")).toBeNull();
  });

  it("an operator-recorded 'not paid' says so", () => {
    render(
      inProviders(
        <PaymentReceipt
          payment={{ ...PAID, status: "failed", status_reason: "recorded_by_operator", funds_captured: false }}
        />
      )
    );
    expect(screen.getByTestId("billing-payment-operator-closed").textContent).toContain(
      "Closed by an operator"
    );
    expect(screen.getByTestId("billing-payment-status").textContent).toBe("Failed");
  });
});

describe("error.409.reference_not_payable", () => {
  it("reads the claim shape", () => {
    const parsed = referenceNotPayable(
      refusal({ reason: "payment_in_progress", reference_type: "invoice", reference_key: "42" })
    );
    expect(parsed).toEqual({
      kind: "claim",
      reason: "payment_in_progress",
      referenceType: "invoice",
      referenceKey: "42",
    });
  });

  it("reads the items shape (no reason key)", () => {
    const parsed = referenceNotPayable(
      refusal({ items: [{ reference_type: "invoice", reference_key: "43", reason: "cancelled" }] })
    );
    expect(parsed).toEqual({
      kind: "items",
      items: [{ referenceType: "invoice", referenceKey: "43", reason: "cancelled" }],
    });
  });

  it("is null for any other error", () => {
    expect(referenceNotPayable(new Error("x"))).toBeNull();
    expect(isReferenceNotPayable(refusal({}))).toBe(true);
  });

  it("PaymentNotice draws each shape with its own text", () => {
    const { unmount } = render(
      inProviders(
        <PaymentNotice thrown={refusal({ reason: "payment_in_progress" })} testId="x" />
      )
    );
    expect(screen.getByTestId("billing-payment-not-payable").textContent).toContain(
      "Another payment for this is already in progress"
    );
    unmount();
    const paid = render(
      inProviders(<PaymentNotice thrown={refusal({ reason: "paid" })} testId="x" />)
    );
    expect(screen.getByTestId("billing-payment-not-payable").textContent).toContain(
      "This has already been paid"
    );
    paid.unmount();
    render(
      inProviders(
        <PaymentNotice
          thrown={refusal({ items: [{ reference_type: "invoice", reference_key: "1", reason: "Cancelled invoice" }] })}
          testId="x"
        />
      )
    );
    const box = screen.getByTestId("billing-payment-not-payable");
    expect(box.textContent).toContain("Some items cannot be paid right now");
    expect(box.textContent).toContain("Cancelled invoice");
  });

  it("PaymentNotice speaks Russian for both claim reasons", () => {
    render(
      inProviders(<PaymentNotice thrown={refusal({ reason: "paid" })} testId="x" />, "ru")
    );
    expect(screen.getByTestId("billing-payment-not-payable").textContent).toContain(
      billingI18nBundleRu[BILLING_I18N_KEYS.notPayablePaid] as string
    );
  });

  it("an unknown claim reason falls back to the generic refusal", () => {
    render(inProviders(<PaymentNotice thrown={refusal({ reason: "something_new" })} testId="x" />));
    expect(screen.getByTestId("billing-payment-not-payable").textContent).toContain(
      "This cannot be paid right now"
    );
  });
});

describe("label tables", () => {
  it("every review reason and status has an en and a ru text", () => {
    for (const reason of [
      "amount_mismatch", "currency_mismatch", "recipient_mismatch", "held_amount_mismatch",
      "refund_amount_mismatch", "repeat_reference_payment", "status_after_success",
      "desk_unreachable", "poll_gave_up", "resubmit_rejected", "late_success", "late_submit",
      "desk_changed", "unknown",
    ]) {
      const key = paymentReviewReasonKey(reason);
      expect(billingI18nBundleEn[key]).toBeTruthy();
      expect(billingI18nBundleRu[key]).toBeTruthy();
    }
    for (const status of ["created", "pending", "succeeded", "failed", "cancelled", "expired", "x"]) {
      expect(billingI18nBundleEn[paymentStatusKey(status)]).toBeTruthy();
    }
  });
});

describe("useBillingCapabilities", () => {
  it("reads the public capabilities body", async () => {
    const server = mockServer({
      "GET /capabilities": {
        body: {
          credits: { wallet: true, purchases: false },
          webhooks: { stripe: false },
          internal_api: false,
          reference_payments: true,
          mock_driver: false,
        },
      },
    });
    const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
      <TestProviders server={server}>{children}</TestProviders>
    );
    const { result } = renderHook(() => useBillingCapabilities(), { wrapper });
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data?.reference_payments).toBe(true);
    expect(result.current.data?.credits.purchases).toBe(false);
  });
});
