/**
 * `<PaymentReceipt/>` — one payment, as a person reads it.
 *
 * stapel-billing 0.28 froze WHO was paid and through which desk onto the
 * payment at creation (`recipient_name`, `desk_ref`), and 0.29 made both
 * required: a receipt that shows an amount without the name of whoever
 * received it is not a receipt. Both are copies taken when the payment was
 * written; a payment from before 0.28 carries empty strings, which read as
 * "Recipient not recorded" rather than as a blank.
 *
 * ── States a person must be told about ────────────────────────────────────
 *
 * - `needs_review` + `review_reason`: a provider answer contradicted the
 *   record, or billing stopped measuring (`poll_gave_up`,
 *   `resubmit_rejected`, `desk_unreachable`, …) and a person has to look. It
 *   is drawn as a warning with the reason in words, and `funds_captured`
 *   says on its own line whether the provider took the money meanwhile — the
 *   one fact a payer asks first.
 * - `status_reason === "recorded_by_operator"`: an operator recorded "not
 *   paid" where nothing could be measured. It ends the payment and frees the
 *   reference, and says so.
 *
 * Nothing machine-shaped reaches the glass: statuses and reasons go through
 * the label tables (an unknown value gets a stated fallback), the amount
 * through `Intl`, the date through the locale.
 */
import type { ReactElement } from "react";
import { Alert, Card, Flex, Tag, Typography } from "antd";
import { SkinTheme } from "@stapel/tokens-antd/skin";
import { useI18n, useT } from "@stapel/core";
import { spacing } from "@stapel/tokens";
import { BILLING_I18N_KEYS } from "../i18n/keys.js";
import type { Payment } from "../api/types.js";
import { formatMoney, formatTimestamp } from "../model/money.js";
import { PAYMENT_RECORDED_BY_OPERATOR } from "../model/payments.js";
import { paymentReviewReasonKey, paymentStatusKey, paymentStatusTone } from "../model/labels.js";
import { tagColorForTone } from "./labels.js";
import type { ThemeModeProp } from "./types.js";

export interface PaymentReceiptProps extends ThemeModeProp {
  readonly payment: Payment;
}

function Fact(props: {
  readonly label: string;
  readonly testId: string;
  readonly children: ReactElement | string;
}): ReactElement {
  return (
    <Flex justify="space-between" align="flex-start" gap={spacing[2]} wrap="wrap">
      <Typography.Text type="secondary">{props.label}</Typography.Text>
      <Typography.Text data-testid={props.testId}>{props.children}</Typography.Text>
    </Flex>
  );
}

export function PaymentReceipt(props: PaymentReceiptProps): ReactElement {
  const t = useT();
  const { locale } = useI18n();
  const { payment, mode } = props;
  const tone = paymentStatusTone(payment.status);
  const tagColor = tagColorForTone(tone);
  const recorded = payment.recipient_name !== "";
  const operatorClosed =
    payment.status_reason === PAYMENT_RECORDED_BY_OPERATOR &&
    (payment.status === "failed" || payment.status === "cancelled");

  return (
    <SkinTheme
      surface="bare"
      {...(mode !== undefined ? { mode } : {})}
      data-testid="billing-payment-receipt"
    >
      <Card size="small" title={t(BILLING_I18N_KEYS.paymentHeading)}>
        <Flex vertical gap={spacing[2]}>
          <Flex justify="space-between" align="center" gap={spacing[2]} wrap="wrap">
            <Typography.Title level={4} style={{ margin: 0 }} data-testid="billing-payment-amount">
              {formatMoney(locale, payment.currency, payment.amount_minor)}
            </Typography.Title>
            <Tag
              {...(tagColor !== undefined ? { color: tagColor } : {})}
              data-testid="billing-payment-status"
              data-billing-tone={tone}
            >
              {t(paymentStatusKey(payment.status))}
            </Tag>
          </Flex>

          <Fact label={t(BILLING_I18N_KEYS.paymentRecipient)} testId="billing-payment-recipient">
            {recorded ? payment.recipient_name : t(BILLING_I18N_KEYS.paymentRecipientUnknown)}
          </Fact>
          {payment.desk_ref === "" ? null : (
            <Fact label={t(BILLING_I18N_KEYS.paymentDesk)} testId="billing-payment-desk">
              {payment.desk_ref}
            </Fact>
          )}
          <Fact label={t(BILLING_I18N_KEYS.paymentCreated)} testId="billing-payment-created">
            {formatTimestamp(locale, payment.created_at)}
          </Fact>

          {payment.items.length === 0 ? null : (
            <Flex vertical gap={spacing[0]} data-testid="billing-payment-items">
              <Typography.Text type="secondary">{t(BILLING_I18N_KEYS.paymentItems)}</Typography.Text>
              {payment.items.map((item) => (
                <Flex
                  key={`${item.reference_type}:${item.reference_key}`}
                  justify="space-between"
                  gap={spacing[2]}
                >
                  <Typography.Text>
                    {item.description !== "" ? item.description : item.reference_key}
                  </Typography.Text>
                  <Typography.Text>
                    {formatMoney(locale, payment.currency, item.amount_minor)}
                  </Typography.Text>
                </Flex>
              ))}
            </Flex>
          )}

          {payment.refunded_minor > 0 ? (
            <Typography.Text type="secondary" data-testid="billing-payment-refunded">
              {t(BILLING_I18N_KEYS.paymentRefunded, {
                amount: formatMoney(locale, payment.currency, payment.refunded_minor),
              })}
            </Typography.Text>
          ) : null}

          {payment.status === "succeeded" ? (
            <Typography.Text type="secondary" data-testid="billing-payment-settlement">
              {t(
                payment.settlement_status === "settled"
                  ? BILLING_I18N_KEYS.paymentSettlementSettled
                  : BILLING_I18N_KEYS.paymentSettlementPending
              )}
            </Typography.Text>
          ) : null}

          {payment.needs_review ? (
            <Alert
              type="warning"
              showIcon
              data-testid="billing-payment-review"
              data-billing-reason={payment.review_reason}
              title={t(BILLING_I18N_KEYS.paymentReviewHeading)}
              description={
                <Flex vertical gap={spacing[0]}>
                  <Typography.Text>
                    {t(paymentReviewReasonKey(payment.review_reason))}
                  </Typography.Text>
                  <Typography.Text type="secondary">
                    {t(BILLING_I18N_KEYS.paymentReviewHint)}
                  </Typography.Text>
                  {payment.funds_captured ? (
                    <Typography.Text strong data-testid="billing-payment-funds-captured">
                      {t(BILLING_I18N_KEYS.paymentFundsCaptured)}
                    </Typography.Text>
                  ) : null}
                </Flex>
              }
            />
          ) : null}

          {operatorClosed ? (
            <Alert
              type="info"
              showIcon
              data-testid="billing-payment-operator-closed"
              title={t(BILLING_I18N_KEYS.paymentOperatorClosed)}
            />
          ) : null}

          {payment.test || payment.simulated ? (
            <Flex gap={spacing[1]} wrap="wrap">
              {payment.test ? <Tag>{t(BILLING_I18N_KEYS.paymentTest)}</Tag> : null}
              {payment.simulated ? <Tag>{t(BILLING_I18N_KEYS.paymentSimulated)}</Tag> : null}
            </Flex>
          ) : null}
        </Flex>
      </Card>
    </SkinTheme>
  );
}
