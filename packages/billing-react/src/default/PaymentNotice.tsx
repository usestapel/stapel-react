/**
 * `<PaymentNotice/>` — a refused payment, said in words.
 *
 * `error.409.reference_not_payable` answers two different situations and
 * carries a different `params` for each (stapel-billing 0.29):
 *
 * - another payment already holds the reference — `payment_in_progress`
 *   ("wait for it") or `paid` ("nothing more to pay"); these are not faults
 *   and pressing the button again cannot help, so they are drawn as notices,
 *   never as a failure with a retry;
 * - the host's quote refused one or more items — the host's own word for
 *   each is listed under the generic sentence.
 *
 * Every other failure falls through to {@link PurchasesNotice}, which keeps
 * the credit-purchases-disabled notice and the shared error alert.
 */
import type { ReactElement } from "react";
import { Alert, Flex, Typography } from "antd";
import { useT } from "@stapel/core";
import { spacing } from "@stapel/tokens";
import { BILLING_I18N_KEYS } from "../i18n/keys.js";
import type { BillingI18nKey } from "../i18n/keys.js";
import { referenceNotPayable } from "../model/payments.js";
import { PurchasesNotice } from "./PurchasesNotice.js";

const CLAIM_TEXTS: Readonly<
  Record<string, { readonly title: BillingI18nKey; readonly hint: BillingI18nKey }>
> = {
  payment_in_progress: {
    title: BILLING_I18N_KEYS.notPayableInProgress,
    hint: BILLING_I18N_KEYS.notPayableInProgressHint,
  },
  paid: {
    title: BILLING_I18N_KEYS.notPayablePaid,
    hint: BILLING_I18N_KEYS.notPayablePaidHint,
  },
};

export function PaymentNotice(props: {
  readonly thrown: unknown;
  readonly testId: string;
}): ReactElement | null {
  const t = useT();
  const refusal = referenceNotPayable(props.thrown);
  if (refusal === null) {
    return <PurchasesNotice thrown={props.thrown} testId={props.testId} />;
  }
  if (refusal.kind === "claim") {
    const texts = CLAIM_TEXTS[refusal.reason];
    return (
      <Alert
        type={refusal.reason === "paid" ? "success" : "info"}
        showIcon
        data-testid="billing-payment-not-payable"
        data-billing-reason={refusal.reason}
        title={t(texts?.title ?? BILLING_I18N_KEYS.notPayableOther)}
        {...(texts !== undefined ? { description: t(texts.hint) } : {})}
      />
    );
  }
  const reasons = refusal.items.filter((item) => item.reason !== "");
  return (
    <Alert
      type="warning"
      showIcon
      data-testid="billing-payment-not-payable"
      data-billing-reason="items"
      title={t(BILLING_I18N_KEYS.notPayableItems)}
      {...(reasons.length > 0
        ? {
            description: (
              <Flex vertical gap={spacing[0]}>
                {reasons.map((item) => (
                  <Typography.Text
                    key={`${item.referenceType}:${item.referenceKey}`}
                    type="secondary"
                  >
                    {item.reason}
                  </Typography.Text>
                ))}
              </Flex>
            ),
          }
        : {})}
    />
  );
}
