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
analytics.identify(user.id, { plan: "pro" }); // SHA-256 of the id, never the id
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
<Input {...ix.field(replyEdited, { onChange })} />; // one edit on blur, never per keystroke
<textarea {...ix.untracked(replyDraft, "typing", { onChange })} />;
<div {...ix.scroll(appealsListScrolled)} />;
useSwipeable(ix.handlers(rowSwiped, { onSwipedLeft: archive, onSwipedRight: pin }));
```

- `ix(event, handlers, opts)` takes ONE counting handler and records once per
  call, with `kind` (`click`, `submit`, `select`, `drag`, … from
  `HANDLER_KINDS`, by handler name) as a prop. One action, one `ix` call: do
  not also wrap a Switch's `onClick` next to its `onChange`, or a submit
  button's `onClick` next to the form's `onFinish`. A second handler in one
  call is reported and passed through unrecorded. `ix.handlers` takes several
  handlers when each is a distinct act.
- `opts.props` may be a function of the handler's arguments; `opts.key` only
  shapes the test id and never reaches analytics.
- A prop that may be absent is declared `prop.optional(prop.id("…"))` (any
  builder inside): an emit omits it, instead of inventing a sentinel value
  such as `"none"`. Present, it is checked like any other. `events.json`
  carries `optional: true` on it; absent means required (the schema version
  stays 1: the key is additive). The KMP `PropSpec` has no optional flag yet.
- `ix.field(event, handlers)` returns wrappers typed as the handlers you gave
  (`onChange(e: ChangeEvent<HTMLInputElement>)`), or taking any arguments
  when none was given, so a wrapper component can pass the DOM event through.
- The returned handlers keep their identity across renders and always call the
  latest handler, so memo children and effects keyed on them do not churn.
- `ix.untracked` takes a closed reason: `typing`, `stream`, `passthrough`,
  `overflow`.
- `ix.scroll` records the deepest of 25 / 50 / 75 / 100 % reached since the
  container appeared (a new element is a new appearance), once the scroll
  settles (150 ms) and only for a deeper bucket; the extent is measured at the
  settle. Declare `depth: prop.number(…)` and `reached_end: prop.boolean(…)`.
  `useScreenScroll(event)` does the same for the page, one sampler per route;
  a settle pending when the route changes is discarded.
- Only the person's scrolling counts: a wheel or trackpad movement along the
  axis, a touch gesture whose first movement past the slop is along the axis
  (decided once per gesture, so a sideways swipe on a row is not the list's
  scroll), PageUp/PageDown/arrows/Home/End/Space outside a text field, a
  press on the scrollbar (for `useScreenScroll`: a press on the page root or
  in its scrollbar gutter). The mark lasts one settle window and every scroll
  inside it extends it (a fling after the finger lifts), but never past
  `SCROLL_FLING_MAX_MS` (1.5 s) after the last input. A scroll without one
  (the app pins a thread to its bottom, restores a position, animates a long
  way, content shrinks) moves the baseline: that depth is not recorded until
  the person scrolls back above it and down into it again. `ix.scroll`
  returns capture-phase input props (`onWheelCapture`, `onTouch*Capture`,
  `onKeyDownCapture`, `onPointerDownCapture`) next to `onScroll`; spread the
  whole result. A test that fires `scroll` must send an input event (a wheel,
  a key) first, or the scroll is the app's. A screen reader's scroll action
  has no input event and is not counted.
- `ix.scroll(event, { anchor: "end" })` measures depth from the bottom, for
  content pinned to its end (a chat thread, a log): scrolling up into history
  records 25 / 50 / 75 / 100 %, and `reached_end` means the beginning was
  reached. Use it instead of an untracked opt-out for live content.
- Without an analytics instance the handlers are returned unchanged, nothing
  is recorded, and `stapel.analytics NOT ARMED` is logged once in development.

### Privacy: structural for declared props, plus lint for props functions

What the seam refuses is structural, not a heuristic:

- a prop the event does not declare, and the reserved prop name `kind`
  (`defineEvent` refuses it at declaration time);
- a `prop.string` (free text) prop: an event that has one does not compile
  with `ix(…)`, and at run time the value is dropped — seam events carry only
  `prop.oneOf` (value checked against the options), `prop.id`
  (`[A-Za-z0-9_-]{1,64}`), `prop.number` and `prop.boolean`;
- objects and arrays as prop values;
- any record from `onChange` of a text field (`input` of a text type,
  `textarea`, contenteditable): use `ix.field`, which records one `edit` when
  focus leaves a changed field and never carries the value.

This is not a promise that no user text is ever recorded. A props function
runs on the handler's arguments, and whatever it reads passes if it fits the
declaration: a single typed word that matches the id pattern, or a typed
number. Keeping input values out of props functions is the job of the lint
(`@stapel/eslint-plugin`: no `.value`, `target`, `currentTarget`,
`clipboardData` or `dataTransfer` reads inside an `ix` props function). In
development an integer prop of 7 or more digits is recorded with a warning:
it looks like a phone, card or account number. A refused prop is dropped and
the rest is recorded.

Errors: outside `NODE_ENV=test` the seam never throws and never stops a
handler; a contract violation is logged once in development. Under
`NODE_ENV=test` it also throws after the handler ran, but a throw inside a
React event handler only reaches `reportError` and does not fail the test.
To make violations fail tests, use the testing entry (below):
`failOnViolations(afterEach)` in the setup file, or `expectNoViolations()` at
the end of a test. An odd test-id key never throws: it is sanitized and
logged.

### Test ids

`data-testid` appears only while the provider's switch is on. Server and
client must read the same build-time flag; the scaffold writes
`<StapelProvider testIds={import.meta.env.VITE_STAPEL_TEST_IDS === "1"}>`: dev
and e2e builds set the variable, production does not. A client rendering with
the flag off over a page that carries seam ids logs a development warning.

With the flag off, `stapelStrip` (`@stapel/analytics/vite`) blanks event and
prop descriptions and every string of a mark before bundling; event names
and `oneOf` options stay (they go on the wire). In such a production build
every `description` and every mark `name` is `""`: app code must never read
them at run time (show a label from i18n, not from a declaration). The
rewritten module carries a character-exact source map. Measured on a fixture of 20 events and 10 marks
in a Vite 6 production build: 224 915 → 221 175 B raw, 70 318 → 70 055 B gzip.

```ts
// vite.config.ts
import { stapelStrip } from "@stapel/analytics/vite";
export default { plugins: [stapelStrip({ testIds: process.env.VITE_STAPEL_TEST_IDS === "1" })] };
```

antd: Button, Switch, Checkbox, Radio, Segmented, Select, TreeSelect,
Cascader, Tree, Transfer, Rate, Tabs, Collapse, Steps, DatePicker,
TimePicker, ColorPicker, Upload, Pagination, Table, Tag, Input (Search,
TextArea, OTP) and Modal forward the spread `data-testid` to a DOM node;
Calendar, Slider and Popconfirm do not (antd 6.5, `test/antdTestIds.test.tsx`).
For those, put the id on a wrapper and the handler on the component, so a test
that acts inside the wrapper records exactly once:

```tsx
const { "data-testid": id, ...handlers } = ix(volumeSet, { onChangeComplete }, { props: (v: number) => ({ level: v }) });
<div data-testid={id}><Slider {...handlers} /></div>;
```

A confirmation goes through the skin's `SkinConfirm`, which owns the DOM.

### The facade: adapters, consent, rate cap

`providers` is a list of adapters, each a thin callback into a real backend,
isolated from the others: a throw, a rejection or a delivery slower than
`batch.providerTimeoutMs` (default 10 s) fails that provider alone, and
`getStatus()` reports each one. A provider marked `firstParty` (the Stapel
collector is) follows `firstPartyConsent` when the host sets it from its
terms; every other provider waits for `setConsent("granted")` and never
receives anything after `"denied"`.

Delivery is tracked per provider per event. On page hide (`visibilitychange`
to hidden, then `pagehide`) each granted provider with a synchronous `beacon`
(the collector uses `navigator.sendBeacon`) gets exactly the events it does
not have yet and that are not in flight to it; a second hide sends nothing
again, a provider without a beacon gets the rest through the normal flush,
and a provider still waiting for consent keeps its events.

Delivery is idempotent by construction. An event id is a random UUID minted
when the call is made and never changed (retries, beacons, reloads and the
off-state replay keep it). An event leaves the persisted queue only on a
receipt: a 2xx answer, or a beacon the browser accepted. Before a request
leaves, the attempt time is persisted with the event; a page that loads
while that request may still be in flight does not send it again until a
lease (2 minutes, or twice `batch.providerTimeoutMs` when longer) has passed, and
then sends it with the same id. An attempt that timed out still counts as in
flight for the beacon, and its late answer still counts as delivered. Each
tab persists its own queue (`<persistKey>:q:<tab>`) and is its only writer,
so the page-hide write needs no read and lands in the same turn; an unload
releases it to the next page at once, and a tab that went silent past the
lease (closed, crashed) is taken over by another one, under a Web Lock
(`navigator.locks`) where the browser has it. The queue lives in
`localStorage` by default (a page-hide write must land synchronously;
IndexedDB would lose it); consent and the anonymous id stay in the core
persist store. A `storage` you pass holds all of it: give an asynchronous
store and a beacon sent while the page unloads may be repeated once after
the lease. While the browser reports itself offline (`navigator.onLine === false`) a
page hide sends no beacon (an accepted beacon would be a receipt for nothing)
and the released queue goes with the next page. Where storage is blocked
(cookies off, a sandboxed frame: the `localStorage` getter throws) the queue
is kept in memory and nothing breaks.

What a beacon cannot tell: the browser accepting it is the receipt, so a
beacon the collector refused or never received (429, 5xx, a dropped
connection) is not sent again. The exposure is the tail not yet flushed at
a hide: at most one batch, about `batch.flushIntervalMs` (10 s) of events.
Once the collector drops an already stored (source, event id) at write time,
a beacon can be kept in flight for the lease and sent once more with the
same id, closing this.

What stays at-least-once, always with the same id: a request
that reached the collector but whose answer never arrived (a network error
after the write, a page that unloaded or was killed while the request was in
flight) is sent again. A collector that drops an already stored
(source, event id) at write time turns that residue into exactly-once.
At most `batch.maxQueued` events (default 1000) are held while consent is
pending or delivery fails; beyond that the oldest are dropped, counted in
`getStatus().dropped` and logged once as `stapel.analytics queue full`.

Register providers at creation when you can. An empty provider list is off:
nothing new is queued or persisted and no anonymous id is created. Only the
last `identify` and the last `page` are kept, in memory (not hashed, not
stored), and replayed on the first `register`, so a provider registered a
moment after start does not leave the visit anonymous; other calls made
while off are dropped. A queue an earlier page persisted is left alone (it
may belong to another tab) and is taken over and delivered on the first
`register`; `purgeWhenOff: true` deletes it at start instead, for apps where
off also means clear. Do not set `purgeWhenOff` when another tab or surface
shares the same `persistKey`: a tab without providers that has it deletes
the queues of the tabs that have them. Unregistering the last provider drops what was held
and deletes the persisted queues. The consent choice is still kept (it is not
identity).

Every event carries the subject: `userHash` (after `identify`), `anonId`
(persisted), `sessionId` (new after 30 minutes idle); `reset()` on sign-out
forgets the user and rotates both ids. Calls made while an `identify` is
still hashing wait for the hash (in call order, stamped with their own time
and subject, at most `batch.maxQueued` of them; a page hide sends them
without waiting) and carry it; a call made before `identify` carries none.
`reset()` is an ordered barrier: each provider receives the identify, the
events made before the reset, then its optional `reset`, then the events
after it (a provider still waiting for consent gets the same order later;
the page-hide beacon is split at the barrier). A stateful adapter can rely
on that order. Without WebCrypto (`crypto.subtle` exists only in a secure
context: HTTPS or localhost), or when the digest does not settle within
2 s, nobody is identified, one development warning says so, and later calls
go on without a hash.

The user hash is SHA-256 of the user id, **pseudonymous, not anonymous**:
anyone can test a guessed id, and a short or sequential id (an integer
primary key) is recovered by counting. Salting is opt-in: `hashSalt` makes
it SHA-256 of `hashSalt + userId` (plain concatenation, UTF-8), byte for
byte the backend's `hash_user_id` with the same `USER_HASH_SALT`, so server
steps join the same subject. To salt, set the same value on the web
(`hashSalt`), the backend (`USER_HASH_SALT`) and every mobile client; the
KMP client has no salt option yet, so do not salt while you have mobile
clients. Changing the salt changes every user's hash. The salt ships in the
bundle, so it does not stop guessing; for sequential ids, identify with an
opaque id your backend issues (for example an HMAC of the user id under a
server secret). The collector posts to
`/analytics/api/v1/events` with `anon_id`, `session_id` and `context`.

The facade caps each event name at 20 records per 10 s (`rateLimit`; drops
logged as `stapel.analytics throttled <name> <n>`) and drops any string longer
than 64 characters or holding whitespace, at any depth of the props
(`stapel.analytics pii rejected <name> <path>`; option `freeText: "throw"`).
The shared vectors are `test/fixtures/sampling-vectors.json`, run unchanged
by stapel-kmp.

### Projecting an app's declarations: `stapel-events`

```
npx stapel-events gen --src src --out events.json
npx stapel-events --check --src src --out events.json   # in the lint gate
```

Output, sorted by name: `{ "schema": 1, "events": [{ name, description,
props, kind: "event" | "mark", flow?, file }] }`, `file` relative to the
directory of `events.json` — the input of `stapel-ui-canon registry`.
Declarers are resolved from imports (aliases, namespaces); `.ts`, `.tsx`,
`.js`, `.jsx`, `.mjs` and `.cjs` are read; `as const` and `satisfies` are
unwrapped. `--check` fails on drift, on a declaration that is not literal, on
a declarer used other than by a direct call (assigned, passed, wrapped, or
re-exported under another name: `export { defineEvent as de }` in a barrel
would hide every declaration made through it), on a
name outside `<area>.<object>[.<part>…].<action>` and on a name declared
twice; zero files checked is a failure. Needs `typescript` in the app.

### E2E helpers: `@stapel/analytics/testing`

Wire `memoryProvider({ expose: true })` into the
e2e build's analytics; it exposes `window.__stapelInteractions` only when
asked and only in a non-production build. Then:

```ts
import { act, bindScenario, scenario, see } from "@stapel/analytics/testing";

