---
"@stapel/billing-react": minor
---

Follow stapel-billing 0.26.2: reference payments (`usePaymentOptions`, `usePaymentQuote`, `useCreatePayment`, `usePayment` with watch polling, `useMyPayments`, `useScopePayments`, `useRefundPayment`, `useMockPayment`) with typed wire aliases and query keys; `isCreditPurchasesDisabled` / `isPaymentAmountChanged`. The default skin renders `error.501.credit_purchases_disabled` from checkout, the portal and cancel as an info notice instead of a failure. Error bundles gain the payment codes and `error.403.delegation_scope` in en/ru/es.
