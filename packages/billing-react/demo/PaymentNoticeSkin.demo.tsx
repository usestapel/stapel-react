/**
 * A refused payment, said in words — both shapes of
 * `error.409.reference_not_payable` (stapel-billing 0.29).
 *
 * Another payment holding the reference is not a fault: `payment_in_progress`
 * asks the person to wait, `paid` says there is nothing more to pay. The host's
 * quote refusing an item lists the host's own word for each.
 */
import type { ReactElement } from "react";
import { defineDemo } from "@stapel/showcase";
import { StapelApiError } from "@stapel/core";
import { PaymentNotice } from "../src/default/PaymentNotice.js";
import { BillingDemoHarness } from "./_harness.js";

function refusal(params: Record<string, unknown>): StapelApiError {
  return new StapelApiError({
    code: "error.409.reference_not_payable",
    message: "One or more items cannot be paid right now",
    params,
    status: 409,
  });
}

const IN_PROGRESS = refusal({
  reason: "payment_in_progress",
  reference_type: "invoice",
  reference_key: "42",
});
const PAID = refusal({ reason: "paid", reference_type: "invoice", reference_key: "42" });
const ITEMS = refusal({
  items: [
    { reference_type: "invoice", reference_key: "42", reason: "The invoice is cancelled" },
    { reference_type: "invoice", reference_key: "43", reason: "" },
  ],
});

function Notice(props: { thrown: StapelApiError }): ReactElement {
  return (
    <BillingDemoHarness>
      <PaymentNotice thrown={props.thrown} testId="billing-payment-failed" />
    </BillingDemoHarness>
  );
}

export default defineDemo({
  id: "billing.payment-notice",
  title: "Payment refusal (default skin)",
  description:
    "The 409 a payment create answers when a reference cannot be paid: another payment already holds it (in progress, or paid) or the host's quote refused an item.",
  component: PaymentNotice,
  variants: {
    "in-progress": {
      description: "Another payment for the same reference is open: wait for it.",
      step: "in-progress",
      viewport: "phone",
      render: () => <Notice thrown={IN_PROGRESS} />,
    },
    paid: {
      description: "The reference is already paid and not refunded in full.",
      step: "paid",
      render: () => <Notice thrown={PAID} />,
    },
    items: {
      description: "The host's quote refused items, each with the host's own reason.",
      step: "items",
      render: () => <Notice thrown={ITEMS} />,
    },
  },
});
