# @stapel/analytics

The Stapel analytics facade **implementation** (analytics-standard §1–2):
consent gate, PII guard, offline queue with batched fan-out, provider adapters
(console + the Stapel collector), the typed event layer (`defineEvent` /
`tracked` / `useTracked`), and the interaction seam (`useInteraction`,
`defineMark`, test ids behind a switch, the `stapel-events` bin).

## Why a separate package (and why the seam stays in core)

Mandatory analytics is a **stapel-studio policy, not a framework requirement**:
apps scaffolded by stapel-studio always wire `@stapel/analytics`, so funnels,
consent, and PII guarding exist from the first commit. OSS consumers of the
`@stapel/<module>-react` pairs are free to bring their own provider instead —
the pairs only depend on the `Analytics` **type seam** in `@stapel/core`
(threaded through context; the `stapel/no-direct-analytics-provider` eslint
rule keeps vendor SDKs out of app code either way).

Dependency direction is one-way: `@stapel/analytics` → `@stapel/core`. Core
keeps the types (`Analytics`, `AnalyticsProvider`, `EventDef`, …), the context
plumbing (`AnalyticsContext`, `useAnalytics`), and the flow-machine
auto-instrumentation hook (`trackFlowStep`); this package implements them.

Versioning: frontend-infra scheme (independent of the pair⇄backend minor
tracking) — starts at 0.1.0.

## Install

```
pnpm add @stapel/analytics @stapel/core react
```

## Use

```ts
import {
  createAnalytics,
  consoleProvider,
  stapelCollectorProvider,
} from "@stapel/analytics";

const analytics = createAnalytics({
  providers: {
    stapel: stapelCollectorProvider({ client, writeKey: "wk_…" }),
    console: consoleProvider(), // dev
  },
  registry: eventsJson.map((e) => e.name), // dev warning; hard gate = eslint
  piiGuard: "strip", // email/phone-like prop values → "[redacted]"
});

analytics.track("cart.checkout", { total: 42 });
analytics.identify(user.id, { plan: "pro" }); // id is SHA-256-hashed first
analytics.page("pricing");
await analytics.setConsent("granted"); // "pending" buffers, "denied" drops
```

Hand the instance to core's provider — `<StapelProvider analytics={analytics}>`
(or `<StapelConfigProvider analytics={analytics}>`) — and every pair's flow
machines auto-instrument their funnels (`flow.<id>.<step>` with `{phase}`).

### Typed events (frontend-guardrails §3)

```tsx
import { defineEvent, prop, useTracked } from "@stapel/analytics";

const planSelected = defineEvent({
  name: "pricing.plan.selected",
  description: "User picked a plan",
  props: { plan: prop.oneOf(["free", "pro", "team"], "Plan code") },
});

const { tracked } = useTracked();
<Button onClick={tracked(planSelected, { plan }, startCheckout)} />;
// facts known only when it fires: props as a function of the handler's args
<DndContext onDragEnd={tracked(cardMoved, (e) => ({ to: String(e.over?.id) }), move)} />;
```

`defineEvent` declarations are statically projected into each package's
`events.json` (`pnpm gen:events`, drift-gated) — the registry, the report, and
the lint read the meta without running the app.

## The interaction seam

Every element that reacts to a person goes through one seam. Its declared
identity is the event (or, for elements that record nothing, a mark), and the
test id is derived from it: `name`, or `name#key` for one instance.

```tsx
import { defineEvent, defineMark, prop, useInteraction } from "@stapel/analytics";

const appealOpened = defineEvent({
  name: "appeals.list.item.opened",
  description: "An appeal row was opened",
  props: { state: prop.oneOf(["new", "in_progress"], "Appeal state") },
});
const appealStatus = defineMark({ name: "appeals.detail.status", description: "Status chip" });

const ix = useInteraction();
<Button {...ix(appealOpened, { onClick: open }, { key: appeal.id, props: { state } })} />;
<span {...ix.mark(appealStatus, appeal.id)} />;
<button {...ix.flow(signInSubmit, { onClick: submit })} />; // the flow machine records
<textarea {...ix.untracked(replyDraft, "typing", { onChange })} />;
<div {...ix.scroll(appealsListScrolled)} />;
useSwipeable(ix.handlers(rowSwiped, { onSwipedLeft: archive }));
```

