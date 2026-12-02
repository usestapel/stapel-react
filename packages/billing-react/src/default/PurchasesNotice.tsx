/**
 * The one rendering of a billing write's failure in the default skin.
 *
 * `error.501.credit_purchases_disabled` is not a fault: the deployment sells
 * no credits (stapel-billing 0.26, `PAYMENT_PROVIDER = None`). Checkout, the
 * customer portal and subscription cancel answer it, while the wallet,
 * products and history keep working. It is drawn as an info notice that says
 * so, with no retry, because pressing the button again cannot succeed. Every
 * other failure stays an `ErrorAlert`.
 */
import type { ReactElement } from "react";
import { Alert } from "antd";
import { ErrorAlert } from "@stapel/tokens-antd/skin";
import { useT } from "@stapel/core";
import { BILLING_I18N_KEYS } from "../i18n/keys.js";
import { isCreditPurchasesDisabled } from "../model/payments.js";

export function PurchasesNotice(props: {
  readonly thrown: unknown;
  readonly testId: string;
}): ReactElement | null {
  const t = useT();
  if (props.thrown === null || props.thrown === undefined) return null;
  if (isCreditPurchasesDisabled(props.thrown)) {
    return (
      <Alert
        type="info"
        showIcon
        data-testid="billing-purchases-disabled"
        title={t(BILLING_I18N_KEYS.purchasesDisabled)}
        description={t(BILLING_I18N_KEYS.purchasesDisabledHint)}
      />
    );
  }
  return <ErrorAlert thrown={props.thrown} testId={props.testId} />;
}
