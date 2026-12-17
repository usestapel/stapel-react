# `stapel/interaction-through-seam`

> Everything that reacts to a person goes through the interaction seam, which
> sends the analytics event and carries the test id in one place.

- **Type:** problem
- **Presets:** `canon` (`error`), off only in test files (`*.test.*`,
  `*.spec.*`, `test/`, `tests/`, `__tests__/`, e2e files) — on in resource and
  mock files: a language switcher in `i18n/` is still a screen. Not in
  `recommended` / `strict` / `tailwind`.
- **Supersedes (in `canon`):** `interaction-needs-event` and its alias
  `clickable-needs-event`, which are off there. Their free-text opt-out
  (`data-analytics="none"` + any reason) is what this rule removes.
- **Fixable:** only `onX={tracked(event, props, handler)}` →
  `{...ix(event, { onX: handler }, { props })}`, and only when the `ix` in
  scope is initialised by `useInteraction()` (a `.map((item, ix) => …)` index
  or a local function named `ix` is never called by a fix), the handler is not
  a text field's `onChange`, a stream or a scroll (their seam form is not
  `ix(…)`), and the element has no explicit `data-testid` (the generated
  spread would replace it silently).

## The seam

```tsx
const ix = useInteraction();
<Button {...ix(appealOpened, { onClick: open }, { key: appeal.id, props: { state } })} />
<Input {...ix.field(replyEdited, { onChange })} />                 // one edit on blur
<button {...ix.flow(signInSubmit, { onClick: submit })} />          // the flow machine records
<textarea {...ix.untracked(replyDraft, "typing", { onChange })} />  // records nothing, closed reason
<div className="overflow-y-auto" {...ix.scroll(listScrolled)} />
<a href="/help" {...ix(helpOpened, { onClick: noop })}>…</a>        // which link was used
<Dropdown menu={{ items, ...ix.handlers(itemPicked, { onClick: pick }) }} />
useSwipeable(ix.handlers(rowSwiped, { onSwipedLeft: archive }))
useHotkeys("mod+k", ix.handlers(paletteOpened, { onKeyDown: open }).onKeyDown)
```

`ix` is a binding initialised by `useInteraction()` (setting
`interactionHook`), or — the seam handed down as a prop — a name of the
setting `interactionNames` (default `ix`) destructured from a component's
first parameter (`function Row({ ix })`). A bare name is never enough: a map
index or a local fake called `ix` is not the seam, and what it returns is not
a seam value. A value taken from a seam result in the same file also counts:
`const h = ix(…)` then `onClick={h.onClick}`, or the rest of
`const { "data-testid": id, ...h } = ix(…)`.

## Exactly once: the leaf principle

An act is counted where a handler that is **not a forwarded parameter** first
meets JSX. Four shapes:

```tsx
// 1. The leaf forwards its parameter: clean, on a DOM element too.
function MyButton({ onClick, children }) {
  return <button onClick={onClick}>{children}</button>;
}
// 2. The caller passes a local handler raw: reported (never zero).
<MyButton onClick={save} />
// 3. The caller goes through the seam: clean.
<MyButton {...ix(saved, { onClick: save })} />
// 4. The leaf forwards a parameter whose NAME does not count: reported at the
//    leaf (forwardedRaw), since `<Btn action={save} />` is never checked.
function Btn({ action }) { return <button onClick={action} />; }
```

A forwarded parameter is exempt only when its own prop name counts on a
component — `onClick`, `onPress`, `onSubmit`, `onKeyDown`, … (the tables of
`lib/interactions.js`, read for a capitalised element) — because only then is
the CALLER checked. Any other name (`action`, `select`, `go`, and the
leaf-only verbs `onToggle`, `onSave`, `onConfirm`, … of the own-component
table) is plumbing at the caller, and the act would be counted nowhere: the
leaf is reported with `forwardedRaw`, telling the author to rename the prop to
a counting name (then each caller is checked) or to count it at the leaf with
`ix`. A renamed chain stays clean (`Mid({ onPress }) → <Leaf
onClick={onPress} />`), and so does a raw forward onto a same-file component
that counts that prop itself (`<MyButton onClick={go} />` when `MyButton`
does `ix(pressed, { onClick })`). The component an element names is the
binding in scope at the element, not any component of that name in the file:
a nested local `MyButton` that does not count shadows a top-level one that
does, and earns no credit from it (both for this exemption and for
`doubleCount` below).

### Guarded forwards: a kit leaf that refuses an act

A design-system leaf often decides whether an act happens at all — a Button
does nothing while `disabled` or `loading`. It stays clean as long as the only
thing its handler does is hand the act to the forwarded counting prop: the
caller's seam handler then runs (and records) exactly when the act happens.

