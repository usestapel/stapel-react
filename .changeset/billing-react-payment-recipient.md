---
"@stapel/billing-react": minor
---

Follow stapel-billing 0.29.0. The default skin gains `PaymentReceipt` (the amount, who was paid and the cash desk, both required on the payment since 0.29; a payment waiting for review says why in words and whether the provider took the money; one an operator recorded as unpaid says so) and `PaymentNotice` (both shapes of `error.409.reference_not_payable`: another payment holding the reference, `payment_in_progress` or `paid`, and the host's quote refusing items). The model gains `referenceNotPayable` / `isReferenceNotPayable`, `paymentStatusKey` / `paymentStatusTone` / `paymentReviewReasonKey`, `useBillingCapabilities` (`GET capabilities`) and the `BillingCapabilities` and `PaymentReviewReason` types. en, ru and es texts for all of it.
