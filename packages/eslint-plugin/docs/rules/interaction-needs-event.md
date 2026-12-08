# `stapel/interaction-needs-event`

> Every user interaction carries an analytics event — not only clicks.

- **Type:** problem
- **Recommended:** yes — `warn` for the added kinds in `configs.recommended`
  (`{ scope: "added" }`), `error` in `configs.strict`. The click family stays an
  `error` under the old id, `stapel/clickable-needs-event`.
- **Fixable:** no. Which event, with which props, is a product decision.
- **Supersedes:** `stapel/clickable-needs-event`, which is now this rule pinned
  to `scope: "legacy"` (the exact prop set it always had). Configs that name
  the old id keep working; new configs use this one.

## The three outcomes

An element (or a hook options object) that carries an interaction handler must
fall into exactly one, statically:

1. **Wrapped handler** — `onDrop={tracked(cardMoved, (e) => ({ to: e.over?.id }), move)}`.
   `tracked` / `trackedSubmit` (names configurable via `wrappers`) are the
   marker. `props` may be a function of the handler's own arguments
   (`@stapel/analytics` >= the version that ships `TrackedProps`), because a
   drop target, a swipe direction or a changed value only exist when it fires.
2. **Flow action** — `data-analytics="flow"`. The machine already emits
   `flow.<id>.<step>`; wrapping it would double-count (`no-double-count`).
3. **Deliberate opt-out** — `data-analytics="none"` plus a non-empty
   `data-analytics-reason="…"`. Listed by the report under "explicitly
   untracked".

One outcome covers all of an element's handlers. A hook (`useSwipeable({…})`)
has no JSX to carry `data-analytics`, so its only outcome is the wrapper — or a
described `eslint-disable`. A dynamic `data-analytics={…}` is not read.
Handlers whose whole body is `e.stopPropagation()` / `e.preventDefault()` are
plumbing and exempt.

## The leaf principle

The event belongs on the element that **really receives** the interaction — a
DOM element, or a third-party component of the explicit table below (antd
`Button`, `Popconfirm`, `Modal`, `Switch`, …) — and nowhere else. A callback
prop on one of the repo's own components is plumbing: requiring an event on
every hop would count one click once per layer (`no-double-count`). So:

- the **generic selection/action callbacks** (`onConfirm`, `onApply`,
  `onRetry`, `onRemove`, `onDelete`, `onRename`, `onCreate`, `onSave`, `onEdit`,
  `onAdd`, `onCopy`, `onToggle`, `onPick`, `onChoose`, `onSelect`, `onTabChange`,
  `onCheckedChange`, …) count only on DOM elements and on components in the
  table (or listed under `components`); on any other capitalised component they
  do not count;
- for every other kind, a handler on an own component that is **merely
  forwarded** — a bare parameter of the enclosing function (`onClick={onClick}`,
  `onDrop={props.onDrop}`) — is skipped as well; a handler defined at that site
  (`onClick={() => go()}`) is not a passthrough and still needs its event.

```tsx
// ErrorAlert is the repo's own component: nothing to report here …
function Panel({ refetch }: Props) {
  return <ErrorAlert onRetry={refetch} />;
}
// … the event lives at the leaf that receives the press:
function ErrorAlert({ onRetry }: { onRetry: () => void }) {
  const { tracked } = useTracked();
  return <Button onClick={tracked(retryClicked, {}, onRetry)}>{t("retry")}</Button>;
}
```

An app whose own component is itself the leaf (no antd/DOM element inside) opts
it in: `components: { Wizard: { onNext: "selection" } }`.

## What counts, and what does not

The line: **a prop counts when it fires once, when a person completes a
deliberate act** (press, pick, commit, drop, swipe, submit, toggle, load-more).
It does not count when it streams, types, dismisses or reports state back.

| Kind | Counts (prop, anywhere) | Does NOT count |
|---|---|---|
| `pointer` | `onClick` `onDoubleClick` `onAuxClick` `onContextMenu` `onMouseDown/Up` `onPointerDown/Up` `onTouchStart/End` `onPress` `onPressEnd` `onLongPress` `onTap` `onDoubleTap` | hover (`onMouseEnter/Leave`, `onPointerEnter/Leave`), `onPointerMove`/`onMouseMove`/`onTouchMove`, `onPointerCancel`/`onTouchCancel` |
| `drag` | `onDragStart` `onDragEnd` `onDrop` `onReorder` (native DnD, dnd-kit `DndContext`, `useDndMonitor`, sortable lists) | `onDrag`, `onDragOver`, `onDragEnter`, `onDragLeave`, `onDragMove`, `onDragCancel` — they fire hundreds of times per drag and `onDragOver` is almost always just `preventDefault()` |
| `gesture` | the completed gesture: `onSwipe*`, `onSwiped*`, `onPanEnd`, `onPinchEnd`, `onRotateEnd`, `onFling` | the stream: `onPan`, `onPinch`, `onTouchMove`, `onWheel` |
| `submit` | `onSubmit` `onFinish` `onReset`; `Input.Search` `onSearch`; `Input`/`Input.Search` `onPressEnter`; `Input.OTP` `onFinish` | `onFinishFailed`, `onValuesChange` (a field mirrored into state) |
| `selection` | component `onSelect`/`onDeselect` (not on DOM tags: there it is text selection), `onToggle`, `onCheckedChange`, `onPressedChange`, `onSelectionChange`, `onPick`, `onChoose`, `onTabChange`, `onTabClick`; `onChange` of the antd table below; native `<select>`, `<input type=checkbox\|radio\|file\|date\|time\|datetime-local\|month\|week>` | `onChange`/`onInput` of text fields: `<input>` of type text/search/email/…, `<textarea>`, `Input`, `Input.TextArea`, `InputNumber`, `AutoComplete`, `Mentions`; `onChange` of any unlisted component (cannot be told from a mirror of a controlled input) |
| `action` | verbs a component hands its host: `onConfirm` `onApply` `onRetry` `onRemove` `onDelete` `onRename` `onCreate` `onSave` `onEdit` `onAdd` `onCopy`; `Popconfirm` `onConfirm`/`onCancel`; `Modal` `onOk`; `Tag` `onClose` | dismissals and navigation: `onClose`, `onCancel`, `onDismiss`, `onBack`, `onOpenChange`, `onOpen` — closing a layer is state plumbing, and tooltips/popovers open on hover |
| `keyboard` | `onKeyDown` `onKeyUp` `onKeyPress` and the hotkey hooks (`useHotkeys(keys, handler)`) | typing in a field is not separable from a shortcut statically: the field's element says so with `data-analytics="none" data-analytics-reason="typing"` |
| `scroll-action` | `onLoadMore` `onEndReached` `onReachEnd` `onRefresh` `onPullToRefresh`; hooks `useInfiniteScroll`, `usePullToRefresh` | plain content scrolling: `onScroll`, `onScrollEnd`, `onWheel`, IntersectionObserver used for lazy images or position counters — a scroll that only moves content is not a decision |
| any | `…Capture` of a counting prop is the same interaction | state reports: `onLoad`, `onError`, `onReady`, `onTimeUpdate`, `onValueChange`, `onSlideChange` |