```tsx
function Button({ onClick, disabled, loading, ...rest }) {
  const handle = (e) => {
    if (disabled || loading) return;
    onClick?.(e);
  };
  return <button onClick={handle} {...rest} />;
}
<Button {...ix(saved, { onClick: save })} disabled={busy} />  // the caller counts
```

Accepted shapes, written inline or as a same-file `const` (also through
`useCallback`) or function declaration inside the component:
`disabled ? undefined : onClick` (either branch empty), `(e) => onClick?.(e)`,
`(e) => !busy && onClick(e)`, and a block of `if (<test>) return;` guards
followed by one `onClick?.(…)` call (or `return onClick?.(…)`, or a final
`if (<test>) onClick?.(…)`), with `e.preventDefault()` /
`e.stopPropagation()` on the handler's own argument allowed anywhere. A
same-file `const` bound to such a value (`const h = disabled ? undefined :
onClick`) is read through. Tests and call arguments must be free of side
effects (no calls, `new`, assignments, updates, `delete`, `await`, tagged
templates). Anything else in the handler — another call, an `async`
handler, a branch that does its own work — is an act of the leaf and is
reported as before (`rawHandler`). The forwarded prop is judged like a plain
forward: a counting name is exempt (its caller is checked), any other name is
`forwardedRaw`. A handler's own argument is never a forwarded prop
(`(e) => e.open()` is reported).

A forwarded parameter is a parameter (or a member of one) of a
component-like function — a function declaration, a function assigned to a
variable, or one wrapped in `memo` / `forwardRef` / `observer`. A parameter of
a callback handed to another call (`items.map((item) => <button
onClick={item.open} />)`) is not forwarded: it is reported.

Only a **direct prop** is checked at the caller: a destructured `{ onClick }`
(also `{ onClick = noop }`) of the props parameter, or `props.onClick` one
level off the props object (or the rest of its destructuring,
`({ id, ...rest }) => … rest.onClick`). A member of a destructured object prop
(`({ search }) => <input onChange={(e) => search.onChange(e.target.value)} />`),
a deeper chain (`props.actions.onClick`) or a nested destructuring
(`({ actions: { onClick } })`) is `forwardedRaw`: its caller hands an object
(`search={{ onChange: setQ }}`) that nothing checks, so the act would be
counted nowhere.

The forward must come from the same event (`forwardedOtherEvent` otherwise):
`onMouseEnter={(e) => onClick?.(e)}` would make the caller's click event
record a hover. A hover / move stream or a scroll never forwards a counting
prop of another kind, and no event forwards `onScroll`; a key that activates
(`onKeyDown={(e) => e.key === "Enter" && onClick?.(e)}`) is the same act.

Never twice (`doubleCount`): two counting `ix(…)` spreads on one element; a
caller whose `ix` reaches a prop that the same file's leaf component already
wraps in `ix` (`<MyButton {...ix(saved, { onClick: save })} />` when
`MyButton` does `ix(pressed, { onClick })`); a form's submit and its submit
button; a switch's `onChange` and `onClick`.

Generic callbacks on the repo's own components (`onConfirm`, `onToggle`,
`onSave`, `onOpenChange`, …; `leaf: true` in `lib/interactions.js`) stay
plumbing: the element inside the component that receives the act carries it —
through `ix` there, since a forwarded leaf-only verb is `forwardedRaw`.

## What counts