- `ix(event, handlers, opts)` wraps every handler given and records once per
  call, with `kind` (`click`, `submit`, `select`, `drag`, … from
  `HANDLER_KINDS`, by handler name) as a prop. `opts.props` may be a function
  of the handler's arguments; `opts.key` only shapes the test id.
- `ix.untracked` takes a closed reason: `typing`, `stream`, `passthrough`,
  `overflow`.
- `ix.scroll` records the deepest of 25 / 50 / 75 / 100 % reached, once the
  scroll settles (150 ms) and only when a deeper bucket was reached; at most
  five records per mount. Declare `depth: prop.number(…)` and
  `reached_end: prop.boolean(…)` on the event. `useScreenScroll(event)` does
  the same for the page, one sampler per route; mount it once in the shell.
- Without an analytics instance the handlers run unchanged, nothing is
  recorded, and `stapel.analytics NOT ARMED` is logged once in development.
  The seam never throws and never delays a handler.
- `data-testid` appears only while the provider's switch is on. The scaffold
  writes `<StapelProvider testIds={import.meta.env.VITE_STAPEL_TEST_IDS === "1"}>`:
  dev and e2e builds set the variable, production does not.
- antd: Button, Switch, Checkbox, Radio, Segmented, Select, TreeSelect,
  Cascader, Tree, Transfer, Rate, Tabs, Collapse, Steps, DatePicker,
  TimePicker, ColorPicker, Upload, Pagination, Table, Tag, Input (Search,
  TextArea, OTP) and Modal forward the spread `data-testid` to a DOM node;
  Calendar, Slider and Popconfirm do not (tag a wrapping element; confirm
  through the skin's `SkinConfirm`). Measured on antd 6.5 in
  `test/antdTestIds.test.tsx`.

The hub caps each event name at 20 records per 10 s (`rateLimit`; drops logged
as `stapel.analytics throttled <name> <n>`) and drops a string prop longer than
64 characters or holding whitespace (`stapel.analytics pii rejected <name>
<prop>`; thrown under `NODE_ENV=test`; option `freeText`). The shared vectors
are `test/fixtures/sampling-vectors.json`, run unchanged by stapel-kmp.

### Projecting an app's declarations: `stapel-events`

```
npx stapel-events gen --src src --out events.json
npx stapel-events --check --src src --out events.json   # in the lint gate
```

Output, sorted by name: `{ "events": [{ name, description, props, kind:
"event" | "mark", flow?, file, line }] }` — the input of
`stapel-ui-canon registry`. `--check` fails on drift, on a declaration that is
not literal, on a name outside `<area>.<object>[.<part>…].<action>` and on a
name declared twice; zero files checked is a failure. Needs `typescript` in
the app.

### E2E helpers: `@stapel/analytics/testing`

Wire `recordingProvider({ expose: true })` into the e2e build's analytics, then:

```ts
import { act, bindScenario, scenario, see } from "@stapel/analytics/testing";

test(...scenario(entry, "phone"), async ({ page }) => {
  bindScenario(page, { scenario: entry.id, variant: "phone" });
  await act(page, appealOpened, { key: "A1" }); // click + exactly one record
  await expect(await see(page, appealStatus, "A1")).toHaveText("new");
});
```

Each `act` / `see` on a bound page appends `{scenario, variant, id, kind}` to
`build/ui-canon/coverage.jsonl` (`STAPEL_UICANON_COVERAGE` overrides).

## Bring your own provider

Implement `AnalyticsProvider` (from `@stapel/core` or re-exported here) and
register it — provider SDK imports belong ONLY in a provider-adapter module
(`analytics/providers.*`), which is the single carve-out the
`no-direct-analytics-provider` rule allows.

MIT © Stapel contributors