test(...scenario(entry, "phone"), async ({ page }) => {
  bindScenario(page, { scenario: entry.id, variant: "phone" });
  await act(page, appealOpened, { key: "A1" }); // click, settle, exactly one record
  await expect(await see(page, appealStatus, "A1")).toHaveText("new");
});
```

`act` waits for the record and a settle window after it (`settleMs`, default
300) and fails on zero or more than one.

`memoryProvider()` keeps `events` (accepted `track` events at capture time:
`name`, `props`, `ts`, plus the envelope `id`, `userHash`, `anonId`,
`sessionId`) and `log` (what a stateful adapter sees, in delivery order:
every `track`, `page` and `identify` with `kind` and the envelope, and each
`reset` as `{ kind: "reset", name: "reset" }` where it falls in call order;
filled on delivery, so after consent and `flush()`), so a unit test can
assert that an event carried a user hash, or did not. Each `act` / `see` on a bound page
appends `{scenario, variant, id, kind}` to `build/ui-canon/coverage.jsonl`
(`STAPEL_UICANON_COVERAGE` overrides).

Seam violations in unit tests (vitest or jest, jsdom):

```ts
// vitest.setup.ts / jest.setup.ts
import { afterEach } from "vitest"; // jest: the global afterEach
import { failOnViolations } from "@stapel/analytics/testing";
failOnViolations(afterEach); // a test that leaves a violation behind fails
```

`violations()` lists what was collected, `clearViolations()` forgets it,
`expectNoViolations()` throws with the list and clears it. The log is kept
outside production builds only.

## Bring your own provider

Implement `AnalyticsProvider` (from `@stapel/core` or re-exported here) and
register it — provider SDK imports belong ONLY in a provider-adapter module
(`analytics/providers.*`), which is the single carve-out the
`no-direct-analytics-provider` rule allows.

MIT © Stapel contributors