The tables of `lib/interactions.js`, widened to owner rule 4 ("everything that
reacts to a user action"):

| Kind | Props | Seam form |
|---|---|---|
| pointer, keyboard, submit, drag, gesture, scroll action, selection, action | the `interaction-needs-event` tables (`onClick`, `onKeyDown`, `onSubmit`, `onFinish`, `onDrop`, `onSwiped*`, `onLoadMore`, antd `Switch`/`Select`/… `onChange`, `Popconfirm` `onConfirm`, …), `onSortEnd` | `ix(…)` |
| action (dismissals, openings) | `Modal` `onOk` / `onCancel`, `Drawer` `onClose`, `Dropdown` / `Popover` / `Popconfirm` `onOpenChange`; `Carousel` `afterChange` | `ix(…)` |
| handlers inside an object prop of a component | any counting key above in an object literal (or a function returning one) passed to a component: `Dropdown menu={{ onClick }}`, `Table onRow={() => ({ onClick })}`; plus `onChange` / `onSelect` / `onSelectAll` / `onShowSizeChange` / `onExpand` under `menu`, `rowSelection`, `pagination`, `expandable` | `...ix.handlers(event, { … })` in the object |
| typing | `onChange` / `onInput` of a text field: `<input>` of a text type, `<textarea>`, `Input`, `Input.*`, `TextArea`, `InputNumber`, `AutoComplete`, `Mentions` | `ix.field(…)` or `ix.untracked(mark, "typing", …)` |
| scroll | `onScroll` on any element (a DOM element, a listed component, and any capitalised component, so a scroll area that forwards `onScroll` leaves the act to a checked caller) | `ix.scroll(event)` (`ix.scroll(event, { anchor: "end" })` for bottom-anchored live content) or `ix.untracked(mark, "passthrough" \| "stream", …)` |
| stream (option `streams`, default on) | `onPointerMove/Enter/Leave/Over/Out`, `onMouseMove/Enter/Leave/Over/Out`, `onTouchMove`, `onDrag`, `onDragOver/Enter/Leave`, `onWheel` | `ix.untracked(mark, "stream", …)` |
| navigation | `<a href>`, `<Link to/href>`, `<NavLink>`, `<X.Link href>` | any seam spread on the link (`ix(…)`, or `ix.mark(…)` when the route event is enough) |

The same props are read from an inline object spread (`{...{ onClick: f }}`),
a same-file `const` object spread (`const handlers = { onClick: save };
<button {...handlers} />`, reported at the spread), and the props object of
`createElement` / `React.createElement` and `cloneElement` /
`React.cloneElement` (`cloneElement(child, { onClick: go })`; the cloned
element is read as a component).

Third-party hooks are read by their import:

| Import | Handler |
|---|---|
| `@use-gesture/react` `useDrag` / `useMove` / `useHover` / `useScroll` / `useWheel` / `usePinch` | the first argument |
| `@use-gesture/react` `useGesture` | every `on*` key of the options |
| `react-dnd` `useDrag` / `useDrop` | the spec's `end` / `drop` (object or function returning one) |
| `hotkeys-js` (default import) | the last argument |
| `react-hotkeys-hook` `useHotkeys` | the second argument |

Without an import (or for other sources) the name tables apply
(`useSwipeable`, `useSwipe`, `useDrag`, `useGesture`, `useLongPress`,
`usePress`, `useInfiniteScroll`, `usePullToRefresh`, `useDndMonitor`,
`useHotkeys`, …). A handler satisfies a hook when it comes from the seam
(`ix.handlers(event, { onX: fn }).onX`, `ix.untracked(mark, "stream", { onDrag }).onDrag`).

Focus and blur are not counted (`ix.field` takes them).

## Reports

| Message | When |
|---|---|
| `rawHandler` | a counting handler written as an attribute, inside an object prop, in an inline or same-file object spread, or in `createElement` props (each one, also next to a seam spread) |
| `forwardedRaw` | a forwarded parameter whose prop name does not count at the caller (`action`, `select`, `onToggle`, …), or that is not a direct prop (`search.onChange`, `props.actions.onClick`), reaching a counting handler (attribute, object prop, `createElement` / `cloneElement` props) |
| `forwardedOtherEvent` | a counting prop forwarded from another event: a stream or scroll handler that hands the act to a prop of another kind (`onMouseEnter={onClick}`), or a handler that hands it to `onScroll` |
| `rawLink` | a link with no seam spread (not reported again when the link already has a `rawHandler`); a link that receives a forwarded `{...rest}` spread is exempt (the seam can arrive there) |
| `optOut` | a `data-analytics` or `data-analytics-reason` attribute, whatever its value |
| `hookRaw` | a third-party hook given a raw handler (tables above) |
| `rawListener` | `addEventListener` with a user event (`click`, `dblclick`, `auxclick`, `contextmenu`, `pointer*`, `mousedown`, `mouseup`, `touch*`, `key*`, `wheel`, `scroll`, `drag*`, `drop`) as a literal or a same-file `const`, outside `listenerFiles` |
| `rawDomHandler` | `el.onclick = …` (and the other `on<user event>` properties) outside `listenerFiles` |
| `overflow` | an element whose static class (also the keys of a `clsx` / `cn` object) holds `overflow-(x-\|y-)?(auto\|scroll)` (variants and `!` stripped), or whose inline `style` sets `overflow` / `overflowX` / `overflowY` to `auto` / `scroll`, and whose scroll is not recorded: no `ix.scroll` spread, no `onScroll` from the seam (`onScroll={s.onScroll}`), no `onScroll` forwarded to a checked caller (a counting parameter, also a guarded forward), and no `ix.untracked(…, "overflow" \| "passthrough", …)` spread. `"stream"` does not satisfy it. The message names `ix.scroll(event, { anchor: "end" })` for bottom-anchored live content (a chat thread pinned to its end) only when the linted project has `@stapel/analytics` 0.4.0 or later installed (read once per run from `node_modules/@stapel/analytics/package.json` up from the working directory; `settings.stapel.analyticsVersion` overrides); with an older one it advises `ix.untracked(mark, "overflow", {})` until the upgrade |
| `passthroughUnwired` | such a container spreads `ix.untracked(mark, "passthrough", …)` but neither its own `onScroll` (in that spread) nor any element it renders in the same JSX is a wired scroller: an element that is itself a scroll container by the test above (overflow class or style) and carries an `ix.scroll` spread, a seam `onScroll`, or a forwarded `onScroll`. An `onScroll` or `ix.scroll` on an element not seen to scroll does not wire it |
| `badReason` | `ix.untracked` whose reason is not one of the literals `"typing"`, `"stream"`, `"passthrough"`, `"overflow"` |
| `twoCounting` | a second handler in one `ix(…)` handlers object (literal or same-file `const`); `ix.handlers` may take several |
| `propsReadsInput` | inside the `props` function of a seam call: a read of `.value`, `.target`, `.currentTarget`, `.clipboardData`, `.dataTransfer`, `.textContent`, `.innerText` on anything; `.key`, `.code`, `.nativeEvent`, `.data` or a computed member (`e[name]`) on the function's own arguments (also destructured); a call of `getSelection` or `new FormData(…)` |
| `propsNotInline` | a `props` given by name that is not a same-file object (`props: mk`): what it reads cannot be checked |
| `textFieldNeedsField` | a text field's `onChange` / `onInput` passed to `ix(…)` (records a keystroke) |
| `doubleCount` | see "Exactly once" above |

Options: `listenerFiles` (default **none**: a project names its own seam files,
by option or `settings.stapel.listenerFiles`; globs are matched against the
path relative to the ESLint working directory, so where the checkout lives
changes nothing), `streams` (default `true`), `overflow` (default `true`),
`extraProps`, `components`, `ignoreProps` (as in `interaction-needs-event`).

## Cannot see

- Props spread from a variable that is not a same-file seam result or `const`
  object literal (`{...rest}`, `{...props}`, `{...bind()}`): neither its
  handlers nor whether it came from `ix`. Gesture bindings are caught where
  the hook is called, not where `bind()` is spread.
- Handlers attached through a ref by a third-party library, and listeners
  added inside libraries; `addEventListener` with an event name computed at
  run time.
- An unlisted third-party component's `onChange` / `onSelect` (add a row with
  `components`), a callback named outside the tables, and third-party hooks
  imported from other packages (`useSortable`, `useDroppable`, `useLongPress`
  from an unlisted source fall back to the name tables).
