/**
 * A payment as a person reads it — who was paid, through which desk, what for.
 *
 * stapel-billing 0.28 froze `recipient_name` and `desk_ref` onto the payment at
 * creation and 0.29 made them required, so the receipt names the recipient
 * beside the amount. A payment that waits for a person says why in words and
 * says whether the provider took the money meanwhile; one an operator closed
 * as unpaid says that instead of a bare "Failed".
 */
import type { ReactElement } from "react";
import { defineDemo } from "@stapel/showcase";
import { PaymentReceipt } from "../src/default/PaymentReceipt.js";
import type { Payment } from "../src/api/types.js";
import { BillingDemoHarness } from "./_harness.js";

const BASE: Payment = {
  id: "7f1c2a40-0000-4000-8000-000000000001",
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
    {
      reference_type: "invoice",
      reference_key: "42",
      amount_minor: 125000,
      description: "Invoice 42",
    },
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
  succeeded_at: "2026-12-16T10:02:00Z",
  finished_at: "2026-12-16T10:02:00Z",
};

const IN_REVIEW: Payment = {
  ...BASE,
  needs_review: true,
  review_reason: "poll_gave_up",
};

const OPERATOR_CLOSED: Payment = {
  ...BASE,
  status: "failed",
  status_reason: "recorded_by_operator",
  settlement_status: "pending",
  funds_captured: false,
  succeeded_at: null,
};

const NOT_RECORDED: Payment = {
  ...BASE,
  status: "pending",
  settlement_status: "pending",
  recipient_name: "",
  desk_ref: "",
  funds_captured: false,
  succeeded_at: null,
  finished_at: null,
};

function Receipt(props: { payment: Payment }): ReactElement {
  return (
    <BillingDemoHarness>
      <PaymentReceipt payment={props.payment} />
    </BillingDemoHarness>
  );
}

export default defineDemo({
  id: "billing.payment-receipt",
  title: "Payment receipt (default skin)",
  description:
    "One reference payment: the amount, who was paid and through which cash desk (frozen when the payment was created), what it was for, and the states a person must be told about — a payment waiting for review and one an operator closed as unpaid.",
  component: PaymentReceipt,
  variants: {
    default: {
      description:
        "A paid invoice: the amount, the recipient and the desk it went through, confirmed by the recipient.",
      step: "ready",
      viewport: "phone",
      render: () => <Receipt payment={BASE} />,
    },
    "in-review": {
      description:
        "billing stopped asking the provider for the result: the payment waits for a person, the reason is in words, and the provider is known to hold the money.",
      step: "review",
      render: () => <Receipt payment={IN_REVIEW} />,
    },
    "operator-closed": {
      description:
        "An operator recorded 'not paid' where nothing could be measured: the payment ends and says so.",
      step: "closed",
      render: () => <Receipt payment={OPERATOR_CLOSED} />,
    },
    "not-recorded": {
      description:
        "A payment written before the recipient was recorded: the receipt says so instead of leaving a blank.",
      step: "pending",
      render: () => <Receipt payment={NOT_RECORDED} />,
    },
  },
});
