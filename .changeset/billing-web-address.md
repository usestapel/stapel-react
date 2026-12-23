---
"@stapel/billing-react": minor
---

Checkout and the portal open only a web address. The address in the result of the checkout and portal hooks is resolved, or null. Upgrade: `checkout_url` and `portal_url` in those results are now typed `string | null`. The other fields of those results are typed optional, since an answer may come without a body. Requires `@stapel/core` 0.39.0 or newer.
