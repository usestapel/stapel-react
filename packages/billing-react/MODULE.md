# @stapel/billing-react — module guide

Headless React flow pair for **stapel-billing**. This is the human companion to the
generated `llms.txt` (agent context) and `manifest.json` (machine catalog).

## Layers

- **api/** — `createBillingApi(client)`; types are aliases over the generated
  `components["schemas"]` from `@stapel/core` (never parallel hand-written
  bodies). Named typed operations arrive with gen-api v2 (`core-typed-ops`);
  hand-authored, un-generatable surface lives in `api/extensions.ts`.
- **model/** — `billingQueryKeys` (single key factory, `["billing"]`
  namespace), `createBillingRuntime`, React context/hooks. Declare the
  persist/optimistic policy here as you add read hooks and mutations.
- **flows/** — `createFlowMachine`-based machines (primitive imported from
  `@stapel/core`), bound to the generated `BILLING_FLOWS` registry. Scaffold
  new machines from flows.json; keep them under `gen:flows:check`.
- **headless/** — render-prop components; `<BillingProvider>` wires the
  runtime into context. shadcn-copyable (frontend-standard §7).
- **i18n/** — `BILLING_I18N_KEYS` + en bundle; the generated backend error
  bundle is merged in so every `error.*` code has a fallback. Override any key
  via core's `loadLocale`, or statically by registering a host bundle AFTER
  the pair's (registration order = override priority, later wins per key —
  i18n-shipping.md §3). Layering inside one locale: generated en floor → pair
  polish/UI copy → pair locale bundle (`@stapel/billing-react/i18n/ru`:
  generated from the backend's `translations/errors.ru.json` catalog +
  hand-written ru UI copy; it registers the en floor UNDER ru so a missing key
  degrades to English, never a raw key) → host bundle last. The ru subpath is
  opt-in and stays out of the main entry (size-limit budget + module-graph
  test in `test/i18nRu.test.ts`). The `es` subpath
  (`@stapel/billing-react/i18n/es`) is the same contour with a DECLARED partial
  coverage: generated backend error texts only, no hand-written Spanish UI copy
  yet, so pair-owned keys resolve through the en floor registered beneath it
  (asserted in `test/i18nEs.test.ts`).
- **analytics/** — `generated/events.json`, the typed-event registry projected
  from `defineEvent` call sites + flow funnels (`pnpm gen:events`). Read by the
  analytics lint and embedded into `manifest.json`; nothing to hand-edit.
- **demo/** — first-class demos (`defineDemo`, `@stapel/showcase`): `_harness.tsx`
  wires a mock runtime + i18n + query client; each `<Name>.demo.tsx` is compiled,
  product-linted, smoke-rendered, and projected to a Ladle story (`pnpm gen:demos`).
  The completeness gate requires ≥1 demo per exported headless component; the
  starter `Billing.demo.tsx` covers `BillingProvider`. Demos never ship.

## Reference payments (stapel-billing 0.26)

One payment for 1..50 host references, priced on the server and paid through
the scope's merchant. Headless only; the default skin does not draw a payment
screen.

| Surface | What it does |
|---|---|
| `usePaymentOptions(scopeKey)` | `GET payments/options`: `available`, `reason`, `methods`, recipient. |
| `usePaymentQuote(items)` | `POST payments/quote`, a read in effect (keyed by the items, never retried). |
| `useCreatePayment()` | `POST payments`. Send the total the person saw as `expected_amount_minor`, and one `idempotency_key` per checkout attempt. A moved price refuses with `error.409.payment_amount_changed` (`isPaymentAmountChanged`). Seeds `payment(id)`. |
| `usePayment(id, {watch})` | `GET payments/{id}`; with `watch` it sends `refresh=true` every `PAYMENT_POLL_MS` until `isPaymentTerminal`. |
| `useMyPayments(params)` / `useScopePayments(scopeKey, params)` | Offset-paged lists; filters are the generated query type. |
| `useRefundPayment()` / `useMockPayment()` | Refund (may answer `pending`) and the prototype mock provider; both refresh `paymentsAll()`. |

**Credit purchases disabled.** `error.501.credit_purchases_disabled` means
the deployment sells no credits; checkout, the portal and cancel answer it
while wallets and history keep working. `isCreditPurchasesDisabled(error)`
names it, and the default skin's `WalletPanel` / `SubscriptionCard` draw it as
an info notice (`billing-purchases-disabled`) instead of a failure with a
retry.

## Extension seams (frontend-standard §7)

- Client is injected via `<BillingProvider>` / core's `StapelConfigProvider`
  (per-module override) — pairs never hard-import a client.
- Flow deps are injected through `create<X>Flow(deps)` factories.
- The headless layer is fully replaceable (copy-and-own).

## TODO after scaffold

1. `pnpm install && pnpm gen` — materialize the generated surfaces.
2. Alias the stapel-billing schemas you use in `api/types.ts`.
3. Add read hooks + mutations in `model/` and a persist/optimistic policy.
4. Once stapel-billing annotates `@flow_step`, scaffold flow machines from
   flows.json and put them under `gen:flows:check`.
5. Fill `MODULE.md`'s machine table and link the SA-doc flows.