Per-component rows (`lib/interactions.js`, `COMPONENT_PROPS`) — matched by the
full dotted name, then `<First>.*`, then the first segment, so `Radio` covers
`Radio.Group` and `Radio.Button`:

| Component | Interaction props |
|---|---|
| `Switch` `Checkbox` `Radio` `Segmented` `Rate` `Tabs` `Collapse` `Steps` `Transfer` `Cascader` `TreeSelect` `Calendar` `DatePicker` `TimePicker` `Upload` | `onChange` (`Tabs` also `onTabClick`) |
| `Select` | `onChange` `onClear` (`onSearch` is typing: excluded) |
| `Slider` | `onChangeComplete` `onAfterChange` (`onChange` streams: excluded) |
| `ColorPicker` | `onChangeComplete` |
| `Tree` | `onCheck` (`onSelect`/`onDrop` are global) |
| `Pagination` | `onChange` `onShowSizeChange` |
| `Table` | `onChange` (sort / filter / page) |
| `Popconfirm` | `onConfirm` `onCancel` |
| `Modal` | `onOk` |
| `Tag` | `onClose` |
| `Input` / `Input.Search` / `Input.OTP` | `onPressEnter` / `onSearch`, `onPressEnter` / `onFinish` |

## Options

```js
"stapel/interaction-needs-event": ["warn", {
  scope: "all",                          // "all" | "legacy" | "added"
  wrappers: ["tracked", "trackedSubmit"],
  extraProps: { onSlide: "gesture" },     // prop -> kind, any element
  components: { Wizard: { onNext: "selection" } },   // merged over the table
  ignoreProps: ["onRetry"],               // never treated as interactions
}]
```

- `scope` — `legacy` is the set `clickable-needs-event` shipped (`onClick`,
  `onDoubleClick`, `onSubmit`, pointer/mouse/touch down/up, key down/up/press);
  `added` is everything the widening brought in; `all` is both. The presets use
  `added` next to the old id so nothing is reported twice.
- `handlers` (legacy, from `clickable-needs-event`) replaces the global prop
  set; `settings.stapel.clickHandlers` / `trackedWrappers` keep working.
- Extending the vocabulary is a data change: a row in `lib/interactions.js`
  (`GLOBAL_PROPS`, `COMPONENT_PROPS`, `HOOK_HANDLERS`, `HOTKEY_HOOKS`), or the
  `extraProps` / `components` options.

## Roll-out, census and ratchet

`recommended` runs the click family at `error` (unchanged) and the added kinds
at `warn`, so `eslint .` stays green while `pnpm turbo run lint` lists the
worklist per package; `strict` makes the added kinds `error`. Reproduce the
census with `node scripts/interaction-census.mjs --scope added` (repo root).
`pnpm check:interaction-ratchet` (in `pnpm run ci`) pins the per-package count
in `scripts/interaction-ratchet.json`: above the record fails, below it fails
too (lower the number in the same change: `--write`), so the count can only go
down. A package at 0 is listed under `enforced`, and the root
`eslint.config.mjs` runs this rule at `error` for exactly those packages.

## Known limits

- Static only: spread props (`{...handlers}`) and dynamic `data-analytics` are
  not read. A component that forwards `onClick` to a child is reported at the
  call site that passes it; mark a pure passthrough
  `data-analytics="none" data-analytics-reason="passthrough"` and track at the
  real interaction point.
- Hook coverage is by callee name (`HOOK_HANDLERS`); this repo has no gesture or
  dnd hook of its own yet, so the table recognises the common ones
  (`useDndMonitor`, `useSwipeable`, `useGesture`, `useHotkeys`, …) ahead of use.
- The hook check runs on JSX files in the presets; enable the rule explicitly
  for hook-only `.ts` files.
- `@stapel/analytics` `tracked()` fires when the wrapped handler is *called*. A
  continuous gesture should be wrapped at its completion callback, not its
  stream.