- Object props of the repo's own components that are not object literals in
  place (`menu={menuConfig}`), and `onRow` functions that build the object
  elsewhere; antd `Upload` `customRequest` / `beforeUpload` and
  `Form` `onValuesChange` (data callbacks, not counted).
- Overflow set in a `.css` file, by a class computed at run time, or inside a
  third-party component.
- A `passthrough` container whose wired scroller is rendered by another
  component (`<div … passthrough><ThreadList /></div>` where `ThreadList` spreads
  `ix.scroll` in its own file): only the JSX written inside the container is
  read, so it is `passthroughUnwired`; put `ix.scroll` on the container. The
  same holds for an inner scroller whose overflow is not a static class or
  style (`<Virtuoso>`, a list component that scrolls itself): the rule cannot
  see that it scrolls.
- A guarded forward whose guard reads a value through a call
  (`if (isBlocked()) return;`) is reported: the rule cannot tell a guard from an
  act. Read the value into a const first.
- A forwarded `on*` callback invoked inside an inline arrow at the leaf
  (`onClick={() => onSave(values)}`) is a leaf decision; if the caller also
  wraps `onSave` in `ix`, the double count spans two acts this rule cannot
  tell apart, and across files it is invisible.
- A caller/leaf double count across files (only one file is read): a caller
  that wraps `onClick` in `ix` for a leaf in another file that wraps it too is
  counted twice; a raw forward onto a leaf in another file that counts the
  prop itself is reported as `forwardedRaw` (rename the prop to a counting
  name, or count at one place).
- A link component of the repo's own whose name is not `Link` / `NavLink` /
  `X.Link` (`<MyLink to>`, `<RouterAnchor href>`): neither it nor its caller
  is reported as a link (its `onClick`, if any, is still a handler).
- Privacy: **typed text read through a closure** (state, props or a ref). A props function
  `() => ({ q: query })` where `query` came from an input's `onChange`, or
  `() => ({ q: draft.title })`, reads typed text through a closure that the
  rule cannot trace. Only the reads listed above are seen. The runtime guard of
  `@stapel/analytics` (string props are closed: `prop.oneOf` / `prop.id`
  pattern, 64 characters, no whitespace) is the backstop; a single typed word
  that matches the id pattern still passes it.
- That the event passed to `ix` is the right one for the act.
