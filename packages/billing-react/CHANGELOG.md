# @stapel/billing-react

## 0.16.0

### Minor Changes

- f709653: Checkout and the portal open only a web address. The address in the result of the checkout and portal hooks is resolved, or null. Upgrade: `checkout_url` and `portal_url` in those results are now typed `string | null`. The other fields of those results are typed optional, since an answer may come without a body. Requires `@stapel/core` 0.39.0 or newer.

## 0.15.1

### Patch Changes

- 8860038: Regenerated from stapel-billing 0.29.2: new error code `error.409.plan_not_purchasable`, a `409` response on the checkout operation and its description (no existing type changed).

## 0.15.0

### Minor Changes

- 9bed84c: Follow stapel-billing 0.29.0. The default skin gains `PaymentReceipt` (the amount, who was paid and the cash desk, both required on the payment since 0.29; a payment waiting for review says why in words and whether the provider took the money; one an operator recorded as unpaid says so) and `PaymentNotice` (both shapes of `error.409.reference_not_payable`: another payment holding the reference, `payment_in_progress` or `paid`, and the host's quote refusing items). The model gains `referenceNotPayable` / `isReferenceNotPayable`, `paymentStatusKey` / `paymentStatusTone` / `paymentReviewReasonKey`, `useBillingCapabilities` (`GET capabilities`) and the `BillingCapabilities` and `PaymentReviewReason` types. en, ru and es texts for all of it.

## 0.14.0

### Minor Changes

- ebe14cf: Follow stapel-billing 0.26.2: reference payments (`usePaymentOptions`, `usePaymentQuote`, `useCreatePayment`, `usePayment` with watch polling, `useMyPayments`, `useScopePayments`, `useRefundPayment`, `useMockPayment`) with typed wire aliases and query keys; `isCreditPurchasesDisabled` / `isPaymentAmountChanged`. The default skin renders `error.501.credit_purchases_disabled` from checkout, the portal and cancel as an info notice instead of a failure. Error bundles gain the payment codes and `error.403.delegation_scope` in en/ru/es.

## 0.13.0

### Minor Changes

- c98dc6e: The wire value → i18n key tables are exported from the root for any skin: `transactionTypeKey`, `debtReasonKey`, `subscriptionStatusKey`, `subscriptionStatusTone`, `titleCaseSlug`, type `StatusTone`. The default skin reads the same functions.

## 0.12.1

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.12.0

### Minor Changes

- Pin to stapel-billing 0.19.0. The generated surface grows `POST
/checkout/simulate` (`SimulatedCheckoutRequest` / `SimulatedCheckoutResponse`):
  staff buy a credit package without a card and the real post-payment path runs.
  The gate is `IsStaffUser`, checked server-side on every call, never a setting —
  so a deployment never behaves differently because of a variable, and a forged
  body can still only ask for a package, never for a number.

  No client method and no hook: the endpoint is staff tooling, and nothing in
  this pair calls it. The types are there for a host that wants to.

## 0.11.0

### Minor Changes

- 6d59bcd: `<Subscription>` asks the SERVER whether the subscription is active.

  `isActive` was `status === "active" || status === "trialing"` — a client-side
  copy of a list that belongs to the backend, computed from a field that cannot
  carry the answer. `status` is the provider's value MIRRORED, so a row whose
  renewal webhook never arrived reads `active` for as long as nobody notices,
  and every skin gated on this bag showed a lapsed subscriber an entitled
  account. stapel-billing computes `is_active` from `current_period_end`
  against the clock that actually bills, and sends it on `GET /subscription`.

  - `isActive` now reads `is_active` when the server sends it, and falls back to
    the old status rule only when it is absent — a server older than the field
    behaves exactly as before.
  - New `isPaid` (`boolean | null`) carries `is_paid`: is there a provider
    subscription behind this row at all. `plan`/`status` cannot say it — an
    account that never subscribed reads `plan: "free", status: "active"` — so
    this is the field a cancel button belongs behind. `null` where the server
    does not send it: not knowing is not `false`.

  `SubscriptionBag` gains a member, so a host that spreads the bag into its own
  typed object sees one new optional decision, not a break.

## 0.10.5

### Patch Changes

- 1f8df08: Regenerated against **stapel-billing 0.16.1**: the pin was two minors behind
  (0.14.0), which failed the fleet's contract-freshness gate. The declared
  backend contract moves from `>=0.14 <0.15` to `>=0.16 <0.17` in
  `manifest.json` and `llms.txt`.

  Nothing on the wire changed — `docs/schema.json`, `docs/errors.json` and
  `docs/flows.json` are byte-identical across 0.14.0..0.16.1. The three
  releases in between are server-side only: 0.15.0 adds `manage.py
billing_grant_credits` and an `INTERNAL_ACCOUNT_POLICY=meter_only` staff
  metering mode (a terminal grant path and an admin-only switch), 0.16.0 adds
  a freshness gate on the notification subscribers 0.14.0 shipped
  (`NOTIFY_MAX_AGE_SECONDS`, refuses to mail a stale replayed fact) plus a
  required `created_at` on the internal `payment.failed` event — an
  event-payload field, not part of `docs/schema.json`, which this REST pair
  does not read — and 0.16.1 fixes the admin grant action's own resubmission
  message. No route, field, required set or error code in this package moves.

## 0.10.4

### Patch Changes

- bcc7dd5: Regenerated against **stapel-billing 0.14.0**: the pin was two minors behind
  (0.12.1), which failed the fleet's contract-freshness gate and blocked every
  writer's CI in this repo. The declared backend contract moves from `>=0.12
<0.13` to `>=0.14 <0.15` in `manifest.json` and `llms.txt`.

  **Wire changes, additive only.** `SubscriptionResponse` gains three optional
  fields — `cancel_at_period_end`, `is_paid`, `is_active` — computed
  server-side (0.13.0: a subscriber who cancels stays `status="active"` for the
  remainder of the period, and the auto-created free-plan row also reads
  `status="active"`, so neither field alone can say "is there a paid,
  currently-entitling subscription here"). None of the three is in the
  schema's `required` list, so a host still on 0.12.x sends a body without them
  and nothing here breaks. `POST /subscription/cancel` gains a `409` response
  (`error.409.subscription_not_paid`, ru/es translated) for a caller with no
  paid subscription to cancel. No operation renamed, no field removed, no
  response shape narrowed. `docs/flows.json` is unchanged for the HTTP surface
  this pair reads; 0.14.0's own additions (payment/subscription notification
  subscribers, two newly-registered Stripe events) live entirely server-side
  and inside `subscription.changed`/`payment.completed` event payloads, which
  this REST pair does not consume.

  **Not fixed here.** `<Subscription>`'s headless `SubscriptionBag.isActive`
  (`packages/billing-react/src/headless/Subscription.tsx`) still derives
  "active" from `status === "active" || status === "trialing"` alone, which
  reads true for the auto-created free-plan row too — the same client-side
  inference the backend's own `is_active`/`is_paid` fields exist to replace.
  The pair does not read either new field anywhere. Left to the component's
  owner; not touched by this contract-pin bump.

## 0.10.3

### Patch Changes

- Regenerated against the stapel-billing 0.12.1 contract. Nothing in the pair moved: `docs/schema.json`, `docs/errors.json` and `docs/flows.json` are byte-identical to 0.12.0, so the generated types, endpoints, error catalogue and i18n bundles come back unchanged, and the declared range stays `>=0.12 <0.13`. The pin moves so the pair is checked against the contract its hosts now run.

  What 0.12.1 changes on the server, for a host reading this pair's hold flow: a hold that was **released or expired** re-arms under its idempotency key — replaying the same `Idempotency-Key` opens a new hold instead of handing back the resolved one. `hold_already_resolved` therefore now means **captured** only. A host that treated that code as "this reservation is finished, whichever way" should read it as "the credits are already spent"; the released and expired cases now succeed on the replay.

## 0.10.2

### Patch Changes

- 218eee5: Regenerated against **stapel-billing 0.12.0**: the declared backend contract moves from `>=0.11 <0.12` to `>=0.12 <0.13` in `manifest.json` and `llms.txt`.

  Nothing on the wire changed — `docs/schema.json`, `docs/errors.json` and `docs/flows.json` are byte-identical between the two releases (0.12.0 adds a server-side `user.merged` consumer that folds a merged guest's credit lots, holds, debts and ledger into the surviving account, which a host observes only as a wallet that gained rows), so no type, endpoint, i18n key or error code in this package moved. The published 0.10.1 still announced `>=0.11 <0.12`; this release is that range, shipped.

## 0.10.1

### Patch Changes

- f79bdc3: tokens-antd: a gated control is semantically off and interactively ALIVE — it can be tapped, focused, and can say why it will not do the thing

  `GatedControl` handed callers `bind.disabled` and its own JSDoc told them to spread it straight onto the control. That produced an html-`disabled` element, which fires no events in any browser: it cannot be clicked, cannot take focus, cannot be described to a screen reader that never reaches it, and cannot carry the one gesture that mattered — the tap that should open the sign-in door standing behind the gate. Every gated control across the ~20 pairs using it was inert, and the wrong instruction was half the defect: the docs taught the shape that broke it.

  Measured on a live deployment: an anonymous visitor taps the favourite heart and nothing happens at all — no sentence, no tooltip, no door (walker defects D45/D72).

  **The corrected contract.** While the gate is shut a control is now `aria-disabled="true"` and NOT html-disabled, so it stays focusable and keeps receiving events. The ACTION is suppressed by `GatedControl` itself, in a capture-phase wrapper (`display: contents`, so no pair's layout moves by a pixel): the caller's `onClick`, keyboard activation, typing, IME input, paste and drop are swallowed before the control sees them. Callers write their handlers exactly as if the gate did not exist. The activation comes back as the new `onBlockedActivate`, which is where a pair opens its door. The reason stays where it was — visible text wired by `aria-describedby` — and where a `PaneGate` pools it into one footnote, the gesture now brings a `role="status"` copy of the sentence back to the control it belongs to. A blocked `GatedButton` keeps antd's exact disabled paint (its own `-disabled` class, which sets no `pointer-events`), so nothing about any screen looks different.

  `GatedControlProps.whenBlocked` holds the two deliberate opt-outs, neither of them the default:

  - `"inert"` — html `disabled`, for the rare control that must be switched off at the browser level. `attributes-react`'s catalogue lock is the one place in the fleet that asks for it, and now says so.
  - `"annotate"` — the control stays fully usable and only gains the sentence, for a gate that judges the VALUE rather than refusing the person: `calendar-react`'s slot-length field must stay editable, because editing it is how the reason goes away, and `search-react`'s sort must still pick the options that are not the blocked one.

  `useBlockedButtonClassName()` is exported for render-prop call sites that paint their own button and want the same unavailable look rather than a second grey.

  **⚠️ The readiness-signal hazard, and its cure.** `element.disabled` is now permanently `false` on every gated control in the fleet. Any test using it as a readiness signal — `await waitFor(() => expect(save.disabled).toBe(false))`, meaning "wait until this is allowed" — returns instantly and mis-times SILENTLY: every assertion after it reads an unseeded component, and the failure looks like broken product logic rather than a gate that had not opened. One pair's suite went green → 21 failures across unrelated files on exactly this. Wait on the stamp instead, which is what such a wait was always asking:

  ```ts
  await waitFor(() =>
    expect(
      screen.getByTestId("save-gate").getAttribute("data-stapel-gated")
    ).toBe("available")
  );
  ```

  `data-stapel-gated="available" | "blocked"` is on the wrapper of every gated control in all three modes (`GatedButton` names it `<testId>-gate`). For a point assertion on one element, read `aria-disabled`. Never `disabled`.

  **ChoiceChips** carried the same defect on its own chips and is fixed the same way: a chip at the cap is `aria-disabled` and focusable, and the tap is refused in the handler, so the row's sentence reaches a keyboard.

  **The consumers.** Every `GatedButton` call site (64 imports across 20 pairs) is fixed with no code change — the correction is in the substrate. The render-prop call sites that consumed the binding field-by-field now spread it whole: `billing-react`'s auto-recharge switch, `calendar-react`'s RSVP buttons, `moderation-react`'s sanction checkbox, `notifications-react`'s push switch, `attributes-react`'s at-max add button. `tasks-react`'s assignee picker is a host slot rendering its own control out of reach of the suppression, so it is handed a plain verdict on purpose. `workspaces-react` had two hand-rolled gates that never went through `GatedControl` at all — a row-action column and the create button on a failed roster read — and both now use the same anatomy.

## 0.10.0

### Minor Changes

- 57bd738: Billing skin: close the VISUAL3 blockers and delete the legacy harness stories.

  **The two blockers.** A `past_due` subscription drew its "Payment overdue" chip
  in GREEN — the card asked "is it cancelled?" and painted every other answer as a
  success. Tone now comes from the state, in one table beside the label
  (`subscriptionStatusTone`), so five statuses have five decided readings and an
  unknown one is drawn neutral rather than guessed. And a catalogue 503 the
  pair has no key for (`error.503.service_unavailable`) rendered as that raw code,
  wrapped mid-token; core's HTTP status floor answers it now, and a regression
  test keeps any `error.*` key and any snake_case enum off the rendered page.

  **The harness stories are gone**, not supplemented: `billing.provider`,
  `billing.wallet`, `billing.pricing_table` and `billing.subscription` — four
  `state.step` chips that still printed `1240 USD` beside the real skin — are
  deleted, and the surviving default-skin demos declare the headless exports they
  cover. The demo harness lost its `DemoCard`/`StepBadge`/`DemoButton` chrome with
  them.

  **Screen fixes.** The "Best value" badge moves inside the offer card (as a
  `Badge.Ribbon` it hung off the card's right edge and a 390px viewport clipped it
  away). The debt is stated ONCE above the shop instead of once per offer card,
  and each offer now says what it would LEAVE — a different number on every card.
  Automatic top-up switches its whole group off when the shop answers with no
  packages, states that reason once, and stops contradicting itself in
  consecutive sentences. The purchase button is `large` and spans the card on a
  phone. The billing page gets a real heading hierarchy (page → section → column
  label) and, on a narrow layout, a row of section anchors, so the ledger is one
  tap away rather than seven viewports of scroll. A debt row is two lines instead
  of a `·`-joined run-on. The demo ledger reconciles: it ran to
  "Balance after: −40" beside a stated balance of 1,240.

  **i18n.** `billing.pricing.settles_debt` is replaced by
  `billing.pricing.debt_note` and `billing.pricing.spendable_after_debt`; new
  `billing.wallet.sections_label` and `billing.wallet.package_none`. All in en,
  ru and es with their CLDR plural categories.

## 0.9.0

### Minor Changes

- 80617e9: The wallet becomes a product: two credit pools, the debt, the subscription, auto-recharge and the ledger.

  The backend's whole 0.8 → 0.11 arc reached the model layer and stopped before the skin. Five of eight
  caller-facing operations had hooks and no pixels; `GET /wallet/transactions` had no consumer anywhere.

  **The two pools.** A wallet holding 840 bought credits and 400 that die on the 1st rendered as "1240 USD".
  It now renders as two lines with their fates in words, and `creditPools()` has no field that could spell
  their sum. The split is on `expires_at`, not `source` — a bought credit a deployment expires is an
  expiring credit. The deadline is still the server's `expiring_soon`, never a client-side scan.

  **The debt** (`debts[]` / `debt_outstanding`, new in 0.11.0) is stated with what it will do to the next
  credits, and every offer in the shop says how many of ITS credits are already spoken for.

  **New default skins** — `SubscriptionCard`, `WalletSettings`, `TransactionHistory` — filling two §54 holes
  and spending seven i18n keys that were written, translated and rendered by nothing. `BuyOptions` reads
  `useSubscription` and no longer offers the plan the caller already holds; its columns are sized by the
  ELEMENT, not the viewport, so the shop in a narrow panel gets the narrow layout.

  **Spanish is real.** All 31+ pair-owned UI keys are translated; `es` shipped Spanish errors inside an
  English screen before. Counts go through `tPlural` (CLDR families, four forms in Russian) instead of
  `credit(s)`.

  **Breaking (pre-1.0 = minor):** `/default` no longer exports `BillingSkinTheme` or its own `ErrorAlert` —
  both come from `@stapel/tokens-antd/skin` (`SkinTheme`, `ErrorAlert`), one reviewed copy for the fleet,
  reactive to the document's live `data-theme`. Peer floors are now `@stapel/core >=0.18.0` and
  `@stapel/tokens-antd >=0.6.0`. `WalletCredits` gains `debts` / `debtOutstanding` as LoadStates, so a
  custom `WalletBag` consumer implementing the interface by hand must supply them. Schema regenerated
  against stapel-billing 0.11.0; contract pin `>=0.11 <0.12`. New nav entry `account.billing`.

## 0.8.0

### Minor Changes

- 7133acd: The wallet stops being a number: lots, holds, the next deadline, and both ways to buy on one screen

  stapel-billing 0.8.1 turned a balance into a set of credit lots with expiry
  dates, and `GET /wallet` now carries `lots[]`, `holds[]` and `expiring_soon`
  beside the scalar. The pair catches up:

  - `useWallet` exposes `lots`, `holds` and `expiringSoon` as `LoadState`s, so a
    wallet read that FAILED can never be drawn as a wallet with no credits.
    Everything is the server's: the lots keep the spend order the backend debits
    in (`expires_at ASC NULLS LAST`) and `expiringSoon` is the server's own
    `expiring_soon` — no client-side re-sort, no second implementation of a rule
    that already has one. The three wire fields are optional, so a host still on
    a 0.7.x server reads an answered, empty structure rather than a broken one.
    Additive: the hook still returns the query result every existing call site
    reads.
  - New `@stapel/billing-react/default` subpath: `<WalletPanel/>` — the balance,
    "N credits expire on &lt;date&gt;" when something does, the reserved credits
    stated separately (`balance` already excludes them), and the two ways to buy
    side by side. Both columns print the same derived number — price per credit —
    and the plan's is the lower one, said out loud as "save N% per credit"
    against the best package. Loading, empty and failed are three different
    screens on both reads, and a wallet outage does not take the way to buy
    credits down with it. `antd` and `@stapel/tokens-antd` are OPTIONAL peers;
    the main entry stays visual-opinion-free and antd-free.
  - `packageOffer` / `planOffer` / `bestPerCredit` / `perCreditSavingsPercent`
    and the `Intl` formatters are exported from the main entry, for a host that
    draws its own shop: the comparison is business logic, not styling. It refuses
    to divide by zero credits and refuses to compare across currencies.
  - New wire types `CreditLot`, `CreditHold`, `ExpiringCredits` (+ the
    `CreditLotSource` / `CreditHoldStatus` narrowings), and ru/en copy for every
    new key.

## 0.7.1

### Patch Changes

- a8bd3f4: Raise the `@stapel/core` peer floor to the version that actually exports what each package imports.

  `@stapel/workspaces-react` 0.15.0 shipped declaring `>=0.12.0` while importing
  `LoadState`, which core did not export until 0.13.0. npm installed it happily;
  the host's typecheck then failed on a type the package's own `.d.ts` referenced
  and the host could not resolve. Nine packages were wrong the same way — most by
  a wider margin (`recordings-react` allowed 0.3.0).

  Nothing here could have caught it by building: in this monorepo every package
  compiles against the workspace core, always the newest one, so a declared floor
  is never the version anything is compiled against. `pnpm check:peer-floors` now
  reads each package's imports from `@stapel/core`, asks core's own tagged history
  which release first exported each name, and fails when the floor is older —
  wired into CI **and** the publishing path, since a gate only on the merge path
  does not stop a release.

  Also invalidates the workspace audit query after an invite, a role change and a
  removal: the history sits beside the roster and an admin who acts on one expects
  to see it in the other. Its key is its own root, so the members invalidation did
  not reach it.

## 0.7.0

### Minor Changes

- 400f9e6: A pricing table whose catalogue read failed no longer tells customers the shop sells nothing: `PricingTableBag` hands out one `state: LoadState<PricingCatalog>` — packages and plans arrive in the same `GET /products` body, so a single state is the only honest shape — instead of pre-flattened `packages` / `plans` / `isLoading`, and gains `refetch()` so the failed arm has a retry. `isError` / `error` survive but now describe the checkout WRITE only.

  Render the catalogue through `matchList(mapLoad(state, (c) => c.packages), …)`, whose four required arms keep "loaded and genuinely empty" and "the request failed" from sharing a branch. New keys `billing.pricing.error` / `billing.pricing.retry` (en + ru).

## 0.6.0

### Minor Changes

- a5b8faa: Spanish ships as a locale of the pairs: the `./i18n/es` subpath

  Each of these five pairs gains a generated Spanish error bundle
  (`src/i18n/generated/errors.es.gen.ts`) and the `@stapel/<pair>/i18n/es` subpath
  that makes it reachable — `registerXI18nEs(engine)`, mirroring the existing `ru`
  contour. Key counts, complete over each backend's error registry by
  construction: auth 127, workspaces 67, profiles 53, billing 53,
  notifications 43.

  **Declared coverage — read this before adopting.** The `es` bundle translates
  the BACKEND ERROR CODES only. The pairs' own UI copy (`AUTH_I18N_KEYS` and its
  siblings) has no hand-written Spanish yet, and `registerXI18nEs` deliberately
  registers the en floor UNDERNEATH the Spanish texts, so those keys resolve to
  their English text — never to a raw key. A Spanish-speaking user therefore reads
  Spanish error messages and English UI copy. That boundary is asserted in each
  pair's `test/i18nEs.test.ts`, not left to be discovered. Hand-written Spanish UI
  copy lands later, additively: the subpath and the `xI18nBundleEs` export keep
  their names and shapes when it does.

  The locale stays out of the main entry (size-limit budget per subpath + a
  module-graph purity test), so hosts that never register it carry none of it.

  Regenerated against bumped contract pins — auth v0.20.1, notifications v0.7.1,
  billing v0.6.1, workspaces v0.22.1 (profiles was already pinned at v0.12.0,
  which already carried its catalogue). Besides the catalogues, those pins bring:

  - **auth** — two new error codes, `error.403.privileged_account` and
    `error.403.registration_closed`; and the OTP `code` field's documented length
    goes 4 → 8 digits across the password/TOTP/disable-otp request bodies. In the
    emitted TypeScript this is a doc-comment change only (`maxLength` is a runtime
    validation, not a TS type), so no generated type moved.
  - **workspaces** — one new error code, `error.503.profiles_not_configured`: the
    deployment-has-no-profiles-service half of the member-rename 503, distinct
    from `error.503.profiles_unavailable` (the call was made and failed).
  - **notifications** — the push-token register/unregister permission is restated
    as `IsNotAnonymousUser`; OpenAPI description prose only.
  - **billing** — nothing but the catalogue and the backend-version pin.

  No path, method, field or type was added, removed or retyped in any pair's
  generated `schema.ts`. `calendar-react` and `recordings-react` are deliberately
  untouched: `stapel-calendar` and `stapel-recordings` ship no locale catalogues at
  all (they have no Russian either), and a fabricated empty Spanish file would only
  make the set look uniform.

## 0.5.0

### Minor Changes

- 6ef6c44: Gate top-level "the caller's own …" query hooks on `@stapel/core`'s new
  `useActiveSessionReady()` (owner-diagnosed live incident, 2026-07-17): a hook
  with no natural `enabled` condition of its own (`useWorkspaces`, `useWallet`,
  `useTransactions`, `useSubscription`, `useNotificationFeed`/
  `useInfiniteNotificationFeed`, `useCalendar`/`useEvents`/`useAvailability`,
  `useRecordings`) fires the instant a component mounts — which used to race a
  session still bootstrapping and read a live one as "expired". Detail hooks
  keyed by an id (`useWorkspace`/`useMembers`/`useEvent`/`useRecording`) now
  ALSO gate on session readiness in addition to their existing non-empty-id
  check, since an id can be known synchronously (e.g. a URL param) before the
  session settles.

  Deliberately NOT gated: `useCatalog` (billing) and `useLanguages` (profiles,
  unaffected by this changeset but worth noting for symmetry) — both are
  public reference lists a signed-out visitor legitimately needs.

  Zero manual wiring at any call site: `useActiveSessionReady()` reads
  whichever `SessionManager` a session-owning module (e.g.
  `@stapel/auth-react`'s `createAuthRuntime`) registered as "active", and
  defaults to `true` (never blocks) when no such module exists in the host at
  all.

## 0.4.3

### Patch Changes

- ae57230: v1 canon sweep §60 (api-versioning.md §2, §6): regenerated schema.ts /
  flows / manifest / llms.txt against the backends' `/…/api/v1/` contracts;
  gen scripts and manifest tag prefixes repointed to `/api/v1/`; documented
  `baseUrl` examples and the auth QR same-origin guard now use
  `/<mod>/api/v1/`. Public TS types unchanged — only the fetch base / path
  literals carry the new version segment. Mount your runtimes at
  `/<mod>/api/v1/`.

## 0.4.2

### Patch Changes

- ca3ba45: Re-pin to the stapel-billing `v0.4.9` contract. The 0.4.9 release refines the
  semantics of `current_period_end` (the subscription's period-end timestamp); the
  contract _shape_ is unchanged, so the generated surface is byte-identical and
  this is a documentation/pin patch only. `backend.contract` stays `>=0.4 <0.5`.
- 2fa025a: §17 arch-contract-pipeline Wave 2 + Wave 3 — the five original pairs are now
  self-contained per-module contracts, aligned to their backend minor.

  **Wave 2 (contract isolation).** Each pair generates its typed surface from its
  backend module's OWN committed `docs/{schema,flows}.json` (byte-identical to the
  former monolith slice) instead of the unified monolith aggregate:

  - `gen:api` emits a package-LOCAL `src/api/generated/schema.ts` per pair (via the
    `API_SCHEMA`/`API_OUT` knobs — the calendar/recordings §17-native shape);
    `api/types.ts` aliases `components` from `./generated/schema.js`, no longer from
    `@stapel/core`. `@stapel/core` stays a RUNTIME peer (client / react-query),
    not the type source.
  - `gen:flows` reads `../stapel-<mod>/docs/flows.json`; `gen:manifest` reads the
    per-module `docs/schema.json`. Public types are unchanged — the repoint is a
    zero-diff source-swap (byte-identity proven), so no consumer breaks.

  **Wave 3 (version scheme B).** Each pair's minor now tracks its backend minor:
  `auth-react → 0.5.0` (stapel-auth 0.5.x), `notifications-react → 0.3.0`,
  `profiles-react → 0.3.0`, `billing-react → 0.4.0`, `workspaces-react → 0.3.0`.
  `manifest.backend.contract` records the one-minor compatibility window
  (`>=0.5 <0.6` etc.), auto-derived from the backend `pyproject.toml`.

- 4e6f442: Internal plumbing swap (slim wave §21/S2) — the pair's stamped
  `model/runtime.ts` / `model/context.tsx` / `headless/<Mod>Provider.tsx`
  boilerplate (byte-identical across the six standard pairs) now binds
  `@stapel/core`'s `createModuleRuntime` / `createModuleContext` factories
  instead of carrying its own copy. Public API preserved exactly: same exported
  names and signatures (`create<Mod>Runtime`, `<Mod>Runtime`,
  `Create<Mod>RuntimeOptions`, `<Mod>RuntimeContext`, `use<Mod>Runtime`,
  `use<Mod>Api`, `use<Mod>Analytics`, `<Mod>Provider>`), same guard-hook error
  messages. No behavior change.
- c3482e7: README wave (slim wave §21/S4): every pair now documents its setup — a new
  Install + "Wire the app once" section built on core's `<StapelProvider>`
  (previously only auth-react's README showed any wiring, as a 5-level provider
  nest). auth-react's wiring example moves to the one-provider shape with the
  `queryRuntime`/`i18n` escape hatches spelled out.
- d3232a9: Zero-flow scaffolding removed (slim wave §21/S3). These six backends annotate
  no `@flow_step`, so `gen:flows` now skips emission for them and the pair's
  `src/flows/generated/` files are gone. The public flow surface is preserved
  exactly by a tiny hand-written shim (`src/flows/registry.ts`): `<MOD>_FLOWS`
  (still `{}`), `<Mod>FlowId`/`<Mod>FlowSpec` (still `never`), `FlowEndpoint`,
  and `flowEndpoints` keep their names, types, and behavior. `toFlowError` and
  the core flow-machine re-exports are untouched. No public-surface delta; the
  generated registry returns automatically once the backend documents its first
  flow.

## 0.1.0

### Minor Changes

- 6aa342d: Russian locale as an opt-in `@stapel/billing-react/i18n/ru` subpath
  (i18n-shipping wave 2, following the auth-react etalon — wave 1).

  - `errors.ru.gen.ts` — generated per-locale error bundle, auto-discovered by
    the shared `gen-errors.mjs` driver from stapel-billing's
    `translations/errors.ru.json` catalog. `pnpm gen:errors:check` remains the
    drift gate; existing en outputs are byte-identical.
  - `@stapel/billing-react/i18n/ru` — `billingI18nBundleRu` (generated backend
    ru + hand-written ru UI copy) and `registerBillingI18nRu(engine)`, which
    registers the en floor UNDER the ru texts so a missing key degrades to
    English, never to a raw key. Host bundles registered after the pair's win
    (merge-priority convention, now documented on `registerBillingI18n`).
  - Tree-shake purity is gated twice: the main-entry size-limit budget is
    unchanged (the ru locale is not in its graph; the ru subpath is its own
    chunk with its own budget) and `test/i18nRu.test.ts` walks the compiled
    `dist/index.js` module graph asserting the ru modules never appear.

- f1fdc52: New headless React flow pair for **stapel-billing** — the third pipeline pair
  after notifications and profiles (scaffolded by `stapel-new-react-lib`, tools
  0.8.2). Business + state only, zero visual opinion, built on `@stapel/core`'s
  StapelClient.

  - **API surface (`billingApi`)** — eight typed operations over the signed-in
    billing endpoints: `getWallet` / `updateWallet` / `listTransactions` /
    `getCatalog` / `createCheckout` / `getSubscription` / `cancelSubscription` /
    `getCustomerPortal`. Wire types alias the generated `@stapel/core` schema
    (one documented correction: the `SubscriptionStatus` union narrows the
    backend's bare `status` string). The service-to-service `POST /internal/debit`
    and `POST /webhooks/stripe` are intentionally excluded — machine-to-machine
    surfaces, not part of the signed-in UI.
  - **Model hooks** — read hooks `useWallet` / `useTransactions` / `useCatalog` /
    `useSubscription` and write hooks `useUpdateWallet` / `useCreateCheckout` /
    `useCancelSubscription` / `useOpenCustomerPortal`, all under the namespaced
    `billingQueryKeys`. Payments are server truth, so no mutation is optimistic
    (frontend-core-architecture §2.6).
  - **Headless components** — `Wallet` (balance + auto-recharge settings),
    `PricingTable` (catalogue + Stripe Checkout redirect), `Subscription`
    (status + cancel + customer-portal link), plus the `BillingProvider` root.
    Each ships a demo (completeness gate green) and msw happy-path tests,
    including a negative payment case that surfaces a localizable
    `error.400.invalid_package`.
  - **i18n** — an English `billing.*` key bundle spread over the generated backend
    error fallbacks, so a `StapelApiError.code` never renders as a raw key.

## 0.0.0

- Scaffolded by `stapel-new-react-lib` from the auth-react etalon
  (frontend-standard §9, frontend-core-architecture §4 checklist). Layers
  api → model → flows → headless → i18n; drift-gated generated surfaces
  (flows registry, backend error map, manifest + llms.txt) via the shared
  monorepo `gen:*` drivers.
